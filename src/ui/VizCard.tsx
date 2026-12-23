import { useLayoutEffect, useRef, useState } from "react";
import { CornerDownRight, Flag, FolderOpen } from "lucide-react";
import type { TreeNode } from "../lib/tauri";
import { KIND_LABEL } from "../lib/kinds";
import { formatAge, formatShare, plural } from "../lib/format";
import { parentOf, tidy } from "../lib/paths";
import { mod } from "../lib/platform";
import { useQueueStore } from "../store/queue";
import { useScanStore } from "../store/scan";
import { reveal, Size, Swatch } from "./Bits";
import { Button } from "./Button";

export interface Spot { node: TreeNode; x: number; y: number }

interface Props { spot: Spot; pinned: boolean; whole: number; onOpen: (node: TreeNode) => void }

export function VizCard({ spot, pinned, whole, onOpen }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: -9999, top: 0 });
  const { node, x, y } = spot;
  const flag = useQueueStore((s) => s.stateOf(node.path));
  const toggle = useQueueStore((s) => s.toggle);
  const here = useScanStore((s) => s.breadcrumb[s.breadcrumb.length - 1]?.path);

  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.offsetParent?.getBoundingClientRect();
    if (!el || !box) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const left = x + 14 + w > box.width - 8 ? Math.max(8, x - w - 14) : x + 14;
    setAt({ left, top: Math.max(8, Math.min(box.height - h - 8, y + 14)) });
  }, [x, y, node.path, pinned]);

  const age = formatAge(node.newest);

  return (
    <div ref={ref} className={`viz-card${pinned ? " is-pinned" : ""}`} style={at} role={pinned ? "dialog" : undefined} aria-label={node.name}>
      <p className="viz-name"><Swatch kind={node.kind} /><strong className="cut">{node.name}</strong></p>
      <p className="viz-path data cut cut-start"><bdi>{tidy(node.rest ? node.path : parentOf(node.path))}</bdi></p>
      <p className="viz-size"><Size bytes={node.size} strong /><span>{formatShare(node.size, whole)} of this view</span></p>
      <p className="viz-facts">
        {node.rest ? "Too small to draw on their own" : node.is_dir ? `Folder with ${plural(node.files, "file")}` : KIND_LABEL[node.kind]}
        {age && `, last changed ${age}${/day$|today/.test(age) && age !== "1 day" ? "" : " ago"}`}
      </p>
      {pinned ? (
        <div className="viz-acts">
          {(node.is_dir || node.rest) && node.path !== here && (
            <Button small icon={<CornerDownRight size={14} strokeWidth={1.75} />} keys="Enter" onClick={() => onOpen(node)}>Open</Button>
          )}
          {!node.rest && (
            <Button small icon={<Flag size={14} strokeWidth={1.75} fill={flag === "off" ? "none" : "currentColor"} />} className={flag !== "off" ? "is-flagged" : ""} keys="Space" onClick={() => toggle(node)}>
              {flag === "on" ? "Unflag" : flag === "inside" ? "Covered" : "Flag"}
            </Button>
          )}
          <Button small icon={<FolderOpen size={14} strokeWidth={1.75} />} keys="O" onClick={() => reveal(node.path)}>Show in files</Button>
        </div>
      ) : (
        <p className="viz-hint">Click for actions{node.rest ? "" : `, ${mod("click")} to select`}{node.is_dir ? ", double-click to open" : ""}</p>
      )}
    </div>
  );
}
