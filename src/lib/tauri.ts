import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Drive {
  name: string;
  mount: string;
  total_bytes: number;
  available_bytes: number;
  used_bytes: number;
}

export interface TreeNode {
  name: string;
  path: string;
  size: number;
  is_dir: boolean;
  child_count: number;
  children: TreeNode[];
  modified: number | null;
}

export interface ScanProgress {
  scan_id: string;
  scanned_paths: number;
  total_bytes: number;
  done: boolean;
}

export interface QueueItem {
  path: string;
  size: number;
  name: string;
}

export interface Queue {
  items: QueueItem[];
  total_bytes: number;
}

export interface CleanupResult {
  deleted: string[];
  failed: { path: string; error: string }[];
  reclaimed_bytes: number;
}

export interface SuggestionItem {
  path: string;
  name: string;
  size: number;
}

export interface SuggestionCategory {
  id: string;
  label: string;
  description: string;
  safety: "safe" | "review";
  items: SuggestionItem[];
  total_bytes: number;
}

export interface DupGroup {
  hash: string;
  size: number;
  paths: string[];
  reclaimable_bytes: number;
}

export const api = {
  listDrives: () => invoke<Drive[]>("list_drives"),
  scanPath: (path: string) => invoke<string>("scan_path", { path }),
  openInExplorer: (path: string) => invoke<void>("open_in_explorer", { path }),
  cancelScan: (scanId: string) => invoke<void>("cancel_scan", { scanId }),
  getScanTree: (scanId: string) => invoke<TreeNode | null>("get_scan_tree", { scanId }),
  getSubtree: (scanId: string, path: string, depth?: number) =>
    invoke<TreeNode | null>("get_subtree", { scanId, path, depth: depth ?? null }),
  getTopFiles: (scanId: string, path: string, limit: number) =>
    invoke<TreeNode[]>("get_top_files", { scanId, path, limit }),
  mark: (path: string, size: number, name: string) =>
    invoke<void>("mark", { path, size, name }),
  unmark: (path: string) => invoke<void>("unmark", { path }),
  getQueue: () => invoke<Queue>("get_queue"),
  isMarked: (path: string) => invoke<boolean>("is_marked", { path }),
  executeCleanup: () => invoke<CleanupResult>("execute_cleanup"),
  suggestCleanups: (scanId: string, scanRoot: string) =>
    invoke<SuggestionCategory[]>("suggest_cleanups", { scanId, scanRoot }),
  trashPaths: (paths: string[]) =>
    invoke<CleanupResult>("trash_paths", { paths }),
  findDuplicates: (scanId: string, path: string) =>
    invoke<DupGroup[]>("find_duplicates", { scanId, path }),
};

export function onScanProgress(
  cb: (progress: ScanProgress) => void
): Promise<() => void> {
  return listen<ScanProgress>("scan://progress", (event) => cb(event.payload));
}
