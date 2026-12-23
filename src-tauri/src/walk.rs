use crate::kinds::{kind_of, Kind, ALL, KIND_COUNT};
use crate::tree::{Arena, Node};
use rayon::Scope;
use std::collections::HashSet;
use std::fs::{self, Metadata};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

struct Raw {
    name: Box<str>,
    size: u64,
    modified: u32,
    kind: Kind,
    is_dir: bool,
    ticket: u32,
    link: Option<(u64, u64)>,
}

struct Batch {
    ticket: u32,
    at: PathBuf,
    entries: Vec<Raw>,
}

struct Ctx<'a> {
    cancelled: &'a AtomicBool,
    tickets: AtomicU32,
    denied: AtomicU32,
    devices: Vec<u64>,
    skip: Vec<PathBuf>,
    seen: Mutex<HashSet<(u64, u64)>>,
}

pub struct Layer {
    pub name: String,
    pub size: u64,
    pub kind: Kind,
    pub is_dir: bool,
}

pub struct Tick<'a> {
    pub items: u64,
    pub bytes: u64,
    pub at: &'a Path,
    pub layers: Vec<Layer>,
}

fn modified_secs(meta: &Metadata) -> u32 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs().min(u32::MAX as u64) as u32)
        .unwrap_or(0)
}

#[cfg(unix)]
fn identity(meta: &Metadata) -> (u64, u64) {
    use std::os::unix::fs::MetadataExt;
    (meta.dev(), meta.ino())
}

#[cfg(not(unix))]
fn identity(_meta: &Metadata) -> (u64, u64) {
    (0, 0)
}

#[cfg(unix)]
fn shared_identity(meta: &Metadata) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    (meta.nlink() > 1).then(|| (meta.dev(), meta.ino()))
}

#[cfg(not(unix))]
fn shared_identity(_meta: &Metadata) -> Option<(u64, u64)> {
    None
}

#[cfg(unix)]
pub fn real_size(meta: &Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    meta.len().min(meta.blocks() * 512)
}

#[cfg(not(unix))]
pub fn real_size(meta: &Metadata) -> u64 {
    if is_online_only(meta) { 0 } else { meta.len() }
}

#[cfg(windows)]
pub fn is_online_only(meta: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & (0x0040_0000 | 0x0000_1000) != 0
}

#[cfg(target_os = "macos")]
pub fn is_online_only(meta: &Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    meta.st_flags() & 0x4000_0000 != 0
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn is_online_only(_meta: &Metadata) -> bool {
    false
}

#[cfg(target_os = "linux")]
fn sibling_mounts(root: &Path) -> Vec<PathBuf> {
    let mounts = crate::platform::mounts();
    let Some(own) = crate::platform::mount_holding(&mounts, root) else { return Vec::new() };
    if own.fs != "btrfs" {
        return Vec::new();
    }
    mounts
        .iter()
        .filter(|m| m.fs == own.fs && m.source == own.source && m.at.starts_with(root))
        .map(|m| m.at.clone())
        .collect()
}

#[cfg(target_os = "macos")]
fn sibling_mounts(root: &Path) -> Vec<PathBuf> {
    if root == Path::new("/") {
        vec![PathBuf::from("/System/Volumes/Data")]
    } else {
        Vec::new()
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn sibling_mounts(_root: &Path) -> Vec<PathBuf> {
    Vec::new()
}

fn visit<'s>(scope: &Scope<'s>, dir: PathBuf, ticket: u32, tx: Sender<Batch>, ctx: &'s Ctx<'s>) {
    if ctx.cancelled.load(Ordering::Relaxed) {
        return;
    }
    let reader = match fs::read_dir(&dir) {
        Ok(r) => r,
        Err(_) => {
            ctx.denied.fetch_add(1, Ordering::Relaxed);
            return;
        }
    };
    let mut entries = Vec::new();
    let mut folders = Vec::new();
    for entry in reader.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let kind = meta.file_type();
        let (dev, ino) = identity(&meta);
        if !ctx.devices.is_empty() && !ctx.devices.contains(&dev) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned().into_boxed_str();
        if kind.is_dir() {
            let path = entry.path();
            if ctx.skip.contains(&path) {
                continue;
            }
            if ino != 0 && !ctx.seen.lock().unwrap().insert((dev, ino)) {
                continue;
            }
            let child = ctx.tickets.fetch_add(1, Ordering::Relaxed);
            entries.push(Raw { name, size: 0, modified: modified_secs(&meta), kind: Kind::Other, is_dir: true, ticket: child, link: None });
            folders.push((path, child));
        } else {
            let size = if kind.is_file() { real_size(&meta) } else { 0 };
            let link = if kind.is_file() { shared_identity(&meta) } else { None };
            let what = kind_of(&name);
            entries.push(Raw { name, size, modified: modified_secs(&meta), kind: what, is_dir: false, ticket: 0, link });
        }
    }
    if entries.is_empty() {
        return;
    }
    if tx.send(Batch { ticket, at: dir, entries }).is_err() {
        return;
    }
    for (path, child) in folders {
        let tx = tx.clone();
        scope.spawn(move |s| visit(s, path, child, tx, ctx));
    }
}

fn workers() -> usize {
    std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(2, 8)
}

pub fn walk<F: FnMut(Tick)>(root: &str, cancelled: &AtomicBool, mut progress: F) -> Option<Arena> {
    let base = PathBuf::from(root);
    let meta = fs::metadata(&base).ok()?;
    let siblings = sibling_mounts(&base);
    let mut devices = Vec::new();
    if cfg!(unix) {
        devices.push(identity(&meta).0);
        for at in &siblings {
            if let Ok(m) = fs::metadata(at) {
                devices.push(identity(&m).0);
            }
        }
    }
    let skip = if cfg!(target_os = "macos") && root == "/" {
        vec![PathBuf::from("/System/Volumes")]
    } else {
        Vec::new()
    };
    let ctx = Ctx {
        cancelled,
        tickets: AtomicU32::new(1),
        denied: AtomicU32::new(0),
        devices,
        skip,
        seen: Mutex::new(HashSet::from([identity(&meta)])),
    };

    let mut arena = Arena::new(root.to_string(), modified_secs(&meta));
    let mut node_of: Vec<u32> = vec![0];
    let mut top_of: Vec<u32> = vec![0];
    let mut layers: Vec<Layer> = Vec::new();
    let mut mixes: Vec<[u64; KIND_COUNT]> = Vec::new();
    let mut links: Vec<((u64, u64), u32)> = Vec::new();
    let (mut items, mut bytes) = (0u64, 0u64);
    let mut last = Instant::now();
    let mut at = base.clone();

    let pool = rayon::ThreadPoolBuilder::new().num_threads(workers()).build().ok()?;
    std::thread::scope(|threads| {
        let (tx, rx) = channel::<Batch>();
        let ctx = &ctx;
        threads.spawn(move || pool.scope(|s| visit(s, base, 0, tx, ctx)));

        loop {
            match rx.recv_timeout(Duration::from_millis(120)) {
                Ok(batch) => {
                    let ticket = batch.ticket as usize;
                    let parent = node_of[ticket];
                    let is_root = ticket == 0;
                    let first = arena.nodes.len() as u32;
                    arena.nodes[parent as usize].first_child = first;
                    arena.nodes[parent as usize].child_count = batch.entries.len() as u32;
                    items += batch.entries.len() as u64;
                    let mut sum = 0u64;
                    let mut mix = [0u64; KIND_COUNT];
                    for (i, raw) in batch.entries.into_iter().enumerate() {
                        let top = if is_root {
                            layers.push(Layer { name: raw.name.to_string(), size: raw.size, kind: raw.kind, is_dir: raw.is_dir });
                            mixes.push([0; KIND_COUNT]);
                            layers.len() as u32 - 1
                        } else {
                            top_of[ticket]
                        };
                        if raw.is_dir {
                            let t = raw.ticket as usize;
                            if node_of.len() <= t {
                                node_of.resize(t + 1, 0);
                                top_of.resize(t + 1, 0);
                            }
                            node_of[t] = first + i as u32;
                            top_of[t] = top;
                        }
                        if let Some(id) = raw.link {
                            links.push((id, first + i as u32));
                        }
                        sum += raw.size;
                        mix[raw.kind as usize] += raw.size;
                        arena.nodes.push(Node {
                            name: raw.name,
                            size: raw.size,
                            parent,
                            first_child: 0,
                            child_count: 0,
                            files: 0,
                            modified: raw.modified,
                            newest: 0,
                            kind: raw.kind,
                            is_dir: raw.is_dir,
                            shared: false,
                        });
                    }
                    bytes += sum;
                    if !is_root {
                        let top = top_of[ticket] as usize;
                        layers[top].size += sum;
                        for k in 0..KIND_COUNT {
                            mixes[top][k] += mix[k];
                        }
                    }
                    at = batch.at;
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            if last.elapsed() >= Duration::from_millis(140) {
                last = Instant::now();
                let mut order: Vec<usize> = (0..layers.len()).filter(|i| layers[*i].size > 0).collect();
                order.sort_by(|a, b| layers[*b].size.cmp(&layers[*a].size));
                order.truncate(14);
                let top = order
                    .into_iter()
                    .map(|i| {
                        let l = &layers[i];
                        let best = (0..KIND_COUNT).max_by_key(|k| mixes[i][*k]).unwrap_or(0);
                        let kind = if l.is_dir && mixes[i][best] > 0 { ALL[best] } else { l.kind };
                        Layer { name: l.name.clone(), size: l.size, kind, is_dir: l.is_dir }
                    })
                    .collect();
                progress(Tick { items, bytes, at: &at, layers: top });
            }
        }
    });

    if cancelled.load(Ordering::Relaxed) {
        return None;
    }
    arena.denied = ctx.denied.load(Ordering::Relaxed);
    arena.nodes.shrink_to_fit();
    arena.count_links_once(links);
    arena.finish();
    Some(arena)
}

pub struct Measured {
    pub size: u64,
    pub newest: u64,
}

pub fn measure(path: &Path) -> Measured {
    let Ok(meta) = fs::symlink_metadata(path) else { return Measured { size: 0, newest: 0 } };
    if !meta.is_dir() {
        let size = if meta.is_file() { real_size(&meta) } else { 0 };
        return Measured { size, newest: modified_secs(&meta) as u64 };
    }
    let Ok(reader) = fs::read_dir(path) else {
        return Measured { size: 0, newest: modified_secs(&meta) as u64 };
    };
    use rayon::prelude::*;
    let mut total = Measured { size: 0, newest: modified_secs(&meta) as u64 };
    let mut folders = Vec::new();
    for entry in reader.flatten() {
        let Ok(m) = entry.metadata() else { continue };
        if m.is_dir() {
            folders.push(entry.path());
        } else {
            total.newest = total.newest.max(modified_secs(&m) as u64);
            if m.is_file() {
                total.size += real_size(&m);
            }
        }
    }
    let inner = folders
        .par_iter()
        .map(|p| measure(p))
        .reduce(|| Measured { size: 0, newest: 0 }, |a, b| Measured { size: a.size + b.size, newest: a.newest.max(b.newest) });
    Measured { size: total.size + inner.size, newest: total.newest.max(inner.newest) }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub struct Fixture(PathBuf);

    impl Fixture {
        pub fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    pub fn fixture(files: &[(&str, usize)]) -> Fixture {
        let dir = std::env::temp_dir().join(format!("zdc-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        for (path, size) in files {
            let full = path.split('/').fold(dir.clone(), |p, part| p.join(part));
            if path.ends_with('/') {
                fs::create_dir_all(&full).unwrap();
                continue;
            }
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(&full, vec![7u8; *size]).unwrap();
        }
        Fixture(fs::canonicalize(&dir).unwrap_or(dir))
    }

    pub fn scan(path: &Path) -> Arena {
        walk(path.to_str().unwrap(), &AtomicBool::new(false), |_| {}).unwrap()
    }

    #[test]
    fn counts_every_file_once() {
        let f = fixture(&[("x/a", 10), ("x/y/b", 20), ("x/y/z/c", 30), ("empty/", 0)]);
        let arena = scan(f.path());
        assert_eq!(arena.node(0).size, 60);
        assert_eq!(arena.node(0).files, 3);
        assert_eq!(measure(f.path()).size, 60);
    }

    #[test]
    fn cancelled_walk_returns_nothing() {
        let f = fixture(&[("x/a", 10)]);
        assert!(walk(f.path().to_str().unwrap(), &AtomicBool::new(true), |_| {}).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn hard_links_and_holes_are_not_counted_as_space() {
        let f = fixture(&[("b/copy/x", 1), ("a/store/one", 50_000)]);
        fs::hard_link(f.path().join("a/store/one"), f.path().join("b/copy/two")).unwrap();
        let hole = fs::File::create(f.path().join("b/disk.img")).unwrap();
        hole.set_len(5_000_000_000).unwrap();
        for _ in 0..4 {
            let arena = scan(f.path());
            assert_eq!(arena.node(0).size, 50_001);
            let two = arena.find(f.path().join("b/copy/two").to_str().unwrap()).unwrap();
            assert!(arena.node(two).shared && arena.node(two).size == 0);
        }
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_links() {
        let f = fixture(&[("real/a", 100)]);
        std::os::unix::fs::symlink(f.path().join("real"), f.path().join("link")).unwrap();
        assert_eq!(scan(f.path()).node(0).size, 100);
    }
}
