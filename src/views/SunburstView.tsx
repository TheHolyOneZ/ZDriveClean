import { useEffect, useRef, useState, useCallback } from "react";
import * as d3Hierarchy from "d3-hierarchy";
import { scaleSequential } from "d3-scale";
import { interpolateRainbow } from "d3-scale-chromatic";
import type { TreeNode } from "../lib/tauri";
import { api } from "../lib/tauri";
import { useScanStore } from "../store/scan";
import { useQueueStore } from "../store/queue";
import { viewCache } from "../lib/viewCache";
import { formatBytes } from "../lib/format";

interface Tooltip { x: number; y: number; node: TreeNode; isCenter?: boolean }

const TWO_PI = 2 * Math.PI;

export function SunburstView() {
  const { scanId, currentPath, navigateTo, navigateUp, breadcrumb } = useScanStore();
  const { isMarked, mark, unmark } = useQueueStore();
  const [subtree, setSubtree] = useState<TreeNode | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const arcsRef = useRef<{ startAngle: number; endAngle: number; innerR: number; outerR: number; node: TreeNode }[]>([]);
  const centerRef = useRef({ cx: 0, cy: 0 });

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

    const cx = width / 2, cy = height / 2;
    centerRef.current = { cx, cy };
    const maxR = Math.min(width, height) / 2 - 10;
    const centerR = maxR * 0.12;

    const root = d3Hierarchy
      .hierarchy(subtree, (d) => (d.is_dir && d.children.length > 0 ? d.children : null))
      .sum((d) => (!d.is_dir ? d.size : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    d3Hierarchy.partition<TreeNode>().size([TWO_PI, root.height + 1])(root);

    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, width, height);
    const colorScale = scaleSequential(interpolateRainbow).domain([0, root.height + 1]);
    const arcs: typeof arcsRef.current = [];

    root.descendants().forEach((d) => {
      const n = d as d3Hierarchy.HierarchyRectangularNode<TreeNode>;
      const startAngle = n.x0 - Math.PI / 2;
      const endAngle   = n.x1 - Math.PI / 2;
      const innerR = (n.y0 / (root.height + 1)) * maxR;
      const outerR = (n.y1 / (root.height + 1)) * maxR;

      if (endAngle - startAngle < 0.004) return;

      const marked = isMarked(d.data.path);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, startAngle, endAngle);
      ctx.arc(cx, cy, innerR, endAngle, startAngle, true);
      ctx.closePath();
      ctx.fillStyle = marked ? "#e85252" : (colorScale(n.y0) as string);
      ctx.fill();
      ctx.strokeStyle = "#0a0d12";
      ctx.lineWidth = 0.5;
      ctx.stroke();

      arcs.push({ startAngle, endAngle, innerR, outerR, node: d.data });
    });

    arcsRef.current = arcs;


    const canGoUp = breadcrumb.length > 1;
    ctx.beginPath();
    ctx.arc(cx, cy, centerR, 0, TWO_PI);
    ctx.fillStyle = canGoUp ? "rgba(91,116,245,0.18)" : "rgba(255,255,255,0.04)";
    ctx.fill();
    ctx.strokeStyle = canGoUp ? "rgba(91,116,245,0.5)" : "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (canGoUp) {
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.font = "bold 10px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("↑ up", cx, cy);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.font = "9px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("root", cx, cy);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
  }, [subtree, isMarked, breadcrumb]);

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    const ro = new ResizeObserver(() => draw());
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [draw]);

  const hitTest = (mx: number, my: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const r = canvas.getBoundingClientRect();
    const { cx, cy } = centerRef.current;
    const x = mx - r.left - cx, y = my - r.top - cy;
    const dist = Math.sqrt(x * x + y * y);
    let angle = Math.atan2(y, x);

    return arcsRef.current.find(({ startAngle, endAngle, innerR, outerR }) => {
      if (dist < innerR || dist > outerR) return false;
      let a = angle;
      while (a < startAngle) a += TWO_PI;
      return a <= endAngle;
    }) ?? null;
  };

  const isCenterClick = (mx: number, my: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const r = canvas.getBoundingClientRect();
    const { cx, cy } = centerRef.current;
    const x = mx - r.left - cx, y = my - r.top - cy;
    const dist = Math.sqrt(x * x + y * y);
    const maxR = Math.min(canvas.width, canvas.height) / 2 - 10;
    return dist <= maxR * 0.12;
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (isCenterClick(e.clientX, e.clientY) && breadcrumb.length > 1) {
      setTooltip({ x: e.clientX + 12, y: e.clientY + 12, node: subtree!, isCenter: true });
      return;
    }
    const hit = hitTest(e.clientX, e.clientY);
    setTooltip(hit ? { x: e.clientX + 12, y: e.clientY + 12, node: hit.node } : null);
  };

  const onClick = (e: React.MouseEvent) => {
    if (isCenterClick(e.clientX, e.clientY)) {
      if (breadcrumb.length > 1) navigateUp();
      return;
    }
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
            {tooltip.isCenter ? "Click to go up"
              : tooltip.node.is_dir ? "Click to drill in"
              : isMarked(tooltip.node.path) ? "Click to unmark" : "Click to mark"}
          </div>
          {!tooltip.isCenter && (
            <button className="tt-reveal" onClick={() => api.openInExplorer(tooltip.node.path)}>
              Reveal in file manager
            </button>
          )}
        </div>
      )}
    </div>
  );
}
