use crate::cleanup::{name_of, outermost, CleanupResult, Failed, Moved};
use crate::platform::{self, protected_reason};
use crate::queue::{forget, lookup};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;

pub fn refusal(path: &Path) -> Option<String> {
    if let Some(reason) = protected_reason(&platform::to_str(path)) {
        return Some(reason);
    }
    #[cfg(unix)]
    if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
        if let Ok(real) = parent.canonicalize() {
            if let Some(reason) = protected_reason(&platform::to_str(&real.join(name))) {
                return Some(reason);
            }
        }
    }
    if let Some(parent) = path.parent() {
        if !platform::can_write(parent) {
            return Some(format!("You don't have permission to change {}.", parent.display()));
        }
    }
    #[cfg(target_os = "linux")]
    if platform::mounts().iter().any(|m| m.at == path) {
        return Some("This is the top of a mounted drive.".into());
    }
    None
}

#[cfg(unix)]
fn other_drive_inside(path: &Path) -> io::Result<Option<String>> {
    use std::os::unix::fs::MetadataExt;
    let home = fs::symlink_metadata(path)?.dev();
    let mut open = vec![path.to_path_buf()];
    while let Some(dir) = open.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == ErrorKind::PermissionDenied => continue,
            Err(e) => return Err(e),
        };
        for entry in entries {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let at = entry.path();
            if fs::symlink_metadata(&at)?.dev() != home {
                return Ok(Some(platform::to_str(&at)));
            }
            open.push(at);
        }
    }
    Ok(None)
}

#[cfg(not(unix))]
fn other_drive_inside(_path: &Path) -> io::Result<Option<String>> {
    Ok(None)
}

#[cfg(unix)]
fn unlock(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let mut open = vec![path.to_path_buf()];
    while let Some(dir) = open.pop() {
        let Ok(meta) = fs::symlink_metadata(&dir) else { continue };
        let mode = meta.permissions().mode();
        if platform::owned_by_me(&meta) && mode & 0o700 != 0o700 {
            fs::set_permissions(&dir, fs::Permissions::from_mode(mode | 0o700)).ok();
        }
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        open.extend(entries.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()));
    }
}

#[cfg(not(unix))]
fn unlock(_path: &Path) {}

fn remove(path: &Path) -> io::Result<()> {
    let kind = fs::symlink_metadata(path)?.file_type();
    if kind.is_dir() {
        return match fs::remove_dir_all(path) {
            Err(e) if e.kind() == ErrorKind::PermissionDenied => {
                unlock(path);
                fs::remove_dir_all(path)
            }
            done => done,
        };
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTypeExt;
        if kind.is_symlink_dir() {
            return fs::remove_dir(path);
        }
    }
    fs::remove_file(path)
}

fn explain(e: &io::Error) -> String {
    match e.kind() {
        ErrorKind::PermissionDenied => "You don't have permission to delete everything in here.".into(),
        ErrorKind::ReadOnlyFilesystem => "This drive is read-only.".into(),
        ErrorKind::ResourceBusy => "Another program is using this.".into(),
        ErrorKind::DirectoryNotEmpty => "Another program kept adding files while this was deleted.".into(),
        _ => format!("Your system refused: {e}"),
    }
}

pub fn erase(path: &Path) -> Result<(), String> {
    if let Some(reason) = refusal(path) {
        return Err(reason);
    }
    let is_dir = fs::symlink_metadata(path).map_err(|e| explain(&e))?.is_dir();
    if is_dir {
        if let Some(at) = other_drive_inside(path).map_err(|e| explain(&e))? {
            return Err(format!("Another drive or subvolume is inside this, at {at}. Nothing was deleted."));
        }
    }
    match remove(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound && fs::symlink_metadata(path).is_err() => Ok(()),
        Err(e) if is_dir => Err(format!("{} Part of it may already be gone.", explain(&e))),
        Err(e) => Err(explain(&e)),
    }
}

fn run_erase(paths: Vec<String>) -> CleanupResult {
    let mut out = CleanupResult::default();
    for path in outermost(paths) {
        let at = Path::new(&path);
        if fs::symlink_metadata(at).is_err_and(|e| e.kind() == ErrorKind::NotFound) {
            out.gone.push(path);
            continue;
        }
        let Some(item) = lookup(&path) else {
            let name = name_of(&path);
            out.failed.push(Failed { path, name, error: "Flag this before you delete it.".into() });
            continue;
        };
        match erase(at) {
            Ok(()) => {
                out.moved_bytes += item.size;
                out.moved.push(Moved { path, name: item.name, size: item.size });
            }
            Err(error) => out.failed.push(Failed { path, name: item.name, error }),
        }
    }
    out
}

#[tauri::command]
pub async fn delete_paths(paths: Vec<String>) -> Result<CleanupResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = run_erase(paths);
        let mut done: Vec<String> = out.moved.iter().map(|m| m.path.clone()).collect();
        done.extend(out.gone.iter().cloned());
        forget(&done);
        out
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn room() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("zdc-erase-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn deletes_files_and_whole_folders() {
        let room = room();
        let folder = room.join("old");
        fs::create_dir_all(folder.join("a/b")).unwrap();
        fs::write(folder.join("a/b/one.txt"), "1").unwrap();
        fs::write(room.join("two.txt"), "2").unwrap();
        fs::write(room.join("stays.txt"), "3").unwrap();
        assert_eq!(erase(&folder), Ok(()));
        assert_eq!(erase(&room.join("two.txt")), Ok(()));
        assert!(!folder.exists() && !room.join("two.txt").exists());
        assert!(room.join("stays.txt").exists());
        fs::remove_dir_all(&room).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_goes_but_its_target_stays() {
        let room = room();
        let kept = room.join("kept");
        fs::create_dir_all(&kept).unwrap();
        fs::write(kept.join("photo.raw"), "x").unwrap();
        let folder = room.join("folder");
        fs::create_dir_all(&folder).unwrap();
        std::os::unix::fs::symlink(&kept, folder.join("link")).unwrap();
        std::os::unix::fs::symlink(&kept, room.join("direct")).unwrap();
        assert_eq!(erase(&folder), Ok(()));
        assert_eq!(erase(&room.join("direct")), Ok(()));
        assert!(!room.join("direct").exists());
        assert!(kept.join("photo.raw").exists());
        fs::remove_dir_all(&room).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn read_only_folders_of_mine_can_go() {
        use std::os::unix::fs::PermissionsExt;
        let room = room();
        let folder = room.join("modcache");
        fs::create_dir_all(folder.join("pkg")).unwrap();
        fs::write(folder.join("pkg/go.mod"), "x").unwrap();
        fs::set_permissions(folder.join("pkg"), fs::Permissions::from_mode(0o555)).unwrap();
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o555)).unwrap();
        assert_eq!(erase(&folder), Ok(()));
        assert!(!folder.exists());
        fs::remove_dir_all(&room).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn protected_folders_stay_even_through_a_link() {
        assert!(refusal(Path::new("/")).is_some());
        assert!(refusal(Path::new("/etc/hosts")).is_some());
        assert!(refusal(&platform::home()).is_some());
        let room = room();
        std::os::unix::fs::symlink("/etc", room.join("way")).unwrap();
        assert!(refusal(&room.join("way/hosts")).is_some());
        assert!(refusal(&room.join("way")).is_none());
        fs::remove_dir_all(&room).unwrap();
    }

    #[test]
    fn only_flagged_items_can_be_deleted() {
        let room = room();
        let file = room.join("not-flagged.txt");
        fs::write(&file, "x").unwrap();
        let out = run_erase(vec![platform::to_str(&file)]);
        assert_eq!(out.failed.len(), 1);
        assert!(out.moved.is_empty() && file.exists());
        fs::remove_dir_all(&room).unwrap();
    }
}
