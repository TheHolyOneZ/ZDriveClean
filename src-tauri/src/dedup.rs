use crate::platform;
use crate::scanner::current;
use crate::tree::{join, Arena};
use rayon::prelude::*;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;

#[derive(Debug, Serialize, Clone)]
pub struct DupGroup {
    pub hash: String,
    pub size: u64,
    pub keep: String,
    pub copies: Vec<String>,
    pub reclaimable_bytes: u64,
}

const HEAD: usize = 16 * 1024;
const SKIP: &[&str] = &["node_modules", ".git", "target", "__pycache__", "site-packages", "$Recycle.Bin", "Windows", "Program Files", "Program Files (x86)", "ProgramData"];

#[tauri::command]
pub async fn find_duplicates(scan_id: String, path: String) -> Result<Vec<DupGroup>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let scan = current(&scan_id).ok_or("This scan is closed. Scan the folder again.")?;
        let arena = scan.arena().ok_or("The scan is still running.")?;
        Ok(run(arena, &path))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn gather(arena: &Arena, dir: u32, path: &str, out: &mut HashMap<u64, Vec<u32>>) {
    if platform::home_trash().is_some_and(|t| platform::to_str(&t) == path) {
        return;
    }
    for c in arena.children(dir) {
        let n = arena.node(c);
        if n.is_dir {
            if !SKIP.contains(&&*n.name) {
                gather(arena, c, &join(path, &n.name), out);
            }
        } else if n.size > 0 {
            out.entry(n.size).or_default().push(c);
        }
    }
}

#[cfg(unix)]
fn inode(path: &str) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    std::fs::symlink_metadata(path).ok().map(|m| (m.dev(), m.ino()))
}

#[cfg(not(unix))]
fn inode(_path: &str) -> Option<(u64, u64)> {
    None
}

pub fn run(arena: &Arena, path: &str) -> Vec<DupGroup> {
    let Some(from) = arena.find(path) else { return Vec::new() };
    let mut by_size = HashMap::new();
    gather(arena, from, path, &mut by_size);
    let candidates: Vec<(u64, Vec<u32>)> = by_size.into_iter().filter(|(_, v)| v.len() > 1).collect();

    let threads = std::thread::available_parallelism().map(|n| n.get().saturating_sub(1).clamp(1, 4)).unwrap_or(2);
    let Ok(pool) = rayon::ThreadPoolBuilder::new().num_threads(threads).build() else { return Vec::new() };
    let mut groups: Vec<DupGroup> = pool.install(|| {
        candidates
            .par_iter()
            .flat_map_iter(|(size, nodes)| {
                let mut seen = HashSet::new();
                let mut heads: HashMap<String, Vec<(u32, String)>> = HashMap::new();
                for i in nodes {
                    let p = arena.path_of(*i);
                    if inode(&p).is_some_and(|id| !seen.insert(id)) {
                        continue;
                    }
                    if let Some(h) = hash(&p, Some(HEAD)) {
                        heads.entry(h).or_default().push((*i, p));
                    }
                }
                let mut full: HashMap<String, Vec<(u32, String)>> = HashMap::new();
                for (h, list) in heads.into_iter().filter(|(_, l)| l.len() > 1) {
                    if *size as usize <= HEAD {
                        full.entry(h).or_default().extend(list);
                        continue;
                    }
                    for (i, p) in list {
                        if let Some(h) = hash(&p, None) {
                            full.entry(h).or_default().push((i, p));
                        }
                    }
                }
                full.into_iter()
                    .filter(|(_, l)| l.len() > 1)
                    .map(|(hash, mut list)| {
                        list.sort_by_key(|(i, p)| (p.contains("Downloads"), arena.node(*i).modified, p.len()));
                        let mut paths = list.into_iter().map(|(_, p)| p);
                        let keep = paths.next().unwrap_or_default();
                        let copies: Vec<String> = paths.collect();
                        DupGroup { hash, size: *size, keep, reclaimable_bytes: *size * copies.len() as u64, copies }
                    })
                    .collect::<Vec<_>>()
            })
            .collect()
    });
    groups.sort_by(|a, b| b.reclaimable_bytes.cmp(&a.reclaimable_bytes));
    groups.truncate(100);
    groups
}

fn hash(path: &str, limit: Option<usize>) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if crate::walk::is_online_only(&meta) {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = vec![0u8; 128 * 1024];
    let mut left = limit.unwrap_or(usize::MAX);
    while left > 0 {
        let want = left.min(buf.len());
        let n = file.read(&mut buf[..want]).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        left -= n;
    }
    Some(hasher.finalize().to_hex().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::tests::{fixture, scan};

    #[test]
    fn groups_identical_files_and_keeps_one() {
        let f = fixture(&[
            ("a/one.bin", 40_000),
            ("Downloads/two.bin", 40_000),
            ("node_modules/three.bin", 40_000),
            ("a/other.bin", 39_000),
        ]);
        #[cfg(unix)]
        std::fs::hard_link(f.path().join("a/one.bin"), f.path().join("a/linked.bin")).unwrap();
        let arena = scan(f.path());
        let groups = run(&arena, &arena.root);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].copies.len(), 1);
        assert!(groups[0].copies[0].contains("Downloads"));
        assert_eq!(groups[0].reclaimable_bytes, 40_000);
    }
}
