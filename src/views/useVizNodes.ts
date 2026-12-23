import { useCallback, useEffect, useState } from "react";
import { api, type TreeNode } from "../lib/tauri";
import { cached } from "../lib/cache";
import { useQueueStore } from "../store/queue";
import { holds, picks, useSelectStore } from "../store/select";
import { useHere, useScanStore } from "../store/scan";
import { complain } from "../store/toasts";
import { reveal } from "../ui/Bits";
import { flagPicked } from "../ui/Select";
import type { Spot } from "../ui/VizCard";

export function useMapTree(depth: number, budget: number): TreeNode | null {
  const scanId = useScanStore((s) => s.scanId);
  const path = useHere()?.path;
  const [tree, setTree] = useState<TreeNode | null>(null);
  useEffect(() => {
    if (!scanId || !path) return;
    let live = true;
    cached(`map:${path}:${depth}:${budget}`, () => api.getMap(scanId, path, depth, budget))
      .then((t) => live && setTree(t))
      .catch(complain);
    return () => {
      live = false;
    };
  }, [scanId, path, depth, budget]);
  return tree;
}

export interface Picking {
  hover: Spot | null;
  pinned: Spot | null;
  setHover: (s: Spot | null) => void;
  setPinned: (s: Spot | null) => void;
  click: (s: Spot | null, e: React.MouseEvent) => void;
  open: (node: TreeNode) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}

export function usePicking(order: () => TreeNode[], locate: (node: TreeNode) => { x: number; y: number }, onOpen?: (node: TreeNode) => void): Picking {
  const [hover, setHover] = useState<Spot | null>(null);
  const [pinned, setPinned] = useState<Spot | null>(null);
  const { go, up } = useScanStore();
  const path = useHere()?.path;

  useEffect(() => {
    setHover(null);
    setPinned(null);
    const { clear, look } = useSelectStore.getState();
    look([]);
    return clear;
  }, [path]);

  const click = useCallback((spot: Spot | null, e: React.MouseEvent) => {
    if (!picks(e)) {
      setPinned(spot);
      return;
    }
    setPinned(null);
    if (spot && !spot.node.rest) useSelectStore.getState().flip(spot.node);
  }, []);

  const open = useCallback((node: TreeNode) => {
    if (!node.is_dir && !node.rest) {
      reveal(node.path);
      return;
    }
    onOpen?.(node);
    void go(node.path);
  }, [go, onOpen]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (holds(e) && e.key === " " && pinned && !pinned.node.rest) {
      e.preventDefault();
      useSelectStore.getState().flip(pinned.node);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest("button")) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const list = order();
      if (!list.length) return;
      const at = pinned ? list.findIndex((n) => n === pinned.node) : -1;
      const next = list[(at + step + list.length) % list.length];
      setHover(null);
      setPinned({ node: next, ...locate(next) });
      return;
    }
    const node = pinned?.node;
    if (e.key === "Escape" && pinned) {
      e.stopPropagation();
      setPinned(null);
    } else if ((e.key === " " || e.key === "Delete") && useSelectStore.getState().items.size) flagPicked();
    else if (e.key === "Backspace") up();
    else if (e.key === "Enter" && node) open(node);
    else if ((e.key === " " || e.key === "Delete") && node && !node.rest) useQueueStore.getState().toggle(node);
    else if (e.key === "o" && node) reveal(node.path);
    else return;
    e.preventDefault();
  };

  return { hover, pinned, setHover, setPinned, click, open, onKeyDown };
}

export function fitText(ctx: CanvasRenderingContext2D, text: string, room: number): string {
  if (ctx.measureText(text).width <= room) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= room) low = mid;
    else high = mid - 1;
  }
  return low < 3 ? "" : `${text.slice(0, low).trimEnd()}…`;
}

export function markPicked(ctx: CanvasRenderingContext2D, x: number, y: number, ink: string, ground: string) {
  ctx.beginPath();
  ctx.roundRect(x, y, 16, 16, 3);
  ctx.fillStyle = ink;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + 4.2, y + 8.4);
  ctx.lineTo(x + 7, y + 11.2);
  ctx.lineTo(x + 11.8, y + 5.2);
  ctx.strokeStyle = ground;
  ctx.lineWidth = 2;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.stroke();
}
