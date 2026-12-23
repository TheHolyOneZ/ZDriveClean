import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, type Blocked, type CleanupResult, type QueueItem } from "../lib/tauri";
import { useApp } from "../lib/platform";
import { formatBytes, formatCount, plural } from "../lib/format";
import { parentOf, tidy } from "../lib/paths";
import { matcher } from "../lib/pattern";
import { useQueueStore } from "../store/queue";
import { useScanStore } from "../store/scan";
import { complain, toast, useToasts } from "../store/toasts";
import { Empty, RevealButton, Size } from "../ui/Bits";
import { Button, IconButton } from "../ui/Button";
import { Checkbox, SearchField, Segmented } from "../ui/Controls";
import { Dialog } from "../ui/Dialog";

type Mode = "trash" | "erase";

const bySize = (a: { size: number }, b: { size: number }) => b.size - a.size;

export function CleanupQueue() {
  const { items, unmark, load, setOpen } = useQueueStore();
  const rescan = useScanStore((s) => s.rescan);
  const { trash_name: trash } = useApp();
  const into = trash === "Trash" ? trash : `the ${trash}`;
  const [result, setResult] = useState<CleanupResult | null>(null);
  const [before, setBefore] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [blocked, setBlocked] = useState<Map<string, Blocked>>(new Map());
  const [mode, setMode] = useState<Mode>("trash");
  const [asking, setAsking] = useState(false);
  const [sure, setSure] = useState(false);
  const touched = useRef(false);

  const list = useMemo(() => [...items.values()].sort(bySize), [items]);

  useEffect(() => {
    void api.trashPreflight([...items.keys()]).then((b) => setBlocked(new Map(b.map((x) => [x.path, x])))).catch(complain);
    useToasts.getState().settle();
  }, []);

  const close = () => {
    if (busy) return;
    setOpen(false);
    if (touched.current) rescan();
  };

  const rule = useMemo(() => matcher(text), [text]);
  const shown = useMemo(() => list.filter((i) => rule.test(i.name, i.path)), [list, rule]);

  const erase = mode === "erase";
  const stuck = (path: string) => {
    const b = blocked.get(path);
    return b && !(erase && b.erasable) ? b.reason : undefined;
  };
  const on = (i: QueueItem) => !off.has(i.path) && !stuck(i.path);
  const chosen = list.filter(on);
  const bytes = chosen.reduce((s, i) => s + i.size, 0);
  const open = shown.filter((i) => !stuck(i.path));
  const picked = open.filter(on).length;

  const flip = (paths: string[], to: boolean) => setOff((prev) => {
    const next = new Set(prev);
    paths.forEach((p) => (to ? next.delete(p) : next.add(p)));
    return next;
  });

  const run = async () => {
    setBusy(true);
    setBefore(chosen);
    try {
      const paths = chosen.map((i) => i.path);
      const r = await (erase ? api.deletePaths(paths) : api.trashPaths(paths));
      touched.current = erase || r.moved.length > 0 || r.gone.length > 0;
      await load();
      setResult(r);
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };

  const ask = (to: boolean) => {
    setSure(false);
    setAsking(to);
  };

  const undo = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const n = await api.restorePaths(result.moved.map((m) => m.path));
      toast({ text: `${plural(n, "item")} put back where ${n === 1 ? "it was" : "they were"}` });
      setOpen(false);
      rescan();
    } catch (e) {
      complain(e);
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <Dialog
        title={result.moved.length ? `${formatBytes(result.moved_bytes)} ${erase ? "deleted" : `moved to ${into}`}` : result.failed.length ? `Nothing was ${erase ? "deleted" : "moved"}` : "Already gone"}
        lead={result.moved.length ? erase ? `This skipped the ${trash}, so there's nothing to empty.` : `Space is freed when you empty the ${trash}. Until then you can put everything back.` : result.failed.length ? "Each reason is listed below." : "These were removed before you got to them."}
        onClose={close}
        wide
        footer={
          <>
            {result.moved.length > 0 && result.can_undo && <Button look="quiet" disabled={busy} onClick={() => void undo()}>Put everything back</Button>}
            <span className="foot-gap" />
            {result.moved.length > 0 && !erase && <Button onClick={() => void api.openTrash().catch(complain)}>Open {trash}</Button>}
            <Button look="primary" disabled={busy} data-focus onClick={close}>Done</Button>
          </>
        }
      >
        <div className="dialog-body">
          {result.moved.length > 0 && <Removed before={before} result={result} />}
          {result.failed.length > 0 && (
            <div className="failed">
              <h3>{plural(result.failed.length, "item")} stayed where {result.failed.length === 1 ? "it is" : "they are"}</h3>
              <ul>
                {result.failed.map((f) => (
                  <li key={f.path} className="selectable">
                    <strong className="cut">{f.name}</strong>
                    <span className="data cut cut-start" data-tip={f.path}><bdi>{tidy(f.path)}</bdi></span>
                    <span className="failed-why">{f.error}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.gone.length > 0 && result.moved.length > 0 && <p className="dialog-note">{plural(result.gone.length, "item")} had already been removed.</p>}
        </div>
      </Dialog>
    );
  }

  const what = chosen.length === 1 ? chosen[0].name : plural(chosen.length, "item");
  const none = list.length && list.every((i) => stuck(i.path)) ? `None of these can ${erase ? "be deleted" : `go to ${into}`}` : "Tick what you want to remove";

  if (asking) {
    return (
      <Dialog
        title={`Really delete ${what}?`}
        lead={`${formatBytes(bytes)} will be gone for good. You can't undo this.`}
        onClose={() => !busy && ask(false)}
        wide
        footer={
          <>
            <Button key="back" look="quiet" disabled={busy} data-focus onClick={() => ask(false)}>Back to the list</Button>
            <span className="foot-gap" />
            <Button key="erase" look="erase" disabled={busy || !sure || !chosen.length} aria-busy={busy} onClick={() => void run()}>
              {busy ? "Deleting" : `Delete ${formatBytes(bytes)} for good`}
            </Button>
          </>
        }
      >
        <div className="last-look">
          <ul>
            {chosen.slice(0, chosen.length > 6 ? 5 : 6).map((i) => (
              <li key={i.path}><span className="cut" data-tip={i.path}>{i.name}</span><Size bytes={i.size} /></li>
            ))}
            {chosen.length > 6 && <li className="rest">and {plural(chosen.length - 5, "more item", "more items")}</li>}
          </ul>
          <Checkbox label="I'm sure" checked={sure} disabled={busy} onChange={() => setSure(!sure)}>
            <span>I don't need {chosen.length === 1 ? "this" : "these"} any more</span>
          </Checkbox>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={!chosen.length ? none : erase ? `Delete ${what} for good?` : `Move ${what} to ${into}?`}
      lead={erase ? `These skip your ${trash} and can't be put back.` : `Files go to your ${trash}, where you can still get them back.`}
      onClose={close}
      wide
      footer={
        <>
          <Button look="quiet" danger disabled={busy || !list.length} onClick={() => void unmark(list.map((i) => i.path)).then(() => setOpen(false))}>Unflag everything</Button>
          <span className="foot-gap" />
          <Button look="quiet" disabled={busy} onClick={close}>Cancel</Button>
          {erase ? (
            <Button key="ask" look="erase" disabled={!chosen.length} onClick={() => ask(true)}>Delete {formatBytes(bytes)}</Button>
          ) : (
            <Button key="move" look="primary" disabled={busy || !chosen.length} aria-busy={busy} onClick={() => void run()}>
              {busy ? "Moving" : `Move ${formatBytes(bytes)} to ${into}`}
            </Button>
          )}
        </>
      }
    >
      <div className="dialog-mode">
        <Segmented<Mode>
          label="How to remove"
          value={mode}
          onChange={(m) => !busy && setMode(m)}
          options={[{ value: "trash", label: `Move to ${trash}` }, { value: "erase", label: "Delete for good" }]}
        />
      </div>
      <div className="dialog-tools">
        <SearchField patterns broken={rule.problem} value={text} onChange={setText} label="Filter flagged items" placeholder="Filter by name or path" />
        <Checkbox
          label="Tick all shown"
          checked={picked === 0 ? false : picked === open.length ? true : "mixed"}
          disabled={!open.length}
          onChange={() => flip(open.map((i) => i.path), picked !== open.length)}
        >
          <span className="num">{formatCount(chosen.length)} of {formatCount(list.length)}, {formatBytes(bytes)}</span>
        </Checkbox>
      </div>
      <ul className="flagged">
        {shown.map((item) => {
          const why = stuck(item.path);
          return (
            <li key={item.path} className={why ? "is-blocked" : on(item) ? "" : "is-off"}>
              <Checkbox label={item.name} checked={on(item)} disabled={Boolean(why)} onChange={() => flip([item.path], !on(item))}>
                <span className="pick-name">
                  <span className="cut">{item.name}</span>
                  {why
                    ? <span className="failed-why">{why}</span>
                    : <span className="pick-note data cut cut-start" data-tip={item.path}><bdi>{tidy(parentOf(item.path))}</bdi></span>}
                </span>
              </Checkbox>
              <Size bytes={item.size} />
              <span className="row-acts">
                <RevealButton path={item.path} />
                <IconButton label="Unflag" onClick={() => void unmark([item.path])}><X size={15} strokeWidth={1.75} /></IconButton>
              </span>
            </li>
          );
        })}
        {!shown.length && (
          <Empty title={list.length ? "No flagged item matches" : "Nothing is flagged"}>
            {list.length ? "Clear the filter to see the rest." : "Flag files and folders in any view and they collect here."}
          </Empty>
        )}
      </ul>
    </Dialog>
  );
}

function Removed({ before, result }: { before: QueueItem[]; result: CleanupResult }) {
  const root = useScanStore((s) => s.breadcrumb[0]);
  const [out, setOut] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setOut(true), 260);
    return () => window.clearTimeout(t);
  }, []);
  const moved = [...result.moved].sort(bySize).slice(0, 8);
  const total = Math.max(root?.size ?? 0, before.reduce((s, i) => s + i.size, 0)) || 1;
  const kept = Math.max(0, total - result.moved_bytes);
  return (
    <figure className={`removed${out ? " is-out" : ""}`} aria-hidden="true">
      <div className="removed-core">
        <span className="rock-other" style={{ flexGrow: kept * 0.45 }} />
        <span className="removed-gap" style={{ flexGrow: out ? 0 : result.moved_bytes }}>
          {moved.map((m) => <i key={m.path} style={{ flexGrow: m.size }} />)}
        </span>
        <span className="rock-other" style={{ flexGrow: kept * 0.55 }} />
      </div>
      <figcaption>
        <span>{formatBytes(kept)} stays in {root?.name ?? "this scan"}</span>
        <span>{plural(result.moved.length, "item")} lifted out</span>
      </figcaption>
    </figure>
  );
}
