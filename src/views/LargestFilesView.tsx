import { useEffect, useRef, useState, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { FileText, Loader2, Search, X, FolderOpen } from "lucide-react";
import type { TreeNode } from "../lib/tauri";
import { api } from "../lib/tauri";
import { useScanStore } from "../store/scan";
import { useQueueStore } from "../store/queue";
import { viewCache } from "../lib/viewCache";
import { formatBytes } from "../lib/format";
import { MarkButton } from "../components/MarkButton";

const COLS = "32px 24px 1fr 76px 120px 28px 28px";

function getExt(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function LargestFilesView() {
  const { scanId, scanRoot } = useScanStore();
  const { isMarked } = useQueueStore();
  const [files, setFiles]     = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [extFilter, setExtFilter] = useState<string | null>(null);
  const [search, setSearch]   = useState("");
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!scanId || !scanRoot) return;
    const cached = viewCache.getTopFiles();
    if (cached) { setFiles(cached); return; }
    setLoading(true);
    api.getTopFiles(scanId, scanRoot, 1000)
      .then((f) => { viewCache.setTopFiles(f); setFiles(f); })
      .finally(() => setLoading(false));
  }, [scanId, scanRoot]);

  const topExts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of files) {
      const e = getExt(f.name);
      if (e) counts[e] = (counts[e] ?? 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([e]) => e);
  }, [files]);

  const displayed = useMemo(() => {
    let list = extFilter ? files.filter(f => getExt(f.name) === extFilter) : files;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(f => f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q));
    }
    return list;
  }, [files, extFilter, search]);

  const virtualizer = useVirtualizer({
    count: displayed.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 12,
  });

  if (loading) return (
    <div className="empty-state" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <Loader2 size={16} className="spin" /> Loading…
    </div>
  );
  if (!files.length) return <div className="empty-state">No files found.</div>;

  const maxSize = displayed[0]?.size ?? 1;

  return (
    <div className="largest-view">
      <div className="view-toolbar">
        <div className="vs-search-wrap">
          <span className="vs-search-icon"><Search size={12} strokeWidth={2} /></span>
          <input
            className="vs-search-input"
            placeholder="Search files…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <button className="vs-search-clear" onClick={() => setSearch("")}>
              <X size={11} strokeWidth={2.5} />
            </button>
          )}
        </div>
        {topExts.length > 0 && (
          <>
            <div className="vtb-sep" />
            <div className="ext-filter-bar" style={{ margin: 0, padding: 0, border: "none", background: "none" }}>
              <button
                className={`ext-chip${!extFilter ? " active" : ""}`}
                onClick={() => setExtFilter(null)}
              >All</button>
              {topExts.map((e) => (
                <button
                  key={e}
                  className={`ext-chip${extFilter === e ? " active" : ""}`}
                  onClick={() => setExtFilter(extFilter === e ? null : e)}
                >.{e}</button>
              ))}
            </div>
          </>
        )}
        <span className="vtb-count">{displayed.length} files</span>
      </div>

      <div className="browser-header" style={{ gridTemplateColumns: COLS }}>
        <span>#</span>
        <span />
        <span>File</span>
        <span style={{ textAlign: "right" }}>Size</span>
        <span />
        <span />
        <span />
      </div>
      <div ref={parentRef} className="browser-scroll">
        <div style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((vItem) => {
            const file = displayed[vItem.index];
            const pct  = (file.size / maxSize) * 100;
            return (
              <div
                key={file.path}
                className={`browser-row${isMarked(file.path) ? " browser-row--marked" : ""}`}
                style={{ transform: `translateY(${vItem.start}px)`, gridTemplateColumns: COLS }}
              >
                <span className="rank">{vItem.index + 1}</span>
                <span className="browser-icon file">
                  <FileText size={14} strokeWidth={1.5} />
                </span>
                <span className="browser-name file" title={file.path}>{file.name}</span>
                <span className="browser-size">{formatBytes(file.size)}</span>
                <div className="browser-bar-track">
                  <div className="browser-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                <button
                  className="reveal-btn"
                  title="Reveal in file manager"
                  onClick={() => api.openInExplorer(file.path)}
                >
                  <FolderOpen size={13} strokeWidth={1.75} />
                </button>
                <MarkButton path={file.path} size={file.size} name={file.name} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
