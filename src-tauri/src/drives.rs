use crate::platform;
use serde::Serialize;
use std::collections::HashMap;
use sysinfo::{DiskKind, Disks};

#[derive(Debug, Serialize, Clone)]
pub struct Drive {
    pub name: String,
    pub label: String,
    pub mount: String,
    pub fs: String,
    pub medium: Option<&'static str>,
    pub removable: bool,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
}

const VIRTUAL: &[&str] = &[
    "tmpfs", "devtmpfs", "ramfs", "squashfs", "overlay", "efivarfs", "autofs", "proc", "sysfs", "nsfs",
    "fuse.portal", "fuse.snapfuse", "iso9660", "devfs", "nullfs",
];

fn is_hidden(fs: &str, mount: &str) -> bool {
    VIRTUAL.contains(&fs)
        || fs.to_lowercase().ends_with(".appimage")
        || mount.rsplit('/').next().is_some_and(|last| last.starts_with(".mount_"))
        || mount.starts_with("/System/Volumes")
        || mount.starts_with("/snap/")
}

fn label(mount: &str, name: &str) -> String {
    if cfg!(target_os = "linux") {
        return match mount {
            "/" => "System".into(),
            "/home" => "Home".into(),
            "/boot" | "/boot/efi" | "/efi" => "Boot".into(),
            other => {
                let last = other.rsplit('/').next().unwrap_or(other);
                let serial = last.len() >= 8 && last.chars().all(|c| c.is_ascii_hexdigit() || c == '-') && last.contains(|c: char| c.is_ascii_digit());
                if serial { "Unnamed drive".into() } else { last.to_string() }
            }
        };
    }
    if !name.is_empty() {
        return name.to_string();
    }
    if cfg!(windows) { "Local Disk".into() } else { mount.to_string() }
}

#[tauri::command(async)]
pub fn list_drives() -> Vec<Drive> {
    let disks = Disks::new_with_refreshed_list();
    let mut by_device: HashMap<String, Drive> = HashMap::new();
    for d in disks.iter() {
        let fs = d.file_system().to_string_lossy().to_string();
        let mount = platform::to_str(d.mount_point());
        let total = d.total_space();
        if total == 0 || is_hidden(&fs, &mount) {
            continue;
        }
        let name = d.name().to_string_lossy().to_string();
        let available = d.available_space();
        let drive = Drive {
            label: label(&mount, &name),
            medium: match d.kind() {
                DiskKind::SSD => Some("SSD"),
                DiskKind::HDD => Some("Hard disk"),
                DiskKind::Unknown(_) => None,
            },
            removable: d.is_removable(),
            total_bytes: total,
            available_bytes: available,
            used_bytes: total.saturating_sub(available),
            fs,
            mount: mount.clone(),
            name: name.clone(),
        };
        let key = if cfg!(target_os = "linux") && name.starts_with("/dev/") { name } else { mount };
        match by_device.get(&key) {
            Some(kept) if kept.mount.len() <= drive.mount.len() => {}
            _ => {
                by_device.insert(key, drive);
            }
        }
    }
    let mut out: Vec<Drive> = by_device.into_values().collect();
    let home = platform::to_str(&platform::home());
    out.sort_by_key(|d| (!home.starts_with(&d.mount), std::cmp::Reverse(d.total_bytes)));
    out
}

#[derive(Debug, Serialize)]
pub struct Place {
    pub label: &'static str,
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct AppInfo {
    pub version: &'static str,
    pub os: &'static str,
    pub home: String,
    pub sep: char,
    pub trash_name: &'static str,
    pub can_undo: bool,
    pub places: Vec<Place>,
}

#[tauri::command(async)]
pub fn app_info() -> AppInfo {
    let places = [
        ("Home folder", dirs::home_dir()),
        ("Downloads", dirs::download_dir()),
        ("Documents", dirs::document_dir()),
        ("Videos", dirs::video_dir()),
        ("Pictures", dirs::picture_dir()),
    ]
    .into_iter()
    .filter_map(|(label, p)| p.filter(|p| p.is_dir()).map(|p| Place { label, path: platform::to_str(&p) }))
    .collect();
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        os: platform::os(),
        home: platform::to_str(&platform::home()),
        sep: platform::SEP,
        trash_name: platform::TRASH_NAME,
        can_undo: !cfg!(target_os = "macos"),
        places,
    }
}

#[tauri::command(async)]
pub fn complete_path(text: String) -> Vec<String> {
    let typed = text.trim();
    if typed.is_empty() {
        return Vec::new();
    }
    let ends_open = typed.ends_with('/') || typed.ends_with(platform::SEP);
    let full = platform::normalize(typed);
    let path = std::path::Path::new(&full);
    let (dir, stem) = if ends_open || path.parent().is_none() {
        (path.to_path_buf(), String::new())
    } else {
        let stem = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        (path.parent().unwrap_or(path).to_path_buf(), stem)
    };
    let Ok(reader) = std::fs::read_dir(&dir) else { return Vec::new() };
    let mut out: Vec<String> = reader
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_lowercase();
            name.starts_with(&stem) && (stem.starts_with('.') || !name.starts_with('.'))
        })
        .map(|e| platform::to_str(&e.path()))
        .collect();
    out.sort_by_key(|p| p.to_lowercase());
    out.truncate(8);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn running_appimages_are_not_drives() {
        assert!(is_hidden("fuse.ZDriveClean_2.0.0_amd64.AppImage", "/tmp/.mount_ZDriveAbCdEf"));
        assert!(is_hidden("fuse.app.AppImage", "/var/tmp/app"));
        assert!(is_hidden("fuse", "/tmp/.mount_orreryXyZ"));
        assert!(!is_hidden("btrfs", "/"));
        assert!(!is_hidden("fuseblk", "/run/media/sam/Games"));
        assert!(!is_hidden("ntfs3", "/mnt/AppImages"));
    }
}
