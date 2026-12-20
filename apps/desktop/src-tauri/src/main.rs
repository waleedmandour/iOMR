// iOMR teacher desktop app — Tauri 2 shell.
// The UI (React) does all assessment logic via the shared TypeScript core;
// the Rust side registers the dialog + fs plugins used for saving exports.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    iomr_desktop_lib::run();
}
