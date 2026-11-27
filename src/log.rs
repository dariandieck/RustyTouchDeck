//! Minimal file logging (the server has no console).
//! Above `MAX_SIZE` the file is rotated to `.old`.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use windows::Win32::System::SystemInformation::GetLocalTime;

const MAX_SIZE: u64 = 1024 * 1024;

static LOG: Mutex<Option<(PathBuf, File)>> = Mutex::new(None);

pub fn init(path: PathBuf) {
    if let Ok(file) = OpenOptions::new().create(true).append(true).open(&path) {
        *LOG.lock().unwrap() = Some((path, file));
    }
}

pub fn info(msg: &str) {
    write("INFO", msg);
}

pub fn error(msg: &str) {
    write("ERROR", msg);
}

fn write(level: &str, msg: &str) {
    let t = unsafe { GetLocalTime() };
    let line = format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02} {level} {msg}\n",
        t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond
    );
    #[cfg(debug_assertions)]
    eprint!("{line}");

    let mut guard = LOG.lock().unwrap();
    let Some((path, file)) = guard.as_mut() else { return };
    if file.metadata().map(|m| m.len() > MAX_SIZE).unwrap_or(false) {
        let _ = std::fs::rename(&*path, path.with_extension("log.old"));
        if let Ok(new) = OpenOptions::new().create(true).append(true).open(&*path) {
            *file = new;
        }
    }
    let _ = file.write_all(line.as_bytes());
}
