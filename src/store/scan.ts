import { create } from "zustand";
import type { TreeNode, ScanProgress } from "../lib/tauri";

type ScanStatus = "idle" | "scanning" | "preparing" | "done" | "error";

interface ScanStore {
  scanId: string | null;
  status: ScanStatus;
  progress: ScanProgress | null;
  tree: TreeNode | null;
  currentPath: string | null;
  scanRoot: string | null;
  breadcrumb: TreeNode[];
  error: string | null;

  setScanId: (id: string) => void;
  setStatus: (s: ScanStatus) => void;
  setProgress: (p: ScanProgress) => void;
  setTree: (tree: TreeNode) => void;
  setError: (e: string | null) => void;
  navigateTo: (node: TreeNode) => void;
  navigateUp: () => void;
  navigateToIndex: (index: number) => void;
  reset: () => void;
}

export const useScanStore = create<ScanStore>((set) => ({
  scanId: null,
  status: "idle",
  progress: null,
  tree: null,
  currentPath: null,
  scanRoot: null,
  breadcrumb: [],
  error: null,

  setScanId: (id) => set({ scanId: id }),
  setStatus: (status) => set({ status }),
  setProgress: (progress) => set({ progress }),
  setError: (error) => set({ error }),

  setTree: (tree) =>
    set({
      tree,
      currentPath: tree.path,
      scanRoot: tree.path,
      breadcrumb: [tree],
    }),

  navigateTo: (node) =>
    set((state) => ({
      currentPath: node.path,
      breadcrumb: [...state.breadcrumb, node],
    })),

  navigateUp: () =>
    set((state) => {
      if (state.breadcrumb.length <= 1) return state;
      const newCrumb = state.breadcrumb.slice(0, -1);
      return {
        currentPath: newCrumb[newCrumb.length - 1].path,
        breadcrumb: newCrumb,
      };
    }),

  navigateToIndex: (index) =>
    set((state) => {
      const newCrumb = state.breadcrumb.slice(0, index + 1);
      return {
        currentPath: newCrumb[newCrumb.length - 1].path,
        breadcrumb: newCrumb,
      };
    }),

  reset: () =>
    set({
      scanId: null,
      status: "idle",
      progress: null,
      tree: null,
      currentPath: null,
      scanRoot: null,
      breadcrumb: [],
      error: null,
    }),
}));
