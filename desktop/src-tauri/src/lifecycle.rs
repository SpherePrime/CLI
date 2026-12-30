use std::sync::atomic::Ordering;
use tauri::Manager;

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let directory = if cfg!(debug_assertions) {
        std::env::var_os("PRIME_NATIVE_TEST_DATA")
            .or_else(|| std::env::var_os("PRIME_DESKTOP_DEV_DATA"))
            .map(std::path::PathBuf::from)
            .unwrap_or(app.path().app_data_dir()?)
    } else {
        app.path().app_data_dir()?
    };
    if !directory.is_absolute() {
        return Err("Native preview data directory must be absolute".into());
    }
    std::fs::create_dir_all(&directory)?;
    let directory = dunce::canonicalize(directory)?;
    crate::logging::init(Some(&directory), crate::state::isolated_profile());
    if !crate::state::isolated_profile() {
        crate::migration::import_legacy_state(&directory);
    }
    let state = crate::state::AppState::new(directory).map_err(|error| error.message)?;
    state.teams.set_adapter(std::sync::Arc::new(
        crate::teams::adapter::NativeTeamAdapter::new(app.handle().clone()),
    ));
    let browser_server = crate::browser::mcp::start(app.handle(), state.browser.clone())?;
    std::env::set_var("PRIME_DESKTOP_BROWSER_URL", &browser_server.url);
    std::env::set_var("PRIME_DESKTOP_BROWSER_TOKEN", &browser_server.token);
    std::env::set_var("PRIME_DESKTOP_MCP_AREAS", crate::browser::areas::names());
    app.manage(browser_server);
    app.manage(state);
    #[cfg(windows)]
    app.get_webview("main")
        .ok_or("Main webview unavailable")?
        .set_auto_resize(false)?;
    crate::permissions::install_main_webview_permissions(app.handle());
    if let Err(error) = crate::tray::create(app.handle()) {
        crate::logging::error(&format!("Tray unavailable: {error}"));
    }
    crate::discord::start();
    app.state::<crate::state::AppState>()
        .asr
        .warmup(app.handle().clone());
    if let Err(error) = app
        .state::<crate::state::AppState>()
        .windows
        .start(app.handle())
    {
        if cfg!(debug_assertions) {
            crate::logging::info(&format!("Window control unavailable: {error}"));
        } else {
            crate::logging::error(&format!("Window control unavailable: {error}"));
        }
    }
    crate::sudo::publish_environment();
    let handle = app.handle().clone();
    std::thread::spawn(move || {
        let state = handle.state::<crate::state::AppState>();
        crate::migration::run_once(&state);
    });
    let resources = app.path().resource_dir()?;
    let handle = app.handle().clone();
    std::thread::spawn(move || {
        let state = handle.state::<crate::state::AppState>();
        let result =
            crate::engine::Engine::load_bundled(&state.directory, Some(&resources), state.isolated);
        let Some(payload) = install_engine_result(&state.closing, &state.engine, result, |engine| {
            engine.close();
        }) else {
            return;
        };
        crate::events::emit(&handle, "", "runtime", payload);
        if let Ok(engine) = state.require_engine() {
            if let Err(error) = engine.subscribe_custom_agents(handle.clone()) {
                crate::logging::error(&format!("Custom agents events unavailable: {}", error.message));
            }
            state.automations.start(handle.clone());
            state.teams.start(handle.clone());
        } else if let Some(err) = state.engine.lock().unwrap().error.as_deref() {
            crate::logging::error(&format!("Engine failed to start: {err}"));
        }
    });
    Ok(())
}

fn install_engine_result<T, F>(
    closing: &std::sync::atomic::AtomicBool,
    engine: &std::sync::Mutex<crate::state::EngineSlot<T>>,
    result: crate::error::HostResult<T>,
    close_engine: F,
) -> Option<serde_json::Value>
where
    F: FnOnce(T),
{
    let mut status = engine.lock().unwrap();
    if closing.load(Ordering::Acquire) {
        status.starting = false;
        drop(status);
        if let Ok(instance) = result {
            close_engine(instance);
        }
        return None;
    }
    match result {
        Ok(instance) => status.instance = Some(instance),
        Err(error) => status.error = Some(error.message),
    }
    status.starting = false;
    Some(serde_json::json!({
        "status": if status.instance.is_some() { "ready" } else { "error" },
        "error": status.error,
        "version": { "version": "Go ABI 1", "transport": "in-process" }
    }))
}

fn take_engine_for_shutdown<T, F>(
    closing: &std::sync::atomic::AtomicBool,
    engine: &std::sync::Mutex<crate::state::EngineSlot<T>>,
    close_engine: F,
) where
    F: FnOnce(T),
{
    closing.store(true, Ordering::Release);
    let instance = engine.lock().unwrap().instance.take();
    if let Some(instance) = instance {
        close_engine(instance);
    }
}

#[derive(Debug, PartialEq, Eq)]
enum CloseStep {
    IgnoreDuplicateDirtyPrompt,
    PromptDirty,
    WaitBeforeCloseInFlight,
    EmitBeforeClose,
    HideToTray,
    AllowClose,
}

fn next_close_step(
    editor_dirty: &std::sync::atomic::AtomicBool,
    dirty_dialog_open: &std::sync::atomic::AtomicBool,
    quitting: &std::sync::atomic::AtomicBool,
    close_ready: &std::sync::atomic::AtomicBool,
    close_in_progress: &std::sync::atomic::AtomicBool,
) -> CloseStep {
    if editor_dirty.load(Ordering::Relaxed) {
        close_ready.store(false, Ordering::Release);
        if dirty_dialog_open.swap(true, Ordering::AcqRel) {
            CloseStep::IgnoreDuplicateDirtyPrompt
        } else {
            CloseStep::PromptDirty
        }
    } else if !quitting.load(Ordering::Acquire) && !close_ready.swap(false, Ordering::AcqRel) {
        if close_in_progress.swap(true, Ordering::AcqRel) {
            CloseStep::WaitBeforeCloseInFlight
        } else {
            CloseStep::EmitBeforeClose
        }
    } else if crate::tray::should_hide_to_tray(quitting.load(Ordering::Acquire)) {
        CloseStep::HideToTray
    } else {
        CloseStep::AllowClose
    }
}

pub fn window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if window.label() != "main" {
        return;
    }
    #[cfg(windows)]
    if let tauri::WindowEvent::Resized(size) = event {
        if size.width == 0 || size.height == 0 {
            return;
        }
        match window.is_minimized() {
            Ok(true) => return,
            Ok(false) => {}
            Err(error) => {
                crate::logging::error(&format!("Main window state unavailable: {error}"));
                return;
            }
        }
        if let Some(webview) = window.get_webview("main") {
            if let Err(error) = webview.set_size(*size) {
                crate::logging::error(&format!("Main webview resize failed: {error}"));
            }
        }
    }
    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        let state = window.state::<crate::state::AppState>();
        match next_close_step(
            &state.editor_dirty,
            &state.dirty_dialog_open,
            &state.quitting,
            &state.close_ready,
            &state.close_in_progress,
        ) {
            CloseStep::IgnoreDuplicateDirtyPrompt | CloseStep::WaitBeforeCloseInFlight => {
                api.prevent_close();
            }
            CloseStep::PromptDirty => {
                api.prevent_close();
                let window = window.clone();
                std::thread::spawn(move || {
                    struct DirtyDialogReset<'a>(&'a std::sync::atomic::AtomicBool);
                    impl Drop for DirtyDialogReset<'_> {
                        fn drop(&mut self) {
                            self.0.store(false, Ordering::Release);
                        }
                    }
                    let state = window.state::<crate::state::AppState>();
                    let _reset = DirtyDialogReset(&state.dirty_dialog_open);
                    let result = rfd::MessageDialog::new()
                        .set_title("Несохранённые изменения")
                        .set_description("Закрыть приложение и потерять несохранённые изменения?")
                        .set_buttons(rfd::MessageButtons::YesNo)
                        .set_parent(&window)
                        .show();
                    if matches!(result, rfd::MessageDialogResult::Yes | rfd::MessageDialogResult::Ok)
                    {
                        state.editor_dirty.store(false, Ordering::Relaxed);
                        state.quitting.store(true, Ordering::Release);
                        state.close_ready.store(true, Ordering::Release);
                        state.close_in_progress.store(false, Ordering::Release);
                        drop(_reset);
                        let _ = window.close();
                    } else {
                        state.quitting.store(false, Ordering::Release);
                        state.close_ready.store(false, Ordering::Release);
                        drop(_reset);
                    }
                });
            }
            CloseStep::EmitBeforeClose => {
                api.prevent_close();
                crate::events::emit(
                    window.app_handle(),
                    "",
                    "beforeClose",
                    serde_json::Value::Null,
                );
                let window_clone = window.clone();
                let generation = state.close_generation.fetch_add(1, Ordering::SeqCst) + 1;
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(600));
                    let state = window_clone.state::<crate::state::AppState>();
                    if state.close_generation.load(Ordering::Acquire) == generation {
                        state.close_in_progress.store(false, Ordering::Release);
                        state.close_ready.store(true, Ordering::Release);
                        let _ = window_clone.close();
                    }
                });
            }
            CloseStep::HideToTray => {
                api.prevent_close();
                state.close_in_progress.store(false, Ordering::Release);
                state.close_generation.fetch_add(1, Ordering::SeqCst);
                let _ = window.hide();
                crate::tray::hide_to_tray(window.app_handle());
            }
            CloseStep::AllowClose => {}
        }
    }
}

pub fn run_event(app: &tauri::AppHandle, event: tauri::RunEvent) {
    if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
        let Some(state) = app.try_state::<crate::state::AppState>() else {
            return;
        };
        if state.closing.swap(true, Ordering::AcqRel) {
            return;
        }
        api.prevent_exit();
        let app = app.clone();
        std::thread::spawn(move || {
            let state = app.state::<crate::state::AppState>();
            shutdown(&app, &state);
            app.exit(code.unwrap_or(0));
        });
    }
}

pub fn shutdown(app: &tauri::AppHandle, state: &crate::state::AppState) {
    crate::browser::record::stop_all();
    state.automations.stop();
    state.teams.stop();
    state.appui.shutdown();
    state.windows.shutdown(app);
    state.speech.shutdown();
    state.asr.shutdown();
    take_engine_for_shutdown(&state.closing, &state.engine, |engine| {
        engine.close();
    });
    state.automations.shutdown();
    state.teams.shutdown();
    let _ = state.terminals.shutdown();
    state.remotes.shutdown();
    if let Some(server) = app.try_state::<crate::browser::mcp::Server>() {
        server.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::EngineSlot;
    use std::sync::{
        atomic::{AtomicBool, AtomicUsize},
        Arc, Barrier, Mutex,
    };

    #[test]
    fn engine_load_closes_instance_when_closing_set_before_lock() {
        let closing = AtomicBool::new(false);
        let engine = Mutex::new(EngineSlot::<Arc<AtomicBool>> {
            instance: None,
            error: None,
            starting: true,
        });
        let loaded = Arc::new(AtomicBool::new(false));
        closing.store(true, Ordering::Release);
        let payload = install_engine_result(&closing, &engine, Ok(loaded.clone()), |instance| {
            instance.store(true, Ordering::Release);
        });
        assert!(payload.is_none());
        assert!(loaded.load(Ordering::Acquire));
        let status = engine.lock().unwrap();
        assert!(status.instance.is_none());
        assert!(!status.starting);
    }

    #[test]
    fn engine_load_and_shutdown_race_closes_exactly_once() {
        for _ in 0..64 {
            let closing = Arc::new(AtomicBool::new(false));
            let engine = Arc::new(Mutex::new(EngineSlot::<Arc<AtomicUsize>> {
                instance: None,
                error: None,
                starting: true,
            }));
            let closes = Arc::new(AtomicUsize::new(0));
            let barrier = Arc::new(Barrier::new(2));

            let loader_closing = closing.clone();
            let loader_engine = engine.clone();
            let loader_closes = closes.clone();
            let loader_barrier = barrier.clone();
            let loader = std::thread::spawn(move || {
                loader_barrier.wait();
                install_engine_result(&loader_closing, &loader_engine, Ok(loader_closes), |instance| {
                    instance.fetch_add(1, Ordering::AcqRel);
                });
            });

            let shutdown_closing = closing.clone();
            let shutdown_engine = engine.clone();
            let shutdown_barrier = barrier.clone();
            let stopper = std::thread::spawn(move || {
                shutdown_barrier.wait();
                take_engine_for_shutdown(&shutdown_closing, &shutdown_engine, |instance| {
                    instance.fetch_add(1, Ordering::AcqRel);
                });
            });

            loader.join().unwrap();
            stopper.join().unwrap();
            assert_eq!(closes.load(Ordering::Acquire), 1);
            assert!(engine.lock().unwrap().instance.is_none());
        }
    }

    #[test]
    fn dirty_dialog_open_prevents_stacked_prompts_and_resets() {
        let editor_dirty = AtomicBool::new(true);
        let dirty_dialog_open = AtomicBool::new(false);
        let quitting = AtomicBool::new(false);
        let close_ready = AtomicBool::new(true);
        let close_in_progress = AtomicBool::new(false);

        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::PromptDirty
        );
        assert!(dirty_dialog_open.load(Ordering::Acquire));
        assert!(!close_ready.load(Ordering::Acquire));
        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::IgnoreDuplicateDirtyPrompt
        );

        dirty_dialog_open.store(false, Ordering::Release);
        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::PromptDirty
        );
    }

    #[test]
    fn close_ready_hides_to_tray_and_subsequent_close_emits_before_close() {
        let editor_dirty = AtomicBool::new(false);
        let dirty_dialog_open = AtomicBool::new(false);
        let quitting = AtomicBool::new(false);
        let close_ready = AtomicBool::new(true);
        let close_in_progress = AtomicBool::new(false);

        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::HideToTray
        );
        assert!(!close_ready.load(Ordering::Acquire));

        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::EmitBeforeClose
        );
        assert!(close_in_progress.load(Ordering::Acquire));

        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::WaitBeforeCloseInFlight
        );

        quitting.store(true, Ordering::Release);
        assert_eq!(
            next_close_step(
                &editor_dirty,
                &dirty_dialog_open,
                &quitting,
                &close_ready,
                &close_in_progress
            ),
            CloseStep::AllowClose
        );
    }
}
