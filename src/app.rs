//! Shared state used by the HTTP threads and the tray.

use anyhow::Result;

use crate::config::{ConfigStore, Paths};
use crate::http::approval::Approvals;
use crate::http::auth::{LoginGuard, Sessions};

pub struct App {
    pub paths: Paths,
    pub config: ConfigStore,
    pub sessions: Sessions,
    pub login_guard: LoginGuard,
    /// Device that waits for approval on the PC.
    pub approvals: Approvals,
    /// Decided once on start: certificate and key present. Changes need a restart.
    pub https: bool,
}

impl App {
    pub fn new(paths: Paths) -> Result<Self> {
        crate::http::layouts::migrate(&paths.legacy_layout, &paths.layouts);
        crate::config::restore_files(&paths.data_dir);
        crate::http::tls::ensure(&paths);
        crate::actions::sound::set_dir(paths.sounds.clone());
        Ok(Self {
            https: paths.cert.exists() && paths.key.exists(),
            config: ConfigStore::load(paths.config.clone())?,
            sessions: Sessions::load(paths.sessions.clone()),
            login_guard: LoginGuard::default(),
            approvals: Approvals::default(),
            paths,
        })
    }
}
