import { useEffect, useMemo, useRef, useState } from "react";
import { Flag, X } from "lucide-react";
import { api, type Found, type SearchQuery } from "../lib/tauri";
import { parseQuery, withoutChip } from "../lib/query";
import { formatBytes, formatCount, plural } from "../lib/format";
import { useQueueStore } from "../store/queue";
import { useScanStore } from "../store/scan";
import { complain } from "../store/toasts";
import { Empty, reveal, Skeleton } from "../ui/Bits";
import { Button } from "../ui/Button";
import { SearchField, Segmented } from "../ui/Controls";
import { EntryList, type EntryListHandle } from "../ui/EntryList";

const EXAMPLES: [string, string][] = [
  ["videos over 1 gb", "Long recordings and films"],
  ["over 100 mb not modified in 2 years", "Big and forgotten"],
  ["archives in downloads", "Zips you may have unpacked already"],
  ["disk images", "ISO files and virtual machine disks"],
  ["*.log over 10 mb", "Logs that kept growing"],
  ["old versions in releases", "Everything there except the newest"],
  ["empty folders", "Left behind by old projects"],
];

export function SearchView() {
  const { scanId, searchText, search, go } = useScanStore();
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sort, setSort] = useState<SearchQuery["sort"]>("size");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<EntryListHandle>(null);
  const flags = useQueueStore((s) => s.items);
  const { toggleAll, stateOf } = useQueueStore();
  const parsed = useMemo(() => parseQuery(searchText), [searchText]);
  const blank = !searchText.trim();

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    if (!scanId || blank) {
      setFound(null);
      setProblem(null);
      setBusy(false);
      return;
    }
    if (parsed.broken) {
      setProblem("Check that every bracket is closed. The chip in red shows which one.");
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      api.search(scanId, { ...parsed.query, sort })
        .then((f) => {
          if (!live) return;
          setFound(f);
          setProblem(null);
        })
        .catch((e) => {
          if (!live) return;
          if (parsed.query.patterns.length || parsed.query.without.length) setProblem(String(e));
          else complain(e);
        })
        .finally(() => live && setBusy(false));
    }, 130);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [scanId, parsed, sort, blank]);

  const open = useMemo(() => found?.items.filter((i) => stateOf(i.path) === "off") ?? [], [found, flags, stateOf]);
  const every = found && found.items.length > 0 && open.length === 0;

  return (
    <div className="view">
      <div className="finder">
        <SearchField
          inputRef={input}
          className="is-large"
          value={searchText}
          onChange={search}
          label="Search everything in this scan"
          placeholder="Try: videos over 1 gb older than 2 years"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && found?.items.length) {
              e.preventDefault();
              list.current?.focus();
            }
          }}
        />
        {parsed.chips.length > 0 && (
          <div className="chips" aria-label="How your search was read">
            {parsed.chips.map((c) => (
              <button key={`${c.from}${c.label}`} type="button" className={`chip is-read${c.broken ? " is-broken" : ""}`} aria-label={`Remove ${c.label}`} onClick={() => search(withoutChip(searchText, c))}>
                {c.label}
                <X size={12} strokeWidth={2} />
              </button>
            ))}
            {parsed.query.terms.length > 0 && <span className="chips-note">Named {parsed.query.terms.map((t) => `"${t}"`).join(" and ")}</span>}
          </div>
        )}
      </div>
      {blank ? (
        <div className="examples">
          <h2 className="sharp">Describe what you're after</h2>
          <p>Names, sizes, ages, types and folders all work, in plain words. The chips under the box show how it was read.</p>
          <ul>
            {EXAMPLES.map(([q, why]) => (
              <li key={q}>
                <button type="button" onClick={() => search(q)}>
                  <span className="data">{q}</span>
                  <span>{why}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="examples-more">
            Also understood: <code className="data">in:projects</code>, <code className="data">ext:mkv,mp4</code>, <code className="data">newer:7d</code>, <code className="data">is:folder</code>, <code className="data">"exact words"</code>. Put a minus in front to leave something out, like <code className="data">-1.5.9</code> or <code className="data">-*.rpm</code>. Regular expressions go between slashes: <code className="data">{"/_1\\.[0-5]\\./"}</code> or <code className="data">-/beta|rc/</code>
          </p>
        </div>
      ) : problem ? (
        <Empty title={parsed.broken ? "That expression isn't finished" : "That expression can't be used"}>{problem}</Empty>
      ) : !found ? (
        <Skeleton tall />
      ) : found.items.length === 0 ? (
        <Empty title="Nothing in this scan matches">
          {parsed.query.keep && parsed.chips.length ? "Hidden folders and installed packages are left out, unless you name one with in:." : parsed.chips.length ? "Remove one of the chips above to widen the search." : "Check the spelling, or try part of the name."}
        </Empty>
      ) : (
        <>
          <div className="toolbar">
            <span className="found num" aria-live="polite">
              <strong>{plural(found.count, "match", "matches")}</strong>, {formatBytes(found.bytes)}
              {found.close && ". No exact match, so these are close spellings"}
              {found.count > found.items.length && `. Showing the first ${formatCount(found.items.length)}`}
            </span>
            <Segmented<SearchQuery["sort"]>
              label="Sort by"
              value={sort}
              onChange={setSort}
              options={[{ value: "size", label: "Size" }, { value: "match", label: "Best match" }, { value: "age", label: "Oldest" }, { value: "name", label: "Name" }]}
            />
            <Button
              small
              icon={<Flag size={14} strokeWidth={1.75} fill={every ? "currentColor" : "none"} />}
              className={every ? "is-flagged" : ""}
              onClick={() => void toggleAll(every ? found.items : open)}
            >
              {every ? "Unflag these" : `Flag ${open.length === found.items.length ? "all" : "the other"} ${formatCount(open.length)}`}
            </Button>
          </div>
          <div className={`finder-results${busy ? " is-busy" : ""}`}>
            <EntryList handle={list} label="Search results" items={found.items} paths onOpen={(i) => (i.is_dir ? void go(i.path, "browser") : reveal(i.path))} />
          </div>
        </>
      )}
    </div>
  );
}
