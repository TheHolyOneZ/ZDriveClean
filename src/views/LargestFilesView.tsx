import { useEffect, useMemo, useState } from "react";
import { api, type TreeNode } from "../lib/tauri";
import { cached } from "../lib/cache";
import { formatBytes, plural } from "../lib/format";
import { matcher } from "../lib/pattern";
import { useScanStore } from "../store/scan";
import { complain } from "../store/toasts";
import { Empty, reveal, Skeleton } from "../ui/Bits";
import { SearchField } from "../ui/Controls";
import { EntryList } from "../ui/EntryList";

const extOf = (name: string) => {
  const i = name.lastIndexOf(".");
  return i > 0 && name.length - i <= 10 ? name.slice(i + 1).toLowerCase() : "";
};

export function LargestFilesView() {
  const { scanId, scanRoot } = useScanStore();
  const [files, setFiles] = useState<TreeNode[] | null>(null);
  const [ext, setExt] = useState<string | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    if (!scanId || !scanRoot) return;
    let live = true;
    cached("largest", () => api.getTopFiles(scanId, scanRoot, 1000)).then((f) => live && setFiles(f)).catch(complain);
    return () => {
      live = false;
    };
  }, [scanId, scanRoot]);

  const exts = useMemo(() => {
    const sums = new Map<string, number>();
    for (const f of files ?? []) {
      const e = extOf(f.name);
      if (e) sums.set(e, (sums.get(e) ?? 0) + f.size);
    }
    return [...sums].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([e]) => e);
  }, [files]);

  const rule = useMemo(() => matcher(text), [text]);
  const shown = useMemo(
    () => (files ?? []).filter((f) => (!ext || extOf(f.name) === ext) && rule.test(f.name, f.path)),
    [files, ext, rule],
  );

  if (!files) return <Skeleton tall />;
  if (!files.length) return <Empty title="No files in this scan">Pick a folder with something in it.</Empty>;

  return (
    <div className="view">
      <div className="toolbar">
        <SearchField patterns broken={rule.problem} value={text} onChange={setText} label="Filter by name or folder" placeholder="Filter by name or folder" />
        <div className="chips" role="group" aria-label="File type">
          {exts.map((e) => (
            <button key={e} type="button" className="chip data" aria-pressed={ext === e} onClick={() => setExt(ext === e ? null : e)}>.{e}</button>
          ))}
        </div>
        <span className="toolbar-count num">{plural(shown.length, "file")}, {formatBytes(shown.reduce((s, f) => s + f.size, 0))}</span>
      </div>
      {shown.length ? (
        <EntryList label="Largest files" items={shown} ranked paths onOpen={(f) => reveal(f.path)} />
      ) : (
        <Empty title="No large file matches that">Only the 1,000 largest files are listed here. Search covers everything.</Empty>
      )}
    </div>
  );
}
