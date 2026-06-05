import { useEffect, useState } from "react";
import { Sparkles, Plus, ScanSearch } from "lucide-react";
import { api } from "../lib/tauri";
import type { SuggestionCategory } from "../lib/tauri";
import { useScanStore } from "../store/scan";
import { useQueueStore } from "../store/queue";
import { formatBytes } from "../lib/format";

export function SuggestionsView() {
  const { scanId, scanRoot } = useScanStore();
  const { mark, isMarked } = useQueueStore();
  const [categories, setCategories] = useState<SuggestionCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [dupLoading, setDupLoading] = useState(false);

  useEffect(() => {
    if (!scanRoot) return;
    setLoading(true);
    api.suggestCleanups(scanId!, scanRoot)
      .then(setCategories)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [scanRoot]);

  const addToQueue = (cat: SuggestionCategory) => {
    for (const item of cat.items) {
      if (!isMarked(item.path)) mark(item.path, item.size, item.name);
    }
  };

  const runDuplicates = async () => {
    if (!scanId || !scanRoot) return;
    setDupLoading(true);
    try {
      const groups = await api.findDuplicates(scanId, scanRoot);
      const cat: SuggestionCategory = {
        id: "duplicates",
        label: "Duplicate Files",
        description: "Byte-identical files — keep one copy, delete the rest.",
        safety: "review",
        total_bytes: groups.reduce((s, g) => s + g.reclaimable_bytes, 0),
        items: groups.flatMap((g) =>
          g.paths.slice(1).map((p) => ({
            path: p,
            name: p.split("/").pop() ?? p,
            size: g.size,
          }))
        ),
      };
      setCategories((prev) => [...prev.filter((c) => c.id !== "duplicates"), cat]);
    } catch (e) {
      console.error(e);
    } finally {
      setDupLoading(false);
    }
  };

  if (!scanRoot) return null;

  return (
    <div className="suggestions-panel">
      <p className="suggestions-title">
        <Sparkles size={11} strokeWidth={2} />
        Suggestions
      </p>

      {loading && <p className="suggestions-loading">Analyzing…</p>}

      {categories.map((cat) => (
        <div key={cat.id} className={`suggestion-card safety-${cat.safety}`}>
          <div className="suggestion-card-hd">
            <span className="suggestion-label">{cat.label}</span>
            <span className="suggestion-bytes">{formatBytes(cat.total_bytes)}</span>
          </div>
          <p className="suggestion-desc">{cat.description}</p>
          <div className="suggestion-rows">
            {cat.items.slice(0, 4).map((item) => (
              <div key={item.path} className="suggestion-row">
                <span className="suggestion-row-name" title={item.path}>
                  {item.name}
                </span>
                <span className="suggestion-row-size">{formatBytes(item.size)}</span>
              </div>
            ))}
            {cat.items.length > 4 && (
              <p className="suggestion-more">+{cat.items.length - 4} more</p>
            )}
          </div>
          <button className="btn-add-queue" onClick={() => addToQueue(cat)}>
            <Plus size={11} strokeWidth={2.5} />
            Add all to queue
          </button>
        </div>
      ))}

      <button className="btn-secondary" onClick={runDuplicates} disabled={dupLoading}>
        <ScanSearch size={13} strokeWidth={1.75} />
        {dupLoading ? "Scanning duplicates…" : "Find duplicates"}
      </button>
    </div>
  );
}
