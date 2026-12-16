use crate::error::{HostError, HostResult};
use tauri::Manager;

pub fn is_trusted_url(url: &url::Url) -> bool {
    let bundled = (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || ((url.scheme() == "http" || url.scheme() == "https")
            && url.host_str() == Some("tauri.localhost"));
    let development = cfg!(debug_assertions)
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
        && url.port() == Some(5173);
    bundled || development
}

pub fn require_trusted(webview: &tauri::Webview) -> HostResult<()> {
    if webview.label() != "main" {
        return Err(HostError::new(
            "ACCESS_DENIED",
            "Native commands are restricted to the application renderer",
        ));
    }
    let url = webview
        .url()
        .map_err(|error| HostError::new("ACCESS_DENIED", error.to_string()))?;
    if !is_trusted_url(&url) {
        return Err(HostError::new(
            "ACCESS_DENIED",
            "Remote pages cannot use native commands",
        ));
    }
    Ok(())
}

pub fn install_main_webview_permissions(app: &tauri::AppHandle) {
    let Some(webview) = app.get_webview("main") else {
        return;
    };

    #[cfg(target_os = "windows")]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        use std::time::{SystemTime, UNIX_EPOCH};
        use webview2_com::{
            Microsoft::Web::WebView2::Win32::{
                ICoreWebView2PermissionRequestedEventArgs2,
                ICoreWebView2PermissionRequestedEventArgs3, ICoreWebView2Profile4,
                ICoreWebView2_13, COREWEBVIEW2_PERMISSION_KIND,
                COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                COREWEBVIEW2_PROCESS_FAILED_KIND,
                COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED,
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
            },
            take_pwstr, PermissionRequestedEventHandler, ProcessFailedEventHandler,
            SetPermissionStateCompletedHandler,
        };
        use windows::core::{Interface, HSTRING, PWSTR};

        if let Err(error) = webview.with_webview(|native| {
            let result = unsafe {
                native.controller().CoreWebView2().and_then(|browser| {
                    let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
                        let Some(args) = args else {
                            return Ok(());
                        };
                        let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                        args.PermissionKind(&mut kind)?;
                        if kind != COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                            return Ok(());
                        }
                        let mut raw_uri = PWSTR::null();
                        args.Uri(&mut raw_uri)?;
                        let uri = take_pwstr(raw_uri);
                        let trusted = url::Url::parse(&uri)
                            .ok()
                            .is_some_and(|parsed| is_trusted_url(&parsed));
                        if trusted {
                            args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                            if let Ok(args2) =
                                args.cast::<ICoreWebView2PermissionRequestedEventArgs2>()
                            {
                                let _ = args2.SetHandled(true);
                            }
                            if let Ok(args3) =
                                args.cast::<ICoreWebView2PermissionRequestedEventArgs3>()
                            {
                                let _ = args3.SetSavesInProfile(true);
                            }
                        }
                        Ok(())
                    }));
                    let mut token = 0;
                    browser.add_PermissionRequested(&handler, &mut token)?;

                    let last_reload_ms = AtomicU64::new(0);
                    let process_failed_handler =
                        ProcessFailedEventHandler::create(Box::new(move |sender, args| {
                            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                            if let Some(args) = args {
                                let _ = args.ProcessFailedKind(&mut kind);
                            }
                            crate::logging::error(&format!(
                                "Main webview process failed (kind={})",
                                kind.0
                            ));
                            let recoverable = kind
                                == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                                || kind
                                    == COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED
                                || kind
                                    == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE;
                            if recoverable {
                                let now_ms = SystemTime::now()
                                    .duration_since(UNIX_EPOCH)
                                    .map(|d| d.as_millis() as u64)
                                    .unwrap_or(0);
                                let prev = last_reload_ms.load(Ordering::Relaxed);
                                if now_ms.saturating_sub(prev) > 5000 {
                                    last_reload_ms.store(now_ms, Ordering::Relaxed);
                                    if let Some(webview) = sender {
                                        let _ = webview.Reload();
                                    }
                                }
                            }
                            Ok(())
                        }));
                    let mut failed_token = 0;
                    browser.add_ProcessFailed(&process_failed_handler, &mut failed_token)?;

                    if let Ok(browser13) = browser.cast::<ICoreWebView2_13>() {
                        if let Ok(profile) = browser13.Profile() {
                            if let Ok(profile4) = profile.cast::<ICoreWebView2Profile4>() {
                                let mut origins = vec![
                                    "http://tauri.localhost",
                                    "https://tauri.localhost",
                                ];
                                if cfg!(debug_assertions) {
                                    origins.push("http://127.0.0.1:5173");
                                    origins.push("http://localhost:5173");
                                }
                                for origin in origins {
                                    let done = SetPermissionStateCompletedHandler::create(
                                        Box::new(|_| Ok(())),
                                    );
                                    let _ = profile4.SetPermissionState(
                                        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                                        &HSTRING::from(origin),
                                        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                                        &done,
                                    );
                                }
                            }
                        }
                    }

                    Ok(())
                })
            };
            if let Err(error) = result {
                crate::logging::error(&format!(
                    "Failed to configure main webview microphone permissions: {error}"
                ));
            }
        }) {
            crate::logging::error(&format!(
                "Main webview unavailable for microphone permissions: {error}"
            ));
        }
    }

    #[cfg(target_os = "linux")]
    {
        use webkit2gtk::{
            glib::Cast, PermissionRequestExt, UserMediaPermissionRequest,
            UserMediaPermissionRequestExt, WebViewExt,
        };

        if let Err(error) = webview.with_webview(|platform| {
            let browser = platform.inner();
            browser.connect_permission_request(|view, request| {
                let Some(media) = request.downcast_ref::<UserMediaPermissionRequest>() else {
                    return false;
                };
                if !media.is_for_audio_device() || media.is_for_video_device() {
                    return false;
                }
                let trusted = view
                    .uri()
                    .and_then(|uri| url::Url::parse(uri.as_str()).ok())
                    .is_some_and(|parsed| is_trusted_url(&parsed));
                if trusted {
                    request.allow();
                    true
                } else {
                    false
                }
            });
        }) {
            crate::logging::error(&format!(
                "Main webview unavailable for microphone permissions: {error}"
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::is_trusted_url;

    #[test]
    fn trusts_bundled_tauri_origins_and_rejects_remote() {
        assert!(is_trusted_url(&url::Url::parse("http://tauri.localhost/").unwrap()));
        assert!(is_trusted_url(&url::Url::parse("https://tauri.localhost/settings").unwrap()));
        assert!(is_trusted_url(&url::Url::parse("tauri://localhost/index.html").unwrap()));
        assert!(!is_trusted_url(&url::Url::parse("https://example.com/").unwrap()));
        assert!(!is_trusted_url(&url::Url::parse("http://evil.tauri.localhost/").unwrap()));
    }
}
