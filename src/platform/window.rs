//! Invisible background window. It receives clipboard changes
//! and provides the tray icon with its menu. Runs on the main thread.

use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};

use anyhow::Result;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::DataExchange::AddClipboardFormatListener;
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
use windows::Win32::System::RemoteDesktop::{NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification};
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{HSTRING, PCSTR, PCWSTR, w};

use crate::actions::{clipboard, process};
use crate::app::App;
use crate::log;

const WM_TRAY: u32 = WM_APP + 1;
const WM_CLIPBOARDUPDATE: u32 = 0x031D;
const WTS_SESSION_LOCK: u32 = 7;
const WTS_SESSION_UNLOCK: u32 = 8;
const CLIPBOARD_TIMER: usize = 1;
const CLIPBOARD_DELAY_MS: u32 = 80;

const ID_OPEN: usize = 1;
const ID_CONFIG: usize = 2;
const ID_FOLDER: usize = 3;
const ID_LOG: usize = 4;
const ID_AUTOSTART: usize = 5;
const ID_QUIT: usize = 6;
const ID_LAYOUTS: usize = 7;
const ID_RESTART: usize = 8;
const ID_SIGN_OUT_ALL: usize = 9;
const ID_TRUST: usize = 10;
/// Pixels between the cursor and the bottom edge of the tray menu.
const MENU_LIFT: i32 = 20;
/// Entries of the Devices submenu: ID_DEVICE + index.
const ID_DEVICE: usize = 100;

static HWND_RAW: AtomicIsize = AtomicIsize::new(0);
static TASKBAR_CREATED: AtomicU32 = AtomicU32::new(0);
static APP: OnceLock<Arc<App>> = OnceLock::new();

pub fn hwnd() -> Option<HWND> {
    match HWND_RAW.load(Ordering::Acquire) {
        0 => None,
        raw => Some(HWND(raw as *mut c_void)),
    }
}

/// Creates the window and tray icon and blocks in the message loop until "Quit".
pub fn run(app: Arc<App>) -> Result<()> {
    let _ = APP.set(app);
    unsafe {
        let instance = GetModuleHandleW(None)?;
        let class = w!("RustyTouchDeckWindow");
        RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(wndproc),
            hInstance: instance.into(),
            lpszClassName: class,
            ..Default::default()
        });
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class,
            w!("RustyTouchDeck"),
            WS_OVERLAPPED,
            0,
            0,
            0,
            0,
            None,
            None,
            Some(instance.into()),
            None,
        )?;
        HWND_RAW.store(hwnd.0 as isize, Ordering::Release);
        menu_theme(true);
        TASKBAR_CREATED.store(RegisterWindowMessageW(w!("TaskbarCreated")), Ordering::Relaxed);

        if let Err(e) = AddClipboardFormatListener(hwnd) {
            log::error(&format!("Clipboard monitoring unavailable: {e}"));
        }
        // Windows sends WM_WTSSESSION_CHANGE on lock and unlock; nothing runs in between.
        if let Err(e) = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) {
            log::error(&format!("Lock notifications unavailable: {e}"));
        }
        add_tray_icon(hwnd);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        remove_tray_icon(hwnd);
    }
    Ok(())
}

fn tray_data(hwnd: HWND) -> NOTIFYICONDATAW {
    NOTIFYICONDATAW {
        cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: hwnd,
        uID: 1,
        ..Default::default()
    }
}

/// The .exe icon (resource 1, embedded by build.rs) at 32 px; Windows default icon as fallback.
pub(super) unsafe fn app_icon() -> HICON {
    unsafe {
        GetModuleHandleW(None)
            .ok()
            .and_then(|module| LoadImageW(Some(module.into()), PCWSTR(1 as *const u16), IMAGE_ICON, 0, 0, LR_DEFAULTSIZE).ok())
            .map(|handle| HICON(handle.0))
            .unwrap_or_else(|| LoadIconW(None, IDI_APPLICATION).unwrap_or_default())
    }
}

unsafe fn add_tray_icon(hwnd: HWND) {
    let mut data = tray_data(hwnd);
    data.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    data.uCallbackMessage = WM_TRAY;
    data.hIcon = unsafe { app_icon() };
    let tip: Vec<u16> = format!("{} – {}", crate::config::APP_NAME, url()).encode_utf16().collect();
    let len = tip.len().min(data.szTip.len() - 1);
    data.szTip[..len].copy_from_slice(&tip[..len]);
    unsafe {
        let _ = Shell_NotifyIconW(NIM_ADD, &data);
    }
}

unsafe fn remove_tray_icon(hwnd: HWND) {
    unsafe {
        let _ = Shell_NotifyIconW(NIM_DELETE, &tray_data(hwnd));
    }
}

fn url() -> String {
    APP.get().map(|app| super::tablet_url(&app.config.get().bind, app.https)).unwrap_or_default()
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    unsafe {
        match msg {
            // Don't read immediately: the writing program often opens the clipboard
            // several times in a row and would otherwise fail because of our access.
            WM_CLIPBOARDUPDATE => {
                SetTimer(Some(hwnd), CLIPBOARD_TIMER, CLIPBOARD_DELAY_MS, None);
                LRESULT(0)
            }
            WM_TIMER if wparam.0 == CLIPBOARD_TIMER => {
                let _ = KillTimer(Some(hwnd), CLIPBOARD_TIMER);
                clipboard::on_clipboard_changed(hwnd);
                LRESULT(0)
            }
            WM_TRAY => {
                match (lparam.0 & 0xFFFF) as u32 {
                    WM_RBUTTONUP | WM_CONTEXTMENU => show_menu(hwnd),
                    WM_LBUTTONDBLCLK => open_browser(),
                    _ => {}
                }
                LRESULT(0)
            }
            WM_WTSSESSION_CHANGE => {
                match wparam.0 as u32 {
                    WTS_SESSION_LOCK => super::set_pc_locked(true),
                    WTS_SESSION_UNLOCK => super::set_pc_locked(false),
                    _ => {}
                }
                LRESULT(0)
            }
            WM_DESTROY => {
                PostQuitMessage(0);
                LRESULT(0)
            }
            // Explorer was restarted: re-add the tray icon.
            m if m != 0 && m == TASKBAR_CREATED.load(Ordering::Relaxed) => {
                add_tray_icon(hwnd);
                LRESULT(0)
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }
}

/// Starts this .exe again and quits; the new process waits until this one has exited (see main).
unsafe fn restart(hwnd: HWND) -> Result<()> {
    std::process::Command::new(std::env::current_exe()?)
        .arg(crate::RESTART_ARG)
        .arg(std::process::id().to_string())
        .spawn()?;
    unsafe { DestroyWindow(hwnd)? };
    Ok(())
}

/// Popup menus in dark or light like Windows' app mode. Win32 only offers this through two
/// undocumented uxtheme exports by ordinal (Windows 10 1809+, used by Explorer, Notepad++ and
/// others): 135 lets the process use dark menus, 136 makes menus pick up the current mode.
/// Missing exports leave the menus light. `allow` once at start, then a flush per menu, so a
/// switch in the Windows settings shows up the next time the menu opens.
unsafe fn menu_theme(allow: bool) {
    unsafe {
        let Ok(uxtheme) = LoadLibraryW(w!("uxtheme.dll")) else { return };
        if allow && let Some(set_mode) = GetProcAddress(uxtheme, PCSTR(135 as *const u8)) {
            let set_mode: unsafe extern "system" fn(i32) -> i32 = std::mem::transmute(set_mode);
            // 1 = follow the app mode (on 1809: "allow dark" = true).
            set_mode(1);
        }
        if let Some(flush) = GetProcAddress(uxtheme, PCSTR(136 as *const u8)) {
            let flush: unsafe extern "system" fn() = std::mem::transmute(flush);
            flush();
        }
    }
}

/// Asks a server started from this same .exe to quit, like the tray's Quit, and returns at once.
pub fn close_running() {
    use windows::Win32::Foundation::{CloseHandle, LPARAM};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
    use windows::core::PWSTR;

    unsafe extern "system" fn each(hwnd: HWND, me: LPARAM) -> windows::core::BOOL {
        unsafe {
            let me = &*(me.0 as *const std::path::PathBuf);
            let mut class = [0u16; 64];
            let len = GetClassNameW(hwnd, &mut class) as usize;
            if String::from_utf16_lossy(&class[..len]) != "RustyTouchDeckWindow" {
                return true.into();
            }
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut buf = [0u16; 1024];
                let mut size = buf.len() as u32;
                let same = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size).is_ok()
                    && String::from_utf16_lossy(&buf[..size as usize]).eq_ignore_ascii_case(&me.to_string_lossy());
                let _ = CloseHandle(process);
                if same {
                    let _ = PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
                }
            }
            true.into()
        }
    }
    let Ok(me) = std::env::current_exe() else { return };
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&me as *const _ as isize));
    }
}

/// "5 min ago" for the device list.
fn ago(unix: u64) -> String {
    if unix == 0 {
        return String::new();
    }
    match crate::http::auth::now().saturating_sub(unix) {
        s if s < 60 => "now".into(),
        s if s < 3600 => format!("{} min ago", s / 60),
        s if s < 86400 => format!("{} h ago", s / 3600),
        s => format!("{} days ago", s / 86400),
    }
}

fn open_browser() {
    let local = APP.get().map(|app| {
        let port = app.config.get().bind.rsplit(':').next().unwrap_or(crate::config::DEFAULT_PORT).to_string();
        format!("{}://localhost:{port}", if app.https { "https" } else { "http" })
    });
    if let Some(u) = local {
        let _ = process::open(&u);
    }
}

unsafe fn show_menu(hwnd: HWND) {
    let Some(app) = APP.get() else { return };
    unsafe {
        let Ok(menu) = CreatePopupMenu() else { return };
        let item = |id: usize, text: &str, flags: MENU_ITEM_FLAGS| {
            let _ = AppendMenuW(menu, MF_STRING | flags, id, &HSTRING::from(text));
        };
        item(ID_OPEN, &format!("Open {}", url()), MF_ENABLED);
        let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
        item(ID_CONFIG, "Edit configuration", MF_ENABLED);
        item(ID_FOLDER, "Open data folder", MF_ENABLED);
        let devices = app.sessions.devices();
        // Names found now show up the next time the menu opens.
        for (token, ip) in app.sessions.unnamed() {
            crate::http::lookup_host(app, &token, &ip);
        }
        if let Ok(sub) = CreatePopupMenu() {
            for (i, d) in devices.iter().enumerate() {
                let _ = AppendMenuW(sub, MF_STRING, ID_DEVICE + i, &HSTRING::from(format!("{}\t{}", d.name, ago(d.last_seen))));
            }
            if devices.is_empty() {
                let _ = AppendMenuW(sub, MF_STRING | MF_GRAYED, 0, w!("No devices"));
            }
            let _ = AppendMenuW(sub, MF_SEPARATOR, 0, PCWSTR::null());
            let all = if devices.is_empty() { MF_GRAYED } else { MF_ENABLED };
            let _ = AppendMenuW(sub, MF_STRING | all, ID_SIGN_OUT_ALL, w!("Sign out all devices"));
            let _ = AppendMenuW(menu, MF_POPUP, sub.0 as usize, w!("Devices"));
        }
        let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
        let checked = if super::autostart::is_enabled() { MF_CHECKED } else { MF_UNCHECKED };
        item(ID_AUTOSTART, "Start with Windows", checked);
        let root_ca = &app.paths.root_ca;
        let trust = if !super::cert_store::available(root_ca) {
            MF_GRAYED
        } else if super::cert_store::is_trusted(root_ca) {
            MF_CHECKED
        } else {
            MF_UNCHECKED
        };
        item(ID_TRUST, "Trust certificate on this PC", trust);
        item(ID_RESTART, "Restart", MF_ENABLED);
        item(ID_QUIT, "Quit", MF_ENABLED);

        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        // Without foreground, the menu doesn't close when clicking elsewhere.
        let _ = SetForegroundWindow(hwnd);
        menu_theme(false);
        // Bottom right corner a little above the cursor, so the menu opens up and to the left of it.
        let flags = TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_NONOTIFY | TPM_RIGHTALIGN | TPM_BOTTOMALIGN;
        let cmd = TrackPopupMenu(menu, flags, pt.x, pt.y - MENU_LIFT, Some(0), hwnd, None);
        let _ = DestroyMenu(menu);

        let paths = &app.paths;
        let result = match cmd.0 as usize {
            ID_OPEN => {
                open_browser();
                Ok(())
            }
            ID_CONFIG => std::process::Command::new("notepad.exe").arg(&paths.config).spawn().map(|_| ()).map_err(Into::into),
            ID_FOLDER => process::open(&paths.data_dir.to_string_lossy()),
            ID_LAYOUTS => process::open(&paths.layouts.to_string_lossy()),
            ID_LOG => std::process::Command::new("notepad.exe").arg(&paths.log).spawn().map(|_| ()).map_err(Into::into),
            ID_AUTOSTART => super::autostart::set(!super::autostart::is_enabled()),
            ID_RESTART => restart(hwnd),
            ID_TRUST => super::cert_store::set_trusted(&paths.root_ca, !super::cert_store::is_trusted(&paths.root_ca)),
            ID_SIGN_OUT_ALL => {
                if super::confirm("Sign out all devices?") {
                    app.sessions.remove_all();
                    log::info("All devices signed out in the tray");
                }
                Ok(())
            }
            id if (ID_DEVICE..ID_DEVICE + devices.len()).contains(&id) => {
                let d = &devices[id - ID_DEVICE];
                if super::confirm(&format!("Sign out {}?", d.name)) {
                    app.sessions.revoke(&d.token);
                    log::info(&format!("Device {} signed out in the tray", d.name));
                }
                Ok(())
            }
            ID_QUIT => {
                let _ = DestroyWindow(hwnd);
                Ok(())
            }
            _ => Ok(()),
        };
        if let Err(e) = result {
            log::error(&format!("Tray action: {e:#}"));
        }
    }
}
