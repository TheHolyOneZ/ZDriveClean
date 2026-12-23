import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HardDrive, RefreshCw, Search, Settings2 } from "lucide-react";
import { mod, useApp, win } from "../lib/platform";
import { usePrefs } from "../store/prefs";
import { useScanStore, type ViewType } from "../store/scan";
import { Button, IconButton } from "../ui/Button";
import { Mark } from "../ui/Bits";

export const VIEWS: { id: ViewType; label: string }[] = [
  { id: "browser", label: "Browser" },
  { id: "treemap", label: "Treemap" },
  { id: "sunburst", label: "Sunburst" },
  { id: "largest", label: "Largest" },
  { id: "search", label: "Search" },
  { id: "apps", label: "Apps" },
  { id: "developer", label: "Developer" },
];

export function useViews() {
  const developer = usePrefs((s) => s.developer);
  return VIEWS.filter((v) => v.id !== "developer" || developer);
}

function Tabs() {
  const views = useViews();
  const { view, setView } = useScanStore();
  const box = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState({ left: 0, width: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      const el = box.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (el) setLine({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    void document.fonts?.ready.then(measure);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [view, views.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = views.findIndex((v) => v.id === view);
    setView(views[(at + step + views.length) % views.length].id);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };

  return (
    <div ref={box} className="tabs" role="tablist" aria-label="Views" onKeyDown={onKeyDown}>
      {views.map((v, i) => (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={v.id === view}
          tabIndex={v.id === view ? 0 : -1}
          data-tip={`Show ${v.label.toLowerCase()}`}
          data-keys={mod(String(i + 1))}
          onClick={() => setView(v.id)}
        >
          {v.label}
        </button>
      ))}
      <span className="tabs-line" style={{ width: line.width, transform: `translateX(${line.left}px)` }} />
    </div>
  );
}

function WindowButtons() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    const check = () => void win.isMaximized().then((m) => setMax(Boolean(m)));
    check();
    let off: (() => void) | undefined;
    let live = true;
    void win.onResized(check).then((fn) => (live ? (off = fn) : fn()));
    return () => {
      live = false;
      off?.();
    };
  }, []);

  return (
    <div className="win-btns">
      <button type="button" aria-label="Minimize" onClick={win.minimize}>
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M1.5 6.5h9" /></svg>
      </button>
      <button type="button" aria-label={max ? "Restore" : "Maximize"} onClick={win.toggleMaximize}>
        <svg width="12" height="12" viewBox="0 0 12 12">
          {max ? <path d="M3.5 3.5v-2h7v7h-2M1.5 3.5h7v7h-7z" /> : <path d="M1.5 1.5h9v9h-9z" />}
        </svg>
      </button>
      <button type="button" className="is-close" aria-label="Close" onClick={win.close}>
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" /></svg>
      </button>
    </div>
  );
}

export function TitleBar({ onSettings, onPalette }: { onSettings: () => void; onPalette: () => void }) {
  const os = useApp((s) => s.os);
  const status = useScanStore((s) => s.status);
  const { rescan, leave } = useScanStore();
  const open = status === "done";

  return (
    <header className={`titlebar${open ? " has-tabs" : ""}`} data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <Mark />
        <span data-tauri-drag-region>ZDriveClean</span>
      </div>
      {open && <Tabs />}
      <div className="titlebar-gap" data-tauri-drag-region />
      {open && (
        <>
          <Button look="quiet" small className="bar-btn" icon={<RefreshCw size={14} strokeWidth={1.75} />} aria-label="Rescan" data-tip="Scan this again" data-keys={mod("R")} onClick={rescan}>
            <span>Rescan</span>
          </Button>
          <Button look="quiet" small className="bar-btn" icon={<HardDrive size={14} strokeWidth={1.75} />} aria-label="Drives" data-tip="Pick another drive or folder" onClick={leave}>
            <span>Drives</span>
          </Button>
          <IconButton label="Search or run a command" keys={mod("K")} onClick={onPalette}>
            <Search size={15} strokeWidth={1.75} />
          </IconButton>
        </>
      )}
      <IconButton label="Settings" keys={mod(",")} onClick={onSettings}>
        <Settings2 size={15} strokeWidth={1.75} />
      </IconButton>
      {os !== "macos" && <WindowButtons />}
    </header>
  );
}
