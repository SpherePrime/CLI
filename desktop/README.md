# Prime Desktop

Windows and Linux desktop workspace for [Prime CLI](https://github.com/SpherePrime/CLI): projects, persistent chats, streaming tool activity, approvals, model settings, Monaco file editing, diffs, terminals, SSH projects, automations, MCP/LSP/Skills and voice.

The application is a Rust/Tauri host with a React renderer. The Prime engine is the Go backend compiled into a shared library (`prime_desktop_engine.dll` / `.so`) and loaded in-process; there is no separate CLI process. All child processes (WebView2, git, shells, MCP and LSP servers) run under the single `PrimeDesktop` process.

## Data

- Providers, models, MCP, LSP and skills: the shared CLI profile (`~/.config/prime`).
- Project chats: `<project>/.prime`. Personal chats: `%APPDATA%\prime-desktop\Chats` (Windows).
- Window preferences, drafts, automations and SSH profiles: the Tauri app data folder (`io.sphereprime.native-preview`). Secrets use the OS credential store.

## Run from source

Node.js 24, Go (version from the root `go.mod`), Rust stable and the Windows C++ build tools are required. From the repository root, `Prime.bat desktop` runs the app and `Prime.bat setup` builds the installer.

```powershell
npm ci
npm run dev
```

## Verify and package

```powershell
npm run typecheck
npm run test:unit
npm run test:packaging
cargo test --manifest-path src-tauri/Cargo.toml --lib
npm run dist:win
npm run dist:linux
```

`npm run dist:win` builds the NSIS package (`src-tauri/target/release/bundle/nsis/`) and the custom installer `src-tauri/target/release/bundle/setup/PrimeDesktop-Setup-<version>.exe`.

`npm run dist:linux` builds the application packages and the custom installer
`src-tauri/target/release/bundle/setup/PrimeDesktop-Setup-<version>.AppImage`.
Build on Ubuntu 22.04 for the supported Linux baseline.

## CDP checks

Run from this directory in a full repository checkout with Node.js 24 and `npm ci`.

- `npm run test:e2e` starts the preview server and checks drafts, settings and theme changes in headless Chrome, Edge or Chromium. Set `PRIME_BROWSER_PATH` to override browser detection.
- `npm run test:e2e:native` runs the Windows WebView2 smoke test and UI audit against `src-tauri/target/debug/prime-native.exe`. Build it first with `npm run native:prepare` and `cargo build --manifest-path src-tauri/Cargo.toml`. Keep ports 5173, 9238 and 9241 free. The runner starts Vite, supplies a local test account and provider, and uses temporary profiles. No real sign-in or API keys are needed. Append `-- smoke` or `-- audit` to run a single suite.

Native screenshots, DOM snapshots, trace indexes and results are under `tests/e2e/.workbench-native/` and `tests/e2e/.workbench-ui-audit/`.

## Installer

`installer/` is a small Tauri application with the Prime Desktop setup interface. The NSIS package is embedded into the executable and verified by SHA-256 before installation. Setup removes previous Electron and preview installations (application files only, user data is kept), installs into `%LOCALAPPDATA%\Programs\Prime Desktop` and downloads the voice model. Existing installations are updated in place.

Automatic updates use the signed Tauri updater feed (`latest.json`) published with stable GitHub releases.
Windows updates open the signed custom setup. Linux setup detects the distribution,
installs DEB/RPM with dependencies through APT, DNF or Zypper, and uses a user-local
AppImage on other distributions. Linux updates keep the installed package format.
