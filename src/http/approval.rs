//! Approval of a device on the PC: after the right password, a dialog on the PC asks for
//! permission, then shows a one-time code the device has to enter. One request at a time, in
//! RAM. The approval itself is kept by `Sessions` for `auth::APPROVAL`.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use super::auth;
use crate::app::App;
use crate::log;

/// Time to answer the dialog, and again to enter the code.
const TIMEOUT: Duration = Duration::from_secs(120);
const MAX_WRONG_CODES: u32 = 3;

/// What the device gets once the code is right.
#[derive(Clone, Debug, PartialEq)]
pub enum Purpose {
    SignIn { agent: String },
    /// Password confirmation of this signed-in session.
    Elevate { session: String },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    /// The dialog waits for Allow or Deny.
    Asking,
    /// The PC shows the code.
    Code,
    Denied,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Approved(Purpose),
    Wrong,
    /// No such request (any more), or too many wrong codes.
    Over,
}

struct Request {
    id: String,
    ip: String,
    purpose: Purpose,
    phase: Phase,
    code: String,
    wrong: u32,
    until: Instant,
    /// Network name of the device, found while the dialog is already open.
    host: Option<String>,
}

#[derive(Default)]
pub struct Approvals {
    current: Mutex<Option<Request>>,
}

impl Approvals {
    /// New request; `None` while another device waits. A device that asks again replaces its
    /// own request (its page was reloaded).
    fn begin(&self, ip: &str, purpose: Purpose) -> Option<String> {
        let mut current = self.current.lock().unwrap();
        if current.as_ref().is_some_and(|r| r.ip != ip && r.phase != Phase::Denied && Instant::now() < r.until) {
            return None;
        }
        let id = auth::random_token();
        *current = Some(Request {
            id: id.clone(),
            ip: ip.to_string(),
            purpose,
            phase: Phase::Asking,
            code: String::new(),
            wrong: 0,
            until: Instant::now() + TIMEOUT,
            host: None,
        });
        Some(id)
    }

    /// Runs `f` on the request if it still exists.
    fn with<T>(&self, id: &str, f: impl FnOnce(&mut Request) -> T) -> Option<T> {
        let mut current = self.current.lock().unwrap();
        if current.as_ref().is_some_and(|r| Instant::now() >= r.until) {
            *current = None;
        }
        current.as_mut().filter(|r| auth::constant_time_eq(r.id.as_bytes(), id.as_bytes())).map(f)
    }

    /// For the device that asked; `None` when the request is over.
    pub fn phase(&self, id: &str, ip: &str) -> Option<Phase> {
        self.with(id, |r| (r.ip == ip).then_some(r.phase)).flatten()
    }

    /// The dialog stays open while this is true.
    pub fn open(&self, id: &str) -> bool {
        self.with(id, |r| r.phase != Phase::Denied).unwrap_or(false)
    }

    pub fn host(&self, id: &str) -> Option<String> {
        self.with(id, |r| r.host.clone()).flatten()
    }

    /// Allowed in the dialog; returns the code to show.
    pub fn allow(&self, id: &str) -> Option<String> {
        self.with(id, |r| {
            let mut bytes = [0u8; 4];
            getrandom::fill(&mut bytes).expect("Random source unavailable");
            r.code = format!("{:06}", u32::from_le_bytes(bytes) % 1_000_000);
            r.phase = Phase::Code;
            r.until = Instant::now() + TIMEOUT;
            r.code.clone()
        })
    }

    /// Denied or closed in the dialog; false when the request was already over.
    pub fn deny(&self, id: &str) -> bool {
        self.with(id, |r| std::mem::replace(&mut r.phase, Phase::Denied) != Phase::Denied).unwrap_or(false)
    }

    /// The device entered the code.
    pub fn submit(&self, id: &str, ip: &str, code: &str) -> Outcome {
        let outcome = self.with(id, |r| {
            if r.ip != ip || r.phase != Phase::Code {
                return Outcome::Over;
            }
            if auth::constant_time_eq(r.code.as_bytes(), code.as_bytes()) {
                return Outcome::Approved(r.purpose.clone());
            }
            r.wrong += 1;
            if r.wrong < MAX_WRONG_CODES { Outcome::Wrong } else { Outcome::Over }
        });
        match outcome {
            Some(Outcome::Wrong) => Outcome::Wrong,
            Some(done) => {
                self.cancel(id, ip);
                done
            }
            None => Outcome::Over,
        }
    }

    /// Ends the request, which also closes the dialog.
    pub fn cancel(&self, id: &str, ip: &str) {
        if self.with(id, |r| r.ip == ip).unwrap_or(false) {
            *self.current.lock().unwrap() = None;
        }
    }
}

/// Asks on the PC in a thread of its own; returns the request's ID, or `None` while another
/// device waits.
pub fn request(app: &Arc<App>, ip: &str, agent: &str, purpose: Purpose) -> Option<String> {
    let id = app.approvals.begin(ip, purpose)?;
    log::info(&format!("Approval for {agent} from {ip} requested"));
    {
        let (app, id, ip) = (app.clone(), id.clone(), ip.to_string());
        std::thread::spawn(move || {
            if let Some(host) = crate::platform::host_name(&ip) {
                app.approvals.with(&id, |r| r.host = Some(host));
            }
        });
    }
    let (app, id2, ip, agent) = (app.clone(), id.clone(), ip.to_string(), agent.to_string());
    std::thread::spawn(move || {
        let shown = crate::platform::approval::ask(&app, &id2, &agent, &ip);
        if let Err(e) = &shown {
            log::error(&format!("Approval dialog: {e}"));
        }
        // Still open here means: denied, closed, or the dialog could not be shown.
        if app.approvals.deny(&id2) {
            log::info(&format!("Approval for {agent} from {ip} denied"));
            if shown.is_ok() {
                app.login_guard.failed(&ip);
            }
        }
    });
    Some(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sign_in() -> Purpose {
        Purpose::SignIn { agent: "iPhone, Safari".into() }
    }

    #[test]
    fn code_after_allow_only() {
        let a = Approvals::default();
        let id = a.begin("1.1.1.1", sign_in()).unwrap();
        assert_eq!(a.phase(&id, "1.1.1.1"), Some(Phase::Asking));
        assert_eq!(a.phase(&id, "2.2.2.2"), None);
        // Nothing to guess before the code exists; trying ends the request.
        assert_eq!(a.submit(&id, "1.1.1.1", ""), Outcome::Over);
        assert!(!a.open(&id));

        let id = a.begin("1.1.1.1", sign_in()).unwrap();
        let code = a.allow(&id).unwrap();
        assert_eq!(code.len(), 6);
        assert_eq!(a.phase(&id, "1.1.1.1"), Some(Phase::Code));
        assert_eq!(a.submit(&id, "1.1.1.1", "x"), Outcome::Wrong);
        assert_eq!(a.submit(&id, "1.1.1.1", &code), Outcome::Approved(sign_in()));
        assert_eq!(a.submit(&id, "1.1.1.1", &code), Outcome::Over);
    }

    #[test]
    fn three_wrong_codes_end_it() {
        let a = Approvals::default();
        let id = a.begin("1.1.1.1", sign_in()).unwrap();
        let code = a.allow(&id).unwrap();
        assert_eq!(a.submit(&id, "1.1.1.1", "x"), Outcome::Wrong);
        assert_eq!(a.submit(&id, "1.1.1.1", "x"), Outcome::Wrong);
        assert_eq!(a.submit(&id, "1.1.1.1", "x"), Outcome::Over);
        assert_eq!(a.submit(&id, "1.1.1.1", &code), Outcome::Over);
    }

    #[test]
    fn expires() {
        let a = Approvals::default();
        let id = a.begin("1.1.1.1", sign_in()).unwrap();
        let code = a.allow(&id).unwrap();
        a.with(&id, |r| r.until = Instant::now());
        assert!(!a.open(&id) && !a.deny(&id));
        assert_eq!(a.phase(&id, "1.1.1.1"), None);
        assert_eq!(a.submit(&id, "1.1.1.1", &code), Outcome::Over);
    }

    #[test]
    fn one_at_a_time() {
        let a = Approvals::default();
        let first = a.begin("1.1.1.1", sign_in()).unwrap();
        assert!(a.begin("2.2.2.2", sign_in()).is_none());
        // The same device asks again: its old dialog closes.
        let second = a.begin("1.1.1.1", sign_in()).unwrap();
        assert!(!a.open(&first) && a.open(&second));
        assert!(a.deny(&second));
        assert!(!a.deny(&second));
        assert_eq!(a.phase(&second, "1.1.1.1"), Some(Phase::Denied));
        assert!(a.begin("2.2.2.2", sign_in()).is_some());
    }
}
