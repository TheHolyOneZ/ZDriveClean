import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type { DevReport, Drive, InstalledApp, Kind, QueueItem, SearchQuery, SuggestionCategory, TreeNode } from "../lib/tauri";

const HOME = "/home/sam";
const NOW = Date.now() / 1000;
const DAY = 86400;
const GB = 1e9;
const MB = 1e6;
const flags = new URLSearchParams(location.search);

const EXT: Record<string, Kind> = {
  mp4: "video", mkv: "video", mov: "video", jpg: "image", png: "image", raw: "image", blend: "image", flac: "audio", mp3: "audio", wav: "audio",
  zip: "archive", gz: "archive", zst: "archive", iso: "disk", vdi: "disk", qcow2: "disk", pdf: "document", tex: "document", md: "document",
  rpm: "program", js: "code", rs: "code", ts: "code", json: "code", so: "program", rlib: "program", deb: "program", AppImage: "program", exe: "program",
  safetensors: "data", db: "data", log: "data", pak: "data", pack: "data", bin: "data",
};

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const file = (name: string, size: number, days: number): TreeNode => ({
  name, path: "", size: Math.round(size), is_dir: false, child_count: 0, files: 0,
  kind: EXT[name.split(".").pop() ?? ""] ?? "other", children: [], modified: NOW - days * DAY, newest: NOW - days * DAY,
});

const dir = (name: string, children: TreeNode[]): TreeNode => {
  const mix = new Map<Kind, number>();
  const count = (n: TreeNode) => (n.is_dir ? n.children.forEach(count) : void mix.set(n.kind, (mix.get(n.kind) ?? 0) + n.size));
  children.forEach(count);
  return {
    name, path: "", size: children.reduce((s, c) => s + c.size, 0), is_dir: true, child_count: children.length,
    files: children.reduce((s, c) => s + (c.is_dir ? c.files : 1), 0),
    kind: [...mix].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "other",
    children: children.sort((a, b) => b.size - a.size), modified: NOW - 4 * DAY,
    newest: children.reduce((m, c) => Math.max(m, c.newest ?? 0), 0) || null,
  };
};

const spread = (n: number, name: (i: number) => string, total: number, days: number) => {
  const w = Array.from({ length: n }, () => random() ** 2 + 0.05);
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x, i) => file(name(i), (x / sum) * total, days * (0.4 + random() * 1.4)));
};

const place = (n: TreeNode, path: string): TreeNode => {
  n.path = path;
  n.children.forEach((c) => place(c, `${path === "/" ? "" : path}/${c.name}`));
  return n;
};

const modules = (size: number, days: number) =>
  dir("node_modules", ["react-dom", "typescript", "@esbuild", "three", "vite", "lodash", ".pnpm"].map((p, i) => dir(p, spread(5, (k) => ["index.js", "lib.js", "bundle.js", "types.ts", "binding.so"][k], size / (i + 1.6) / 1.55, days))));

function build(): TreeNode {
  return place(dir("sam", [
    dir("VirtualBox VMs", [dir("win11", [file("win11.vdi", 38 * GB, 420), file("win11-snapshot-before-update.vdi", 6.1 * GB, 610)]), dir("debian-lab", [file("debian.qcow2", 8.4 * GB, 96)])]),
    dir(".local", [
      dir("share", [
        dir("Steam", [dir("steamapps", [dir("common", [
          dir("Hades II", spread(9, (i) => `chunk${i}.pak`, 11.2 * GB, 40)),
          dir("Outer Wilds", spread(6, (i) => `data${i}.pak`, 5.6 * GB, 700)),
          dir("Factorio", spread(8, (i) => `core-${i}.pak`, 2.1 * GB, 15)),
        ]), dir("shadercache", spread(14, (i) => `fozpipelines${i}.bin`, 1.4 * GB, 20))])]),
        dir("Trash", [dir("files", [file("old-export.mov", 3.1 * GB, 12), file("setup.exe", 240 * MB, 30)])]),
        dir("containers", spread(12, (i) => `layer-${i}.gz`, 4.3 * GB, 160)),
      ]),
    ]),
    dir("Videos", [
      dir("2024-trip", [file("DJI_0042.mp4", 3.8 * GB, 800), file("DJI_0043.mp4", 2.9 * GB, 800), file("GOPR1180.mp4", 1.7 * GB, 790), file("GOPR1181.mp4", 1.1 * GB, 790)]),
      file("screen-recording-2025-03-02.mkv", 640 * MB, 660), file("birthday-final-final.mov", 2.2 * GB, 210),
      dir("Films", spread(6, (i) => ["Stalker.mkv", "Ran.mkv", "Playtime.mkv", "Alien.mkv", "Heat.mkv", "Tampopo.mkv"][i], 21 * GB, 480)),
    ]),
    dir("Downloads", [
      file("ubuntu-24.04.1-desktop-amd64.iso", 6.1 * GB, 480), file("photos-backup.zip", 2.2 * GB, 330), file("Obsidian-1.6.7.AppImage", 118 * MB, 200),
      file("steam_latest.deb", 4.2 * MB, 90), file("invoice-0457.pdf", 412e3, 40), file("fonts.zip", 88 * MB, 61), file("dataset-2023.tar.gz", 940 * MB, 520),
    ]),
    dir(".cache", [
      dir("huggingface", [dir("hub", spread(5, (i) => `model-0000${i + 1}.safetensors`, 9.3 * GB, 130))]),
      dir("pip", spread(9, (i) => `wheel${i}.bin`, 820 * MB, 60)), dir("mozilla", spread(20, (i) => `entry${i}.bin`, 705 * MB, 2)),
      dir("paru", spread(8, (i) => `pkg${i}.zst`, 1.3 * GB, 44)), dir("thumbnails", spread(30, (i) => `${i}.png`, 240 * MB, 9)), dir("spotify", spread(9, (i) => `s${i}.bin`, 1.1 * GB, 3)),
    ]),
    dir("Projects", [
      dir("tide-tracker", [file("package.json", 2100, 8), dir("src", spread(14, (i) => `view${i}.ts`, 420e3, 8)), modules(1.4 * GB, 30), dir(".next", spread(9, (i) => `chunk${i}.js`, 640 * MB, 9)), dir("dist", spread(4, (i) => `app${i}.js`, 22 * MB, 9))]),
      dir("orrery", [file("Cargo.toml", 900, 400), dir("src", spread(9, (i) => `mod${i}.rs`, 210e3, 400)), dir("target", [dir("debug", spread(26, (i) => `lib${i}.rlib`, 5.2 * GB, 400)), dir("release", spread(12, (i) => `dep${i}.rlib`, 1.9 * GB, 410))])]),
      dir("releases", ["1.4.0", "1.4.1", "1.5.0", "1.5.7", "1.5.8", "1.5.9"].flatMap((v, i) => [
        file(`Orrery_${v}_x64-setup.exe`, (84 + i * 3) * MB, 420 - i * 60), file(`Orrery_${v}_amd64.AppImage`, (131 + i * 4) * MB, 420 - i * 60),
        file(`Orrery-${v}-1.x86_64.rpm`, (92 + i * 2) * MB, 420 - i * 60),
      ]).concat(file("SHA256SUMS.txt", 2400, 110), file("Orrery_1.6.0-beta.1_x64-setup.exe", 104 * MB, 20))),
      dir("thesis", [file("main.tex", 214e3, 220), dir("figures", spread(18, (i) => `fig${i}.png`, 160 * MB, 230)), dir("build", spread(3, (i) => `main${i}.pdf`, 14 * MB, 220))]),
      dir("sketches", spread(11, (i) => `scene-${i}.blend`, 3.4 * GB, 280)),
    ]),
    dir("Music", spread(34, (i) => `${String(i + 1).padStart(2, "0")} Track.flac`, 9.4 * GB, 900)),
    dir("Pictures", [dir("Camera", spread(60, (i) => `IMG_${4100 + i}.raw`, 14.2 * GB, 350)), dir("Screenshots", spread(40, (i) => `Screenshot ${i + 1}.png`, 310 * MB, 90))]),
    dir("Documents", [...spread(12, (i) => `scan-${i + 1}.pdf`, 420 * MB, 300), dir("Old job", [])]),
    file(".bash_history", 80e3, 1),
  ]), HOME);
}

const tree = build();

const drives: Drive[] = ([
  ["/dev/nvme0n1p2", "System", "/", "btrfs", "SSD", false, 512, 451], ["/dev/sda1", "Archive", "/run/media/sam/Archive", "ext4", "Hard disk", false, 2000, 1390],
  ["/dev/nvme1n1p1", "Games", "/mnt/games", "ext4", "SSD", false, 1000, 938], ["/dev/sdb1", "FIELD-CARD", "/run/media/sam/FIELD-CARD", "exfat", null, true, 128, 41],
  ["/dev/sdc2", "Backup of the old laptop", "/run/media/sam/Backup of the old laptop", "ntfs3", "Hard disk", true, 500, 212], ["/dev/nvme0n1p1", "Boot", "/boot", "vfat", "SSD", false, 1.07, 0.27],
] as const).map(([name, label, mount, fs, medium, removable, total, used]) => ({
  name, label, mount, fs, medium, removable, total_bytes: total * GB, used_bytes: used * GB, available_bytes: (total - used) * GB,
}));

const find = (path: string): TreeNode | null => {
  let at: TreeNode | undefined = tree;
  if (path !== HOME && !path.startsWith(`${HOME}/`)) return null;
  for (const part of path.slice(HOME.length).split("/").filter(Boolean)) at = at?.children.find((c) => c.name === part);
  return at ?? null;
};

const VERSION = /(\d+)\.(\d+)\.(\d+)(-beta\.\d+)?/;
const rankOf = (name: string) => {
  const m = VERSION.exec(name);
  return m ? { key: name.replace(VERSION, "*"), at: Number(m[1]) * 1e6 + Number(m[2]) * 1e3 + Number(m[3]) - (m[4] ? 0.5 : 0), early: Boolean(m[4]) } : null;
};
const behind = (n: TreeNode, among: TreeNode[]) => {
  const mine = n.kind === "image" || n.kind === "video" ? null : rankOf(n.name);
  if (!mine) return 0;
  return among.map((o) => rankOf(o.name)).filter((o) => o && o.key === mine.key && o.at > mine.at && (mine.early || !o.early)).length;
};
const shallow = (n: TreeNode, depth: number): TreeNode => ({ ...n, children: depth > 0 ? n.children.map((c) => ({ ...shallow(c, depth - 1), behind: behind(c, n.children) })) : [] });
const every = (n: TreeNode, out: TreeNode[] = []): TreeNode[] => {
  for (const c of n.children) {
    out.push(c);
    every(c, out);
  }
  return out;
};

function mapOf(n: TreeNode, depth: number, floor: number): TreeNode {
  if (depth === 0) return shallow(n, 0);
  const big = n.children.filter((c) => c.size > floor);
  const small = n.children.filter((c) => c.size <= floor);
  const rest = small.reduce((s, c) => s + c.size, 0);
  const children = big.map((c) => mapOf(c, depth - 1, floor));
  if (rest > 0) children.push({ ...file(`${small.length} smaller items`, rest, 100), path: n.path, child_count: small.length, rest: true });
  return { ...n, children };
}

function search(q: SearchQuery) {
  const only = q.patterns.map((p) => new RegExp(p, "i"));
  const never = q.without.map((p) => new RegExp(p, "i"));
  const has = (s: string, t: string) => s.toLowerCase().includes(t);
  let hits = every(tree).filter((n) => {
    if (q.want ? n.is_dir !== (q.want === "dir") : q.empty ? !n.is_dir : (!(q.terms.length || only.length || q.keep) || q.kinds.length || q.exts.length) && n.is_dir) return false;
    if (!only.every((r) => r.test(n.name)) || never.some((r) => r.test(n.name))) return false;
    if (q.keep && behind(n, find(n.path.slice(0, -n.name.length - 1))?.children ?? []) < q.keep) return false;
    if (q.min && n.size < q.min) return false;
    if (q.max && n.size > q.max) return false;
    if (q.older_days && (!n.newest || NOW - n.newest < q.older_days * DAY)) return false;
    if (q.newer_days && (!n.newest || NOW - n.newest > q.newer_days * DAY)) return false;
    if (q.empty && n.files > 0) return false;
    if (q.kinds.length && !q.kinds.includes(n.kind)) return false;
    if (q.exts.length && !q.exts.some((e) => has(n.name, `.${e}`))) return false;
    if (q.exclude.some((t) => has(n.name, t))) return false;
    return q.terms.every((t) => has(n.name, t)) && q.within.every((w) => has(n.path.slice(0, -n.name.length), w));
  });
  const set = new Set(hits.map((h) => h.path));
  const bytes = hits.filter((h) => ![...set].some((p) => h.path.startsWith(`${p}/`))).reduce((s, h) => s + h.size, 0);
  const count = hits.length;
  hits = hits.sort((a, b) => (q.sort === "name" ? a.name.localeCompare(b.name) : q.sort === "age" ? (a.newest ?? 0) - (b.newest ?? 0) : b.size - a.size));
  return { items: hits.slice(0, q.limit).map((h) => shallow(h, 0)), count, bytes, close: false };
}

const at = (path: string, name?: string, note?: string, picked = true) => {
  const n = find(`${HOME}/${path}`)!;
  return { path: n.path, name: name ?? n.name, size: n.size, note, picked };
};

const category = (id: string, label: string, description: string, safety: "safe" | "review", items: ReturnType<typeof at>[]): SuggestionCategory => ({
  id, label, description, safety, items: items.sort((a, b) => b.size - a.size), total_bytes: items.reduce((s, i) => s + i.size, 0),
});

const suggestions = (): SuggestionCategory[] => [
  category("caches", "Browser and app caches", "Everything in ~/.cache. Apps rebuild these as you use them. Large downloads, like models and packages, start unticked because they're slow to fetch again.", "safe", [
    at(".cache/huggingface", undefined, "Slow to fetch again", false), at(".cache/pip", undefined, "Slow to fetch again", false), at(".cache/paru", undefined, "Slow to fetch again", false),
    at(".cache/mozilla"), at(".cache/spotify"), at(".cache/thumbnails"),
  ]),
  category("installers", "Old installers in Downloads", "Installer files older than 30 days. The apps they installed stay.", "review", [
    at("Downloads/Obsidian-1.6.7.AppImage", undefined, "This is the app itself, not only its installer", false), at("Downloads/steam_latest.deb", undefined, undefined, false),
  ]),
  category("archives", "Old archives in Downloads", "Zip and tar files older than 30 days. Some may be your only backup.", "review", ["photos-backup.zip", "dataset-2023.tar.gz", "fonts.zip"].map((n) => at(`Downloads/${n}`, undefined, undefined, false))),
  category("dev_artifacts", "Packages and build caches", "Dependency folders and build caches that sit next to a project file. Your tools recreate them.", "safe", [
    at("Projects/orrery/target", "orrery/target", "Run cargo build"), at("Projects/tide-tracker/node_modules", "tide-tracker/node_modules", "Run your package manager's install"), at("Projects/tide-tracker/.next", "tide-tracker/.next", "Rebuilt on the next dev or build"),
  ]),
  category("old_large", "Large files, not modified in a year", "Files over 100 MB whose contents haven't changed in over a year. You may still open them.", "review",
    every(tree).filter((n) => !n.is_dir && n.size > 1e8 && NOW - n.newest! > 365 * DAY).slice(0, 50).map((n) => ({ path: n.path, name: n.name, size: n.size, note: undefined, picked: false }))),
  { id: "trash", label: "Already in your Trash", description: "Moving files to the Trash doesn't free space until you empty it.", safety: "review", items: [], total_bytes: 3.34 * GB },
];

const art = (path: string, name: string, what: string, tool: string, back: string, safety: "safe" | "review") => ({ path: `${HOME}/${path}`, name, what, tool, size: find(`${HOME}/${path}`)?.size ?? 4.8 * GB, back, safety });

const report = (): DevReport => {
  const projects = [
    { name: "orrery", days: 400, artifacts: [art("Projects/orrery/target", "target", "Cargo build output", "Rust", "Run cargo build", "safe")] },
    { name: "tide-tracker", days: 8, artifacts: [
      art("Projects/tide-tracker/node_modules", "node_modules", "Installed packages", "Node", "Run your package manager's install", "safe"),
      art("Projects/tide-tracker/.next", ".next", "Next.js build", "Node", "Rebuilt on the next dev or build", "safe"),
      art("Projects/tide-tracker/dist", "dist", "Build output", "Node", "Run the build script", "review"),
    ] },
  ];
  return {
    projects: projects.map((p) => ({ path: `${HOME}/Projects/${p.name}`, name: p.name, tools: [...new Set(p.artifacts.map((a) => a.tool))], touched: NOW - p.days * DAY, size: p.artifacts.reduce((s, a) => s + a.size, 0), artifacts: p.artifacts })),
    stores: [
      art(".cache/huggingface", "Hugging Face", "Downloaded models and datasets", "AI", "Downloaded again on next use, which can take hours", "review"),
      { ...art(".rustup/toolchains/nightly-2025-02-11", "nightly-2025-02-11", "Rust toolchain", "Rust", "rustup toolchain install nightly-2025-02-11", "review"), size: 1.7 * GB },
      { ...art(".cargo/registry", "Cargo registry", "Downloaded crates", "Rust", "Cargo downloads crates again when you build", "safe"), size: 2.6 * GB },
      art(".cache/pip", "pip cache", "Downloads and caches", "Python", "Downloaded or rebuilt when needed", "safe"),
    ].sort((a, b) => b.size - a.size),
  };
};

const apps: InstalledApp[] = ([
  ["pacman", "rust", "1:1.99.1-1", 640], ["pacman", "linux-firmware", "20261111.1-1", 512], ["flatpak", "Kdenlive", "26.12.0", 249], ["pacman", "libreoffice-fresh", "26.8.3-1", 498],
  ["pacman", "firefox", "149.0-1", 262], ["appimage", "Obsidian-1.6.7", "", 118], ["pacman", "python", "3.14.2-1", 79], ["pacman", "glibc", "2.43-2", 48], ["snap", "spotify", "1.2.74", 190], ["flatpak", "GIMP", "3.0.6", 0],
] as const).map(([source, name, version, size]) => ({
  id: `${source}:${name}`, name, detail: source === "flatpak" ? `org.example.${name}` : "", version, size: size * MB, source,
  path: source === "appimage" ? `${HOME}/Downloads/Obsidian-1.6.7.AppImage` : null, trashable: source === "appimage",
  uninstall: source === "appimage" ? null : source === "flatpak" ? `flatpak uninstall org.example.${name}` : source === "snap" ? `sudo snap remove ${name}` : `sudo pacman -Rs ${name}`,
})).sort((a, b) => b.size - a.size);

const queue = new Map<string, QueueItem>();
const snapshot = () => ({ items: [...queue.values()], total_bytes: [...queue.values()].reduce((s, i) => s + i.size, 0) });
let running = 0;

async function scan(id: string, root: string) {
  const mine = ++running;
  const slow = flags.has("slow") ? 60 : 12;
  const progress = (t: number, done: boolean) => {
    const layers = tree.children.map((c, i) => ({ name: c.name, size: c.size * Math.min(1, Math.max(0, t * 1.8 - i * 0.07)), kind: c.kind, is_dir: c.is_dir })).filter((l) => l.size > 0).sort((a, b) => b.size - a.size).slice(0, 14);
    const all = every(tree);
    return { scan_id: id, scanned_paths: Math.round(384120 * t), total_bytes: done ? tree.size : layers.reduce((s, l) => s + l.size, 0), current: all[Math.floor(t * (all.length - 1))]?.path ?? root, layers, denied: done ? 38 : 0, done };
  };
  for (let i = 1; i <= slow; i++) {
    await new Promise((r) => setTimeout(r, 130));
    if (mine !== running) return;
    await emit("scan://progress", progress(i / slow, i === slow));
  }
}

type Args = Record<string, never> & { path: string; paths: string[]; items: QueueItem[]; text: string; depth: number; budget: number; limit: number; query: SearchQuery };

export function installMock() {
  mockWindows("main");
  mockIPC(async (cmd, payload) => {
    const a = (payload ?? {}) as Args;
    switch (cmd) {
      case "app_info":
        return { version: "2.0.0", os: flags.get("os") ?? "linux", home: HOME, sep: "/", trash_name: "Trash", can_undo: true, places: [["Home folder", HOME], ["Downloads", `${HOME}/Downloads`], ["Videos", `${HOME}/Videos`]].map(([label, path]) => ({ label, path })) };
      case "list_drives":
        return flags.has("empty") ? [] : drives;
      case "complete_path": {
        const text = a.text.replace(/^~/, HOME);
        const up = find(text.slice(0, text.lastIndexOf("/")) || "/");
        return (up?.children ?? []).filter((c) => c.is_dir && c.path.toLowerCase().startsWith(text.toLowerCase())).map((c) => c.path).slice(0, 8);
      }
      case "scan_path":
        if (/nope/.test(a.path)) throw `There's nothing at ${a.path}. Check the spelling, or that the drive is connected.`;
        setTimeout(() => void scan(`mock-${running + 1}`, a.path), 30);
        return `mock-${running + 1}`;
      case "cancel_scan":
      case "release_scan":
        running++;
        return null;
      case "get_subtree": {
        const n = find(a.path);
        return n && shallow(n, a.depth);
      }
      case "get_map": {
        const n = find(a.path);
        return n && mapOf(n, a.depth, n.size / 6000);
      }
      case "get_crumbs": {
        const out = [shallow(tree, 0)];
        let path = HOME;
        for (const part of a.path.startsWith(HOME) ? a.path.slice(HOME.length).split("/").filter(Boolean) : []) {
          const n = find((path += `/${part}`));
          if (n?.is_dir) out.push(shallow(n, 0));
        }
        return out;
      }
      case "get_top_files":
        return every(tree).filter((n) => !n.is_dir).sort((x, y) => y.size - x.size).slice(0, a.limit);
      case "search_items":
        return search(a.query);
      case "dev_report":
        return report();
      case "suggest_cleanups":
        return flags.has("clean") ? [] : suggestions();
      case "find_duplicates":
        await new Promise((r) => setTimeout(r, 600));
        return [{ hash: "a", size: 1.1 * GB, keep: `${HOME}/Videos/2024-trip/GOPR1181.mp4`, copies: [`${HOME}/Downloads/GOPR1181.mp4`], reclaimable_bytes: 1.1 * GB }];
      case "list_installed_apps":
        return apps;
      case "get_queue":
        return snapshot();
      case "mark": {
        const refused = [];
        for (const item of a.items) {
          if (item.path === `${HOME}/.local`) {
            refused.push({ path: item.path, name: item.name, reason: "Your Trash lives inside this folder." });
            continue;
          }
          if ([...queue.keys()].some((p) => item.path.startsWith(`${p}/`))) continue;
          for (const p of queue.keys()) if (p.startsWith(`${item.path}/`)) queue.delete(p);
          queue.set(item.path, item);
        }
        return { queue: snapshot(), refused };
      }
      case "unmark":
        a.paths.forEach((p) => queue.delete(p));
        return snapshot();
      case "trash_preflight":
        return a.paths.filter((p) => p.includes("win11")).map((path) => ({ path, reason: "There's no Trash on /mnt/games. Switch to Delete for good, or create a folder you own at /mnt/games/.Trash-1000.", erasable: true }));
      case "delete_paths":
      case "trash_paths": {
        await new Promise((r) => setTimeout(r, 500));
        const all = a.paths.map((p) => queue.get(p)!).filter(Boolean);
        const failed = all.filter((i) => i.name.endsWith(".iso")).map((i) => ({ path: i.path, name: i.name, error: cmd === "delete_paths" ? "You don't have permission to delete this." : "You don't have permission to move this." }));
        const moved = all.filter((i) => !i.name.endsWith(".iso"));
        moved.forEach((m) => queue.delete(m.path));
        return { moved, failed, gone: [], moved_bytes: moved.reduce((s, i) => s + i.size, 0), can_undo: cmd === "trash_paths" };
      }
      case "restore_paths":
        return a.paths.length;
      default:
        return null;
    }
  }, { shouldMockEvents: true });
}
