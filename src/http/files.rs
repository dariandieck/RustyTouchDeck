//! Button images and soundboard sounds: a folder each in the data folder, the file name is
//! the name shown in the UI. Files are never deleted automatically, so the folders work as a
//! library; files the user copies in by hand show up too.
//! Web files are downloaded by the built-in `curl.exe` as a short-lived child process,
//! which keeps HTTP/TLS libraries out of the server process.

use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};

use anyhow::{Context, Result, anyhow, bail};

pub struct Kind {
    /// Used in messages and as the name when the upload has none.
    pub label: &'static str,
    max_upload: usize,
    max_download: &'static str,
    sniff: fn(&[u8]) -> Option<&'static str>,
    /// Extension → MIME type of the files that are listed and served.
    types: &'static [(&'static str, &'static str)],
}

pub const IMAGES: Kind = Kind {
    label: "image",
    // The UI scales images down before uploading, except SVGs and small PNGs.
    max_upload: 1536 * 1024,
    max_download: "20M",
    sniff: sniff_image,
    types: &[("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("webp", "image/webp"), ("svg", "image/svg+xml")],
};

pub const SOUNDS: Kind = Kind {
    label: "sound",
    max_upload: 12 * 1024 * 1024,
    max_download: "20M",
    sniff: sniff_sound,
    types: &[
        ("mp3", "audio/mpeg"),
        ("wav", "audio/wav"),
        ("ogg", "audio/ogg"),
        ("oga", "audio/ogg"),
        ("flac", "audio/flac"),
        ("m4a", "audio/mp4"),
        ("aac", "audio/aac"),
    ],
};

/// Base64 grows the data by a third; the JSON around it is small.
pub fn max_body(kind: &Kind) -> u64 {
    (kind.max_upload as u64) * 4 / 3 + 4096
}

const DOWNLOAD_TIMEOUT_SECS: &str = "20";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_NAME_CHARS: usize = 100;

/// Detects the type from the file header instead of trusting names or headers.
fn sniff_image(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(b"\x89PNG") {
        Some("png")
    } else if b.starts_with(b"\xFF\xD8\xFF") {
        Some("jpg")
    } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("webp")
    } else if is_svg(b) {
        Some("svg")
    } else {
        None
    }
}

fn sniff_sound(b: &[u8]) -> Option<&'static str> {
    if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WAVE" {
        Some("wav")
    } else if b.starts_with(b"OggS") {
        Some("ogg")
    } else if b.starts_with(b"fLaC") {
        Some("flac")
    } else if b.len() > 8 && &b[4..8] == b"ftyp" {
        Some("m4a")
    } else if b.starts_with(b"ID3") {
        Some("mp3")
    } else if b.len() > 1 && b[0] == 0xFF && b[1] & 0xF6 == 0xF0 {
        // ADTS: frame sync with layer bits 00.
        Some("aac")
    } else if b.len() > 1 && b[0] == 0xFF && b[1] & 0xE0 == 0xE0 {
        Some("mp3")
    } else {
        None
    }
}

fn is_svg(bytes: &[u8]) -> bool {
    // Editors put a byte order mark, comments and a doctype in front of the <svg> tag.
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_ascii_lowercase();
    head.trim_start_matches('\u{feff}').trim_start().starts_with('<') && head.contains("<svg")
}

fn bad_char(c: char) -> bool {
    // '%' and '#' would make the URL ambiguous, the rest is forbidden on Windows.
    c.is_control() || r#"<>:"/\|?*%#"#.contains(c)
}

/// A plain file name in the folder: no path parts, nothing Windows treats specially.
pub fn valid_name(name: &str) -> bool {
    const RESERVED: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2",
        "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    let stem = name.split('.').next().unwrap_or("");
    !name.is_empty()
        && name.chars().count() <= MAX_NAME_CHARS + 6
        && !name.chars().any(bad_char)
        && !name.starts_with(['.', ' '])
        && !name.ends_with(['.', ' '])
        && !RESERVED.contains(&stem.trim().to_ascii_uppercase().as_str())
}

/// Turns any wanted name into a valid file name stem (extension removed).
fn clean_stem(wanted: &str, fallback: &str) -> String {
    let base = wanted.rsplit(['/', '\\']).next().unwrap_or("");
    let stem = base.rsplit_once('.').map_or(base, |(s, _)| s);
    let cleaned: String = stem.chars().map(|c| if bad_char(c) { '_' } else { c }).take(MAX_NAME_CHARS).collect();
    let cleaned = cleaned.trim_matches(['.', ' ']);
    if cleaned.is_empty() || !valid_name(&format!("{cleaned}.x")) { fallback.to_string() } else { cleaned.to_string() }
}

fn mime(kind: &Kind, name: &str) -> Option<&'static str> {
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    kind.types.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m)
}

/// Stores the bytes and returns the file name and whether the file is new. Identical content
/// already in the folder is reused; a taken name gets a number.
pub fn store(dir: &Path, kind: &Kind, bytes: &[u8], wanted: Option<&str>) -> Result<(String, bool)> {
    if bytes.len() > kind.max_upload {
        bail!("File too large ({} KB)", bytes.len() / 1024);
    }
    let ext = (kind.sniff)(bytes).ok_or_else(|| anyhow!("Unsupported {} format", kind.label))?;
    if let Some(existing) = find_same(dir, kind, bytes) {
        return Ok((existing, false));
    }
    let stem = clean_stem(wanted.unwrap_or(""), kind.label);
    let mut name = format!("{stem}.{ext}");
    let mut n = 2;
    while dir.join(&name).exists() {
        name = format!("{stem}_{n}.{ext}");
        n += 1;
    }
    std::fs::write(dir.join(&name), bytes).with_context(|| format!("Cannot save {}", kind.label))?;
    Ok((name, true))
}

/// Stores a `data:` URL or plain base64 string.
pub fn store_base64(dir: &Path, kind: &Kind, data: &str, wanted: Option<&str>) -> Result<(String, bool)> {
    let b64 = data.split_once(',').map_or(data, |(_, b)| b);
    let bytes = decode_base64(b64).ok_or_else(|| anyhow!("Invalid base64"))?;
    store(dir, kind, &bytes, wanted)
}

fn find_same(dir: &Path, kind: &Kind, bytes: &[u8]) -> Option<String> {
    std::fs::read_dir(dir).ok()?.flatten().find_map(|e| {
        let name = e.file_name().into_string().ok()?;
        let same = valid_name(&name)
            && mime(kind, &name).is_some()
            && e.metadata().ok()?.len() == bytes.len() as u64
            && std::fs::read(e.path()).ok()? == bytes;
        same.then_some(name)
    })
}

/// Names of all files of this kind, sorted for the picker.
pub fn list(dir: &Path, kind: &Kind) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|e| e.ok()?.file_name().into_string().ok())
                .filter(|n| valid_name(n) && mime(kind, n).is_some())
                .collect()
        })
        .unwrap_or_default();
    names.sort_by_key(|n| n.to_lowercase());
    names
}

/// Reads a stored file. Names are checked strictly, so no path can escape the folder.
pub fn load(dir: &Path, kind: &Kind, name: &str) -> Option<(Vec<u8>, &'static str)> {
    if !valid_name(name) {
        return None;
    }
    let mime = mime(kind, name)?;
    Some((std::fs::read(dir.join(name)).ok()?, mime))
}

/// Downloads a file from the web. Images go back to the UI (it scales them, browsers can't
/// fetch them because of CORS); sounds are stored directly.
pub fn download(dir: &Path, kind: &Kind, url: &str) -> Result<Vec<u8>> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        bail!("Only http(s) URLs are supported");
    }
    let mut rnd = [0u8; 8];
    getrandom::fill(&mut rnd).ok();
    let tmp = dir.join(format!(".download-{:016x}.tmp", u64::from_le_bytes(rnd)));
    let output = Command::new(r"C:\Windows\System32\curl.exe")
        .args(["--silent", "--show-error", "--location", "--fail"])
        .args(["--max-filesize", kind.max_download, "--max-time", DOWNLOAD_TIMEOUT_SECS])
        .args(["--proto", "=http,https", "--user-agent", "Mozilla/5.0 RustyTouchDeck"])
        .arg("--output")
        .arg(&tmp)
        .arg("--url")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .context("curl.exe not available")?;
    let bytes = std::fs::read(&tmp);
    let _ = std::fs::remove_file(&tmp);
    if !output.status.success() {
        bail!("Download failed: {}", String::from_utf8_lossy(&output.stderr).trim());
    }
    bytes.context("Download failed")
}

/// MIME type of image bytes, from their header.
pub fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    mime(&IMAGES, &format!("x.{}", sniff_image(bytes)?))
}

/// A web image for the UI, with its MIME type.
pub fn download_image(dir: &Path, url: &str) -> Result<(Vec<u8>, &'static str)> {
    let bytes = download(dir, &IMAGES, url)?;
    let mime = image_mime(&bytes).ok_or_else(|| anyhow!("The URL does not point to a supported image"))?;
    Ok((bytes, mime))
}

/// Downloads a sound and stores it under the name from the URL (or `wanted`).
pub fn download_sound(dir: &Path, url: &str, wanted: Option<&str>) -> Result<(String, bool)> {
    let bytes = download(dir, &SOUNDS, url)?;
    if sniff_sound(&bytes).is_none() {
        bail!("The URL does not point to a supported sound");
    }
    let from_url = name_from_url(url);
    store(dir, &SOUNDS, &bytes, Some(wanted.unwrap_or(&from_url)))
}

/// Last path segment of a URL, decoded: `https://x/a/Air%20Horn.mp3?x=1` → `Air Horn.mp3`.
pub fn name_from_url(url: &str) -> String {
    let path = url.split(['?', '#']).next().unwrap_or("");
    let last = path.trim_end_matches('/').rsplit('/').next().unwrap_or("");
    decode_percent(last, false)
}

pub fn decode_base64(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return None,
        } as u32)
    }
    let clean: Vec<u8> = s.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=').collect();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    for chunk in clean.chunks(4) {
        let mut n = 0u32;
        for (i, &c) in chunk.iter().enumerate() {
            n |= val(c)? << (18 - 6 * i);
        }
        let bytes = n.to_be_bytes();
        match chunk.len() {
            4 => out.extend_from_slice(&bytes[1..4]),
            3 => out.extend_from_slice(&bytes[1..3]),
            2 => out.push(bytes[1]),
            _ => return None,
        }
    }
    Some(out)
}

/// Decodes `%XX`; `+` means a space only in query strings, not in paths.
pub fn decode_percent(s: &str, plus_is_space: bool) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => match (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                (Some(hi), Some(lo)) => {
                    out.push((hi * 16 + lo) as u8);
                    i += 3;
                    continue;
                }
                _ => out.push(b'%'),
            },
            b'+' if plus_is_space => out.push(b' '),
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Percent-encodes everything but unreserved characters, like `encodeURIComponent`.
pub fn encode_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Changes whenever the file is replaced, for revalidating cached copies.
pub fn etag(dir: &Path, name: &str) -> Option<String> {
    let meta = std::fs::metadata(dir.join(name)).ok()?;
    let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
    Some(format!("\"{modified:x}-{:x}\"", meta.len()))
}

/// Returns the value of `key` from a query string like `a=1&url=...`.
pub fn query_param(query: &str, key: &str) -> Option<String> {
    query
        .split('&')
        .filter_map(|p| p.split_once('='))
        .find(|(k, _)| *k == key)
        .map(|(_, v)| decode_percent(v, true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_roundtrip() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGVsbG8h").unwrap(), b"hello!");
        assert_eq!(decode_base64("aGk").unwrap(), b"hi");
        assert!(decode_base64("a").is_none());
    }

    #[test]
    fn percent() {
        assert_eq!(decode_percent("https%3A%2F%2Fa.b%2Fc%20d.png", true), "https://a.b/c d.png");
        assert_eq!(decode_percent("100%", true), "100%");
        assert_eq!(decode_percent("a+b", false), "a+b");
    }

    #[test]
    fn names() {
        assert!(valid_name("Air Horn (loud).mp3"));
        assert!(valid_name("Größe.png"));
        assert!(!valid_name("../secret.png"));
        assert!(!valid_name("a\\b.png"));
        assert!(!valid_name(".hidden.png"));
        assert!(!valid_name("con.mp3"));
        assert_eq!(clean_stem("C:\\x\\Air: Horn?.MP3", "sound"), "Air_ Horn_");
        assert_eq!(clean_stem("", "sound"), "sound");
        assert_eq!(name_from_url("https://x.y/a/Air%20Horn.mp3?v=1"), "Air Horn.mp3");
    }

    #[test]
    fn image_types() {
        assert_eq!(sniff_image(b"\x89PNG\r\n"), Some("png"));
        assert_eq!(sniff_image(b"GIF89a"), None);
        assert_eq!(sniff_image(b"\xEF\xBB\xBF<?xml version=\"1.0\"?>\n<!-- x -->\n<SVG xmlns=\"a\"/>"), Some("svg"));
        assert_eq!(sniff_image(b"plain text with <svg"), None);
        assert_eq!(mime(&IMAGES, "x.SVG"), Some("image/svg+xml"));
        assert!(mime(&IMAGES, "x.gif").is_none());
    }

    #[test]
    fn names_are_checked() {
        let dir = std::env::temp_dir();
        assert!(load(&dir, &IMAGES, "../secret.png").is_none());
        assert!(load(&dir, &IMAGES, "abc.exe").is_none());
    }
}
