use crate::kinds::Kind;
use crate::platform;
use crate::tree::{join, Arena, TreeNode, NONE};
use crate::walk;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Serialize, Clone)]
pub struct ScanLayer {
    pub name: String,
    pub size: u64,
    pub kind: Kind,
    pub is_dir: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct ScanProgress {
    pub scan_id: String,
    pub scanned_paths: u64,
    pub total_bytes: u64,
    pub current: String,
    pub layers: Vec<ScanLayer>,
    pub denied: u32,
    pub done: bool,
}

pub struct Scan {
    pub id: String,
    pub root: String,
    cancelled: AtomicBool,
    arena: OnceLock<Arena>,
}

impl Scan {
    pub fn arena(&self) -> Option<&Arena> {
        self.arena.get()
    }
}

static CURRENT: Mutex<Option<Arc<Scan>>> = Mutex::new(None);

pub fn current(scan_id: &str) -> Option<Arc<Scan>> {
    CURRENT.lock().unwrap().as_ref().filter(|s| s.id == scan_id).cloned()
}

fn replace(next: Option<Arc<Scan>>) {
    let old = std::mem::replace(&mut *CURRENT.lock().unwrap(), next);
    if let Some(old) = old {
        old.cancelled.store(true, Ordering::Relaxed);
        std::thread::spawn(move || drop(old));
    }
}

fn release(scan_id: &str) {
    if current(scan_id).is_some() {
        replace(None);
    }
}

#[tauri::command(async)]
pub fn scan_path(path: String, app: AppHandle) -> Result<String, String> {
    let path = platform::normalize(&path);
    let meta = std::fs::metadata(&path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => format!("There's nothing at {path}. Check the spelling, or that the drive is connected."),
        std::io::ErrorKind::PermissionDenied => format!("You don't have permission to open {path}."),
        _ => format!("{path} can't be opened: {e}"),
    })?;
    if !meta.is_dir() {
        return Err(format!("{path} is a file. Pick the folder it's in."));
    }
    std::fs::read_dir(&path).map_err(|_| format!("You don't have permission to open {path}."))?;

    let scan = Arc::new(Scan {
        id: Uuid::new_v4().to_string(),
        root: path,
        cancelled: AtomicBool::new(false),
        arena: OnceLock::new(),
    });
    replace(Some(scan.clone()));

    let id = scan.id.clone();
    std::thread::spawn(move || {
        let arena = walk::walk(&scan.root, &scan.cancelled, |tick| {
            let _ = app.emit(
                "scan://progress",
                ScanProgress {
                    scan_id: scan.id.clone(),
                    scanned_paths: tick.items,
                    total_bytes: tick.bytes,
                    current: platform::to_str(tick.at),
                    layers: tick
                        .layers
                        .into_iter()
                        .map(|l| ScanLayer { name: l.name, size: l.size, kind: l.kind, is_dir: l.is_dir })
                        .collect(),
                    denied: 0,
                    done: false,
                },
            );
        });
        let Some(arena) = arena else { return };
        let layers = arena
            .sorted_children(0)
            .into_iter()
            .take(14)
            .map(|c| {
                let n = arena.node(c);
                ScanLayer { name: n.name.to_string(), size: n.size, kind: n.kind, is_dir: n.is_dir }
            })
            .collect();
        let done = ScanProgress {
            scan_id: scan.id.clone(),
            scanned_paths: arena.nodes.len() as u64 - 1,
            total_bytes: arena.node(0).size,
            current: scan.root.clone(),
            layers,
            denied: arena.denied,
            done: true,
        };
        let _ = scan.arena.set(arena);
        if !scan.cancelled.load(Ordering::Relaxed) {
            let _ = app.emit("scan://progress", done);
        }
    });

    Ok(id)
}

#[tauri::command]
pub fn cancel_scan(scan_id: String) {
    release(&scan_id);
}

#[tauri::command]
pub fn release_scan(scan_id: String) {
    release(&scan_id);
}

#[tauri::command(async)]
pub fn get_scan_tree(scan_id: String) -> Option<TreeNode> {
    let scan = current(&scan_id)?;
    let arena = scan.arena()?;
    Some(arena.export(0, arena.root.clone(), 0))
}

#[tauri::command(async)]
pub fn get_subtree(scan_id: String, path: String, depth: Option<usize>) -> Option<TreeNode> {
    let scan = current(&scan_id)?;
    let arena = scan.arena()?;
    let idx = arena.find(&path)?;
    Some(arena.export(idx, path, depth.unwrap_or(1).min(6)))
}

#[tauri::command(async)]
pub fn get_map(scan_id: String, path: String, depth: usize, budget: usize) -> Option<TreeNode> {
    let scan = current(&scan_id)?;
    let arena = scan.arena()?;
    let idx = arena.find(&path)?;
    Some(arena.export_map(idx, path, depth.clamp(1, 12), budget.clamp(50, 6000)))
}

#[tauri::command(async)]
pub fn get_crumbs(scan_id: String, path: String) -> Vec<TreeNode> {
    let Some(scan) = current(&scan_id) else { return Vec::new() };
    let Some(arena) = scan.arena() else { return Vec::new() };
    let mut out = vec![arena.export(0, arena.root.clone(), 0)];
    let Some(rest) = path.strip_prefix(arena.root.as_str()) else { return out };
    let mut at = 0;
    let mut full = arena.root.clone();
    for part in rest.split(platform::SEP).filter(|p| !p.is_empty()) {
        let Some(next) = arena.child_named(at, part) else { break };
        if !arena.node(next).is_dir {
            break;
        }
        full = join(&full, part);
        out.push(arena.export(next, full.clone(), 0));
        at = next;
    }
    out
}

#[tauri::command(async)]
pub fn get_top_files(scan_id: String, path: String, limit: usize) -> Vec<TreeNode> {
    let Some(scan) = current(&scan_id) else { return Vec::new() };
    let Some(arena) = scan.arena() else { return Vec::new() };
    let Some(from) = arena.find(&path) else { return Vec::new() };
    let mut heap: BinaryHeap<Reverse<(u64, u32)>> = BinaryHeap::with_capacity(limit + 1);
    arena.walk(from, |i| {
        let n = arena.node(i);
        if n.is_dir || n.size == 0 || n.parent == NONE {
            return;
        }
        heap.push(Reverse((n.size, i)));
        if heap.len() > limit {
            heap.pop();
        }
    });
    let mut top: Vec<(u64, u32)> = heap.into_iter().map(|r| r.0).collect();
    top.sort_by(|a, b| b.cmp(a));
    top.into_iter().map(|(_, i)| arena.export(i, arena.path_of(i), 0)).collect()
}
