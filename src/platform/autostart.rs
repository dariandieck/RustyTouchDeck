//! Start at Windows sign-in via the registry key
//! `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (no admin rights needed).

use anyhow::{Result, anyhow};
use windows::Win32::System::Registry::*;
use windows::core::{HSTRING, PCWSTR, w};

const RUN_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const VALUE_NAME: PCWSTR = if crate::config::DEV { w!("RustyTouchDeck Dev") } else { w!("RustyTouchDeck") };

fn command_line() -> Result<String> {
    let exe = std::env::current_exe()?;
    Ok(format!("\"{}\"", exe.display()))
}

/// Returns the registered command, if any.
fn registered() -> Option<String> {
    let mut buf = [0u16; 1024];
    let mut size = (buf.len() * 2) as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            RUN_KEY,
            VALUE_NAME,
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if status.is_err() {
        return None;
    }
    let len = (size as usize / 2).saturating_sub(1);
    Some(String::from_utf16_lossy(&buf[..len]))
}

/// Enabled if the entry points to exactly this .exe.
pub fn is_enabled() -> bool {
    match (registered(), command_line()) {
        (Some(reg), Ok(cmd)) => reg.eq_ignore_ascii_case(&cmd),
        _ => false,
    }
}

pub fn set(enabled: bool) -> Result<()> {
    let status = unsafe {
        if enabled {
            let cmd = HSTRING::from(command_line()?);
            let bytes = std::slice::from_raw_parts(cmd.as_ptr().cast::<u8>(), (cmd.len() + 1) * 2);
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                RUN_KEY,
                VALUE_NAME,
                REG_SZ.0,
                Some(bytes.as_ptr().cast()),
                bytes.len() as u32,
            )
        } else {
            RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN_KEY, VALUE_NAME)
        }
    };
    if status.is_err() && enabled {
        return Err(anyhow!("Failed to write autostart entry: {status:?}"));
    }
    Ok(())
}
