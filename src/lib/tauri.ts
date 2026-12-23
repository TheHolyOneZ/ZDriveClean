import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Kind =
  | "video" | "image" | "audio" | "archive" | "disk"
  | "document" | "code" | "program" | "data" | "other";

export interface Drive {
  name: string;
  label: string;
  mount: string;
  fs: string;
  medium: string | null;
  removable: boolean;
  total_bytes: number;
  available_bytes: number;
  used_bytes: number;
}

export interface AppInfo {
  version: string;
  os: "linux" | "macos" | "windows";
  home: string;
  sep: string;
  trash_name: string;
  can_undo: boolean;
  places: { label: string; path: string }[];
}

export interface TreeNode {
  name: string;
  path: string;
  size: number;
  is_dir: boolean;
  child_count: number;
  files: number;
  kind: Kind;
  children: TreeNode[];
  modified: number | null;
  newest: number | null;
  rest?: boolean;
  shared?: boolean;
  behind?: number;
}

export interface ScanLayer { name: string; size: number; kind: Kind; is_dir: boolean }

export interface ScanProgress {
  scan_id: string;
  scanned_paths: number;
  total_bytes: number;
  current: string;
  layers: ScanLayer[];
  denied: number;
  done: boolean;
}

export interface QueueItem { path: string; size: number; name: string }
export interface Queue { items: QueueItem[]; total_bytes: number }
export interface Marked { queue: Queue; refused: { path: string; name: string; reason: string }[] }

export interface CleanupResult {
  moved: { path: string; name: string; size: number }[];
  failed: { path: string; name: string; error: string }[];
  gone: string[];
  moved_bytes: number;
  can_undo: boolean;
}

export interface Blocked { path: string; reason: string; erasable: boolean }

export type Safety = "safe" | "review";

export interface SuggestionItem {
  path: string;
  name: string;
  size: number;
  note?: string;
  picked: boolean;
}

export interface SuggestionCategory {
  id: string;
  label: string;
  description: string;
  safety: Safety;
  items: SuggestionItem[];
  total_bytes: number;
}

export interface DupGroup {
  hash: string;
  size: number;
  keep: string;
  copies: string[];
  reclaimable_bytes: number;
}

export interface SearchQuery {
  terms: string[];
  exclude: string[];
  patterns: string[];
  without: string[];
  kinds: Kind[];
  exts: string[];
  within: string[];
  min?: number;
  max?: number;
  older_days?: number;
  newer_days?: number;
  want?: "file" | "dir";
  empty: boolean;
  keep?: number;
  sort: "match" | "size" | "age" | "name";
  limit: number;
}

export interface Found { items: TreeNode[]; count: number; bytes: number; close: boolean }

export interface Artifact {
  path: string;
  name: string;
  what: string;
  tool: string;
  size: number;
  back: string;
  safety: Safety;
}

export interface Project {
  path: string;
  name: string;
  tools: string[];
  touched: number | null;
  size: number;
  artifacts: Artifact[];
}

export interface DevStore extends Artifact {}
export interface DevReport { projects: Project[]; stores: DevStore[] }

export interface InstalledApp {
  id: string;
  name: string;
  detail: string;
  version: string;
  size: number;
  source: string;
  path: string | null;
  trashable: boolean;
  uninstall: string | null;
}

export const api = {
  appInfo: () => invoke<AppInfo>("app_info"),
  completePath: (text: string) => invoke<string[]>("complete_path", { text }),
  listDrives: () => invoke<Drive[]>("list_drives"),
  scanPath: (path: string) => invoke<string>("scan_path", { path }),
  cancelScan: (scanId: string) => invoke<void>("cancel_scan", { scanId }),
  releaseScan: (scanId: string) => invoke<void>("release_scan", { scanId }),
  getScanTree: (scanId: string) => invoke<TreeNode | null>("get_scan_tree", { scanId }),
  getSubtree: (scanId: string, path: string, depth: number) =>
    invoke<TreeNode | null>("get_subtree", { scanId, path, depth }),
  getMap: (scanId: string, path: string, depth: number, budget: number) =>
    invoke<TreeNode | null>("get_map", { scanId, path, depth, budget }),
  getCrumbs: (scanId: string, path: string) => invoke<TreeNode[]>("get_crumbs", { scanId, path }),
  getTopFiles: (scanId: string, path: string, limit: number) =>
    invoke<TreeNode[]>("get_top_files", { scanId, path, limit }),
  search: (scanId: string, query: SearchQuery) => invoke<Found>("search_items", { scanId, query }),
  devReport: (scanId: string) => invoke<DevReport>("dev_report", { scanId }),
  getQueue: () => invoke<Queue>("get_queue"),
  mark: (items: QueueItem[]) => invoke<Marked>("mark", { items }),
  unmark: (paths: string[]) => invoke<Queue>("unmark", { paths }),
  trashPaths: (paths: string[]) => invoke<CleanupResult>("trash_paths", { paths }),
  deletePaths: (paths: string[]) => invoke<CleanupResult>("delete_paths", { paths }),
  trashPreflight: (paths: string[]) => invoke<Blocked[]>("trash_preflight", { paths }),
  restorePaths: (paths: string[]) => invoke<number>("restore_paths", { paths }),
  openTrash: () => invoke<void>("open_trash"),
  reveal: (path: string) => invoke<void>("open_in_explorer", { path }),
  suggestCleanups: (scanId: string) => invoke<SuggestionCategory[]>("suggest_cleanups", { scanId }),
  findDuplicates: (scanId: string, path: string) => invoke<DupGroup[]>("find_duplicates", { scanId, path }),
  listApps: () => invoke<InstalledApp[]>("list_installed_apps"),
  openUrl: (url: string) => invoke<void>("plugin:opener|open_url", { url }),
};

export function onScanProgress(cb: (progress: ScanProgress) => void): Promise<() => void> {
  return listen<ScanProgress>("scan://progress", (event) => cb(event.payload));
}
