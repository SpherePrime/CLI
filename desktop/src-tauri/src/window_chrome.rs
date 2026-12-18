use crate::{error::{HostError, HostResult}, permissions};
use tauri::Manager;

#[tauri::command]
pub fn desktop_window(app:tauri::AppHandle,webview:tauri::Webview,action:String)->HostResult<()> {
    permissions::require_trusted(&webview)?;
    let window=app.get_window("main").ok_or_else(||HostError::new("WINDOW_NOT_FOUND","Main window unavailable"))?;
    let result=match action.as_str() {
        "minimize"=>window.minimize(),
        "maximize"=>window.is_maximized().and_then(|maximized|if maximized{window.unmaximize()}else{window.maximize()}),
        "close"=>{
            let window=window.clone();
            std::thread::spawn(move || {
                let _ = window.close();
            });
            Ok(())
        },
        "confirm_close"=>{
            let state = app.state::<crate::state::AppState>();
            state.close_in_progress.store(false, std::sync::atomic::Ordering::Release);
            state.close_ready.store(true, std::sync::atomic::Ordering::Release);
            let window=window.clone();
            std::thread::spawn(move || {
                let _ = window.close();
            });
            Ok(())
        },
        #[cfg(debug_assertions)]
        "quit" if crate::state::isolated_profile() => {
            crate::tray::request_quit(app);
            Ok(())
        }
        "drag"=>window.start_dragging(),
        _=>return Err(HostError::new("INVALID_ARGUMENT","Unknown window action"))
    };
    result.map_err(|error|HostError::new("WINDOW_ERROR",error.to_string()))
}
