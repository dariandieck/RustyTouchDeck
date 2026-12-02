//! Soundboard: plays files from the `sounds` folder on one background thread, started on
//! first use. Output devices are opened only while something plays on them and closed when
//! it ends, so an idle soundboard holds no audio stream and uses no CPU.

use std::collections::HashMap;
use std::fs::File;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, bail};
use rodio::cpal::traits::HostTrait;
use rodio::{Decoder, DeviceSinkBuilder, MixerDeviceSink, Player, Source};
use serde::{Deserialize, Serialize};

/// How often the thread looks for finished sounds while something plays.
const TICK: Duration = Duration::from_millis(200);

/// What pressing the button again does while its sound still plays.
#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Repeat {
    #[default]
    Restart,
    Overlap,
    Stop,
}

#[derive(Serialize, Clone)]
pub struct Playing {
    pub name: String,
    /// Milliseconds until the end, when the file tells its length.
    pub left_ms: Option<u64>,
}

struct Request {
    name: String,
    path: PathBuf,
    volume: f32,
    device: Option<String>,
    repeat: Repeat,
    done: Sender<Result<()>>,
}

struct Sound {
    name: String,
    device: String,
    player: Player,
    ends: Option<Instant>,
}

static DIR: OnceLock<PathBuf> = OnceLock::new();
static QUEUE: OnceLock<Mutex<Sender<Request>>> = OnceLock::new();
static PLAYING: Mutex<Vec<(String, Option<Instant>)>> = Mutex::new(Vec::new());

pub fn set_dir(dir: PathBuf) {
    let _ = DIR.set(dir);
}

pub fn dir() -> Result<&'static PathBuf> {
    DIR.get().context("Sound folder not set")
}

/// Sounds playing right now, for the active border on their buttons.
pub fn playing() -> Vec<Playing> {
    let now = Instant::now();
    PLAYING
        .lock()
        .unwrap()
        .iter()
        .map(|(name, ends)| Playing {
            name: name.clone(),
            left_ms: ends.map(|e| e.saturating_duration_since(now).as_millis() as u64),
        })
        .collect()
}

/// Whether the soundboard was used since start (only then is its state worth reporting).
pub fn started() -> bool {
    QUEUE.get().is_some()
}

pub fn play(name: &str, volume: f32, device: Option<&str>, repeat: Repeat) -> Result<()> {
    let path = dir()?.join(name);
    if !path.is_file() {
        bail!("Sound '{name}' not found on the PC");
    }
    let queue = QUEUE.get_or_init(|| {
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || run(rx));
        Mutex::new(tx)
    });
    let (done, result) = mpsc::channel();
    let request = Request {
        name: name.to_string(),
        path,
        volume: (volume / 100.0).clamp(0.0, 1.0),
        device: device.map(str::trim).filter(|d| !d.is_empty()).map(str::to_string),
        repeat,
        done,
    };
    queue.lock().unwrap().send(request).map_err(|_| anyhow!("Sound player stopped"))?;
    result.recv().map_err(|_| anyhow!("Sound player stopped"))?
}

fn run(rx: Receiver<Request>) {
    let mut outputs: HashMap<String, MixerDeviceSink> = HashMap::new();
    let mut sounds: Vec<Sound> = Vec::new();
    loop {
        let request = if sounds.is_empty() {
            match rx.recv() {
                Ok(r) => Some(r),
                Err(_) => return,
            }
        } else {
            match rx.recv_timeout(TICK) {
                Ok(r) => Some(r),
                Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        };
        if let Some(r) = request {
            let result = handle(&r, &mut outputs, &mut sounds);
            let _ = r.done.send(result);
        }
        sounds.retain(|s| !s.player.empty());
        outputs.retain(|device, _| sounds.iter().any(|s| s.device == *device));
        *PLAYING.lock().unwrap() = sounds.iter().map(|s| (s.name.clone(), s.ends)).collect();
    }
}

fn handle(r: &Request, outputs: &mut HashMap<String, MixerDeviceSink>, sounds: &mut Vec<Sound>) -> Result<()> {
    let running = sounds.iter().any(|s| s.name == r.name && !s.player.empty());
    if running && r.repeat != Repeat::Overlap {
        for s in sounds.iter().filter(|s| s.name == r.name) {
            s.player.stop();
        }
        sounds.retain(|s| s.name != r.name);
        if r.repeat == Repeat::Stop {
            return Ok(());
        }
    }

    let file = File::open(&r.path).with_context(|| format!("Cannot open '{}'", r.name))?;
    let source = Decoder::try_from(file).map_err(|e| anyhow!("Cannot play '{}': {e}", r.name))?;
    let length = source.total_duration();

    let key = r.device.clone().unwrap_or_default();
    if !outputs.contains_key(&key) {
        let mut output = open_output(r.device.as_deref())?;
        output.log_on_drop(false);
        outputs.insert(key.clone(), output);
    }
    let player = Player::connect_new(outputs[&key].mixer());
    player.set_volume(r.volume);
    player.append(source);
    sounds.push(Sound { name: r.name.clone(), device: key, player, ends: length.map(|d| Instant::now() + d) });
    Ok(())
}

/// Default output, or the first device whose name contains `device` (same rule as
/// "Set output device").
fn open_output(device: Option<&str>) -> Result<MixerDeviceSink> {
    let Some(wanted) = device else {
        return DeviceSinkBuilder::open_default_sink().map_err(|e| anyhow!("No audio output: {e}"));
    };
    let wanted = wanted.to_lowercase();
    let found = rodio::cpal::default_host()
        .output_devices()
        .map_err(|e| anyhow!("Cannot list audio outputs: {e}"))?
        .find(|d| d.to_string().to_lowercase().contains(&wanted))
        .ok_or_else(|| anyhow!("Output device '{wanted}' not found"))?;
    DeviceSinkBuilder::from_device(found)
        .and_then(|b| b.open_stream())
        .map_err(|e| anyhow!("Cannot open output device: {e}"))
}
