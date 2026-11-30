//! Button images. The UI scales images down before uploading, so the server only stores
//! small files under a content-hash name and serves them with permanent caching.
//! Web images are downloaded by the built-in `curl.exe` as a short-lived child process,
//! which keeps HTTP/TLS libraries out of the server process.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, SystemTime};

use anyhow::{Context, Result, anyhow, bail};

pub const URL_PREFIX: &str = "/api/images/";
const MAX_UPLOAD_BYTES: usize = 1536 * 1024;
const MAX_DOWNLOAD: &str = "20M";
const DOWNLOAD_TIMEOUT_SECS: &str = "20";
/// Unreferenced images younger than this are kept: the editor may not have saved them yet.
const ORPHAN_AGE: Duration = Duration::from_secs(3600);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Detects the image type from the file header instead of trusting names or headers.
fn sniff(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG") {
        Some(("png", "image/png"))
    } else if bytes.starts_with(b"\xFF\xD8\xFF") {
        Some(("jpg", "image/jpeg"))
    } else if bytes.starts_with(b"GIF8") {
        Some(("gif", "image/gif"))
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}

fn is_svg(bytes: &[u8]) -> bool {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).to_ascii_lowercase();
    head.trim_start().starts_with('<') && head.contains("<svg")
}

/// Stores a `data:` URL or plain base64 string and returns the URL to reference it
/// and whether the file is new.
pub fn store(dir: &Path, data: &str) -> Result<(String, bool)> {
    let b64 = data.split_once(',').map_or(data, |(_, b)| b);
    let bytes = decode_base64(b64).ok_or_else(|| anyhow!("Invalid base64"))?;
    if bytes.len() > MAX_UPLOAD_BYTES {
        bail!("Image too large ({} KB)", bytes.len() / 1024);
    }
    let (ext, _) = sniff(&bytes).ok_or_else(|| anyhow!("Unsupported image format"))?;
    let mut h = DefaultHasher::new();
    bytes.hash(&mut h);
    let name = format!("{:016x}.{ext}", h.finish());
    let path = dir.join(&name);
    let new = !path.exists();
    if new {
        std::fs::write(&path, &bytes).context("Cannot save image")?;
    }
    Ok((format!("{URL_PREFIX}{name}"), new))
}

/// Names of all stored images, so devices can put back the ones the PC lost.
pub fn list(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .map(|entries| entries.filter_map(|e| e.ok()?.file_name().into_string().ok()).collect())
        .unwrap_or_default()
}

/// Reads a stored image. Names are checked strictly, so no path can escape the folder.
pub fn load(dir: &Path, name: &str) -> Option<(Vec<u8>, &'static str)> {
    let (stem, ext) = name.split_once('.')?;
    if stem.is_empty() || !stem.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mime = match ext {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return None,
    };
    Some((std::fs::read(dir.join(name)).ok()?, mime))
}

/// Downloads an image from the web for the UI, which then scales and uploads it.
/// Browsers can't do this themselves because of CORS.
pub fn download(dir: &Path, url: &str) -> Result<(Vec<u8>, &'static str)> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        bail!("Only http(s) URLs are supported");
    }
    let mut rnd = [0u8; 8];
    getrandom::fill(&mut rnd).ok();
    let tmp = dir.join(format!(".download-{:016x}.tmp", u64::from_le_bytes(rnd)));
    let output = Command::new(r"C:\Windows\System32\curl.exe")
        .args(["--silent", "--show-error", "--location", "--fail"])
        .args(["--max-filesize", MAX_DOWNLOAD, "--max-time", DOWNLOAD_TIMEOUT_SECS])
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
    let bytes = bytes.context("Download failed")?;
    if let Some((_, mime)) = sniff(&bytes) {
        Ok((bytes, mime))
    } else if is_svg(&bytes) {
        Ok((bytes, "image/svg+xml"))
    } else {
        bail!("The URL does not point to an image")
    }
}

/// Deletes images no longer referenced by the layout (and leftover temp files).
pub fn cleanup(dir: &Path, layout_json: &str) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let now = SystemTime::now();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if layout_json.contains(&name) {
            continue;
        }
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .is_ok_and(|t| now.duration_since(t).unwrap_or_default() > ORPHAN_AGE);
        if old && std::fs::remove_file(entry.path()).is_ok() {
            crate::log::info(&format!("Image {name} deleted (no layout uses it)"));
        }
    }
}

fn decode_base64(s: &str) -> Option<Vec<u8>> {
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

/// Decodes `%XX` and `+` in a query parameter value.
pub fn percent_decode(s: &str) -> String {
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
            b'+' => out.push(b' '),
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Returns the value of `key` from a query string like `a=1&url=...`.
pub fn query_param(query: &str, key: &str) -> Option<String> {
    query
        .split('&')
        .filter_map(|p| p.split_once('='))
        .find(|(k, _)| *k == key)
        .map(|(_, v)| percent_decode(v))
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
        assert_eq!(percent_decode("https%3A%2F%2Fa.b%2Fc%20d.png"), "https://a.b/c d.png");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn names_are_checked() {
        let dir = std::env::temp_dir();
        assert!(load(&dir, "../secret.png").is_none());
        assert!(load(&dir, "abc.exe").is_none());
    }
}
