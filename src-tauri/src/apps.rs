use crate::platform::{self, quiet_command};
use crate::walk::measure;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Default)]
pub struct InstalledApp {
    pub id: String,
    pub name: String,
    pub detail: String,
    pub version: String,
    pub size: u64,
    pub source: &'static str,
    pub path: Option<String>,
    pub trashable: bool,
    pub uninstall: Option<String>,
}

#[tauri::command]
pub async fn list_installed_apps() -> Vec<InstalledApp> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut apps = Vec::new();
        if cfg!(target_os = "linux") {
            apps.extend(list_flatpak());
            apps.extend(list_snap());
            apps.extend(list_dpkg());
            apps.extend(list_rpm());
            apps.extend(list_pacman());
            apps.extend(list_appimages());
        }
        if cfg!(target_os = "macos") {
            apps.extend(list_bundles());
        }
        if cfg!(not(windows)) {
            apps.extend(list_brew());
        }
        #[cfg(windows)]
        apps.extend(list_registry());
        apps.sort_by(|a, b| b.size.cmp(&a.size).then_with(|| a.name.cmp(&b.name)));
        apps
    })
    .await
    .unwrap_or_default()
}

fn output(program: &str, args: &[&str]) -> Option<String> {
    let out = quiet_command(program).args(args).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn has(program: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(program).is_file()))
}

fn list_flatpak() -> Vec<InstalledApp> {
    let Some(text) = output("flatpak", &["list", "--app", "--columns=application,name,version,size"]) else {
        return flatpak_folders();
    };
    parse_flatpak(&text)
}

fn parse_flatpak(text: &str) -> Vec<InstalledApp> {
    text.lines()
        .filter_map(|line| {
            let mut cols = line.split('\t').map(str::trim);
            let app = cols.next().filter(|a| !a.is_empty())?.to_string();
            let name = cols.next().filter(|n| !n.is_empty()).unwrap_or(&app).to_string();
            let version = cols.next().unwrap_or("").to_string();
            let size = cols.next().map(parse_glib_size).unwrap_or(0);
            Some(InstalledApp {
                id: format!("flatpak:{app}"),
                name,
                version,
                size,
                source: "flatpak",
                uninstall: Some(format!("flatpak uninstall {app}")),
                detail: app,
                ..Default::default()
            })
        })
        .collect()
}

fn flatpak_folders() -> Vec<InstalledApp> {
    let dirs = [PathBuf::from("/var/lib/flatpak/app"), platform::home().join(".local/share/flatpak/app")];
    dirs.iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|r| r.flatten())
        .map(|e| {
            let app = e.file_name().to_string_lossy().to_string();
            InstalledApp {
                id: format!("flatpak:{}", platform::to_str(&e.path())),
                name: app.clone(),
                size: measure(&e.path()).size,
                source: "flatpak",
                path: Some(platform::to_str(&e.path())),
                uninstall: Some(format!("flatpak uninstall {app}")),
                ..Default::default()
            }
        })
        .collect()
}

fn list_snap() -> Vec<InstalledApp> {
    let Some(text) = output("snap", &["list"]) else { return Vec::new() };
    text.lines()
        .skip(1)
        .filter_map(|line| {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() < 3 {
                return None;
            }
            let (name, version, rev) = (cols[0], cols[1], cols[2]);
            if name == "snapd" || name == "bare" || name.starts_with("core") {
                return None;
            }
            let file = PathBuf::from(format!("/var/lib/snapd/snaps/{name}_{rev}.snap"));
            let size = std::fs::metadata(&file)
                .map(|m| m.len())
                .unwrap_or_else(|_| measure(Path::new(&format!("/snap/{name}/{rev}"))).size);
            Some(InstalledApp {
                id: format!("snap:{name}"),
                name: name.into(),
                version: version.into(),
                size,
                source: "snap",
                path: Some(format!("/snap/{name}")),
                uninstall: Some(format!("sudo snap remove {name}")),
                ..Default::default()
            })
        })
        .collect()
}

fn list_dpkg() -> Vec<InstalledApp> {
    let format = "-f=${Package}\t${Version}\t${Installed-Size}\t${Architecture}\n";
    let Some(text) = output("dpkg-query", &["-W", format]) else { return Vec::new() };
    text.lines()
        .filter_map(|line| {
            let c: Vec<&str> = line.split('\t').collect();
            let size: u64 = c.get(2)?.trim().parse().unwrap_or(0);
            let arch = c.get(3).copied().unwrap_or("");
            let full = if arch.is_empty() || arch == "all" { c[0].to_string() } else { format!("{}:{arch}", c[0]) };
            (size > 0).then(|| InstalledApp {
                id: format!("dpkg:{full}"),
                name: c[0].into(),
                detail: arch.into(),
                version: c[1].into(),
                size: size * 1024,
                source: "dpkg",
                uninstall: Some(format!("sudo apt remove {full}")),
                ..Default::default()
            })
        })
        .collect()
}

fn list_rpm() -> Vec<InstalledApp> {
    let Some(text) = output("rpm", &["-qa", "--queryformat", "%{NAME}\t%{VERSION}-%{RELEASE}\t%{SIZE}\t%{ARCH}\n"]) else {
        return Vec::new();
    };
    let tool = if has("dnf") {
        "sudo dnf remove"
    } else if has("zypper") {
        "sudo zypper remove"
    } else {
        "sudo rpm -e"
    };
    text.lines()
        .filter_map(|line| {
            let c: Vec<&str> = line.split('\t').collect();
            if c.len() < 4 || c[0] == "gpg-pubkey" {
                return None;
            }
            Some(InstalledApp {
                id: format!("rpm:{}-{}.{}", c[0], c[1], c[3]),
                name: c[0].into(),
                detail: c[3].into(),
                version: c[1].into(),
                size: c[2].trim().parse().unwrap_or(0),
                source: "rpm",
                uninstall: Some(format!("{tool} {}", c[0])),
                ..Default::default()
            })
        })
        .collect()
}

fn pacman_app(name: &str, version: &str, size: u64) -> InstalledApp {
    InstalledApp {
        id: format!("pacman:{name}"),
        name: name.into(),
        version: version.into(),
        size,
        source: "pacman",
        uninstall: Some(format!("sudo pacman -Rs {name}")),
        ..Default::default()
    }
}

fn list_pacman() -> Vec<InstalledApp> {
    if let Some(text) = output("expac", &["-Q", "%n\t%v\t%m"]) {
        return text
            .lines()
            .filter_map(|line| {
                let c: Vec<&str> = line.split('\t').collect();
                (c.len() >= 3).then(|| pacman_app(c[0], c[1], c[2].trim().parse().unwrap_or(0)))
            })
            .collect();
    }
    output("pacman", &["-Qi"]).map(|t| parse_pacman(&t)).unwrap_or_default()
}

fn parse_pacman(text: &str) -> Vec<InstalledApp> {
    text.split("\n\n")
        .filter_map(|block| {
            let field = |key: &str| {
                block
                    .lines()
                    .filter_map(|l| l.split_once(':'))
                    .find(|(k, _)| k.trim() == key)
                    .map(|(_, v)| v.trim())
            };
            let size = field("Installed Size").map(parse_iec_size).unwrap_or(0);
            Some(pacman_app(field("Name")?, field("Version").unwrap_or(""), size))
        })
        .collect()
}

fn list_appimages() -> Vec<InstalledApp> {
    let home = platform::home();
    let mut dirs = vec![
        home.join("Applications"),
        home.join("AppImages"),
        home.join(".local/bin"),
        PathBuf::from("/opt"),
        PathBuf::from("/usr/local/bin"),
    ];
    dirs.push(dirs::download_dir().unwrap_or_else(|| home.join("Downloads")));
    dirs.iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|r| r.flatten())
        .filter_map(|e| {
            let file = e.file_name().to_string_lossy().to_string();
            let meta = e.metadata().ok()?;
            if !file.to_lowercase().ends_with(".appimage") || !meta.is_file() {
                return None;
            }
            let path = platform::to_str(&e.path());
            Some(InstalledApp {
                id: format!("appimage:{path}"),
                name: file[..file.len() - ".appimage".len()].to_string(),
                detail: path.clone(),
                size: meta.len(),
                source: "appimage",
                path: Some(path),
                trashable: true,
                ..Default::default()
            })
        })
        .collect()
}

fn list_bundles() -> Vec<InstalledApp> {
    let dirs = [PathBuf::from("/Applications"), platform::home().join("Applications")];
    dirs.iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|r| r.flatten())
        .filter(|e| e.file_name().to_string_lossy().ends_with(".app"))
        .map(|e| {
            let path = platform::to_str(&e.path());
            let plist = platform::to_str(&e.path().join("Contents/Info.plist"));
            let version = output("plutil", &["-extract", "CFBundleShortVersionString", "raw", "-o", "-", &plist])
                .map(|v| v.trim().to_string())
                .unwrap_or_default();
            InstalledApp {
                id: format!("app:{path}"),
                name: e.file_name().to_string_lossy().trim_end_matches(".app").to_string(),
                detail: path.clone(),
                version,
                size: measure(&e.path()).size,
                source: "app",
                path: Some(path),
                trashable: true,
                ..Default::default()
            }
        })
        .collect()
}

fn list_brew() -> Vec<InstalledApp> {
    let brew = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew", "/home/linuxbrew/.linuxbrew/bin/brew"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
        .or_else(|| has("brew").then_some("brew"));
    let Some(brew) = brew else { return Vec::new() };
    let Some(cellar) = output(brew, &["--cellar"]) else { return Vec::new() };
    let Ok(reader) = std::fs::read_dir(cellar.trim()) else { return Vec::new() };
    reader
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let version = std::fs::read_dir(e.path())
                .ok()
                .and_then(|r| r.flatten().map(|v| v.file_name().to_string_lossy().to_string()).filter(|v| !v.starts_with('.')).max())
                .unwrap_or_default();
            InstalledApp {
                id: format!("brew:{name}"),
                version,
                size: measure(&e.path()).size,
                source: "brew",
                path: Some(platform::to_str(&e.path())),
                uninstall: Some(format!("brew uninstall {name}")),
                name,
                ..Default::default()
            }
        })
        .collect()
}

#[cfg(windows)]
fn list_registry() -> Vec<InstalledApp> {
    use std::collections::HashSet;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    let spots = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (hive, at) in spots {
        let Ok(root) = RegKey::predef(hive).open_subkey(at) else { continue };
        for key in root.enum_keys().flatten() {
            let Ok(app) = root.open_subkey(&key) else { continue };
            let text = |n: &str| app.get_value::<String, _>(n).unwrap_or_default().trim().to_string();
            let name = text("DisplayName");
            if name.is_empty() || app.get_value::<u32, _>("SystemComponent").unwrap_or(0) == 1 {
                continue;
            }
            let version = text("DisplayVersion");
            if !seen.insert((name.clone(), version.clone())) {
                continue;
            }
            let folder = text("InstallLocation").trim_matches('"').to_string();
            let there = !folder.is_empty() && Path::new(&folder).is_dir();
            let listed = app.get_value::<u32, _>("EstimatedSize").map(|k| k as u64 * 1024).unwrap_or(0);
            let size = if listed == 0 && there { measure(Path::new(&folder)).size } else { listed };
            out.push(InstalledApp {
                id: format!("windows:{at}\\{key}"),
                detail: text("Publisher"),
                version,
                size,
                source: "windows",
                path: there.then_some(folder),
                uninstall: Some(format!("winget uninstall --exact --name \"{name}\"")),
                name,
                ..Default::default()
            });
        }
    }
    out
}

fn split_size(text: &str) -> Option<(f64, String)> {
    let mut parts = text.split(|c: char| c.is_whitespace()).filter(|p| !p.is_empty());
    let number = parts.next()?.replace(',', ".").parse().ok()?;
    Some((number, parts.next().unwrap_or("B").to_lowercase()))
}

fn parse_glib_size(text: &str) -> u64 {
    let Some((n, unit)) = split_size(text) else { return 0 };
    let scale = match unit.as_str() {
        "kb" => 1e3,
        "mb" => 1e6,
        "gb" => 1e9,
        "tb" => 1e12,
        _ => 1.0,
    };
    (n * scale).round() as u64
}

fn parse_iec_size(text: &str) -> u64 {
    let Some((n, unit)) = split_size(text) else { return 0 };
    let scale = match unit.as_str() {
        "kib" => 1024.0,
        "mib" => 1024f64.powi(2),
        "gib" => 1024f64.powi(3),
        _ => 1.0,
    };
    (n * scale).round() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_glib_sizes_in_any_locale() {
        assert_eq!(parse_glib_size("26.4\u{a0}MB"), 26_400_000);
        assert_eq!(parse_glib_size("26,4\u{a0}MB"), 26_400_000);
        assert_eq!(parse_glib_size("1.2 GB"), 1_200_000_000);
        assert_eq!(parse_glib_size("512 bytes"), 512);
        assert_eq!(parse_glib_size(""), 0);
    }

    #[test]
    fn reads_flatpak_rows() {
        let got = parse_flatpak("org.kde.kdenlive\tKdenlive\t26.12.0\t248,9\u{a0}MB\n");
        assert_eq!((got[0].name.as_str(), got[0].size), ("Kdenlive", 248_900_000));
        assert!(!got[0].trashable);
    }

    #[test]
    fn reads_pacman_blocks() {
        let text = "Name            : zstd\nVersion         : 1.6.0-2\nURL             : https://x.y/\nInstalled Size  : 1.50 MiB\n\nName            : glibc\nVersion         : 2.42\nInstalled Size  : 10.00 KiB\n";
        let got = parse_pacman(text);
        assert_eq!(got.len(), 2);
        assert_eq!((got[0].name.as_str(), got[0].size), ("zstd", 1_572_864));
        assert_eq!(got[1].size, 10_240);
    }
}
