//! HTTP server (tiny_http, synchronous) with a few fixed worker threads.
//!
//! New API route: add it to the `match` in `route`.

pub mod auth;
mod images;
pub mod layouts;
mod static_files;

use std::io::Read;
use std::panic::AssertUnwindSafe;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Result, anyhow};
use serde::Deserialize;
use serde_json::{Value, json};
use tiny_http::{Header, Method, Request, Response, Server, SslConfig};

use crate::actions::{self, Action, audio, clipboard, rgb};
use crate::app::App;
use crate::log;

/// A tablet needs little parallelism; 3 threads keep a slow macro
/// or a SignalRGB timeout from blocking everything.
const WORKERS: usize = 3;
const MAX_BODY: u64 = 2 * 1024 * 1024;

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

fn handle(mut req: Request, app: &App) {
    let reply = std::panic::catch_unwind(AssertUnwindSafe(|| route(&mut req, app)))
        .unwrap_or_else(|_| Reply::error(500, "Internal error"));

    let mut response = Response::from_data(reply.body).with_status_code(reply.status);
    let mut headers = vec![
        ("Content-Type".to_string(), reply.content_type.to_string()),
        ("X-Content-Type-Options".to_string(), "nosniff".to_string()),
        ("X-Frame-Options".to_string(), "DENY".to_string()),
    ];
    headers.extend(reply.headers);
    for (name, value) in headers {
        if let Ok(h) = Header::from_bytes(name.as_bytes(), value.as_bytes()) {
            response.add_header(h);
        }
    }
    let _ = req.respond(response);
}

fn header<'a>(req: &'a Request, name: &str) -> Option<&'a str> {
    req.headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

fn read_json<T: for<'de> Deserialize<'de>>(req: &mut Request) -> Result<T, Reply> {
    let mut body = String::new();
    req.as_reader()
        .take(MAX_BODY)
        .read_to_string(&mut body)
        .map_err(|_| Reply::error(400, "Cannot read body"))?;
    serde_json::from_str(&body).map_err(|e| Reply::error(400, format!("Invalid JSON: {e}")))
}

fn route(req: &mut Request, app: &App) -> Reply {
    let method = req.method().clone();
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

    let token = header(req, "Cookie").and_then(auth::token_from_cookie).map(str::to_string);
    let authenticated = token.as_deref().is_some_and(|t| app.sessions.is_valid(t));

    // CSRF protection: browsers don't send application/json from foreign sites without a preflight.
    if method != Method::Get && !header(req, "Content-Type").is_some_and(|c| c.starts_with("application/json")) {
        return Reply::error(415, "Content-Type application/json expected");
    }

    match (&method, path) {
        (Method::Get, "/api/session") => Reply::json(200, json!({ "authenticated": authenticated })),
        (Method::Post, "/api/login") => {
            #[derive(Deserialize)]
            struct Login {
                password: String,
            }
            let login: Login = match read_json(req) {
                Ok(l) => l,
                Err(r) => return r,
            };
            if !auth::constant_time_eq(login.password.as_bytes(), cfg.password.as_bytes()) {
                // Slows down password guessing.
                std::thread::sleep(Duration::from_millis(800));
                log::info("Failed login");
                return Reply::error(401, "Wrong password");
            }
            let token = app.sessions.create();
            let secure = if app.https { "; Secure" } else { "" };
            Reply::ok().header(
                "Set-Cookie",
                format!("{}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000{secure}", auth::COOKIE_NAME),
            )
        }
        _ if !authenticated => Reply::error(401, "Not signed in"),

        (Method::Post, "/api/logout") => {
            if let Some(t) = token {
                app.sessions.remove(&t);
            }
            Reply::ok().header("Set-Cookie", format!("{}=; Path=/; Max-Age=0", auth::COOKIE_NAME))
        }

        (Method::Get, "/api/layouts") => Reply::json(200, json!(layouts::list(&app.paths.layouts))),
        (Method::Get, p) if p.starts_with(layouts::URL_PREFIX) => match layouts::load(&app.paths.layouts, &p[layouts::URL_PREFIX.len()..]) {
            Some(bytes) => Reply::bytes(bytes, "application/json"),
            None => Reply::error(404, "Layout not found"),
        },
        // Creates or overwrites. There is deliberately no DELETE: layouts are deleted on the PC.
        (Method::Put, p) if p.starts_with(layouts::URL_PREFIX) => {
            let layout: Value = match read_json(req) {
                Ok(v) => v,
                Err(r) => return r,
            };
            match layouts::save(&app.paths.layouts, &p[layouts::URL_PREFIX.len()..], &layout) {
                Ok(()) => {
                    images::cleanup(&app.paths.images, &layouts::all_text(&app.paths.layouts));
                    Reply::ok()
                }
                Err(e) => Reply::error(400, e),
            }
        }

        (Method::Post, "/api/action") => {
            let action: Action = match read_json(req) {
                Ok(a) => a,
                Err(r) => return r,
            };
            match actions::execute(&action, &cfg) {
                Ok(()) => Reply::json(200, json!({ "ok": true, "state": audio::state().ok() })),
                Err(e) => {
                    log::error(&format!("Action {action:?}: {e:#}"));
                    Reply::error(400, format!("{e:#}"))
                }
            }
        }

        (Method::Get, "/api/state") => match audio::state() {
            Ok(state) => Reply::json(200, json!(state)),
            Err(e) => Reply::error(500, format!("{e:#}")),
        },

        (Method::Get, "/api/info") => Reply::json(
            200,
            json!({
                "version": env!("CARGO_PKG_VERSION"),
                "commit": env!("RTD_COMMIT"),
                "message": env!("RTD_COMMIT_MESSAGE"),
            }),
        ),

        (Method::Get, "/api/catalog") => {
            let actions: Vec<Value> = cfg
                .actions
                .iter()
                .map(|(id, def)| {
                    let kind = match def.kind {
                        crate::config::ActionKind::Program { .. } => "program",
                        crate::config::ActionKind::Open { .. } => "open",
                        crate::config::ActionKind::Script { .. } => "script",
                    };
                    json!({ "id": id, "name": def.name.as_deref().unwrap_or(id), "kind": kind })
                })
                .collect();
            Reply::json(200, json!({ "actions": actions, "outputs": audio::outputs().unwrap_or_default() }))
        }

        (Method::Get, "/api/clipboard") => {
            clipboard::set_max_entries(cfg.clipboard_history);
            Reply::json(200, json!(clipboard::history()))
        }
        (Method::Delete, "/api/clipboard") => {
            clipboard::clear_history();
            Reply::ok()
        }

        (Method::Get, "/api/rgb/effects") => match rgb::effects(&cfg.signalrgb, query.contains("refresh")) {
            Ok(list) => Reply::json(200, json!(list)),
            Err(e) => Reply::error(502, format!("{e:#}")),
        },

        (Method::Post, "/api/images") => {
            #[derive(Deserialize)]
            struct Upload {
                data: String,
            }
            let upload: Upload = match read_json(req) {
                Ok(u) => u,
                Err(r) => return r,
            };
            match images::store(&app.paths.images, &upload.data) {
                Ok(url) => Reply::json(200, json!({ "ok": true, "url": url })),
                Err(e) => Reply::error(400, format!("{e:#}")),
            }
        }
        (Method::Get, "/api/image-fetch") => {
            let Some(url) = images::query_param(query, "url") else {
                return Reply::error(400, "Parameter 'url' missing");
            };
            match images::download(&app.paths.images, &url) {
                Ok((bytes, mime)) => Reply::bytes(bytes, mime).header("Cache-Control", "no-store"),
                Err(e) => Reply::error(502, format!("{e:#}")),
            }
        }
        (Method::Get, p) if p.starts_with(images::URL_PREFIX) => {
            match images::load(&app.paths.images, &p[images::URL_PREFIX.len()..]) {
                // Content-hash names never change their content.
                Some((bytes, mime)) => Reply::bytes(bytes, mime).header("Cache-Control", "private, max-age=31536000, immutable"),
                None => Reply::error(404, "Image not found"),
            }
        }

        _ => Reply::error(404, "Unknown route"),
    }
}
