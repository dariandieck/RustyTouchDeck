//! Starts programs, targets and scripts from `config.toml`.

use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};

use anyhow::{Context, Result, anyhow, bail};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{PCWSTR, w};

use crate::config::{Config, Shell};
use crate::log;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn not_found(kind: &str, id: &str) -> anyhow::Error {
    anyhow!("{kind}.{id} is not in config.toml")
}

pub fn run_program(id: &str, cfg: &Config) -> Result<()> {
    let def = cfg.program.get(id).ok_or_else(|| not_found("program", id))?;
    let path = expand_env(&def.path);
    let mut cmd = Command::new(&path);
    cmd.args(def.args.iter().map(|a| expand_env(a)));
    match &def.cwd {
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

pub fn open_target(id: &str, cfg: &Config) -> Result<()> {
    open(&expand_env(&cfg.open.get(id).ok_or_else(|| not_found("open", id))?.target))
}

pub fn run_script(id: &str, cfg: &Config) -> Result<()> {
    let def = cfg.script.get(id).ok_or_else(|| not_found("script", id))?;
    let mut cmd = script_command(def.shell, def.file.as_deref(), def.inline.as_deref())?;
    cmd.args(def.args.iter().map(|a| expand_env(a)));
    if let Some(dir) = &def.cwd {
        cmd.current_dir(expand_env(dir));
    }
    if def.hidden {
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

/// Opens a web address in the default browser. Only http(s): the address comes from the
/// tablet, and ShellExecute would also run files or other protocols.
pub fn open_url(url: &str) -> Result<()> {
    open(&web_url(url)?)
}

/// The address as it is checked and opened: `Example.com` becomes `https://example.com/`. Other
/// schemes are refused, and so is what a browser would rewrite (`\`, `/../`), since it could
/// lead out of an allowed address.
fn web_url(url: &str) -> Result<String> {
    let url = url.trim();
    if url.is_empty() || url.len() > 2048 || url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        bail!("Invalid URL");
    }
    let lower = url.to_ascii_lowercase();
    let full = if lower.starts_with("http://") || lower.starts_with("https://") {
        url.to_string()
    } else if lower.contains("://") {
        bail!("Only http and https addresses can be opened");
    } else {
        format!("https://{url}")
    };
    let (scheme, rest) = full.split_once("://").unwrap_or_default();
    let (host, tail) = rest.split_at(rest.find(['/', '?', '#']).unwrap_or(rest.len()));
    let path = tail.split(['?', '#']).next().unwrap_or_default().to_ascii_lowercase().replace("%2e", ".");
    if host.is_empty() || full.contains('\\') || path.split('/').any(|part| part == "." || part == "..") {
        bail!("Invalid URL");
    }
    let slash = if tail.starts_with('/') { "" } else { "/" };
    Ok(format!("{}://{}{slash}{tail}", scheme.to_ascii_lowercase(), host.to_ascii_lowercase()))
}

/// `patterns`: `allowed_urls` of config.toml, exact or a beginning with `*` at the end. A
/// beginning always covers the whole host: `https://github.com*` is no `github.com.evil.com`.
pub fn url_allowed(url: &str, patterns: &[String]) -> bool {
    let Ok(url) = web_url(url) else { return false };
    patterns.iter().any(|p| match p.trim().strip_suffix('*') {
        Some("") => true,
        Some(scheme) if scheme.ends_with("://") => url.starts_with(&scheme.to_ascii_lowercase()),
        Some(start) => web_url(start).is_ok_and(|start| url.starts_with(&start)),
        None => web_url(p).is_ok_and(|p| p == url),
    })
}

#[cfg(test)]
mod tests {
    use super::{url_allowed, web_url};

    #[test]
    fn urls() {
        assert_eq!(web_url(" https://example.com/a?b=c ").unwrap(), "https://example.com/a?b=c");
        assert_eq!(web_url("HTTP://Example.com").unwrap(), "http://example.com/");
        assert_eq!(web_url("example.com?Q=1").unwrap(), "https://example.com/?Q=1");
        assert_eq!(web_url("example.com/path").unwrap(), "https://example.com/path");
        for bad in ["", "file:///C:/Windows/System32/cmd.exe", "steam://run/1", "https://", "https:///x", "https://a b", "a\nb", "https://a.b/x/../y", "a.b/%2E./y", "https://a.b\\c"] {
            assert!(web_url(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn allowed_urls() {
        let ok = |url: &str, pattern: &str| url_allowed(url, &[pattern.to_string()]);
        for url in ["https://github.com/a/b?c#d", "https://github.com", "GitHub.com/a"] {
            assert!(ok(url, "https://github.com/*"), "{url}");
        }
        for url in [
            "http://github.com/a",
            "https://github.com.evil.com/",
            "https://github.com@evil.com/",
            "https://evil.com/https://github.com/",
            "https://www.github.com/",
            "https://github.com\\@evil.com",
            "steam://run/1",
        ] {
            assert!(!ok(url, "https://github.com/*"), "{url}");
        }
        assert!(!ok("https://github.com.evil.com/", "https://github.com*"));
        assert!(ok("https://github.com/me/x", "github.com/me/*") && !ok("https://github.com/you", "github.com/me/*"));
        assert!(!ok("https://github.com/me/../you", "github.com/me/*"));
        assert!(ok("https://a.b/x", "https://a.b/x") && !ok("https://a.b/x/y", "https://a.b/x"));
        assert!(ok("http://a.b", "*") && ok("https://a.b", "https://*") && !ok("http://a.b", "https://*"));
        assert!(!url_allowed("https://a.b", &[]));
    }
}
