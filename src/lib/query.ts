import type { Kind, SearchQuery } from "./tauri";
import { KIND_LABEL } from "./kinds";
import { formatBytes } from "./format";
import { globSource, isGlob, readRules } from "./pattern";

const round = (n: number) => formatBytes(n).replace(/\.0+(?= )/, "");

export interface Chip { label: string; from: number; to: number; broken?: boolean }
export interface Parsed { query: SearchQuery; chips: Chip[]; broken: boolean }

const SIZE: Record<string, number> = {
  b: 1, k: 1e3, kb: 1e3, m: 1e6, mb: 1e6, g: 1e9, gb: 1e9, gig: 1e9, gigs: 1e9, t: 1e12, tb: 1e12,
};

const SPAN: Record<string, number> = {
  d: 1, day: 1, days: 1, w: 7, week: 7, weeks: 7, mo: 30, month: 30, months: 30, y: 365, year: 365, years: 365,
};

const WORDS: Record<string, Kind[]> = {
  video: ["video"], videos: ["video"], movie: ["video"], movies: ["video"], film: ["video"], films: ["video"],
  image: ["image"], images: ["image"], picture: ["image"], pictures: ["image"], photo: ["image"], photos: ["image"],
  audio: ["audio"], music: ["audio"], songs: ["audio"],
  archive: ["archive"], archives: ["archive"], zips: ["archive"],
  iso: ["disk"], isos: ["disk"], vm: ["disk"], vms: ["disk"], disk: ["disk"], "disk images": ["disk"], "virtual machines": ["disk"],
  document: ["document"], documents: ["document"], docs: ["document"], pdfs: ["document"],
  code: ["code"], source: ["code"],
  program: ["program"], programs: ["program"], installer: ["program"], installers: ["program"], binaries: ["program"],
  data: ["data"], databases: ["data"], models: ["data"], logs: ["data"],
  other: ["other"],
};

const EXT_WORDS: Record<string, string[]> = { logs: ["log"], pdfs: ["pdf"], isos: ["iso"], databases: ["db", "sqlite", "sqlite3"] };

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(kb|mb|gb|tb|k|m|g|t|gigs?|b)`;
const TIME = String.raw`(days?|weeks?|months?|mo|years?|d|w|y)`;

const ago = (days: number) => {
  if (days % 365 === 0) return days === 365 ? "a year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "a month" : `${days / 30} months`;
  if (days % 7 === 0) return days === 7 ? "a week" : `${days / 7} weeks`;
  return days === 1 ? "a day" : `${days} days`;
};

export const emptyQuery = (): SearchQuery => ({
  terms: [], exclude: [], patterns: [], without: [], kinds: [], exts: [], within: [], empty: false, sort: "size", limit: 2000,
});

export function parseQuery(input: string): Parsed {
  const query = emptyQuery();
  const chips: Chip[] = [];
  let text = input;

  const take = (pattern: string, use: (m: RegExpExecArray) => string | null) => {
    const re = new RegExp(String.raw`(?<=^|\s)(?:${pattern})(?=\s|$)`, "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
      const label = use(match);
      if (label === null) continue;
      const from = match.index;
      const to = from + match[0].length;
      chips.push({ label, from, to });
      text = text.slice(0, from) + " ".repeat(to - from) + text.slice(to);
    }
  };

  const bytes = (n: string, unit: string) => parseFloat(n.replace(",", ".")) * SIZE[unit.toLowerCase()];
  const days = (n: string | undefined, unit: string) => Math.max(1, Math.round((n ? parseFloat(n) : 1) * SPAN[unit.toLowerCase()]));
  const unquote = (v: string) => v.replace(/^"|"$/g, "").toLowerCase();

  for (const m of [...text.matchAll(/(?<=^|\s)-?\/(?:\\.|[^/\\])+(?:\/i?(?=\s|$)|$)/g)]) {
    const [rule] = readRules(m[0]);
    if (!rule) continue;
    const from = m.index;
    const to = from + m[0].trimEnd().length;
    if (!rule.broken) (rule.not ? query.without : query.patterns).push(rule.source);
    const body = `/${rule.source}/`;
    chips.push({ label: rule.broken ? `${body} isn't finished` : `${rule.not ? "Without" : "Matches"} ${body}`, from, to, broken: rule.broken });
    text = text.slice(0, from) + " ".repeat(to - from) + text.slice(to);
  }
  take(String.raw`(?:old|older|outdated|previous|past) (?:versions?|releases?|builds?)`, () => {
    query.keep ??= 1;
    return "Old versions";
  });
  take(String.raw`(?:keep(?:ing)?|except|but)(?: for)?:?\s*(?:the\s+)?(?:(?:newest|latest|last)(?:\s+(\d+))?|(\d+)(?:\s+(?:newest|latest|versions?))?)`, (m) => {
    query.keep = Math.min(99, Math.max(1, Number(m[1] ?? m[2] ?? 1)));
    return query.keep === 1 ? "Newest one stays" : `Newest ${query.keep} stay`;
  });
  take(String.raw`(?:in|under|inside):("[^"]+"|\S+)`, (m) => {
    query.within.push(unquote(m[1]));
    return `In ${unquote(m[1])}`;
  });
  take(String.raw`(?:type|kind):(\w+)`, (m) => {
    const kinds = WORDS[m[1].toLowerCase()];
    if (!kinds) return null;
    query.kinds.push(...kinds);
    return KIND_LABEL[kinds[0]];
  });
  take(String.raw`ext:(\S+)`, (m) => {
    const list = m[1].toLowerCase().split(",").map((e) => e.replace(/^\*?\./, "")).filter(Boolean);
    query.exts.push(...list);
    return list.map((e) => `.${e}`).join(", ");
  });
  take(String.raw`(?:not (?:modified|changed|touched|used) (?:in|for)|untouched for|older than|older:|>|over)\s*(?:(\d+|an?|the last)\s*)?${TIME}(?: old)?`, (m) => {
    const n = m[1] && /^\d/.test(m[1]) ? m[1] : undefined;
    query.older_days = days(n, m[2]);
    return `Not changed in ${ago(query.older_days)}`;
  });
  take(String.raw`(?:newer than|newer:|(?:modified |changed )?(?:in the )?(?:last|past)|<)\s*(?:(\d+)\s*)?${TIME}`, (m) => {
    query.newer_days = days(m[1], m[2]);
    return `Changed in the last ${ago(query.newer_days).replace(/^an? /, "")}`;
  });
  take("today", () => {
    query.newer_days = 1;
    return "Changed today";
  });
  take(String.raw`(?:size:)?(?:>=?|over|above|larger than|bigger than|more than|at least|min:)\s*${NUM}\s*${UNIT}`, (m) => {
    query.min = bytes(m[1], m[2]);
    return `Over ${round(query.min)}`;
  });
  take(String.raw`(?:size:)?(?:<=?|under|below|smaller than|less than|max:)\s*${NUM}\s*${UNIT}`, (m) => {
    query.max = bytes(m[1], m[2]);
    return `Under ${round(query.max)}`;
  });
  take(String.raw`(?:is:)?empty(?: folders?| files?)?`, (m) => {
    query.empty = true;
    if (/files?$/i.test(m[0])) query.want = "file";
    return query.want === "file" ? "Empty files" : "Empty folders";
  });
  take(String.raw`is:(folder|dir|file)|(?<=^\s*)(folders|files)`, (m) => {
    query.want = /^f(older)|^d/i.test(m[1] ?? m[2]) ? "dir" : "file";
    return query.want === "dir" ? "Folders" : "Files";
  });
  take(String.raw`(?:big|large|huge)`, () => {
    if (query.min !== undefined) return "Large";
    query.min = 100e6;
    return "Over 100 MB";
  });
  take("old", () => {
    if (query.older_days !== undefined) return "Old";
    query.older_days = 365;
    return "Not changed in a year";
  });
  take(String.raw`(?:in|under|inside|from)\s+(?:my\s+|the\s+)?("[^"]+"|[^\s"]+)(?:\s+folder)?`, (m) => {
    query.within.push(unquote(m[1]));
    return `In ${unquote(m[1])}`;
  });
  take(String.raw`disk images|virtual machines|${Object.keys(WORDS).filter((w) => !w.includes(" ") && w !== "other").join("|")}`, (m) => {
    const word = m[0].toLowerCase();
    if (EXT_WORDS[word]) {
      query.exts.push(...EXT_WORDS[word]);
      return EXT_WORDS[word].map((e) => `.${e}`).join(", ");
    }
    query.kinds.push(...WORDS[word]);
    return KIND_LABEL[WORDS[word][0]];
  });
  take(String.raw`\*?\.([a-z0-9]{1,10})`, (m) => {
    query.exts.push(m[1].toLowerCase());
    return `.${m[1].toLowerCase()}`;
  });
  take(String.raw`(?:-|without |excluding |except (?:for )?)("[^"]+"|[^\s"]+)`, (m) => {
    const word = unquote(m[1]);
    if (isGlob(word)) query.without.push(globSource(word));
    else query.exclude.push(word);
    return `Without ${word}`;
  });
  take(String.raw`[^\s"]*[*?][^\s"]*`, (m) => {
    if (!/[^*?]/.test(m[0])) return null;
    query.patterns.push(globSource(m[0]));
    return `Like ${m[0]}`;
  });
  take(String.raw`"([^"]+)"`, (m) => {
    query.terms.push(m[1].toLowerCase());
    return `Named "${m[1]}"`;
  });

  const structured = chips.length > 0;
  for (const match of text.matchAll(/\S+/g)) {
    const word = match[0].toLowerCase();
    if (structured && /^(and|or|the|that|which|are|is|all|my|with|than|files?|folders?|items?|stuff|things?|by|of|not|modified)$/.test(word)) continue;
    query.terms.push(word.replace(/"/g, ""));
  }
  query.terms = query.terms.filter(Boolean);
  chips.sort((a, b) => a.from - b.from);
  return { query, chips, broken: chips.some((c) => c.broken) };
}

export function withoutChip(input: string, chip: Chip): string {
  return (input.slice(0, chip.from) + input.slice(chip.to)).replace(/\s+/g, " ").trim();
}
