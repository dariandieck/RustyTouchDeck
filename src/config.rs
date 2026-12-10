//! Paths and PC-side configuration (`config.toml`).
//!
//! The configuration's modification time is checked on every access and the file is
//! reloaded when needed, so changes take effect without a restart.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::SystemTime;

use anyhow::{Context, Result};
use serde::Deserialize;

/// Local builds are the dev variant: own data folder, port and autostart entry, so they run
/// next to an installed release without sharing anything. Release builds come from CI.
pub const DEV: bool = option_env!("RTD_DEV").is_some();
pub const APP_NAME: &str = if DEV { "RustyTouchDeck Dev" } else { "RustyTouchDeck" };
const DATA_FOLDER: &str = if DEV { "RustyTouchDeck-dev" } else { "RustyTouchDeck" };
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
    #[serde(default)]
    pub signalrgb: SignalRgbConfig,
    #[serde(default)]
    pub security: SecurityConfig,
    /// Predefined programs/scripts. Key = ID referenced by the tablet.
    #[serde(default)]
    pub actions: BTreeMap<String, ActionDef>,
}

fn default_bind() -> String {
    format!("0.0.0.0:{DEFAULT_PORT}")
}
fn default_clipboard_history() -> usize {
    30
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
    /// `audio.volume_*`) or `*` for all. `program.run.<id>` allows a single program. Macros
    /// need every step allowed.
    pub allowed_actions: Vec<String>,
}

impl Default for SecurityConfig {
    /// The least dangerous groups: they can't start programs, type or open anything.
    fn default() -> Self {
        Self { allowed_actions: ["media.*", "audio.*", "rgb.*"].map(String::from).to_vec() }
    }
}

/// `ty` matches one of the patterns (see SecurityConfig).
pub fn matches(patterns: &[String], ty: &str) -> bool {
    patterns.iter().any(|p| match p.strip_suffix('*') {
        Some(prefix) => ty.starts_with(prefix),
        None => p == ty,
    })
}

#[derive(Debug, Clone, Deserialize)]
pub struct ActionDef {
    pub name: Option<String>,
    #[serde(flatten)]
    pub kind: ActionKind,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ActionKind {
    /// Starts an .exe directly.
    Program {
        path: String,
        #[serde(default)]
        args: Vec<String>,
        cwd: Option<String>,
    },
    /// Opens a file, folder, shortcut or URL (also steam://, discord:// ...) like a double-click.
    Open { target: String },
    /// Runs a script with an interpreter.
    Script {
        shell: Shell,
        file: Option<String>,
        inline: Option<String>,
        #[serde(default)]
        args: Vec<String>,
        cwd: Option<String>,
        #[serde(default = "yes")]
        hidden: bool,
    },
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

/// On first run, creates a commented example configuration with a random password.
/// Returns the password if the file was newly created.
pub fn ensure_default(path: &PathBuf) -> Result<Option<String>> {
    if path.exists() {
        return Ok(None);
    }
    let password = random_password();
    std::fs::write(path, DEFAULT_CONFIG.replace("{PASSWORD}", &password).replace("{PORT}", DEFAULT_PORT))?;
    // The template may hold a fixed password instead of the placeholder.
    Ok(Some(read(path)?.password))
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
    let programs = table.get("actions").and_then(toml::Value::as_table);
    let programs: Vec<&str> = programs.map(|a| a.keys().map(String::as_str).collect()).unwrap_or_default();
    let mut block = action_list(&programs);
    if !has("allowed_actions") {
        block.push(String::new());
        block.push("# Action types devices may run: exact, a group like \"media.*\" or \"*\" for all.".into());
        block.push("# Macros need every step allowed.".into());
        block.push(format!("allowed_actions = {}", toml_list(&defaults.allowed_actions)));
    }
    lines.splice(at..at, block);

    let mut new = lines.join(newline);
    new.push_str(newline);
    new.parse::<toml::Table>().ok().map(|_| new)
}

/// One comment line per group (`media`, `audio` …), wrapped. `programs`: IDs from `[actions]`.
fn action_list(programs: &[&str]) -> Vec<String> {
    let mut types = crate::actions::all_types();
    // A quoted key could hold a line break, which would end the comment.
    types.extend(programs.iter().filter(|id| !id.contains(char::is_control)).map(|id| crate::actions::program_type(id)));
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
    lines.push("# program.run allows all programs, program.run.<id> a single one.".into());
    lines.push("# Riskier: program.run, url.open, sound.play and input.* (keys and text can do".into());
    lines.push("# anything a user at the keyboard can).".into());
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

const DEFAULT_CONFIG: &str = r#"# RustyTouchDeck configuration
# Password for the device.
password = "{PASSWORD}"

# Address and port. 0.0.0.0 = reachable from the whole LAN. Changes require a restart.
bind = "0.0.0.0:{PORT}"

# Number of remembered clipboard entries (RAM only).
clipboard_history = 10

[signalrgb]
# Effects the device can apply, by name as shown in SignalRGB. Next, previous and random
# effect buttons go through this list in its order.
# Parameters may follow the name: "Rainbow Rise?speed=20&reverse=true"
effects = [
  # "Rainbow Rise",
  # "Neon Shift",
]

[security]

# ---------------------------------------------------------------------------
# Actions: programs and scripts the device is allowed to trigger.
# name: shown in the device editor (the ID when missing), can be changed any time.
# <id> in [actions.<id>]: stored in the buttons and used in allowed_actions as
# program.run.<id>. Changing it disconnects existing buttons.
#
# kind = "program"  -> start an .exe directly (path, args, cwd)
# kind = "open"     -> open a file, folder, .lnk or URL (target)
# kind = "script"   -> run a script (shell, file OR inline, args, cwd, hidden)
#                      shell: powershell | pwsh | cmd | python | node | bash
# Put paths in 'single quotes', then backslashes are no problem.
# ---------------------------------------------------------------------------

[actions.notepad]
name = "Notepad"
kind = "program"
path = 'C:\Windows\System32\notepad.exe'

[actions.explorer]
name = "Downloads"
kind = "open"
target = '%USERPROFILE%\Downloads'

[actions.taskmanager]
name = "Task Manager"
kind = "program"
path = 'C:\Windows\System32\Taskmgr.exe'

[actions.spotify]
name = "Spotify"
kind = "program"
path = '%APPDATA%\Spotify\Spotify.exe'

[actions.steam_game]
name = "Clustertruck"
kind = "open"
target = "steam://rungameid/397950"

[actions.lock]
name = "Lock"
kind = "script"
shell = "cmd"
inline = "rundll32.exe user32.dll,LockWorkStation"
"#;

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = "password = \"x\"\n\n[actions.notepad]\nkind = \"program\"\npath = 'n.exe'\n";

    #[test]
    fn adds_section_with_defaults() {
        let new = synced_security(OLD).unwrap();
        let cfg: Config = toml::from_str(&new).unwrap();
        assert_eq!(cfg.security.allowed_actions, SecurityConfig::default().allowed_actions);
        assert!(new.contains("#   media.play_pause, media.next"));
        assert!(new.contains("url.open"));
        assert!(new.contains("program.run, program.run.notepad"));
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

    #[test]
    fn template_parses() {
        let text = DEFAULT_CONFIG.replace("{PASSWORD}", "p").replace("{PORT}", "1");
        let new = synced_security(&text).unwrap();
        let cfg: Config = toml::from_str(&new).unwrap();
        assert_eq!(cfg.security.allowed_actions, SecurityConfig::default().allowed_actions);
    }
}
