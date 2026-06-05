use crate::tree::TreeNode;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;
use walkdir::WalkDir;

pub type ScanId = String;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScanProgress {
    pub scan_id: String,
    pub scanned_paths: u64,
    pub total_bytes: u64,
    pub done: bool,
}

#[derive(Clone)]
struct ChildEntry {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    modified: Option<u64>,
}

struct ScanState {

    children_map: Option<HashMap<String, Vec<ChildEntry>>>,

    dir_sizes: HashMap<String, u64>,
    root_path: String,
    total_scanned: u64,
    done: bool,
    cancelled: bool,
}

static SCANS: Lazy<Mutex<HashMap<ScanId, Arc<Mutex<ScanState>>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));


fn normalize_path(path: &str) -> String {
    let expanded = if path == "~" {
        dirs::home_dir()
            .map(|h| h.to_string_lossy().to_string())
            .unwrap_or_else(|| path.to_string())
    } else if let Some(rest) = path.strip_prefix("~/") {
        dirs::home_dir()
            .map(|h| h.join(rest).to_string_lossy().to_string())
            .unwrap_or_else(|| path.to_string())
    } else {
        path.to_string()
    };

    let trimmed = expanded.trim_end_matches('/');
    if trimmed.is_empty() { "/".to_string() } else { trimmed.to_string() }
}


fn device_of(path: &str) -> u64 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        std::fs::metadata(path).map(|m| m.dev()).unwrap_or(0)
    }
    #[cfg(not(unix))]
    { let _ = path; 0 }
}

fn entry_dev(e: &walkdir::DirEntry) -> u64 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        e.metadata().map(|m| m.dev()).unwrap_or(0)
    }
    #[cfg(not(unix))]
    { let _ = e; 0 }
}


#[tauri::command]
pub fn open_in_explorer(path: String) {
    let p = std::path::Path::new(&path);
    let target = if p.is_file() {
        p.parent().map(|d| d.to_string_lossy().to_string()).unwrap_or(path)
    } else {
        path
    };
    let _ = std::process::Command::new("xdg-open").arg(&target).spawn();
}

#[tauri::command]
pub fn scan_path(path: String, app: AppHandle) -> Result<ScanId, String> {
    let path = normalize_path(&path);
    let meta = std::fs::metadata(&path)
        .map_err(|e| format!("Cannot access \"{}\": {}", path, e))?;
    if !meta.is_dir() {
        return Err(format!("\"{}\" is not a directory", path));
    }
    let scan_id = Uuid::new_v4().to_string();
    let state = Arc::new(Mutex::new(ScanState {
        children_map: None,
        dir_sizes: HashMap::new(),
        root_path: path.clone(),
        total_scanned: 0,
        done: false,
        cancelled: false,
    }));

    SCANS.lock().unwrap().insert(scan_id.clone(), state.clone());

    let id = scan_id.clone();
    std::thread::spawn(move || {
        let (map, scanned) = walk_collect(&path, &id, &state, &app);


        let dir_sizes = compute_dir_sizes(&path, &map);
        let root_bytes = *dir_sizes.get(&path).unwrap_or(&0);


        {
            let mut s = state.lock().unwrap();
            s.children_map = Some(map);
            s.dir_sizes = dir_sizes;
            s.total_scanned = scanned;
            s.done = true;
        }


        let _ = app.emit(
            "scan://progress",
            ScanProgress { scan_id: id, scanned_paths: scanned, total_bytes: root_bytes, done: true },
        );
    });

    Ok(scan_id)
}


#[tauri::command]
pub fn get_scan_tree(scan_id: String) -> Option<TreeNode> {
    let scans = SCANS.lock().unwrap();
    let s = scans.get(&scan_id)?;
    let g = s.lock().unwrap();
    if !g.done { return None; }
    let map = g.children_map.as_ref()?;
    Some(build_limited(&g.root_path, map, &g.dir_sizes, 0, 1))
}


#[tauri::command]
pub fn get_subtree(scan_id: String, path: String, depth: Option<usize>) -> Option<TreeNode> {
    let max_depth = depth.unwrap_or(4);
    let scans = SCANS.lock().unwrap();
    let s = scans.get(&scan_id)?;
    let g = s.lock().unwrap();
    let map = g.children_map.as_ref()?;
    Some(build_limited(&path, map, &g.dir_sizes, 0, max_depth))
}


#[tauri::command]
pub fn get_top_files(scan_id: String, path: String, limit: usize) -> Vec<TreeNode> {
    let scans = SCANS.lock().unwrap();
    let s = match scans.get(&scan_id) { Some(x) => x, None => return vec![] };
    let g = s.lock().unwrap();
    let map = match g.children_map.as_ref() { Some(m) => m, None => return vec![] };

    let mut files: Vec<&ChildEntry> = Vec::new();
    collect_files_rec(&path, map, &mut files);
    files.sort_by(|a, b| b.size.cmp(&a.size));
    files.truncate(limit);

    files.iter()
        .map(|f| TreeNode::new_file(f.name.clone(), f.path.clone(), f.size, f.modified))
        .collect()
}

#[tauri::command]
pub fn cancel_scan(scan_id: String) {
    if let Some(s) = SCANS.lock().unwrap().get(&scan_id) {
        s.lock().unwrap().cancelled = true;
    }
}


fn walk_collect(
    root: &str,
    scan_id: &str,
    state: &Arc<Mutex<ScanState>>,
    app: &AppHandle,
) -> (HashMap<String, Vec<ChildEntry>>, u64) {
    let dev = device_of(root);
    let mut children_map: HashMap<String, Vec<ChildEntry>> = HashMap::new();
    let mut scanned: u64 = 0;
    let mut total_bytes: u64 = 0;

    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(move |e| {
            if e.depth() == 0 { return true; }
            if dev == 0 { return true; }
            #[cfg(unix)]
            { use std::os::unix::fs::MetadataExt; return e.metadata().map(|m| m.dev() == dev).unwrap_or(true); }
            #[cfg(not(unix))]
            true
        });

    for result in walker {
        if state.lock().unwrap().cancelled { break; }

        let entry = match result { Ok(e) => e, Err(_) => continue };
        if entry.depth() == 0 { continue; }


        #[cfg(unix)]
        if dev != 0 && entry_dev(&entry) != dev { continue; }

        let path = entry.path();
        let path_str = path.to_string_lossy().to_string();
        let parent_str = path.parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();
        let name = entry.file_name().to_string_lossy().to_string();
        let is_dir = entry.file_type().is_dir();
        let meta = entry.metadata().ok();
        let size = if is_dir { 0 } else { meta.as_ref().map(|m| m.len()).unwrap_or(0) };
        let modified = meta.as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs());

        if !is_dir { total_bytes += size; }
        scanned += 1;

        children_map.entry(parent_str).or_default().push(ChildEntry {
            name, path: path_str, is_dir, size, modified,
        });

        if scanned % 500 == 0 {
            let _ = app.emit("scan://progress", ScanProgress {
                scan_id: scan_id.to_string(),
                scanned_paths: scanned,
                total_bytes,
                done: false,
            });
        }
    }

    (children_map, scanned)
}


fn compute_dir_sizes(root: &str, map: &HashMap<String, Vec<ChildEntry>>) -> HashMap<String, u64> {
    let mut sizes = HashMap::new();
    compute_size_rec(root, map, &mut sizes);
    sizes
}

fn compute_size_rec(
    path: &str,
    map: &HashMap<String, Vec<ChildEntry>>,
    sizes: &mut HashMap<String, u64>,
) -> u64 {
    let empty = vec![];
    let total: u64 = map.get(path).unwrap_or(&empty).iter().map(|c| {
        if c.is_dir { compute_size_rec(&c.path, map, sizes) } else { c.size }
    }).sum();
    sizes.insert(path.to_string(), total);
    total
}


fn build_limited(
    path: &str,
    map: &HashMap<String, Vec<ChildEntry>>,
    sizes: &HashMap<String, u64>,
    depth: usize,
    max_depth: usize,
) -> TreeNode {
    let empty = vec![];
    let infos = map.get(path).unwrap_or(&empty);

    let mut children: Vec<TreeNode> = infos.iter().map(|info| {
        if info.is_dir {
            if depth < max_depth {
                build_limited(&info.path, map, sizes, depth + 1, max_depth)
            } else {

                TreeNode {
                    name: info.name.clone(),
                    path: info.path.clone(),
                    size: *sizes.get(&info.path).unwrap_or(&0),
                    is_dir: true,
                    child_count: map.get(&info.path).map(|c| c.len()).unwrap_or(0),
                    children: vec![],
                    modified: info.modified,
                }
            }
        } else {
            TreeNode::new_file(info.name.clone(), info.path.clone(), info.size, info.modified)
        }
    }).collect();

    children.sort_by(|a, b| b.size.cmp(&a.size));

    let size = *sizes.get(path).unwrap_or(&0);
    let name = Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string());

    TreeNode {
        name,
        path: path.to_string(),
        size,
        is_dir: true,
        child_count: infos.len(),
        children,
        modified: None,
    }
}


static EMPTY_CHILDREN: std::sync::LazyLock<Vec<ChildEntry>> =
    std::sync::LazyLock::new(Vec::new);

fn collect_files_rec<'a>(
    path: &str,
    map: &'a HashMap<String, Vec<ChildEntry>>,
    out: &mut Vec<&'a ChildEntry>,
) {
    for child in map.get(path).unwrap_or(&EMPTY_CHILDREN) {
        if child.is_dir {
            collect_files_rec(&child.path, map, out);
        } else {
            out.push(child);
        }
    }
}


pub fn collect_files_for_dedup(scan_id: &str, root_path: &str) -> Vec<(String, u64)> {
    let s = {
        let scans = SCANS.lock().unwrap();
        match scans.get(scan_id) {
            Some(x) => x.clone(),
            None => return vec![],
        }
    };
    let g = s.lock().unwrap();
    let map = match g.children_map.as_ref() {
        Some(m) => m,
        None => return vec![],
    };
    let mut files = Vec::new();
    collect_owned_files_rec(root_path, map, &mut files);
    files
}

fn collect_owned_files_rec(
    path: &str,
    map: &HashMap<String, Vec<ChildEntry>>,
    out: &mut Vec<(String, u64)>,
) {
    for child in map.get(path).unwrap_or(&EMPTY_CHILDREN) {
        if child.is_dir {
            collect_owned_files_rec(&child.path, map, out);
        } else {
            out.push((child.path.clone(), child.size));
        }
    }
}


pub fn find_artifact_dirs(scan_id: &str, root_path: &str, names: &[&str]) -> Vec<(String, String, u64)> {
    let s = {
        let scans = SCANS.lock().unwrap();
        match scans.get(scan_id) {
            Some(x) => x.clone(),
            None => return vec![],
        }
    };
    let g = s.lock().unwrap();
    let map = match g.children_map.as_ref() {
        Some(m) => m,
        None => return vec![],
    };
    let sizes = &g.dir_sizes;
    let mut result = Vec::new();
    find_artifact_dirs_rec(root_path, map, sizes, names, &mut result);
    result
}

fn find_artifact_dirs_rec(
    path: &str,
    map: &HashMap<String, Vec<ChildEntry>>,
    sizes: &HashMap<String, u64>,
    names: &[&str],
    out: &mut Vec<(String, String, u64)>,
) {
    for child in map.get(path).unwrap_or(&EMPTY_CHILDREN) {
        if !child.is_dir {
            continue;
        }
        if names.contains(&child.name.as_str()) {
            let size = *sizes.get(&child.path).unwrap_or(&0);
            out.push((child.path.clone(), child.name.clone(), size));

        } else {
            find_artifact_dirs_rec(&child.path, map, sizes, names, out);
        }
    }
}
