//! Several layouts as `layouts/<id>.json`. Every device can list, read, create and
//! overwrite them; deleting is only possible on the PC (delete the file).
//! The layout `default` always exists: the UI recreates it when its file is missing.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

pub const URL_PREFIX: &str = "/api/layouts/";
const DEFAULT_ID: &str = "default";

/// IDs become file names, so only a safe character set is allowed.
fn valid_id(id: &str) -> bool {
    (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

fn file(dir: &Path, id: &str) -> Option<PathBuf> {
    valid_id(id).then(|| dir.join(format!("{id}.json")))
}

/// Moves the single `layout.json` of older versions to `layouts/default.json`.
pub fn migrate(legacy: &Path, dir: &Path) {
    let target = dir.join(format!("{DEFAULT_ID}.json"));
    if legacy.exists() && !target.exists() {
        let _ = std::fs::rename(legacy, target);
    }
}

/// `[{ id, name }]`, the default layout first, then by name.
pub fn list(dir: &Path) -> Vec<Value> {
    let mut items: Vec<(String, String)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let id = name.strip_suffix(".json")?.to_string();
            if !valid_id(&id) {
                return None;
            }
            let layout: Value = serde_json::from_slice(&std::fs::read(entry.path()).ok()?).ok()?;
            let title = layout.get("name").and_then(Value::as_str).filter(|n| !n.trim().is_empty());
            let title = title.map(str::to_string).unwrap_or_else(|| if id == DEFAULT_ID { "Default".into() } else { id.clone() });
            Some((id, title))
        })
        .collect();
    items.sort_by_key(|(id, name)| (id != DEFAULT_ID, name.to_lowercase()));
    items.into_iter().map(|(id, name)| json!({ "id": id, "name": name })).collect()
}

pub fn load(dir: &Path, id: &str) -> Option<Vec<u8>> {
    std::fs::read(file(dir, id)?).ok()
}

pub fn save(dir: &Path, id: &str, layout: &Value) -> std::io::Result<()> {
    let path = file(dir, id).ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "Invalid layout ID"))?;
    // Write to a temp file first, then rename: no half-written layout on crash.
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, layout.to_string())?;
    std::fs::rename(&tmp, &path)
}

/// Text of all layouts, to find out which images are still referenced.
pub fn all_text(dir: &Path) -> String {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
        .filter_map(|e| std::fs::read_to_string(e.path()).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids() {
        assert!(valid_id("default"));
        assert!(valid_id("l-3f2a_9"));
        assert!(!valid_id(""));
        assert!(!valid_id("../config"));
        assert!(!valid_id("A"));
        assert!(!valid_id(&"a".repeat(41)));
    }
}
