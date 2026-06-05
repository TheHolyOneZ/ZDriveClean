import { useState, useMemo } from "react";
import { X, Trash2, Check, Search, CheckSquare, Square, Minus, FolderOpen } from "lucide-react";
import { useQueueStore } from "../store/queue";
import { api } from "../lib/tauri";
import { viewCache } from "../lib/viewCache";
import { formatBytes } from "../lib/format";

interface Props {
  onClose: () => void;
  onRescan?: () => void;
}

export function CleanupQueue({ onClose, onRescan }: Props) {
  const { items, unmark, load } = useQueueStore();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ reclaimed: number; failed: number } | null>(null);
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set(Array.from(items.keys()))
  );

  const list = Array.from(items.values());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((i) => i.name.toLowerCase().includes(q) || i.path.toLowerCase().includes(q));
  }, [list, search]);

  const allChecked = filtered.length > 0 && filtered.every((i) => checked.has(i.path));
  const someChecked = filtered.some((i) => checked.has(i.path));

  const toggleAll = () => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (allChecked) filtered.forEach((i) => next.delete(i.path));
      else filtered.forEach((i) => next.add(i.path));
      return next;
    });
  };

  const toggleItem = (path: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });

  const removeChecked = async () => {
    const targets = filtered.filter((i) => checked.has(i.path));
    for (const item of targets) await unmark(item.path);
    setChecked((prev) => {
      const next = new Set(prev);
      targets.forEach((i) => next.delete(i.path));
      return next;
    });
  };

  const execute = async () => {
    const paths = list.filter((i) => checked.has(i.path)).map((i) => i.path);
    if (!paths.length) return;
    setRunning(true);
    try {
      const r = await api.trashPaths(paths);
      await load();
      setResult({ reclaimed: r.reclaimed_bytes, failed: r.failed.length });
    } catch (e) {
      console.error(e);
    } finally {
      setRunning(false);
    }
  };

  const handleDone = () => {
    viewCache.clear();
    onClose();
    onRescan?.();
  };

  const checkedItems = list.filter((i) => checked.has(i.path));
  const checkedCount = checkedItems.length;
  const checkedBytes = checkedItems.reduce((s, i) => s + i.size, 0);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal cq-modal" onClick={(e) => e.stopPropagation()}>


        <div className="modal-header">
          <h2>Cleanup Queue</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="cq-total-badge">{list.length} items · {formatBytes(list.reduce((s, i) => s + i.size, 0))}</span>
            <button className="modal-close" onClick={onClose}>
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>

        {result ? (
          <div className="cleanup-result">
            <div className="result-check"><Check size={28} strokeWidth={2} /></div>
            <p className="result-headline">{formatBytes(result.reclaimed)} moved to Trash</p>
            <p className="result-sub">Recoverable from your system Trash.</p>
            {result.failed > 0 && <p className="result-warn">{result.failed} item(s) failed.</p>}
            <p className="result-sub" style={{ fontSize: 11, opacity: 0.6 }}>Views will rescan to reflect changes.</p>
            <button className="btn-primary" onClick={handleDone}>Done</button>
          </div>
        ) : (
          <>

            <div className="cq-search-row">
              <div className="cq-search-wrap">
                <Search size={13} strokeWidth={1.75} className="cq-search-icon" />
                <input
                  className="cq-search-input"
                  placeholder="Filter by name or path…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoFocus
                />
                {search && (
                  <button className="cq-search-clear" onClick={() => setSearch("")}>
                    <X size={11} strokeWidth={2.5} />
                  </button>
                )}
              </div>
            </div>


            <div className="cq-toolbar">
              <button className="cq-select-all" onClick={toggleAll}>
                {allChecked
                  ? <CheckSquare size={14} strokeWidth={1.75} style={{ color: "var(--ac)" }} />
                  : someChecked
                  ? <Minus size={14} strokeWidth={2.5} style={{ color: "var(--t2)" }} />
                  : <Square size={14} strokeWidth={1.75} style={{ color: "var(--t3)" }} />}
                <span>{allChecked ? "Deselect all" : "Select all"}{search ? " visible" : ""}</span>
              </button>
              <span className="cq-sel-count">
                {checkedCount} selected · {formatBytes(checkedBytes)}
              </span>
              {checkedCount > 0 && filtered.some((i) => checked.has(i.path)) && (
                <button className="cq-btn-dequeue" onClick={removeChecked}>
                  Remove from queue
                </button>
              )}
            </div>


            <div className="queue-list">
              {filtered.length === 0 ? (
                <p className="queue-empty">
                  {list.length === 0 ? "Queue is empty." : "No items match the filter."}
                </p>
              ) : (
                filtered.map((item) => {
                  const isChecked = checked.has(item.path);
                  return (
                    <div
                      key={item.path}
                      className={`queue-item${isChecked ? " queue-item--checked" : ""}`}
                      onClick={() => toggleItem(item.path)}
                    >
                      <div className="cq-cb">
                        {isChecked
                          ? <CheckSquare size={14} strokeWidth={1.75} style={{ color: "var(--rd)" }} />
                          : <Square size={14} strokeWidth={1.75} style={{ color: "var(--t3)" }} />}
                      </div>
                      <div className="queue-item-info">
                        <span className="queue-item-name">{item.name}</span>
                        <span className="queue-item-path">{item.path}</span>
                      </div>
                      <span className="queue-item-size">{formatBytes(item.size)}</span>
                      <button
                        className="cq-reveal-btn"
                        title="Reveal in file manager"
                        onClick={(e) => { e.stopPropagation(); api.openInExplorer(item.path); }}
                      >
                        <FolderOpen size={13} strokeWidth={1.75} />
                      </button>
                      <button
                        className="queue-item-remove"
                        title="Remove from queue"
                        onClick={(e) => { e.stopPropagation(); unmark(item.path); }}
                      >
                        <X size={13} strokeWidth={2} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>


            <div className="modal-footer">
              <span className="modal-total">
                Trashing <strong>{checkedCount}</strong> of {list.length} &middot;{" "}
                <strong style={{ color: "var(--rd)" }}>{formatBytes(checkedBytes)}</strong>
              </span>
              <div className="modal-actions">
                <button className="btn-ghost" onClick={onClose}>Cancel</button>
                <button
                  className="btn-danger"
                  disabled={running || checkedCount === 0}
                  onClick={execute}
                >
                  <Trash2 size={13} strokeWidth={2} />
                  {running ? "Moving…" : `Trash ${checkedCount}`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
