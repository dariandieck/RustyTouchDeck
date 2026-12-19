//! All actions a button can trigger.
//!
//! Adding a new feature:
//! 1. Add a variant to `Action` (`#[serde(rename = "module.name")]`).
//! 2. In the `match` in `execute`, call a function in the matching module.
//! 3. In the UI, add an entry with the same `type` to `ui/src/actions.ts`.

pub mod audio;
pub mod clipboard;
pub mod input;
pub mod media;
pub mod mixer;
pub mod process;
pub mod rgb;
pub mod sound;

use std::time::Duration;

use anyhow::Result;
use serde::Deserialize;

use crate::config::{Config, ENTRY_KINDS, SecurityConfig};

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
pub enum Action {
    /// Entries of `config.toml` by ID (see config::ENTRY_KINDS).
    #[serde(rename = "program")]
    Program { id: String },
    #[serde(rename = "open")]
    Open { id: String },
    #[serde(rename = "script")]
    Script { id: String },
    /// Web address in the default browser (http/https only).
    #[serde(rename = "url.open")]
    UrlOpen { url: String },

    /// Key combination(s), e.g. "ctrl+shift+esc" or "ctrl+c ctrl+v".
    #[serde(rename = "input.keys")]
    Keys { combo: String },
    /// Types text character by character (Unicode, emojis).
    #[serde(rename = "input.type")]
    TypeText { text: String },
    /// Pastes text via the clipboard (Ctrl+V).
    #[serde(rename = "input.paste")]
    PasteText { text: String },

    #[serde(rename = "media.play_pause")]
    MediaPlayPause,
    #[serde(rename = "media.next")]
    MediaNext,
    #[serde(rename = "media.previous")]
    MediaPrevious,
    #[serde(rename = "media.stop")]
    MediaStop,
    /// Jumps within the playing track (needs a player that allows seeking via Windows).
    #[serde(rename = "media.seek_forward")]
    SeekForward { seconds: f64 },
    #[serde(rename = "media.seek_back")]
    SeekBack { seconds: f64 },

    /// Soundboard: plays a file from the `sounds` folder. `url` is where it came from, so a
    /// lost file can be downloaded again.
    #[serde(rename = "sound.play")]
    SoundPlay {
        file: String,
        url: Option<String>,
        #[serde(default)]
        repeat: sound::Repeat,
        volume: Option<f32>,
        device: Option<String>,
    },

    #[serde(rename = "audio.volume_up")]
    VolumeUp { step: Option<f32> },
    #[serde(rename = "audio.volume_down")]
    VolumeDown { step: Option<f32> },
    /// Volume in percent (0–100).
    #[serde(rename = "audio.volume_set")]
    VolumeSet { value: f32 },
    #[serde(rename = "audio.mute_toggle")]
    MuteToggle,
    #[serde(rename = "audio.mic_toggle")]
    MicToggle,
    /// Sets the output device by (partial) name or ID. Empty = the default output, no change.
    #[serde(rename = "audio.output_set")]
    OutputSet {
        #[serde(default)]
        device: String,
    },
    /// Cycles through output devices. Empty list = all active devices.
    #[serde(rename = "audio.output_cycle")]
    OutputCycle {
        #[serde(default)]
        devices: Vec<String>,
    },
    /// Volume of one app in the mixer (0–100), `app` = lowercase exe name or "system".
    #[serde(rename = "audio.app_volume")]
    AppVolume { app: String, value: f32 },
    #[serde(rename = "audio.app_mute_toggle")]
    AppMuteToggle { app: String },

    /// Next or previous effect of `effects` in config.toml, from the one applied last.
    #[serde(rename = "rgb.next")]
    RgbNext,
    #[serde(rename = "rgb.previous")]
    RgbPrevious,
    /// Random effect of `effects` in config.toml.
    #[serde(rename = "rgb.shuffle")]
    RgbShuffle,
    /// Effect from `effects` in config.toml.
    #[serde(rename = "rgb.apply_effect")]
    RgbApplyEffect { effect: String },

    /// Several actions in a row (macro).
    #[serde(rename = "sequence")]
    Sequence {
        steps: Vec<Action>,
        #[serde(default)]
        delay_ms: u64,
    },
}

pub fn execute(action: &Action, cfg: &Config) -> Result<()> {
    match action {
        Action::Program { id } => process::run_program(id, cfg),
        Action::Open { id } => process::open_target(id, cfg),
        Action::Script { id } => process::run_script(id, cfg),
        Action::UrlOpen { url } => process::open_url(url),

        Action::Keys { combo } => input::send_combo(combo),
        Action::TypeText { text } => input::type_text(text),
        Action::PasteText { text } => clipboard::paste(text),

        Action::MediaPlayPause => input::media(input::MediaKey::PlayPause),
        Action::MediaNext => input::media(input::MediaKey::Next),
        Action::MediaPrevious => input::media(input::MediaKey::Previous),
        Action::MediaStop => input::media(input::MediaKey::Stop),
        Action::SeekForward { seconds } => media::seek(seconds.abs()),
        Action::SeekBack { seconds } => media::seek(-seconds.abs()),

        Action::SoundPlay { file, url, repeat, volume, device } => {
            restore_sound(file, url.as_deref())?;
            sound::play(file, volume.unwrap_or(100.0), device.as_deref(), *repeat)
        }

        Action::VolumeUp { step } => audio::change_volume(step.unwrap_or(5.0)),
        Action::VolumeDown { step } => audio::change_volume(-step.unwrap_or(5.0)),
        Action::VolumeSet { value } => audio::set_volume(*value),
        Action::MuteToggle => audio::toggle_mute(),
        Action::MicToggle => audio::toggle_mic(),
        Action::OutputSet { device } => audio::set_output(device),
        Action::OutputCycle { devices } => audio::cycle_output(devices),
        Action::AppVolume { app, value } => mixer::set_volume(app, *value),
        Action::AppMuteToggle { app } => mixer::toggle_mute(app),

        Action::RgbNext => rgb::step(&cfg.signalrgb, 1),
        Action::RgbPrevious => rgb::step(&cfg.signalrgb, -1),
        Action::RgbShuffle => rgb::shuffle(&cfg.signalrgb),
        Action::RgbApplyEffect { effect } => rgb::apply_effect(&cfg.signalrgb, effect),

        Action::Sequence { steps, delay_ms } => {
            for (i, step) in steps.iter().enumerate() {
                if i > 0 && *delay_ms > 0 {
                    std::thread::sleep(Duration::from_millis(*delay_ms));
                }
                execute(step, cfg)?;
            }
            Ok(())
        }
    }
}

/// Downloads a sound again when its file is gone (data folder deleted, new PC).
fn restore_sound(file: &str, url: Option<&str>) -> Result<()> {
    use crate::http::files;
    let dir = sound::dir()?;
    if !files::valid_name(file) {
        anyhow::bail!("Invalid sound name");
    }
    if let Some(url) = url.filter(|_| !dir.join(file).is_file()) {
        let (name, _) = files::download_sound(dir, url, Some(file))?;
        crate::log::info(&format!("Sound {name} downloaded again from {url}"));
    }
    Ok(())
}

/// All action types except macros, read from serde's list of variants (an unknown type makes
/// it name them all), so no list has to be kept by hand.
pub fn all_types() -> Vec<String> {
    let err = serde_json::from_value::<Action>(serde_json::json!({ "type": "" })).err().map(|e| e.to_string()).unwrap_or_default();
    let list = err.split_once("expected one of").map(|(_, l)| l).unwrap_or_default();
    list.split('`').skip(1).step_by(2).filter(|t| *t != "sequence").map(String::from).collect()
}

/// `allowed_actions` names entries of config.toml by their key (`program.spotify`), everything
/// else by its type.
fn key(action: &serde_json::Value) -> String {
    let ty = action["type"].as_str().unwrap_or_default();
    if ENTRY_KINDS.contains(&ty) { format!("{ty}.{}", action["id"].as_str().unwrap_or_default()) } else { ty.to_string() }
}

/// The action itself, or each step of a macro.
fn steps(action: &serde_json::Value) -> Vec<&serde_json::Value> {
    match action["type"].as_str() {
        Some("sequence") => action["steps"].as_array().into_iter().flatten().flat_map(steps).collect(),
        _ => vec![action],
    }
}

/// Key of the first action or macro step that config.toml doesn't allow.
pub fn blocked(action: &serde_json::Value, security: &SecurityConfig) -> Option<String> {
    let allowed = |a: &serde_json::Value| match a["type"].as_str() {
        Some("url.open") => process::url_allowed(a["url"].as_str().unwrap_or_default(), &security.allowed_urls),
        _ => crate::config::matches(&security.allowed_actions, &key(a)),
    };
    steps(action).into_iter().find(|a| !allowed(a)).map(key)
}

/// Key of the first action or macro step whose entry is not in config.toml (renamed, deleted).
pub fn missing(action: &serde_json::Value, cfg: &Config) -> Option<String> {
    let entries: Vec<String> = cfg.entries().iter().map(|e| e.key()).collect();
    steps(action).into_iter().filter(|a| a["type"].as_str().is_some_and(|t| ENTRY_KINDS.contains(&t))).map(key).find(|k| !entries.contains(k))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn security(allowed: &[String]) -> SecurityConfig {
        SecurityConfig { allowed_actions: allowed.to_vec(), allowed_urls: vec![] }
    }

    #[test]
    fn types() {
        let all = all_types();
        assert!(all.len() > 20, "{all:?}");
        for t in ["program", "open", "script", "url.open", "media.next", "audio.app_volume", "rgb.apply_effect"] {
            assert!(all.iter().any(|a| a == t), "{t} missing in {all:?}");
        }
        assert!(!all.iter().any(|a| a == "sequence"));
    }

    /// An empty or missing device is "Default output", not the first device whose name contains "".
    #[test]
    fn default_output_changes_nothing() {
        for a in [json!({ "type": "audio.output_set" }), json!({ "type": "audio.output_set", "device": " " })] {
            let Action::OutputSet { device } = serde_json::from_value(a).unwrap() else { panic!() };
            assert!(device.trim().is_empty() && audio::set_output(&device).is_ok());
        }
    }

    #[test]
    fn blocking() {
        let allowed = ["media.*", "audio.volume_*", "rgb.next"].map(String::from);
        assert_eq!(blocked(&json!({ "type": "media.next" }), &security(&allowed)), None);
        assert_eq!(blocked(&json!({ "type": "audio.volume_set", "value": 3 }), &security(&allowed)), None);
        assert_eq!(blocked(&json!({ "type": "audio.mute_toggle" }), &security(&allowed)), Some("audio.mute_toggle".into()));
        assert_eq!(blocked(&json!({ "type": "rgb.next_x" }), &security(&allowed)), Some("rgb.next_x".into()));
        let mac = json!({ "type": "sequence", "steps": [{ "type": "media.next" }, { "type": "input.keys", "combo": "win+r" }] });
        assert_eq!(blocked(&mac, &security(&allowed)), Some("input.keys".into()));
        assert_eq!(blocked(&json!({ "type": "input.keys" }), &security(&["*".to_string()])), None);
    }

    #[test]
    fn entries() {
        let entry = |kind: &str, id: &str| json!({ "type": kind, "id": id });
        let allowed = ["program.spotify", "open.steam_*"].map(String::from);
        assert_eq!(blocked(&entry("program", "spotify"), &security(&allowed)), None);
        assert_eq!(blocked(&entry("open", "steam_x"), &security(&allowed)), None);
        assert_eq!(blocked(&entry("program", "spotify2"), &security(&allowed)), Some("program.spotify2".into()));
        assert_eq!(blocked(&entry("script", "spotify"), &security(&allowed)), Some("script.spotify".into()));
        assert_eq!(blocked(&json!({ "type": "program" }), &security(&allowed)), Some("program.".into()));
        let mac = json!({ "type": "sequence", "steps": [entry("program", "spotify"), entry("script", "lock")] });
        assert_eq!(blocked(&mac, &security(&allowed)), Some("script.lock".into()));
        // Addresses have their own list.
        let url = json!({ "type": "sequence", "steps": [{ "type": "url.open", "url": "x.y/z" }] });
        assert_eq!(blocked(&url, &security(&["*".to_string()])), Some("url.open".into()));
        assert_eq!(blocked(&url, &SecurityConfig { allowed_actions: vec![], allowed_urls: vec!["https://x.y/*".into()] }), None);

        let cfg: Config = toml::from_str("password = 'x'\n[program.spotify]\npath = 's.exe'").unwrap();
        assert_eq!(missing(&entry("program", "spotify"), &cfg), None);
        assert_eq!(missing(&mac, &cfg), Some("script.lock".into()));
        assert_eq!(missing(&json!({ "type": "media.next" }), &cfg), None);
    }
}
