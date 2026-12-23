use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

pub const SEP: char = std::path::MAIN_SEPARATOR;

pub const TRASH_NAME: &str = if cfg!(windows) { "Recycle Bin" } else { "Trash" };

pub fn os() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(windows) {
        "windows"
    } else {
        "linux"
    }
}

pub fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from(if cfg!(windows) { "C:\\" } else { "/" }))
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn days_ago(days: u64) -> u64 {
    now().saturating_sub(days * 24 * 3600)
}

pub fn to_str(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

pub fn normalize(path: &str) -> String {
    let trimmed = path.trim();
    let trimmed = trimmed
        .strip_prefix('"')
        .and_then(|p| p.strip_suffix('"'))
        .unwrap_or(trimmed);
    let expanded = if trimmed == "~" {
        to_str(&home())
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| if cfg!(windows) { trimmed.strip_prefix("~\\") } else { None })
    {
        to_str(&home().join(rest))
    } else {
        trimmed.to_string()
    };

    if cfg!(windows) {
        let slashed = expanded.replace('/', "\\");
        let bare = slashed.trim_end_matches('\\');
        if bare.len() == 2 && bare.ends_with(':') {
            return format!("{bare}\\");
        }
        return if bare.is_empty() { "C:\\".into() } else { bare.to_string() };
    }

    let bare = expanded.trim_end_matches('/');
    if bare.is_empty() { "/".into() } else { bare.to_string() }
}

pub fn is_inside(child: &str, parent: &str) -> bool {
    if child.len() <= parent.len() || !child.starts_with(parent) {
        return false;
    }
    parent.ends_with(SEP) || child[parent.len()..].starts_with(SEP)
}

#[cfg(target_os = "linux")]
pub struct Mount {
    pub at: PathBuf,
    pub fs: String,
    pub source: String,
}

#[cfg(target_os = "linux")]
pub fn mounts() -> Vec<Mount> {
    let text = std::fs::read_to_string("/proc/self/mountinfo").unwrap_or_default();
    text.lines()
        .filter_map(|line| {
            let (left, right) = line.split_once(" - ")?;
            let at = left.split(' ').nth(4)?.replace("\\040", " ");
            let mut tail = right.split(' ');
            Some(Mount { at: PathBuf::from(at), fs: tail.next()?.into(), source: tail.next()?.into() })
        })
        .collect()
}

#[cfg(target_os = "linux")]
pub fn mount_holding<'a>(mounts: &'a [Mount], path: &Path) -> Option<&'a Mount> {
    mounts
        .iter()
        .filter(|m| path.starts_with(&m.at))
        .max_by_key(|m| m.at.as_os_str().len())
}

#[cfg(target_os = "linux")]
fn without_bundle(value: &str, bundle: &str) -> Option<String> {
    let kept: Vec<&str> = value.split(':').filter(|part| !part.is_empty() && !part.starts_with(bundle)).collect();
    (!kept.is_empty()).then(|| kept.join(":"))
}

pub fn system_command(program: &str) -> Command {
    #[cfg_attr(not(target_os = "linux"), allow(unused_mut))]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "linux")]
    if let Some(bundle) = std::env::var("APPDIR").ok().filter(|dir| dir.len() > 1) {
        for (key, value) in std::env::vars_os() {
            let Some(value) = value.to_str().filter(|v| v.contains(&bundle)) else { continue };
            match without_bundle(value, &bundle) {
                Some(rest) => cmd.env(&key, rest),
                None => cmd.env_remove(&key),
            };
        }
        for key in ["GTK_THEME", "GDK_BACKEND", "PYTHONDONTWRITEBYTECODE"] {
            cmd.env_remove(key);
        }
    }
    cmd
}

pub fn quiet_command(program: &str) -> Command {
    let mut cmd = system_command(program);
    cmd.env("LC_ALL", "C.UTF-8").env("LANGUAGE", "C");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

pub fn home_trash() -> Option<PathBuf> {
    if cfg!(windows) {
        None
    } else if cfg!(target_os = "macos") {
        Some(home().join(".Trash"))
    } else {
        dirs::data_dir().map(|d| d.join("Trash"))
    }
}

fn protected_trees() -> Vec<PathBuf> {
    if cfg!(windows) {
        let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        return vec![PathBuf::from(root)];
    }
    let list: &[&str] = if cfg!(target_os = "macos") {
        &["/System", "/bin", "/sbin", "/usr/bin", "/usr/lib", "/usr/sbin", "/usr/share", "/private/etc", "/etc", "/dev"]
    } else {
        &[
            "/bin", "/sbin", "/lib", "/lib64", "/boot", "/dev", "/proc", "/sys", "/etc", "/run/user",
            "/usr/bin", "/usr/lib", "/usr/lib64", "/usr/sbin", "/usr/share", "/snap",
        ]
    };
    list.iter().map(PathBuf::from).collect()
}

fn protected_folders() -> Vec<PathBuf> {
    let h = home();
    let mut list = vec![h.clone()];
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)", "ProgramData", "APPDATA", "LOCALAPPDATA", "PUBLIC"] {
            if let Some(v) = std::env::var_os(var) {
                list.push(PathBuf::from(v));
            }
        }
        list.push(h.join("AppData"));
    } else if cfg!(target_os = "macos") {
        for p in ["/Applications", "/Library", "/Users", "/Volumes", "/opt", "/opt/homebrew", "/private", "/private/tmp", "/private/var", "/usr", "/usr/local"] {
            list.push(PathBuf::from(p));
        }
        for p in ["Library", "Library/Application Support", "Library/Caches", "Library/Preferences", "Library/Containers"] {
            list.push(h.join(p));
        }
    } else {
        for p in ["/usr/local", "/var/lib", "/var/tmp", "/var/log", "/var/cache"] {
            list.push(PathBuf::from(p));
        }
        for p in [".config", ".local", ".local/share", ".local/state", ".ssh", ".gnupg"] {
            list.push(h.join(p));
        }
    }
    list
}

pub fn protected_reason(path: &str) -> Option<String> {
    let p = Path::new(path);
    if p.parent().is_none() {
        return Some("This is the top of a drive.".into());
    }
    if !p.is_absolute() {
        return Some("This isn't a full path.".into());
    }
    if let Some(trash) = home_trash() {
        if p == trash || p.starts_with(&trash) {
            return Some("This is already in your Trash.".into());
        }
        if trash.starts_with(p) {
            return Some("Your Trash lives inside this folder.".into());
        }
    }
    if protected_trees().iter().any(|t| p.starts_with(t)) {
        return Some("Your system needs this to start.".into());
    }
    if protected_folders().iter().any(|t| p == t) {
        return Some("Apps and settings depend on this folder. Pick something inside it.".into());
    }
    if cfg!(unix) && p.parent() == Some(Path::new("/")) && p.is_dir() {
        return Some("This is a top-level system folder. Pick something inside it.".into());
    }
    if cfg!(windows) && home().parent() == Some(p) {
        return Some("Every user's files live in this folder.".into());
    }
    None
}

#[cfg(unix)]
pub fn owned_by_me(meta: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    meta.uid() == unsafe { libc::getuid() }
}

#[cfg(not(unix))]
pub fn owned_by_me(_meta: &std::fs::Metadata) -> bool {
    true
}

#[cfg(unix)]
pub fn can_write(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(c) = std::ffi::CString::new(path.as_os_str().as_bytes()) else { return false };
    unsafe { libc::access(c.as_ptr(), libc::W_OK) == 0 }
}

#[cfg(not(unix))]
pub fn can_write(_path: &Path) -> bool {
    true
}

pub fn open_outside(target: &str) -> Result<(), String> {
    if cfg!(target_os = "linux") {
        if let Ok(mut child) = system_command("xdg-open").arg(target).spawn() {
            std::thread::spawn(move || child.wait());
            return Ok(());
        }
    }
    if target.starts_with("https://") {
        return tauri_plugin_opener::open_url(target, None::<&str>).map_err(|e| e.to_string());
    }
    tauri_plugin_opener::open_path(target, None::<&str>).map_err(|e| e.to_string())
}

pub fn reveal(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("{path} is no longer there. Rescan to refresh the list."));
    }
    if tauri_plugin_opener::reveal_item_in_dir(p).is_ok() {
        return Ok(());
    }
    let folder = if p.is_dir() { p } else { p.parent().unwrap_or(p) };
    open_outside(&to_str(folder))
}

pub fn open_trash() -> Result<(), String> {
    if cfg!(windows) {
        return quiet_command("explorer")
            .arg("shell:RecycleBinFolder")
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string());
    }
    if cfg!(target_os = "macos") {
        return open_outside(&to_str(&home().join(".Trash")));
    }
    let opened = system_command("gio")
        .args(["open", "trash:///"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if opened {
        return Ok(());
    }
    let folder = home_trash().map(|t| t.join("files")).ok_or("No Trash folder found.")?;
    open_outside(&to_str(&folder))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn other_programs_never_see_the_bundled_libraries() {
        let bundle = "/tmp/.mount_ZDriveAbCdEf";
        let path = format!("{bundle}/usr/bin/:{bundle}/bin/:/usr/local/bin:/usr/bin");
        assert_eq!(without_bundle(&path, bundle).as_deref(), Some("/usr/local/bin:/usr/bin"));
        assert_eq!(without_bundle(&format!("{bundle}/usr/lib/:{bundle}//usr/lib64/:"), bundle), None);
        assert_eq!(without_bundle(bundle, bundle), None);
    }

    #[test]
    fn inside_needs_a_separator() {
        let p = |s: &str| s.replace('/', &SEP.to_string());
        assert!(is_inside(&p("/a/b/c"), &p("/a/b")));
        assert!(!is_inside(&p("/a/bc"), &p("/a/b")));
        assert!(!is_inside(&p("/a/b"), &p("/a/b")));
        assert!(is_inside(&p("/a"), &p("/")));
    }

    #[cfg(unix)]
    #[test]
    fn normalizes_tilde_and_slashes() {
        assert_eq!(normalize("/"), "/");
        assert_eq!(normalize("/var/log//"), "/var/log");
        assert_eq!(normalize("~"), to_str(&home()));
        assert_eq!(normalize(" ~/Downloads/ "), to_str(&home().join("Downloads")));
    }

    #[cfg(unix)]
    #[test]
    fn refuses_folders_the_system_needs() {
        assert!(protected_reason("/").is_some());
        assert!(protected_reason("/usr").is_some());
        assert!(protected_reason("/etc/hosts").is_some());
        assert!(protected_reason(&to_str(&home())).is_some());
        assert!(protected_reason(&to_str(&home().join("Videos/clip.mp4"))).is_none());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn refuses_the_trash_and_its_parents() {
        let trash = home_trash().unwrap();
        assert!(protected_reason(&to_str(&trash)).is_some());
        assert!(protected_reason(&to_str(trash.parent().unwrap())).is_some());
        assert!(protected_reason(&to_str(&trash.join("files/old.iso"))).is_some());
    }
}
