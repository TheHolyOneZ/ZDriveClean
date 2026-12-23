import { create } from "zustand";
import type { ScanProgress, TreeNode } from "../lib/tauri";
import { api, onScanProgress } from "../lib/tauri";
import { clearCache } from "../lib/cache";
import { usePrefs } from "./prefs";

export type ViewType = "browser" | "treemap" | "sunburst" | "largest" | "apps" | "search" | "developer";
type ScanStatus = "idle" | "scanning" | "done" | "error";

interface ScanStore {
  scanId: string | null;
  status: ScanStatus;
  progress: ScanProgress | null;
  requested: string;
  expected: number | null;
  scanRoot: string | null;
  breadcrumb: TreeNode[];
  denied: number;
  error: string | null;
  view: ViewType;
  searchText: string;

  start: (path: string, expected?: number | null, resume?: string | null) => Promise<void>;
  rescan: () => void;
  leave: () => void;
  go: (path: string, view?: ViewType) => Promise<void>;
  up: () => void;
  setView: (view: ViewType) => void;
  search: (text: string) => void;
}

const blank = {
  scanId: null,
  progress: null,
  scanRoot: null,
  breadcrumb: [] as TreeNode[],
  denied: 0,
  error: null,
};

let resumeAt: string | null = null;

export const useScanStore = create<ScanStore>((set, get) => ({
  ...blank,
  status: "idle",
  requested: "",
  expected: null,
  view: "browser",
  searchText: "",

  start: async (path, expected = null, resume = null) => {
    clearCache();
    resumeAt = resume;
    set({ ...blank, status: "scanning", requested: path, expected });
    try {
      const scanId = await api.scanPath(path);
      if (get().status === "scanning" && get().requested === path) set({ scanId });
      else void api.releaseScan(scanId);
    } catch (e) {
      set({ status: "error", error: String(e) });
    }
  },

  rescan: () => {
    const { scanRoot, requested, expected, breadcrumb } = get();
    void get().start(scanRoot ?? requested, expected, breadcrumb[breadcrumb.length - 1]?.path ?? null);
  },

  leave: () => {
    const { scanId } = get();
    if (scanId) void api.releaseScan(scanId);
    clearCache();
    set({ ...blank, status: "idle", requested: "", expected: null, searchText: "" });
  },

  go: async (path, view) => {
    const { scanId } = get();
    if (!scanId) return;
    const breadcrumb = await api.getCrumbs(scanId, path);
    if (breadcrumb.length) set({ breadcrumb, ...(view ? { view } : {}) });
  },

  up: () => {
    const { breadcrumb } = get();
    if (breadcrumb.length > 1) set({ breadcrumb: breadcrumb.slice(0, -1) });
  },

  setView: (view) => set({ view }),
  search: (searchText) => set({ searchText, view: "search" }),
}));

export const useHere = () => useScanStore((s) => s.breadcrumb[s.breadcrumb.length - 1] ?? null);

export function watchScans(): () => void {
  let live = true;
  let stop: (() => void) | null = null;
  void onScanProgress((p) => {
    const s = useScanStore.getState();
    if (s.status !== "scanning" || (s.scanId && s.scanId !== p.scan_id)) return;
    useScanStore.setState({ progress: p, scanId: p.scan_id });
    if (!p.done) return;
    void api.getCrumbs(p.scan_id, resumeAt ?? "").then((breadcrumb) => {
      const now = useScanStore.getState();
      if (now.scanId !== p.scan_id || now.status !== "scanning" || !breadcrumb.length) return;
      const root = breadcrumb[0];
      const prefs = usePrefs.getState();
      const surveys = { ...prefs.surveys, [root.path]: { when: Date.now(), bytes: root.size, layers: p.layers } };
      const kept = Object.entries(surveys).sort((a, b) => b[1].when - a[1].when).slice(0, 12);
      prefs.set({ surveys: Object.fromEntries(kept) });
      window.setTimeout(() => {
        if (useScanStore.getState().scanId !== p.scan_id) return;
        useScanStore.setState({ breadcrumb, scanRoot: root.path, denied: p.denied, status: "done" });
      }, prefs.still ? 0 : 650);
    });
  }).then((fn) => {
    if (live) stop = fn;
    else fn();
  });
  return () => {
    live = false;
    stop?.();
  };
}
