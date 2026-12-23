use crate::platform::{is_inside, protected_reason};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct QueueItem {
    pub path: String,
    pub size: u64,
    pub name: String,
}

#[derive(Debug, Serialize, Clone, Default)]
pub struct Queue {
    pub items: Vec<QueueItem>,
    pub total_bytes: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct Refused {
    pub path: String,
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct Marked {
    pub queue: Queue,
    pub refused: Vec<Refused>,
}

type Items = BTreeMap<String, QueueItem>;

static QUEUE: LazyLock<Mutex<Items>> = LazyLock::new(|| Mutex::new(load()));

fn file() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from(".")).join("ZDriveClean");
    fs::create_dir_all(&base).ok();
    base.join("queue.json")
}

fn load() -> Items {
    let saved: Items = fs::read_to_string(file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let mut items = Items::new();
    for item in saved.into_values() {
        add(&mut items, item);
    }
    items
}

fn persist(items: &Items) {
    if let Ok(json) = serde_json::to_string_pretty(items) {
        fs::write(file(), json).ok();
    }
}

fn add(items: &mut Items, item: QueueItem) {
    if items.keys().any(|p| is_inside(&item.path, p)) {
        return;
    }
    items.retain(|p, _| !is_inside(p, &item.path));
    items.insert(item.path.clone(), item);
}

fn snapshot(items: &Items) -> Queue {
    let list: Vec<QueueItem> = items.values().cloned().collect();
    Queue { total_bytes: list.iter().map(|i| i.size).sum(), items: list }
}

#[tauri::command(async)]
pub fn mark(items: Vec<QueueItem>) -> Marked {
    let mut q = QUEUE.lock().unwrap();
    let mut refused = Vec::new();
    for item in items {
        match protected_reason(&item.path) {
            Some(reason) => refused.push(Refused { path: item.path, name: item.name, reason }),
            None => add(&mut q, item),
        }
    }
    persist(&q);
    Marked { queue: snapshot(&q), refused }
}

#[tauri::command(async)]
pub fn unmark(paths: Vec<String>) -> Queue {
    let mut q = QUEUE.lock().unwrap();
    for p in &paths {
        q.remove(p);
    }
    persist(&q);
    snapshot(&q)
}

#[tauri::command(async)]
pub fn get_queue() -> Queue {
    snapshot(&QUEUE.lock().unwrap())
}

pub fn lookup(path: &str) -> Option<QueueItem> {
    QUEUE.lock().unwrap().get(path).cloned()
}

pub fn forget(paths: &[String]) {
    let mut q = QUEUE.lock().unwrap();
    for p in paths {
        q.remove(p);
    }
    persist(&q);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::SEP;

    fn item(path: &str, size: u64) -> QueueItem {
        let path = path.replace('/', &SEP.to_string());
        QueueItem { name: path.clone(), path, size }
    }

    #[test]
    fn a_folder_and_a_file_inside_count_once() {
        let mut q = Items::new();
        add(&mut q, item("/h/.cache/pip", 10));
        add(&mut q, item("/h/.cache/yarn", 20));
        add(&mut q, item("/h/.cachet", 5));
        add(&mut q, item("/h/.cache", 100));
        assert_eq!(snapshot(&q).total_bytes, 105);
        add(&mut q, item("/h/.cache/pip", 10));
        assert_eq!(snapshot(&q).total_bytes, 105);
        assert_eq!(q.len(), 2);
    }
}
