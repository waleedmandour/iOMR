//! iOMR teacher desktop app library entry (Tauri 2).
//!
//! The teacher UI runs in the webview and shares the exact TypeScript core
//! with the student PWA (`packages/omr-schema`): layout, answer-key bundle
//! crypto (AES-GCM + Ed25519 per D-27) and CSV hygiene are identical in both
//! apps. The Rust layer provides native file dialogs + filesystem writes and
//! nothing else — no network, no telemetry.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running iOMR teacher app");
}
