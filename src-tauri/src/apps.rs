use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledApp {
    pub name: String,
    pub version: String,
    pub size: u64,
    pub source: String,
    pub path: Option<String>,
}

#[tauri::command]
pub async fn list_installed_apps() -> Vec<InstalledApp> {
    tokio::task::spawn_blocking(|| {
        let mut apps = Vec::new();
        apps.extend(list_flatpak());
        apps.extend(list_snap());
        apps.extend(list_dpkg());
        apps.extend(list_rpm());
        apps.extend(list_pacman());
        apps.extend(list_appimages());
        apps.sort_by(|a, b| b.size.cmp(&a.size));
        apps
    })
    .await
    .unwrap_or_default()
}

fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else { return 0 };
    let mut total = 0u64;
    for entry in entries.filter_map(|e| e.ok()) {
        let p = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_dir() {
                total += dir_size(&p);
            } else {
                total += meta.len();
            }
        }
    }
    total
}

fn list_flatpak() -> Vec<InstalledApp> {
    if let Ok(out) = Command::new("flatpak")
        .args(["list", "--app", "--columns=application,version,size"])
        .output()
    {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            let apps: Vec<InstalledApp> = text
                .lines()
                .filter_map(|line| {
                    let parts: Vec<&str> = line.split('\t').collect();
                    if parts.len() < 2 { return None; }
                    let name = parts[0].trim().to_string();
                    if name.is_empty() { return None; }
                    let version = parts.get(1).unwrap_or(&"").trim().to_string();
                    let size = parts.get(2).map(|s| parse_human_size(s.trim())).unwrap_or(0);
                    Some(InstalledApp { name, version, size, source: "flatpak".into(), path: None })
                })
                .collect();
            if !apps.is_empty() { return apps; }
        }
    }


    let home = std::env::var("HOME").unwrap_or_default();
    let scan_dirs = [
        "/var/lib/flatpak/app".to_string(),
        format!("{}/.local/share/flatpak/app", home),
    ];
    let mut apps = Vec::new();
    for dir in &scan_dirs {
        let p = Path::new(dir);
        if !p.exists() { continue; }
        let Ok(entries) = std::fs::read_dir(p) else { continue };
        for entry in entries.filter_map(|e| e.ok()) {
            let name = entry.file_name().to_string_lossy().to_string();
            let path = entry.path().to_string_lossy().to_string();
            let size = dir_size(&entry.path());
            apps.push(InstalledApp {
                name, version: "".into(), size,
                source: "flatpak".into(), path: Some(path),
            });
        }
    }
    apps
}

fn list_snap() -> Vec<InstalledApp> {
    let Ok(out) = Command::new("snap").args(["list"]).output() else { return Vec::new() };
    if !out.status.success() { return Vec::new(); }
    let skip_names = ["snapd", "core", "core18", "core20", "core22", "bare"];
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .skip(1)
        .filter_map(|line| {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() < 2 { return None; }
            let name = cols[0].to_string();
            if skip_names.contains(&name.as_str()) { return None; }
            let version = cols[1].to_string();
            let snap_path = format!("/snap/{}", name);
            let size = dir_size(Path::new(&snap_path));
            Some(InstalledApp {
                name, version, size,
                source: "snap".into(),
                path: Some(snap_path),
            })
        })
        .collect()
}

fn list_dpkg() -> Vec<InstalledApp> {
    let Ok(out) = Command::new("dpkg-query")
        .args(["-W", "-f=${Package}\t${Version}\t${Installed-Size}\n"])
        .output()
    else { return Vec::new() };
    if !out.status.success() { return Vec::new(); }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.split('\t').collect();
            if parts.len() < 3 { return None; }
            let size_kb: u64 = parts[2].trim().parse().unwrap_or(0);
            if size_kb == 0 { return None; }
            Some(InstalledApp {
                name: parts[0].to_string(),
                version: parts[1].to_string(),
                size: size_kb * 1024,
                source: "dpkg".into(),
                path: None,
            })
        })
        .collect()
}

fn list_rpm() -> Vec<InstalledApp> {
    let Ok(out) = Command::new("rpm")
        .args(["-qa", "--queryformat", "%{NAME}\t%{VERSION}\t%{SIZE}\n"])
        .output()
    else { return Vec::new() };
    if !out.status.success() { return Vec::new(); }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.split('\t').collect();
            if parts.len() < 3 { return None; }
            let size: u64 = parts[2].trim().parse().unwrap_or(0);
            Some(InstalledApp {
                name: parts[0].to_string(),
                version: parts[1].to_string(),
                size,
                source: "rpm".into(),
                path: None,
            })
        })
        .collect()
}

fn list_pacman() -> Vec<InstalledApp> {

    if let Ok(out) = Command::new("expac").args(["-Q", "%n\t%v\t%m"]).output() {
        if out.status.success() {
            return String::from_utf8_lossy(&out.stdout)
                .lines()
                .filter_map(|line| {
                    let parts: Vec<&str> = line.split('\t').collect();
                    if parts.len() < 3 { return None; }
                    let size: u64 = parts[2].trim().parse().unwrap_or(0);
                    Some(InstalledApp {
                        name: parts[0].to_string(),
                        version: parts[1].to_string(),
                        size,
                        source: "pacman".into(),
                        path: None,
                    })
                })
                .collect();
        }
    }

    let Ok(out) = Command::new("pacman").args(["-Qi"]).output() else { return Vec::new() };
    if !out.status.success() { return Vec::new(); }
    parse_pacman_qi(&String::from_utf8_lossy(&out.stdout))
}

fn parse_pacman_qi(output: &str) -> Vec<InstalledApp> {
    let mut apps = Vec::new();
    let mut name = String::new();
    let mut version = String::new();
    let mut size: u64 = 0;

    for line in output.lines() {
        if let Some((field, value)) = line.split_once(':') {
            match field.trim() {
                "Name"           => name = value.trim().to_string(),
                "Version"        => version = value.trim().to_string(),
                "Installed Size" => size = parse_pacman_size(value.trim()),
                _ => {}
            }
        } else if line.trim().is_empty() && !name.is_empty() {
            apps.push(InstalledApp {
                name: name.clone(), version: version.clone(), size,
                source: "pacman".into(), path: None,
            });
            name.clear(); version.clear(); size = 0;
        }
    }
    if !name.is_empty() {
        apps.push(InstalledApp { name, version, size, source: "pacman".into(), path: None });
    }
    apps
}

fn parse_pacman_size(s: &str) -> u64 {
    if let Some((num, unit)) = s.split_once(' ') {
        let n: f64 = num.parse().unwrap_or(0.0);
        return match unit {
            "B"   => n as u64,
            "KiB" => (n * 1024.0) as u64,
            "MiB" => (n * 1024.0 * 1024.0) as u64,
            "GiB" => (n * 1024.0 * 1024.0 * 1024.0) as u64,
            _ => n as u64,
        };
    }
    0
}

fn list_appimages() -> Vec<InstalledApp> {
    let home = std::env::var("HOME").unwrap_or_default();
    let scan_dirs = [
        format!("{}/Applications", home),
        format!("{}/Downloads", home),
        "/opt".to_string(),
        "/usr/local/bin".to_string(),
    ];
    let mut apps = Vec::new();
    for dir in &scan_dirs {
        let p = Path::new(dir);
        if !p.exists() { continue; }
        let Ok(entries) = std::fs::read_dir(p) else { continue };
        for entry in entries.filter_map(|e| e.ok()) {
            let fname = entry.file_name().to_string_lossy().to_string();
            if !fname.to_lowercase().ends_with(".appimage") { continue; }
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let display = fname
                .trim_end_matches(".AppImage")
                .trim_end_matches(".appimage")
                .to_string();
            apps.push(InstalledApp {
                name: display,
                version: "".into(),
                size,
                source: "appimage".into(),
                path: Some(entry.path().to_string_lossy().to_string()),
            });
        }
    }
    apps
}

fn parse_human_size(s: &str) -> u64 {
    if let Some((num, unit)) = s.split_once(' ') {
        let n: f64 = num.parse().unwrap_or(0.0);
        return match unit.to_uppercase().as_str() {
            "B"          => n as u64,
            "KB" | "KIB" => (n * 1024.0) as u64,
            "MB" | "MIB" => (n * 1024.0 * 1024.0) as u64,
            "GB" | "GIB" => (n * 1024.0 * 1024.0 * 1024.0) as u64,
            _ => n as u64,
        };
    }
    0
}
