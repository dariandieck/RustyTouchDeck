// 1. The UI is embedded via include_dir!. If ui/dist is missing (UI not built yet),
//    a placeholder is created so `cargo build` still works.
// 2. app.ico becomes the .exe icon: converted into a compiled resource file (.res) that
//    the MSVC linker takes directly, so neither rc.exe nor an extra crate is needed.
//    The same file holds the manifest.
// 3. Commit hash and subject are embedded for GET /api/info (version comes from Cargo.toml).
use std::path::Path;

/// Resource ID of the icon group; the tray loads the icon by this ID too.
const ICON_ID: u16 = 1;
const RT_ICON: u16 = 3;
const RT_GROUP_ICON: u16 = 14;
const RT_MANIFEST: u16 = 24;
/// Common Controls 6, which task dialogs need (platform/approval.rs).
const MANIFEST: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
    <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
  </requestedPrivileges></security></trustInfo>
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
</assembly>
"#;

fn main() {
    let dist = Path::new("ui/dist");
    if !dist.join("index.html").exists() {
        std::fs::create_dir_all(dist).unwrap();
        std::fs::write(
            dist.join("index.html"),
            "<!doctype html><meta charset=utf-8><title>RustyTouchDeck</title>\
             <p style=\"font-family:sans-serif\">UI not built. Run <code>npm run build</code> \
             in the <code>ui</code> folder and rebuild the server.</p>",
        )
        .unwrap();
    }
    println!("cargo:rerun-if-changed=ui/dist");
    println!("cargo:rerun-if-changed=defaults");

    git_info();

    // Local builds are the dev variant (see config::DEV); CI and `build.ps1 -Msi` set RTD_RELEASE.
    println!("cargo:rerun-if-env-changed=RTD_RELEASE");
    if std::env::var_os("RTD_RELEASE").is_none() {
        println!("cargo:rustc-env=RTD_DEV=1");
    }

    println!("cargo:rerun-if-changed=app.ico");
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let ico = std::fs::read("app.ico").expect("app.ico missing");
        let res = Path::new(&std::env::var("OUT_DIR").unwrap()).join("app.res");
        let mut data = icon_res(&ico);
        push_resource(&mut data, RT_MANIFEST, 1, 0x1030, MANIFEST.as_bytes());
        std::fs::write(&res, data).unwrap();
        println!("cargo:rustc-link-arg-bins={}", res.display());
    }
}

/// `RTD_COMMIT` (short hash, `*` appended when built with uncommitted changes) and
/// `RTD_COMMIT_MESSAGE` (subject line); "unknown" without git.
fn git_info() {
    let git = |args: &[&str]| {
        std::process::Command::new("git")
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
    };
    let hash = git(&["rev-parse", "--short", "HEAD"]).unwrap_or_else(|| "unknown".into());
    let dirty = git(&["status", "--porcelain", "--untracked-files=no"]).is_some_and(|s| !s.is_empty());
    let message = git(&["log", "-1", "--format=%s"]).unwrap_or_else(|| "unknown".into());
    println!("cargo:rustc-env=RTD_COMMIT={hash}{}", if dirty { "*" } else { "" });
    println!("cargo:rustc-env=RTD_COMMIT_MESSAGE={}", message.replace(['\r', '\n'], " "));
    // New commits, branch switches and staged changes.
    for path in [".git/HEAD", ".git/index", ".git/refs/heads", ".git/packed-refs"] {
        println!("cargo:rerun-if-changed={path}");
    }
}

fn u16_at(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

/// One entry of a .res file: header with numeric type and name, then the data (4-byte aligned).
fn push_resource(out: &mut Vec<u8>, kind: u16, id: u16, flags: u16, data: &[u8]) {
    for v in [data.len() as u32, 32] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for v in [0xFFFF, kind, 0xFFFF, id] {
        out.extend_from_slice(&u16::to_le_bytes(v));
    }
    out.extend_from_slice(&0u32.to_le_bytes()); // data version
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // language: neutral
    out.extend_from_slice(&[0; 8]); // version, characteristics
    out.extend_from_slice(data);
    out.resize(out.len().next_multiple_of(4), 0);
}

/// .ico file → .res: every image becomes an RT_ICON, plus an RT_GROUP_ICON directory
/// that references them by ID instead of file offset.
fn icon_res(ico: &[u8]) -> Vec<u8> {
    let count = u16_at(ico, 4);
    // A .res file starts with an empty entry.
    let mut out = vec![0, 0, 0, 0, 32, 0, 0, 0, 0xFF, 0xFF, 0, 0, 0xFF, 0xFF, 0, 0];
    out.resize(32, 0);
    let mut group = vec![0, 0, 1, 0];
    group.extend_from_slice(&count.to_le_bytes());
    for i in 0..count {
        let entry = &ico[6 + 16 * i as usize..][..16];
        let (len, offset) = (u32_at(entry, 8) as usize, u32_at(entry, 12) as usize);
        let image_id = ICON_ID + 1 + i;
        push_resource(&mut out, RT_ICON, image_id, 0x1010, &ico[offset..offset + len]);
        group.extend_from_slice(&entry[..12]);
        group.extend_from_slice(&image_id.to_le_bytes());
    }
    push_resource(&mut out, RT_GROUP_ICON, ICON_ID, 0x1030, &group);
    out
}
