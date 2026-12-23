use crate::kinds::{extension, Kind};
use crate::tree::Arena;
use std::cmp::Ordering;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Version {
    parts: Vec<u64>,
    early: Option<(u8, u64)>,
    revision: u64,
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        let long = self.parts.len().max(other.parts.len());
        let part = |v: &Version, i: usize| v.parts.get(i).copied().unwrap_or(0);
        (0..long)
            .map(|i| part(self, i).cmp(&part(other, i)))
            .find(|o| o.is_ne())
            .unwrap_or(Ordering::Equal)
            .then_with(|| match (self.early, other.early) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) => a.cmp(&b),
            })
            .then(self.revision.cmp(&other.revision))
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

const EARLY: [(&str, u8); 9] = [
    ("nightly", 0),
    ("canary", 0),
    ("dev", 0),
    ("alpha", 1),
    ("beta", 2),
    ("preview", 3),
    ("pre", 3),
    ("rc", 4),
    ("snapshot", 0),
];

fn number(s: &[u8], at: usize) -> Option<(u64, usize)> {
    let len = s[at..].iter().take_while(|b| b.is_ascii_digit()).count();
    if len == 0 || len > 12 {
        return None;
    }
    let text = std::str::from_utf8(&s[at..at + len]).ok()?;
    Some((text.parse().ok()?, at + len))
}

fn early(s: &[u8], at: usize) -> Option<((u8, u64), usize)> {
    let sep = usize::from(matches!(s.get(at), Some(b'-' | b'_' | b'.' | b'~')));
    let from = at + sep;
    for (word, rank) in EARLY {
        let end = from + word.len();
        if s.len() < end || !s[from..end].eq_ignore_ascii_case(word.as_bytes()) {
            continue;
        }
        if s.get(end).is_some_and(|b| b.is_ascii_alphabetic()) {
            continue;
        }
        let digits = end + usize::from(matches!(s.get(end), Some(b'-' | b'_' | b'.')));
        return Some(match number(s, digits) {
            Some((n, after)) if !s.get(after).is_some_and(|b| b.is_ascii_alphabetic()) => ((rank, n), after),
            _ => ((rank, 0), end),
        });
    }
    if sep == 0 {
        let rank = match s.get(at)?.to_ascii_lowercase() {
            b'a' => 1,
            b'b' => 2,
            _ => return None,
        };
        let (n, after) = number(s, at + 1)?;
        return Some(((rank, n), after));
    }
    None
}

fn revision(s: &[u8], at: usize) -> Option<(u64, usize)> {
    if s.get(at) != Some(&b'-') {
        return None;
    }
    let (n, end) = number(s, at + 1)?;
    let closed = matches!(s.get(end), None | Some(b'-' | b'_' | b'.'));
    (closed && end - at <= 3 && n != 32 && n != 64 && n != 86).then_some((n, end))
}

fn is_date(p: &[u64]) -> Option<bool> {
    let [a, b, c] = p else { return None };
    let year = |n: u64| (1990..2100).contains(&n);
    if (1..=31).contains(a) && (1..=12).contains(b) && year(*c) {
        return Some(false);
    }
    (year(*a) && (1..=12).contains(b) && (1..=31).contains(c)).then_some(true)
}

pub fn split(name: &str, is_dir: bool, kind: Kind) -> Option<(String, Version)> {
    if matches!(kind, Kind::Video | Kind::Image | Kind::Audio) {
        return None;
    }
    let ext = extension(name)
        .filter(|e| !is_dir && e.len() <= 10 && e.bytes().any(|b| b.is_ascii_alphabetic()))
        .unwrap_or("");
    let stem = if ext.is_empty() { name } else { &name[..name.len() - ext.len() - 1] };
    let shipped = matches!(kind, Kind::Program | Kind::Archive | Kind::Disk);
    let loose = shipped || (is_dir && kind != Kind::Document);

    let s = stem.as_bytes();
    let mut best: Option<(usize, usize, usize, Version)> = None;
    let mut at = 0;
    while at < s.len() {
        if !s[at].is_ascii_digit() {
            at += 1;
            continue;
        }
        let from = at;
        let mut parts = Vec::new();
        let mut end = at;
        while let Some((n, after)) = number(s, end) {
            parts.push(n);
            end = after;
            if s.get(end) == Some(&b'.') && s.get(end + 1).is_some_and(|b| b.is_ascii_digit()) {
                end += 1;
            } else {
                break;
            }
        }
        if parts.is_empty() {
            at += s[at..].iter().take_while(|b| b.is_ascii_digit()).count();
            continue;
        }
        at = end;
        let marked = from > 0
            && s[from - 1].eq_ignore_ascii_case(&b'v')
            && !(from > 1 && s[from - 2].is_ascii_alphanumeric());
        let fits = marked || parts.len() > 2 || (parts.len() == 2 && loose);
        let dated = match is_date(&parts) {
            Some(calver) => !(calver && shipped),
            None => false,
        };
        if !fits || dated || parts.len() > 5 {
            continue;
        }
        let score = parts.len() + if marked { 10 } else { 0 };
        if best.as_ref().is_some_and(|b| b.0 >= score) {
            continue;
        }
        let mut version = Version { parts, early: None, revision: 0 };
        if let Some((tag, after)) = early(s, end) {
            version.early = Some(tag);
            end = after;
        }
        if let Some((n, after)) = revision(s, end) {
            version.revision = n;
            end = after;
        }
        best = Some((score, from - usize::from(marked), end, version));
        at = at.max(end);
    }
    let (_, from, end, version) = best?;
    let key = format!("{}*{}.{}", &stem[..from], &stem[end..], ext).to_lowercase();
    Some((key, version))
}

pub fn behind(arena: &Arena, dir: u32) -> HashMap<u32, u32> {
    let mut groups: HashMap<(bool, String), Vec<(Version, u32)>> = HashMap::new();
    for c in arena.children(dir) {
        let n = arena.node(c);
        if let Some((key, version)) = split(&n.name, n.is_dir, n.kind) {
            groups.entry((n.is_dir, key)).or_default().push((version, c));
        }
    }
    let mut out = HashMap::new();
    for mut group in groups.into_values().filter(|g| g.len() > 1) {
        group.sort_by(|a, b| b.0.cmp(&a.0));
        let (mut newer, mut newer_final) = (0u32, 0u32);
        let mut i = 0;
        while i < group.len() {
            let same = group[i..].iter().take_while(|g| g.0 == group[i].0).count();
            let is_early = group[i].0.early.is_some();
            let count = if is_early { newer } else { newer_final };
            if count > 0 {
                out.extend(group[i..i + same].iter().map(|g| (g.1, count)));
            }
            newer += 1;
            newer_final += u32::from(!is_early);
            i += same;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kinds::kind_of;
    use crate::walk::tests::{fixture, scan};

    fn file(name: &str) -> Option<(String, Version)> {
        split(name, false, kind_of(name))
    }

    fn older(a: &str, b: &str) {
        let (x, y) = (file(a).unwrap(), file(b).unwrap());
        assert_eq!(x.0, y.0, "{a} and {b} are the same thing");
        assert!(x.1 < y.1, "{a} is older than {b}");
    }

    #[test]
    fn versions_compare_as_numbers() {
        older("ZFontManager_0.7.2_x64-setup.exe", "ZFontManager_0.10.0_x64-setup.exe");
        older("ZFontManager-0.7.1-1.x86_64.rpm", "ZFontManager-0.7.2-1.x86_64.rpm");
        older("zstd-1.5.9-2-x86_64.pkg.tar.zst", "zstd-1.6.0-1-x86_64.pkg.tar.zst");
        older("zstd-1.6.0-1-x86_64.pkg.tar.zst", "zstd-1.6.0-2-x86_64.pkg.tar.zst");
        older("app-v9.zip", "app-v10.zip");
        older("app-v1.9.zip", "app-1.10.zip");
        older("tool-2.0.0-beta.2.tar.gz", "tool-2.0.0-rc1.tar.gz");
        older("tool-2.0.0-rc1.tar.gz", "tool-2.0.0.tar.gz");
        older("tool-2.0b1.whl", "tool-2.0.whl");
        older("numpy-2.4.0-cp3.13.whl", "numpy-2.4.1-cp3.13.whl");
    }

    #[test]
    fn other_numbers_are_not_versions() {
        for name in [
            "IMG_4100.jpg",
            "Screenshot 2026-12-23 at 10.11.12.png",
            "Rechnung 01.12.2026.pdf",
            "notes 2026.12.01.md",
            "Chapter 1.2.pdf",
            "syslog.2.gz",
            "report7.docx",
            "x86_64.tar",
            "Film.2.0.1.mkv",
        ] {
            assert!(file(name).is_none(), "{name}");
        }
        assert!(split("1.2", true, Kind::Video).is_none());
        assert_ne!(file("app_1.2.0_arm64.deb").unwrap().0, file("app_1.3.0_amd64.deb").unwrap().0);
    }

    #[test]
    fn the_newest_final_version_is_never_behind() {
        let f = fixture(&[
            ("r/app_1.5.8.exe", 10),
            ("r/app_1.5.9.exe", 10),
            ("r/app_1.5.10.exe", 10),
            ("r/app_1.6.0-beta.1.exe", 10),
            ("r/app_1.5.0-beta.1.exe", 10),
            ("r/app_1.5.8.deb", 10),
            ("r/readme.txt", 10),
            ("r/1.0.0/a.bin", 10),
            ("r/1.1.0/a.bin", 10),
        ]);
        let arena = scan(f.path());
        let r = arena.child_named(0, "r").unwrap();
        let found = behind(&arena, r);
        let of = |name: &str| found.get(&arena.child_named(r, name).unwrap()).copied().unwrap_or(0);
        assert_eq!(of("app_1.6.0-beta.1.exe"), 0);
        assert_eq!(of("app_1.5.10.exe"), 0);
        assert_eq!(of("app_1.5.9.exe"), 1);
        assert_eq!(of("app_1.5.8.exe"), 2);
        assert_eq!(of("app_1.5.0-beta.1.exe"), 4);
        assert_eq!(of("app_1.5.8.deb"), 0);
        assert_eq!(of("readme.txt"), 0);
        assert_eq!(of("1.0.0"), 1);
        assert_eq!(of("1.1.0"), 0);
    }
}
