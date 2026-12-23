use crate::dev::{projects, size_of};
use crate::platform::{self, days_ago, is_inside, owned_by_me, protected_reason};
use crate::scanner::{current, Scan};
use crate::tree::Arena;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Clone)]
pub struct SuggestionCategory {
    pub id: &'static str,
    pub label: String,
    pub description: String,
    pub safety: &'static str,
    pub items: Vec<SuggestionItem>,
    pub total_bytes: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct SuggestionItem {
    pub path: String,
    pub name: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub picked: bool,
}

#[tauri::command]
pub async fn suggest_cleanups(scan_id: String) -> Result<Vec<SuggestionCategory>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let scan = current(&scan_id).ok_or("This scan is closed. Scan the folder again.")?;
        Ok(run(&scan))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn category(
    id: &'static str,
    label: &str,
    description: &str,
    safety: &'static str,
    mut items: Vec<SuggestionItem>,
) -> Option<SuggestionCategory> {
    if items.is_empty() {
        return None;
    }
    items.sort_by(|a, b| b.size.cmp(&a.size));
    Some(SuggestionCategory {
        id,
        label: label.into(),
        description: description.into(),
        safety,
        total_bytes: items.iter().map(|i| i.size).sum(),
        items,
    })
}

fn run(scan: &Scan) -> Vec<SuggestionCategory> {
    let mut out = Vec::new();
    let where_caches = if cfg!(target_os = "macos") {
        "~/Library/Caches"
    } else if cfg!(windows) {
        "your browsers' cache folders"
    } else {
        "~/.cache"
    };
    out.extend(category(
        "caches",
        "Browser and app caches",
        &format!("Everything in {where_caches}. Apps rebuild these as you use them. Large downloads, like models and packages, start unticked because they're slow to fetch again."),
        "safe",
        caches(scan),
    ));
    out.extend(category(
        "temp",
        "Old temporary files",
        "Your own files in the system's temp folders, untouched for more than a day. A program that's still open may want one back.",
        "review",
        temp_files(scan),
    ));
    let (installers, archives) = downloads();
    out.extend(category(
        "installers",
        "Old installers in Downloads",
        "Installer files older than 30 days. The apps they installed stay.",
        "review",
        installers,
    ));
    out.extend(category(
        "archives",
        "Old archives in Downloads",
        "Zip and tar files older than 30 days. Some may be your only backup.",
        "review",
        archives,
    ));

    let Some(arena) = scan.arena() else { return out };
    let mut safe = Vec::new();
    let mut review = Vec::new();
    for p in projects(arena) {
        for a in p.artifacts {
            if a.size < 1024 * 1024 {
                continue;
            }
            let item = SuggestionItem {
                name: format!("{}/{}", p.name, a.name.replace('\\', "/")),
                note: Some(a.back.to_string()),
                picked: a.safety == "safe",
                path: a.path,
                size: a.size,
            };
            if a.safety == "safe" { safe.push(item) } else { review.push(item) }
        }
    }
    out.extend(category(
        "dev_artifacts",
        "Packages and build caches",
        "Dependency folders and build caches that sit next to a project file. Your tools recreate them.",
        "safe",
        safe,
    ));
    out.extend(category(
        "dev_builds",
        "Build output and environments",
        "Folders like build, dist and virtual environments inside a project. Usually recreated by a build, but check for anything you put there yourself.",
        "review",
        review,
    ));
    out.extend(category(
        "old_large",
        "Large files, not modified in a year",
        "Files over 100 MB whose contents haven't changed in over a year. You may still open them.",
        "review",
        large_old(arena),
    ));
    out.extend(trash_size(arena));
    out
}

const SLOW: &[&str] = &[
    "huggingface", "torch", "whisper", "ollama", "ms-playwright", "uv", "pip", "pypoetry", "yarn", "electron",
    "cypress", "deno", "bazel", "sccache", "ccache", "cargo-xwin", "homebrew", "cocoapods", "go-build", "paru", "yay",
];

fn caches(scan: &Scan) -> Vec<SuggestionItem> {
    let home = platform::home();
    let mut paths: Vec<PathBuf> = Vec::new();
    let each_child = |dir: PathBuf, paths: &mut Vec<PathBuf>| {
        if let Ok(reader) = fs::read_dir(dir) {
            paths.extend(reader.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()));
        }
    };
    if cfg!(windows) {
        if let Some(local) = dirs::data_local_dir() {
            for user_data in ["Google\\Chrome\\User Data", "Microsoft\\Edge\\User Data", "BraveSoftware\\Brave-Browser\\User Data", "Vivaldi\\User Data", "Chromium\\User Data"] {
                for profile in ["Default", "Profile 1", "Profile 2", "Profile 3"] {
                    for part in ["Cache", "Code Cache", "GPUCache"] {
                        paths.push(local.join(user_data).join(profile).join(part));
                    }
                }
            }
            if let Ok(reader) = fs::read_dir(local.join("Mozilla\\Firefox\\Profiles")) {
                paths.extend(reader.flatten().map(|e| e.path().join("cache2")));
            }
            paths.push(local.join("Spotify\\Storage"));
        }
        if let Some(roaming) = dirs::config_dir() {
            for app in ["discord", "Slack", "Code", "Microsoft\\Teams"] {
                for part in ["Cache", "Code Cache", "GPUCache", "CachedData"] {
                    paths.push(roaming.join(app).join(part));
                }
            }
        }
    } else {
        each_child(dirs::cache_dir().unwrap_or_else(|| home.join(".cache")), &mut paths);
        if cfg!(target_os = "macos") {
            each_child(home.join(".cache"), &mut paths);
        } else {
            for app in ["google-chrome/Default", "chromium/Default", "BraveSoftware/Brave-Browser/Default", "discord", "Slack", "Code", "vesktop"] {
                for part in ["Cache", "Code Cache", "GPUCache", "CachedData"] {
                    paths.push(home.join(".config").join(app).join(part));
                }
            }
        }
    }
    let mut items: Vec<SuggestionItem> = paths
        .into_iter()
        .filter(|p| p.is_dir())
        .filter_map(|p| {
            let (size, _) = size_of(Some(scan), &p);
            if size < 64 * 1024 {
                return None;
            }
            let own = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let slow = SLOW.contains(&own.to_lowercase().as_str());
            let name = if matches!(own.as_str(), "Cache" | "Code Cache" | "GPUCache" | "CachedData" | "cache2" | "Storage") {
                let app = p
                    .ancestors()
                    .skip(1)
                    .filter_map(|a| a.file_name())
                    .map(|n| n.to_string_lossy().to_string())
                    .find(|n| !matches!(n.as_str(), "Default" | "User Data") && !n.starts_with("Profile "))
                    .unwrap_or_default();
                format!("{app}/{own}")
            } else {
                own
            };
            Some(SuggestionItem {
                path: platform::to_str(&p),
                name,
                size,
                note: slow.then(|| "Slow to fetch again".to_string()),
                picked: !slow,
            })
        })
        .collect();
    items.sort_by(|a, b| a.path.len().cmp(&b.path.len()));
    let mut kept: Vec<SuggestionItem> = Vec::new();
    for item in items {
        if !kept.iter().any(|k| k.path == item.path || is_inside(&item.path, &k.path)) {
            kept.push(item);
        }
    }
    kept
}

fn temp_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![std::env::temp_dir()];
    if cfg!(target_os = "linux") {
        dirs = vec![PathBuf::from("/tmp"), PathBuf::from("/var/tmp")];
    } else if cfg!(target_os = "macos") {
        dirs.push(PathBuf::from("/private/tmp"));
    }
    dirs
}

fn temp_files(scan: &Scan) -> Vec<SuggestionItem> {
    temp_dirs().iter().flat_map(|d| temp_items(scan_size(scan), d, days_ago(1))).collect()
}

fn scan_size(scan: &Scan) -> impl Fn(&Path) -> (u64, u64) + '_ {
    move |p| size_of(Some(scan), p)
}

const MIN_TEMP: u64 = 100_000;

fn temp_items(size: impl Fn(&Path) -> (u64, u64), dir: &Path, cutoff: u64) -> Vec<SuggestionItem> {
    let Ok(reader) = fs::read_dir(dir) else { return Vec::new() };
    reader
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let kind = meta.file_type();
            if !(kind.is_file() || kind.is_dir()) || !owned_by_me(&meta) {
                return None;
            }
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with(".Trash") {
                return None;
            }
            let (bytes, newest) = size(&e.path());
            (bytes >= MIN_TEMP && newest < cutoff).then(|| SuggestionItem {
                path: platform::to_str(&e.path()),
                name,
                size: bytes,
                note: None,
                picked: false,
            })
        })
        .collect()
}

fn downloads() -> (Vec<SuggestionItem>, Vec<SuggestionItem>) {
    let Some(dir) = dirs::download_dir() else { return Default::default() };
    download_items(&dir, days_ago(30))
}

fn download_items(dir: &Path, cutoff: u64) -> (Vec<SuggestionItem>, Vec<SuggestionItem>) {
    let mut installers = Vec::new();
    let mut archives = Vec::new();
    let Ok(reader) = fs::read_dir(dir) else { return (installers, archives) };
    for e in reader.flatten() {
        let Ok(meta) = e.metadata() else { continue };
        if !meta.is_file() || meta.len() == 0 {
            continue;
        }
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(u64::MAX);
        if modified >= cutoff {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_string();
        let ext = crate::kinds::extension(&name).unwrap_or("").to_lowercase();
        let runs_itself = ext == "appimage";
        let installer = match ext.as_str() {
            "deb" | "rpm" | "flatpakref" | "appimage" => cfg!(target_os = "linux"),
            "dmg" | "pkg" => cfg!(target_os = "macos"),
            "exe" | "msi" | "msix" => cfg!(windows),
            _ => false,
        };
        let archive = matches!(ext.as_str(), "zip" | "gz" | "tgz" | "xz" | "txz" | "zst" | "bz2" | "7z" | "rar" | "tar");
        let item = SuggestionItem {
            path: platform::to_str(&e.path()),
            size: meta.len(),
            note: runs_itself.then(|| "This is the app itself, not only its installer".to_string()),
            picked: false,
            name,
        };
        if installer {
            installers.push(item);
        } else if archive {
            archives.push(item);
        }
    }
    (installers, archives)
}

fn large_old(arena: &Arena) -> Vec<SuggestionItem> {
    let cutoff = days_ago(365) as u32;
    let mut hits: Vec<u32> = (1..arena.nodes.len() as u32)
        .filter(|i| {
            let n = arena.node(*i);
            !n.is_dir && n.size >= 100_000_000 && n.modified > 0 && n.modified < cutoff
        })
        .collect();
    hits.sort_by_key(|i| std::cmp::Reverse(arena.node(*i).size));
    hits.into_iter()
        .map(|i| (i, arena.path_of(i)))
        .filter(|(_, p)| protected_reason(p).is_none())
        .take(50)
        .map(|(i, path)| SuggestionItem {
            name: arena.node(i).name.to_string(),
            size: arena.node(i).size,
            path,
            note: None,
            picked: false,
        })
        .collect()
}

fn trash_size(arena: &Arena) -> Option<SuggestionCategory> {
    let path = platform::home_trash()?;
    let idx = arena.find(&platform::to_str(&path))?;
    let size = arena.node(idx).size;
    (size > 1_000_000).then(|| SuggestionCategory {
        id: "trash",
        label: "Already in your Trash".into(),
        description: "Moving files to the Trash doesn't free space until you empty it.".into(),
        safety: "review",
        items: Vec::new(),
        total_bytes: size,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::{measure, tests::fixture};

    fn sized(p: &Path) -> (u64, u64) {
        let m = measure(p);
        (m.size, m.newest)
    }

    #[test]
    fn temp_only_offers_old_files_never_the_folder_itself() {
        let f = fixture(&[("mine/a", 150_000), ("b.log", 200_000), ("tiny", 9), ("empty/", 0)]);
        assert!(temp_items(sized, f.path(), days_ago(1)).is_empty());
        let later = platform::now() + 60;
        let mut got: Vec<String> = temp_items(sized, f.path(), later).into_iter().map(|i| i.name).collect();
        got.sort();
        assert_eq!(got, ["b.log", "mine"]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn archives_are_not_installers() {
        let f = fixture(&[("a.deb", 1), ("App.AppImage", 1), ("photos.zip", 1), ("backup.tar.gz", 1), ("notes.txt", 1)]);
        let (installers, archives) = download_items(f.path(), platform::now() + 60);
        assert_eq!(installers.len(), 2);
        assert!(installers.iter().find(|i| i.name == "App.AppImage").unwrap().note.is_some());
        assert_eq!(archives.len(), 2);
        assert!(installers.iter().chain(&archives).all(|i| !i.picked));
        assert!(download_items(f.path(), days_ago(30)).0.is_empty());
    }
}
