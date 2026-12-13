use crate::{
    error::{HostError, HostResult},
    events,
    state::AppState,
};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri_plugin_updater::Update;
use tauri_plugin_updater::UpdaterExt;

static UPDATE_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
static STATUS: Mutex<Option<Value>> = Mutex::new(None);
static DOWNLOADED: Mutex<Option<(Update, Vec<u8>)>> = Mutex::new(None);

#[derive(Debug)]
struct UpdateGuard;

impl UpdateGuard {
    fn acquire(message: &'static str) -> HostResult<Self> {
        if UPDATE_IN_PROGRESS.swap(true, Ordering::AcqRel) {
            return Err(HostError::new("UPDATE_BUSY", message));
        }
        Ok(Self)
    }
}

impl Drop for UpdateGuard {
    fn drop(&mut self) {
        UPDATE_IN_PROGRESS.store(false, Ordering::Release);
    }
}

pub fn snapshot() -> Value {
    STATUS
        .lock()
        .unwrap()
        .clone()
        .unwrap_or_else(|| json!({"state":"idle"}))
}

pub fn handle(
    app: &tauri::AppHandle,
    state: &AppState,
    action: &str,
    force: bool,
) -> HostResult<Value> {
    match action {
        "check" => check(app, state),
        "readiness" => Ok(json!(readiness(state)?)),
        "install" => install(app, state, force),
        _ => Err(HostError::new(
            "INVALID_ARGUMENT",
            "Update action must be check, readiness or install",
        )),
    }
}

fn status(app: &tauri::AppHandle, payload: Value) {
    *STATUS.lock().unwrap() = Some(payload.clone());
    events::emit(app, "", "update", payload);
}

fn error_payload(message: impl Into<String>, version: Option<&str>) -> Value {
    let mut payload = json!({"state":"error","message":message.into()});
    if let Some(version) = version {
        payload["version"] = Value::String(version.to_string());
    }
    payload
}

fn current_status_version() -> Option<String> {
    STATUS
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|value| value.get("version"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn check(app: &tauri::AppHandle, _state: &AppState) -> HostResult<Value> {
    let _guard = UpdateGuard::acquire("Обновление уже выполняется")?;
    if DOWNLOADED.lock().unwrap().is_some() {
        let current = snapshot();
        status(app, current.clone());
        return Ok(current);
    }
    let handle = app.clone();
    let result = tauri::async_runtime::block_on(async move {
        let app = handle;
        if app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|config| config.get("pubkey"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .is_empty()
        {
            let unavailable = json!({"state":"unavailable","message":"Signed native update feed is not configured"});
            status(&app, unavailable.clone());
            return Ok(unavailable);
        }
        status(&app, json!({"state":"checking"}));
        let updater = match app.updater() {
            Ok(updater) => updater,
            Err(error) => {
                return Err(HostError::new(
                    "UPDATE_UNAVAILABLE",
                    format!("Update service is unavailable: {error}"),
                ));
            }
        };
        let release = updater
            .check()
            .await
            .map_err(|error| HostError::new("UPDATE_CHECK", error.to_string()))?;
        let Some(release) = release else {
            status(&app, json!({"state":"current"}));
            return Ok(json!({"state":"current"}));
        };
        let version = release.version.clone();
        let version_for_progress = version.clone();
        status(&app, json!({"state":"available","version":version.clone()}));
        let app_for_progress = app.clone();
        let mut last_reported = 0u64;
        let outcome = release
            .download(
                move |chunk, total| {
                    last_reported += chunk as u64;
                    let percent = total
                        .filter(|total| *total > 0)
                        .map(|total| (last_reported.min(total) * 100 / total) as f64)
                        .unwrap_or(0.0);
                    status(
                        &app_for_progress,
                        json!({
                            "state":"downloading",
                            "version":version_for_progress.clone(),
                            "percent":percent,
                            "transferred":last_reported,
                            "total":total,
                        }),
                    );
                },
                || {},
            )
            .await;
        match outcome {
            Ok(bytes) => {
                *DOWNLOADED.lock().unwrap() = Some((release, bytes));
                status(&app, json!({"state":"downloaded","version":version}));
                Ok(json!({"state":"downloaded","version":version}))
            }
            Err(error) => {
                status(
                    &app,
                    error_payload(error.to_string(), Some(version.as_str())),
                );
                Err(HostError::new("UPDATE_INSTALL", error.to_string()))
            }
        }
    });
    if let Err(error) = &result {
        let known_version = current_status_version();
        status(
            app,
            error_payload(&error.message, known_version.as_deref()),
        );
    }
    result
}

fn install(app: &tauri::AppHandle, state: &AppState, force: bool) -> HostResult<Value> {
    let _guard = UpdateGuard::acquire("Update is already running")?;
    if DOWNLOADED.lock().unwrap().is_none() {
        return Err(HostError::new(
            "UPDATE_NOT_READY",
            "Update is not ready to install",
        ));
    }
    if force {
        require_saved(state.editor_dirty.load(Ordering::Acquire))?;
        stop_active_teams(state)?;
        cancel_active_automations(app, state)?;
        close_remote_workspaces(app, state)?;
        cancel_local_chats(state)?;
        state.terminals.close_all()?;
        wait_chats_idle(state, std::time::Duration::from_secs(5))?;
    }
    readiness(state)?.require_idle()?;
    let (release, bytes) = DOWNLOADED.lock().unwrap().take().unwrap();
    let version = release.version.clone();
    status(app, json!({"state":"installing","version":version}));
    state.closing.store(true, Ordering::Release);
    crate::lifecycle::shutdown(app, state);
    if let Err(error) = release.install(&bytes) {
        let message = format!("{error}. Restart the application before continuing");
        status(app, error_payload(&message, Some(version.as_str())));
        return Err(HostError::new("UPDATE_INSTALL", message));
    }
    app.restart();
}

fn stop_active_teams(state: &AppState) -> HostResult<()> {
    for team in state.teams.all() {
        let active = team.tasks.iter().any(|task| {
            !task.status.finished() && task.status != crate::teams::types::TeamTaskStatus::Queued
        });
        if active {
            state.teams.handle(
                &team.root,
                &json!({"action":"stopTeam","teamId":team.id}),
            )?;
        }
    }
    Ok(())
}

fn cancel_active_automations(app: &tauri::AppHandle, state: &AppState) -> HostResult<()> {
    let activity = state.automations.activity();
    for run in activity.as_array().into_iter().flatten() {
        if !matches!(run["status"].as_str(), Some("claimed" | "running")) {
            continue;
        }
        let (Some(root), Some(run_id)) = (run["root"].as_str(), run["id"].as_str()) else {
            continue;
        };
        state.automations.handle(
            app.clone(),
            &json!({"action":"cancel","root":root,"runId":run_id}),
        )?;
    }
    Ok(())
}

fn close_remote_workspaces(app: &tauri::AppHandle, state: &AppState) -> HostResult<()> {
    let mut profiles: Vec<String> = state
        .projects
        .lock()
        .unwrap()
        .values()
        .filter_map(|project| project["remote"]["profileId"].as_str().map(str::to_owned))
        .collect();
    profiles.sort();
    profiles.dedup();
    for profile in profiles {
        crate::remote::detach(app, &profile)?;
    }
    state.remotes.terminals.close_all();
    Ok(())
}

fn workspaces_busy(
    ids: &[String],
    mut get: impl FnMut(&str) -> HostResult<Value>,
) -> HostResult<bool> {
    for id in ids {
        let sessions = get(&format!("/v1/workspaces/{id}/sessions"))?;
        let sessions = sessions
            .as_array()
            .ok_or_else(|| HostError::new("UPDATE_BUSY", "Cannot verify session status"))?;
        if sessions.iter().any(|session| session["is_busy"] != false) {
            return Ok(true);
        }
        let agent = get(&format!("/v1/workspaces/{id}/agent"))?;
        if agent["is_busy"] != false {
            return Ok(true);
        }
    }
    Ok(false)
}

fn has_busy_chats(state: &AppState) -> HostResult<bool> {
    let ids = state
        .projects
        .lock()
        .unwrap()
        .keys()
        .cloned()
        .collect::<Vec<_>>();
    if ids.is_empty() {
        return Ok(false);
    }
    let engine = state.require_engine()?;
    workspaces_busy(&ids, |path| engine.request("GET", path, None))
}

fn wait_chats_idle(state: &AppState, timeout: std::time::Duration) -> HostResult<()> {
    let deadline = std::time::Instant::now() + timeout;
    loop {
        if !has_busy_chats(state)? || std::time::Instant::now() >= deadline {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

fn cancel_local_chats(state: &AppState) -> HostResult<()> {
    let engine = state.require_engine()?;
    let projects = state
        .projects
        .lock()
        .unwrap()
        .values()
        .cloned()
        .collect::<Vec<_>>();
    for project in projects {
        let Some(id) = project["id"].as_str() else {
            continue;
        };
        if crate::remote::workspace_profile(state, id).is_some() {
            continue;
        }
        let sessions = engine.request("GET", &format!("/v1/workspaces/{id}/sessions"), None)?;
        for session in sessions.as_array().into_iter().flatten() {
            if session["is_busy"] == true {
                let Some(session_id) = session["id"].as_str() else {
                    continue;
                };
                engine.request(
                    "POST",
                    &format!("/v1/workspaces/{id}/agent/sessions/{session_id}/cancel"),
                    None,
                )?;
            }
        }
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct Readiness {
    busy: bool,
    dirty: bool,
    terminals: usize,
}

fn readiness(state: &AppState) -> HostResult<Readiness> {
    let busy = state.teams.active_count() > 0
        || state.automations.counts()["activeCount"]
            .as_u64()
            .unwrap_or(0)
            > 0
        || has_busy_chats(state)?;
    Ok(Readiness {
        busy,
        dirty: state.editor_dirty.load(Ordering::Acquire),
        terminals: state.terminals.count() + state.remotes.terminals.count(),
    })
}

fn require_saved(dirty: bool) -> HostResult<()> {
    if dirty {
        return Err(HostError::new("UPDATE_BUSY", "Save files before updating"));
    }
    Ok(())
}

impl Readiness {
    fn require_idle(&self) -> HostResult<()> {
        require_saved(self.dirty)?;
        if self.busy {
            return Err(HostError::new(
                "UPDATE_BUSY",
                "Finish active agents before updating",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{
        error_payload, require_saved, workspaces_busy, Readiness, UpdateGuard, UPDATE_IN_PROGRESS,
    };
    use serde_json::json;
    use std::sync::atomic::Ordering;

    #[test]
    fn readiness_checks_sessions_and_coordinators_across_projects() {
        let ids = ["local".to_owned(), "remote".to_owned()];
        for busy_path in [
            "",
            "local/sessions",
            "local/agent",
            "remote/sessions",
            "remote/agent",
        ] {
            let busy = workspaces_busy(&ids, |path| {
                let active = path == format!("/v1/workspaces/{busy_path}");
                if path.ends_with("/sessions") {
                    Ok(json!([{"is_busy":false},{"is_busy":active}]))
                } else {
                    Ok(json!({"is_busy":active}))
                }
            })
            .unwrap();
            assert_eq!(busy, !busy_path.is_empty(), "{busy_path}");
        }
    }

    #[test]
    fn unknown_workspace_activity_is_not_idle() {
        let ids = ["remote".to_owned()];
        assert!(workspaces_busy(&ids, |_| Ok(json!(null))).is_err());
        assert!(workspaces_busy(&ids, |_| Ok(json!([]))).unwrap());
    }

    #[test]
    fn terminals_are_informational_but_busy_and_dirty_block_install() {
        let mut status = Readiness {
            busy: false,
            dirty: false,
            terminals: 3,
        };
        assert_eq!(
            json!(status),
            json!({"busy":false,"dirty":false,"terminals":3})
        );
        status.require_idle().unwrap();
        status.busy = true;
        assert_eq!(status.require_idle().unwrap_err().code, "UPDATE_BUSY");
        status.busy = false;
        status.dirty = true;
        assert_eq!(status.require_idle().unwrap_err().code, "UPDATE_BUSY");
        assert_eq!(require_saved(true).unwrap_err().code, "UPDATE_BUSY");
    }

    #[test]
    fn error_payload_preserves_version_when_present() {
        let with_version = error_payload("download failed", Some("0.4.115"));
        assert_eq!(with_version["state"], "error");
        assert_eq!(with_version["version"], "0.4.115");
        assert_eq!(with_version["message"], "download failed");

        let without_version = error_payload("network error", None);
        assert_eq!(without_version["state"], "error");
        assert!(without_version.get("version").is_none());
    }

    #[test]
    fn update_guard_releases_flag_on_drop_and_panic() {
        let guard = UpdateGuard::acquire("busy").unwrap();
        assert!(UPDATE_IN_PROGRESS.load(Ordering::Acquire));
        assert_eq!(
            UpdateGuard::acquire("busy").unwrap_err().code,
            "UPDATE_BUSY"
        );
        drop(guard);
        assert!(!UPDATE_IN_PROGRESS.load(Ordering::Acquire));

        let panicked = std::panic::catch_unwind(|| {
            let _guard = UpdateGuard::acquire("busy").unwrap();
            panic!("simulated failure");
        });
        assert!(panicked.is_err());
        assert!(!UPDATE_IN_PROGRESS.load(Ordering::Acquire));
    }
}
