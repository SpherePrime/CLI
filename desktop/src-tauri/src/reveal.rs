use crate::error::HostResult;
use std::path::Path;
#[cfg(any(target_os = "windows", test))]
use std::path::PathBuf;

pub fn in_file_manager(target: &Path) -> HostResult<()> {
    #[cfg(target_os = "windows")]
    {
        reveal_on_windows(target)
    }
    #[cfg(target_os = "macos")]
    {
        if target.is_dir() {
            open::that(target)?;
            return Ok(());
        }
        std::process::Command::new("open")
            .arg("-R")
            .arg(target)
            .spawn()?;
        Ok(())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        if target.is_dir() {
            open::that(target)?;
            return Ok(());
        }
        let parent = target.parent().unwrap_or(target);
        open::that(parent)?;
        Ok(())
    }
}

#[cfg(any(target_os = "windows", test))]
fn windows_shell_path(target: &Path) -> PathBuf {
    let simplified = dunce::simplified(target);
    let raw = simplified.to_string_lossy();
    let without_verbatim = if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_owned()
    } else {
        raw.into_owned()
    };
    PathBuf::from(without_verbatim.replace('/', r"\"))
}

#[cfg(any(target_os = "windows", test))]
fn windows_explorer_select_raw_arg(path: &Path) -> String {
    let sanitized = path.to_string_lossy().replace('"', "");
    format!("/select,\"{sanitized}\"")
}

#[cfg(target_os = "windows")]
fn reveal_on_windows(target: &Path) -> HostResult<()> {
    use std::os::windows::process::CommandExt;

    let normalized = windows_shell_path(target);
    if target.is_dir() {
        open::that(&normalized)?;
        return Ok(());
    }
    if reveal_via_shell_api(&normalized).is_ok() {
        return Ok(());
    }
    std::process::Command::new("explorer")
        .raw_arg(windows_explorer_select_raw_arg(&normalized))
        .spawn()?;
    Ok(())
}

#[cfg(target_os = "windows")]
fn reveal_via_shell_api_sta(wide: &[u16]) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems};

    struct ComGuard;
    impl Drop for ComGuard {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }

    let init = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if init == RPC_E_CHANGED_MODE {
        return Err("COM apartment mode mismatch".to_owned());
    }
    init.ok().map_err(|error| error.to_string())?;
    let _guard = ComGuard;

    let pidl = unsafe { ILCreateFromPathW(PCWSTR::from_raw(wide.as_ptr())) };
    if pidl.is_null() {
        return Err("ILCreateFromPathW returned null".to_owned());
    }
    struct PidlGuard(*mut windows::Win32::UI::Shell::Common::ITEMIDLIST);
    impl Drop for PidlGuard {
        fn drop(&mut self) {
            unsafe { ILFree(Some(self.0)) };
        }
    }
    let _pidl_guard = PidlGuard(pidl);

    unsafe { SHOpenFolderAndSelectItems(pidl, None, 0) }.map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn reveal_via_shell_api(target: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;

    let wide: Vec<u16> = target
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    match reveal_via_shell_api_sta(&wide) {
        Err(message) if message == "COM apartment mode mismatch" => std::thread::spawn(move || {
            reveal_via_shell_api_sta(&wide)
        })
        .join()
        .map_err(|_| "Reveal thread panicked".to_owned())?,
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::{windows_explorer_select_raw_arg, windows_shell_path};
    use std::path::Path;

    #[test]
    fn windows_explorer_raw_arg_keeps_select_unquoted() {
        let path = Path::new(r"C:\Users\dwert\OneDrive\Documents\Roxy Boost_1.3.47_x64-setup.exe");
        assert_eq!(
            windows_explorer_select_raw_arg(path),
            r#"/select,"C:\Users\dwert\OneDrive\Documents\Roxy Boost_1.3.47_x64-setup.exe""#
        );
    }

    #[test]
    fn windows_shell_path_strips_verbatim_prefix_and_normalizes_slashes() {
        assert_eq!(
            windows_shell_path(Path::new(r"\\?\C:/Users/dwert/Roxy Boost/app.exe")),
            Path::new(r"C:\Users\dwert\Roxy Boost\app.exe")
        );
        assert_eq!(
            windows_shell_path(Path::new(r"\\?\UNC\server\share\Roxy Boost\app.exe")),
            Path::new(r"\\server\share\Roxy Boost\app.exe")
        );
        assert_eq!(
            windows_explorer_select_raw_arg(Path::new(
                r#"C:\Users\dwert\Roxy Boost\a,b "c".exe"#
            )),
            r#"/select,"C:\Users\dwert\Roxy Boost\a,b c.exe""#
        );
    }
}
