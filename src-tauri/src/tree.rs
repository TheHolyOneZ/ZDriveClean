use crate::kinds::{Kind, ALL, KIND_COUNT};
use crate::platform::SEP;
use crate::versions;
use serde::Serialize;
use std::collections::{BinaryHeap, HashSet};
use std::path::Path;

pub const NONE: u32 = u32::MAX;

pub struct Node {
    pub name: Box<str>,
    pub size: u64,
    pub parent: u32,
    pub first_child: u32,
    pub child_count: u32,
    pub files: u32,
    pub modified: u32,
    pub newest: u32,
    pub kind: Kind,
    pub is_dir: bool,
    pub shared: bool,
}

pub struct Arena {
    pub root: String,
    pub nodes: Vec<Node>,
    pub denied: u32,
}

#[derive(Debug, Serialize, Clone)]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub child_count: usize,
    pub files: u32,
    pub kind: Kind,
    pub children: Vec<TreeNode>,
    pub modified: Option<u64>,
    pub newest: Option<u64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub rest: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub shared: bool,
    #[serde(skip_serializing_if = "none_newer")]
    pub behind: u32,
}

fn none_newer(n: &u32) -> bool {
    *n == 0
}

fn stamp(secs: u32) -> Option<u64> {
    (secs > 0).then_some(secs as u64)
}

impl Arena {
    pub fn new(root: String, modified: u32) -> Self {
        let name: Box<str> = Path::new(&root)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| root.clone())
            .into_boxed_str();
        Arena {
            root,
            nodes: vec![Node {
                name,
                size: 0,
                parent: NONE,
                first_child: 0,
                child_count: 0,
                files: 0,
                modified,
                newest: 0,
                kind: Kind::Other,
                is_dir: true,
                shared: false,
            }],
            denied: 0,
        }
    }

    pub fn count_links_once(&mut self, mut links: Vec<((u64, u64), u32)>) {
        if links.is_empty() {
            return;
        }
        let mut order = vec![0u32; self.nodes.len()];
        let mut stack = vec![0u32];
        let mut next = 0u32;
        while let Some(dir) = stack.pop() {
            order[dir as usize] = next;
            next += 1;
            let mut inner: Vec<u32> = self.children(dir).filter(|c| self.node(*c).is_dir).collect();
            inner.sort_by(|a, b| self.node(*b).name.cmp(&self.node(*a).name));
            stack.extend(inner);
        }
        links.sort_by(|(a, i), (b, j)| {
            let (x, y) = (&self.nodes[*i as usize], &self.nodes[*j as usize]);
            a.cmp(b)
                .then_with(|| order[x.parent as usize].cmp(&order[y.parent as usize]))
                .then_with(|| x.name.cmp(&y.name))
        });
        for pair in links.windows(2) {
            if pair[0].0 == pair[1].0 {
                let n = &mut self.nodes[pair[1].1 as usize];
                n.size = 0;
                n.shared = true;
            }
        }
    }

    pub fn finish(&mut self) {
        let mut slots = vec![NONE; self.nodes.len()];
        let mut mixes: Vec<[u64; KIND_COUNT]> = Vec::new();
        for (i, n) in self.nodes.iter().enumerate() {
            if n.is_dir {
                slots[i] = mixes.len() as u32;
                mixes.push([0; KIND_COUNT]);
            }
        }
        for i in (0..self.nodes.len()).rev() {
            if self.nodes[i].is_dir {
                let mix = mixes[slots[i] as usize];
                let best = (0..KIND_COUNT).max_by_key(|k| mix[*k]).unwrap_or(KIND_COUNT - 1);
                self.nodes[i].kind = if mix[best] == 0 { Kind::Other } else { ALL[best] };
            }
            let (size, newest, files, kind, is_dir, parent) = {
                let n = &self.nodes[i];
                let newest = if n.is_dir { n.newest } else { n.modified };
                let files = if n.is_dir { n.files } else { 1 };
                (n.size, newest, files, n.kind, n.is_dir, n.parent)
            };
            if parent == NONE {
                continue;
            }
            let pslot = slots[parent as usize] as usize;
            if is_dir {
                let mix = mixes[slots[i] as usize];
                for k in 0..KIND_COUNT {
                    mixes[pslot][k] += mix[k];
                }
            } else {
                self.nodes[i].newest = newest;
                mixes[pslot][kind as usize] += size;
            }
            let p = &mut self.nodes[parent as usize];
            p.size += size;
            p.files += files;
            p.newest = p.newest.max(newest);
        }
    }

    pub fn children(&self, idx: u32) -> std::ops::Range<u32> {
        let n = &self.nodes[idx as usize];
        n.first_child..n.first_child + n.child_count
    }

    pub fn node(&self, idx: u32) -> &Node {
        &self.nodes[idx as usize]
    }

    pub fn child_named(&self, idx: u32, name: &str) -> Option<u32> {
        self.children(idx).find(|c| &*self.node(*c).name == name)
    }

    pub fn path_of(&self, idx: u32) -> String {
        let mut parts: Vec<&str> = Vec::new();
        let mut at = idx;
        while self.nodes[at as usize].parent != NONE {
            parts.push(&self.nodes[at as usize].name);
            at = self.nodes[at as usize].parent;
        }
        let mut out = String::with_capacity(self.root.len() + parts.iter().map(|p| p.len() + 1).sum::<usize>());
        out.push_str(&self.root);
        for part in parts.iter().rev() {
            if !out.ends_with(SEP) {
                out.push(SEP);
            }
            out.push_str(part);
        }
        out
    }

    pub fn find(&self, path: &str) -> Option<u32> {
        let rest = path.strip_prefix(self.root.as_str())?;
        if !rest.is_empty() && !self.root.ends_with(SEP) && !rest.starts_with(SEP) {
            return None;
        }
        let mut at = 0u32;
        for part in rest.split(SEP).filter(|p| !p.is_empty()) {
            at = self.child_named(at, part)?;
        }
        Some(at)
    }

    pub fn walk<F: FnMut(u32)>(&self, from: u32, mut each: F) {
        let mut stack = vec![from];
        while let Some(i) = stack.pop() {
            each(i);
            if self.node(i).is_dir {
                stack.extend(self.children(i));
            }
        }
    }

    pub fn sorted_children(&self, idx: u32) -> Vec<u32> {
        let mut kids: Vec<u32> = self.children(idx).collect();
        kids.sort_by(|a, b| {
            let (x, y) = (self.node(*a), self.node(*b));
            y.size.cmp(&x.size).then_with(|| x.name.cmp(&y.name))
        });
        kids
    }

    pub fn export(&self, idx: u32, path: String, depth: usize) -> TreeNode {
        let n = self.node(idx);
        let children = if n.is_dir && depth > 0 {
            let behind = versions::behind(self, idx);
            self.sorted_children(idx)
                .into_iter()
                .map(|c| {
                    let p = join(&path, &self.node(c).name);
                    let mut child = self.export(c, p, depth - 1);
                    child.behind = behind.get(&c).copied().unwrap_or(0);
                    child
                })
                .collect()
        } else {
            Vec::new()
        };
        self.shell(idx, path, children)
    }

    fn shell(&self, idx: u32, path: String, children: Vec<TreeNode>) -> TreeNode {
        let n = self.node(idx);
        TreeNode {
            name: n.name.to_string(),
            path,
            size: n.size,
            is_dir: n.is_dir,
            child_count: n.child_count as usize,
            files: n.files,
            kind: n.kind,
            children,
            modified: stamp(n.modified),
            newest: stamp(n.newest),
            rest: false,
            shared: n.shared,
            behind: 0,
        }
    }

    pub fn export_map(&self, idx: u32, path: String, depth: usize, budget: usize) -> TreeNode {
        let floor = self.node(idx).size / 6000;
        let mut open: HashSet<u32> = HashSet::new();
        let mut heap: BinaryHeap<(u64, u32, usize)> = BinaryHeap::new();
        heap.push((self.node(idx).size, idx, 0));
        let mut used = 1usize;
        while let Some((_, dir, level)) = heap.pop() {
            let shown: Vec<u32> = self
                .children(dir)
                .filter(|c| self.node(*c).size > floor)
                .collect();
            if dir != idx && (shown.is_empty() || used + shown.len() + 1 > budget) {
                continue;
            }
            used += shown.len().min(budget) + 1;
            open.insert(dir);
            if level + 1 < depth {
                for c in shown {
                    if self.node(c).is_dir && self.node(c).child_count > 0 {
                        heap.push((self.node(c).size, c, level + 1));
                    }
                }
            }
        }
        self.map_node(idx, path, &open, floor, budget)
    }

    fn map_node(&self, idx: u32, path: String, open: &HashSet<u32>, floor: u64, budget: usize) -> TreeNode {
        if !open.contains(&idx) {
            return self.shell(idx, path, Vec::new());
        }
        let mut children = Vec::new();
        let (mut rest_size, mut rest_count, mut rest_files, mut rest_newest) = (0u64, 0usize, 0u32, 0u32);
        for c in self.sorted_children(idx) {
            let n = self.node(c);
            if n.size > floor && children.len() < budget {
                let p = join(&path, &n.name);
                children.push(self.map_node(c, p, open, floor, budget));
            } else {
                rest_size += n.size;
                rest_count += 1;
                rest_files += if n.is_dir { n.files } else { 1 };
                rest_newest = rest_newest.max(n.newest);
            }
        }
        if rest_size > 0 {
            children.push(TreeNode {
                name: format!("{rest_count} smaller {}", if rest_count == 1 { "item" } else { "items" }),
                path: path.clone(),
                size: rest_size,
                is_dir: false,
                child_count: rest_count,
                files: rest_files,
                kind: Kind::Other,
                children: Vec::new(),
                modified: None,
                newest: stamp(rest_newest),
                rest: true,
                shared: false,
                behind: 0,
            });
        }
        self.shell(idx, path, children)
    }
}

pub fn join(parent: &str, name: &str) -> String {
    if parent.ends_with(SEP) {
        format!("{parent}{name}")
    } else {
        format!("{parent}{SEP}{name}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::tests::{fixture, scan};

    fn sum(n: &TreeNode) -> u64 {
        if n.children.is_empty() {
            n.size
        } else {
            n.children.iter().map(sum).sum()
        }
    }

    #[test]
    fn totals_and_lookup() {
        let f = fixture(&[("a/one.mp4", 3000), ("a/deep/two.txt", 500), ("b.zip", 1000)]);
        let arena = scan(f.path());
        assert_eq!(arena.node(0).size, 4500);
        assert_eq!(arena.node(0).files, 3);
        assert_eq!(arena.node(0).kind, Kind::Video);
        let p = f.path().join("a").join("deep").join("two.txt");
        let hit = arena.find(p.to_str().unwrap()).unwrap();
        assert_eq!(arena.path_of(hit), p.to_str().unwrap());
        assert!(arena.find("/definitely/not/here").is_none());
    }

    #[test]
    fn map_area_adds_up_to_the_folder_size() {
        let many: Vec<(String, usize)> = (0..400).map(|i| (format!("d{}/f{i}.bin", i % 9), 10 + i)).collect();
        let refs: Vec<(&str, usize)> = many.iter().map(|(p, s)| (p.as_str(), *s)).collect();
        let f = fixture(&refs);
        let arena = scan(f.path());
        for budget in [3, 20, 60, 5000] {
            let map = arena.export_map(0, arena.root.clone(), 8, budget);
            assert_eq!(sum(&map), arena.node(0).size, "budget {budget}");
        }
    }
}
