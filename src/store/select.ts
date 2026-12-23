import { useEffect } from "react";
import { create } from "zustand";
import { parentOf } from "../lib/paths";
import { useApp } from "../lib/platform";

export interface Picked { path: string; size: number; name: string }

interface SelectStore {
  items: Map<string, Picked>;
  scope: Picked[];
  anchor: string | null;
  span: string[];
  flip: (item: Picked) => void;
  reach: (item: Picked) => void;
  add: (items: Picked[]) => void;
  drop: (items: Picked[]) => void;
  hold: (path: string) => void;
  clear: () => void;
  look: (scope: Picked[]) => void;
}

const slim = ({ path, size, name }: Picked): Picked => ({ path, size, name });

export const useSelectStore = create<SelectStore>((set, get) => ({
  items: new Map(),
  scope: [],
  anchor: null,
  span: [],

  flip: (item) => {
    const items = new Map(get().items);
    if (!items.delete(item.path)) items.set(item.path, slim(item));
    set({ items, anchor: item.path, span: [] });
  },

  reach: (item) => {
    const { scope, anchor, span } = get();
    const from = scope.findIndex((i) => i.path === anchor);
    const to = scope.findIndex((i) => i.path === item.path);
    if (to < 0) return;
    if (from < 0) {
      get().flip(item);
      return;
    }
    const items = new Map(get().items);
    for (const path of span) items.delete(path);
    const next: string[] = [];
    for (const i of scope.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      if (items.has(i.path)) continue;
      items.set(i.path, slim(i));
      next.push(i.path);
    }
    set({ items, span: next });
  },

  add: (list) => {
    const items = new Map(get().items);
    for (const i of list) items.set(i.path, slim(i));
    set({ items, span: [] });
  },

  drop: (list) => {
    const items = new Map(get().items);
    for (const i of list) items.delete(i.path);
    set({ items, span: [] });
  },

  hold: (path) => set({ anchor: path, span: [] }),

  clear: () => {
    if (get().items.size || get().anchor) set({ items: new Map(), anchor: null, span: [] });
  },

  look: (scope) => {
    const { items } = get();
    if (!items.size) {
      set({ scope });
      return;
    }
    const seen = new Set(scope.map((i) => i.path));
    set({ scope, items: new Map([...items].filter(([path]) => seen.has(path))) });
  },
}));

export function netSize(items: Map<string, Picked>): number {
  let sum = 0;
  for (const item of items.values()) {
    let at = item.path;
    let covered = false;
    for (let up = parentOf(at); up !== at; up = parentOf(at)) {
      at = up;
      if (items.has(at)) {
        covered = true;
        break;
      }
    }
    if (!covered) sum += item.size;
  }
  return sum;
}

interface Keys { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }

export const holds = (e: Keys) => (useApp.getState().os === "macos" ? e.metaKey : e.ctrlKey);

export const picks = (e: Keys) => e.shiftKey || holds(e);

export function pickWith(e: Keys, item: Picked): boolean {
  const s = useSelectStore.getState();
  if (e.shiftKey) s.reach(item);
  else if (holds(e)) s.flip(item);
  else {
    s.hold(item.path);
    return false;
  }
  return true;
}

export function useScope(items: Picked[]) {
  useEffect(() => useSelectStore.getState().look(items), [items]);
  useEffect(() => () => {
    useSelectStore.getState().clear();
    useSelectStore.setState({ scope: [] });
  }, []);
}
