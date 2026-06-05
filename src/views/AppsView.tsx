import { useEffect, useRef, useState, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Loader2, AppWindow, Trash2, Search, X } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useQueueStore } from "../store/queue";
import { formatBytes } from "../lib/format";
import { MarkButton } from "../components/MarkButton";

interface InstalledApp {
  name: string;
  version: string;
  size: number;
  source: string;
  path: string | null;
}

type SortMode = "size" | "name";

const SOURCE_COLORS: Record<string, string> = {
  flatpak:  "#5b74f5",
  snap:     "#f5a623",
  dpkg:     "#45c99b",
  rpm:      "#e85252",
  pacman:   "#4cc8f9",
  appimage: "#c87ef9",
};

const ALL_SOURCES = ["flatpak", "snap", "dpkg", "rpm", "pacman", "appimage"];

export function AppsView() {
  const { isMarked } = useQueueStore();
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<SortMode>("size");
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLoading(true);
    invoke<InstalledApp[]>("list_installed_apps")
      .then(setApps)
      .finally(() => setLoading(false));
  }, []);

  const presentSources = useMemo(() => {
    const s = new Set(apps.map(a => a.source));
    return ALL_SOURCES.filter(src => s.has(src));
  }, [apps]);

  const displayed = useMemo(() => {
    let list = sourceFilter ? apps.filter(a => a.source === sourceFilter) : apps;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(a =>
        a.name.toLowerCase().includes(q) ||
        (a.path ?? "").toLowerCase().includes(q)
      );
    }
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [apps, sort, sourceFilter, search]);

  const virtualizer = useVirtualizer({
    count: displayed.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 12,
  });

  const maxSize = displayed[0]?.size ?? 1;

  if (loading) return (
    <div className="empty-state" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <Loader2 size={16} className="spin" /> Detecting installed apps…
    </div>
  );
  if (!apps.length) return (
    <div className="empty-state">
      <AppWindow size={28} strokeWidth={1} style={{ opacity: 0.3, marginBottom: 8 }} />
      No apps detected.
    </div>
  );

  const totalSize = displayed.reduce((s, a) => s + a.size, 0);

  return (
    <div className="apps-view">

      <div className="apps-toolbar">
        <div className="vs-search-wrap">
          <span className="vs-search-icon"><Search size={12} strokeWidth={2} /></span>
          <input
            className="vs-search-input"
            placeholder="Search apps…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <button className="vs-search-clear" onClick={() => setSearch("")}>
              <X size={11} strokeWidth={2.5} />
            </button>
          )}
        </div>
        <div className="vtb-sep" style={{ margin: "0 4px" }} />
        <div className="ext-filter-bar" style={{ flex: 1, margin: 0, padding: 0, border: "none", background: "none" }}>
          <button
            className={`ext-chip${!sourceFilter ? " active" : ""}`}
            onClick={() => setSourceFilter(null)}
          >All</button>
          {presentSources.map(src => (
            <button
              key={src}
              className={`ext-chip${sourceFilter === src ? " active" : ""}`}
              style={sourceFilter === src ? { borderColor: SOURCE_COLORS[src], color: SOURCE_COLORS[src] } : {}}
              onClick={() => setSourceFilter(sourceFilter === src ? null : src)}
            >
              <span className="av-dot" style={{ background: SOURCE_COLORS[src] }} />
              {src}
            </button>
          ))}
          <span className="ext-count">{displayed.length} apps · {formatBytes(totalSize)}</span>
        </div>
        <div className="vtb-sep" style={{ margin: "0 4px" }} />
        <div className="vtb-group" style={{ flexShrink: 0 }}>
          <button className={`vtb-btn${sort === "size" ? " active" : ""}`} onClick={() => setSort("size")}>Size</button>
          <button className={`vtb-btn${sort === "name" ? " active" : ""}`} onClick={() => setSort("name")}>Name</button>
        </div>
      </div>

      <div className="browser-header apps-header">
        <span>#</span>
        <span>App</span>
        <span>Source</span>
        <span style={{ textAlign: "right" }}>Size</span>
        <span />
        <span />
      </div>

      <div ref={parentRef} className="browser-scroll">
        <div style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((vItem) => {
            const app = displayed[vItem.index];
            const pct = maxSize > 0 ? (app.size / maxSize) * 100 : 0;
            const marked = app.path ? isMarked(app.path) : false;
            return (
              <div
                key={`${app.source}:${app.name}`}
                className={`browser-row apps-row${marked ? " browser-row--marked" : ""}`}
                style={{ transform: `translateY(${vItem.start}px)` }}
              >
                <span className="rank">{vItem.index + 1}</span>
                <span className="av-name-col">
                  <span className={`browser-name file${marked ? " marked" : ""}`}>{app.name}</span>
                  {app.version && <span className="av-version">{app.version}</span>}
                </span>
                <span>
                  <span
                    className="av-badge"
                    style={{
                      background: `${SOURCE_COLORS[app.source]}22`,
                      color: SOURCE_COLORS[app.source],
                      borderColor: `${SOURCE_COLORS[app.source]}44`,
                    }}
                  >{app.source}</span>
                </span>
                <span className="browser-size">{app.size > 0 ? formatBytes(app.size) : "—"}</span>
                <div className="browser-bar-track">
                  {app.size > 0 && <div className="browser-bar-fill" style={{ width: `${pct}%` }} />}
                </div>
                {app.path
                  ? <MarkButton path={app.path} size={app.size} name={app.name} />
                  : <span className="av-no-trash"><Trash2 size={12} strokeWidth={1.5} style={{ opacity: 0.18 }} /></span>
                }
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
