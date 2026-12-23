import { create } from "zustand";

export interface Toast {
  id: number;
  text: string;
  detail?: string;
  tone?: "plain" | "danger";
  action?: { label: string; run: () => void };
}

interface ToastStore {
  list: Toast[];
  push: (t: Omit<Toast, "id">) => void;
  drop: (id: number) => void;
  settle: () => void;
}

let next = 1;

export const useToasts = create<ToastStore>((set, get) => ({
  list: [],
  push: (t) => {
    const id = next++;
    set((s) => ({ list: [...s.list.slice(-2), { ...t, id }] }));
    window.setTimeout(() => get().drop(id), t.action || t.tone === "danger" ? 9000 : 4500);
  },
  drop: (id) => set((s) => ({ list: s.list.filter((t) => t.id !== id) })),
  settle: () => set((s) => ({ list: s.list.filter((t) => !t.action) })),
}));

export const toast = (t: Omit<Toast, "id">) => useToasts.getState().push(t);

export const complain = (e: unknown) => toast({ text: String(e instanceof Error ? e.message : e), tone: "danger" });
