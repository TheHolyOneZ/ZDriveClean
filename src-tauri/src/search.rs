use crate::kinds::{extension, Kind};
use crate::platform;
use crate::scanner::current;
use crate::tree::{Arena, Node, TreeNode, NONE};
use crate::versions;
use rayon::prelude::*;
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Deserialize, Default, Clone)]
#[serde(default)]
pub struct Query {
    pub terms: Vec<String>,
    pub exclude: Vec<String>,
    pub patterns: Vec<String>,
    pub without: Vec<String>,
    pub kinds: Vec<Kind>,
    pub exts: Vec<String>,
    pub within: Vec<String>,
    pub min: Option<u64>,
    pub max: Option<u64>,
    pub older_days: Option<u64>,
    pub newer_days: Option<u64>,
    pub want: Option<String>,
    pub empty: bool,
    pub keep: Option<u32>,
    pub sort: String,
    pub limit: usize,
}

#[derive(Debug, Serialize, Default)]
pub struct Found {
    pub items: Vec<TreeNode>,
    pub count: usize,
    pub bytes: u64,
    pub close: bool,
}

fn contains(hay: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return true;
    }
    if hay.is_ascii() && needle.is_ascii() {
        let (h, n) = (hay.as_bytes(), needle.as_bytes());
        return h.len() >= n.len() && h.windows(n.len()).any(|w| w.eq_ignore_ascii_case(n));
    }
    hay.to_lowercase().contains(needle)
}

fn rank(name: &str, term: &str) -> u32 {
    let lower = name.to_lowercase();
    let stem = lower.rsplit_once('.').map(|(s, _)| s).unwrap_or(&lower);
    if lower == term || stem == term {
        return 4;
    }
    if lower.starts_with(term) {
        return 3;
    }
    let at_word = lower
        .match_indices(term)
        .any(|(i, _)| i > 0 && !lower[..i].chars().next_back().unwrap_or(' ').is_alphanumeric());
    if at_word { 2 } else { 1 }
}

fn edits(a: &[char], b: &[char], cap: usize) -> usize {
    if a.len().abs_diff(b.len()) > cap {
        return cap + 1;
    }
    let mut before: Vec<usize> = Vec::new();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut row = vec![i; b.len() + 1];
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            row[j] = (prev[j] + 1).min(row[j - 1] + 1).min(prev[j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                row[j] = row[j].min(before[j - 2] + 1);
            }
        }
        before = std::mem::replace(&mut prev, row);
    }
    prev[b.len()]
}

fn nearly(name: &str, term: &[char]) -> bool {
    let cap = match term.len() {
        0..=3 => return false,
        4..=7 => 1,
        _ => 2,
    };
    name.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .any(|w| {
            let word: Vec<char> = w.chars().collect();
            edits(&word, term, cap) <= cap
                || (word.len() > term.len() && edits(&word[..term.len()], term, cap) <= cap)
        })
}

fn compile(sources: &[String]) -> Result<Vec<Regex>, String> {
    sources
        .iter()
        .map(|s| {
            RegexBuilder::new(s).case_insensitive(true).size_limit(1 << 21).build().map_err(|e| {
                let why = e.to_string();
                if why.contains("look-around") || why.contains("backreferences") {
                    "Search can't look ahead, look behind or refer back. To leave names out, put a minus in front, like -/beta/.".to_string()
                } else if matches!(e, regex::Error::CompiledTooBig(_)) {
                    "This expression is too big. Try a shorter one.".to_string()
                } else {
                    "Check the brackets and the backslashes.".to_string()
                }
            })
        })
        .collect()
}

const PACKED: [&str; 3] = ["node_modules", "site-packages", "dist-packages"];
const SYSTEM: [&str; 12] = [
    "usr", "etc", "var", "boot", "lib", "lib64", "Windows", "Program Files", "Program Files (x86)", "ProgramData",
    "System", "Library",
];

fn outdated(arena: &Arena, q: &Query, keep: u32) -> HashSet<u32> {
    let named = |name: &str| q.within.iter().any(|w| contains(name, w));
    let whole_drive = arena.root == "/" || arena.root.trim_end_matches('\\').ends_with(':');
    let left_alone = |dir: u32| {
        let mut at = dir;
        while arena.node(at).parent != NONE {
            let n = arena.node(at);
            let system = whole_drive && n.parent == 0 && SYSTEM.contains(&&*n.name);
            if (n.name.starts_with('.') || PACKED.contains(&&*n.name) || system) && !named(&n.name) {
                return true;
            }
            at = n.parent;
        }
        false
    };
    (0..arena.nodes.len() as u32)
        .into_par_iter()
        .filter(|i| arena.node(*i).is_dir && arena.node(*i).child_count > 1 && !left_alone(*i))
        .flat_map_iter(|dir| versions::behind(arena, dir).into_iter().filter(|(_, n)| *n >= keep).map(|(c, _)| c))
        .collect()
}

struct Plan<'a> {
    q: &'a Query,
    patterns: Vec<Regex>,
    without: Vec<Regex>,
    outdated: Option<HashSet<u32>>,
    older: Option<u32>,
    newer: Option<u32>,
    folders: Option<bool>,
    fuzzy: Option<Vec<Vec<char>>>,
}

impl Plan<'_> {
    fn passes(&self, arena: &Arena, i: u32, n: &Node) -> bool {
        let q = self.q;
        if let Some(dirs) = self.folders {
            if n.is_dir != dirs {
                return false;
            }
        }
        if q.min.is_some_and(|m| n.size < m) || q.max.is_some_and(|m| n.size > m) {
            return false;
        }
        if let Some(cut) = self.older {
            if n.newest == 0 || n.newest > cut {
                return false;
            }
        }
        if self.newer.is_some_and(|cut| n.newest < cut) {
            return false;
        }
        if q.empty && (if n.is_dir { n.files > 0 } else { n.size > 0 }) {
            return false;
        }
        if !q.kinds.is_empty() && !q.kinds.contains(&n.kind) {
            return false;
        }
        if !q.exts.is_empty() {
            let Some(ext) = extension(&n.name) else { return false };
            if !q.exts.iter().any(|e| e.eq_ignore_ascii_case(ext)) {
                return false;
            }
        }
        if self.outdated.as_ref().is_some_and(|set| !set.contains(&i)) {
            return false;
        }
        if q.exclude.iter().any(|t| contains(&n.name, t)) || self.without.iter().any(|r| r.is_match(&n.name)) {
            return false;
        }
        if !self.patterns.iter().all(|r| r.is_match(&n.name)) {
            return false;
        }
        match &self.fuzzy {
            Some(terms) => {
                if !terms.iter().all(|t| nearly(&n.name, t)) {
                    return false;
                }
            }
            None => {
                let on_path = |t: &str| {
                    let mut at = n.parent;
                    while at != NONE {
                        if contains(&arena.node(at).name, t) {
                            return true;
                        }
                        at = arena.node(at).parent;
                    }
                    false
                };
                let anywhere = self.outdated.is_some();
                let mut named = q.terms.is_empty() || anywhere;
                for t in &q.terms {
                    if contains(&n.name, t) {
                        named = true;
                    } else if (q.terms.len() == 1 && !anywhere) || !on_path(t) {
                        return false;
                    }
                }
                if !named {
                    return false;
                }
            }
        }
        if !q.within.is_empty() {
            let mut left: Vec<&String> = q.within.iter().collect();
            let mut at = arena.node(i).parent;
            while at != NONE && !left.is_empty() {
                let name = &arena.node(at).name;
                left.retain(|w| !contains(name, w));
                at = arena.node(at).parent;
            }
            if !left.is_empty() {
                return false;
            }
        }
        true
    }
}

pub fn run(arena: &Arena, q: &Query) -> Result<Found, String> {
    let blank = q.terms.is_empty()
        && q.exclude.is_empty()
        && q.patterns.is_empty()
        && q.without.is_empty()
        && q.keep.is_none()
        && q.kinds.is_empty()
        && q.exts.is_empty()
        && q.within.is_empty()
        && q.min.is_none()
        && q.max.is_none()
        && q.older_days.is_none()
        && q.newer_days.is_none()
        && q.want.is_none()
        && !q.empty;
    if blank {
        return Ok(Found::default());
    }
    let folders = match q.want.as_deref() {
        Some("dir") => Some(true),
        Some("file") => Some(false),
        _ if q.empty => Some(true),
        _ if q.kinds.is_empty() && q.exts.is_empty() && (q.keep.is_some() || !q.patterns.is_empty()) => None,
        _ if q.terms.is_empty() || !q.kinds.is_empty() || !q.exts.is_empty() => Some(false),
        _ => None,
    };
    let mut plan = Plan {
        q,
        patterns: compile(&q.patterns)?,
        without: compile(&q.without)?,
        outdated: q.keep.map(|k| outdated(arena, q, k.max(1))),
        older: q.older_days.map(|d| platform::days_ago(d) as u32),
        newer: q.newer_days.map(|d| platform::days_ago(d) as u32),
        folders,
        fuzzy: None,
    };
    let gather = |plan: &Plan| -> Vec<u32> {
        (1..arena.nodes.len() as u32)
            .into_par_iter()
            .filter(|i| plan.passes(arena, *i, arena.node(*i)))
            .collect()
    };
    let mut hits = gather(&plan);
    let mut close = false;
    if hits.is_empty() && !q.terms.is_empty() {
        plan.fuzzy = Some(q.terms.iter().map(|t| t.chars().collect()).collect());
        hits = gather(&plan);
        close = !hits.is_empty();
    }

    let set: HashSet<u32> = hits.iter().copied().collect();
    let bytes = hits
        .par_iter()
        .filter(|i| {
            let mut at = arena.node(**i).parent;
            while at != NONE {
                if set.contains(&at) {
                    return false;
                }
                at = arena.node(at).parent;
            }
            true
        })
        .map(|i| arena.node(*i).size)
        .sum();

    let count = hits.len();
    let size = |i: &u32| arena.node(*i).size;
    match q.sort.as_str() {
        "age" => hits.par_sort_by(|a, b| {
            let age = |i: &u32| match arena.node(*i).newest { 0 => u32::MAX, n => n };
            age(a).cmp(&age(b)).then(size(b).cmp(&size(a)))
        }),
        "name" => hits.par_sort_by(|a, b| arena.node(*a).name.to_lowercase().cmp(&arena.node(*b).name.to_lowercase())),
        "match" if !close && !q.terms.is_empty() => {
            let score = |i: &u32| q.terms.iter().map(|t| rank(&arena.node(*i).name, t)).max().unwrap_or(0);
            hits.par_sort_by_cached_key(|i| (std::cmp::Reverse(score(i)), std::cmp::Reverse(size(i))));
        }
        _ => hits.par_sort_by(|a, b| size(b).cmp(&size(a))),
    }
    hits.truncate(q.limit.clamp(1, 5000));
    Ok(Found {
        items: hits.into_iter().map(|i| arena.export(i, arena.path_of(i), 0)).collect(),
        count,
        bytes,
        close,
    })
}

#[tauri::command]
pub async fn search_items(scan_id: String, query: Query) -> Result<Found, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let scan = current(&scan_id).ok_or("This scan is closed. Scan the folder again.")?;
        let arena = scan.arena().ok_or("The scan is still running.")?;
        run(arena, &query)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::tests::{fixture, scan, Fixture};

    fn setup() -> (Fixture, Arena) {
        let f = fixture(&[
            ("Downloads/ubuntu-24.iso", 9000),
            ("Downloads/holiday.zip", 700),
            ("Videos/holiday/beach.mp4", 5000),
            ("Videos/holiday/dunes.mkv", 2000),
            ("Projects/screenshot.png", 300),
            ("Projects/hollow/", 0),
        ]);
        let arena = scan(f.path());
        (f, arena)
    }

    fn names(found: &Found) -> Vec<&str> {
        found.items.iter().map(|i| i.name.as_str()).collect()
    }

    fn q() -> Query {
        Query { limit: 100, sort: "size".into(), ..Default::default() }
    }

    #[test]
    fn filters_combine() {
        let (_f, a) = setup();
        let found = run(&a, &Query { kinds: vec![Kind::Video], min: Some(3000), ..q() }).unwrap();
        assert_eq!(names(&found), ["beach.mp4"]);
        let found = run(&a, &Query { within: vec!["downloads".into()], ..q() }).unwrap();
        assert_eq!(names(&found), ["ubuntu-24.iso", "holiday.zip"]);
        let found = run(&a, &Query { exts: vec!["PNG".into()], ..q() }).unwrap();
        assert_eq!(names(&found), ["screenshot.png"]);
    }

    #[test]
    fn nested_hits_count_once() {
        let (_f, a) = setup();
        let found = run(&a, &Query { terms: vec!["holiday".into()], ..q() }).unwrap();
        assert_eq!(found.count, 2);
        assert_eq!(found.bytes, 7700);
        let found = run(&a, &Query { terms: vec!["holiday".into(), "beach".into()], ..q() }).unwrap();
        assert_eq!(names(&found), ["beach.mp4"]);
    }

    #[test]
    fn typos_fall_back_to_close_names() {
        let (_f, a) = setup();
        let found = run(&a, &Query { terms: vec!["screnshot".into()], ..q() }).unwrap();
        assert!(found.close);
        assert_eq!(names(&found), ["screenshot.png"]);
        let found = run(&a, &Query { terms: vec!["ubnutu".into()], ..q() }).unwrap();
        assert_eq!(names(&found), ["ubuntu-24.iso"]);
    }

    #[test]
    fn finds_empty_folders_and_ignores_blank_queries() {
        let (_f, a) = setup();
        assert_eq!(names(&run(&a, &Query { empty: true, ..q() }).unwrap()), ["hollow"]);
        assert_eq!(run(&a, &q()).unwrap().count, 0);
        assert_eq!(run(&a, &Query { older_days: Some(1), ..q() }).unwrap().count, 0);
        assert_eq!(run(&a, &Query { newer_days: Some(1), ..q() }).unwrap().count, 5);
    }

    #[test]
    fn patterns_pick_and_leave_out() {
        let (_f, a) = setup();
        let find = |patterns: &[&str], without: &[&str]| {
            let list = |l: &[&str]| l.iter().map(|s| s.to_string()).collect();
            run(&a, &Query { patterns: list(patterns), without: list(without), ..q() })
        };
        assert_eq!(names(&find(&[r"^UBUNTU-\d+"], &[]).unwrap()), ["ubuntu-24.iso"]);
        assert_eq!(names(&find(&["holiday|beach"], &[r"\.zip$"]).unwrap()), ["holiday", "beach.mp4"]);
        assert_eq!(names(&find(&[], &[r"\.(iso|zip|png)$"]).unwrap()), ["beach.mp4", "dunes.mkv"]);
        assert!(find(&["(?!x)y"], &[]).unwrap_err().contains("minus"));
        assert!(find(&["("], &[]).is_err());
    }

    #[test]
    fn old_versions_keep_the_newest() {
        let f = fixture(&[
            ("out/app-1.5.7.exe", 700),
            ("out/app-1.5.8.exe", 800),
            ("out/app-1.5.9.exe", 900),
            ("web/node_modules/lib-1.0.0/x.js", 10),
            ("web/node_modules/lib-1.1.0/x.js", 10),
            (".cache/pkg-1.0.0.zip", 10),
            (".cache/pkg-1.1.0.zip", 10),
        ]);
        let a = scan(f.path());
        let old = |keep: u32, within: &[&str]| {
            let within = within.iter().map(|s| s.to_string()).collect();
            run(&a, &Query { keep: Some(keep), within, ..q() }).unwrap()
        };
        assert_eq!(names(&old(1, &[])), ["app-1.5.8.exe", "app-1.5.7.exe"]);
        assert_eq!(names(&old(2, &[])), ["app-1.5.7.exe"]);
        assert_eq!(names(&old(1, &[".cache"])), ["pkg-1.0.0.zip"]);
        let found = run(&a, &Query { keep: Some(1), terms: vec!["out".into()], ..q() }).unwrap();
        assert_eq!(found.count, 2);
    }
}
