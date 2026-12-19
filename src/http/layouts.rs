//! Several layouts as `layouts/<name>.json`; the file name is the layout's name. Every device
//! can list, read, create, rename and overwrite them; deleting is only possible on the PC
//! (delete the file). The layout `default` always exists: the server restores it when its file is
//! missing, so it keeps its name.

use std::io::{Error, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;

use super::files;

pub const URL_PREFIX: &str = "/api/layouts/";
pub const DEFAULT_NAME: &str = "default";
const MAX_NAME_CHARS: usize = 40;

fn valid_name(name: &str) -> bool {
    name.chars().count() <= MAX_NAME_CHARS && files::valid_name(name)
}

/// Layout name in a request path, without `URL_PREFIX`.
pub fn name_from_path(path: &str) -> String {
    files::decode_percent(&path[URL_PREFIX.len()..], false)
}

fn file(dir: &Path, name: &str) -> std::io::Result<PathBuf> {
    if !valid_name(name) {
        return Err(Error::new(ErrorKind::InvalidInput, "Invalid layout name"));
    }
    Ok(dir.join(format!("{name}.json")))
}

fn taken(name: &str) -> Error {
    Error::new(ErrorKind::AlreadyExists, format!("Layout “{name}” already exists"))
}

/// Moves the single `layout.json` of older versions to `layouts/default.json`.
pub fn migrate(legacy: &Path, dir: &Path) {
    let target = dir.join(format!("{DEFAULT_NAME}.json"));
    if legacy.exists() && !target.exists() {
        let _ = std::fs::rename(legacy, target);
    }
}

/// Names, the default layout first, then alphabetically.
pub fn list(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = layout_files(dir).into_iter().map(|(name, _)| name).collect();
    names.sort_by_key(|n| (n != DEFAULT_NAME, n.to_lowercase()));
    names
}

pub fn load(dir: &Path, name: &str) -> Option<Vec<u8>> {
    std::fs::read(file(dir, name).ok()?).ok()
}

/// Like `save`, but never overwrites another layout.
pub fn create(dir: &Path, name: &str, layout: &Value) -> std::io::Result<()> {
    if file(dir, name)?.exists() {
        return Err(taken(name));
    }
    save(dir, name, layout)
}

pub fn rename(dir: &Path, from: &str, to: &str) -> std::io::Result<()> {
    if from == DEFAULT_NAME {
        return Err(Error::new(ErrorKind::InvalidInput, "The default layout keeps its name"));
    }
    let (source, target) = (file(dir, from)?, file(dir, to)?);
    // Windows ignores the case, so changing only the case finds the layout itself.
    if target.exists() && from.to_lowercase() != to.to_lowercase() {
        return Err(taken(to));
    }
    std::fs::rename(source, target)
}

pub fn save(dir: &Path, name: &str, layout: &Value) -> std::io::Result<()> {
    let path = file(dir, name)?;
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
            let name = e.file_name().to_string_lossy().strip_suffix(".json")?.to_string();
            valid_name(&name).then(|| (name, e.path()))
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
    use serde_json::json;

    use super::*;

    #[test]
    fn names() {
        for ok in ["default", "New default", "Büro (2)", "v1.2"] {
            assert!(valid_name(ok), "{ok}");
        }
        for bad in ["", "../config", "a/b", "a:b", "what?", " a", "a.", "con", "NUL.x", &"a".repeat(41)] {
            assert!(!valid_name(bad), "{bad}");
        }
        assert_eq!(name_from_path("/api/layouts/New%20default"), "New default");
    }

    #[test]
    fn create_and_rename() {
        let dir = std::env::temp_dir().join(format!("rtd-names-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let l = json!({ "pages": [] });
        save(&dir, "default", &l).unwrap();
        create(&dir, "Work", &l).unwrap();
        create(&dir, "games", &l).unwrap();
        assert!(create(&dir, "work", &l).is_err());
        assert!(rename(&dir, "Work", "Games").is_err());
        assert!(rename(&dir, "default", "x").is_err());
        assert!(rename(&dir, "Work", "a/b").is_err());
        rename(&dir, "Work", "work").unwrap();
        rename(&dir, "work", "Office").unwrap();
        assert_eq!(list(&dir), ["default", "games", "Office"]);
        let _ = std::fs::remove_dir_all(&dir);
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
