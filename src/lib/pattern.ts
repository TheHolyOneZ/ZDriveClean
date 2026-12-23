export interface Rule {
  source: string;
  shown: string;
  not: boolean;
  kind: "text" | "glob" | "regex";
  broken: boolean;
}

export interface Matcher {
  rules: Rule[];
  problem: boolean;
  test: (name: string, path?: string) => boolean;
}

const TOKEN = /(?<=^|\s)([-!]?)(?:\/((?:\\.|[^/\\])+)(?:\/i?(?=\s|$)|$)|"([^"]+)"?|(\S+))/g;

const works = (source: string) => {
  try {
    new RegExp(source, "i");
    return true;
  } catch {
    return false;
  }
};

export const isGlob = (text: string) => /[*?]/.test(text);

export const globSource = (glob: string) =>
  `^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`;

export function readRules(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const [shown, sign, regex, quoted, word] of text.matchAll(TOKEN)) {
    const not = sign !== "";
    if (regex !== undefined) rules.push({ source: regex, shown, not, kind: "regex", broken: !works(regex) });
    else if (quoted !== undefined) rules.push({ source: quoted.toLowerCase(), shown, not, kind: "text", broken: false });
    else if (word === "/" || word === undefined) continue;
    else if (isGlob(word)) rules.push({ source: globSource(word), shown, not, kind: "glob", broken: false });
    else rules.push({ source: word.toLowerCase(), shown, not, kind: "text", broken: false });
  }
  return rules;
}

export function matcher(text: string): Matcher {
  const rules = readRules(text);
  const tests = rules
    .filter((r) => !r.broken)
    .map((r) => {
      const re = r.kind === "text" ? null : new RegExp(r.source, "i");
      return (name: string, path?: string) => {
        const hit = re
          ? re.test(name) || (r.kind === "regex" && path !== undefined && re.test(path))
          : (path ?? name).toLowerCase().includes(r.source);
        return hit !== r.not;
      };
    });
  return {
    rules,
    problem: rules.some((r) => r.broken),
    test: (name, path) => tests.every((t) => t(name, path)),
  };
}
