import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Copy } from "lucide-react";
import { api, type InstalledApp } from "../lib/tauri";
import { useApp } from "../lib/platform";
import { formatBytes, plural } from "../lib/format";
import { useQueueStore } from "../store/queue";
import { pickWith, useScope, useSelectStore } from "../store/select";
import { matcher } from "../lib/pattern";
import { complain, toast } from "../store/toasts";
import { Empty, FlagButton, RevealButton, Size, Skeleton } from "../ui/Bits";
import { IconButton } from "../ui/Button";
import { SearchField, Segmented } from "../ui/Controls";

type Sort = "size" | "name";

const SOURCE: Record<string, string> = {
  flatpak: "Flatpak", snap: "Snap", dpkg: "dpkg", rpm: "RPM", pacman: "pacman", appimage: "AppImage",
  app: "Application", brew: "Homebrew", windows: "Installed",
};

let kept: Promise<InstalledApp[]> | null = null;

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast({ text: "Command copied", detail: `Paste it in a terminal: ${text}` });
  } catch {
    toast({ text: "Couldn't reach the clipboard", detail: `Type this in a terminal: ${text}` });
  }
};

export function AppsView() {
  const trash = useApp((s) => s.trash_name);
  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [sort, setSort] = useState<Sort>("size");
  const [source, setSource] = useState<string | null>(null);
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const flags = useQueueStore((s) => s.items);
  const picked = useSelectStore((s) => s.items);
  const rule = useMemo(() => matcher(text), [text]);

  useEffect(() => {
    let live = true;
    kept ??= api.listApps();
    kept.then((a) => live && setApps(a)).catch((e) => {
      kept = null;
      complain(e);
      if (live) setApps([]);
    });
    return () => {
      live = false;
    };
  }, []);

  const sources = useMemo(() => [...new Set((apps ?? []).map((a) => a.source))], [apps]);
  const shown = useMemo(() => {
    const list = (apps ?? []).filter((a) => (!source || a.source === source) && rule.test(a.name, `${a.name} ${a.detail}`));
    return sort === "name" ? list.sort((a, b) => a.name.localeCompare(b.name)) : list;
  }, [apps, sort, source, rule]);
  const movable = useMemo(() => shown.flatMap((a) => (a.path && a.trashable ? [{ path: a.path, size: a.size, name: a.name }] : [])), [shown]);
  useScope(movable);

  const rows = useVirtualizer({ count: shown.length, getScrollElement: () => scroller.current, estimateSize: () => 44, overscan: 12 });
  const largest = shown.reduce((m, a) => Math.max(m, a.size), 0) || 1;

  if (!apps) return <Skeleton tall />;
  if (!apps.length) return <Empty title="No installed software found">None of the package managers this looks for are on this computer.</Empty>;

  return (
    <div className="view">
      <div className="toolbar">
        <SearchField patterns broken={rule.problem} value={text} onChange={setText} label="Filter by name" placeholder="Filter by name" />
        <div className="chips" role="group" aria-label="Installed with">
          {sources.length > 1 && sources.map((s) => (
            <button key={s} type="button" className="chip" aria-pressed={source === s} onClick={() => setSource(source === s ? null : s)}>{SOURCE[s] ?? s}</button>
          ))}
        </div>
        <Segmented<Sort> label="Sort by" value={sort} onChange={setSort} options={[{ value: "size", label: "Size" }, { value: "name", label: "Name" }]} />
        <span className="toolbar-count num">{plural(shown.length, "package")}, {formatBytes(shown.reduce((s, a) => s + a.size, 0))}</span>
      </div>
      <p className="view-note">Packages include libraries. ZDriveClean doesn't uninstall them: copy the command and run it yourself.</p>
      {shown.length ? (
        <div ref={scroller} className="list is-apps" data-rows tabIndex={0} aria-label="Installed software">
          <div className="list-head" aria-hidden="true">
            <span>Name</span><span>Version</span><span>Installed with</span><span className="col-bar" /><span className="is-right">Size</span><span />
          </div>
          <div className="list-body" style={{ height: rows.getTotalSize() }}>
            {rows.getVirtualItems().map((v) => {
              const app = shown[v.index];
              const flagged = app.path ? flags.has(app.path) : false;
              return (
                <div
                  key={app.id}
                  className={`row flag-${flagged ? "on" : "off"}${app.path && picked.has(app.path) ? " is-picked" : ""}`}
                  style={{ height: 44, transform: `translateY(${v.start}px)` }}
                  onClick={(e) => app.path && app.trashable && pickWith(e, { path: app.path, size: app.size, name: app.name })}
                >
                  <span className="row-name">
                    <span className="cut" data-tip={app.detail || undefined}>{app.name}</span>
                  </span>
                  <span className="data cut col-version">{app.version}</span>
                  <span><span className="tag">{SOURCE[app.source] ?? app.source}</span></span>
                  <span className="bar col-bar"><span className={app.size === largest ? "is-top" : ""} style={{ transform: `scaleX(${app.size / largest})` }} /></span>
                  {app.size ? <Size bytes={app.size} strong={app.size === largest} /> : <span className="size data">Unknown</span>}
                  <span className="row-acts">
                    {app.path && app.trashable && <RevealButton path={app.path} />}
                    {app.trashable && app.path ? (
                      <FlagButton path={app.path} size={app.size} name={app.name} />
                    ) : app.uninstall ? (
                      <IconButton label={`Can't go to the ${trash}. Copy: ${app.uninstall}`} onClick={() => void copy(app.uninstall!)}>
                        <Copy size={14} strokeWidth={1.75} />
                      </IconButton>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <Empty title={`Nothing called "${text}" is installed`}>Try part of the name, or another source.</Empty>
      )}
    </div>
  );
}
