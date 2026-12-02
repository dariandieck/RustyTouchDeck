//! What is playing, via Windows' media session API (GSMTC): the same session the Windows
//! media flyout shows, so it works for any player that reports to it (Spotify, browsers
//! with YouTube, ...). Needs COM on the calling thread (`crate::platform::com_init()`).

use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::{DataReader, IInputStream};
use windows::Win32::System::SystemInformation::GetSystemTimeAsFileTime;
use windows_core::Interface;

/// WinRT times and positions are in 100 ns ticks.
const TICKS_PER_SECOND: f64 = 10_000_000.0;
/// Covers are small JPEG/PNG pictures; anything bigger is not worth keeping in memory.
const MAX_COVER_BYTES: u32 = 2 * 1024 * 1024;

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

/// Re-read the cover this long after a track change: some players set it after the title.
const COVER_SETTLE: Duration = Duration::from_secs(10);

struct Cover {
    track: String,
    changed: Instant,
    /// Content hash, part of the image URL, so devices can cache each cover for good.
    key: String,
    bytes: Vec<u8>,
}

/// Only the cover of the current track is kept.
static COVER: Mutex<Option<Cover>> = Mutex::new(None);

/// Key of the current cover art, None without track or cover. Reads the cover only when the
/// track changed (and shortly after), not on every poll.
pub fn cover_key() -> Result<Option<String>> {
    let Some(session) = current_session()? else { return Ok(None) };
    let p = session.TryGetMediaPropertiesAsync()?.join()?;
    let track = format!("{}\n{}\n{}", p.Title()?, p.Artist()?, p.AlbumTitle()?);
    let mut cover = COVER.lock().unwrap();
    let changed = match cover.as_ref() {
        Some(c) if c.track == track => {
            if c.changed.elapsed() > COVER_SETTLE {
                return Ok((!c.bytes.is_empty()).then(|| c.key.clone()));
            }
            c.changed
        }
        _ => Instant::now(),
    };
    let bytes = read_cover(&p).unwrap_or_default();
    let mut h = DefaultHasher::new();
    bytes.hash(&mut h);
    let key = format!("{:016x}", h.finish());
    let result = (!bytes.is_empty()).then(|| key.clone());
    *cover = Some(Cover { track, changed, key, bytes });
    Ok(result)
}

fn read_cover(p: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties) -> Result<Vec<u8>> {
    let stream = p.Thumbnail()?.OpenReadAsync()?.join()?;
    let size = u32::try_from(stream.Size()?).context("Cover too large")?;
    if size == 0 || size > MAX_COVER_BYTES {
        bail!("No usable cover");
    }
    let reader = DataReader::CreateDataReader(&stream.cast::<IInputStream>()?)?;
    reader.LoadAsync(size)?.join()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

/// Cover bytes when `key` is still the current cover.
pub fn cover(key: &str) -> Option<Vec<u8>> {
    COVER.lock().unwrap().as_ref().filter(|c| c.key == key && !c.bytes.is_empty()).map(|c| c.bytes.clone())
}
