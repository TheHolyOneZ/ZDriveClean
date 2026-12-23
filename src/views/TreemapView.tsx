import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from "d3-hierarchy";
import type { TreeNode } from "../lib/tauri";
import { ageColors, ageStep, hatch, inkOn, rockColors, rockOf, tape, token } from "../lib/kinds";
import { daysSince, formatBytes } from "../lib/format";
import { canRender3d } from "../three/rock";
import { usePrefs } from "../store/prefs";
import { useQueueStore } from "../store/queue";
import { picks, useSelectStore } from "../store/select";
import { Empty, Skeleton } from "../ui/Bits";
import { Segmented } from "../ui/Controls";
import { Legend } from "../ui/Legend";
import { VizCard } from "../ui/VizCard";
import { fitText, markPicked, useMapTree, usePicking } from "./useVizNodes";

const Relief = lazy(() => import("./ReliefMap").then((m) => ({ default: m.ReliefMap })));

export type Cell = HierarchyRectangularNode<TreeNode>;
const HEAD = 20;

const roomy = (n: Cell) => n.x1 - n.x0 > 44 && n.y1 - n.y0 > 40;

export function layoutMap(tree: TreeNode, width: number, height: number, heads: boolean): Cell {
  const root = hierarchy(tree, (d) => (d.children.length ? d.children : null))
    .sum((d) => (d.children.length ? 0 : d.size))
    .sort((a, b) => Number(a.data.rest ?? false) - Number(b.data.rest ?? false) || (b.value ?? 0) - (a.value ?? 0));
  return treemap<TreeNode>()
    .size([width, height])
    .tile(treemapSquarify.ratio(1.25))
    .paddingInner(2)
    .paddingOuter((n) => (n.depth === 0 ? 0 : 3))
    .paddingTop((n) => (n.depth === 0 ? 0 : heads && roomy(n as Cell) ? HEAD : 3))(root);
}

export function useBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}

export function TreemapView() {
  const tree = useMapTree(8, 3000);
  const { mapShape, mapColor, scenes, set } = usePrefs();
  const able = scenes && canRender3d();
  const relief = able && mapShape === "relief";

  if (!tree) return <Skeleton />;
  if (!tree.size) return <Empty title="Nothing to draw">Everything in this folder is empty.</Empty>;

  return (
    <div className="view">
      <div className="toolbar">
        {able && (
          <Segmented
            label="Shape"
            value={mapShape}
            onChange={(shape) => set({ mapShape: shape })}
            options={[
              { value: "plan", label: "Plan", tip: "Seen from above" },
              { value: "relief", label: "Relief", tip: "In 3D. The longer untouched, the taller" },
            ]}
          />
        )}
        <Segmented
          label="Color by"
          value={mapColor}
          onChange={(color) => set({ mapColor: color })}
          options={[{ value: "kind", label: "File type" }, { value: "age", label: "Age" }]}
        />
        <span className="toolbar-count">{relief ? "Drag to turn, scroll to zoom" : "Bigger area, bigger file"}</span>
      </div>
      {relief ? (
        <Suspense fallback={<div className="viz" />}><Relief tree={tree} /></Suspense>
      ) : (
        <Plan tree={tree} />
      )}
      <Legend by={mapColor} note={relief ? "Taller means longer since it changed" : undefined} />
    </div>
  );
}

function Plan({ tree }: { tree: TreeNode }) {
  const [host, box] = useBox();
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const from = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const { tone, mapColor, still } = usePrefs();
  const flags = useQueueStore((s) => s.items);
  const picked = useSelectStore((s) => s.items);
  const stateOf = useQueueStore((s) => s.stateOf);

  const root = useMemo(() => (box.w > 20 && box.h > 20 ? layoutMap(tree, box.w, box.h, true) : null), [tree, box]);
  const cells = useMemo(() => root?.descendants().filter((c) => c.depth > 0) ?? [], [root]);
  const byNode = useMemo(() => new Map(cells.map((c) => [c.data, c])), [cells]);

  const order = useCallback(() => (root?.children ?? []).flatMap((c) => [c, ...(c.children ?? [])]).map((c) => c.data), [root]);
  const locate = useCallback((n: TreeNode) => {
    const c = byNode.get(n);
    return c ? { x: Math.min(c.x1, c.x0 + 60), y: Math.min(c.y1, c.y0 + 30) } : { x: 0, y: 0 };
  }, [byNode]);
  const remember = useCallback((n: TreeNode) => {
    const c = byNode.get(n);
    from.current = c ? { x: c.x0, y: c.y0, w: c.x1 - c.x0, h: c.y1 - c.y0 } : null;
  }, [byNode]);
  const pick = usePicking(order, locate, remember);

  useEffect(() => {
    const el = base.current;
    if (!el || !root) return;
    const paint = () => {
      const scale = window.devicePixelRatio || 1;
      for (const c of [el, top.current!]) {
        c.width = box.w * scale;
        c.height = box.h * scale;
      }
      const ctx = el.getContext("2d")!;
      ctx.scale(scale, scale);
      const colors = rockColors();
      const ages = ageColors();
      const [raised, text1, text2, line, flag] = ["--raised", "--text-1", "--text-3", "--line-2", "--flag"].map(token);
      const ui = token("--font-ui");
      const data = token("--font-data");
      for (const c of cells) {
        const { x0, y0 } = c;
        const w = c.x1 - x0;
        const h = c.y1 - y0;
        if (w < 1 || h < 1) continue;
        if (c.children) {
          ctx.fillStyle = raised;
          ctx.beginPath();
          ctx.roundRect(x0, y0, w, h, 3);
          ctx.fill();
          ctx.strokeStyle = line;
          ctx.lineWidth = 1;
          ctx.stroke();
          if (roomy(c)) {
            ctx.font = `520 11px ${ui}`;
            const name = fitText(ctx, c.data.name, w - 14);
            const used = ctx.measureText(name).width;
            ctx.fillStyle = text1;
            ctx.fillText(name, x0 + 7, y0 + 14);
            ctx.font = `400 11px ${data}`;
            const size = formatBytes(c.data.size);
            const wide = ctx.measureText(size).width;
            if (used + wide + 26 < w) {
              ctx.fillStyle = text2;
              ctx.fillText(size, c.x1 - wide - 7, y0 + 14);
            }
          }
          continue;
        }
        const rock = rockOf(c.data.kind);
        const taped = flags.size > 0 && !c.data.rest && stateOf(c.data.path) !== "off";
        const fill = taped ? raised : mapColor === "age" ? ages[ageStep(daysSince(c.data.newest))] : colors[rock];
        const ink = taped ? text1 : inkOn(fill);
        ctx.fillStyle = (taped && tape(ctx, scale)) || fill;
        ctx.beginPath();
        ctx.roundRect(x0, y0, w, h, Math.min(2, w / 6, h / 6));
        ctx.fill();
        if (w * h > 1500 && mapColor === "kind" && !taped) {
          const pattern = hatch(ctx, rock, ink, scale);
          if (pattern) {
            ctx.globalAlpha = 0.14;
            ctx.fillStyle = pattern;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
        if (w > 46 && h > 20) {
          const big = w > 190 && h > 90;
          ctx.font = `${big ? 560 : 480} ${big ? 15 : 12}px ${ui}`;
          const name = fitText(ctx, c.data.name, w - 16);
          const wide = ctx.measureText(name).width;
          const two = h > (big ? 50 : 38);
          if (name) {
            ctx.fillStyle = fill;
            ctx.globalAlpha = taped ? 0.94 : 0.82;
            ctx.fillRect(x0 + 4, y0 + 4, Math.min(w - 8, wide + 8), (big ? 20 : 15) + (two ? 15 : 0));
            ctx.globalAlpha = 1;
            ctx.fillStyle = ink;
            ctx.fillText(name, x0 + 8, y0 + (big ? 19 : 16));
            if (two) {
              ctx.font = `400 12px ${data}`;
              const size = formatBytes(c.data.size);
              if (ctx.measureText(size).width <= w - 12) ctx.fillText(size, x0 + 8, y0 + (big ? 36 : 31));
            }
          }
        }
      }
      if (flags.size) {
        ctx.strokeStyle = flag;
        for (const c of cells) {
          if (c.data.rest) continue;
          const w = c.x1 - c.x0;
          const h = c.y1 - c.y0;
          if (flags.has(c.data.path) && w > 3 && h > 3) {
            ctx.lineWidth = 2;
            ctx.strokeRect(c.x0 + 1, c.y0 + 1, w - 2, h - 2);
          }
        }
      }
    };
    paint();
    let live = true;
    void document.fonts?.ready.then(() => live && paint());
    return () => {
      live = false;
    };
  }, [root, cells, box, tone, mapColor, flags, stateOf]);

  useEffect(() => {
    const r = from.current;
    from.current = null;
    if (!r || still || !base.current) return;
    base.current.animate(
      [
        { transform: `translate(${r.x}px, ${r.y}px) scale(${r.w / box.w}, ${r.h / box.h})`, opacity: 0.2 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 420, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" },
    );
  }, [tree]);

  useEffect(() => {
    const el = top.current;
    if (!el) return;
    const scale = window.devicePixelRatio || 1;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, box.w, box.h);
    if (picked.size) {
      const [ink, ground] = [token("--text-1"), token("--pane")];
      for (const c of cells) {
        if (c.data.rest || !picked.has(c.data.path)) continue;
        const [w, h] = [c.x1 - c.x0, c.y1 - c.y0];
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = ink;
        ctx.fillRect(c.x0, c.y0, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2;
        ctx.strokeRect(c.x0 + 1, c.y0 + 1, w - 2, h - 2);
        if (w > 26 && h > 26) markPicked(ctx, c.x1 - 22, c.y1 - 22, ink, ground);
      }
    }
    for (const [spot, width] of [[pick.hover, 1.5], [pick.pinned, 2]] as const) {
      const c = spot && byNode.get(spot.node);
      if (!c) continue;
      ctx.lineWidth = width;
      ctx.strokeStyle = token("--text-1");
      ctx.strokeRect(c.x0 + 0.5, c.y0 + 0.5, c.x1 - c.x0 - 1, c.y1 - c.y0 - 1);
    }
  }, [pick.hover, pick.pinned, picked, cells, byNode, box, tone]);

  const at = (e: React.MouseEvent) => {
    const r = base.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let hit: Cell | null = null;
    for (const c of cells) if (x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1 && (!hit || c.depth > hit.depth)) hit = c;
    return hit ? { node: hit.data, x, y } : null;
  };

  const card = pick.pinned ?? pick.hover;

  return (
    <div
      ref={host}
      className="viz"
      tabIndex={0}
      role="application"
      aria-label="Treemap. Use the arrow keys to move, Enter to open, Space to flag, Control and Space to select."
      onKeyDown={pick.onKeyDown}
    >
      <canvas ref={base} />
      <canvas
        ref={top}
        className="viz-top"
        onMouseMove={(e) => pick.setHover(at(e))}
        onMouseLeave={() => pick.setHover(null)}
        onClick={(e) => pick.click(at(e), e)}
        onContextMenu={(e) => pick.setPinned(at(e))}
        onDoubleClick={(e) => {
          const hit = at(e);
          if (hit?.node.is_dir && !picks(e)) pick.open(hit.node);
        }}
      />
      {card && <VizCard spot={card} pinned={card === pick.pinned} whole={tree.size} onOpen={pick.open} />}
      <p className="sr" aria-live="polite">{pick.pinned && `${pick.pinned.node.name}, ${formatBytes(pick.pinned.node.size)}`}</p>
    </div>
  );
}
