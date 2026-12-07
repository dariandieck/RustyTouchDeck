//! Windows-specific helpers: COM, single instance, message box, LAN address.

pub mod autostart;
pub mod window;

use std::hash::{DefaultHasher, Hash, Hasher};
use std::net::UdpSocket;
use std::path::Path;

use windows::Win32::Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE};
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::System::Threading::{CreateMutexW, OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};
use windows::Win32::UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_OK, MessageBoxW};
use windows::core::HSTRING;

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
