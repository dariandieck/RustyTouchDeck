//! SignalRGB via its local REST API (http://127.0.0.1:16038/api/v1).
//! Docs: https://docs.signalrgb.com/developer/signalrgb-api/lighting
//!
//! Requires SignalRGB Pro and the HTTP API enabled in its settings.

use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, anyhow};
use serde::Serialize;
use serde_json::{Value, json};
use ureq::Agent;

use crate::config::SignalRgbConfig;

static AGENT: LazyLock<Agent> = LazyLock::new(|| {
    Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(3)))
        .http_status_as_error(false)
        .build()
        .into()
});

fn url(cfg: &SignalRgbConfig, path: &str) -> String {
    format!("{}{}", cfg.url.trim_end_matches('/'), path)
}

fn check(mut resp: ureq::http::Response<ureq::Body>) -> Result<Value> {
    let status = resp.status();
    let body: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    if !status.is_success() || body["status"] == "error" {
        let detail = body["errors"][0]["detail"].as_str().unwrap_or("unknown error");
        return Err(anyhow!("SignalRGB {status}: {detail}"));
    }
    Ok(body)
}

fn get(cfg: &SignalRgbConfig, path: &str) -> Result<Value> {
    check(AGENT.get(url(cfg, path)).call().context("SignalRGB not reachable")?)
}

pub fn post(cfg: &SignalRgbConfig, path: &str) -> Result<()> {
    check(AGENT.post(url(cfg, path)).send_empty().context("SignalRGB not reachable")?)?;
    Ok(())
}

fn patch(cfg: &SignalRgbConfig, path: &str, body: Value) -> Result<()> {
    check(AGENT.patch(url(cfg, path)).send_json(body).context("SignalRGB not reachable")?)?;
    Ok(())
}

pub fn set_brightness(cfg: &SignalRgbConfig, value: u8) -> Result<()> {
    patch(cfg, "/api/v1/lighting/global_brightness", json!({ "global_brightness": value.min(100) }))
}

pub fn toggle(cfg: &SignalRgbConfig) -> Result<()> {
    let state = get(cfg, "/api/v1/lighting")?;
    let enabled = state["data"]["attributes"]["enabled"].as_bool().unwrap_or(true);
    patch(cfg, "/api/v1/lighting/enabled", json!({ "enabled": !enabled }))
}

/// Current effect and global brightness, for text values, the RGB brightness slider and the
/// live effect picture.
#[derive(Serialize)]
pub struct RgbState {
    pub effect: Option<String>,
    pub brightness: Option<u8>,
    pub enabled: Option<bool>,
    /// Effect picture (https URL on SignalRGB's image CDN), loaded by the tablet itself.
    pub image: Option<String>,
}

/// Effect ID → picture URL of the last effect, so the picture costs one extra request only
/// when the effect changes.
static IMAGE: Mutex<Option<(String, Option<String>)>> = Mutex::new(None);

pub fn state(cfg: &SignalRgbConfig) -> Result<RgbState> {
    let body = get(cfg, "/api/v1/lighting")?;
    let a = &body["data"]["attributes"];
    let image = body["data"]["id"].as_str().and_then(|id| effect_image(cfg, id));
    Ok(RgbState {
        effect: a["name"].as_str().map(str::to_string),
        brightness: a["global_brightness"].as_u64().map(|v| v.min(100) as u8),
        enabled: a["enabled"].as_bool(),
        image,
    })
}

fn effect_image(cfg: &SignalRgbConfig, id: &str) -> Option<String> {
    if let Some((cached, image)) = IMAGE.lock().unwrap().as_ref()
        && cached == id
    {
        return image.clone();
    }
    let path = format!("/api/v1/lighting/effects/{}", crate::http::files::encode_component(id));
    let image = get(cfg, &path).ok()?["data"]["attributes"]["image"]
        .as_str()
        .filter(|u| u.starts_with("https://"))
        .map(str::to_string);
    *IMAGE.lock().unwrap() = Some((id.to_string(), image.clone()));
    image
}

/// Effect applied last by a button. Without Pro this is the only source for the current
/// effect; it is wrong once the effect is changed on the PC (accepted by the user).
static APPLIED: Mutex<Option<String>> = Mutex::new(None);

/// Applies an effect from `effects` in config.toml via SignalRGB's `signalrgb://` link, which
/// needs no Pro. `silentlaunch` keeps the SignalRGB window closed.
pub fn apply_effect(cfg: &SignalRgbConfig, entry: &str) -> Result<()> {
    if !cfg.effects.iter().any(|e| e == entry) {
        return Err(anyhow!("Effect '{entry}' is not in config.toml"));
    }
    let (name, link) = effect_link(entry);
    super::process::open(&link)?;
    *APPLIED.lock().unwrap() = Some(name.to_string());
    Ok(())
}

/// Effect name and link of a config entry like `Rainbow Rise?speed=20`.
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

/// State from the last applied effect, when the API isn't usable (no Pro).
pub fn applied_state() -> Option<RgbState> {
    let effect = APPLIED.lock().unwrap().clone()?;
    Some(RgbState { effect: Some(effect), brightness: None, enabled: None, image: None })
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
