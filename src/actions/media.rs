//! What is playing, via Windows' media session API (GSMTC): the same session the Windows
//! media flyout shows, so it works for any player that reports to it (Spotify, browsers
//! with YouTube, ...). Needs COM on the calling thread (`crate::platform::com_init()`).

use std::sync::OnceLock;

use anyhow::{Context, Result, bail};
use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Win32::System::SystemInformation::GetSystemTimeAsFileTime;

/// WinRT times and positions are in 100 ns ticks.
const TICKS_PER_SECOND: f64 = 10_000_000.0;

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

/// Moves the playing track by `seconds` (negative = back). Works only where the player lets
/// Windows change the position (e.g. browsers for sites that support it); others refuse.
pub fn seek(seconds: f64) -> Result<()> {
    let session = current_session()?.context("Nothing is playing")?;
    let info = session.GetPlaybackInfo()?;
    if !info.Controls()?.IsPlaybackPositionEnabled()? {
        bail!("The player doesn't allow seeking");
    }
    let timeline = session.GetTimelineProperties()?;
    let mut position = timeline.Position()?.Duration;
    // The position is a snapshot from LastUpdatedTime; while playing, the track moved on since.
    if info.PlaybackStatus()? == Status::Playing {
        let now = unsafe { GetSystemTimeAsFileTime() };
        let now = ((now.dwHighDateTime as i64) << 32) | now.dwLowDateTime as i64;
        position += (now - timeline.LastUpdatedTime()?.UniversalTime).max(0);
    }
    let start = timeline.StartTime()?.Duration;
    let end = timeline.EndTime()?.Duration;
    let mut target = (position + (seconds * TICKS_PER_SECOND) as i64).max(start);
    if end > start {
        target = target.min(end);
    }
    if !session.TryChangePlaybackPositionAsync(target)?.join()? {
        bail!("The player refused the new position");
    }
    Ok(())
}
