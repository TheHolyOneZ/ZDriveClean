import type { Kind } from "./tauri";

export type Rock = "video" | "image" | "audio" | "archive" | "text" | "program" | "data" | "other";

export const ROCKS: Rock[] = ["video", "image", "audio", "archive", "text", "program", "data", "other"];

export const ROCK_LABEL: Record<Rock, string> = {
  video: "Video",
  image: "Pictures",
  audio: "Audio",
  archive: "Archives and disk images",
  text: "Documents and code",
  program: "Programs",
  data: "App data",
  other: "Everything else",
};

const ROCK_OF: Record<Kind, Rock> = {
  video: "video",
  image: "image",
  audio: "audio",
  archive: "archive",
  disk: "archive",
  document: "text",
  code: "text",
  program: "program",
  data: "data",
  other: "other",
};

export const KIND_LABEL: Record<Kind, string> = {
  video: "Video",
  image: "Picture",
  audio: "Audio",
  archive: "Archive",
  disk: "Disk image",
  document: "Document",
  code: "Code",
  program: "Program",
  data: "App data",
  other: "Other",
};

export const rockOf = (kind: Kind): Rock => ROCK_OF[kind] ?? "other";

export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

let probe: CanvasRenderingContext2D | null = null;

export function tokenRgb(name: string): string {
  probe ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const el = document.createElement("i");
  el.style.color = `var(${name})`;
  document.body.append(el);
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = getComputedStyle(el).color;
  el.remove();
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

export function rockColors(): Record<Rock, string> {
  return Object.fromEntries(ROCKS.map((r) => [r, token(`--rock-${r}`)])) as Record<Rock, string>;
}

export const AGE_STEPS = [
  { upTo: 30, label: "This month" },
  { upTo: 182, label: "6 months" },
  { upTo: 365, label: "1 year" },
  { upTo: 1095, label: "3 years" },
  { upTo: Infinity, label: "Longer" },
];

export const ageColors = () => AGE_STEPS.map((_, i) => token(`--age-${i}`));

export function ageStep(days: number | null): number {
  if (days === null) return 0;
  return AGE_STEPS.findIndex((s) => days < s.upTo);
}

function luminance(hex: string): number {
  const part = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}

export function inkOn(hex: string): string {
  const l = luminance(hex);
  return 1.05 / (l + 0.05) > (l + 0.05) / 0.053 ? token("--rock-light-ink") : token("--rock-dark-ink");
}

const tiles = new Map<string, CanvasPattern | null>();

export function hatch(ctx: CanvasRenderingContext2D, rock: Rock, ink: string, scale: number): CanvasPattern | null {
  const key = `${rock}:${ink}:${scale}`;
  if (tiles.has(key)) return tiles.get(key)!;
  const size = 12;
  const tile = document.createElement("canvas");
  tile.width = tile.height = size * scale;
  const t = tile.getContext("2d")!;
  t.scale(scale, scale);
  t.strokeStyle = t.fillStyle = ink;
  t.lineWidth = 1;
  const line = (...points: number[]) => {
    t.beginPath();
    for (let i = 0; i < points.length; i += 4) {
      t.moveTo(points[i], points[i + 1]);
      t.lineTo(points[i + 2], points[i + 3]);
    }
    t.stroke();
  };
  if (rock === "video") line(-3, 3, 3, -3, 0, 12, 12, 0, 9, 15, 15, 9);
  if (rock === "data") line(-3, 9, 3, 15, 0, 0, 12, 12, 9, -3, 15, 3);
  if (rock === "audio") line(1, 3.5, 6, 3.5, 7, 9.5, 12, 9.5);
  if (rock === "text") line(0, 3.5, 12, 3.5, 0, 9.5, 12, 9.5);
  if (rock === "archive") line(0, 0.5, 12, 0.5, 0, 6.5, 12, 6.5, 3.5, 0, 3.5, 6, 9.5, 6, 9.5, 12);
  if (rock === "program") line(1, 3.5, 5, 3.5, 3, 1.5, 3, 5.5, 7, 9.5, 11, 9.5, 9, 7.5, 9, 11.5);
  if (rock === "image") {
    for (const [x, y] of [[3, 3], [9, 9]]) {
      t.beginPath();
      t.arc(x, y, 1.1, 0, Math.PI * 2);
      t.fill();
    }
  }
  const pattern = rock === "other" ? null : ctx.createPattern(tile, "repeat");
  pattern?.setTransform(new DOMMatrix().scale(1 / scale));
  tiles.set(key, pattern);
  return pattern;
}

export function tape(ctx: CanvasRenderingContext2D, scale: number): CanvasPattern | null {
  const [base, flag] = [token("--raised"), token("--flag")];
  const key = `tape:${base}:${flag}:${scale}`;
  if (tiles.has(key)) return tiles.get(key)!;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 14 * scale;
  const t = tile.getContext("2d")!;
  t.scale(scale, scale);
  t.fillStyle = base;
  t.fillRect(0, 0, 14, 14);
  t.strokeStyle = flag;
  t.globalAlpha = 0.72;
  t.lineWidth = 3.4;
  t.beginPath();
  for (const shift of [-14, 0, 14]) {
    t.moveTo(shift - 3, 17);
    t.lineTo(shift + 17, -3);
  }
  t.stroke();
  const pattern = ctx.createPattern(tile, "repeat");
  pattern?.setTransform(new DOMMatrix().scale(1 / scale));
  tiles.set(key, pattern);
  return pattern;
}
