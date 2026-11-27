//! SignalRGB via its local REST API (http://127.0.0.1:16038/api/v1).
//! Docs: https://docs.signalrgb.com/developer/signalrgb-api/lighting
//!
//! Most endpoints require SignalRGB Pro and the HTTP API enabled in its settings.
//! As a fallback, effects can also be applied without Pro via the URL scheme
//! `signalrgb://effect/apply/<Name>`.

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

/// The effect list is large according to the docs, hence cached.
static EFFECTS: Mutex<Option<Vec<Effect>>> = Mutex::new(None);

#[derive(Serialize, Clone)]
pub struct Effect {
    pub id: String,
    pub name: String,
}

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

pub fn effects(cfg: &SignalRgbConfig, refresh: bool) -> Result<Vec<Effect>> {
    let mut cache = EFFECTS.lock().unwrap();
    if let (Some(list), false) = (cache.as_ref(), refresh) {
        return Ok(list.clone());
    }
    let body = get(cfg, "/api/v1/lighting/effects")?;
    let mut list: Vec<Effect> = body["data"]["items"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|it| {
                    Some(Effect {
                        id: it["id"].as_str()?.to_string(),
                        name: it["attributes"]["name"].as_str()?.trim().to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    list.sort_by_key(|e| e.name.to_lowercase());
    *cache = Some(list.clone());
    Ok(list)
}

pub fn apply_effect(cfg: &SignalRgbConfig, name: &str) -> Result<()> {
    let wanted = name.trim().to_lowercase();
    let find = |list: &[Effect]| list.iter().find(|e| e.name.to_lowercase() == wanted || e.id == name).cloned();

    let via_api = (|| -> Result<()> {
        let effect = match find(&effects(cfg, false)?) {
            Some(e) => e,
            None => find(&effects(cfg, true)?).ok_or_else(|| anyhow!("Effect '{name}' not found"))?,
        };
        post(cfg, &format!("/api/v1/lighting/effects/{}/apply", encode(&effect.id)))
    })();

    via_api.or_else(|api_err| {
        crate::log::info(&format!("SignalRGB API: {api_err:#}, using URL scheme"));
        super::process::open(&format!("signalrgb://effect/apply/{}", encode(name.trim())))
    })
}

pub fn set_brightness(cfg: &SignalRgbConfig, value: u8) -> Result<()> {
    patch(cfg, "/api/v1/lighting/global_brightness", json!({ "global_brightness": value.min(100) }))
}

pub fn toggle(cfg: &SignalRgbConfig) -> Result<()> {
    let state = get(cfg, "/api/v1/lighting")?;
    let enabled = state["data"]["attributes"]["enabled"].as_bool().unwrap_or(true);
    patch(cfg, "/api/v1/lighting/enabled", json!({ "enabled": !enabled }))
}

/// Percent-encoding for path segments (spaces etc.).
fn encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}
