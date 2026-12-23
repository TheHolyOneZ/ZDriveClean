import { create } from "zustand";
import type { Queue, QueueItem } from "../lib/tauri";
import { api } from "../lib/tauri";
import { isInside, parentOf } from "../lib/paths";
import { plural } from "../lib/format";
import { complain, toast } from "./toasts";

export type FlagState = "on" | "inside" | "off";

interface QueueStore {
  items: Map<string, QueueItem>;
  total_bytes: number;
  open: boolean;
  load: () => Promise<void>;
  mark: (items: QueueItem[]) => Promise<void>;
  unmark: (paths: string[]) => Promise<void>;
  toggle: (item: QueueItem) => void;
  toggleAll: (items: QueueItem[]) => Promise<void>;
  stateOf: (path: string) => FlagState;
  setOpen: (open: boolean) => void;
}

const unpack = (q: Queue) => ({ items: new Map(q.items.map((i) => [i.path, i])), total_bytes: q.total_bytes });

export const useQueueStore = create<QueueStore>((set, get) => ({
  items: new Map(),
  total_bytes: 0,
  open: false,

  load: async () => {
    try {
      set(unpack(await api.getQueue()));
    } catch (e) {
      complain(e);
    }
  },

  mark: async (items) => {
    try {
      const { queue, refused } = await api.mark(items.map(({ path, size, name }) => ({ path, size, name })));
      set(unpack(queue));
      if (refused.length === 1) {
        toast({ text: `${refused[0].name} can't be flagged`, detail: refused[0].reason, tone: "danger" });
      } else if (refused.length > 1) {
        toast({ text: `${plural(refused.length, "item")} can't be flagged`, detail: refused[0].reason, tone: "danger" });
      }
    } catch (e) {
      complain(e);
    }
  },

  unmark: async (paths) => {
    try {
      set(unpack(await api.unmark(paths)));
    } catch (e) {
      complain(e);
    }
  },

  toggle: (item) => {
    const state = get().stateOf(item.path);
    if (state === "on") void get().unmark([item.path]);
    else if (state === "off") void get().mark([item]);
    else {
      const parent = [...get().items.keys()].find((p) => isInside(item.path, p));
      toast({
        text: `${item.name} is already covered`,
        detail: "The folder around it is flagged.",
        action: parent ? { label: "Unflag the folder", run: () => void get().unmark([parent]) } : undefined,
      });
    }
  },

  toggleAll: async (list) => {
    const before = [...get().items.values()];
    const { stateOf } = get();
    const off = list.filter((i) => stateOf(i.path) === "off");
    const on = list.filter((i) => stateOf(i.path) === "on");
    if (!off.length && !on.length) {
      toast({ text: "These are already covered", detail: "A folder around them is flagged." });
      return;
    }
    if (off.length) await get().mark(off);
    else await get().unmark(on.map((i) => i.path));
    const changed = off.length ? off.filter((i) => get().stateOf(i.path) !== "off") : on;
    if (changed.length < 2) return;
    toast({
      text: `${plural(changed.length, "item")} ${off.length ? "flagged" : "unflagged"}`,
      action: {
        label: "Undo",
        run: () => {
          const undo = async () => {
            if (off.length) await get().unmark(changed.map((i) => i.path));
            await get().mark(before);
          };
          void undo();
        },
      },
    });
  },

  stateOf: (path) => {
    const { items } = get();
    if (!items.size) return "off";
    if (items.has(path)) return "on";
    let at = path;
    for (let up = parentOf(at); up !== at; up = parentOf(at)) {
      if (items.has(up)) return "inside";
      at = up;
    }
    return "off";
  },

  setOpen: (open) => set({ open }),
}));
