import { useEffect, useRef, useState, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Folder, FileText, Loader2, ArrowDownUp, Filter, Search, X, FolderOpen } from "lucide-react";
import { MarkButton } from "../components/MarkButton";
import { formatBytes } from "../lib/format";
import { useScanStore } from "../store/scan";
import { useQueueStore } from "../store/queue";
import { api } from "../lib/tauri";
import { viewCache } from "../lib/viewCache";
import type { TreeNode } from "../lib/tauri";

type SortMode   = "size" | "name";
type FilterMode = "all"  | "dirs" | "files";

const COLS = "24px 1fr 76px 120px 28px 28px";

export function BrowserView() {
  const { scanId, currentPath, navigateTo } = useScanStore();
  const { isMarked } = useQueueStore();
  const [children, setChildren] = useState<TreeNode[]>([]);
  const [loading, setLoading]   = useState(false);
  const [sort, setSort]         = useState<SortMode>("size");
  const [filter, setFilter]     = useState<FilterMode>("all");
  const [search, setSearch]     = useState("");
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!scanId || !currentPath) return;
    const cached = viewCache.getSubtree(currentPath);
    if (cached) { setChildren(cached.children ?? []); return; }
    setLoading(true);
    api.getSubtree(scanId, currentPath, 2).then((node) => {
      if (node) {
        viewCache.setSubtree(currentPath, node);
        setChildren(node.children ?? []);
      }
    }).finally(() => setLoading(false));
  }, [scanId, currentPath]);

  useEffect(() => { setSearch(""); }, [currentPath]);

  const displayed = useMemo(() => {
    let list = filter === "dirs"  ? children.filter(c => c.is_dir)
             : filter === "files" ? children.filter(c => !c.is_dir)
             : children;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(c => c.name.toLowerCase().includes(q));
    }
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [children, sort, filter, search]);

  const virtualizer = useVirtualizer({
    count: displayed.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 12,
  });

  const maxSize = displayed.find(c => !c.is_dir)?.size ?? displayed[0]?.size ?? 1;

  if (loading) return (
    <div className="empty-state" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <Loader2 size={16} className="spin" /> Loading…
    </div>
  );

  if (!children.length) return <div className="empty-state">This folder is empty.</div>;

  return (
    <div className="browser-view">
      <div className="view-toolbar">
        <div className="vs-search-wrap">
          <span className="vs-search-icon"><Search size={12} strokeWidth={2} /></span>
          <input
            className="vs-search-input"
            placeholder="Filter…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <button className="vs-search-clear" onClick={() => setSearch("")}>
              <X size={11} strokeWidth={2.5} />
            </button>
          )}
        </div>
        <div className="vtb-sep" />
        <div className="vtb-group">
          <button className={`vtb-btn${sort === "size" ? " active" : ""}`} onClick={() => setSort("size")}>
            <ArrowDownUp size={11} strokeWidth={2} /> Size
          </button>
          <button className={`vtb-btn${sort === "name" ? " active" : ""}`} onClick={() => setSort("name")}>
            <ArrowDownUp size={11} strokeWidth={2} /> Name
          </button>
        </div>
        <div className="vtb-sep" />
        <div className="vtb-group">
          <button className={`vtb-btn${filter === "all"   ? " active" : ""}`} onClick={() => setFilter("all")}>All</button>
          <button className={`vtb-btn${filter === "dirs"  ? " active" : ""}`} onClick={() => setFilter("dirs")}>
            <Folder size={11} strokeWidth={1.75} /> Folders
          </button>
          <button className={`vtb-btn${filter === "files" ? " active" : ""}`} onClick={() => setFilter("files")}>
            <Filter size={11} strokeWidth={1.75} /> Files
          </button>
        </div>
        <span className="vtb-count">{displayed.length} items</span>
      </div>

      <div className="browser-header" style={{ gridTemplateColumns: COLS }}>
        <span />
        <span>Name</span>
        <span style={{ textAlign: "right" }}>Size</span>
        <span />
        <span />
        <span />
      </div>
      <div ref={parentRef} className="browser-scroll">
        <div style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((vItem) => {
            const child = displayed[vItem.index];
            const pct = maxSize > 0 ? (child.size / maxSize) * 100 : 0;
            return (
              <div
                key={child.path}
                className={`browser-row${isMarked(child.path) ? " browser-row--marked" : ""}`}
                style={{ transform: `translateY(${vItem.start}px)`, gridTemplateColumns: COLS }}
              >
                <span className={`browser-icon ${child.is_dir ? "dir" : "file"}`}>
                  {child.is_dir
                    ? <Folder size={15} strokeWidth={1.5} />
                    : <FileText size={14} strokeWidth={1.5} />}
                </span>
                <span
                  className={`browser-name ${child.is_dir ? "dir" : "file"}`}
                  onClick={() => child.is_dir && navigateTo(child)}
                >
                  {child.name}
                </span>
                <span className="browser-size">{formatBytes(child.size)}</span>
                <div className="browser-bar-track">
                  <div className="browser-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                <button
                  className="reveal-btn"
                  title="Reveal in file manager"
                  onClick={() => api.openInExplorer(child.path)}
                >
                  <FolderOpen size={13} strokeWidth={1.75} />
                </button>
                <MarkButton path={child.path} size={child.size} name={child.name} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
