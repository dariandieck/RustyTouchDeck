//! Volume mixer: the apps playing on the default output, like the Windows volume mixer.
//!
//! Apps are identified by their lowercase exe file name ("spotify.exe"), system sounds by
//! `SYSTEM`. All sessions of an app are set together. Every thread using these functions
//! must call `crate::platform::com_init()` first.

use std::ffi::c_void;
use std::path::Path;
use std::sync::Mutex;

use anyhow::{Context, Result, anyhow};
use serde::Serialize;
use windows::Win32::Foundation::{CloseHandle, PROPERTYKEY};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance, CoTaskMemFree};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
use windows::Win32::UI::Shell::PropertiesSystem::{GPS_DEFAULT, IPropertyStore, SHGetPropertyStoreFromParsingName};
use windows::Win32::UI::Shell::SHDefExtractIconW;
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};
use windows::core::{GUID, HSTRING, Interface, PWSTR};

pub const SYSTEM: &str = "system";
/// Icons are drawn at about 40 CSS px; this stays sharp on 2x screens.
const ICON_SIZE: u32 = 96;
const PKEY_FILE_DESCRIPTION: PROPERTYKEY =
    PROPERTYKEY { fmtid: GUID::from_u128(0x0cef7d53_fa64_11d1_a203_0000f81fedee), pid: 3 };

#[derive(Serialize)]
pub struct App {
    pub id: String,
    pub name: String,
    /// 0–100, relative to the device volume (as in the Windows mixer).
    pub volume: f32,
    pub muted: bool,
}

struct Session {
    id: String,
    pid: u32,
    control: IAudioSessionControl2,
    volume: ISimpleAudioVolume,
}

/// Live sessions on the default output, system sounds first, then apps by name.
pub fn apps() -> Result<Vec<App>> {
    let mut apps: Vec<App> = Vec::new();
    for s in sessions()? {
        let (volume, muted) = unsafe { (s.volume.GetMasterVolume()? * 100.0, s.volume.GetMute()?.as_bool()) };
        // One entry per app; it counts as muted only when all its sessions are.
        if let Some(app) = apps.iter_mut().find(|a| a.id == s.id) {
            app.muted &= muted;
            continue;
        }
        apps.push(App { name: display_name(&s), id: s.id, volume: volume.round(), muted });
    }
    apps.sort_by_key(|a| (a.id != SYSTEM, a.name.to_lowercase()));
    Ok(apps)
}

pub fn set_volume(app: &str, percent: f32) -> Result<()> {
    let level = (percent / 100.0).clamp(0.0, 1.0);
    for s in app_sessions(app)? {
        unsafe {
            s.volume.SetMasterVolume(level, std::ptr::null())?;
            // Like the Windows mixer: moving the slider of a muted app unmutes it.
            if level > 0.0 {
                s.volume.SetMute(false, std::ptr::null())?;
            }
        }
    }
    Ok(())
}

pub fn toggle_mute(app: &str) -> Result<()> {
    let sessions = app_sessions(app)?;
    let all_muted = sessions.iter().all(|s| unsafe { s.volume.GetMute() }.is_ok_and(|m| m.as_bool()));
    for s in sessions {
        unsafe { s.volume.SetMute(!all_muted, std::ptr::null())? };
    }
    Ok(())
}

/// The app's exe icon as PNG.
pub fn icon(app: &str) -> Result<Vec<u8>> {
    let pid = app_sessions(app)?.first().map(|s| s.pid).context("App not playing")?;
    let path = exe_path(pid).context("Process not accessible")?;
    unsafe { exe_icon(&path) }
}

fn app_sessions(app: &str) -> Result<Vec<Session>> {
    let list: Vec<Session> = sessions()?.into_iter().filter(|s| s.id == app).collect();
    if list.is_empty() {
        return Err(anyhow!("App '{app}' not found in the mixer"));
    }
    Ok(list)
}

fn sessions() -> Result<Vec<Session>> {
    let mut list = Vec::new();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia).context("No default audio device")?;
        let manager = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)?;
        let all = manager.GetSessionEnumerator()?;
        for i in 0..all.GetCount()? {
            let Ok(control) = all.GetSession(i).and_then(|c| c.cast::<IAudioSessionControl2>()) else { continue };
            if control.GetState().is_ok_and(|s| s == AudioSessionStateExpired) {
                continue;
            }
            let pid = control.GetProcessId().unwrap_or(0);
            let id = if control.IsSystemSoundsSession().0 == 0 {
                SYSTEM.to_string()
            } else {
                // Sessions of ended processes can linger until Windows expires them.
                let Some(path) = exe_path(pid) else { continue };
                exe_file_name(&path)
            };
            let Ok(volume) = control.cast::<ISimpleAudioVolume>() else { continue };
            list.push(Session { id, pid, control, volume });
        }
    }
    Ok(list)
}

/// Name set by the app, else the exe's file description ("Spotify"), else the file name.
fn display_name(s: &Session) -> String {
    if s.id == SYSTEM {
        return "System sounds".into();
    }
    let own = unsafe { s.control.GetDisplayName().ok().map(|p| take_string(p)) }.unwrap_or_default();
    // "@dll,-id" names are resource references meant for the mixer itself.
    if !own.is_empty() && !own.starts_with('@') {
        return own;
    }
    let fallback = || s.id.trim_end_matches(".exe").to_string();
    let Some(path) = exe_path(s.pid) else { return fallback() };
    // The shell property lookup takes milliseconds; the mixer page asks every few seconds.
    let mut names = NAMES.lock().unwrap();
    if let Some((_, name)) = names.iter().find(|(p, _)| *p == path) {
        return name.clone();
    }
    let name = file_description(&path).unwrap_or_else(fallback);
    if names.len() >= MAX_NAMES {
        names.clear();
    }
    names.push((path, name.clone()));
    name
}

/// Exe path → display name.
static NAMES: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());
const MAX_NAMES: usize = 64;

unsafe fn take_string(p: PWSTR) -> String {
    unsafe {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as *const c_void));
        s
    }
}

fn exe_path(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(process);
        ok.then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }
}

fn exe_file_name(path: &str) -> String {
    Path::new(path).file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default()
}

fn file_description(path: &str) -> Option<String> {
    unsafe {
        let store: IPropertyStore = SHGetPropertyStoreFromParsingName(&HSTRING::from(path), None, GPS_DEFAULT).ok()?;
        let name = store.GetValue(&PKEY_FILE_DESCRIPTION).ok()?.to_string();
        let name = name.trim();
        (!name.is_empty()).then(|| name.to_string())
    }
}

unsafe fn exe_icon(path: &str) -> Result<Vec<u8>> {
    unsafe {
        let mut icon = HICON::default();
        // Picks the best size in the file and scales it; S_FALSE = the file has no icon.
        let hr = SHDefExtractIconW(&HSTRING::from(path), 0, 0, Some(&mut icon), None, ICON_SIZE);
        if hr.0 != 0 || icon.is_invalid() {
            return Err(anyhow!("No icon in {path}"));
        }
        let rgba = icon_pixels(icon);
        let _ = DestroyIcon(icon);
        let (size, rgba) = rgba?;
        Ok(png(size, size, &rgba))
    }
}

/// Top-down RGBA pixels of a square icon.
unsafe fn icon_pixels(icon: HICON) -> Result<(u32, Vec<u8>)> {
    unsafe {
        let mut info = ICONINFO::default();
        GetIconInfo(icon, &mut info)?;
        let dc = CreateCompatibleDC(None);
        let result = (|| {
            if info.hbmColor.is_invalid() {
                return Err(anyhow!("Monochrome icon"));
            }
            let mut bm = BITMAP::default();
            GetObjectW(info.hbmColor.into(), size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut c_void));
            let size = bm.bmWidth.max(1) as u32;
            let mut pixels = dib(dc, info.hbmColor, size)?;
            // Icons without an alpha channel keep their transparency in the mask (white = transparent).
            if pixels.chunks(4).all(|p| p[3] == 0) {
                let mask = dib(dc, info.hbmMask, size)?;
                for (p, m) in pixels.chunks_mut(4).zip(mask.chunks(4)) {
                    p[3] = if m[0] == 0 { 255 } else { 0 };
                }
            }
            for p in pixels.chunks_mut(4) {
                p.swap(0, 2);
            }
            Ok((size, pixels))
        })();
        let _ = DeleteDC(dc);
        if !info.hbmColor.is_invalid() {
            let _ = DeleteObject(info.hbmColor.into());
        }
        let _ = DeleteObject(info.hbmMask.into());
        result
    }
}

/// BGRA rows of a bitmap, top-down.
unsafe fn dib(dc: HDC, bitmap: HBITMAP, size: u32) -> Result<Vec<u8>> {
    let mut bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size as i32,
            biHeight: -(size as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut pixels = vec![0u8; (size * size * 4) as usize];
    let lines = unsafe { GetDIBits(dc, bitmap, 0, size, Some(pixels.as_mut_ptr().cast()), &mut bmi, DIB_RGB_COLORS) };
    if lines == 0 {
        return Err(anyhow!("Cannot read icon bitmap"));
    }
    Ok(pixels)
}

/// Minimal PNG writer (uncompressed deflate blocks): an icon is ~37 KB and cached by the browser,
/// so a compression crate isn't worth its size.
fn png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let mut raw = Vec::with_capacity(rgba.len() + height as usize);
    for row in rgba.chunks(width as usize * 4) {
        raw.push(0);
        raw.extend_from_slice(row);
    }
    let mut zlib = vec![0x78, 0x01];
    let blocks: Vec<&[u8]> = raw.chunks(0xffff).collect();
    for (i, block) in blocks.iter().enumerate() {
        let len = block.len() as u16;
        zlib.push((i + 1 == blocks.len()) as u8);
        zlib.extend(len.to_le_bytes());
        zlib.extend((!len).to_le_bytes());
        zlib.extend_from_slice(block);
    }
    zlib.extend(adler32(&raw).to_be_bytes());

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend(width.to_be_bytes());
    ihdr.extend(height.to_be_bytes());
    ihdr.extend([8, 6, 0, 0, 0]);

    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    for (kind, data) in [(b"IHDR", &ihdr[..]), (b"IDAT", &zlib[..]), (b"IEND", &[][..])] {
        out.extend((data.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let crc = crc32(&out[start..]);
        out.extend(crc.to_be_bytes());
    }
    out
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in data {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xedb8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checksums() {
        assert_eq!(crc32(b"IEND"), 0xae42_6082);
        assert_eq!(adler32(b"Wikipedia"), 0x11e6_0398);
    }

    #[test]
    fn png_layout() {
        let png = png(2, 1, &[255, 0, 0, 255, 0, 0, 255, 128]);
        assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
        assert!(png.ends_with(&[0xae, 0x42, 0x60, 0x82]));
    }
}
