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

fn main() {
    if let Err(e) = run() {
        log::error(&format!("{e:#}"));
        platform::message_box(&format!("{} – Error", config::APP_NAME), &format!("{e:#}"));
        std::process::exit(1);
    }
}

fn run() -> Result<()> {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() == Some(RESTART_ARG) {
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
    let first_run_password = config::ensure_default(&paths.config)?;
    if let Err(e) = config::sync_security(&paths.config) {
        log::error(&format!("Could not update [security] in config.toml: {e:#}"));
    }

    let app = Arc::new(app::App::new(paths)?);
    actions::clipboard::set_max_entries(app.config.get().clipboard_history);
    http::start(app.clone())?;

    if let Some(password) = first_run_password {
        // On first run, enable autostart and show the credentials. The dev variant doesn't
        // start with Windows by itself, so a login never starts it next to the release.
        if !config::DEV {
            if let Err(e) = platform::autostart::set(true) {
                log::error(&format!("{e:#}"));
            }
        }
        let url = platform::tablet_url(&app.config.get().bind, app.https);
        let autostart = if config::DEV { "off" } else { "enabled" };
        let info = format!(
            "{} is running in the background (tray icon).\n\n\
             Open on your tablet:  {url}\n\
             Password:  {password}\n\n\
             Change password and actions in:\n{}\n\n\
             Start with Windows is {autostart} (tray menu).\n\
             If Windows Firewall asks: allow access on private networks.\n\n\
             Set up phones and tablets (certificate): GUIDE.md next to the program.",
            config::APP_NAME,
            app.paths.config.display()
        );
        std::thread::spawn(move || platform::message_box(config::APP_NAME, &info));
    }

    platform::window::run(app)
}
