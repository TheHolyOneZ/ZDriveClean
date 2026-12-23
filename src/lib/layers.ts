import type { ScanLayer } from "./tauri";
import { rockOf, type Rock } from "./kinds";

export interface Stratum { name: string; size: number; share: number; rock: Rock }

export function toStrata(layers: ScanLayer[], total: number, keep = 9): Stratum[] {
  if (total <= 0) return [];
  const shown = layers.filter((l) => l.size / total > 0.004).slice(0, keep);
  const strata = shown.map((l) => ({ name: l.name, size: l.size, share: l.size / total, rock: rockOf(l.kind) }));
  const left = total - shown.reduce((s, l) => s + l.size, 0);
  if (left / total > 0.002) strata.push({ name: "Everything else", size: left, share: left / total, rock: "other" });
  return strata;
}
