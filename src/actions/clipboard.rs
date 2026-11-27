//! Clipboard read/write and a separate text history (RAM only).
//!
//! The history is filled by the background window (`platform::window`) via
//! `on_clipboard_changed` on every clipboard change.

use std::collections::VecDeque;
use std::ffi::c_void;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use anyhow::{Result, anyhow};
use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
use windows::Win32::System::DataExchange::*;
use windows::Win32::System::Memory::*;
use windows::core::w;

const CF_UNICODETEXT: u32 = 13;
/// Larger entries are not added to the history.
const MAX_ENTRY_CHARS: usize = 20_000;

static HISTORY: Mutex<VecDeque<String>> = Mutex::new(VecDeque::new());
static MAX_ENTRIES: AtomicUsize = AtomicUsize::new(30);

pub fn set_max_entries(n: usize) {
    MAX_ENTRIES.store(n, Ordering::Relaxed);
    HISTORY.lock().unwrap().truncate(n);
}

pub fn history() -> Vec<String> {
    HISTORY.lock().unwrap().iter().cloned().collect()
}

pub fn clear_history() {
    HISTORY.lock().unwrap().clear();
}

/// Puts the text on the clipboard and presses Ctrl+V.
pub fn paste(text: &str) -> Result<()> {
    set_text(text)?;
    std::thread::sleep(Duration::from_millis(30));
    super::input::ctrl_v()
}

pub fn on_clipboard_changed(hwnd: HWND) {
    let Some(text) = (unsafe { read_text(hwnd) }) else { return };
    if text.trim().is_empty() || text.chars().count() > MAX_ENTRY_CHARS {
        return;
    }
    let mut hist = HISTORY.lock().unwrap();
    hist.retain(|t| *t != text);
    hist.push_front(text);
    hist.truncate(MAX_ENTRIES.load(Ordering::Relaxed));
}

/// Opens the clipboard, retrying briefly if another program holds it.
unsafe fn open(hwnd: HWND) -> Result<()> {
    for _ in 0..10 {
        if unsafe { OpenClipboard(Some(hwnd)) }.is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    Err(anyhow!("Clipboard is busy"))
}

/// Password managers mark sensitive content with these formats. Such entries
/// never enter the history.
unsafe fn is_excluded() -> bool {
    unsafe {
        let exclude = RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"));
        let viewer_ignore = RegisterClipboardFormatW(w!("Clipboard Viewer Ignore"));
        if IsClipboardFormatAvailable(exclude).is_ok() || IsClipboardFormatAvailable(viewer_ignore).is_ok() {
            return true;
        }
        let can_include = RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory"));
        if IsClipboardFormatAvailable(can_include).is_ok() {
            if let Ok(h) = GetClipboardData(can_include) {
                let ptr = GlobalLock(HGLOBAL(h.0)) as *const u32;
                let allowed = !ptr.is_null() && *ptr != 0;
                let _ = GlobalUnlock(HGLOBAL(h.0));
                return !allowed;
            }
        }
        false
    }
}

unsafe fn read_text(hwnd: HWND) -> Option<String> {
    unsafe {
        open(hwnd).ok()?;
        let result = (|| {
            if is_excluded() || IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
                return None;
            }
            let h = GetClipboardData(CF_UNICODETEXT).ok()?;
            let hg = HGLOBAL(h.0);
            let ptr = GlobalLock(hg) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let max = GlobalSize(hg) / 2;
            let mut len = 0;
            while len < max && *ptr.add(len) != 0 {
                len += 1;
            }
            let text = String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len));
            let _ = GlobalUnlock(hg);
            Some(text)
        })();
        let _ = CloseClipboard();
        result
    }
}

pub fn set_text(text: &str) -> Result<()> {
    let hwnd = crate::platform::window::hwnd().ok_or_else(|| anyhow!("Background window missing"))?;
    let wide: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
    unsafe {
        open(hwnd)?;
        let result = (|| -> Result<()> {
            EmptyClipboard()?;
            let bytes = wide.len() * 2;
            let hg = GlobalAlloc(GMEM_MOVEABLE, bytes)?;
            let dst = GlobalLock(hg) as *mut u16;
            if dst.is_null() {
                let _ = GlobalFree(Some(hg));
                return Err(anyhow!("GlobalLock failed"));
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
            let _ = GlobalUnlock(hg);
            // On success the system owns the memory, otherwise free it ourselves.
            if SetClipboardData(CF_UNICODETEXT, Some(HANDLE(hg.0 as *mut c_void))).is_err() {
                let _ = GlobalFree(Some(hg));
                return Err(anyhow!("SetClipboardData failed"));
            }
            Ok(())
        })();
        let _ = CloseClipboard();
        result
    }
}
