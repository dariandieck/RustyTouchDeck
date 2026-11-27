//! Password login with a session cookie. Sessions are stored in `sessions.json`
//! so the tablet stays signed in after a server restart.
//! If the password in `config.toml` changes, all sessions become invalid.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

const MAX_SESSIONS: usize = 20;
pub const COOKIE_NAME: &str = "rtd_session";

#[derive(Default, Serialize, Deserialize)]
struct Stored {
    /// Fingerprint of the password the tokens belong to.
    password_fingerprint: u64,
    tokens: Vec<String>,
}

pub struct Sessions {
    path: PathBuf,
    inner: Mutex<Stored>,
}

fn fingerprint(password: &str) -> u64 {
    let mut h = DefaultHasher::new();
    password.hash(&mut h);
    h.finish()
}

impl Sessions {
    pub fn load(path: PathBuf) -> Self {
        let stored = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Self { path, inner: Mutex::new(stored) }
    }

    /// Discards all sessions if the password changed since they were created.
    pub fn sync_password(&self, password: &str) {
        let fp = fingerprint(password);
        let mut inner = self.inner.lock().unwrap();
        if inner.password_fingerprint != fp {
            inner.password_fingerprint = fp;
            inner.tokens.clear();
            self.save(&inner);
        }
    }

    pub fn create(&self) -> String {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes).expect("Random source unavailable");
        let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        let mut inner = self.inner.lock().unwrap();
        inner.tokens.push(token.clone());
        let excess = inner.tokens.len().saturating_sub(MAX_SESSIONS);
        inner.tokens.drain(..excess);
        self.save(&inner);
        token
    }

    pub fn is_valid(&self, token: &str) -> bool {
        self.inner.lock().unwrap().tokens.iter().any(|t| constant_time_eq(t.as_bytes(), token.as_bytes()))
    }

    pub fn remove(&self, token: &str) {
        let mut inner = self.inner.lock().unwrap();
        inner.tokens.retain(|t| t != token);
        self.save(&inner);
    }

    fn save(&self, stored: &Stored) {
        if let Ok(json) = serde_json::to_string(stored) {
            let _ = std::fs::write(&self.path, json);
        }
    }
}

/// Comparison without early exit, so timing reveals nothing about the password.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Reads the session token from the Cookie header.
pub fn token_from_cookie(cookie_header: &str) -> Option<&str> {
    cookie_header
        .split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(name, _)| *name == COOKIE_NAME)
        .map(|(_, value)| value)
}
