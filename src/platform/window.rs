//! Invisible background window. It receives clipboard changes
//! and provides the tray icon with its menu. Runs on the main thread.

use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};

use anyhow::Result;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::DataExchange::AddClipboardFormatListener;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::RemoteDesktop::{NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification};
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{HSTRING, PCWSTR, w};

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
const ID_ACTION_TYPES: usize = 10;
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
unsafe fn app_icon() -> HICON {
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

/// Writes every action type with its state under `allowed_actions` and opens the list, so
/// config.toml needs no hand-kept list.
fn show_action_types(app: &App) -> Result<()> {
    let cfg = app.config.get();
    let mut lines = vec![
        "Action types and whether allowed_actions in config.toml lets devices run them.".to_string(),
        "Written by the tray menu, editing this file changes nothing.".to_string(),
        "screen.* actions run on the device itself and are not listed.".to_string(),
        String::new(),
    ];
    for t in crate::actions::all_types() {
        let state = if crate::config::matches(&cfg.security.allowed_actions, &t) { "allowed" } else { "blocked" };
        lines.push(format!("{state:<9}{t}"));
    }
    lines.push(String::new());
    lines.push(format!("allowed_actions = {:?}", cfg.security.allowed_actions));
    let path = app.paths.data_dir.join("action-types.txt");
    std::fs::write(&path, lines.join("\r\n") + "\r\n")?;
    std::process::Command::new("notepad.exe").arg(&path).spawn()?;
    Ok(())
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
        item(ID_OPEN, &format!("Open in browser:  {}", url()), MF_ENABLED);
        let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
        item(ID_CONFIG, "Edit configuration", MF_ENABLED);
        item(ID_ACTION_TYPES, "Action types", MF_ENABLED);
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
        item(ID_RESTART, "Restart", MF_ENABLED);
        item(ID_QUIT, "Quit", MF_ENABLED);

        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        // Without foreground, the menu doesn't close when clicking elsewhere.
        let _ = SetForegroundWindow(hwnd);
        let cmd = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_NONOTIFY, pt.x, pt.y, Some(0), hwnd, None);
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
            ID_ACTION_TYPES => show_action_types(app),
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
                    app.sessions.remove(&d.token);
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
