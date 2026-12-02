//! Shared state used by the HTTP threads and the tray.

use anyhow::Result;

use crate::config::{ConfigStore, Paths};
use crate::http::auth::Sessions;

pub struct App {
    pub paths: Paths,
    pub config: ConfigStore,
    pub sessions: Sessions,
    /// Decided once on start: certificate and key present. Changes need a restart.
    pub https: bool,
}

impl App {
    pub fn new(paths: Paths) -> Result<Self> {
        crate::http::layouts::migrate(&paths.legacy_layout, &paths.layouts);
        crate::actions::sound::set_dir(paths.sounds.clone());
        Ok(Self {
            https: paths.cert.exists() && paths.key.exists(),
            config: ConfigStore::load(paths.config.clone())?,
            sessions: Sessions::load(paths.sessions.clone()),
            paths,
        })
    }
}
