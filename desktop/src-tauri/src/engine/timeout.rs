pub(crate) fn timeout_seconds(method: &str, path: &str) -> u64 {
    if method == "POST" && path.contains("/agent/sessions/") && path.ends_with("/summarize") {
        270
    } else {
        120
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compaction_can_return_its_own_timeout_before_the_host_cancels() {
        let path = "/v1/workspaces/w/agent/sessions/s/summarize";
        assert!(timeout_seconds("POST", path) > 240);
        assert_eq!(timeout_seconds("GET", path), 120);
        assert_eq!(timeout_seconds("POST", "/v1/workspaces/w/agent/main"), 120);
    }
}
