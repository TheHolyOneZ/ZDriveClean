use crate::queue::get_queue;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Serialize, Deserialize)]
pub struct CleanupResult {
    pub deleted: Vec<String>,
    pub failed: Vec<FailedItem>,
    pub reclaimed_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FailedItem {
    pub path: String,
    pub error: String,
}

#[tauri::command]
pub fn execute_cleanup() -> CleanupResult {
    let queue = get_queue();
    let mut deleted = Vec::new();
    let mut failed = Vec::new();
    let mut reclaimed_bytes: u64 = 0;

    for item in &queue.items {
        match trash::delete(&item.path) {
            Ok(_) => {
                deleted.push(item.path.clone());
                reclaimed_bytes += item.size;
            }
            Err(e) => {
                failed.push(FailedItem {
                    path: item.path.clone(),
                    error: e.to_string(),
                });
            }
        }
    }


    {
        let mut q = crate::queue::QUEUE.lock().unwrap();
        for path in &deleted {
            q.remove(path);
        }
        let path = dirs::data_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join("ZDriveClean")
            .join("queue.json");
        if let Ok(json) = serde_json::to_string_pretty(&*q) {
            std::fs::write(path, json).ok();
        }
    }

    CleanupResult {
        deleted,
        failed,
        reclaimed_bytes,
    }
}


#[tauri::command]
pub async fn trash_paths(paths: Vec<String>) -> CleanupResult {
    tokio::task::spawn_blocking(move || {
        let mut deleted = Vec::new();
        let mut failed = Vec::new();
        let mut reclaimed_bytes: u64 = 0;

        for path in &paths {
            let size = {
                let q = crate::queue::QUEUE.lock().unwrap();
                q.get(path).map(|i| i.size)
                    .unwrap_or_else(|| std::fs::metadata(path).map(|m| m.len()).unwrap_or(0))
            };
            match trash::delete(path) {
                Ok(_) => {
                    deleted.push(path.clone());
                    reclaimed_bytes += size;
                }
                Err(e) => {
                    failed.push(FailedItem { path: path.clone(), error: e.to_string() });
                }
            }
        }

        {
            let mut q = crate::queue::QUEUE.lock().unwrap();
            for p in &deleted { q.remove(p); }
            let file = dirs::data_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("ZDriveClean")
                .join("queue.json");
            if let Ok(json) = serde_json::to_string_pretty(&*q) {
                std::fs::write(file, json).ok();
            }
        }

        CleanupResult { deleted, failed, reclaimed_bytes }
    })
    .await
    .unwrap_or_else(|_| CleanupResult { deleted: vec![], failed: vec![], reclaimed_bytes: 0 })
}
