import { useEffect, useRef, useState, useCallback } from "react";
import * as d3Hierarchy from "d3-hierarchy";
import type { TreeNode } from "../lib/tauri";
import { api } from "../lib/tauri";
import { useScanStore } from "../store/scan";
import { useQueueStore } from "../store/queue";
import { viewCache } from "../lib/viewCache";
import { formatBytes } from "../lib/format";

interface Tooltip { x: number; y: number; node: TreeNode }

const PALETTE = [
  "#5b74f5", "#e85252", "#45c99b", "#f5a623",
  "#c87ef9", "#4cc8f9", "#f07855", "#72c552",
  "#f9b76b", "#e876c8", "#52b8e8", "#b8c552",
];

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function darkenColor(hex: string, depth: number): string {
  const [r, g, b] = hexToRgb(hex);
  const factor = Math.max(0.32, 1 - (depth - 1) * 0.2);
  return `rgb(${Math.round(r * factor)},${Math.round(g * factor)},${Math.round(b * factor)})`;
}

export function TreemapView() {
  const { scanId, currentPath, navigateTo } = useScanStore();
  const { isMarked, mark, unmark } = useQueueStore();
  const [subtree, setSubtree] = useState<TreeNode | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const nodesRef = useRef<{ rect: [number, number, number, number]; node: TreeNode }[]>([]);

  useEffect(() => {
    if (!scanId || !currentPath) return;
    const cached = viewCache.getSubtree(currentPath);
    if (cached) { setSubtree(cached); return; }
    api.getSubtree(scanId, currentPath, 8).then((node) => {
      if (node) { viewCache.setSubtree(currentPath, node); setSubtree(node); }
    });
  }, [scanId, currentPath]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !subtree) return;

    const { width, height } = container.getBoundingClientRect();
    canvas.width = width;
    canvas.height = height;

    const root = d3Hierarchy
      .hierarchy(subtree, (d) => (d.is_dir && d.children.length > 0 ? d.children : null))
      .sum((d) => (!d.is_dir ? d.size : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    d3Hierarchy.treemap<TreeNode>()
      .size([width, height])
      .padding(1)
      .paddingTop(17)
      .paddingOuter(2)(root);


    const colorMap = new Map<string, string>();
    root.children?.forEach((child, i) => {
      colorMap.set(child.data.path, PALETTE[i % PALETTE.length]);
    });

    const getBaseColor = (node: d3Hierarchy.HierarchyNode<TreeNode>): string => {
      let n: d3Hierarchy.HierarchyNode<TreeNode> | null = node;
      while (n && n.depth > 1) n = n.parent;
      if (n && n.depth === 1) return colorMap.get(n.data.path) ?? PALETTE[0];
      return PALETTE[0];
    };

    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, width, height);
    const rects: typeof nodesRef.current = [];


    ctx.fillStyle = "#07090f";
    ctx.fillRect(0, 0, width, height);


    root.leaves().forEach((leaf) => {
      const n = leaf as d3Hierarchy.HierarchyRectangularNode<TreeNode>;
      const x0 = n.x0, y0 = n.y0, w = n.x1 - n.x0, h = n.y1 - n.y0;
      if (w < 2 || h < 2) return;

      const marked = isMarked(leaf.data.path);
      const baseColor = getBaseColor(leaf);
      ctx.fillStyle = marked ? "#c0392b" : darkenColor(baseColor, leaf.depth);
      ctx.fillRect(x0, y0, w, h);

      if (w > 32 && h > 14) {
        ctx.fillStyle = marked ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.78)";
        const fontSize = Math.min(11, Math.max(8, Math.sqrt(w * h) / 7));
        ctx.font = `${fontSize}px system-ui`;
        ctx.fillText(leaf.data.name, x0 + 4, y0 + fontSize + 2, w - 8);
        if (h > fontSize * 2 + 8) {
          ctx.fillStyle = marked ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.45)";
          ctx.font = `9px system-ui`;
          ctx.fillText(formatBytes(leaf.data.size), x0 + 4, y0 + fontSize + 14, w - 8);
        }
      }

      rects.push({ rect: [x0, y0, n.x1, n.y1], node: leaf.data });
    });


    root.descendants().filter(d => d.children && d.depth > 0).forEach((d) => {
      const n = d as d3Hierarchy.HierarchyRectangularNode<TreeNode>;
      const x0 = n.x0, y0 = n.y0, w = n.x1 - n.x0;
      if (w < 24) return;

      const baseColor = getBaseColor(d);

      ctx.fillStyle = darkenColor(baseColor, Math.max(1, d.depth - 1));
      ctx.fillRect(x0, y0, w, 16);
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(x0, y0, w, 16);

      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.font = "bold 9px system-ui";
      ctx.fillText(d.data.name, x0 + 4, y0 + 11, w - 8);
    });

    nodesRef.current = rects;
  }, [subtree, isMarked]);

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    const ro = new ResizeObserver(() => draw());
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [draw]);

  const hitTest = (cx: number, cy: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const r = canvas.getBoundingClientRect();
    const x = cx - r.left, y = cy - r.top;
    return nodesRef.current.find(({ rect: [x0, y0, x1, y1] }) =>
      x >= x0 && x <= x1 && y >= y0 && y <= y1
    ) ?? null;
  };

  const onMouseMove = (e: React.MouseEvent) => {
    const hit = hitTest(e.clientX, e.clientY);
    setTooltip(hit ? { x: e.clientX + 12, y: e.clientY + 12, node: hit.node } : null);
  };

  const onClick = (e: React.MouseEvent) => {
    const hit = hitTest(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.node.is_dir) navigateTo(hit.node);
    else if (isMarked(hit.node.path)) unmark(hit.node.path);
    else mark(hit.node.path, hit.node.size, hit.node.name);
  };

  return (
    <div ref={containerRef} className="treemap-container">
      <canvas
        ref={canvasRef} className="treemap-canvas"
        onMouseMove={onMouseMove} onMouseLeave={() => setTooltip(null)} onClick={onClick}
      />
      {tooltip && (
        <div className="viz-tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
          <strong>{tooltip.node.name}</strong>
          <div className="tt-size">{formatBytes(tooltip.node.size)}</div>
          <div className="tt-hint">
            {tooltip.node.is_dir ? "Click to drill in"
              : isMarked(tooltip.node.path) ? "Click to unmark" : "Click to mark"}
          </div>
          <button className="tt-reveal" onClick={() => api.openInExplorer(tooltip.node.path)}>
            Reveal in file manager
          </button>
        </div>
      )}
    </div>
  );
}
