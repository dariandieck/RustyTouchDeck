//! Password login with a session cookie. Sessions are stored in `sessions.json`
//! so the tablet stays signed in after a server restart.
//! If the password in `config.toml` changes, all sessions become invalid.
//! Each session remembers its device, so the tray can list and sign out devices.
//! Devices approved on the PC (see `approval`) are remembered by a cookie of their own.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

pub const COOKIE_NAME: &str = "rtd_session";
pub const DEVICE_COOKIE: &str = "rtd_device";
/// After this long, the next password entry needs the approval on the PC again. Signed-in
/// devices stay signed in.
pub const APPROVAL: Duration = Duration::from_secs(7 * 24 * 3600);
/// A password entry allows editing and actions outside the layouts for this long after the
/// last request that needed it.
pub const ELEVATION: Duration = Duration::from_secs(600);
/// `last_seen` is written to disk at most this often per device.
const SAVE_LAST_SEEN: u64 = 600;

#[derive(Clone, Serialize, Deserialize)]
struct Session {
    token: String,
    /// Name the network knows the device by (reverse DNS, e.g. the router's name for it).
    #[serde(default)]
    host: Option<String>,
    /// Device and browser from the User-Agent, e.g. "iPad, Safari".
    #[serde(default)]
    agent: String,
    #[serde(default)]
    ip: String,
    /// Unix seconds.
    #[serde(default)]
    last_seen: u64,
    /// Its approval, so signing it out in the tray ends that too.
    #[serde(default)]
    device: String,
}

#[derive(Serialize, Deserialize)]
struct Approved {
    token: String,
    /// Unix seconds.
    until: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct Stored {
    /// Fingerprint of the password the tokens belong to.
    password_fingerprint: u64,
    #[serde(default)]
    sessions: Vec<Session>,
    #[serde(default)]
    approved: Vec<Approved>,
    /// Bare tokens of older versions, read once.
    #[serde(default, skip_serializing)]
    tokens: Vec<String>,
}

/// A signed-in device as the tray shows it.
pub struct Device {
    pub token: String,
    pub name: String,
    pub last_seen: u64,
}

pub struct Sessions {
    path: PathBuf,
    inner: Mutex<Stored>,
    /// Token → end of its password confirmation, in RAM only.
    elevated: Mutex<HashMap<String, Instant>>,
}

fn fingerprint(password: &str) -> u64 {
    let mut h = DefaultHasher::new();
    password.hash(&mut h);
    h.finish()
}

pub fn random_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("Random source unavailable");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

impl Sessions {
    pub fn load(path: PathBuf) -> Self {
        let mut stored: Stored = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        for token in std::mem::take(&mut stored.tokens) {
            stored.sessions.push(Session { token, host: None, agent: "Unknown device".into(), ip: String::new(), last_seen: 0, device: String::new() });
        }
        Self { path, inner: Mutex::new(stored), elevated: Mutex::default() }
    }

    /// Discards all sessions and approvals if the password changed since they were created.
    pub fn sync_password(&self, password: &str) {
        let fp = fingerprint(password);
        let mut inner = self.inner.lock().unwrap();
        if inner.password_fingerprint != fp {
            inner.password_fingerprint = fp;
            inner.sessions.clear();
            inner.approved.clear();
            self.elevated.lock().unwrap().clear();
            self.save(&inner);
        }
    }

    /// The password was just entered on this session.
    pub fn elevate(&self, token: &str) {
        self.elevated.lock().unwrap().insert(token.to_string(), Instant::now() + ELEVATION);
    }

    /// Confirmed recently; `extend` restarts the period (for a request that needed it).
    pub fn is_elevated(&self, token: &str, extend: bool) -> bool {
        let mut elevated = self.elevated.lock().unwrap();
        let now = Instant::now();
        elevated.retain(|_, until| *until > now);
        match elevated.get_mut(token) {
            Some(until) => {
                if extend {
                    *until = now + ELEVATION;
                }
                true
            }
            None => false,
        }
    }

    /// Approved on the PC and not expired yet.
    pub fn is_approved(&self, device: &str) -> bool {
        let inner = self.inner.lock().unwrap();
        let now = now();
        inner.approved.iter().any(|a| now < a.until && constant_time_eq(a.token.as_bytes(), device.as_bytes()))
    }

    /// Just approved on the PC; returns the token for the device cookie. `session`: the device
    /// is already signed in.
    pub fn approve(&self, session: Option<&str>) -> String {
        let device = random_token();
        let mut inner = self.inner.lock().unwrap();
        let now = now();
        inner.approved.retain(|a| now < a.until);
        inner.approved.push(Approved { token: device.clone(), until: now + APPROVAL.as_secs() });
        if let Some(s) = session.and_then(|t| inner.sessions.iter_mut().find(|s| s.token == t)) {
            s.device = device.clone();
        }
        self.save(&inner);
        device
    }

    pub fn agent(&self, token: &str) -> Option<String> {
        let inner = self.inner.lock().unwrap();
        inner.sessions.iter().find(|s| s.token == token).map(|s| s.agent.clone())
    }

    /// Beyond `max` sessions (`max_devices` in config.toml, at least 1), the ones unused the
    /// longest are signed out. Their device keeps its approval.
    pub fn create(&self, ip: &str, agent: String, device: &str, max: usize) -> String {
        let token = random_token();
        let mut inner = self.inner.lock().unwrap();
        inner.sessions.push(Session { token: token.clone(), host: None, agent, ip: ip.to_string(), last_seen: now(), device: device.to_string() });
        let excess = inner.sessions.len().saturating_sub(max.max(1));
        if excess > 0 {
            inner.sessions.sort_by_key(|s| s.last_seen);
            inner.sessions.drain(..excess);
        }
        self.save(&inner);
        token
    }

    /// Valid session: notes when and from where it was last used.
    pub fn touch(&self, token: &str, ip: &str) -> bool {
        let mut inner = self.inner.lock().unwrap();
        let Some(s) = inner.sessions.iter_mut().find(|s| constant_time_eq(s.token.as_bytes(), token.as_bytes())) else {
            return false;
        };
        let now = now();
        let save = now.saturating_sub(s.last_seen) >= SAVE_LAST_SEEN || s.ip != ip;
        s.last_seen = now;
        if s.ip != ip {
            s.ip = ip.to_string();
            s.host = None;
        }
        if save {
            self.save(&inner);
        }
        true
    }

    /// Host name found later (the lookup can take a moment, so it runs after the login).
    pub fn set_host(&self, token: &str, host: String) {
        let mut inner = self.inner.lock().unwrap();
        if let Some(s) = inner.sessions.iter_mut().find(|s| s.token == token) {
            s.host = Some(host);
            self.save(&inner);
        }
    }

    /// Devices without a host name yet, with their IP, for a new lookup.
    pub fn unnamed(&self) -> Vec<(String, String)> {
        let inner = self.inner.lock().unwrap();
        inner.sessions.iter().filter(|s| s.host.is_none() && !s.ip.is_empty()).map(|s| (s.token.clone(), s.ip.clone())).collect()
    }

    /// Most recently used first.
    pub fn devices(&self) -> Vec<Device> {
        let inner = self.inner.lock().unwrap();
        let mut list: Vec<Device> = inner
            .sessions
            .iter()
            .map(|s| Device { token: s.token.clone(), name: device_name(s), last_seen: s.last_seen })
            .collect();
        list.sort_by(|a, b| b.last_seen.cmp(&a.last_seen));
        list
    }

    /// Signed out on the PC: the device also needs a new approval.
    pub fn revoke(&self, token: &str) {
        {
            let mut inner = self.inner.lock().unwrap();
            if let Some(device) = inner.sessions.iter().find(|s| s.token == token).map(|s| s.device.clone()) {
                inner.approved.retain(|a| a.token != device);
            }
        }
        self.remove(token);
    }

    /// Signed out on the device, which stays approved.
    pub fn remove(&self, token: &str) {
        let mut inner = self.inner.lock().unwrap();
        inner.sessions.retain(|s| s.token != token);
        self.elevated.lock().unwrap().remove(token);
        self.save(&inner);
    }

    pub fn remove_all(&self) {
        let mut inner = self.inner.lock().unwrap();
        inner.sessions.clear();
        inner.approved.clear();
        self.elevated.lock().unwrap().clear();
        self.save(&inner);
    }

    fn save(&self, stored: &Stored) {
        if let Ok(json) = serde_json::to_string(stored) {
            let _ = std::fs::write(&self.path, json);
        }
    }
}

/// "Darians-iPad (iPad, Safari)", or with the IP when the network knows no name.
fn device_name(s: &Session) -> String {
    match (&s.host, s.ip.is_empty()) {
        (Some(host), _) => format!("{host} ({})", s.agent),
        (None, false) => format!("{} ({})", s.agent, s.ip),
        (None, true) => s.agent.clone(),
    }
}

/// Short device and browser from a User-Agent. iPads report a Mac, so `touch` (sent by the
/// UI) tells them apart.
pub fn agent_summary(ua: &str, touch: bool) -> String {
    let device = if ua.contains("iPad") || (ua.contains("Macintosh") && touch) {
        "iPad"
    } else if ua.contains("iPhone") {
        "iPhone"
    } else if ua.contains("Android") {
        if ua.contains("Mobile") { "Android phone" } else { "Android tablet" }
    } else if ua.contains("Windows") {
        "Windows PC"
    } else if ua.contains("Macintosh") {
        "Mac"
    } else if ua.contains("Linux") {
        "Linux PC"
    } else {
        "Device"
    };
    let browser = if ua.contains("Edg/") {
        "Edge"
    } else if ua.contains("SamsungBrowser") {
        "Samsung Internet"
    } else if ua.contains("Firefox/") || ua.contains("FxiOS") {
        "Firefox"
    } else if ua.contains("Chrome/") || ua.contains("CriOS") {
        "Chrome"
    } else if ua.contains("Safari/") || ua.contains("AppleWebKit") {
        "Safari"
    } else {
        return device.to_string();
    };
    format!("{device}, {browser}")
}

/// Comparison without early exit, so timing reveals nothing about the password.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Reads a token from the Cookie header.
pub fn token_from_cookie<'a>(cookie_header: &'a str, name: &str) -> Option<&'a str> {
    cookie_header
        .split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(n, _)| *n == name)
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
    fn approvals() {
        let path = std::env::temp_dir().join(format!("rtd-test-{}.json", random_token()));
        let s = Sessions::load(path.clone());
        assert!(!s.is_approved(""));
        let device = s.approve(None);
        assert!(s.is_approved(&device));
        // Signing out on the device keeps the approval, on the PC it ends it.
        s.remove(&s.create("1.1.1.1", "iPhone".into(), &device, 3));
        assert!(Sessions::load(path.clone()).is_approved(&device));
        s.revoke(&s.create("1.1.1.1", "iPhone".into(), &device, 3));
        assert!(!s.is_approved(&device));
        // Expired: the session stays.
        let token = s.create("1.1.1.1", "iPhone".into(), "", 3);
        let device = s.approve(Some(&token));
        s.inner.lock().unwrap().approved[0].until = now();
        assert!(!s.is_approved(&device) && s.touch(&token, "1.1.1.1"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn device_limit_signs_out_the_one_unused_longest() {
        let path = std::env::temp_dir().join(format!("rtd-test-{}.json", random_token()));
        let s = Sessions::load(path.clone());
        let a = s.create("1.1.1.1", "A".into(), "", 2);
        let b = s.create("1.1.1.2", "B".into(), "", 2);
        // A was used after B, so B goes.
        s.inner.lock().unwrap().sessions[1].last_seen -= 100;
        let c = s.create("1.1.1.3", "C".into(), "", 2);
        assert!(s.touch(&a, "1.1.1.1") && !s.touch(&b, "1.1.1.2") && s.touch(&c, "1.1.1.3"));
        // At least one device, the new one.
        let d = s.create("1.1.1.4", "D".into(), "", 0);
        assert!(s.touch(&d, "1.1.1.4") && !s.touch(&a, "1.1.1.1"));
        let _ = std::fs::remove_file(path);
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
