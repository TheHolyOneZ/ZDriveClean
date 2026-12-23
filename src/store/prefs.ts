import { create } from "zustand";
import type { ScanLayer } from "../lib/tauri";

export type ThemeChoice = "system" | "dark" | "light";

export interface Survey { when: number; bytes: number; layers: ScanLayer[] }

interface Saved {
  theme: ThemeChoice;
  motion: "full" | "reduced";
  scenes: boolean;
  developer: boolean;
  sidebar: boolean;
  mapShape: "plan" | "relief";
  mapColor: "kind" | "age";
  surveys: Record<string, Survey>;
}

interface Prefs extends Saved {
  tone: "dark" | "light";
  still: boolean;
  set: (patch: Partial<Saved>) => void;
}

const KEY = "zdriveclean.prefs";
const light = window.matchMedia("(prefers-color-scheme: light)");
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

const DEFAULTS: Saved = {
  theme: "system",
  motion: "full",
  scenes: true,
  developer: false,
  sidebar: true,
  mapShape: "plan",
  mapColor: "kind",
  surveys: {},
};

function read(): Saved {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

function derive(s: Saved) {
  const tone = s.theme === "system" ? (light.matches ? "light" : "dark") : s.theme;
  const still = s.motion === "reduced" || calm.matches;
  document.documentElement.dataset.theme = tone;
  document.documentElement.dataset.motion = still ? "reduced" : "full";
  return { tone, still } as const;
}

const first = read();

export const usePrefs = create<Prefs>((set, get) => ({
  ...first,
  ...derive(first),
  set: (patch) => {
    const { theme, motion, scenes, developer, sidebar, mapShape, mapColor, surveys } = { ...get(), ...patch };
    const saved: Saved = { theme, motion, scenes, developer, sidebar, mapShape, mapColor, surveys };
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {}
    set({ ...saved, ...derive(saved) });
  },
}));

const refresh = () => usePrefs.setState(derive(usePrefs.getState()));
light.addEventListener("change", refresh);
calm.addEventListener("change", refresh);
