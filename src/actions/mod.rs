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
pub mod process;
pub mod rgb;

use std::time::Duration;

use anyhow::Result;
use serde::Deserialize;

use crate::config::Config;

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
pub enum Action {
    /// Program/script/target from `config.toml` by ID.
    #[serde(rename = "program.run")]
    ProgramRun { id: String },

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
    /// Sets the output device by (partial) name or ID.
    #[serde(rename = "audio.output_set")]
    OutputSet { device: String },
    /// Cycles through output devices. Empty list = all active devices.
    #[serde(rename = "audio.output_cycle")]
    OutputCycle {
        #[serde(default)]
        devices: Vec<String>,
    },

    #[serde(rename = "rgb.brightness")]
    RgbBrightness { value: u8 },
    #[serde(rename = "rgb.toggle")]
    RgbToggle,
    #[serde(rename = "rgb.next")]
    RgbNext,
    #[serde(rename = "rgb.previous")]
    RgbPrevious,
    #[serde(rename = "rgb.shuffle")]
    RgbShuffle,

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
        Action::ProgramRun { id } => process::run(id, cfg),

        Action::Keys { combo } => input::send_combo(combo),
        Action::TypeText { text } => input::type_text(text),
        Action::PasteText { text } => clipboard::paste(text),

        Action::MediaPlayPause => input::media(input::MediaKey::PlayPause),
        Action::MediaNext => input::media(input::MediaKey::Next),
        Action::MediaPrevious => input::media(input::MediaKey::Previous),
        Action::MediaStop => input::media(input::MediaKey::Stop),
        Action::SeekForward { seconds } => media::seek(seconds.abs()),
        Action::SeekBack { seconds } => media::seek(-seconds.abs()),

        Action::VolumeUp { step } => audio::change_volume(step.unwrap_or(5.0)),
        Action::VolumeDown { step } => audio::change_volume(-step.unwrap_or(5.0)),
        Action::VolumeSet { value } => audio::set_volume(*value),
        Action::MuteToggle => audio::toggle_mute(),
        Action::MicToggle => audio::toggle_mic(),
        Action::OutputSet { device } => audio::set_output(device),
        Action::OutputCycle { devices } => audio::cycle_output(devices),

        Action::RgbBrightness { value } => rgb::set_brightness(&cfg.signalrgb, *value),
        Action::RgbToggle => rgb::toggle(&cfg.signalrgb),
        Action::RgbNext => rgb::post(&cfg.signalrgb, "/api/v1/lighting/next"),
        Action::RgbPrevious => rgb::post(&cfg.signalrgb, "/api/v1/lighting/previous"),
        Action::RgbShuffle => rgb::post(&cfg.signalrgb, "/api/v1/lighting/shuffle"),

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
