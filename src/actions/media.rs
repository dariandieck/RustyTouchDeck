//! What is playing, via Windows' media session API (GSMTC): the same session the Windows
//! media flyout shows, so it works for any player that reports to it (Spotify, browsers
//! with YouTube, ...). Needs COM on the calling thread (`crate::platform::com_init()`).

use std::sync::OnceLock;

use anyhow::Result;
use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
};

#[derive(Serialize)]
pub struct NowPlaying {
    pub title: String,
    pub artist: String,
    /// Empty when the player reports none.
    pub album: String,
}

/// Created on first use only, so decks that never show media info don't load the API.
fn manager() -> Result<&'static Manager> {
    static MANAGER: OnceLock<Manager> = OnceLock::new();
    if let Some(m) = MANAGER.get() {
        return Ok(m);
    }
    let m = Manager::RequestAsync()?.join()?;
    Ok(MANAGER.get_or_init(|| m))
}

/// The session Windows considers current; None when nothing is playing or paused.
pub(crate) fn current_session() -> Result<Option<Session>> {
    Ok(manager()?.GetCurrentSession().ok())
}

pub fn now_playing() -> Result<Option<NowPlaying>> {
    let Some(session) = current_session()? else { return Ok(None) };
    let p = session.TryGetMediaPropertiesAsync()?.join()?;
    Ok(Some(NowPlaying {
        title: p.Title()?.to_string(),
        artist: p.Artist()?.to_string(),
        album: p.AlbumTitle()?.to_string(),
    }))
}
