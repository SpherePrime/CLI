use crate::{
    error::{HostError, HostResult},
    events,
    state::AppState,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;

fn data_directory(state: &AppState, path: &str) -> HostResult<Option<PathBuf>> {
    if !state.isolated {
        return Ok(None);
    }
    let directory = state
        .directory
        .join("workspaces")
        .join(format!("{:x}", Sha256::digest(path.as_bytes())));
    std::fs::create_dir_all(&directory)?;
    Ok(Some(dunce::canonicalize(directory)?))
}

fn workspace_request(
    path: &str,
    client: &str,
    data_directory: Option<PathBuf>,
    kind: &str,
    channels: &[String],
) -> Value {
    let mut request = json!({"path":path,"client_id":client,"channels":channels,"kind":kind});
    if let Some(directory) = data_directory {
        request["data_dir"] = json!(directory);
    }
    request
}

fn project_channels(preferences: &Value, path: &str) -> Vec<String> {
    let Some(map) = preferences.get("projectChannels").and_then(Value::as_object) else {
        return Vec::new();
    };
    let entries = map.get(path).or_else(|| {
        map.iter()
            .find(|(key, _)| same_project_path(key, path))
            .map(|(_, value)| value)
    });
    entries
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

pub fn sessions(state: &AppState, path: &str) -> HostResult<Value> {
    let path = dunce::canonicalize(path)?.to_string_lossy().into_owned();
    let data_directory = data_directory(state, &path)?;
    let client = uuid::Uuid::new_v4().to_string();
    let engine = state.require_engine()?;
    let workspace = engine.request(
        "POST",
        "/v1/workspaces",
        Some(workspace_request(
            &path,
            &client,
            data_directory,
            "project",
            &[],
        )),
    )?;
    let result = workspace["id"]
        .as_str()
        .ok_or_else(|| HostError::new("ENGINE_RESPONSE", "Workspace response has no id"))
        .and_then(|id| engine.request("GET", &format!("/v1/workspaces/{id}/sessions"), None));
    let cleanup = engine.request("DELETE", &format!("/v1/clients/{client}"), None);
    let result = result?;
    cleanup?;
    Ok(result)
}

fn normalize_project_path(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.starts_with("prime-ssh://") {
        return trimmed.trim_end_matches('/').to_owned();
    }
    let stripped = trimmed.strip_prefix(r"\\?\").unwrap_or(trimmed);
    let mut normalized = stripped.replace('\\', "/");
    while normalized.len() > 1 && normalized.ends_with('/') {
        if normalized.len() == 3 && normalized.as_bytes()[1] == b':' {
            break;
        }
        normalized.pop();
    }
    #[cfg(target_os = "windows")]
    {
        normalized.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        normalized
    }
}

fn same_project_path(left: &str, right: &str) -> bool {
    normalize_project_path(left) == normalize_project_path(right)
}

fn evict_stale_project(state: &AppState, engine: &crate::engine::Engine, project: &Value) {
    let id = project["id"].as_str().unwrap_or("");
    let client = project["clientId"].as_str().unwrap_or("");
    if !id.is_empty() {
        engine.unsubscribe(id);
        state.projects.lock().unwrap().remove(id);
    }
    if !client.is_empty() {
        let _ = engine.request("DELETE", &format!("/v1/clients/{client}"), None);
    }
}

fn find_live_cached_project(
    state: &AppState,
    engine: &crate::engine::Engine,
    path: &str,
    require_subscription: bool,
) -> Option<Value> {
    let existing = find_project(state, path)?;
    let id = existing["id"].as_str().unwrap_or("");
    let subscribed = !require_subscription || engine.has_subscription(id);
    let alive = !id.is_empty()
        && subscribed
        && engine
            .request("GET", &format!("/v1/workspaces/{id}"), None)
            .is_ok();
    if alive {
        return Some(existing);
    }
    evict_stale_project(state, engine, &existing);
    None
}

pub struct RemoteOpen {
    pub key: String,
    pub metadata: Value,
}

fn find_live_cached_remote_project(
    state: &AppState,
    engine: &crate::engine::Engine,
    profile_id: &str,
) -> Option<Value> {
    let existing = state
        .projects
        .lock()
        .unwrap()
        .values()
        .find(|project| project["remote"]["profileId"].as_str() == Some(profile_id))
        .cloned()?;
    let id = existing["id"].as_str().unwrap_or("");
    let alive = !id.is_empty()
        && engine.has_subscription(id)
        && engine
            .request("GET", &format!("/v1/workspaces/{id}"), None)
            .is_ok();
    if alive {
        return Some(existing);
    }
    evict_stale_project(state, engine, &existing);
    None
}

pub fn open(
    app: &tauri::AppHandle,
    state: &AppState,
    path: PathBuf,
    kind: &str,
) -> HostResult<Value> {
    open_inner(app, state, path, kind, None)
}

pub fn open_with_remote(
    app: &tauri::AppHandle,
    state: &AppState,
    path: PathBuf,
    kind: &str,
    remote: RemoteOpen,
) -> HostResult<Value> {
    open_inner(app, state, path, kind, Some(remote))
}

fn open_inner(
    app: &tauri::AppHandle,
    state: &AppState,
    path: PathBuf,
    kind: &str,
    remote: Option<RemoteOpen>,
) -> HostResult<Value> {
    let _opening = state.project_open.lock().unwrap();
    let path = dunce::canonicalize(path)?;
    if !path.is_dir() {
        return Err(HostError::new(
            "INVALID_PROJECT",
            "Select a project directory",
        ));
    }
    let local_path = path.to_string_lossy().into_owned();
    let project_path = remote
        .as_ref()
        .map(|item| item.key.as_str())
        .unwrap_or(local_path.as_str());
    let engine = state.require_engine()?;
    if let Some(profile_id) = remote
        .as_ref()
        .and_then(|item| item.metadata["profileId"].as_str())
    {
        if let Some(project) = find_live_cached_remote_project(state, &engine, profile_id) {
            return Ok(project);
        }
    }
    if let Some(project) = find_live_cached_project(state, &engine, project_path, true) {
        return Ok(project);
    }
    let preferences = state.settings.lock().unwrap().get();
    let channels = project_channels(&preferences, project_path);
    let client = uuid::Uuid::new_v4().to_string();
    let data_directory = data_directory(state, &local_path)?;
    let workspace = engine.request(
        "POST",
        "/v1/workspaces",
        Some(workspace_request(
            &local_path,
            &client,
            data_directory,
            kind,
            &channels,
        )),
    )?;
    let id = workspace["id"]
        .as_str()
        .ok_or_else(|| HostError::new("ENGINE_RESPONSE", "Workspace response has no id"))?;
    let mut project = json!({
        "id": id,
        "path": project_path,
        "clientId": client,
        "kind": kind,
        "connection": "ready",
        "channels": channels,
    });
    if let Some(remote) = &remote {
        project["localPath"] = json!(local_path);
        project["remote"] = remote.metadata.clone();
    }
    if let Err(error) = engine.subscribe(app.clone(), id.into(), &client) {
        let _ = engine.request("DELETE", &format!("/v1/clients/{client}"), None);
        return Err(error);
    }
    state.terminals.reopen_workspace(id);
    state
        .projects
        .lock()
        .unwrap()
        .insert(id.into(), project.clone());
    let mut settings = state.settings.lock().unwrap();
    let mut recent = settings.get()["recent"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    recent.retain(|item| {
        !item.as_str().is_some_and(|value| {
            same_project_path(value, project_path)
                || (remote.is_some() && same_project_path(value, &local_path))
        })
    });
    if kind == "project" {
        recent.insert(0, json!(project_path));
        recent.truncate(64);
    }
    if kind == "designer" {
        settings.update(&json!({"recent":recent}))?;
    } else {
        settings.update(&json!({"recent":recent,"activeProject":project_path}))?;
    }
    drop(settings);
    events::emit(app, id, "connection", json!("ready"));
    Ok(project)
}

pub fn close(app: &tauri::AppHandle, state: &AppState, id: &str) -> HostResult<Value> {
    let _opening = state.project_open.lock().unwrap();
    state.root(id)?;
    state.appui.forget(id);
    state.windows.forget(app, id);
    state.remotes.terminals.close_workspace(id);
    if let Err(error) = state.terminals.close_workspace(id) {
        state.terminals.reopen_workspace(id);
        return Err(error);
    }
    let engine = state.require_engine()?;
    let client = state
        .projects
        .lock()
        .unwrap()
        .get(id)
        .and_then(|project| project["clientId"].as_str())
        .unwrap_or("")
        .to_string();
    engine.request("DELETE", &format!("/v1/clients/{client}"), None)?;
    engine.unsubscribe(id);
    state.projects.lock().unwrap().remove(id);
    Ok(Value::Null)
}

fn remove_path(values: &[Value], path: &str) -> Vec<Value> {
    values
        .iter()
        .filter(|value| !value.as_str().is_some_and(|entry| same_project_path(entry, path)))
        .cloned()
        .collect()
}

fn without_matching_keys(values: &Value, path: &str, extra_key: &str) -> Option<Value> {
    let entries = values.as_object()?;
    let mut cleared = serde_json::Map::new();
    for key in entries.keys() {
        if same_project_path(key, path) || (!extra_key.is_empty() && key == extra_key) {
            cleared.insert(key.clone(), Value::Null);
        }
    }
    if cleared.is_empty() {
        return None;
    }
    Some(Value::Object(cleared))
}

#[cfg(test)]
fn without_key(values: &Value, key: &str) -> Option<Value> {
    let entries = values.as_object()?;
    if !entries.contains_key(key) {
        return None;
    }
    let mut cleared = serde_json::Map::new();
    cleared.insert(key.to_owned(), Value::Null);
    Some(Value::Object(cleared))
}

pub fn delete_project(app: &tauri::AppHandle, state: &AppState, path: &str) -> HostResult<Value> {
    let result = delete_project_data(state, path, Some(app))?;
    events::emit(app, "", "projectsChanged", json!({}));
    Ok(result)
}

fn delete_project_data(
    state: &AppState,
    path: &str,
    app: Option<&tauri::AppHandle>,
) -> HostResult<Value> {
    let _opening = state.project_open.lock().unwrap();
    let project = find_project(state, path);
    let mut warnings = Vec::new();
    if let Err(error) = delete_project_chats(state, path, project.as_ref()) {
        warnings.push(error);
    }
    if let Some(project) = project.as_ref() {
        detach_project(state, app, project, &mut warnings);
    }
    state.projects.lock().unwrap().retain(|id, entry| {
        let same_id = project
            .as_ref()
            .and_then(|item| item["id"].as_str())
            .is_some_and(|target_id| id == target_id);
        let same_path = entry["path"]
            .as_str()
            .is_some_and(|entry_path| same_project_path(entry_path, path));
        !same_id && !same_path
    });
    clear_project_preferences(state, path, project.as_ref())?;
    Ok(json!({"warnings": warnings}))
}

fn find_project(state: &AppState, path: &str) -> Option<Value> {
    let canonical = if path.starts_with("prime-ssh://") {
        None
    } else {
        dunce::canonicalize(path)
            .ok()
            .map(|p| p.to_string_lossy().into_owned())
    };
    state
        .projects
        .lock()
        .unwrap()
        .values()
        .find(|project| {
            project["path"].as_str().is_some_and(|entry_path| {
                same_project_path(entry_path, path)
                    || canonical
                        .as_deref()
                        .is_some_and(|canon| same_project_path(entry_path, canon))
            })
        })
        .cloned()
}

fn detach_project(
    state: &AppState,
    app: Option<&tauri::AppHandle>,
    project: &Value,
    warnings: &mut Vec<String>,
) {
    let Some(id) = project["id"].as_str() else {
        return;
    };
    state.appui.forget(id);
    if let Some(app) = app {
        state.windows.forget(app, id);
    }
    state.remotes.terminals.close_workspace(id);
    if let Err(error) = state.terminals.close_workspace(id) {
        warnings.push(error.message);
    }
    if let Ok(engine) = state.require_engine() {
        engine.unsubscribe(id);
    }
}

fn delete_project_chats(
    state: &AppState,
    path: &str,
    project: Option<&Value>,
) -> Result<(), String> {
    let engine = state.require_engine().map_err(|error| error.message)?;
    let open_workspace = project
        .and_then(|project| project["id"].as_str())
        .filter(|id| !id.is_empty());
    let open_client = project
        .and_then(|project| project["clientId"].as_str())
        .filter(|id| !id.is_empty());
    let mut failures = Vec::new();

    let (workspace_id, temp_client) = match open_workspace {
        Some(id)
            if engine
                .request("GET", &format!("/v1/workspaces/{id}"), None)
                .is_ok() =>
        {
            (Some(id.to_owned()), None)
        }
        _ => match local_project_path(state, path) {
            Ok(local_path) => match data_directory(state, &local_path) {
                Ok(data_directory) => {
                    let client = uuid::Uuid::new_v4().to_string();
                    match engine.request(
                        "POST",
                        "/v1/workspaces",
                        Some(workspace_request(
                            &local_path,
                            &client,
                            data_directory,
                            "project",
                            &[],
                        )),
                    ) {
                        Ok(workspace) => match workspace["id"].as_str() {
                            Some(id) => (Some(id.to_owned()), Some(client)),
                            None => {
                                failures.push("Workspace response has no id".to_owned());
                                (None, Some(client))
                            }
                        },
                        Err(error) => {
                            failures.push(error.message);
                            (None, None)
                        }
                    }
                }
                Err(error) => {
                    failures.push(error.message);
                    (None, None)
                }
            },
            Err(error) => {
                failures.push(error.message);
                (None, None)
            }
        },
    };

    if let Some(workspace_id) = workspace_id {
        match engine.request("GET", &format!("/v1/workspaces/{workspace_id}/sessions"), None) {
            Ok(sessions) => {
                for session in sessions.as_array().map(Vec::as_slice).unwrap_or(&[]) {
                    let Some(session_id) = session["id"].as_str() else {
                        continue;
                    };
                    if let Err(error) = engine.request(
                        "DELETE",
                        &format!("/v1/workspaces/{workspace_id}/sessions/{session_id}"),
                        None,
                    ) {
                        failures.push(error.message);
                    }
                }
            }
            Err(error) => failures.push(error.message),
        }
    }

    if let Some(client) = temp_client {
        if let Err(error) = engine.request("DELETE", &format!("/v1/clients/{client}"), None) {
            failures.push(error.message);
        }
    }
    if let Some(client) = open_client {
        if let Err(error) = engine.request("DELETE", &format!("/v1/clients/{client}"), None) {
            failures.push(error.message);
        }
    }
    if failures.is_empty() {
        return Ok(());
    }
    failures.dedup();
    Err(failures.join("; "))
}

fn local_project_path(state: &AppState, path: &str) -> HostResult<String> {
    if path.starts_with("prime-ssh://") {
        let profile = state.remotes.profile(&crate::remote::profile_from_workspace(path)?)?;
        Ok(crate::remote::workspace_directory(state, &profile)?
            .to_string_lossy()
            .into_owned())
    } else {
        Ok(dunce::canonicalize(path)?.to_string_lossy().into_owned())
    }
}

fn clear_project_preferences(
    state: &AppState,
    path: &str,
    project: Option<&Value>,
) -> HostResult<()> {
    let mut settings = state.settings.lock().unwrap();
    let preferences = settings.get();
    let recent = remove_path(
        preferences["recent"].as_array().map(Vec::as_slice).unwrap_or(&[]),
        path,
    );
    let mut patch = json!({"recent": recent});
    if preferences["activeProject"]
        .as_str()
        .is_some_and(|active| same_project_path(active, path))
    {
        patch["activeProject"] = json!("");
    }
    let project_id = project
        .and_then(|project| project["id"].as_str())
        .unwrap_or_default();
    if let Some(cleared) = without_matching_keys(&preferences["activeSessions"], path, "") {
        patch["activeSessions"] = cleared;
    }
    if let Some(cleared) = without_matching_keys(&preferences["sessionOrder"], path, project_id) {
        patch["sessionOrder"] = cleared;
    }
    settings.update(&patch)?;
    Ok(())
}

pub fn is_missing_workspace_error(error: &HostError) -> bool {
    error.code == "ENGINE_HTTP_404"
        && error.message.trim().eq_ignore_ascii_case("workspace not found")
}

pub fn evict_missing_workspace(app: Option<&tauri::AppHandle>, state: &AppState, id: &str) {
    let removed = state.projects.lock().unwrap().remove(id);
    if let Some(project) = removed.as_ref() {
        let mut warnings = Vec::new();
        detach_project(state, app, project, &mut warnings);
        if let Some(app) = app {
            events::emit(app, "", "projectsChanged", json!({}));
        }
    } else if let Ok(engine) = state.require_engine() {
        engine.unsubscribe(id);
    }
}

pub fn call(state: &AppState, id: &str, route: &Value) -> HostResult<Value> {
    state.root(id)?;
    let route = route
        .as_array()
        .ok_or_else(|| HostError::new("INVALID_ARGUMENT", "Missing operation route"))?;
    let method = route.first().and_then(Value::as_str).unwrap_or("");
    let path = route.get(1).and_then(Value::as_str).unwrap_or("");
    let target = operation_target(id, method, path)?;
    state.require_engine()?.request(method, &target, route.get(2).cloned())
}

fn operation_target(id: &str, method: &str, path: &str) -> HostResult<String> {
    let pathname = path.split('?').next().unwrap_or("");
    if !["GET", "POST", "PUT", "DELETE"].contains(&method)
        || path.is_empty()
        || path.starts_with('/')
        || pathname.contains("..")
        || path.contains('#')
        || path.contains('\\')
    {
        return Err(HostError::new(
            "INVALID_ROUTE",
            "Invalid workspace operation route",
        ));
    }
    let url = url::Url::parse(&format!("http://engine/v1/workspaces/{id}/{path}"))
        .map_err(|error| HostError::new("INVALID_ROUTE", error.to_string()))?;
    if !url.path().starts_with(&format!("/v1/workspaces/{id}/")) {
        return Err(HostError::new(
            "INVALID_ROUTE",
            "Operation leaves workspace scope",
        ));
    }
    Ok(match url.query() {
        Some(query) => format!("{}?{query}", url.path()),
        None => url.path().into(),
    })
}

pub fn chats_directory(state: &AppState) -> PathBuf {
    if !state.isolated {
        if let Some(legacy) = crate::migration::legacy_directory()
            .map(|directory| directory.join("Chats"))
            .filter(|directory| directory.is_dir())
        {
            return legacy;
        }
    }
    state.directory.join("Chats")
}

pub fn personal_sessions(state: &AppState) -> HostResult<Value> {
    let directory = chats_directory(state);
    if !directory.is_dir() {
        return Ok(json!([]));
    }
    let path = dunce::canonicalize(&directory)?.to_string_lossy().into_owned();
    let engine = state.require_engine()?;
    if let Some(existing) = find_project(state, &path) {
        if let Some(id) = existing["id"].as_str() {
            if let Ok(entries) = engine.request("GET", &format!("/v1/workspaces/{id}/sessions"), None) {
                return Ok(entries);
            }
        }
    }
    if state.isolated || path.contains(',') {
        return sessions(state, &path);
    }
    let encoded: String = url::form_urlencoded::byte_serialize(path.as_bytes()).collect();
    let response = engine.request("GET", &format!("/v1/project-sessions?paths={encoded}"), None)?;
    Ok(response["projects"]
        .as_object()
        .and_then(|projects| projects.get(&path))
        .cloned()
        .unwrap_or_else(|| json!([])))
}

pub fn designer_directory(state: &AppState) -> PathBuf {
    state.directory.join("Designer")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{engine::Engine, state::AppState};

    fn test_state(directory: &std::path::Path) -> Option<(AppState, std::sync::Arc<Engine>)> {
        if crate::engine_resource::resolve(None).is_err() {
            eprintln!("skipping: native engine library is not built for this platform");
            return None;
        }
        let state = AppState::new(directory.to_path_buf()).unwrap();
        let engine = Engine::load(directory).unwrap();
        state.engine.lock().unwrap().instance = Some(engine.clone());
        Some((state, engine))
    }

    fn project_path(root: &std::path::Path) -> String {
        dunce::canonicalize(root)
            .unwrap()
            .to_string_lossy()
            .into_owned()
    }

    fn start_workspace(state: &AppState, engine: &Engine, path: &str) -> (String, String) {
        let client = uuid::Uuid::new_v4().to_string();
        let workspace = engine
            .request(
                "POST",
                "/v1/workspaces",
                Some(workspace_request(
                    path,
                    &client,
                    data_directory(state, path).unwrap(),
                    "project",
                    &[],
                )),
            )
            .unwrap();
        let id = workspace["id"].as_str().unwrap().to_owned();
        engine
            .request(
                "POST",
                &format!("/v1/workspaces/{id}/sessions"),
                Some(json!({"title":"Chat"})),
            )
            .unwrap();
        (id, client)
    }

    fn chat_count(state: &AppState, path: &str) -> usize {
        sessions(state, path)
            .unwrap()
            .as_array()
            .map(Vec::len)
            .unwrap_or(0)
    }

    #[test]
    fn project_channels_matches_exact_and_normalized_paths() {
        let preferences = json!({
            "projectChannels": {
                "C:\\Work\\App\\": ["slack", "github"],
                "prime-ssh://id/srv/app/": ["telegram"]
            }
        });
        assert_eq!(
            project_channels(&preferences, "C:/Work/App"),
            vec!["slack", "github"]
        );
        assert_eq!(
            project_channels(&preferences, "prime-ssh://id/srv/app"),
            vec!["telegram"]
        );
        assert!(project_channels(&preferences, "C:/Other").is_empty());
    }

    #[test]
    fn deleting_a_closed_project_removes_its_chats() {
        let directory = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let Some((state, engine)) = test_state(directory.path()) else {
            return;
        };
        let path = project_path(root.path());
        let (_, client) = start_workspace(&state, &engine, &path);
        engine
            .request("DELETE", &format!("/v1/clients/{client}"), None)
            .unwrap();
        assert_eq!(chat_count(&state, &path), 1, "chat must exist before delete");
        state
            .settings
            .lock()
            .unwrap()
            .update(&json!({"recent":[path.clone()],"activeProject":path.clone()}))
            .unwrap();
        delete_project_data(&state, &path, None).unwrap();
        assert_eq!(chat_count(&state, &path), 0, "chats must be deleted");
        let preferences = state.settings.lock().unwrap().get();
        assert_eq!(preferences["recent"], json!([]));
        assert_eq!(preferences["activeProject"], json!(""));
    }

    #[test]
    fn deleting_an_open_project_removes_its_chats() {
        let directory = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let Some((state, engine)) = test_state(directory.path()) else {
            return;
        };
        let path = project_path(root.path());
        let (id, client) = start_workspace(&state, &engine, &path);
        state.projects.lock().unwrap().insert(
            id.clone(),
            json!({"id":id,"path":path,"clientId":client,"kind":"project","connection":"ready","channels":[]}),
        );
        state
            .settings
            .lock()
            .unwrap()
            .update(&json!({"recent":[path.clone()],"activeSessions":{path.clone():"chat"}}))
            .unwrap();
        delete_project_data(&state, &path, None).unwrap();
        assert_eq!(chat_count(&state, &path), 0, "chats must be deleted");
        assert!(state.projects.lock().unwrap().is_empty());
        let preferences = state.settings.lock().unwrap().get();
        assert_eq!(preferences["recent"], json!([]));
        assert_eq!(preferences["activeSessions"][&path], Value::Null);
    }

    #[test]
    fn deleting_a_missing_project_still_clears_its_entry() {
        let directory = tempfile::tempdir().unwrap();
        let Some((state, _engine)) = test_state(directory.path()) else {
            return;
        };
        let path = "C:/prime/missing/project";
        state
            .settings
            .lock()
            .unwrap()
            .update(&json!({"recent":[path],"activeProject":path}))
            .unwrap();
        let result = delete_project_data(&state, path, None).unwrap();
        assert!(
            !result["warnings"].as_array().unwrap().is_empty(),
            "the unreachable chats must be reported"
        );
        let preferences = state.settings.lock().unwrap().get();
        assert_eq!(preferences["recent"], json!([]));
        assert_eq!(preferences["activeProject"], json!(""));
    }

    #[test]
    fn deleting_a_project_clears_only_its_own_preferences() {
        let recent = vec![json!("C:/one"), json!("C:/two"), json!("C:/one")];
        assert_eq!(remove_path(&recent, "C:/one"), vec![json!("C:/two")]);
        assert!(remove_path(&[], "C:/one").is_empty());
        let entries = json!({"C:/one": "session", "C:/two": "session"});
        assert_eq!(
            without_key(&entries, "C:/one"),
            Some(json!({"C:/one": null}))
        );
        assert_eq!(without_key(&entries, "C:/missing"), None);
        assert_eq!(without_key(&Value::Null, "C:/one"), None);
    }

    #[test]
    fn search_query_dots_are_data_and_paths_remain_scoped() {
        for query in ["...", "..%2Fsrc"] {
            let path = format!("sessions/chat/messages?search={query}");
            assert_eq!(operation_target("workspace", "GET", &path).unwrap(), format!("/v1/workspaces/workspace/{path}"));
        }
        for path in ["../another/config", "%2e%2e/config", "/v1/workspaces/another/config", "sessions/../../another/config"] {
            assert!(operation_target("workspace", "GET", path).is_err(), "{path}");
        }
    }

    #[test]
    fn stale_cached_project_is_evicted_instead_of_returning_404_workspace() {
        let directory = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let Some((state, engine)) = test_state(directory.path()) else {
            return;
        };
        let path = project_path(root.path());
        let (old_id, old_client) = start_workspace(&state, &engine, &path);
        state.projects.lock().unwrap().insert(
            old_id.clone(),
            json!({"id":old_id,"path":path,"clientId":old_client,"kind":"project","connection":"ready","channels":[]}),
        );
        engine
            .request("DELETE", &format!("/v1/clients/{old_client}"), None)
            .unwrap();
        assert!(
            find_live_cached_project(&state, &engine, &path, false).is_none(),
            "retired workspace must be evicted from state.projects"
        );
        assert!(state.projects.lock().unwrap().is_empty());
    }

    #[test]
    fn deleting_open_project_and_recreating_same_path_opens_clean_workspace() {
        let directory = tempfile::tempdir().unwrap();
        let parent = tempfile::tempdir().unwrap();
        let project_dir = parent.path().join("same-name-game");
        std::fs::create_dir_all(&project_dir).unwrap();
        let Some((state, engine)) = test_state(directory.path()) else {
            return;
        };
        let path = project_path(&project_dir);
        let (old_id, old_client) = start_workspace(&state, &engine, &path);
        state.projects.lock().unwrap().insert(
            old_id.clone(),
            json!({"id":old_id,"path":path,"clientId":old_client,"kind":"project","connection":"ready","channels":[]}),
        );
        std::fs::remove_dir_all(&project_dir).unwrap();
        delete_project_data(&state, &path, None).unwrap();
        assert!(state.projects.lock().unwrap().is_empty());

        std::fs::create_dir_all(&project_dir).unwrap();
        let recreated_path = project_path(&project_dir);
        let (new_id, new_client) = start_workspace(&state, &engine, &recreated_path);
        assert_ne!(old_id, new_id);
        let sessions = engine
            .request("GET", &format!("/v1/workspaces/{new_id}/sessions"), None)
            .unwrap();
        assert_eq!(sessions.as_array().map(Vec::len).unwrap_or(0), 1);
        engine
            .request("DELETE", &format!("/v1/clients/{new_client}"), None)
            .unwrap();
    }

    #[test]
    fn personal_sessions_returns_empty_when_chats_directory_missing() {
        let directory = tempfile::tempdir().unwrap();
        let state = AppState::new(directory.path().to_path_buf()).unwrap();
        let entries = personal_sessions(&state).unwrap();
        assert_eq!(entries, json!([]));
    }

    #[test]
    fn personal_sessions_reads_closed_personal_chats() {
        let directory = tempfile::tempdir().unwrap();
        let Some((state, engine)) = test_state(directory.path()) else {
            return;
        };
        let chats_dir = chats_directory(&state);
        std::fs::create_dir_all(&chats_dir).unwrap();
        let path = project_path(&chats_dir);
        let (_, client) = start_workspace(&state, &engine, &path);
        engine
            .request("DELETE", &format!("/v1/clients/{client}"), None)
            .unwrap();
        let entries = personal_sessions(&state).unwrap();
        assert_eq!(entries.as_array().map(Vec::len).unwrap_or(0), 1);
        assert!(state.projects.lock().unwrap().is_empty());
    }

    #[test]
    fn evict_missing_workspace_removes_stale_project_entry() {
        let directory = tempfile::tempdir().unwrap();
        let state = AppState::new(directory.path().to_path_buf()).unwrap();
        state
            .projects
            .lock()
            .unwrap()
            .insert("ws-missing".into(), json!({"id":"ws-missing","path":"/tmp/p"}));
        assert!(is_missing_workspace_error(&HostError::new(
            "ENGINE_HTTP_404",
            "workspace not found",
        )));
        assert!(!is_missing_workspace_error(&HostError::new(
            "ENGINE_HTTP_404",
            "session not found",
        )));
        evict_missing_workspace(None, &state, "ws-missing");
        assert!(state.projects.lock().unwrap().is_empty());
    }
}
