use dirs;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct QueueItem {
    pub path: String,
    pub size: u64,
    pub name: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct Queue {
    pub items: Vec<QueueItem>,
    pub total_bytes: u64,
}

pub static QUEUE: Lazy<Mutex<HashMap<String, QueueItem>>> =
    Lazy::new(|| Mutex::new(load_queue_from_disk()));

fn queue_file_path() -> PathBuf {
    let base = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ZDriveClean");
    fs::create_dir_all(&base).ok();
    base.join("queue.json")
}

fn load_queue_from_disk() -> HashMap<String, QueueItem> {
    let path = queue_file_path();
    fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn persist_queue(map: &HashMap<String, QueueItem>) {
    let path = queue_file_path();
    if let Ok(json) = serde_json::to_string_pretty(map) {
        fs::write(path, json).ok();
    }
}

#[tauri::command]
pub fn mark(path: String, size: u64, name: String) {
    let item = QueueItem { path: path.clone(), size, name };
    let mut q = QUEUE.lock().unwrap();
    q.insert(path, item);
    persist_queue(&q);
}

#[tauri::command]
pub fn unmark(path: String) {
    let mut q = QUEUE.lock().unwrap();
    q.remove(&path);
    persist_queue(&q);
}

#[tauri::command]
pub fn get_queue() -> Queue {
    let q = QUEUE.lock().unwrap();
    let items: Vec<QueueItem> = q.values().cloned().collect();
    let total_bytes = items.iter().map(|i| i.size).sum();
    Queue { items, total_bytes }
}

#[tauri::command]
pub fn is_marked(path: String) -> bool {
    let q = QUEUE.lock().unwrap();
    q.contains_key(&path)
}
