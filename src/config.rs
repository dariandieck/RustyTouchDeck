//! Paths and PC-side configuration (`config.toml`).
//!
//! The configuration's modification time is checked on every access and the file is
//! reloaded when needed, so changes take effect without a restart.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::SystemTime;

use anyhow::{Context, Result};
use include_dir::{Dir, include_dir};
use serde::Deserialize;

/// Local builds are the dev variant: own data folder, port and autostart entry, so they run
/// next to an installed release without sharing anything. Release builds come from CI.
pub const DEV: bool = option_env!("RTD_DEV").is_some();
pub const APP_NAME: &str = if DEV { "RustyTouchDeck Dev" } else { "RustyTouchDeck" };
pub const DATA_FOLDER: &str = if DEV { "RustyTouchDeck-dev" } else { "RustyTouchDeck" };
/// Port for new configurations and when `bind` has none.
pub const DEFAULT_PORT: &str = if DEV { "8421" } else { "8420" };
pub const VERSION: &str = if DEV { concat!(env!("CARGO_PKG_VERSION"), "-dev") } else { env!("CARGO_PKG_VERSION") };

/// All file paths. The data folder can be overridden with the env var `RTD_DATA_DIR`,
/// otherwise `%APPDATA%\<DATA_FOLDER>`.
pub struct Paths {
    pub data_dir: PathBuf,
    pub config: PathBuf,
    /// One file per layout: `layouts/<id>.json`.
    pub layouts: PathBuf,
    /// Single layout file of older versions, moved into `layouts` on start.
    pub legacy_layout: PathBuf,
    pub sessions: PathBuf,
    pub images: PathBuf,
    /// Soundboard files.
    pub sounds: PathBuf,
    pub log: PathBuf,
    /// TLS certificate and key (PEM, e.g. from mkcert). Both present = HTTPS.
    pub cert: PathBuf,
    pub key: PathBuf,
    /// Root CA that signed `cert`; served at `/rootCA.crt` so phones can install it.
    pub root_ca: PathBuf,
}

impl Paths {
    pub fn resolve() -> Result<Self> {
        let data_dir = match std::env::var_os("RTD_DATA_DIR") {
            Some(dir) => PathBuf::from(dir),
            None => PathBuf::from(std::env::var_os("APPDATA").context("APPDATA not set")?).join(DATA_FOLDER),
        };
        let images = data_dir.join("images");
        let sounds = data_dir.join("sounds");
        let layouts = data_dir.join("layouts");
        for dir in [&images, &sounds, &layouts] {
            std::fs::create_dir_all(dir).with_context(|| format!("Cannot create data folder {}", dir.display()))?;
        }
        Ok(Self {
            config: data_dir.join("config.toml"),
            layouts,
            legacy_layout: data_dir.join("layout.json"),
            sessions: data_dir.join("sessions.json"),
            images,
            sounds,
            log: data_dir.join("rustytouchdeck.log"),
            cert: data_dir.join("cert.pem"),
            key: data_dir.join("key.pem"),
            root_ca: data_dir.join("rootCA.pem"),
            data_dir,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    pub password: String,
    #[serde(default = "default_bind")]
    pub bind: String,
    #[serde(default = "default_clipboard_history")]
    pub clipboard_history: usize,
    /// Devices signed in at the same time; a new login signs out the one unused the longest.
    #[serde(default = "default_max_devices")]
    pub max_devices: usize,
    #[serde(default)]
    pub signalrgb: SignalRgbConfig,
    #[serde(default)]
    pub security: SecurityConfig,
    /// What devices may start, by ID. `<kind>.<id>` is the key in buttons and `allowed_actions`.
    #[serde(default)]
    pub program: BTreeMap<String, Program>,
    #[serde(default)]
    pub open: BTreeMap<String, Open>,
    #[serde(default)]
    pub script: BTreeMap<String, Script>,
}

fn default_bind() -> String {
    format!("0.0.0.0:{DEFAULT_PORT}")
}
fn default_clipboard_history() -> usize {
    30
}
fn default_max_devices() -> usize {
    3
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SignalRgbConfig {
    /// Effects buttons may apply via the `signalrgb://` link, by name as SignalRGB shows it,
    /// optionally followed by `?param=value&...`. Next, previous and random pick from here.
    #[serde(default)]
    pub effects: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct SecurityConfig {
    /// Action types devices may run: exact (`media.next`), a prefix with `*` (`media.*`,
    /// `audio.volume_*`) or `*` for all. Entries of this file by their key
    /// (`program.spotify`, `open.*`). Macros need every step allowed.
    pub allowed_actions: Vec<String>,
    /// Addresses `url.open` may open (see process::url_allowed). The only list that counts for
    /// it: `allowed_actions` doesn't cover `url.open`, not even with `*`.
    pub allowed_urls: Vec<String>,
}

impl Default for SecurityConfig {
    /// The least dangerous groups: they can't start programs, type or open anything.
    fn default() -> Self {
        Self { allowed_actions: ["media.*", "audio.*", "rgb.*"].map(String::from).to_vec(), allowed_urls: Vec::new() }
    }
}

/// `ty` matches one of the patterns (see SecurityConfig).
pub fn matches(patterns: &[String], ty: &str) -> bool {
    patterns.iter().any(|p| match p.strip_suffix('*') {
        Some(prefix) => ty.starts_with(prefix),
        None => p == ty,
    })
}

/// Tables of config.toml with entries a device can start; also the action types.
pub const ENTRY_KINDS: [&str; 3] = ["program", "open", "script"];

pub struct Entry<'a> {
    pub kind: &'static str,
    pub id: &'a str,
    pub name: &'a str,
}

impl Entry<'_> {
    pub fn key(&self) -> String {
        format!("{}.{}", self.kind, self.id)
    }
}

impl Config {
    pub fn entries(&self) -> Vec<Entry<'_>> {
        fn list<'a, T>(kind: &'static str, map: &'a BTreeMap<String, T>, name: fn(&T) -> &Option<String>) -> impl Iterator<Item = Entry<'a>> {
            map.iter().map(move |(id, def)| Entry { kind, id, name: name(def).as_deref().unwrap_or(id) })
        }
        list("program", &self.program, |d| &d.name)
            .chain(list("open", &self.open, |d| &d.name))
            .chain(list("script", &self.script, |d| &d.name))
            .collect()
    }
}

/// Starts an .exe directly.
#[derive(Debug, Clone, Deserialize)]
pub struct Program {
    pub name: Option<String>,
    pub path: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub cwd: Option<String>,
}

/// Opens a file, folder, shortcut or URL (also steam://, discord:// ...) like a double-click.
#[derive(Debug, Clone, Deserialize)]
pub struct Open {
    pub name: Option<String>,
    pub target: String,
}

/// Runs a script with an interpreter.
#[derive(Debug, Clone, Deserialize)]
pub struct Script {
    pub name: Option<String>,
    pub shell: Shell,
    pub file: Option<String>,
    pub inline: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    pub cwd: Option<String>,
    #[serde(default = "yes")]
    pub hidden: bool,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shell {
    Powershell,
    Pwsh,
    Cmd,
    Python,
    Node,
    Bash,
}

/// Holds the current configuration and reloads it as soon as the file changes.
pub struct ConfigStore {
    path: PathBuf,
    inner: RwLock<(Arc<Config>, Option<SystemTime>)>,
}

impl ConfigStore {
    pub fn load(path: PathBuf) -> Result<Self> {
        let mtime = modified(&path);
        let cfg = read(&path)?;
        Ok(Self { path, inner: RwLock::new((Arc::new(cfg), mtime)) })
    }

    /// Returns the current configuration. If the new file is invalid, the old one stays active.
    pub fn get(&self) -> Arc<Config> {
        let mtime = modified(&self.path);
        {
            let guard = self.inner.read().unwrap();
            if guard.1 == mtime {
                return guard.0.clone();
            }
        }
        let mut guard = self.inner.write().unwrap();
        guard.1 = mtime;
        match read(&self.path) {
            Ok(cfg) => {
                crate::log::info("Configuration reloaded");
                guard.0 = Arc::new(cfg);
            }
            Err(e) => crate::log::error(&format!("Invalid configuration, keeping the old one: {e:#}")),
        }
        guard.0.clone()
    }
}

fn modified(path: &PathBuf) -> Option<SystemTime> {
    std::fs::metadata(path).and_then(|m| m.modified()).ok()
}

fn read(path: &PathBuf) -> Result<Config> {
    let text = std::fs::read_to_string(path).with_context(|| format!("Cannot read {}", path.display()))?;
    toml::from_str(&text).with_context(|| format!("{} is invalid", path.display()))
}

/// What a new data folder starts with, in the same structure. The UI uses the same layout file
/// for "New from default" and "Reset to default".
static DEFAULTS: Dir = include_dir!("$CARGO_MANIFEST_DIR/defaults");
/// `{PASSWORD}` and `{PORT}` are filled in by `ensure_default`.
const DEFAULT_CONFIG: &str = include_str!("../defaults/config.toml");

/// Writes the default layout, images and sounds that are missing; existing files stay as they are.
/// Runs on every start and when a device asks for the default layout and it is gone.
pub fn restore_files(data_dir: &Path) {
    for file in DEFAULTS.dirs().flat_map(Dir::files) {
        let path = data_dir.join(file.path());
        if path.exists() {
            continue;
        }
        let folder = path.parent().unwrap_or(data_dir);
        match std::fs::create_dir_all(folder).and_then(|_| std::fs::write(&path, file.contents())) {
            Ok(()) => crate::log::info(&format!("Created {}", file.path().display())),
            Err(e) => crate::log::error(&format!("Cannot create {}: {e}", path.display())),
        }
    }
}

/// On first run, creates a commented example configuration with a random password.
/// Returns whether the file was newly created.
pub fn ensure_default(path: &PathBuf) -> Result<bool> {
    if path.exists() {
        return Ok(false);
    }
    std::fs::write(path, DEFAULT_CONFIG.replace("{PASSWORD}", &random_password()).replace("{PORT}", DEFAULT_PORT))?;
    Ok(true)
}

const LIST_START: &str = "# All action types (this list is rewritten on every start):";
const LIST_END: &str = "# (end of the list)";
const LIST_WIDTH: usize = 92;
const LOCKED_COMMENT: &str = "# Of those, the ones that still work while Windows is locked (Win+L).";

/// Keeps `[security]` in config.toml complete: the list of all action types as comments,
/// rewritten on every start so it never needs hand care, and the default `allowed_actions`
/// when it is missing, so the default is visible in the file.
pub fn sync_security(path: &Path) -> Result<()> {
    let text = std::fs::read_to_string(path)?;
    if let Some(new) = synced_security(&text)
        && new != text
    {
        std::fs::write(path, new)?;
    }
    Ok(())
}

/// None when the file can't be updated safely (invalid TOML, `[security]` written another way).
fn synced_security(text: &str) -> Option<String> {
    let table = text.parse::<toml::Table>().ok()?;
    let section = table.get("security").and_then(toml::Value::as_table);
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.lines().map(String::from).collect();

    if let Some(start) = lines.iter().position(|l| l == LIST_START)
        && let Some(len) = lines[start..].iter().position(|l| l == LIST_END)
    {
        lines.drain(start..=start + len);
    }
    // Written by an earlier version; actions are now refused entirely while Windows is locked.
    lines.retain(|l| !l.starts_with("while_locked") && l != LOCKED_COMMENT);
    let at = match lines.iter().position(|l| l.trim() == "[security]") {
        Some(i) => i + 1,
        None if section.is_some() => return None,
        None => {
            if lines.last().is_some_and(|l| !l.trim().is_empty()) {
                lines.push(String::new());
            }
            lines.push("[security]".into());
            lines.len()
        }
    };

    let defaults = SecurityConfig::default();
    let has = |key: &str| section.is_some_and(|s| s.contains_key(key));
    let entries = ENTRY_KINDS.iter().flat_map(|kind| {
        let ids = table.get(*kind).and_then(toml::Value::as_table).map(|t| t.keys().cloned().collect::<Vec<_>>()).unwrap_or_default();
        ids.into_iter().map(move |id| format!("{kind}.{id}"))
    });
    let mut block = action_list(entries.collect());
    if !has("allowed_actions") {
        block.push(String::new());
        block.push("# Action types devices may run: exact, a group like \"media.*\" or \"*\" for all.".into());
        block.push("# Macros need every step allowed.".into());
        block.push(format!("allowed_actions = {}", toml_list(&defaults.allowed_actions)));
    }
    if !has("allowed_urls") {
        block.push(String::new());
        block.push("# Web addresses buttons may open (url.open): exact, or a beginning with * at the end.".into());
        block.push("allowed_urls = [".into());
        block.push("  # \"https://github.com/*\",".into());
        block.push("]".into());
    }
    lines.splice(at..at, block);

    let mut new = lines.join(newline);
    new.push_str(newline);
    new.parse::<toml::Table>().ok().map(|_| new)
}

/// One comment line per group (`media`, `audio` …), wrapped. `entries`: keys of this file's
/// programs, targets and scripts, listed instead of their types.
fn action_list(entries: Vec<String>) -> Vec<String> {
    // A quoted key could hold a line break, which would end the comment.
    let mut types: Vec<String> = entries.into_iter().filter(|key| !key.contains(char::is_control)).collect();
    types.extend(crate::actions::all_types().into_iter().filter(|t| !ENTRY_KINDS.contains(&t.as_str()) && t != "url.open"));
    let mut groups: Vec<Vec<String>> = Vec::new();
    for t in types {
        let group = t.split('.').next().unwrap_or_default().to_string();
        match groups.iter_mut().find(|g| g[0].split('.').next() == Some(group.as_str())) {
            Some(g) => g.push(t),
            None => groups.push(vec![t]),
        }
    }
    let mut lines = vec![LIST_START.to_string()];
    for group in groups {
        let mut line = String::from("#  ");
        for (i, t) in group.iter().enumerate() {
            let sep = if i == 0 { " " } else { ", " };
            if line.len() + sep.len() + t.len() > LIST_WIDTH {
                lines.push(format!("{line},"));
                line = format!("#     {t}");
            } else {
                line.push_str(sep);
                line.push_str(t);
            }
        }
        lines.push(line);
    }
    lines.push("# program.*, open.* and script.* allow all entries of this file of that kind.".into());
    lines.push("# Riskier: program.*, open.*, script.*, sound.play and input.* (keys and text can do".into());
    lines.push("# anything a user at the keyboard can). url.open has its own list, allowed_urls.".into());
    lines.push(LIST_END.into());
    lines
}

fn toml_list(items: &[String]) -> String {
    format!("[{}]", items.iter().map(|i| format!("\"{i}\"")).collect::<Vec<_>>().join(", "))
}

fn random_password() -> String {
    const ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
    let mut bytes = [0u8; 10];
    getrandom::fill(&mut bytes).expect("Random source unavailable");
    bytes.iter().map(|b| ALPHABET[*b as usize % ALPHABET.len()] as char).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = "password = \"x\"\n\n[program.notepad]\npath = 'n.exe'\n\n[script.lock]\nshell = \"cmd\"\n";

    #[test]
    fn adds_section_with_defaults() {
        let new = synced_security(OLD).unwrap();
        let cfg: Config = toml::from_str(&new).unwrap();
        assert_eq!(cfg.security.allowed_actions, SecurityConfig::default().allowed_actions);
        assert!(new.contains("#   media.play_pause, media.next"));
        assert!(!new.contains("#   url.open") && cfg.security.allowed_urls.is_empty());
        assert!(new.contains("#   program.notepad\n#   script.lock\n"));
        let keys: Vec<String> = cfg.entries().iter().map(Entry::key).collect();
        assert_eq!(keys, ["program.notepad", "script.lock"]);
        // Stable: a second start changes nothing.
        assert_eq!(synced_security(&new).unwrap(), new);
    }

    #[test]
    fn keeps_user_values_and_refreshes_list() {
        let text = "password = \"x\"\r\n[security]\r\n# All action types (this list is rewritten on every start):\r\n#   old.type\r\n# (end of the list)\r\nallowed_actions = [\"*\"]\r\n# Of those, the ones that still work while Windows is locked (Win+L).\r\nwhile_locked = [\"media.*\"]\r\n";
        let new = synced_security(text).unwrap();
        assert!(!new.contains("old.type"));
        assert!(new.contains("allowed_actions = [\"*\"]\r\n"));
        assert_eq!(new.matches("allowed_actions").count(), 1);
        assert!(!new.contains("while_locked") && !new.contains("Win+L"));
        assert!(!new.contains("\n\n") && new.contains("\r\n"));
    }

    #[test]
    fn leaves_unusual_files_alone() {
        assert!(synced_security("password = \"x\"\nsecurity = { allowed_actions = [] }\n").is_none());
        assert!(synced_security("not toml [").is_none());
    }

    fn template() -> Config {
        let text = DEFAULT_CONFIG.replace("{PASSWORD}", "p").replace("{PORT}", "1");
        toml::from_str(&synced_security(&text).unwrap()).unwrap()
    }

    #[test]
    fn template_parses() {
        let cfg = template();
        assert_eq!((cfg.password.as_str(), cfg.bind.as_str()), ("p", "0.0.0.0:1"));
        assert!(!cfg.security.allowed_actions.is_empty());
    }

    /// The default layout only uses entries, pictures and sounds that come with it, and no
    /// audio device by name, since those differ on every PC.
    #[test]
    fn default_layout_is_complete() {
        let cfg = template();
        let keys: Vec<String> = cfg.entries().iter().map(Entry::key).collect();
        let file = |folder: &str, name: &str| DEFAULTS.get_file(format!("{folder}/{name}")).is_some();
        let layout: serde_json::Value = serde_json::from_slice(DEFAULTS.get_file("layouts/default.json").unwrap().contents()).unwrap();
        for tile in layout["pages"].as_array().unwrap().iter().flat_map(|p| p["tiles"].as_array().unwrap()) {
            let action = &tile["action"];
            let ty = action["type"].as_str().unwrap_or_default();
            assert!(action["device"].as_str().unwrap_or_default().is_empty() && action["devices"].as_array().is_none_or(Vec::is_empty), "{action}");
            if ENTRY_KINDS.contains(&ty) {
                let key = format!("{ty}.{}", action["id"].as_str().unwrap());
                assert!(keys.contains(&key), "{key}");
            }
            if ty == "sound.play" {
                let name = action["file"].as_str().unwrap();
                assert!(file("sounds", name), "{name}");
            }
            // Pictures with a web address are downloaded by the UI.
            if let Some(image) = tile["image"].as_str().filter(|_| tile["imageUrl"].is_null()) {
                let name = crate::http::files::decode_percent(image.strip_prefix("/api/images/").unwrap(), false);
                assert!(file("images", &name), "{name}");
            }
        }
    }

    #[test]
    fn restores_only_missing_files() {
        let dir = std::env::temp_dir().join(format!("rtd-defaults-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("layouts")).unwrap();
        std::fs::write(dir.join("layouts/default.json"), "mine").unwrap();
        restore_files(&dir);
        assert_eq!(std::fs::read(dir.join("layouts/default.json")).unwrap(), b"mine");
        assert!(dir.join("images/Notepad.svg").exists() && !dir.join("config.toml").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
