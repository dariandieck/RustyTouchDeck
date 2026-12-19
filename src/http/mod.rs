//! HTTP server (tiny_http, synchronous) with a few fixed worker threads.
//!
//! New API route: add it to the `match` in `route`.

pub mod approval;
pub mod auth;
pub mod files;
pub mod layouts;
mod static_files;
pub mod tls;

use std::io::Read;
use std::panic::AssertUnwindSafe;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow};
use serde::Deserialize;
use serde_json::{Value, json};
use tiny_http::{Header, Method, Request, Response, Server, SslConfig};

use crate::actions::{self, Action, audio, clipboard, media, mixer, rgb, sound};
use crate::app::App;
use crate::config::{Config, ENTRY_KINDS};
use crate::log;
use approval::{Outcome, Phase, Purpose};

/// A tablet needs little parallelism; 3 threads keep a slow macro
/// or a SignalRGB timeout from blocking everything.
const WORKERS: usize = 3;
const MAX_BODY: u64 = 2 * 1024 * 1024;
const IMAGE_PREFIX: &str = "/api/images/";
/// An SVG may contain scripts. They never run in an <img>, but would with the device's session
/// when the file's address is opened directly; this blocks them and everything loaded from outside.
const SVG_POLICY: &str = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; sandbox";
const SESSION_COOKIE_AGE: Duration = Duration::from_secs(365 * 24 * 3600);

pub struct Reply {
    status: u16,
    body: Vec<u8>,
    content_type: &'static str,
    headers: Vec<(String, String)>,
}

impl Reply {
    pub fn json(status: u16, value: Value) -> Self {
        Self { status, body: value.to_string().into_bytes(), content_type: "application/json", headers: vec![] }
    }
    fn ok() -> Self {
        Self::json(200, json!({ "ok": true }))
    }
    fn error(status: u16, msg: impl std::fmt::Display) -> Self {
        Self::json(status, json!({ "ok": false, "error": msg.to_string() }))
    }
    pub fn bytes(body: Vec<u8>, content_type: &'static str) -> Self {
        Self { status: 200, body, content_type, headers: vec![] }
    }
    fn status(mut self, status: u16) -> Self {
        self.status = status;
        self
    }
    pub fn header(mut self, name: &str, value: impl Into<String>) -> Self {
        self.headers.push((name.into(), value.into()));
        self
    }
}

pub fn start(app: Arc<App>) -> Result<()> {
    let bind = app.config.get().bind.clone();
    let server = if app.https {
        let ssl = SslConfig { certificate: std::fs::read(&app.paths.cert)?, private_key: std::fs::read(&app.paths.key)? };
        // tiny_http panics on an unreadable key instead of returning an error.
        std::panic::catch_unwind(|| Server::https(&bind, ssl))
            .map_err(|_| anyhow!("{} is not a valid PEM private key", app.paths.key.display()))?
            .map_err(|e| anyhow!("HTTPS on {bind} failed: {e}"))?
    } else {
        Server::http(&bind).map_err(|e| anyhow!("Port {bind} unavailable: {e}"))?
    };
    let server = Arc::new(server);
    log::info(&format!("Server running on {}://{bind}", if app.https { "https" } else { "http" }));
    for _ in 0..WORKERS {
        let server = server.clone();
        let app = app.clone();
        std::thread::spawn(move || {
            crate::platform::com_init();
            for request in server.incoming_requests() {
                handle(request, &app);
            }
        });
    }
    Ok(())
}

fn handle(mut req: Request, app: &Arc<App>) {
    let reply = std::panic::catch_unwind(AssertUnwindSafe(|| route(&mut req, app)))
        .unwrap_or_else(|_| Reply::error(500, "Internal error"));

    let mut response = Response::from_data(reply.body).with_status_code(reply.status);
    let mut headers = vec![
        ("Content-Type".to_string(), reply.content_type.to_string()),
        ("X-Content-Type-Options".to_string(), "nosniff".to_string()),
        ("X-Frame-Options".to_string(), "DENY".to_string()),
    ];
    if reply.content_type == "image/svg+xml" {
        headers.push(("Content-Security-Policy".to_string(), SVG_POLICY.to_string()));
    }
    headers.extend(reply.headers);
    for (name, value) in headers {
        if let Ok(h) = Header::from_bytes(name.as_bytes(), value.as_bytes()) {
            response.add_header(h);
        }
    }
    let _ = req.respond(response);
}

/// `rgb` in `?rgb&media`.
fn has_flag(query: &str, name: &str) -> bool {
    query.split('&').any(|p| p == name)
}

fn header<'a>(req: &'a Request, name: &str) -> Option<&'a str> {
    req.headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

fn read_json<T: for<'de> Deserialize<'de>>(req: &mut Request) -> Result<T, Reply> {
    read_json_max(req, MAX_BODY)
}

fn read_json_max<T: for<'de> Deserialize<'de>>(req: &mut Request, max: u64) -> Result<T, Reply> {
    let mut body = String::new();
    req.as_reader()
        .take(max)
        .read_to_string(&mut body)
        .map_err(|_| Reply::error(400, "Cannot read body"))?;
    serde_json::from_str(&body).map_err(|e| Reply::error(400, format!("Invalid JSON: {e}")))
}

/// Requests that change the layouts or make the PC fetch or store files: a signed-in device
/// alone may not (someone else may hold it).
fn needs_password(method: &Method, path: &str) -> bool {
    match method {
        Method::Put => path.starts_with(layouts::URL_PREFIX),
        Method::Post => matches!(path, "/api/layouts" | "/api/sounds" | "/api/sound-fetch") || path.starts_with(layouts::URL_PREFIX),
        Method::Get => path == "/api/image-fetch",
        _ => false,
    }
}

/// The UI asks for the password and repeats the request.
fn password_needed() -> Reply {
    Reply::json(403, json!({ "ok": false, "error": "Password needed", "elevate": true }))
}

/// Action types `allowed_actions` doesn't cover. Of the entry kinds only those without any
/// allowed entry.
fn blocked_types(cfg: &Config) -> Vec<String> {
    let allowed = |key: &str| crate::config::matches(&cfg.security.allowed_actions, key);
    let entries = cfg.entries();
    let blocked = |ty: &String| match ty.as_str() {
        "url.open" => cfg.security.allowed_urls.is_empty(),
        kind if ENTRY_KINDS.contains(&kind) => !allowed(&format!("{kind}.")) && !entries.iter().any(|e| e.kind == kind && allowed(&e.key())),
        _ => !allowed(ty),
    };
    actions::all_types().into_iter().filter(blocked).collect()
}

/// Fills in the device's network name in the background.
pub fn lookup_host(app: &Arc<App>, token: &str, ip: &str) {
    let (app, token, ip) = (app.clone(), token.to_string(), ip.to_string());
    std::thread::spawn(move || {
        if let Some(host) = crate::platform::host_name(&ip) {
            app.sessions.set_host(&token, host);
        }
    });
}

fn check_pause(app: &App, client: &str) -> Result<(), Reply> {
    match app.login_guard.paused(client) {
        Some(secs) => Err(Reply::error(429, format!("Too many attempts. Wait {}.", wait_text(secs))).header("Retry-After", secs.to_string())),
        None => Ok(()),
    }
}

/// Password check with throttling per IP: from the 4th failure on, the IP has to wait and
/// even the right password is refused until the pause is over. Denied approvals and wrong
/// codes count too, so the failures are only forgotten once the device is let in.
fn check_password(app: &App, client: &str, given: &str, password: &str) -> Result<(), Reply> {
    check_pause(app, client)?;
    if auth::constant_time_eq(given.as_bytes(), password.as_bytes()) {
        return Ok(());
    }
    match app.login_guard.failed(client) {
        Some(pause) => {
            log::info(&format!("Failed login from {client}, paused for {} s", pause.as_secs()));
            Err(Reply::error(401, format!("Wrong password. Wait {}.", wait_text(pause.as_secs()))))
        }
        None => {
            log::info(&format!("Failed login from {client}"));
            Err(Reply::error(401, "Wrong password"))
        }
    }
}

/// Right password on a device that isn't approved (any more): asks on the PC.
fn ask_approval(app: &Arc<App>, client: &str, agent: &str, purpose: Purpose) -> Reply {
    if crate::platform::pc_locked() {
        return Reply::error(423, "PC is locked");
    }
    match approval::request(app, client, agent, purpose) {
        Some(id) => Reply::json(202, json!({ "ok": true, "approval": id })),
        None => Reply::error(409, "Another device is waiting for approval"),
    }
}

fn cookie(app: &App, name: &str, value: &str, max_age: Duration) -> String {
    let secure = if app.https { "; Secure" } else { "" };
    format!("{name}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={}{secure}", max_age.as_secs())
}

/// New session for an approved device.
fn sign_in(app: &Arc<App>, client: &str, agent: String, device: &str) -> Reply {
    app.login_guard.succeeded(client);
    let token = app.sessions.create(client, agent, device, app.config.get().max_devices);
    // The password was just typed, so editing right away needs no second prompt.
    app.sessions.elevate(&token);
    lookup_host(app, &token, client);
    log::info(&format!("Login from {client}"));
    Reply::ok().header("Set-Cookie", cookie(app, auth::COOKIE_NAME, &token, SESSION_COOKIE_AGE))
}

fn elevate(app: &App, client: &str, session: &str) -> Reply {
    app.login_guard.succeeded(client);
    app.sessions.elevate(session);
    log::info(&format!("Password confirmed from {client}"));
    Reply::ok()
}

fn wait_text(secs: u64) -> String {
    if secs < 120 { format!("{secs} s") } else { format!("{} min", secs.div_ceil(60)) }
}

/// Short description of an action for the log: type plus harmless details. Typed or pasted
/// text and macro steps stay out of the log.
fn action_summary(action: &Value) -> String {
    let mut out = action["type"].as_str().unwrap_or("?").to_string();
    for key in ["id", "app", "effect", "combo", "device", "value", "step", "seconds", "file"] {
        match &action[key] {
            Value::String(s) => out.push_str(&format!(" {key}={s}")),
            Value::Number(n) => out.push_str(&format!(" {key}={n}")),
            _ => {}
        }
    }
    out
}

/// A slider sends a value every 80 ms while dragging; one log line per gesture is enough.
const ACTION_LOG_REPEAT: Duration = Duration::from_secs(1);
static LAST_ACTION_LOG: Mutex<Option<(String, Instant)>> = Mutex::new(None);

fn log_action(client: &str, action: &Value) {
    let kind = format!("{client} {}", action["type"].as_str().unwrap_or("?"));
    let mut last = LAST_ACTION_LOG.lock().unwrap();
    if last.as_ref().is_some_and(|(k, t)| *k == kind && t.elapsed() < ACTION_LOG_REPEAT) {
        *last = Some((kind, Instant::now()));
        return;
    }
    *last = Some((kind, Instant::now()));
    log::info(&format!("Action {} from {client}", action_summary(action)));
}

fn route(req: &mut Request, app: &Arc<App>) -> Reply {
    let method = req.method().clone();
    let client = req.remote_addr().map(|a| a.ip().to_string()).unwrap_or_else(|| "?".into());
    let url = req.url().to_string();
    let (path, query) = url.split_once('?').unwrap_or((&url, ""));

    if path == "/rootCA.crt" {
        // Public certificate only (never the CA key): lets phones install and trust it.
        return match std::fs::read(&app.paths.root_ca) {
            Ok(pem) => Reply::bytes(pem, "application/x-x509-ca-cert")
                .header("Content-Disposition", "attachment; filename=\"RustyTouchDeck-rootCA.crt\""),
            Err(_) => Reply::error(404, "No root CA in the data folder"),
        };
    }
    if !path.starts_with("/api/") {
        return static_files::serve(path);
    }

    let cfg = app.config.get();
    app.sessions.sync_password(&cfg.password);

    let cookies = header(req, "Cookie").unwrap_or_default();
    let token = auth::token_from_cookie(cookies, auth::COOKIE_NAME).map(str::to_string);
    let device = auth::token_from_cookie(cookies, auth::DEVICE_COOKIE).unwrap_or_default().to_string();
    let authenticated = token.as_deref().is_some_and(|t| app.sessions.touch(t, &client));

    // CSRF protection: browsers don't send application/json from foreign sites without a preflight.
    if method != Method::Get && !header(req, "Content-Type").is_some_and(|c| c.starts_with("application/json")) {
        return Reply::error(415, "Content-Type application/json expected");
    }

    let tok = token.as_deref().unwrap_or_default();

    match (&method, path) {
        (Method::Get, "/api/session") => Reply::json(
            200,
            json!({ "authenticated": authenticated, "elevated": authenticated && app.sessions.is_elevated(tok, false) }),
        ),
        (Method::Post, "/api/login") => {
            #[derive(Deserialize)]
            struct Login {
                password: String,
                /// Touch screen: an iPad reports itself as a Mac.
                #[serde(default)]
                touch: bool,
            }
            let login: Login = match read_json(req) {
                Ok(l) => l,
                Err(r) => return r,
            };
            if let Err(r) = check_password(app, &client, &login.password, &cfg.password) {
                return r;
            }
            let agent = auth::agent_summary(header(req, "User-Agent").unwrap_or_default(), login.touch);
            if !app.sessions.is_approved(&device) {
                return ask_approval(app, &client, &agent.clone(), Purpose::SignIn { agent });
            }
            sign_in(app, &client, agent, &device)
        }
        // The device that waits for approval: how far it is, the code, giving up.
        (Method::Post, "/api/approval" | "/api/approval/code" | "/api/approval/cancel") => {
            #[derive(Deserialize)]
            struct Approval {
                id: String,
                #[serde(default)]
                code: String,
            }
            let body: Approval = match read_json(req) {
                Ok(b) => b,
                Err(r) => return r,
            };
            match path {
                "/api/approval" => {
                    let phase = match app.approvals.phase(&body.id, &client) {
                        Some(Phase::Asking) => "asking",
                        Some(Phase::Code) => "code",
                        Some(Phase::Denied) => "denied",
                        None => "over",
                    };
                    Reply::json(200, json!({ "phase": phase }))
                }
                "/api/approval/cancel" => {
                    app.approvals.cancel(&body.id, &client);
                    Reply::ok()
                }
                _ => {
                    if let Err(r) = check_pause(app, &client) {
                        return r;
                    }
                    match app.approvals.submit(&body.id, &client, body.code.trim()) {
                        Outcome::Approved(purpose) => {
                            log::info(&format!("Device from {client} approved"));
                            let (device, reply) = match purpose {
                                Purpose::SignIn { agent } => {
                                    let device = app.sessions.approve(None);
                                    let reply = sign_in(app, &client, agent, &device);
                                    (device, reply)
                                }
                                Purpose::Elevate { session } => (app.sessions.approve(Some(&session)), elevate(app, &client, &session)),
                            };
                            reply.header("Set-Cookie", cookie(app, auth::DEVICE_COOKIE, &device, auth::APPROVAL))
                        }
                        outcome => {
                            log::info(&format!("Wrong approval code from {client}"));
                            app.login_guard.failed(&client);
                            // 410: the request is over, the device has to start again.
                            Reply::error(if outcome == Outcome::Wrong { 422 } else { 410 }, "Wrong code")
                        }
                    }
                }
            }
        }
        _ if !authenticated => Reply::error(401, "Not signed in"),
        // Locked PC: nothing runs, changes or reads the clipboard; showing the deck still works.
        (m, p) if crate::platform::pc_locked() && (p == "/api/action" || p == "/api/clipboard" || needs_password(m, p)) => {
            if *m != Method::Get {
                log::info(&format!("{m} {p} from {client} refused, Windows is locked"));
            }
            Reply::error(423, "PC is locked")
        }
        (m, p) if needs_password(m, p) && !app.sessions.is_elevated(tok, true) => {
            log::info(&format!("{m} {p} from {client} needs the password"));
            password_needed()
        }

        // Password again on a signed-in device: editing and actions outside the layouts.
        (Method::Post, "/api/elevate") => {
            #[derive(Deserialize)]
            struct Elevate {
                password: String,
            }
            let body: Elevate = match read_json(req) {
                Ok(b) => b,
                Err(r) => return r,
            };
            if let Err(r) = check_password(app, &client, &body.password, &cfg.password) {
                return r;
            }
            if !app.sessions.is_approved(&device) {
                let agent = app.sessions.agent(tok).unwrap_or_default();
                return ask_approval(app, &client, &agent, Purpose::Elevate { session: tok.to_string() });
            }
            elevate(app, &client, tok)
        }

        (Method::Post, "/api/logout") => {
            if let Some(t) = token {
                app.sessions.remove(&t);
            }
            log::info(&format!("Logout from {client}"));
            Reply::ok().header("Set-Cookie", format!("{}=; Path=/; Max-Age=0", auth::COOKIE_NAME))
        }

        (Method::Get, "/api/layouts") => Reply::json(200, json!(layouts::list(&app.paths.layouts))),
        (Method::Get, p) if p.starts_with(layouts::URL_PREFIX) => {
            let name = layouts::name_from_path(p);
            let mut layout = layouts::load(&app.paths.layouts, &name);
            if layout.is_none() && name == layouts::DEFAULT_NAME {
                // Deleted while running. Not left to the UI: saving a layout needs the password.
                crate::config::restore_files(&app.paths.data_dir);
                layout = layouts::load(&app.paths.layouts, &name);
            }
            match layout {
                Some(bytes) => {
                    log::info(&format!("Layout '{name}' loaded by {client}"));
                    Reply::bytes(bytes, "application/json")
                }
                None => {
                    log::info(&format!("Layout '{name}' not found ({client})"));
                    Reply::error(404, "Layout not found")
                }
            }
        }
        (Method::Post, "/api/layouts") => {
            #[derive(Deserialize)]
            struct New {
                name: String,
                layout: Value,
            }
            let new: New = match read_json(req) {
                Ok(n) => n,
                Err(r) => return r,
            };
            match layouts::create(&app.paths.layouts, &new.name, &new.layout) {
                Ok(()) => {
                    log::info(&format!("Layout '{}' created by {client}", new.name));
                    Reply::ok()
                }
                Err(e) => Reply::error(400, e),
            }
        }
        // Renames.
        (Method::Post, p) if p.starts_with(layouts::URL_PREFIX) => {
            #[derive(Deserialize)]
            struct Rename {
                name: String,
            }
            let to: Rename = match read_json(req) {
                Ok(r) => r,
                Err(r) => return r,
            };
            let from = layouts::name_from_path(p);
            match layouts::rename(&app.paths.layouts, &from, &to.name) {
                Ok(()) => {
                    log::info(&format!("Layout '{from}' renamed to '{}' by {client}", to.name));
                    Reply::ok()
                }
                Err(e) => Reply::error(400, e),
            }
        }
        // Creates or overwrites. There is deliberately no DELETE: layouts are deleted on the PC.
        (Method::Put, p) if p.starts_with(layouts::URL_PREFIX) => {
            let layout: Value = match read_json(req) {
                Ok(v) => v,
                Err(r) => return r,
            };
            let name = layouts::name_from_path(p);
            match layouts::save(&app.paths.layouts, &name, &layout) {
                Ok(()) => {
                    log::info(&format!("Layout '{name}' saved by {client}"));
                    Reply::ok()
                }
                Err(e) => Reply::error(400, e),
            }
        }

        (Method::Post, "/api/action") => {
            let raw: Value = match read_json(req) {
                Ok(v) => v,
                Err(r) => return r,
            };
            let action: Action = match serde_json::from_value(raw.clone()) {
                Ok(a) => a,
                Err(e) => return Reply::error(400, format!("Invalid JSON: {e}")),
            };
            // First, since a renamed entry is usually not allowed under its old key either.
            if let Some(key) = actions::missing(&raw, &cfg) {
                log::info(&format!("Action {key} from {client} is not in config.toml"));
                return Reply::error(404, format!("{key} is not in config.toml"));
            }
            if let Some(key) = actions::blocked(&raw, &cfg.security) {
                log::info(&format!("Action {key} from {client} blocked by config.toml"));
                return Reply::error(403, if key == "url.open" { "URL is not in allowed_urls in config.toml".into() } else { format!("{key} is blocked in config.toml") });
            }
            if !layouts::allows(&app.paths.layouts, &raw, &clipboard::history) && !app.sessions.is_elevated(tok, true) {
                log::info(&format!("Action {} from {client} needs the password (not in a layout)", action_summary(&raw)));
                return password_needed();
            }
            log_action(&client, &raw);
            match actions::execute(&action, &cfg) {
                Ok(()) => {
                    let mut state = json!(audio::state().ok());
                    if sound::started() && state.is_object() {
                        state["sounds"] = json!(sound::playing());
                    }
                    Reply::json(200, json!({ "ok": true, "state": state }))
                }
                Err(e) => {
                    log::error(&format!("Action {} from {client} failed: {e:#}", action_summary(&raw)));
                    Reply::error(400, format!("{e:#}"))
                }
            }
        }

        (Method::Get, "/api/state") => {
            let mut state = match audio::state() {
                Ok(s) => json!(s),
                Err(e) => return Reply::error(500, format!("{e:#}")),
            };
            // Only asked for when the shown layout uses them, so idle decks cost nothing extra.
            if has_flag(query, "rgb") {
                state["rgb"] = json!(rgb::state());
            }
            if has_flag(query, "media") {
                state["media"] = json!(media::now_playing().ok().flatten());
            }
            if has_flag(query, "cover") {
                state["media_cover"] = json!(media::cover_key().ok().flatten());
            }
            if has_flag(query, "sounds") {
                state["sounds"] = json!(sound::playing());
            }
            Reply::json(200, state)
        }

        // Polled by the mixer page only while it is shown.
        (Method::Get, "/api/mixer") => match (audio::state(), mixer::apps()) {
            (Ok(device), Ok(apps)) => Reply::json(200, json!({ "device": device, "apps": apps })),
            (Err(e), _) | (_, Err(e)) => Reply::error(500, format!("{e:#}")),
        },
        (Method::Get, "/api/mixer-icon") => {
            let app = files::query_param(query, "app").unwrap_or_default();
            match mixer::icon(&app) {
                // Exe icons rarely change; a day keeps an updated app from showing an old one for long.
                Ok(png) => Reply::bytes(png, "image/png").header("Cache-Control", "private, max-age=86400"),
                Err(e) => Reply::error(404, format!("{e:#}")),
            }
        }

        (Method::Get, "/api/info") => Reply::json(
            200,
            json!({
                "version": crate::config::VERSION,
                "commit": env!("RTD_COMMIT"),
                "message": env!("RTD_COMMIT_MESSAGE"),
            }),
        ),

        (Method::Get, "/api/catalog") => {
            let actions: Vec<Value> = cfg
                .entries()
                .iter()
                .map(|e| json!({ "kind": e.kind, "id": e.id, "name": e.name, "blocked": !crate::config::matches(&cfg.security.allowed_actions, &e.key()) }))
                .collect();
            Reply::json(
                200,
                json!({
                    "actions": actions,
                    "outputs": audio::outputs().unwrap_or_default(),
                    "effects": cfg.signalrgb.effects,
                    "blocked": blocked_types(&cfg),
                    "allowed_urls": cfg.security.allowed_urls,
                }),
            )
        }

        (Method::Get, "/api/clipboard") => {
            clipboard::set_max_entries(cfg.clipboard_history);
            Reply::json(200, json!(clipboard::history()))
        }
        (Method::Delete, "/api/clipboard") => {
            clipboard::clear_history();
            log::info(&format!("Clipboard history cleared by {client}"));
            Reply::ok()
        }

        (Method::Post, "/api/images") => {
            let upload: Upload = match read_json(req) {
                Ok(u) => u,
                Err(r) => return r,
            };
            let result = files::store_base64(&app.paths.images, &files::IMAGES, &upload.data, upload.name.as_deref());
            stored_reply(result, "Image", &client)
        }
        (Method::Get, "/api/image-fetch") => {
            let Some(url) = files::query_param(query, "url") else {
                return Reply::error(400, "Parameter 'url' missing");
            };
            match files::download_image(&app.paths.images, &url) {
                Ok((bytes, mime)) => {
                    log::info(&format!("Image downloaded from {url} ({client})"));
                    Reply::bytes(bytes, mime).header("Cache-Control", "no-store")
                }
                Err(e) => {
                    log::error(&format!("Image download from {url} ({client}) failed: {e:#}"));
                    Reply::error(502, format!("{e:#}"))
                }
            }
        }
        (Method::Get, "/api/images") => Reply::json(200, json!(files::list(&app.paths.images, &files::IMAGES))),
        (Method::Get, p) if p.starts_with(IMAGE_PREFIX) => {
            let name = files::decode_percent(&p[IMAGE_PREFIX.len()..], false);
            let etag = files::etag(&app.paths.images, &name);
            if etag.is_some() && etag.as_deref() == header(req, "If-None-Match") {
                return Reply::bytes(vec![], "text/plain").status(304);
            }
            match files::load(&app.paths.images, &files::IMAGES, &name) {
                // Files can be replaced on the PC, so cached copies are checked on every use.
                Some((bytes, mime)) => {
                    let reply = Reply::bytes(bytes, mime).header("Cache-Control", "private, no-cache");
                    match etag {
                        Some(tag) => reply.header("ETag", tag),
                        None => reply,
                    }
                }
                None => Reply::error(404, "Image not found"),
            }
        }

        // The key is a content hash, so each cover can be cached for good.
        (Method::Get, "/api/media-cover") => {
            let cover = files::query_param(query, "k").and_then(|k| media::cover(&k));
            match cover.and_then(|b| Some((files::image_mime(&b)?, b))) {
                Some((mime, bytes)) => Reply::bytes(bytes, mime).header("Cache-Control", "private, max-age=31536000, immutable"),
                None => Reply::error(404, "No cover"),
            }
        }

        (Method::Get, "/api/sounds") => Reply::json(200, json!(files::list(&app.paths.sounds, &files::SOUNDS))),
        (Method::Post, "/api/sounds") => {
            let upload: Upload = match read_json_max(req, files::max_body(&files::SOUNDS)) {
                Ok(u) => u,
                Err(r) => return r,
            };
            let result = files::store_base64(&app.paths.sounds, &files::SOUNDS, &upload.data, upload.name.as_deref());
            stored_reply(result, "Sound", &client)
        }
        // The PC downloads and keeps the file itself; the tablet only gets the name.
        (Method::Post, "/api/sound-fetch") => {
            #[derive(Deserialize)]
            struct Fetch {
                url: String,
            }
            let fetch: Fetch = match read_json(req) {
                Ok(f) => f,
                Err(r) => return r,
            };
            let result = files::download_sound(&app.paths.sounds, &fetch.url, None);
            if result.is_ok() {
                log::info(&format!("Sound downloaded from {} ({client})", fetch.url));
            }
            stored_reply(result, "Sound", &client)
        }

        _ => Reply::error(404, "Unknown route"),
    }
}

#[derive(Deserialize)]
struct Upload {
    data: String,
    /// Original file name; the stored name is derived from it.
    name: Option<String>,
}

fn stored_reply(result: Result<(String, bool)>, label: &str, client: &str) -> Reply {
    match result {
        Ok((name, new)) => {
            let state = if new { "stored" } else { "already stored" };
            log::info(&format!("{label} {name} {state} ({client})"));
            let url = (label == "Image").then(|| format!("{IMAGE_PREFIX}{}", files::encode_component(&name)));
            Reply::json(200, json!({ "ok": true, "name": name, "url": url }))
        }
        Err(e) => {
            log::error(&format!("{label} from {client} failed: {e:#}"));
            Reply::error(400, format!("{e:#}"))
        }
    }
}
