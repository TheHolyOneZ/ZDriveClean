import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TreeNode } from "../lib/tauri";
import { ageColors, ageStep, rockColors, rockOf } from "../lib/kinds";
import { daysSince, formatBytes } from "../lib/format";
import { usePrefs } from "../store/prefs";
import { useQueueStore } from "../store/queue";
import { picks, useSelectStore } from "../store/select";
import { ReliefScene } from "../three/relief";
import { VizCard } from "../ui/VizCard";
import { layoutMap, useBox } from "./TreemapView";
import { usePicking } from "./useVizNodes";

const LABELS = 18;

const riseOf = (days: number | null) => (days === null ? 0.05 : Math.min(1, Math.log1p(days / 45) / Math.log1p(2200 / 45)));

export function ReliefMap({ tree }: { tree: TreeNode }) {
  const [host, box] = useBox();
  const canvas = useRef<HTMLCanvasElement>(null);
  const notes = useRef<HTMLDivElement>(null);
  const scene = useRef<ReliefScene | null>(null);
  const drawn = useRef<TreeNode | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const [ready, setReady] = useState(false);
  const { tone, mapColor, still } = usePrefs();
  const flags = useQueueStore((s) => s.items);
  const picked = useSelectStore((s) => s.items);
  const stateOf = useQueueStore((s) => s.stateOf);

  const root = useMemo(() => (box.w > 20 && box.h > 20 ? layoutMap(tree, box.w, box.h, false) : null), [tree, box]);
  const leaves = useMemo(() => root?.leaves().filter((c) => c.depth > 0 && c.x1 - c.x0 > 0.8 && c.y1 - c.y0 > 0.8) ?? [], [root]);

  const order = useCallback(() => [...leaves].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 60).map((c) => c.data), [leaves]);
  const locate = useCallback((n: TreeNode) => scene.current?.where(leaves.findIndex((c) => c.data === n)) ?? { x: 0, y: 0 }, [leaves]);
  const pick = usePicking(order, locate);

  useEffect(() => {
    if (!canvas.current) return;
    try {
      scene.current = new ReliefScene(canvas.current);
      setReady(true);
    } catch {
      usePrefs.getState().set({ mapShape: "plan" });
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
      setReady(false);
      drawn.current = null;
    };
  }, []);

  useEffect(() => {
    const s = scene.current;
    if (!s || !root) return;
    s.still = still;
    s.retint();
    const colors = rockColors();
    const ages = ageColors();
    const blocks = leaves.map((c) => {
      const days = daysSince(c.data.newest);
      const rock = rockOf(c.data.kind);
      return {
        x: c.x0,
        y: c.y0,
        w: c.x1 - c.x0,
        h: c.y1 - c.y0,
        level: c.depth - 1,
        rise: riseOf(days),
        color: mapColor === "age" ? ages[ageStep(days)] : colors[rock],
        rock: mapColor === "age" ? ("other" as const) : rock,
        flagged: !c.data.rest && stateOf(c.data.path) !== "off",
        label: c.data.name,
      };
    });
    const terraces = root.descendants().filter((c) => c.depth > 0 && c.children).map((c) => ({ x: c.x0, y: c.y0, w: c.x1 - c.x0, h: c.y1 - c.y0, level: c.depth }));
    s.setData(blocks, terraces, box.w, box.h, drawn.current !== tree);
    drawn.current = tree;
  }, [ready, root, leaves, tone, mapColor, flags, stateOf, still]);

  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.onFrame = () => {
      const els = notes.current?.children;
      if (!els) return;
      const found = s.labels(LABELS);
      const taken: { x: number; y: number; w: number }[] = [];
      for (let i = 0; i < els.length; i++) {
        const el = els[i] as HTMLElement;
        const at = found[i];
        const leaf = at && leaves[at.index];
        const w = at ? Math.min(at.room, 190) : 0;
        const clash = at && taken.some((t) => Math.abs(t.y - at.y) < 20 && Math.abs(t.x - at.x) < (t.w + w) / 2);
        if (!leaf || w < 52 || clash) {
          el.style.opacity = "0";
          continue;
        }
        taken.push({ x: at.x, y: at.y, w });
        if (el.textContent !== leaf.data.name) el.textContent = leaf.data.name;
        el.style.opacity = "1";
        el.style.maxWidth = `${w}px`;
        el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
      }
    };
    return () => {
      s.onFrame = null;
    };
  }, [ready, leaves]);

  useEffect(() => {
    const node = (pick.pinned ?? pick.hover)?.node;
    scene.current?.pick(node ? leaves.findIndex((c) => c.data === node) : -1);
  }, [pick.pinned, pick.hover, leaves]);

  useEffect(() => {
    scene.current?.choose(leaves.flatMap((c, i) => (!c.data.rest && picked.has(c.data.path) ? [i] : [])));
  }, [ready, picked, leaves, flags, tone, mapColor, still]);

  const at = (e: React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const leaf = leaves[scene.current?.hit(x, y) ?? -1];
    return leaf ? { node: leaf.data, x, y } : null;
  };

  const card = pick.pinned ?? pick.hover;

  return (
    <div
      ref={host}
      className="viz is-relief"
      tabIndex={0}
      role="application"
      aria-label="Relief map. Use the arrow keys to move, Enter to open, Space to flag, Control and Space to select."
      onKeyDown={pick.onKeyDown}
    >
      <canvas
        ref={canvas}
        onPointerDown={(e) => {
          press.current = { x: e.clientX, y: e.clientY };
          pick.setHover(null);
        }}
        onPointerMove={(e) => e.buttons === 0 && pick.setHover(at(e))}
        onPointerLeave={() => pick.setHover(null)}
        onClick={(e) => {
          const p = press.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) return;
          pick.click(at(e), e);
        }}
        onDoubleClick={(e) => {
          const hit = at(e);
          if (hit?.node.is_dir && !picks(e)) pick.open(hit.node);
        }}
      />
      <div ref={notes} className="relief-notes" aria-hidden="true">
        {Array.from({ length: LABELS }, (_, i) => <span key={i} />)}
      </div>
      {card && <VizCard spot={card} pinned={card === pick.pinned} whole={tree.size} onOpen={pick.open} />}
      <p className="sr" aria-live="polite">{pick.pinned && `${pick.pinned.node.name}, ${formatBytes(pick.pinned.node.size)}`}</p>
    </div>
  );
}
