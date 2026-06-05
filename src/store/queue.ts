import { create } from "zustand";
import type { QueueItem } from "../lib/tauri";
import { api } from "../lib/tauri";

interface QueueStore {
  items: Map<string, QueueItem>;
  total_bytes: number;
  loaded: boolean;

  load: () => Promise<void>;
  mark: (path: string, size: number, name: string) => Promise<void>;
  unmark: (path: string) => Promise<void>;
  isMarked: (path: string) => boolean;
}

export const useQueueStore = create<QueueStore>((set, get) => ({
  items: new Map(),
  total_bytes: 0,
  loaded: false,

  load: async () => {
    const q = await api.getQueue();
    const map = new Map<string, QueueItem>();
    for (const item of q.items) {
      map.set(item.path, item);
    }
    set({ items: map, total_bytes: q.total_bytes, loaded: true });
  },

  mark: async (path, size, name) => {
    await api.mark(path, size, name);
    set((state) => {
      const next = new Map(state.items);
      next.set(path, { path, size, name });
      const total = Array.from(next.values()).reduce((s, i) => s + i.size, 0);
      return { items: next, total_bytes: total };
    });
  },

  unmark: async (path) => {
    await api.unmark(path);
    set((state) => {
      const next = new Map(state.items);
      next.delete(path);
      const total = Array.from(next.values()).reduce((s, i) => s + i.size, 0);
      return { items: next, total_bytes: total };
    });
  },

  isMarked: (path) => get().items.has(path),
}));
