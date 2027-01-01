use serde_json::Value;
use std::{
    collections::VecDeque,
    sync::{Arc, LazyLock},
};
use tauri_plugin_notification::NotificationExt;

mod eligibility;

static WAITING: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"(?im)^\W*STATUS:\W*WAITING\b").unwrap());

#[derive(Default)]
pub(crate) struct Completions {
    recent: VecDeque<String>,
}

impl Completions {
    fn accept(&mut self, payload: &Value) -> bool {
        let Some(id) = payload["message_id"].as_str() else {
            return false;
        };
        let text = payload["text"].as_str().unwrap_or_default().trim();
        if id.is_empty()
            || payload["session_id"].as_str().is_none_or(str::is_empty)
            || text.is_empty()
            || WAITING.is_match(text)
            || payload["cancelled"] == true
            || payload["error"]
                .as_str()
                .is_some_and(|error| !error.is_empty())
            || self.recent.iter().any(|previous| previous == id)
        {
            return false;
        }
        if self.recent.len() == 64 {
            self.recent.pop_front();
        }
        self.recent.push_back(id.to_owned());
        true
    }

    pub(crate) fn notify(
        &mut self,
        app: &tauri::AppHandle,
        engine: &Arc<crate::engine::Engine>,
        workspace: &str,
        payload: &Value,
    ) {
        if !self.accept(payload) {
            return;
        }
        let app = app.clone();
        let engine = engine.clone();
        let base = format!("/v1/workspaces/{workspace}");
        let session_id = payload["session_id"].as_str().unwrap().to_owned();
        let message_id = payload["message_id"].as_str().unwrap().to_owned();
        tauri::async_runtime::spawn_blocking(move || {
            let body = match eligibility::completion_body(&session_id, &message_id, |path| {
                engine.request("GET", &format!("{base}/{path}"), None)
            }) {
                Ok(body) => body,
                Err(error) => {
                    crate::logging::error(&format!("Notification check: {}", error.message));
                    return;
                }
            };
            if let Some(body) = body {
                if let Err(error) = app
                    .notification()
                    .builder()
                    .title("Prime Desktop")
                    .body(body)
                    .show()
                {
                    crate::logging::error(&format!("Completion notification: {error}"));
                }
            }
        });
    }
}

fn notification_body(options: &Value) -> Option<&'static str> {
    match options["notifications"].as_str().unwrap_or("auto") {
        "auto" | "native" if options["language"] == "ru" => Some("Работа завершена"),
        "auto" | "native" => Some("Task completed"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn successful_reply_notifies_once_even_with_steering_runs() {
        let mut completions = Completions::default();
        let mut event =
            json!({"session_id":"chat","message_id":"reply","run_id":"first","text":"Done"});
        assert!(completions.accept(&event));
        event["run_id"] = json!("steering");
        assert!(!completions.accept(&event));
        event["message_id"] = json!("next");
        assert!(completions.accept(&event));
    }

    #[test]
    fn cancelled_failed_and_incomplete_runs_do_not_signal_success() {
        let mut completions = Completions::default();
        for event in [
            json!({"session_id":"chat","message_id":"a","text":"Stopped","cancelled":true}),
            json!({"session_id":"chat","message_id":"b","text":"Failed","error":"failed"}),
            json!({"session_id":"chat","message_id":""}),
        ] {
            assert!(!completions.accept(&event));
        }
    }

    #[test]
    fn intermediate_replies_do_not_signal_success() {
        for event in [
            json!({"message_id":"unknown","text":"Done"}),
            json!({"session_id":"chat","message_id":"waiting","text":"STATUS: WAITING\nЖду сборку"}),
            json!({"session_id":"chat","message_id":"tools","text":""}),
        ] {
            assert!(!Completions::default().accept(&event), "{event}");
        }
    }

    #[test]
    fn desktop_uses_system_notifications_only_for_auto_and_native() {
        assert!(notification_body(&json!({})).is_some());
        for mode in ["auto", "native"] {
            let russian = notification_body(&json!({"notifications":mode,"language":"ru"}));
            assert!(russian.is_some());
            assert_ne!(
                russian,
                notification_body(&json!({"notifications":mode,"language":"en"}))
            );
        }
        for mode in ["disabled", "osc", "bell"] {
            assert!(notification_body(&json!({"notifications":mode})).is_none());
        }
    }
}
