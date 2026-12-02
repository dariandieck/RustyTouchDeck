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
