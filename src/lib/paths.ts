import type { AppInfo } from "./tauri";

let sep = "/";
let home = "";

export function setPathStyle(info: AppInfo) {
  sep = info.sep;
  home = info.home;
}

export const pathSep = () => sep;

export function isInside(child: string, parent: string): boolean {
  if (child.length <= parent.length || !child.startsWith(parent)) return false;
  return parent.endsWith(sep) || child.startsWith(sep, parent.length);
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function parentOf(path: string): string {
  const cut = path.lastIndexOf(sep);
  if (cut < 0) return path;
  const up = path.slice(0, cut);
  if (up === "") return sep;
  return /^[A-Za-z]:$/.test(up) ? up + sep : up;
}

export function tidy(path: string): string {
  if (home && path === home) return "~";
  return home && isInside(path, home) ? `~${path.slice(home.length)}` : path;
}
