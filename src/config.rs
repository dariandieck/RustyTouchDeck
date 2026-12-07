//! Paths and PC-side configuration (`config.toml`).
//!
//! The configuration's modification time is checked on every access and the file is
//! reloaded when needed, so changes take effect without a restart.

use std::collections::BTreeMap;
use std::path::PathBuf;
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
    /// `audio.volume_*`) or `*` for all. Macros need every step allowed.
    pub allowed_actions: Vec<String>,
    /// Subset that still runs while Windows is locked, same patterns.
    pub while_locked: Vec<String>,
}

impl Default for SecurityConfig {
    /// The least dangerous groups: they can't start programs, type or open anything.
    fn default() -> Self {
        Self {
            allowed_actions: ["media.*", "audio.*", "rgb.*"].map(String::from).to_vec(),
            while_locked: ["media.*", "audio.volume_*", "audio.mute_toggle"].map(String::from).to_vec(),
        }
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
# Action types devices may run. "media.*" allows a group, "*" everything; macros need
# every step allowed. All types with their state: tray menu > Action types.
# Riskier groups: program.run, url.open, sound.play, input.* (keys and text can do anything
# a user at the keyboard can).
allowed_actions = ["media.*", "audio.*", "rgb.*"]
# Of those, the ones that still work while Windows is locked (Win+L), same patterns.
while_locked = ["media.*", "audio.volume_*", "audio.mute_toggle"]

# ---------------------------------------------------------------------------
# Actions: programs and scripts the device is allowed to trigger.
# The name in [actions.<id>] is the ID you select in the device editor.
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
