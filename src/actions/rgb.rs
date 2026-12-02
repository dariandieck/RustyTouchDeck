//! SignalRGB via its local REST API (http://127.0.0.1:16038/api/v1).
//! Docs: https://docs.signalrgb.com/developer/signalrgb-api/lighting
//!
//! Requires SignalRGB Pro and the HTTP API enabled in its settings.

use std::sync::LazyLock;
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


/// Current effect and global brightness, for text values and the RGB brightness slider.
#[derive(Serialize)]
pub struct RgbState {
    pub effect: Option<String>,
    pub brightness: Option<u8>,
    pub enabled: Option<bool>,
}

pub fn state(cfg: &SignalRgbConfig) -> Result<RgbState> {
    let body = get(cfg, "/api/v1/lighting")?;
    let a = &body["data"]["attributes"];
    Ok(RgbState {
        effect: a["name"].as_str().map(str::to_string),
        brightness: a["global_brightness"].as_u64().map(|v| v.min(100) as u8),
        enabled: a["enabled"].as_bool(),
    })
}
