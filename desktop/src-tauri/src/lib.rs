mod appui;
mod asr;
mod attachments;
mod automations;
mod browser;
mod commands;
mod console;
mod completion_notifications;
mod computer;
mod custom_agents;
mod discord;
mod engine;
mod engine_resource;
mod error;
mod event_batch;
mod events;
mod file_index;
mod files;
mod git;
mod jobs;
mod lifecycle;
mod logging;
mod media;
mod migration;
mod permissions;
mod projects;
mod project_creation;
mod redact;
mod remote;
mod reveal;
mod settings;
mod sudo;
mod speech;
mod state;
mod teams;
mod terminal;
mod test_data;
mod tray;
mod updater;
mod window_chrome;

pub fn run() {
    console::attach_hidden();
    let mut context = tauri::generate_context!();
    if cfg!(debug_assertions) {
        let data_dir = std::env::var_os("PRIME_NATIVE_TEST_DATA")
            .or_else(|| std::env::var_os("PRIME_DESKTOP_DEV_DATA"));
        test_data::configure(context.config_mut(), data_dir)
            .expect("Invalid native preview test data directory");
    }
    let mut builder = tauri::Builder::default();
    if !cfg!(debug_assertions) && !state::isolated_profile() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            tray::show_main(app);
        }));
    }
    builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(lifecycle::setup)
        .invoke_handler(tauri::generate_handler![
            commands::desktop_call,
            window_chrome::desktop_window
        ])
        .on_window_event(lifecycle::window_event)
        .build(context)
        .expect("failed to build Prime Desktop")
        .run(lifecycle::run_event);
}
