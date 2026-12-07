//! Password login with a session cookie. Sessions are stored in `sessions.json`
//! so the tablet stays signed in after a server restart.
//! If the password in `config.toml` changes, all sessions become invalid.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

const MAX_SESSIONS: usize = 5;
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

/// Failed password attempts before pauses start; then each failure doubles the pause.
const FREE_ATTEMPTS: u32 = 3;
const FIRST_PAUSE: Duration = Duration::from_secs(30);
const MAX_PAUSE: Duration = Duration::from_secs(3600);
/// An IP without failures for this long starts over.
const FORGET_AFTER: Duration = Duration::from_secs(24 * 3600);
/// Bounds the memory an attacker with many addresses can use.
const MAX_TRACKED: usize = 256;

struct Failures {
    count: u32,
    last: Instant,
    blocked_until: Option<Instant>,
}

/// Login throttling per client IP, in RAM (a restart clears it).
#[derive(Default)]
pub struct LoginGuard {
    clients: Mutex<HashMap<String, Failures>>,
}

impl LoginGuard {
    /// Seconds until the IP may try again, if it is paused.
    pub fn paused(&self, ip: &str) -> Option<u64> {
        let clients = self.clients.lock().unwrap();
        let until = clients.get(ip)?.blocked_until?;
        let left = until.checked_duration_since(Instant::now())?;
        Some(left.as_secs() + 1)
    }

    /// Records a failure; returns the pause it starts, if any.
    pub fn failed(&self, ip: &str) -> Option<Duration> {
        let mut clients = self.clients.lock().unwrap();
        let now = Instant::now();
        clients.retain(|_, f| now.duration_since(f.last) < FORGET_AFTER);
        if clients.len() >= MAX_TRACKED && !clients.contains_key(ip) {
            let oldest = clients.iter().min_by_key(|(_, f)| f.last).map(|(k, _)| k.clone());
            if let Some(k) = oldest {
                clients.remove(&k);
            }
        }
        let f = clients.entry(ip.to_string()).or_insert(Failures { count: 0, last: now, blocked_until: None });
        f.count += 1;
        f.last = now;
        let pause = pause_after(f.count);
        f.blocked_until = pause.map(|p| now + p);
        pause
    }

    pub fn succeeded(&self, ip: &str) {
        self.clients.lock().unwrap().remove(ip);
    }
}

/// 4th failure 30 s, then 1 min, 2 min, … up to MAX_PAUSE.
fn pause_after(failures: u32) -> Option<Duration> {
    let doublings = failures.checked_sub(FREE_ATTEMPTS + 1)?;
    Some(FIRST_PAUSE.saturating_mul(1u32 << doublings.min(16)).min(MAX_PAUSE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pauses() {
        assert_eq!(pause_after(3), None);
        assert_eq!(pause_after(4), Some(Duration::from_secs(30)));
        assert_eq!(pause_after(5), Some(Duration::from_secs(60)));
        assert_eq!(pause_after(7), Some(Duration::from_secs(240)));
        assert_eq!(pause_after(40), Some(MAX_PAUSE));
    }

    #[test]
    fn guard() {
        let g = LoginGuard::default();
        for _ in 0..3 {
            assert_eq!(g.failed("1.2.3.4"), None);
        }
        assert_eq!(g.paused("1.2.3.4"), None);
        assert!(g.failed("1.2.3.4").is_some());
        assert!(g.paused("1.2.3.4").is_some_and(|s| s > 0 && s <= 31));
        assert_eq!(g.paused("5.6.7.8"), None);
        g.succeeded("1.2.3.4");
        assert_eq!(g.paused("1.2.3.4"), None);
    }
}
