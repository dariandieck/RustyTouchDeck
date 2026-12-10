//! Dialog on the PC that approves a device: Allow or Deny, then the code for the device.
//! A Windows task dialog, because it can switch to the code page and close itself when the
//! request ends. Needs Common Controls 6 (manifest embedded by build.rs).

use std::cell::OnceCell;
use std::sync::Arc;

use windows::Win32::Foundation::{HWND, LPARAM, S_FALSE, S_OK, WPARAM};
use windows::Win32::UI::Controls::*;
use windows::Win32::UI::WindowsAndMessaging::{HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE, SendMessageW, SetWindowPos};
use windows::core::{HRESULT, HSTRING, PCWSTR, Result, w};

use super::window::app_icon;
use crate::app::App;
use crate::config::APP_NAME;

const ID_ALLOW: i32 = 100;
const ID_DENY: i32 = 101;

struct Dialog {
    app: Arc<App>,
    id: String,
    agent: String,
    ip: String,
    // The dialog gets pointers to its texts, so each lives until it is closed.
    title: HSTRING,
    question: HSTRING,
    code: OnceCell<HSTRING>,
    device: HSTRING,
    /// With the network name, once it is found.
    named_device: OnceCell<HSTRING>,
    ask_buttons: [TASKDIALOG_BUTTON; 2],
    code_buttons: [TASKDIALOG_BUTTON; 1],
}

impl Dialog {
    fn config(&self, heading: &HSTRING, buttons: &[TASKDIALOG_BUTTON]) -> TASKDIALOGCONFIG {
        TASKDIALOGCONFIG {
            cbSize: std::mem::size_of::<TASKDIALOGCONFIG>() as u32,
            dwFlags: TDF_ALLOW_DIALOG_CANCELLATION | TDF_CALLBACK_TIMER | TDF_USE_HICON_MAIN,
            pszWindowTitle: PCWSTR(self.title.as_ptr()),
            Anonymous1: TASKDIALOGCONFIG_0 { hMainIcon: unsafe { app_icon() } },
            pszMainInstruction: PCWSTR(heading.as_ptr()),
            pszContent: PCWSTR(self.named_device.get().unwrap_or(&self.device).as_ptr()),
            cButtons: buttons.len() as u32,
            pButtons: buttons.as_ptr(),
            // It may pop up while someone types: Enter or Space must not allow.
            nDefaultButton: ID_DENY,
            pfCallback: Some(callback),
            lpCallbackData: self as *const Dialog as isize,
            ..Default::default()
        }
    }
}

fn device_text(host: Option<&str>, agent: &str, ip: &str) -> HSTRING {
    match host {
        Some(host) => format!("{host}\n{agent}\n{ip}"),
        None => format!("{agent}\n{ip}"),
    }
    .into()
}

/// Blocks until the dialog is closed, by the user or because the request ended.
pub fn ask(app: &Arc<App>, id: &str, agent: &str, ip: &str) -> Result<()> {
    let dialog = Dialog {
        app: app.clone(),
        id: id.to_string(),
        agent: agent.to_string(),
        ip: ip.to_string(),
        title: APP_NAME.into(),
        question: "Allow this device?".into(),
        code: OnceCell::new(),
        device: device_text(None, agent, ip),
        named_device: OnceCell::new(),
        ask_buttons: [
            TASKDIALOG_BUTTON { nButtonID: ID_ALLOW, pszButtonText: w!("Allow") },
            TASKDIALOG_BUTTON { nButtonID: ID_DENY, pszButtonText: w!("Deny") },
        ],
        code_buttons: [TASKDIALOG_BUTTON { nButtonID: ID_DENY, pszButtonText: w!("Cancel") }],
    };
    unsafe { TaskDialogIndirect(&dialog.config(&dialog.question, &dialog.ask_buttons), None, None, None) }
}

unsafe extern "system" fn callback(hwnd: HWND, msg: TASKDIALOG_NOTIFICATIONS, wparam: WPARAM, _: LPARAM, data: isize) -> HRESULT {
    unsafe {
        let dialog = &*(data as *const Dialog);
        let approvals = &dialog.app.approvals;
        match msg {
            // Windows doesn't give a background program the focus, so at least stay visible.
            TDN_CREATED => {
                let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
            }
            TDN_BUTTON_CLICKED if wparam.0 as i32 == ID_ALLOW => {
                let Some(code) = approvals.allow(&dialog.id) else { return S_OK };
                let heading = dialog.code.get_or_init(|| format!("{} {}", &code[..3], &code[3..]).into());
                let page = dialog.config(heading, &dialog.code_buttons);
                SendMessageW(hwnd, TDM_NAVIGATE_PAGE.0 as u32, None, Some(LPARAM(&page as *const _ as isize)));
                return S_FALSE;
            }
            // About five times a second: the request ended, or the device's name was found.
            TDN_TIMER => {
                if !approvals.open(&dialog.id) {
                    SendMessageW(hwnd, TDM_CLICK_BUTTON.0 as u32, Some(WPARAM(ID_DENY as usize)), None);
                } else if dialog.named_device.get().is_none()
                    && let Some(host) = approvals.host(&dialog.id)
                {
                    let text = dialog.named_device.get_or_init(|| device_text(Some(&host), &dialog.agent, &dialog.ip));
                    SendMessageW(hwnd, TDM_SET_ELEMENT_TEXT.0 as u32, Some(WPARAM(TDE_CONTENT.0 as usize)), Some(LPARAM(text.as_ptr() as isize)));
                }
            }
            _ => {}
        }
        S_OK
    }
}
