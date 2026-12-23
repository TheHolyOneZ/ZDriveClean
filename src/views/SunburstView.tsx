import { useCallback, useEffect, useMemo, useRef } from "react";
import { hierarchy, partition, type HierarchyRectangularNode } from "d3-hierarchy";
import type { TreeNode } from "../lib/tauri";
import { ageColors, ageStep, hatch, inkOn, rockColors, rockOf, tape, token } from "../lib/kinds";
import { daysSince, formatBytes } from "../lib/format";
import { usePrefs } from "../store/prefs";
import { useQueueStore } from "../store/queue";
import { picks, useSelectStore } from "../store/select";
import { useScanStore } from "../store/scan";
import { Empty, Skeleton } from "../ui/Bits";
import { Segmented } from "../ui/Controls";
import { Legend } from "../ui/Legend";
import { VizCard } from "../ui/VizCard";
import { fitText, markPicked, useMapTree, usePicking } from "./useVizNodes";
import { useBox } from "./TreemapView";

type Arc = HierarchyRectangularNode<TreeNode>;
const TURN = Math.PI * 2;
const RINGS = 5;

export function SunburstView() {
  const tree = useMapTree(RINGS, 2200);
  const { mapColor, set } = usePrefs();
  if (!tree) return <Skeleton />;
  if (!tree.size) return <Empty title="Nothing to draw">Everything in this folder is empty.</Empty>;
  return (
    <div className="view">
      <div className="toolbar">
        <Segmented
          label="Color by"
          value={mapColor}
          onChange={(color) => set({ mapColor: color })}
          options={[{ value: "kind", label: "File type" }, { value: "age", label: "Age" }]}
        />
        <span className="toolbar-count">Each ring is one folder deeper</span>
      </div>
      <Rings tree={tree} />
      <Legend by={mapColor} />
    </div>
  );
}

function Rings({ tree }: { tree: TreeNode }) {
  const [host, box] = useBox();
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const { tone, mapColor, still } = usePrefs();
  const flags = useQueueStore((s) => s.items);
  const picked = useSelectStore((s) => s.items);
  const stateOf = useQueueStore((s) => s.stateOf);
  const { up, breadcrumb } = useScanStore();
  const canUp = breadcrumb.length > 1;

  const arcs = useMemo(() => {
    const root = hierarchy(tree, (d) => (d.children.length ? d.children : null))
      .sum((d) => (d.children.length ? 0 : d.size))
      .sort((a, b) => Number(a.data.rest ?? false) - Number(b.data.rest ?? false) || (b.value ?? 0) - (a.value ?? 0));
    partition<TreeNode>().size([TURN, 1])(root);
    return (root.descendants() as Arc[]).filter((a) => a.depth > 0 && a.x1 - a.x0 > 0.0035);
  }, [tree]);
  const byNode = useMemo(() => new Map(arcs.map((a) => [a.data, a])), [arcs]);
  const levels = useMemo(() => arcs.reduce((m, a) => Math.max(m, a.depth), 1), [arcs]);

  const geo = useMemo(() => {
    const outer = Math.max(20, Math.min(box.w, box.h) / 2 - 12);
    const hub = outer * 0.27;
    const weights = Array.from({ length: levels }, (_, i) => 1 - i * 0.12);
    const sum = weights.reduce((a, b) => a + b, 0);
    const stops = [hub + 3];
    for (const w of weights) stops.push(stops[stops.length - 1] + (w / sum) * (outer - hub - 3));
    return { cx: box.w / 2, cy: box.h / 2, hub, stops };
  }, [box, levels]);

  const path = useCallback((ctx: CanvasRenderingContext2D, a: Arc) => {
    const r0 = geo.stops[a.depth - 1];
    const r1 = geo.stops[a.depth] - 2;
    const s = a.x0 - Math.PI / 2;
    const e = a.x1 - Math.PI / 2;
    const gap = Math.min(1 / r0, (e - s) * 0.2);
    ctx.beginPath();
    ctx.arc(geo.cx, geo.cy, r1, s + (gap * r0) / r1, e - (gap * r0) / r1);
    ctx.arc(geo.cx, geo.cy, r0, e - gap, s + gap, true);
    ctx.closePath();
  }, [geo]);

  const order = useCallback(() => arcs.filter((a) => a.depth <= 2 && a.x1 - a.x0 > 0.02).map((a) => a.data), [arcs]);
  const locate = useCallback((n: TreeNode) => {
    const a = byNode.get(n);
    if (!a) return { x: 0, y: 0 };
    const t = (a.x0 + a.x1) / 2 - Math.PI / 2;
    const r = (geo.stops[a.depth - 1] + geo.stops[a.depth]) / 2;
    return { x: geo.cx + Math.cos(t) * r, y: geo.cy + Math.sin(t) * r };
  }, [byNode, geo]);
  const pick = usePicking(order, locate);

  useEffect(() => {
    const el = base.current;
    const over = top.current;
    if (!el || !over || box.w < 20) return;
    let live = true;
    let frame = 0;
    const paint = (sweep: number) => {
      const scale = window.devicePixelRatio || 1;
      for (const c of [el, over]) {
        if (c.width !== box.w * scale || c.height !== box.h * scale) {
          c.width = box.w * scale;
          c.height = box.h * scale;
        }
      }
      const ctx = el.getContext("2d")!;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, box.w, box.h);
      const colors = rockColors();
      const ages = ageColors();
      const ui = token("--font-ui");
      ctx.save();
      if (sweep < 1) {
        ctx.beginPath();
        ctx.moveTo(geo.cx, geo.cy);
        ctx.arc(geo.cx, geo.cy, geo.stops[levels] + 4, -Math.PI / 2, -Math.PI / 2 + TURN * sweep);
        ctx.closePath();
        ctx.clip();
      }
      for (const a of arcs) {
        const rock = rockOf(a.data.kind);
        const taped = flags.size > 0 && !a.data.rest && stateOf(a.data.path) !== "off";
        const fill = taped ? token("--raised") : mapColor === "age" ? ages[ageStep(daysSince(a.data.newest))] : colors[rock];
        path(ctx, a);
        ctx.fillStyle = (taped && tape(ctx, scale)) || fill;
        ctx.fill();
        const r0 = geo.stops[a.depth - 1];
        const r1 = geo.stops[a.depth] - 2;
        const mid = (r0 + r1) / 2;
        const long = (a.x1 - a.x0) * mid;
        const ink = taped ? token("--text-1") : inkOn(fill);
        if (long * (r1 - r0) > 1400 && mapColor === "kind" && !taped) {
          const pattern = hatch(ctx, rock, ink, scale);
          if (pattern) {
            ctx.globalAlpha = 0.13;
            ctx.fillStyle = pattern;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
        const thick = r1 - r0;
        const t = (a.x0 + a.x1) / 2 - Math.PI / 2;
        const bend = 2 * Math.sqrt(Math.max(0, mid * mid - (mid - thick / 2 + 7) ** 2));
        const roomAlong = long > 34 && thick > 17 ? Math.min(long - 14, bend, 180) : 0;
        const roomAcross = long > 15 ? thick - 10 : 0;
        ctx.font = `480 11px ${ui}`;
        const wide = ctx.measureText(a.data.name).width;
        const along = roomAlong >= wide || (roomAlong > roomAcross && roomAcross < wide);
        const room = along ? roomAlong : roomAcross;
        if (room < 26) continue;
        ctx.save();
        ctx.translate(geo.cx + Math.cos(t) * mid, geo.cy + Math.sin(t) * mid);
        const under = Math.sin(t) > 0;
        const left = Math.cos(t) < 0;
        ctx.rotate(along ? t + (under ? -Math.PI / 2 : Math.PI / 2) : t + (left ? Math.PI : 0));
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = ink;
        const big = along && thick > 42 && long > 120;
        ctx.font = `${big ? 560 : 480} ${big ? 13 : 11}px ${ui}`;
        const name = fitText(ctx, a.data.name, room);
        if (taped && name) {
          const plate = ctx.measureText(name).width + 10;
          ctx.fillStyle = token("--raised");
          ctx.fillRect(-plate / 2, big ? -16 : -8, plate, big ? 33 : 16);
          ctx.fillStyle = ink;
        }
        ctx.fillText(name, 0, big ? -7 : 0);
        if (big) {
          ctx.font = `400 11px ${token("--font-data")}`;
          ctx.fillText(formatBytes(a.data.size), 0, 9);
        }
        ctx.restore();
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(geo.cx, geo.cy, geo.hub - 2, 0, TURN);
      ctx.fillStyle = token("--raised");
      ctx.fill();
      ctx.strokeStyle = token("--line-2");
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = token("--text-1");
      ctx.font = `600 14px ${ui}`;
      ctx.fillText(fitText(ctx, tree.name, geo.hub * 1.6), geo.cx, geo.cy - (canUp ? 18 : 9));
      ctx.font = `500 15px ${token("--font-data")}`;
      ctx.fillText(formatBytes(tree.size), geo.cx, geo.cy + (canUp ? 1 : 11));
      if (canUp) {
        ctx.fillStyle = token("--text-3");
        ctx.font = `400 11px ${ui}`;
        ctx.fillText("Click to go up", geo.cx, geo.cy + 20);
      }
    };
    const fresh = el.dataset.drawn !== tree.path;
    el.dataset.drawn = tree.path;
    if (fresh && !still) {
      const begin = performance.now();
      const run = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - begin) / 420));
        paint(1 - (1 - t) ** 3);
        if (t < 1 && live) frame = requestAnimationFrame(run);
      };
      frame = requestAnimationFrame(run);
    } else paint(1);
    void document.fonts?.ready.then(() => live && !frame && paint(1));
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [arcs, geo, path, box, tone, mapColor, flags, stateOf, tree, levels, canUp, still]);

  useEffect(() => {
    const ctx = top.current?.getContext("2d");
    if (!ctx) return;
    const scale = window.devicePixelRatio || 1;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, box.w, box.h);
    if (picked.size) {
      const [ink, ground] = [token("--text-1"), token("--pane")];
      for (const a of arcs) {
        if (a.data.rest || !picked.has(a.data.path)) continue;
        path(ctx, a);
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2;
        ctx.stroke();
        const outer = geo.stops[a.depth] ?? 0;
        const turn = (a.x0 + a.x1) / 2 - Math.PI / 2;
        if ((a.x1 - a.x0) * outer > 26) markPicked(ctx, geo.cx + Math.cos(turn) * (outer - 14) - 8, geo.cy + Math.sin(turn) * (outer - 14) - 8, ink, ground);
      }
    }
    for (const spot of [pick.hover, pick.pinned]) {
      const a = spot && byNode.get(spot.node);
      if (!a) continue;
      path(ctx, a);
      ctx.strokeStyle = token("--text-1");
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [pick.hover, pick.pinned, picked, arcs, geo, byNode, path, box, tone]);

  const at = (e: React.MouseEvent): { node: TreeNode; x: number; y: number } | "hub" | null => {
    const r = base.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const d = Math.hypot(x - geo.cx, y - geo.cy);
    if (d < geo.hub) return "hub";
    const turn = (Math.atan2(y - geo.cy, x - geo.cx) + Math.PI / 2 + TURN) % TURN;
    const depth = geo.stops.findIndex((s) => d < s);
    const hit = arcs.find((a) => a.depth === depth && turn >= a.x0 && turn < a.x1);
    return hit ? { node: hit.data, x, y } : null;
  };

  const card = pick.pinned ?? pick.hover;

  return (
    <div
      ref={host}
      className="viz"
      tabIndex={0}
      role="application"
      aria-label="Sunburst. Use the arrow keys to move, Enter to open, Space to flag, Control and Space to select, Backspace to go up."
      onKeyDown={pick.onKeyDown}
    >
      <canvas ref={base} />
      <canvas
        ref={top}
        className="viz-top"
        onMouseMove={(e) => {
          const hit = at(e);
          pick.setHover(hit === "hub" ? null : hit);
        }}
        onMouseLeave={() => pick.setHover(null)}
        onClick={(e) => {
          const hit = at(e);
          if (hit === "hub") up();
          else pick.click(hit, e);
        }}
        onContextMenu={(e) => {
          const hit = at(e);
          if (hit !== "hub") pick.setPinned(hit);
        }}
        onDoubleClick={(e) => {
          const hit = at(e);
          if (hit && hit !== "hub" && hit.node.is_dir && !picks(e)) pick.open(hit.node);
        }}
      />
      {card && <VizCard spot={card} pinned={card === pick.pinned} whole={tree.size} onOpen={pick.open} />}
      <p className="sr" aria-live="polite">{pick.pinned && `${pick.pinned.node.name}, ${formatBytes(pick.pinned.node.size)}`}</p>
    </div>
  );
}
