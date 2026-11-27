//! Keyboard input via `SendInput`: key combinations, Unicode text, media keys.
//!
//! Note: Windows blocks input into elevated (admin) windows unless the server
//! itself runs as admin (UIPI).

use anyhow::{Result, bail};
use windows::Win32::UI::Input::KeyboardAndMouse::*;

pub enum MediaKey {
    PlayPause,
    Next,
    Previous,
    Stop,
}

pub fn media(key: MediaKey) -> Result<()> {
    let vk = match key {
        MediaKey::PlayPause => VK_MEDIA_PLAY_PAUSE,
        MediaKey::Next => VK_MEDIA_NEXT_TRACK,
        MediaKey::Previous => VK_MEDIA_PREV_TRACK,
        MediaKey::Stop => VK_MEDIA_STOP,
    };
    send(&[key_input(vk, false), key_input(vk, true)])
}

/// Multiple combinations separated by spaces, keys within a combination by `+`.
/// Example: `"ctrl+shift+esc"`, `"win+d"`, `"ctrl+a ctrl+c"`.
pub fn send_combo(spec: &str) -> Result<()> {
    for combo in spec.split_whitespace() {
        let keys = combo
            .split('+')
            .map(|name| parse_key(name).ok_or_else(|| anyhow::anyhow!("Unknown key: {name}")))
            .collect::<Result<Vec<_>>>()?;
        let mut inputs: Vec<INPUT> = keys.iter().map(|vk| key_input(*vk, false)).collect();
        inputs.extend(keys.iter().rev().map(|vk| key_input(*vk, true)));
        send(&inputs)?;
    }
    Ok(())
}

/// Types arbitrary text, including emojis (UTF-16 surrogate pairs are sent individually).
pub fn type_text(text: &str) -> Result<()> {
    let mut inputs = Vec::with_capacity(text.len() * 2);
    for ch in text.chars() {
        match ch {
            '\r' => {}
            '\n' => inputs.extend([key_input(VK_RETURN, false), key_input(VK_RETURN, true)]),
            '\t' => inputs.extend([key_input(VK_TAB, false), key_input(VK_TAB, true)]),
            _ => {
                let mut buf = [0u16; 2];
                for unit in ch.encode_utf16(&mut buf) {
                    inputs.push(unicode_input(*unit, false));
                    inputs.push(unicode_input(*unit, true));
                }
            }
        }
    }
    send(&inputs)
}

pub fn ctrl_v() -> Result<()> {
    send_combo("ctrl+v")
}

fn send(inputs: &[INPUT]) -> Result<()> {
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        bail!("SendInput blocked (target window may be running as admin)");
    }
    Ok(())
}

fn key_input(vk: VIRTUAL_KEY, up: bool) -> INPUT {
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    if is_extended(vk) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    keyboard(vk, 0, flags)
}

fn unicode_input(unit: u16, up: bool) -> INPUT {
    let mut flags = KEYEVENTF_UNICODE;
    if up {
        flags |= KEYEVENTF_KEYUP;
    }
    keyboard(VIRTUAL_KEY(0), unit, flags)
}

fn keyboard(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    }
}

/// Navigation and right-hand modifier keys need the extended flag,
/// otherwise some programs interpret them as numpad keys.
fn is_extended(vk: VIRTUAL_KEY) -> bool {
    matches!(
        vk,
        VK_LEFT | VK_RIGHT | VK_UP | VK_DOWN | VK_HOME | VK_END | VK_PRIOR | VK_NEXT
            | VK_INSERT | VK_DELETE | VK_RCONTROL | VK_RMENU | VK_LWIN | VK_RWIN | VK_APPS
            | VK_SNAPSHOT | VK_DIVIDE | VK_NUMLOCK
    )
}

/// Key name -> virtual key. Single letters/digits directly, otherwise names.
pub fn parse_key(name: &str) -> Option<VIRTUAL_KEY> {
    let lower = name.trim().to_ascii_lowercase();
    let bytes = lower.as_bytes();
    if bytes.len() == 1 && (bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit()) {
        return Some(VIRTUAL_KEY(bytes[0].to_ascii_uppercase() as u16));
    }
    if let Some(n) = lower.strip_prefix('f').and_then(|n| n.parse::<u16>().ok()) {
        if (1..=24).contains(&n) {
            return Some(VIRTUAL_KEY(VK_F1.0 + n - 1));
        }
    }
    if let Some(n) = lower.strip_prefix("num").and_then(|n| n.parse::<u16>().ok()) {
        if n <= 9 {
            return Some(VIRTUAL_KEY(VK_NUMPAD0.0 + n));
        }
    }
    let vk = match lower.as_str() {
        "ctrl" | "control" => VK_CONTROL,
        "lctrl" => VK_LCONTROL,
        "rctrl" => VK_RCONTROL,
        "shift" => VK_SHIFT,
        "lshift" => VK_LSHIFT,
        "rshift" => VK_RSHIFT,
        "alt" => VK_MENU,
        "lalt" => VK_LMENU,
        "ralt" | "altgr" => VK_RMENU,
        "win" | "meta" | "super" => VK_LWIN,
        "enter" | "return" => VK_RETURN,
        "esc" | "escape" => VK_ESCAPE,
        "tab" => VK_TAB,
        "space" => VK_SPACE,
        "backspace" => VK_BACK,
        "delete" | "del" => VK_DELETE,
        "insert" | "ins" => VK_INSERT,
        "home" => VK_HOME,
        "end" => VK_END,
        "pageup" | "pgup" => VK_PRIOR,
        "pagedown" | "pgdn" => VK_NEXT,
        "up" => VK_UP,
        "down" => VK_DOWN,
        "left" => VK_LEFT,
        "right" => VK_RIGHT,
        "capslock" => VK_CAPITAL,
        "numlock" => VK_NUMLOCK,
        "scrolllock" => VK_SCROLL,
        "printscreen" | "print" => VK_SNAPSHOT,
        "pause" => VK_PAUSE,
        "menu" | "apps" => VK_APPS,
        "volumeup" => VK_VOLUME_UP,
        "volumedown" => VK_VOLUME_DOWN,
        "volumemute" => VK_VOLUME_MUTE,
        "playpause" => VK_MEDIA_PLAY_PAUSE,
        "nexttrack" => VK_MEDIA_NEXT_TRACK,
        "prevtrack" => VK_MEDIA_PREV_TRACK,
        "mediastop" => VK_MEDIA_STOP,
        "plus" => VK_OEM_PLUS,
        "minus" => VK_OEM_MINUS,
        "comma" => VK_OEM_COMMA,
        "period" => VK_OEM_PERIOD,
        "numadd" => VK_ADD,
        "numsub" => VK_SUBTRACT,
        "nummul" => VK_MULTIPLY,
        "numdiv" => VK_DIVIDE,
        _ => return None,
    };
    Some(vk)
}
