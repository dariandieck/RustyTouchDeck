//! Shared state used by the HTTP threads and the tray.

use anyhow::Result;

use crate::config::{ConfigStore, Paths};
use crate::http::auth::Sessions;

pub struct App {
    pub paths: Paths,
    pub config: ConfigStore,
    pub sessions: Sessions,
}

impl App {
    pub fn new(paths: Paths) -> Result<Self> {
        Ok(Self {
            config: ConfigStore::load(paths.config.clone())?,
            sessions: Sessions::load(paths.sessions.clone()),
            paths,
        })
    }
}
