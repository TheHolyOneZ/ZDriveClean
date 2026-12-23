import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight } from "lucide-react";
import type { TreeNode } from "../lib/tauri";
import { formatAge, formatCount } from "../lib/format";
import { parentOf, tidy } from "../lib/paths";
import { useQueueStore } from "../store/queue";
import { holds, picks, pickWith, useScope, useSelectStore } from "../store/select";
import { FlagButton, reveal, RevealButton, Size, Swatch } from "./Bits";
import { AllBox, flagPicked, PickBox } from "./Select";

export interface EntryListHandle { focus: () => void; show: (index: number) => void }

interface Props {
  label: string;
  items: TreeNode[];
  ranked?: boolean;
  paths?: boolean;
  aged?: boolean;
  lit?: number;
  onLight?: (index: number) => void;
  onOpen: (item: TreeNode) => void;
  onUp?: () => void;
  handle?: Ref<EntryListHandle>;
}

export function EntryList({ label, items, ranked, paths, aged, lit = -1, onLight, onOpen, onUp, handle }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);
  const [live, setLive] = useState(false);
  const stateOf = useQueueStore((s) => s.stateOf);
  useQueueStore((s) => s.items);
  const picked = useSelectStore((s) => s.items);
  const tall = paths ? 48 : 40;
  useScope(items);

  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => tall,
    overscan: 12,
    scrollPaddingStart: 34,
    scrollPaddingEnd: 72,
  });

  useImperativeHandle(handle, () => ({
    focus: () => scroller.current?.focus(),
    show: (index) => {
      setCursor(index);
      rows.scrollToIndex(index, { align: "auto" });
    },
  }));

  useEffect(() => setCursor((c) => Math.min(c, Math.max(0, items.length - 1))), [items]);

  const largest = items.reduce((m, i) => Math.max(m, i.size), 0) || 1;

  const move = (to: number) => {
    const next = Math.max(0, Math.min(items.length - 1, to));
    setCursor(next);
    rows.scrollToIndex(next, { align: "auto" });
    onLight?.(next);
  };

  const flag = (item: TreeNode) => {
    const all = useSelectStore.getState().items;
    if (!all.size) useQueueStore.getState().toggle(item);
    else flagPicked();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const item = items[cursor];
    if (holds(e) && e.key === " " && item) {
      e.preventDefault();
      useSelectStore.getState().flip(item);
      return;
    }
    if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp") && item) {
      e.preventDefault();
      const s = useSelectStore.getState();
      const next = items[Math.max(0, Math.min(items.length - 1, cursor + (e.key === "ArrowDown" ? 1 : -1)))];
      if (!s.items.size) s.hold(item.path);
      s.reach(next);
      move(items.indexOf(next));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / tall) - 2);
    const acts: Record<string, () => void> = {
      ArrowDown: () => move(cursor + 1),
      ArrowUp: () => move(cursor - 1),
      PageDown: () => move(cursor + page),
      PageUp: () => move(cursor - page),
      Home: () => move(0),
      End: () => move(items.length - 1),
      Enter: () => item && onOpen(item),
      " ": () => item && flag(item),
      Delete: () => item && flag(item),
      o: () => item && reveal(item.path),
      Backspace: () => onUp?.(),
    };
    const act = acts[e.key];
    if (!act || (e.target !== scroller.current && e.key.length > 1 && !e.key.startsWith("Arrow"))) return;
    e.preventDefault();
    act();
  };

  return (
    <div
      ref={scroller}
      className={`list${ranked ? " is-ranked" : ""}${paths ? " has-paths" : ""}${live ? " is-live" : ""}${picked.size ? " is-picking" : ""}`}
      role="listbox"
      data-rows
      aria-multiselectable="true"
      aria-label={label}
      aria-activedescendant={items[cursor] ? `entry-${cursor}` : undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onFocus={() => setLive(true)}
      onBlur={() => setLive(false)}
      onMouseLeave={() => onLight?.(-1)}
    >
      <div className="list-head">
        {ranked && <span />}
        <AllBox items={items} onDone={() => scroller.current?.focus()} />
        <span>Name</span>
        <span className="col-age">Last changed</span>
        <span className="col-bar" />
        <span className="is-right">Size</span>
        <span />
      </div>
      <div className="list-body" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((v) => {
          const item = items[v.index];
          const flag = stateOf(item.path);
          const enter = (e: React.MouseEvent) => !picks(e) && onOpen(item);
          const top = item.size === largest;
          return (
            <div
              key={item.path}
              id={`entry-${v.index}`}
              role="option"
              aria-selected={picked.has(item.path)}
              aria-label={`${item.name}, ${item.is_dir ? "folder" : "file"}${flag === "off" ? "" : ", flagged"}`}
              className={`row flag-${flag}${picked.has(item.path) ? " is-picked" : ""}${v.index === cursor ? " is-cursor" : ""}${v.index === lit ? " is-lit" : ""}`}
              style={{ height: tall, transform: `translateY(${v.start}px)` }}
              onMouseEnter={() => onLight?.(v.index)}
              onMouseDown={(e) => {
                if (!picks(e)) return;
                e.preventDefault();
                scroller.current?.focus();
              }}
              onClick={(e) => {
                setCursor(v.index);
                pickWith(e, item);
              }}
              onDoubleClick={enter}
            >
              {ranked && <span className="rank data">{v.index + 1}</span>}
              <PickBox item={item} on={picked.has(item.path)}><Swatch kind={item.kind} /></PickBox>
              <span className="row-name">
                {item.is_dir ? (
                  <button type="button" className="row-open cut" tabIndex={-1} onClick={enter}>
                    <span className="cut">{item.name}</span>
                    <ChevronRight size={13} strokeWidth={2} />
                  </button>
                ) : (
                  <span className="cut" data-tip={paths ? undefined : item.name.length > 48 ? item.name : undefined}>{item.name}</span>
                )}
                {paths && (
                  <span className="row-path data cut cut-start" data-tip={item.path}><bdi>{tidy(parentOf(item.path))}</bdi></span>
                )}
                {!paths && item.is_dir && <span className="row-note num">{formatCount(item.files)} {item.files === 1 ? "file" : "files"}</span>}
                {!paths && !aged && Boolean(item.behind) && (
                  <span className="row-note is-spare" data-tip={`${item.behind === 1 ? "A newer version is" : `${item.behind} newer versions are`} in this folder`}>old version</span>
                )}
                {!paths && item.shared && (
                  <span className="row-note" data-tip="This is a hard link. The same data is counted at its other location, so removing this one frees nothing.">counted elsewhere</span>
                )}
              </span>
              <span className="col-age num">{formatAge(item.newest)}</span>
              <span className="bar col-bar"><span className={top ? "is-top" : ""} style={{ transform: `scaleX(${item.size / largest})` }} /></span>
              <Size bytes={item.size} strong={top} />
              <span className="row-acts">
                <RevealButton path={item.path} />
                <FlagButton path={item.path} size={item.size} name={item.name} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
