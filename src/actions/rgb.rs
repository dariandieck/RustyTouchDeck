//! SignalRGB effects via its `signalrgb://` link, which the free version accepts.
//! Docs: https://docs.signalrgb.com/v2.2.27.0/troubleshooting/application-urls
//!
//! The link only applies effects; nothing can be read back. The effects come from `effects`
//! in config.toml, and the current one is the effect a button applied last.

use std::sync::Mutex;

use anyhow::{Result, anyhow};
use serde::Serialize;

use crate::config::SignalRgbConfig;

#[derive(Serialize)]
pub struct RgbState {
    pub effect: Option<String>,
}

/// Config entry applied last. It is wrong once the effect is changed on the PC and empty after
/// a restart (accepted by the user).
static APPLIED: Mutex<Option<String>> = Mutex::new(None);

pub fn state() -> RgbState {
    RgbState { effect: APPLIED.lock().unwrap().as_deref().map(|e| effect_link(e).0.to_string()) }
}

/// Applies an effect from `effects` in config.toml.
pub fn apply_effect(cfg: &SignalRgbConfig, entry: &str) -> Result<()> {
    if !cfg.effects.iter().any(|e| e == entry) {
        return Err(anyhow!("Effect '{entry}' is not in config.toml"));
    }
    apply(entry)
}

/// Next (`step` 1) or previous (-1) effect of the list, from the one applied last.
pub fn step(cfg: &SignalRgbConfig, step: isize) -> Result<()> {
    let list = effects(cfg)?;
    let current = APPLIED.lock().unwrap().as_ref().and_then(|a| list.iter().position(|e| e == a));
    let next = match current {
        Some(i) => (i as isize + step).rem_euclid(list.len() as isize) as usize,
        // Nothing applied yet: forward starts at the first, backward at the last.
        None if step > 0 => 0,
        None => list.len() - 1,
    };
    apply(&list[next])
}

/// A random effect of the list, never the current one when there are others.
pub fn shuffle(cfg: &SignalRgbConfig) -> Result<()> {
    let list = effects(cfg)?;
    let current = APPLIED.lock().unwrap().clone();
    let others: Vec<&String> = list.iter().filter(|e| Some(*e) != current.as_ref()).collect();
    let pool = if others.is_empty() { list.iter().collect() } else { others };
    let mut bytes = [0u8; 4];
    getrandom::fill(&mut bytes).map_err(|e| anyhow!("No random source: {e}"))?;
    apply(pool[u32::from_le_bytes(bytes) as usize % pool.len()])
}

fn effects(cfg: &SignalRgbConfig) -> Result<&[String]> {
    if cfg.effects.is_empty() {
        return Err(anyhow!("No effects in config.toml"));
    }
    Ok(&cfg.effects)
}

fn apply(entry: &str) -> Result<()> {
    super::process::open(&effect_link(entry).1)?;
    *APPLIED.lock().unwrap() = Some(entry.to_string());
    Ok(())
}

/// Effect name and link of a config entry like `Rainbow Rise?speed=20`. `silentlaunch` keeps
/// the SignalRGB window closed.
fn effect_link(entry: &str) -> (&str, String) {
    let (name, params) = entry.split_once('?').unwrap_or((entry, ""));
    let name = name.trim();
    let mut link = format!("signalrgb://effect/apply/{}?-silentlaunch-", crate::http::files::encode_component(name));
    if !params.trim().is_empty() {
        link.push('&');
        link.push_str(params.trim());
    }
    (name, link)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links() {
        assert_eq!(effect_link("Neon Shift"), ("Neon Shift", "signalrgb://effect/apply/Neon%20Shift?-silentlaunch-".to_string()));
        assert_eq!(
            effect_link("Rainbow Rise ?speed=20&reverse=true"),
            ("Rainbow Rise", "signalrgb://effect/apply/Rainbow%20Rise?-silentlaunch-&speed=20&reverse=true".to_string())
        );
    }
}
