use crate::erase;
use crate::platform::{self, is_inside, protected_reason, TRASH_NAME};
use crate::queue::{forget, lookup};
use crate::walk::measure;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Serialize, Clone)]
pub struct Moved {
    pub path: String,
    pub name: String,
    pub size: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct Failed {
    pub path: String,
    pub name: String,
    pub error: String,
}

#[derive(Debug, Serialize, Default)]
pub struct CleanupResult {
    pub moved: Vec<Moved>,
    pub failed: Vec<Failed>,
    pub gone: Vec<String>,
    pub moved_bytes: u64,
    pub can_undo: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct Blocked {
    pub path: String,
    pub reason: String,
    pub erasable: bool,
}

pub fn name_of(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

pub fn outermost(paths: Vec<String>) -> Vec<String> {
    let mut sorted = paths;
    sorted.sort_by_key(|p| p.len());
    sorted.dedup();
    let mut keep: Vec<String> = Vec::new();
    for p in sorted {
        if !keep.iter().any(|k| *k == p || is_inside(&p, k)) {
            keep.push(p);
        }
    }
    keep
}

#[cfg(target_os = "linux")]
fn no_trash_here(path: &Path) -> Option<String> {
    let mounts = platform::mounts();
    let mount = platform::mount_holding(&mounts, path)?.at.clone();
    if mount == path {
        return Some("This is the top of a mounted drive.".into());
    }
    let trash = platform::home_trash()?;
    if platform::mount_holding(&mounts, &trash).is_some_and(|m| m.at == mount) {
        return None;
    }
    let uid = unsafe { libc::getuid() };
    let own = mount.join(format!(".Trash-{uid}"));
    let shared = mount.join(".Trash");
    let ready = (own.is_dir() && platform::can_write(&own))
        || (shared.is_dir() && platform::can_write(&shared))
        || (!own.exists() && platform::can_write(&mount));
    (!ready).then(|| {
        format!(
            "There's no Trash on {}. Switch to Delete for good, or create a folder you own at {}.",
            mount.display(),
            own.display()
        )
    })
}

#[cfg(not(target_os = "linux"))]
fn no_trash_here(_path: &Path) -> Option<String> {
    None
}

fn blocked_reason(path: &str) -> Option<String> {
    if let Some(reason) = protected_reason(path) {
        return Some(reason);
    }
    let p = Path::new(path);
    if let Some(parent) = p.parent() {
        if !platform::can_write(parent) {
            return Some(format!("You don't have permission to change {}.", parent.display()));
        }
    }
    no_trash_here(p)
}

fn exists(path: &str) -> bool {
    fs::symlink_metadata(path).is_ok()
}

fn explain(e: trash::Error, path: &str) -> String {
    match e {
        trash::Error::TargetedRoot => "This is the top of a drive.".into(),
        trash::Error::CouldNotAccess { .. } => "You don't have permission to move this.".into(),
        trash::Error::Os { description, .. } | trash::Error::Unknown { description } => {
            format!("Your system refused: {description}")
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        trash::Error::FileSystem { source, .. } => match source.kind() {
            std::io::ErrorKind::PermissionDenied => blocked_reason(path)
                .unwrap_or_else(|| "You don't have permission to move this.".into()),
            std::io::ErrorKind::StorageFull => "The drive is too full to move this.".into(),
            _ => format!("{source}"),
        },
        other => {
            let _ = path;
            other.to_string()
        }
    }
}

fn send(path: &str) -> Result<(), trash::Error> {
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        let mut ctx = trash::TrashContext::default();
        ctx.set_delete_method(DeleteMethod::NsFileManager);
        return ctx.delete(path);
    }
    #[cfg(not(target_os = "macos"))]
    trash::delete(path)
}

pub fn run_trash(paths: Vec<String>) -> CleanupResult {
    let mut out = CleanupResult { can_undo: !cfg!(target_os = "macos"), ..Default::default() };
    for path in outermost(paths) {
        if !exists(&path) {
            out.gone.push(path);
            continue;
        }
        let queued = lookup(&path);
        let name = queued.as_ref().map(|q| q.name.clone()).unwrap_or_else(|| name_of(&path));
        if let Some(error) = blocked_reason(&path) {
            out.failed.push(Failed { path, name, error });
            continue;
        }
        let size = queued.map(|q| q.size).unwrap_or_else(|| measure(Path::new(&path)).size);
        match send(&path) {
            Ok(()) => {
                out.moved_bytes += size;
                out.moved.push(Moved { path, name, size });
            }
            Err(e) => {
                let error = explain(e, &path);
                out.failed.push(Failed { path, name, error });
            }
        }
    }
    out
}

#[tauri::command]
pub async fn trash_paths(paths: Vec<String>) -> Result<CleanupResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = run_trash(paths);
        let mut done: Vec<String> = out.moved.iter().map(|m| m.path.clone()).collect();
        done.extend(out.gone.iter().cloned());
        forget(&done);
        out
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn trash_preflight(paths: Vec<String>) -> Vec<Blocked> {
    paths
        .into_iter()
        .filter_map(|path| {
            if !exists(&path) {
                return Some(Blocked { path, reason: "This is already gone.".into(), erasable: false });
            }
            let reason = blocked_reason(&path)?;
            let erasable = erase::refusal(Path::new(&path)).is_none();
            Some(Blocked { path, reason, erasable })
        })
        .collect()
}

#[cfg(any(target_os = "linux", windows))]
pub fn run_restore(paths: &[String]) -> Result<usize, String> {
    let mut found: std::collections::HashMap<String, trash::TrashItem> = Default::default();
    for item in trash::os_limited::list().map_err(|e| e.to_string())? {
        let from = platform::to_str(&item.original_path());
        if !paths.contains(&from) {
            continue;
        }
        let newer = found.get(&from).is_none_or(|f| f.time_deleted < item.time_deleted);
        if newer {
            found.insert(from, item);
        }
    }
    let count = found.len();
    if count == 0 {
        return Err(format!("None of these are in your {TRASH_NAME} any more."));
    }
    trash::os_limited::restore_all(found.into_values()).map_err(|e| match e {
        trash::Error::RestoreCollision { path, .. } => {
            format!("Something new is already at {}. Move it, then restore from your {TRASH_NAME}.", path.display())
        }
        other => format!("Couldn't put these back: {other}"),
    })?;
    Ok(count)
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn run_restore(_paths: &[String]) -> Result<usize, String> {
    Err(format!("Open the {TRASH_NAME} and choose Put Back."))
}

#[tauri::command]
pub async fn restore_paths(paths: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || run_restore(&paths))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command(async)]
pub fn open_trash() -> Result<(), String> {
    platform::open_trash()
}

#[tauri::command(async)]
pub fn open_link(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only web links can be opened here.".into());
    }
    platform::open_outside(&url)
}

#[tauri::command(async)]
pub fn open_in_explorer(path: String) -> Result<(), String> {
    platform::reveal(&path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parents_win_over_their_children() {
        let s = platform::SEP;
        let p = |t: &str| t.replace('/', &s.to_string());
        let kept = outermost(vec![p("/a/b/c"), p("/a/b"), p("/a/bb"), p("/a/b")]);
        assert_eq!(kept, vec![p("/a/b"), p("/a/bb")]);
    }

    #[test]
    fn missing_items_are_gone_not_failed() {
        let ghost = platform::to_str(&platform::home().join("zdc-no-such-file-4127"));
        let out = run_trash(vec![ghost.clone()]);
        assert_eq!(out.gone, vec![ghost]);
        assert!(out.failed.is_empty() && out.moved.is_empty());
    }
}
