//! Volume, mute, microphone and output device via the Windows Core Audio API (COM).
//!
//! Every thread using these functions must call `crate::platform::com_init()` first.

use std::ffi::c_void;

use anyhow::{Context, Result, anyhow};
use serde::Serialize;
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::*;
use windows::core::{GUID, HRESULT, IUnknown, IUnknown_Vtbl, PCWSTR, interface};

#[derive(Serialize)]
pub struct AudioState {
    /// 0–100
    pub volume: f32,
    pub muted: bool,
    pub mic_muted: Option<bool>,
    pub output: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub default: bool,
}

fn enumerator() -> Result<IMMDeviceEnumerator> {
    unsafe { Ok(CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?) }
}

fn endpoint_volume(flow: EDataFlow) -> Result<IAudioEndpointVolume> {
    unsafe {
        let device = enumerator()?
            .GetDefaultAudioEndpoint(flow, eMultimedia)
            .context("No default audio device")?;
        Ok(device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)?)
    }
}

pub fn state() -> Result<AudioState> {
    unsafe {
        let out = endpoint_volume(eRender)?;
        let mic_muted = endpoint_volume(eCapture).ok().and_then(|m| m.GetMute().ok()).map(|b| b.as_bool());
        let output = enumerator()?
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .ok()
            .and_then(|d| friendly_name(&d).ok());
        Ok(AudioState {
            volume: (out.GetMasterVolumeLevelScalar()? * 100.0).round(),
            muted: out.GetMute()?.as_bool(),
            mic_muted,
            output,
        })
    }
}

/// Below half a percent counts as 0, which mutes (user's wish: the volume icon then shows
/// muted and the mute button lights up); any other value unmutes, like Windows' own slider.
pub fn set_volume(percent: f32) -> Result<()> {
    let level = if percent < 0.5 { 0.0 } else { (percent / 100.0).min(1.0) };
    unsafe {
        let ep = endpoint_volume(eRender)?;
        ep.SetMasterVolumeLevelScalar(level, std::ptr::null())?;
        ep.SetMute(level == 0.0, std::ptr::null())?;
    }
    Ok(())
}

pub fn change_volume(delta_percent: f32) -> Result<()> {
    let current = unsafe { endpoint_volume(eRender)?.GetMasterVolumeLevelScalar()? } * 100.0;
    set_volume(current + delta_percent)
}

pub fn toggle_mute() -> Result<()> {
    unsafe {
        let ep = endpoint_volume(eRender)?;
        let muted = ep.GetMute()?.as_bool();
        ep.SetMute(!muted, std::ptr::null())?;
    }
    Ok(())
}

pub fn toggle_mic() -> Result<()> {
    unsafe {
        let ep = endpoint_volume(eCapture).context("No microphone found")?;
        let muted = ep.GetMute()?.as_bool();
        ep.SetMute(!muted, std::ptr::null())?;
    }
    Ok(())
}

/// Active output devices (speakers, headset ...).
pub fn outputs() -> Result<Vec<Device>> {
    unsafe {
        let en = enumerator()?;
        let default_id = en
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .ok()
            .and_then(|d| device_id(&d).ok());
        let collection = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        let mut list = Vec::new();
        for i in 0..collection.GetCount()? {
            let dev = collection.Item(i)?;
            let id = device_id(&dev)?;
            list.push(Device {
                default: default_id.as_deref() == Some(id.as_str()),
                name: friendly_name(&dev).unwrap_or_else(|_| id.clone()),
                id,
            });
        }
        Ok(list)
    }
}

/// Exact ID, exact name or substring of the name (case-insensitive).
fn find<'a>(devices: &'a [Device], query: &str) -> Option<&'a Device> {
    let q = query.to_lowercase();
    devices
        .iter()
        .find(|d| d.id == query || d.name.to_lowercase() == q)
        .or_else(|| devices.iter().find(|d| d.name.to_lowercase().contains(&q)))
}

/// Empty = "Default output": whatever Windows uses stays, so there is nothing to switch.
pub fn set_output(query: &str) -> Result<()> {
    if query.trim().is_empty() {
        return Ok(());
    }
    let devices = outputs()?;
    let dev = find(&devices, query).ok_or_else(|| anyhow!("Output device '{query}' not found"))?;
    set_default(&dev.id)
}

pub fn cycle_output(queries: &[String]) -> Result<()> {
    let all = outputs()?;
    let candidates: Vec<&Device> = if queries.is_empty() {
        all.iter().collect()
    } else {
        queries.iter().filter_map(|q| find(&all, q)).collect()
    };
    if candidates.is_empty() {
        return Err(anyhow!("No matching output devices"));
    }
    let current = candidates.iter().position(|d| d.default);
    let next = match current {
        Some(i) => candidates[(i + 1) % candidates.len()],
        None => candidates[0],
    };
    set_default(&next.id)
}

unsafe fn device_id(dev: &IMMDevice) -> Result<String> {
    unsafe {
        let pwstr = dev.GetId()?;
        let id = pwstr.to_string();
        CoTaskMemFree(Some(pwstr.0 as *const c_void));
        Ok(id?)
    }
}

unsafe fn friendly_name(dev: &IMMDevice) -> Result<String> {
    unsafe {
        let store = dev.OpenPropertyStore(STGM_READ)?;
        let value = store.GetValue(&PKEY_Device_FriendlyName)?;
        Ok(value.to_string())
    }
}

// --- Set default device ---------------------------------------------------------------
// Windows has no official API for this. IPolicyConfig is undocumented, but has been used
// unchanged since Windows 7 by tools like SoundSwitch/EarTrumpet.
// Only the method order matters (vtable); unused parameters are placeholders.

#[allow(non_snake_case)]
mod policy {
    use super::*;

    #[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    pub unsafe trait IPolicyConfig: IUnknown {
        fn GetMixFormat(&self, id: PCWSTR, fmt: *mut c_void) -> HRESULT;
        fn GetDeviceFormat(&self, id: PCWSTR, default: i32, fmt: *mut c_void) -> HRESULT;
        fn ResetDeviceFormat(&self, id: PCWSTR) -> HRESULT;
        fn SetDeviceFormat(&self, id: PCWSTR, a: *mut c_void, b: *mut c_void) -> HRESULT;
        fn GetProcessingPeriod(&self, id: PCWSTR, default: i32, a: *mut i64, b: *mut i64) -> HRESULT;
        fn SetProcessingPeriod(&self, id: PCWSTR, period: *mut i64) -> HRESULT;
        fn GetShareMode(&self, id: PCWSTR, mode: *mut c_void) -> HRESULT;
        fn SetShareMode(&self, id: PCWSTR, mode: *mut c_void) -> HRESULT;
        fn GetPropertyValue(&self, id: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
        fn SetPropertyValue(&self, id: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
        fn SetDefaultEndpoint(&self, id: PCWSTR, role: ERole) -> HRESULT;
        fn SetEndpointVisibility(&self, id: PCWSTR, visible: i32) -> HRESULT;
    }

    const CLSID_POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    pub fn set_default(id: &str) -> Result<()> {
        let wide: Vec<u16> = id.encode_utf16().chain(Some(0)).collect();
        unsafe {
            let policy: IPolicyConfig = CoCreateInstance(&CLSID_POLICY_CONFIG_CLIENT, None, CLSCTX_ALL)?;
            for role in [eConsole, eMultimedia, eCommunications] {
                policy.SetDefaultEndpoint(PCWSTR(wide.as_ptr()), role).ok()?;
            }
        }
        Ok(())
    }
}
use policy::set_default;
