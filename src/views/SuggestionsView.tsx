import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Flag } from "lucide-react";
import { api, type SuggestionCategory, type SuggestionItem } from "../lib/tauri";
import { cached } from "../lib/cache";
import { useApp } from "../lib/platform";
import { formatBytes, formatCount } from "../lib/format";
import { baseName, tidy } from "../lib/paths";
import { usePrefs } from "../store/prefs";
import { useQueueStore } from "../store/queue";
import { useScanStore } from "../store/scan";
import { complain } from "../store/toasts";
import { Empty, SafetyTag, Size, Skeleton } from "../ui/Bits";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Controls";

const SHORT = 4;

export function SuggestionsView() {
  const { scanId, scanRoot, setView } = useScanStore();
  const { developer, set } = usePrefs();
  const [found, setFound] = useState<SuggestionCategory[] | null>(null);
  const [copies, setCopies] = useState<SuggestionCategory | null | "none">(null);
  const [looking, setLooking] = useState(false);

  useEffect(() => {
    if (!scanId) return;
    let live = true;
    cached("suggest", () => api.suggestCleanups(scanId)).then((c) => live && setFound(c)).catch((e) => {
      complain(e);
      if (live) setFound([]);
    });
    return () => {
      live = false;
    };
  }, [scanId]);

  const findCopies = async () => {
    if (!scanId || !scanRoot) return;
    setLooking(true);
    try {
      const groups = await cached("copies", () => api.findDuplicates(scanId, scanRoot));
      setCopies(groups.length ? {
        id: "duplicates",
        label: "Duplicate files",
        description: "Exact copies, compared byte for byte. One of each stays. Copies inside projects and system folders are left out.",
        safety: "review",
        total_bytes: groups.reduce((s, g) => s + g.reclaimable_bytes, 0),
        items: groups.flatMap((g) => g.copies.map((path) => ({ path, name: baseName(path), size: g.size, note: `Keeps ${tidy(g.keep)}`, picked: false }))),
      } : "none");
    } catch (e) {
      complain(e);
    } finally {
      setLooking(false);
    }
  };

  return (
    <aside className="suggest" aria-label="Suggestions">
      <h2 className="sharp">Suggestions</h2>
      {!found ? (
        <Skeleton rows={8} tall />
      ) : (
        <>
          {!found.length && <Empty title="Nothing obvious to clean here">Sort by size or search for what you remember.</Empty>}
          {found.map((c) => c.id === "trash" ? <TrashNote key={c.id} category={c} /> : <Category key={c.id} category={c}>
            {c.id === "dev_artifacts" && (
              <Button look="ghost" small onClick={() => {
                if (!developer) set({ developer: true });
                setView("developer");
              }}>See by project</Button>
            )}
          </Category>)}
          {copies && copies !== "none" && <Category category={copies} />}
          <div className="suggest-end">
            {copies === "none" ? (
              <p>No duplicate files in this scan.</p>
            ) : !copies && (
              <>
                <p>Finding duplicates reads every file that shares its size with another, so it can take a few minutes.</p>
                <Button small onClick={() => void findCopies()} disabled={looking} aria-busy={looking}>{looking ? "Comparing files" : "Find duplicates"}</Button>
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
}

function TrashNote({ category }: { category: SuggestionCategory }) {
  const trash = useApp((s) => s.trash_name);
  return (
    <section className="category">
      <header><h3>{category.label}</h3><Size bytes={category.total_bytes} strong /></header>
      <p>{category.description}</p>
      <Button small onClick={() => void api.openTrash().catch(complain)}>Open {trash}</Button>
    </section>
  );
}

function Category({ category, children }: { category: SuggestionCategory; children?: React.ReactNode }) {
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState(() => new Set(category.items.filter((i) => i.picked).map((i) => i.path)));
  const flags = useQueueStore((s) => s.items);
  const { mark, unmark, stateOf } = useQueueStore();
  const states = useMemo(() => new Map(category.items.map((i) => [i.path, stateOf(i.path)])), [category, flags, stateOf]);

  const shown = all ? category.items : category.items.slice(0, SHORT);
  const ready = category.items.filter((i) => picked.has(i.path) && states.get(i.path) === "off");
  const flagged = category.items.filter((i) => states.get(i.path) === "on");
  const hidden = category.items.length - SHORT;

  const flip = (item: SuggestionItem) => {
    if (states.get(item.path) === "on") {
      void unmark([item.path]);
      setPicked((p) => new Set([...p].filter((x) => x !== item.path)));
      return;
    }
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(item.path)) next.add(item.path);
      return next;
    });
  };

  const everything = category.items.every((i) => picked.has(i.path));

  return (
    <section className="category">
      <header><h3>{category.label}</h3><Size bytes={category.total_bytes} strong /></header>
      <p><SafetyTag safety={category.safety} /> {category.description}</p>
      <ul>
        {shown.map((item) => {
          const state = states.get(item.path) ?? "off";
          return (
            <li key={item.path} className={`flag-${state}`}>
              <Checkbox label={item.name} checked={state !== "off" || picked.has(item.path)} disabled={state === "inside"} onChange={() => flip(item)}>
                <span className="pick-name">
                  <span className="cut" data-tip={item.path}>{item.name}</span>
                  {item.note && <span className="pick-note cut" data-tip={item.note}>{item.note}</span>}
                </span>
              </Checkbox>
              <Size bytes={item.size} />
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <div className="category-more">
          <button type="button" className={`more${all ? " is-open" : ""}`} aria-expanded={all} onClick={() => setAll(!all)}>
            <ChevronDown size={14} strokeWidth={1.75} />
            {all ? "Show fewer" : `Show ${formatCount(hidden)} more`}
          </button>
          {all && (
            <button type="button" className="more" onClick={() => setPicked(everything ? new Set() : new Set(category.items.map((i) => i.path)))}>
              {everything ? "Untick all" : "Tick all"}
            </button>
          )}
        </div>
      )}
      <footer>
        {ready.length > 0 ? (
          <Button small icon={<Flag size={14} strokeWidth={1.75} />} onClick={() => void mark(ready)}>
            Flag {formatCount(ready.length)}, {formatBytes(ready.reduce((s, i) => s + i.size, 0))}
          </Button>
        ) : flagged.length > 0 ? (
          <Button small className="is-flagged" icon={<Flag size={14} strokeWidth={1.75} fill="currentColor" />} onClick={() => void unmark(flagged.map((i) => i.path))}>
            Unflag {formatCount(flagged.length)}
          </Button>
        ) : (
          <span className="category-idle">{category.items.every((i) => states.get(i.path) === "inside") ? "Covered by a flagged folder" : "Tick what you want to flag"}</span>
        )}
        {children}
      </footer>
    </section>
  );
}
