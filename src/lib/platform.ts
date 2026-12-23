import { getCurrentWindow } from "@tauri-apps/api/window";
import { create } from "zustand";
import type { AppInfo } from "./tauri";
import { api } from "./tauri";
import { setPathStyle } from "./paths";

const guess: AppInfo["os"] = /Mac/i.test(navigator.userAgent) ? "macos" : /Windows/i.test(navigator.userAgent) ? "windows" : "linux";

export const useApp = create<AppInfo>(() => ({
  version: "",
  os: guess,
  home: "",
  sep: guess === "windows" ? "\\" : "/",
  trash_name: guess === "windows" ? "Recycle Bin" : "Trash",
  can_undo: guess !== "macos",
  places: [],
}));

export async function loadApp() {
  const info = await api.appInfo();
  setPathStyle(info);
  document.documentElement.dataset.os = info.os;
  useApp.setState(info);
}

export const mod = (key: string) => (useApp.getState().os === "macos" ? `⌘${key}` : `Ctrl+${key}`);

const quietly = (p: Promise<unknown>) => void p.catch(() => undefined);

export const win = {
  minimize: () => quietly(getCurrentWindow().minimize()),
  toggleMaximize: () => quietly(getCurrentWindow().toggleMaximize()),
  close: () => quietly(getCurrentWindow().close()),
  isMaximized: () => getCurrentWindow().isMaximized().catch(() => false),
  onResized: (fn: () => void) => getCurrentWindow().onResized(fn).catch(() => () => undefined),
  onDrop: (fn: (e: { type: string; paths?: string[] }) => void) =>
    getCurrentWindow()
      .onDragDropEvent((e) => fn(e.payload as { type: string; paths?: string[] }))
      .catch(() => () => undefined),
};
