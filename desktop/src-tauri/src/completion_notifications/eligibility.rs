use crate::error::HostResult;
use serde_json::Value;

pub(super) fn completion_body(
    session_id: &str,
    message_id: &str,
    get: impl Fn(&str) -> HostResult<Value>,
) -> HostResult<Option<&'static str>> {
    let Some(body) = super::notification_body(&get("config")?["options"]) else {
        return Ok(None);
    };
    let encoded: String = url::form_urlencoded::byte_serialize(session_id.as_bytes()).collect();
    let path = format!("sessions/{encoded}");
    if get(&format!("agent/{path}/prompts/queued"))? != 0 {
        return Ok(None);
    }
    let session = get(&path)?;
    if session["id"] != session_id
        || session["parent_session_id"] != ""
        || session["is_busy"] != false
    {
        return Ok(None);
    }
    let page = get(&format!("{path}/messages?limit=1&text_only=true"))?;
    let last = &page["messages"][0];
    Ok((last["id"] == message_id
        && last["role"] == "assistant"
        && last["is_summary_message"] != true)
        .then_some(body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_latest_answer_in_idle_root_chat_notifies() {
        for (parent, busy, queued, latest, expected) in [
            ("main", false, 0, "reply", None),
            ("", true, 0, "reply", None),
            ("", false, 1, "reply", None),
            ("", false, 0, "newer", None),
            ("", false, 0, "reply", Some("Работа завершена")),
        ] {
            let body = completion_body("chat", "reply", |path| {
                Ok(match path {
                    "config" => json!({"options":{"language":"ru","notifications":"native"}}),
                    "agent/sessions/chat/prompts/queued" => json!(queued),
                    "sessions/chat" => {
                        json!({"id":"chat","parent_session_id":parent,"is_busy":busy})
                    }
                    "sessions/chat/messages?limit=1&text_only=true" => {
                        json!({"messages":[{"id":latest,"role":"assistant"}]})
                    }
                    _ => panic!("unexpected path: {path}"),
                })
            })
            .unwrap();
            assert_eq!(body, expected, "{parent} {busy} {queued} {latest}");
        }
    }
}
