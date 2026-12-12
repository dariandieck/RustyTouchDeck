// Release builds run without a console window. Debug builds keep the console for logging.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod actions;
mod app;
mod config;
mod http;
mod log;
mod platform;

use std::sync::Arc;

use anyhow::Result;

/// `--restarted-from <pid>`: started by the tray's Restart, which quits right after.
pub const RESTART_ARG: &str = "--restarted-from";
/// Run by the MSI on uninstall: offers to delete the data folder.
const REMOVE_DATA_ARG: &str = "--remove-data";

fn main() {
    if let Err(e) = run() {
        log::error(&format!("{e:#}"));
        platform::message_box(&format!("{} – Error", config::APP_NAME), &format!("{e:#}"));
        std::process::exit(1);
    }
}

fn run() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let first = args.next();
    if first.as_deref() == Some(REMOVE_DATA_ARG) {
        return remove_data();
    }
    if first.as_deref() == Some(RESTART_ARG) {
        // The old instance still holds the single-instance mutex and the port.
        if let Some(pid) = args.next().and_then(|p| p.parse().ok()) {
            platform::wait_for_exit(pid, 10_000);
        }
    }

    let paths = config::Paths::resolve()?;
    let Some(_instance) = platform::single_instance(&paths.data_dir) else {
        // Already running: do nothing (e.g. autostart + manual start).
        return Ok(());
    };

    log::init(paths.log.clone());
    let first_run = config::ensure_default(&paths.config)?;
    if let Err(e) = config::sync_security(&paths.config) {
        log::error(&format!("Could not update [security] in config.toml: {e:#}"));
    }

    let app = Arc::new(app::App::new(paths)?);
    actions::clipboard::set_max_entries(app.config.get().clipboard_history);
    http::start(app.clone())?;

    // No window on first run (user's wish): GUIDE.md tells where the address and password are.
    // The dev variant doesn't start with Windows by itself, so a login never starts it next to
    // the release.
    if first_run && !config::DEV {
        if let Err(e) = platform::autostart::set(true) {
            log::error(&format!("{e:#}"));
        }
    }

    platform::window::run(app)
}

/// Asks whether the data folder goes too (uninstall). Windows' Uninstall button shows no installer
/// pages, so the question comes from here. The folder is looked up through the user's profile,
/// not %APPDATA%: if this runs in another account, it finds no folder and asks nothing
/// (`RTD_DATA_DIR` still overrides it, like for the server).
fn remove_data() -> Result<()> {
    let dir = std::env::var_os("RTD_DATA_DIR").map(std::path::PathBuf::from);
    let Some(dir) = dir.or_else(|| platform::roaming_app_data().map(|d| d.join(config::DATA_FOLDER))).filter(|d| d.is_dir()) else {
        return Ok(());
    };
    let question = format!(
        "Also delete your {} data?\n\nSettings, password, layouts, images, sounds and the HTTPS certificate in:\n{}",
        config::APP_NAME,
        dir.display()
    );
    if !platform::confirm_no_default(&question) {
        return Ok(());
    }
    // The running server keeps the log open and would write files again.
    platform::window::close_running();
    // Free once it has quit; held until the end, so it can't start again meanwhile.
    let _instance = (0..100).find_map(|_| {
        platform::single_instance(&dir).or_else(|| {
            std::thread::sleep(std::time::Duration::from_millis(100));
            None
        })
    });
    // Trust in a CA whose key is gone would only be a leftover; Windows asks before removing it.
    let root_ca = dir.join("rootCA.pem");
    if platform::cert_store::is_trusted(&root_ca) {
        let _ = platform::cert_store::set_trusted(&root_ca, false);
    }
    std::fs::remove_dir_all(&dir).map_err(|e| anyhow::anyhow!("Could not delete {}: {e}", dir.display()))
}
