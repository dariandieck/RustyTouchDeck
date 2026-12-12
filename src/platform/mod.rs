//! Windows-specific helpers: COM, single instance, message box, LAN address.

pub mod approval;
pub mod autostart;
pub mod cert_store;
pub mod window;

use std::hash::{DefaultHasher, Hash, Hasher};
use std::net::UdpSocket;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use windows::Win32::Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE};
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::System::Threading::{CreateMutexW, OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};
use windows::Win32::UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_OK, MessageBoxW};
use windows::core::HSTRING;

static PC_LOCKED: AtomicBool = AtomicBool::new(false);

/// Windows is locked (Win+L, lock screen). Assumes unlocked until Windows reports a lock,
/// since the server normally starts after sign-in.
pub fn pc_locked() -> bool {
    PC_LOCKED.load(Ordering::Relaxed)
}

pub fn set_pc_locked(locked: bool) {
    if PC_LOCKED.swap(locked, Ordering::Relaxed) != locked {
        crate::log::info(if locked { "Windows locked" } else { "Windows unlocked" });
    }
}

/// Call once per thread before using audio functions.
pub fn com_init() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

/// Returns `None` if an instance with the same data folder is already running. The handle must
/// live until exit. Per folder, so a test instance (`RTD_DATA_DIR`) can run alongside.
pub fn single_instance(data_dir: &Path) -> Option<HANDLE> {
    let mut h = DefaultHasher::new();
    data_dir.to_string_lossy().to_lowercase().hash(&mut h);
    let name = HSTRING::from(format!("Local\\RustyTouchDeck-{:016x}", h.finish()));
    unsafe {
        let handle = CreateMutexW(None, true, &name).ok()?;
        if GetLastError() == ERROR_ALREADY_EXISTS {
            return None;
        }
        Some(handle)
    }
}

/// Waits until the process has exited, at most `timeout_ms`.
pub fn wait_for_exit(pid: u32, timeout_ms: u32) {
    unsafe {
        if let Ok(process) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(process, timeout_ms);
            let _ = CloseHandle(process);
        }
    }
}

/// Yes/No question with No as the default button, on top of other windows (an installer's).
pub fn confirm_no_default(text: &str) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
    let style = MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_TOPMOST | MB_SETFOREGROUND;
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from(crate::config::APP_NAME), style) == IDYES }
}

/// The roaming AppData folder of the account this process runs as.
pub fn roaming_app_data() -> Option<std::path::PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_RoamingAppData, KF_FLAG_DEFAULT, SHGetKnownFolderPath};
    unsafe {
        let path = SHGetKnownFolderPath(&FOLDERID_RoamingAppData, KF_FLAG_DEFAULT, None).ok()?;
        let result = path.to_string().ok().map(std::path::PathBuf::from);
        CoTaskMemFree(Some(path.0 as *const _));
        result
    }
}

/// Yes/No question; true for Yes.
pub fn confirm(text: &str) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{IDYES, MB_ICONQUESTION, MB_YESNO};
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from(crate::config::APP_NAME), MB_YESNO | MB_ICONQUESTION) == IDYES }
}

pub fn message_box(title: &str, text: &str) {
    unsafe {
        MessageBoxW(None, &HSTRING::from(text), &HSTRING::from(title), MB_OK | MB_ICONINFORMATION);
    }
}

/// Local IP in the LAN. The UDP connect sends no packets, it only selects the route.
pub fn lan_ip() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.168.0.1:80").ok()?;
    Some(socket.local_addr().ok()?.ip().to_string())
}

/// URL for the tablet, derived from `bind` (port) and the LAN IP.
pub fn tablet_url(bind: &str, https: bool) -> String {
    let port = bind.rsplit(':').next().unwrap_or(crate::config::DEFAULT_PORT);
    let host = lan_ip().unwrap_or_else(|| "localhost".into());
    let scheme = if https { "https" } else { "http" };
    format!("{scheme}://{host}:{port}")
}

/// Name the network knows a LAN device by (reverse DNS; the router usually answers with the
/// device's own name), first label only. Can take a few seconds, so call it off the request.
pub fn host_name(ip: &str) -> Option<String> {
    use windows::Win32::Networking::WinSock::{AF_INET, GetNameInfoW, IN_ADDR, IN_ADDR_0, NI_MAXHOST, NI_NAMEREQD, SOCKADDR, SOCKADDR_IN, socklen_t};
    let v4: std::net::Ipv4Addr = ip.parse().ok()?;
    let addr = SOCKADDR_IN {
        sin_family: AF_INET,
        sin_addr: IN_ADDR { S_un: IN_ADDR_0 { S_addr: u32::from_ne_bytes(v4.octets()) } },
        ..Default::default()
    };
    let mut host = [0u16; NI_MAXHOST as usize];
    let status = unsafe {
        GetNameInfoW(
            (&addr as *const SOCKADDR_IN).cast::<SOCKADDR>(),
            socklen_t(std::mem::size_of::<SOCKADDR_IN>() as i32),
            Some(&mut host),
            None,
            NI_NAMEREQD as i32,
        )
    };
    if status != 0 {
        return None;
    }
    let len = host.iter().position(|&c| c == 0).unwrap_or(host.len());
    let name = String::from_utf16_lossy(&host[..len]);
    let label = name.split('.').next().unwrap_or_default().trim();
    (!label.is_empty() && label != ip).then(|| label.to_string())
}
