const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

export function splitBytes(bytes: number): [string, string] {
  let value = bytes;
  let unit = 0;
  while (value >= 999.5 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit < 2 ? 0 : value < 10 ? 2 : value < 100 ? 1 : 0;
  return [value.toFixed(digits), UNITS[unit]];
}

export const formatBytes = (bytes: number) => splitBytes(bytes).join(" ");

export const formatCount = (n: number) => n.toLocaleString("en-US");

export const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;

export const DAY = 86400;

export function daysSince(secs: number | null | undefined): number | null {
  if (!secs) return null;
  return Math.max(0, (Date.now() / 1000 - secs) / DAY);
}

export function formatAge(secs: number | null | undefined): string {
  const days = daysSince(secs);
  if (days === null) return "";
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 45) return `${Math.floor(days)} days`;
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const years = days / 365.25;
  if (years < 2) return "1 year";
  return `${Math.floor(years)} years`;
}

export function formatShare(part: number, whole: number): string {
  if (whole <= 0) return "0%";
  const pct = (part / whole) * 100;
  if (pct > 0 && pct < 0.1) return "under 0.1%";
  return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
}
