import { useEffect, useMemo, useRef, useState } from "react";
import { Flag } from "lucide-react";
import { api, type TreeNode } from "../lib/tauri";
import { cached } from "../lib/cache";
import { formatBytes, formatCount, plural } from "../lib/format";
import { matcher } from "../lib/pattern";
import { useQueueStore } from "../store/queue";
import { useHere, useScanStore } from "../store/scan";
import { pickWith } from "../store/select";
import { complain } from "../store/toasts";
import { Empty, reveal, Skeleton } from "../ui/Bits";
import { Button } from "../ui/Button";
import { SearchField, Segmented } from "../ui/Controls";
import { EntryList, type EntryListHandle } from "../ui/EntryList";
import { CoreLog } from "../ui/CoreLog";

type Sort = "size" | "name" | "age";
type Show = "all" | "dirs" | "files" | "old";
type Keep = "1" | "2" | "3" | "5";

export function BrowserView() {
  const scanId = useScanStore((s) => s.scanId);
  const { go, up } = useScanStore();
  const here = useHere();
  const [children, setChildren] = useState<TreeNode[] | null>(null);
  const [sort, setSort] = useState<Sort>("size");
  const [show, setShow] = useState<Show>("all");
  const [keep, setKeep] = useState<Keep>("1");
  const [text, setText] = useState("");
  const [lit, setLit] = useState(-1);
  const list = useRef<EntryListHandle>(null);
  const path = here?.path;

  useEffect(() => {
    if (!scanId || !path) return;
    let live = true;
    setText("");
    setLit(-1);
    const timer = window.setTimeout(() => live && setChildren(null), 120);
    cached(`list:${path}`, () => api.getSubtree(scanId, path, 1))
      .then((node) => {
        if (!live) return;
        window.clearTimeout(timer);
        setChildren(node?.children ?? []);
      })
      .catch(complain);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [scanId, path]);

  const rule = useMemo(() => matcher(text), [text]);
  const aged = useMemo(() => (children ?? []).some((c) => c.behind), [children]);
  const part = show === "old" && !aged ? "all" : show;
  const flags = useQueueStore((s) => s.items);
  const { stateOf, toggleAll } = useQueueStore();

  const shown = useMemo(() => {
    let out = children ?? [];
    if (part === "old") out = out.filter((c) => (c.behind ?? 0) >= Number(keep));
    else if (part !== "all") out = out.filter((c) => c.is_dir === (part === "dirs"));
    if (rule.rules.length) out = out.filter((c) => rule.test(c.name));
    if (sort === "name") out = [...out].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "age") out = [...out].sort((a, b) => (a.newest ?? Infinity) - (b.newest ?? Infinity));
    return out;
  }, [children, sort, part, keep, rule]);

  const ready = useMemo(() => (part === "old" ? shown.filter((c) => stateOf(c.path) === "off") : []), [part, shown, flags, stateOf]);

  const open = (item: TreeNode) => (item.is_dir ? void go(item.path) : reveal(item.path));

  if (!children) return <Skeleton />;
  if (!children.length) {
    return (
      <Empty title="This folder is empty" action={<Button onClick={up}>Go up one folder</Button>}>
        Nothing in here takes up space.
      </Empty>
    );
  }

  return (
    <div className="view">
      <div className="toolbar">
        <SearchField patterns broken={rule.problem} value={text} onChange={setText} label="Filter this folder" placeholder="Filter this folder" />
        <Segmented<Sort>
          label="Sort by"
          value={sort}
          onChange={setSort}
          options={[{ value: "size", label: "Size" }, { value: "name", label: "Name" }, { value: "age", label: "Oldest" }]}
        />
        <Segmented<Show>
          label="Show"
          value={part}
          onChange={setShow}
          options={[
            { value: "all", label: "All" }, { value: "dirs", label: "Folders" }, { value: "files", label: "Files" },
            ...(aged ? [{ value: "old" as const, label: "Old versions", tip: "Everything with a newer version in this folder" }] : []),
          ]}
        />
        <span className={`toolbar-count num${aged ? " is-spare" : ""}`}>{plural(shown.length, "item")}</span>
      </div>
      {part === "old" && (
        <div className="toolbar is-second">
          <span className="toolbar-label">Keep the newest</span>
          <Segmented<Keep> label="Versions to keep" value={keep} onChange={setKeep} options={(["1", "2", "3", "5"] as const).map((value) => ({ value, label: value }))} />
          <span className="toolbar-label">of each</span>
          <Button small className="toolbar-end" icon={<Flag size={14} strokeWidth={1.75} />} disabled={!ready.length} onClick={() => void toggleAll(ready)}>
            {ready.length ? `Flag ${formatCount(ready.length)} old, ${formatBytes(ready.reduce((s, c) => s + c.size, 0))}` : "Nothing left to flag"}
          </Button>
        </div>
      )}
      <div className="logged">
        <CoreLog
          items={shown}
          lit={lit}
          onLight={setLit}
          onPick={(i, e) => {
            if (shown[i]) pickWith(e, shown[i]);
            list.current?.show(i);
            list.current?.focus();
          }}
          onOpen={(i) => shown[i] && open(shown[i])}
        />
        {shown.length ? (
          <EntryList handle={list} label={`Contents of ${here?.name ?? ""}`} items={shown} aged={part === "old"} lit={lit} onLight={setLit} onOpen={open} onUp={up} />
        ) : (
          <Empty title={text ? `Nothing here matches "${text}"` : part === "old" ? `No more than ${keep} of each in here` : part === "dirs" ? "No folders in here" : "No files in here"} action={text ? <Button onClick={() => useScanStore.getState().search(text)}>Search the whole scan</Button> : undefined}>
            {text ? "This filter only looks in the current folder." : undefined}
          </Empty>
        )}
      </div>
    </div>
  );
}
