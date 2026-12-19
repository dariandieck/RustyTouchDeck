<p align="center">
  <img src="docs/banner.svg" alt="RustyTouchDeck: a tablet showing a grid of colorful buttons that control a Windows PC" width="100%">
</p>

<p align="center">
  <a href="https://github.com/dariandieck/RustyTouchDeck/releases/latest"><img src="https://img.shields.io/github/v/release/dariandieck/RustyTouchDeck?style=flat-square&label=version&color=1a9fff" alt="Latest version"></a>
  <a href="https://github.com/dariandieck/RustyTouchDeck/releases"><img src="https://img.shields.io/github/downloads/dariandieck/RustyTouchDeck/total?style=flat-square&color=1a9fff" alt="Downloads"></a>
  <a href="https://github.com/dariandieck/RustyTouchDeck/stargazers"><img src="https://img.shields.io/github/stars/dariandieck/RustyTouchDeck?style=flat-square&color=f74c00" alt="Stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-1a9fff?style=flat-square" alt="License: GPL-3.0-or-later"></a>
  <br>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?style=flat-square" alt="Windows 10 and 11">
  <a href="https://github.com/dariandieck/RustyTouchDeck/releases/latest/download/RustyTouchDeck.msi"><img src="https://img.shields.io/badge/install-MSI-1a9fff?style=flat-square" alt="Install with the MSI"></a>
  <img src="https://img.shields.io/badge/Rust-f74c00?style=flat-square&logo=rust&logoColor=white" alt="Rust">
  <img src="https://img.shields.io/badge/React-20232a?style=flat-square&logo=react&logoColor=61dafb" alt="React">
</p>

# RustyTouchDeck

**Got an old phone or tablet in a drawer? Turn it into a stream deck for your PC.**

RustyTouchDeck is a small program that runs in the background on your Windows PC. Open its address in the browser of any phone or tablet on the same Wi-Fi (iPhone, iPad and Android all work), and you get a grid of big buttons that you design right on the device. Tap one, and the PC does something: skips the song, mutes your mic, starts a game, plays a sound effect, changes the RGB lighting.

There's no hardware to buy, no app to install on the phone, no account and no cloud service. Everything stays on your own network. The server on the PC is written in Rust and needs about 3 MB of RAM, and while nobody touches the deck it uses no CPU at all.

## What it can do

| | |
|---|---|
| **Media** | Play/pause, next, previous, skip forward and back. Show the title, artist and cover of whatever is playing (Spotify, a browser tab, any app that shows up in the Windows media overlay). |
| **Audio** | Volume slider, mute, mic mute, switch the output device (headset or speakers), and a volume mixer page with one slider per app. |
| **Soundboard** | Play mp3, wav, flac, ogg or m4a files on the PC, on any output device, each with its own volume. |
| **Apps and files** | Start programs, open folders, files, links and websites, run scripts. |
| **Keyboard** | Hotkeys like `Ctrl+Shift+M`, type text, paste text. Chain several steps into a macro. |
| **Clipboard** | A page with the last things you copied on the PC. Tap one to paste it. |
| **RGB** | Switch [SignalRGB](https://signalrgb.com/) effects, go to the next or a random one. |
| **The deck itself** | Pages you swipe through, tiles up to 4×4 in size, almost 300 built-in icons, emojis, your own images or text, rainbow colors, dimming, keep the screen on. Several saved layouts. Runs full screen as a home-screen app. |

## Install on Windows

You need Windows 10 or 11 (64-bit) on the PC, and a phone or tablet on the same network.

### Installer (MSI)

Download `RustyTouchDeck.msi` from the [latest release](https://github.com/dariandieck/RustyTouchDeck/releases/latest) and run it.

### In PowerShell

This downloads the same installer and runs it:

```powershell
irm https://rtd.dariandieck.com | iex
```

The releases are not code-signed yet, so Windows SmartScreen may warn about an unknown publisher. Click **More info**, then **Run anyway**.

The installer puts the program into `Program Files`, adds a Start menu entry and a firewall rule for your home network, and starts it. From then on RustyTouchDeck starts with Windows; you can turn that off in its tray menu. To remove it, uninstall it under Windows **Settings > Apps** like any other program.

## Getting started

Everything starts from the RustyTouchDeck icon in the taskbar. [GUIDE.md](GUIDE.md) walks you through the rest: where to find the address and the password, the one-time setup on iPhone or Android, and what each entry of the tray menu does.

## Using the deck

- Press a button to run its action. Swipe left and right to change pages.
- Long-press anywhere to enter edit mode, and the tiles start to wiggle like on an iPhone home screen. Tap a tile to edit it, drag it to move it, tap **+** to add one. Tap an empty spot to leave edit mode.
- In edit mode, the menu at the bottom right holds new pages, the layout settings (spacing, brightness, keep the screen on) and your saved layouts. You can download a layout as a file with all its images and open it on another PC.
- With a mouse, right-click a tile to open its editor right away.

The PC decides what a device may start. Programs, files, folders and scripts are listed in `config.toml` (tray menu > **Edit configuration**), and buttons can only pick from that list. The file comes with comments and a few examples, and changes apply as soon as you save it.

## Security

A deck that can start programs and type on your PC could do damage in the wrong hands, for example when a phone gets lost. These safeguards are built in:

- New devices need your OK on the PC. The right password alone isn't enough: the PC shows a window, you click **Allow** and type the code it shows into the device. The approval lasts 7 days.
- A signed-in device can only run actions that are saved as buttons in a layout. Changing layouts, uploading files or anything else needs the password again.
- In `config.toml` you choose which kinds of actions work at all, and which websites buttons may open. A fresh install allows media, audio, RGB, the soundboard and the example programs. Typing, hotkeys and scripts stay off until you allow them.
- Buttons stop working as soon as Windows is locked (`Win+L`).
- After 3 wrong passwords from the same device, it has to wait before the next try. The wait doubles with every further mistake, up to an hour.
- The tray menu lists every signed-in device and can sign out one or all of them. You also choose how many devices may be signed in at once.
- The connection is encrypted. The PC creates its own certificate, which only works for addresses in your home network, so it can't be misused for other websites.

RustyTouchDeck is made for your home network. Don't forward its port to the internet.

## How it works

```
  Phone / tablet (browser)                     Windows PC
 ┌────────────────────────┐   HTTPS + JSON   ┌──────────────────────────────┐
 │ React web app          │ ───────────────▶ │ rustytouchdeck.exe          │
 │ layout, editor, swipes │ ◀─────────────── │ web server + Windows APIs   │
 └────────────────────────┘    local Wi-Fi   └──────────────────────────────┘
```

The server is written in Rust. It's a plain HTTP server with three worker threads and no async runtime. HTTPS comes from [rustls](https://crates.io/crates/rustls). The HTTP part is [tiny_http_dh](https://crates.io/crates/tiny_http_dh), a maintained fork of [tiny_http](https://crates.io/crates/tiny_http) with security fixes and a current rustls. A slightly changed copy of it is in `vendor/`. On first start it creates its own small certificate authority with [rcgen](https://crates.io/crates/rcgen). It talks to Windows directly through Microsoft's [windows](https://crates.io/crates/windows) crate, without helper tools:

- Volume, mute, output devices and the mixer use the Core Audio APIs, with one audio session per app.
- Media control and "now playing" use the Global System Media Transport Controls. That's the same interface behind the overlay Windows shows when you press a media key, so any player that appears there works.
- Keys and text go through `SendInput`. The clipboard history listens to Windows' clipboard notifications.
- The soundboard decodes audio itself with [rodio](https://crates.io/crates/rodio) and symphonia, so it doesn't depend on installed codecs.
- Settings live in a TOML file ([serde](https://serde.rs/) and [toml](https://crates.io/crates/toml)). Layouts are JSON files.

The web app is TypeScript with [React](https://react.dev/) 19, built with [Vite](https://vite.dev/). There's no UI framework on top: swiping, sliders, the tile grid and the editor are written by hand for touch screens.

The two talk over a small JSON API under `/api/...`. The phone runs actions, loads and saves layouts, uploads images and sounds, and polls the state (volume, now playing, RGB effect) every few seconds, but only for what the current layout shows.

## Repository layout

```
RustyTouchDeck/
├── src/                     Rust server
│   ├── main.rs              start, single instance, uninstall helper
│   ├── app.rs, config.rs    shared state, config.toml, data folder
│   ├── log.rs
│   ├── actions/             what buttons do: audio, mixer, media, input,
│   │                        clipboard, programs and scripts, sound, RGB
│   ├── http/                web server: routes, login and approval,
│   │                        layouts, files, HTTPS certificates
│   └── platform/            tray icon and menu, autostart, approval window,
│                            Windows certificate store
├── ui/                      web app (React, TypeScript, Vite)
│   ├── src/components/      deck, pages, tile editor, sheets, login
│   ├── src/*.ts             API client, swiping, icons, layout helpers
│   └── public/              app icons for the home screen
├── defaults/                built into the .exe: starter layout, config
│                            template, example images and sounds
├── vendor/tiny_http_dh/     HTTP server library, a copy with small changes
│                            (listed in its Cargo.toml)
├── installer/               MSI definition (WiX) and install.ps1
├── licenses/                texts and settings for THIRD-PARTY-LICENSES.txt
├── docs/                    images for this README
├── .github/workflows/       build, test and release on GitHub Actions
├── build.ps1                builds the web app and the .exe (and the MSI)
├── dev-*.ps1                helper scripts for development
├── GUIDE.md                 setup guide for users
└── Cargo.toml, build.rs     Rust package and build script (icon, version)
```

Your own data isn't in the program folder. It's in `%APPDATA%\RustyTouchDeck`: settings, layouts, images, sounds, the log and the certificates.

## TODO

- The mixer page takes too long to load.
- Separate layouts for portrait and landscape, so each orientation gets its own arrangement of buttons.
- Smoother swiping on phones. It's better than it was, but still not as smooth as iOS itself.
- A big editor on the PC, with a larger view and more tools to build buttons and layouts. For example, you drag a shortcut from your desktop into the layout and get a button that starts that program.
- Integration with streaming software like OBS, for example to switch scenes.
- Appropriate handling of GIFs for button icons. They are refused for now.

## Building from source

You only need this if you want to change the code. To use RustyTouchDeck, take the [installer](#install).

### Requirements

- [Rust](https://rustup.rs/) (the default MSVC toolchain on Windows)
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the **Desktop development with C++** workload (Rust uses its linker)
- [Node.js](https://nodejs.org/) 22 or newer

### Clone and build

```powershell
git clone https://github.com/dariandieck/RustyTouchDeck.git
cd RustyTouchDeck
.\build.ps1
```

On the first run, `build.ps1` installs the web app's packages (`npm install` in `ui/`). Then it builds the web app and the Rust server; Cargo fetches the Rust crates by itself. The result is `target\release\rustytouchdeck-dev.exe`.

Builds from source are a dev variant with their own data folder (`%APPDATA%\RustyTouchDeck-dev`) and port 8421, so they run next to an installed copy without getting in its way.

### Commands

| Command | What it does |
|---|---|
| `.\dev-rebuild-and-restart.ps1` | Stops the running dev server, builds, starts it again (in VS Code: `Ctrl+Shift+B`) |
| `cd ui; npm run dev` | Web app with live reload at `http://<PC-IP>:5173`, talks to the running dev server |
| `cargo test` | Rust tests |
| `cd ui; npm run typecheck` | TypeScript check |
| `.\build.ps1 -Debug` | Debug build with a console window for log output |
| `.\dev-create-start-menu.ps1` | Start menu entry "RustyTouchDeck Dev" for the dev build |
| `node licenses/generate.mjs` | Writes `THIRD-PARTY-LICENSES.txt` again after a dependency changed (needs `cargo install --locked cargo-about`) |
| `.\dev-build-msi.ps1` | Builds the installer locally (sets up the .NET SDK and WiX first if needed), `-Install` runs it |

### Releases

GitHub Actions builds the releases. Raise `version` in `Cargo.toml`, commit, and push a tag like `v0.8.0`. The workflow builds, tests and publishes the MSI and `install.ps1`.

## License

Copyright (C) 2026 Darian Dieck

RustyTouchDeck is free software. You can use, share and change it under the terms of the GNU General Public License, version 3 or any later version. It comes without any warranty. The full text is in [LICENSE](LICENSE).

The libraries and icons it contains keep their own licenses, listed in [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt). `installer/RustyTouchDeck.wxs` contains a dialog from the WiX Toolset and is under the Microsoft Reciprocal License like the original.

RustyTouchDeck is not affiliated with Elgato or its Stream Deck, nor with the Rust Project or the Rust Foundation.
