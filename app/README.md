# Kata Workbench

The Workbench is a Tauri v2 desktop app with an Angular 22 frontend (this directory) over a Rust backend (`src-tauri/`). See `CLAUDE.md` here for the design rules and gate commands, and the root `CLAUDE.md` for how the app relates to the `kata` engine.

## Recommended IDE setup

[VS Code](https://code.visualstudio.com/) + [Angular Language Service](https://marketplace.visualstudio.com/items?itemName=Angular.ng-template) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).

## Commands

From the repository root (installs `app/` dependencies automatically if missing):

- `node build-workbench.mjs` stages the release `kata` sidecar and builds the Tauri release installers (`--no-bundle` builds only the release binary and sidecar under `target/release/`).
- `node start-workbench.mjs` stages the debug `kata` sidecar and launches the Tauri desktop app in dev mode against the live engine.
- `node start-workbench.mjs --browser` serves the app in a browser on `http://localhost:1420` with the mock transport.
- `node start-workbench.mjs --release` launches the built release binary (`target/release/kata-app[.exe]`).

From `app/` directly:

- `npm start` serves the app in a browser on `http://localhost:1420` with the mock transport.
- `npm run tauri:dev` stages the `kata` sidecar and launches the desktop app against the live engine.
- `npm run tauri:build` stages the release `kata` sidecar and builds the Tauri release installers.
