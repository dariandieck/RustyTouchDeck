//! Several layouts as `layouts/<id>.json`. Every device can list, read, create and
//! overwrite them; deleting is only possible on the PC (delete the file).
//! The layout `default` always exists: the UI recreates it when its file is missing.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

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

/// What the saved layouts let a device run without the password again: the actions of their
/// buttons as saved, any value for volume sliders, and the controls of mixer and clipboard
/// pages. Rebuilt when a layout file changes (also edits on the PC).
#[derive(Default)]
struct Index {
    actions: Vec<Value>,
    /// Types allowed with any parameters (sliders, mixer page).
    free: Vec<&'static str>,
    clipboard: bool,
}

/// Mixer page: device picker, master row and one row per app (the apps change on their own).
const MIXER_TYPES: [&str; 5] = ["audio.output_set", "audio.volume_set", "audio.mute_toggle", "audio.app_volume", "audio.app_mute_toggle"];

impl Index {
    fn build(dir: &Path) -> Self {
        let mut index = Self::default();
        for (_, path) in layout_files(dir) {
            let Some(layout) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
            for page in layout["pages"].as_array().into_iter().flatten() {
                match page["kind"].as_str() {
                    Some("mixer") => index.free.extend(MIXER_TYPES),
                    Some("clipboard") => index.clipboard = true,
                    _ => {}
                }
                for tile in page["tiles"].as_array().into_iter().flatten() {
                    if tile["action"].is_object() {
                        index.actions.push(tile["action"].clone());
                    }
                    // The browser-only screen slider never reaches the server.
                    if tile["kind"] == "slider" && tile["slider"].as_str().unwrap_or("volume") == "volume" {
                        index.free.push("audio.volume_set");
                    }
                }
            }
        }
        index
    }

    fn allows(&self, action: &Value, clipboard_history: &dyn Fn() -> Vec<String>) -> bool {
        let ty = action["type"].as_str().unwrap_or_default();
        if self.free.contains(&ty) || self.actions.contains(action) {
            return true;
        }
        // Clipboard page: pasting an entry of the PC's own history.
        self.clipboard && ty == "input.paste" && action["text"].as_str().is_some_and(|t| clipboard_history().iter().any(|h| h == t))
    }
}

type Signature = Vec<(PathBuf, Option<std::time::SystemTime>, u64)>;

static INDEX: Mutex<Option<(Signature, Index)>> = Mutex::new(None);

fn layout_files(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut files: Vec<(String, PathBuf)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().strip_suffix(".json")?.to_string();
            valid_id(&id).then(|| (id, e.path()))
        })
        .collect();
    files.sort();
    files
}

/// The action is a button of a saved layout (or a slider/mixer/clipboard control of one).
pub fn allows(dir: &Path, action: &Value, clipboard_history: &dyn Fn() -> Vec<String>) -> bool {
    let signature: Signature = layout_files(dir)
        .into_iter()
        .map(|(_, p)| {
            let meta = std::fs::metadata(&p).ok();
            let modified = meta.as_ref().and_then(|m| m.modified().ok());
            (p, modified, meta.map_or(0, |m| m.len()))
        })
        .collect();
    let mut cached = INDEX.lock().unwrap();
    if cached.as_ref().is_none_or(|(sig, _)| *sig != signature) {
        *cached = Some((signature, Index::build(dir)));
    }
    cached.as_ref().is_some_and(|(_, index)| index.allows(action, clipboard_history))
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

    #[test]
    fn index() {
        let dir = std::env::temp_dir().join(format!("rtd-index-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let layout = json!({ "pages": [
            { "kind": "grid", "tiles": [
                { "kind": "button", "action": { "type": "input.keys", "combo": "ctrl+c" } },
                { "kind": "slider", "slider": "volume" }
            ] },
            { "kind": "clipboard", "tiles": [] }
        ] });
        save(&dir, "default", &layout).unwrap();
        let history = || vec!["copied".to_string()];
        let ok = |a: Value| allows(&dir, &a, &history);
        assert!(ok(json!({ "type": "input.keys", "combo": "ctrl+c" })));
        assert!(!ok(json!({ "type": "input.keys", "combo": "win+r" })));
        assert!(ok(json!({ "type": "audio.volume_set", "value": 42 })));
        assert!(!ok(json!({ "type": "audio.app_volume", "app": "x", "value": 1 })));
        assert!(ok(json!({ "type": "input.paste", "text": "copied" })));
        assert!(!ok(json!({ "type": "input.paste", "text": "other" })));
        // A new page kind takes effect as soon as the file changes.
        save(&dir, "second", &json!({ "pages": [{ "kind": "mixer", "tiles": [] }] })).unwrap();
        assert!(ok(json!({ "type": "audio.app_volume", "app": "x", "value": 1 })));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
