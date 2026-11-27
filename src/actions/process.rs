//! Starts programs, targets and scripts from `config.toml`.

use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};

use anyhow::{Context, Result, anyhow, bail};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{PCWSTR, w};

use crate::config::{ActionKind, Config, Shell};
use crate::log;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn run(id: &str, cfg: &Config) -> Result<()> {
    let def = cfg.actions.get(id).ok_or_else(|| anyhow!("Action '{id}' not in config.toml"))?;
    match &def.kind {
        ActionKind::Program { path, args, cwd } => {
            let path = expand_env(path);
            let mut cmd = Command::new(&path);
            cmd.args(args.iter().map(|a| expand_env(a)));
            match cwd {
                Some(dir) => cmd.current_dir(expand_env(dir)),
                None => match Path::new(&path).parent() {
                    Some(parent) if parent.is_dir() => cmd.current_dir(parent),
                    _ => &mut cmd,
                },
            };
            cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
            cmd.spawn().with_context(|| format!("Failed to start {path}"))?;
            Ok(())
        }
        ActionKind::Open { target } => open(&expand_env(target)),
        ActionKind::Script { shell, file, inline, args, cwd, hidden } => {
            let mut cmd = script_command(*shell, file.as_deref(), inline.as_deref())?;
            cmd.args(args.iter().map(|a| expand_env(a)));
            if let Some(dir) = cwd {
                cmd.current_dir(expand_env(dir));
            }
            if *hidden {
                cmd.creation_flags(CREATE_NO_WINDOW);
            }
            cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
            let child = cmd.spawn().with_context(|| format!("Cannot start script '{id}'"))?;
            // Wait for the result in the background and only log it, so the button responds immediately.
            let id = id.to_string();
            std::thread::spawn(move || match child.wait_with_output() {
                Ok(out) if out.status.success() => log::info(&format!("Script '{id}' finished")),
                Ok(out) => log::error(&format!(
                    "Script '{id}' exit {:?}: {}",
                    out.status.code(),
                    String::from_utf8_lossy(&out.stderr).chars().take(500).collect::<String>()
                )),
                Err(e) => log::error(&format!("Script '{id}': {e}")),
            });
            Ok(())
        }
    }
}

fn script_command(shell: Shell, file: Option<&str>, inline: Option<&str>) -> Result<Command> {
    let (exe, file_flags, inline_flag): (&str, &[&str], &str) = match shell {
        Shell::Powershell => ("powershell.exe", &["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"], "-Command"),
        Shell::Pwsh => ("pwsh.exe", &["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"], "-Command"),
        Shell::Cmd => ("cmd.exe", &["/C"], "/C"),
        Shell::Python => ("python.exe", &[], "-c"),
        Shell::Node => ("node.exe", &[], "-e"),
        Shell::Bash => ("bash.exe", &[], "-c"),
    };
    let mut cmd = Command::new(exe);
    match (file, inline) {
        (Some(file), None) => {
            cmd.args(file_flags).arg(expand_env(file));
        }
        (None, Some(code)) => {
            if matches!(shell, Shell::Cmd) {
                // cmd.exe parses its own command line; Rust's quoting would interfere.
                cmd.raw_arg(format!("/C {code}"));
            } else {
                cmd.arg(inline_flag).arg(code);
            }
        }
        _ => bail!("Script needs exactly one of 'file' or 'inline'"),
    }
    Ok(cmd)
}

/// Opens like a double-click in Explorer (files, folders, .lnk, URLs, steam:// ...).
pub fn open(target: &str) -> Result<()> {
    let wide: Vec<u16> = target.encode_utf16().chain(Some(0)).collect();
    let result = unsafe {
        ShellExecuteW(None, w!("open"), PCWSTR(wide.as_ptr()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL)
    };
    // Per the docs, values <= 32 indicate an error.
    if result.0 as isize <= 32 {
        bail!("Could not open '{target}' (code {})", result.0 as isize);
    }
    Ok(())
}

/// Replaces `%VAR%` with environment variables. Unknown ones stay unchanged.
pub fn expand_env(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                let name = &after[..end];
                match std::env::var(name) {
                    Ok(val) if !name.is_empty() => out.push_str(&val),
                    _ => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}
