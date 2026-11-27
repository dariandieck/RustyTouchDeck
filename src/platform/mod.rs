//! Windows-specific helpers: COM, single instance, message box, LAN address.

pub mod autostart;
mod icon;
pub mod window;

use std::net::UdpSocket;

use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError, HANDLE};
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_OK, MessageBoxW};
use windows::core::{HSTRING, w};

/// Call once per thread before using audio functions.
pub fn com_init() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

/// Returns `None` if an instance is already running. The handle must live until exit.
pub fn single_instance() -> Option<HANDLE> {
    unsafe {
        let handle = CreateMutexW(None, true, w!("Local\\RustyTouchDeck")).ok()?;
        if GetLastError() == ERROR_ALREADY_EXISTS {
            return None;
        }
        Some(handle)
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
pub fn tablet_url(bind: &str) -> String {
    let port = bind.rsplit(':').next().unwrap_or("8420");
    let host = lan_ip().unwrap_or_else(|| "localhost".into());
    format!("http://{host}:{port}")
}
