use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Read;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DupGroup {
    pub hash: String,
    pub size: u64,
    pub paths: Vec<String>,
    pub reclaimable_bytes: u64,
}

#[tauri::command]
pub async fn find_duplicates(scan_id: String, path: String) -> Vec<DupGroup> {
    tokio::task::spawn_blocking(move || run_find_duplicates(&scan_id, &path))
        .await
        .unwrap_or_default()
}

fn run_find_duplicates(scan_id: &str, path: &str) -> Vec<DupGroup> {

    let pairs = crate::scanner::collect_files_for_dedup(scan_id, path);
    let pairs = if pairs.is_empty() { walk_files(path) } else { pairs };


    let mut size_map: HashMap<u64, Vec<String>> = HashMap::new();
    for (file_path, size) in pairs {
        if size == 0 { continue; }
        size_map.entry(size).or_default().push(file_path);
    }

    let candidates: Vec<(u64, Vec<String>)> = size_map
        .into_iter()
        .filter(|(_, paths)| paths.len() > 1)
        .collect();


    let n_threads = std::thread::available_parallelism()
        .map(|n| n.get().saturating_sub(1).max(1).min(4))
        .unwrap_or(2);

    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(n_threads)
        .build()
        .expect("rayon pool");

    let groups: Vec<DupGroup> = pool.install(|| {
        use rayon::prelude::*;
        candidates
            .par_iter()
            .flat_map(|(size, paths)| {
                let mut hash_map: HashMap<String, Vec<String>> = HashMap::new();
                for p in paths {
                    if let Some(h) = hash_file(p) {
                        hash_map.entry(h).or_default().push(p.clone());
                    }
                }
                hash_map
                    .into_iter()
                    .filter(|(_, ps)| ps.len() > 1)
                    .map(|(hash, ps)| DupGroup {
                        hash,
                        size: *size,
                        reclaimable_bytes: *size * (ps.len() as u64 - 1),
                        paths: ps,
                    })
                    .collect::<Vec<_>>()
            })
            .collect()
    });

    let mut result = groups;
    result.sort_by(|a, b| b.reclaimable_bytes.cmp(&a.reclaimable_bytes));
    result.truncate(100);
    result
}

fn walk_files(path: &str) -> Vec<(String, u64)> {
    let mut out = Vec::new();
    for entry in jwalk::WalkDir::new(path).skip_hidden(false) {
        let entry = match entry {
            Ok(e) if !e.file_type().is_dir() => e,
            _ => continue,
        };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        out.push((entry.path().to_string_lossy().to_string(), size));
    }
    out
}

fn hash_file(path: &str) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 { break; }
        hasher.update(&buf[..n]);
    }
    Some(hasher.finalize().to_hex().to_string())
}
