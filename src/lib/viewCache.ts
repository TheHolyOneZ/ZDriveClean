import type { TreeNode } from "./tauri";


const subtrees = new Map<string, TreeNode>();
let topFilesData: TreeNode[] | null = null;

export const viewCache = {
  getSubtree: (key: string): TreeNode | undefined => subtrees.get(key),
  setSubtree: (key: string, node: TreeNode): void => { subtrees.set(key, node); },
  getTopFiles: (): TreeNode[] | null => topFilesData,
  setTopFiles: (files: TreeNode[]): void => { topFilesData = files; },
  clear: (): void => { subtrees.clear(); topFilesData = null; },
};
