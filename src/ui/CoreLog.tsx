import { useCallback, useEffect, useMemo, useRef } from "react";
import type { TreeNode } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import { hatch, inkOn, rockColors, rockOf, token } from "../lib/kinds";
import { usePrefs } from "../store/prefs";
import { useQueueStore } from "../store/queue";
import { picks, useSelectStore } from "../store/select";

interface Props {
  items: TreeNode[];
  lit: number;
  onLight: (index: number) => void;
  onPick: (index: number, e: React.MouseEvent) => void;
  onOpen: (index: number) => void;
}

interface Band { index: number; y: number; h: number }

const LEFT = 42;
const PAD = 14;

export function CoreLog({ items, lit, onLight, onPick, onOpen }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bands = useRef<Band[]>([]);
  const tone = usePrefs((s) => s.tone);
  const flagged = useQueueStore((s) => s.items);
  const picked = useSelectStore((s) => s.items);
  const total = useMemo(() => items.reduce((s, i) => s + i.size, 0), [items]);

  const draw = useCallback(() => {
    const el = canvas.current;
    if (!el?.parentElement) return;
    const { width, height } = el.parentElement.getBoundingClientRect();
    if (height < 40) return;
    const scale = window.devicePixelRatio || 1;
    el.width = width * scale;
    el.height = height * scale;
    const ctx = el.getContext("2d")!;
    ctx.scale(scale, scale);
    const colors = rockColors();
    const tall = height - PAD * 2;
    const wide = width - LEFT - 12;
    bands.current = [];
    if (total <= 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(LEFT, PAD, wide, tall, 4);
    ctx.clip();
    let run = 0;
    let last = -1;
    items.forEach((item, index) => {
      const from = PAD + (run / total) * tall;
      run += item.size;
      const to = PAD + (run / total) * tall;
      if (to - Math.max(from, last) < 1.5 && index > 0) return;
      const y = Math.max(from, last);
      const h = Math.max(1.5, to - y);
      last = to;
      bands.current.push({ index, y, h });
      const rock = rockOf(item.kind);
      const edge = (x: number, at: number) => at + (at <= PAD + 1 || at >= PAD + tall - 1 ? 0 : Math.sin(x * 0.19 + at) * 1.2 + Math.sin(x * 0.07 + at * 3) * 1.2);
      ctx.beginPath();
      ctx.moveTo(LEFT, edge(0, y));
      for (let x = 0; x <= wide; x += 3) ctx.lineTo(LEFT + x, edge(x, y));
      for (let x = wide; x >= 0; x -= 3) ctx.lineTo(LEFT + x, edge(x, to));
      ctx.closePath();
      ctx.globalAlpha = lit >= 0 && lit !== index ? 0.42 : 1;
      ctx.fillStyle = colors[rock];
      ctx.fill();
      const pattern = h > 6 ? hatch(ctx, rock, inkOn(colors[rock]), scale) : null;
      if (pattern) {
        ctx.globalAlpha *= 0.26;
        ctx.fillStyle = pattern;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (flagged.has(item.path)) {
        ctx.fillStyle = token("--flag");
        ctx.fillRect(LEFT + wide - 5, y + 1, 5, Math.max(1, h - 2));
      }
      if (picked.has(item.path)) {
        ctx.fillStyle = token("--text-1");
        ctx.fillRect(LEFT, y + 1, 5, Math.max(1, h - 2));
      }
      if (h > 3) {
        ctx.strokeStyle = token("--pane");
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let x = 0; x <= wide; x += 3) ctx.lineTo(LEFT + x, edge(x, to));
        ctx.stroke();
      }
    });
    if (last < PAD + tall) {
      ctx.fillStyle = colors.other;
      ctx.fillRect(LEFT, last, wide, PAD + tall - last);
    }
    ctx.restore();

    ctx.font = `400 11px ${token("--font-data")}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const steps = tall > 420 ? 20 : 10;
    for (let i = 0; i <= steps; i++) {
      const y = Math.round(PAD + (i / steps) * tall) + 0.5;
      const major = i % (steps / 5) === 0;
      ctx.strokeStyle = token(major ? "--text-3" : "--line-3");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LEFT - (major ? 8 : 5), y);
      ctx.lineTo(LEFT - 2, y);
      ctx.stroke();
      if (major) {
        ctx.fillStyle = token("--text-3");
        const [n, unit] = i === 0 ? ["0", ""] : formatBytes((total * i) / steps).split(" ");
        ctx.fillText(n, LEFT - 11, y - (unit && i < steps ? 0 : 0));
        if (i === steps) ctx.fillText(unit, LEFT - 11, y - 12);
      }
    }
  }, [items, total, lit, flagged, picked]);

  useEffect(() => {
    draw();
    void document.fonts?.ready.then(draw);
    const ro = new ResizeObserver(draw);
    if (canvas.current?.parentElement) ro.observe(canvas.current.parentElement);
    return () => ro.disconnect();
  }, [draw, tone]);

  const at = (e: React.MouseEvent) => {
    const y = e.clientY - (canvas.current?.getBoundingClientRect().top ?? 0);
    return bands.current.find((b) => y >= b.y && y < b.y + b.h)?.index ?? -1;
  };

  return (
    <div className="corelog" aria-hidden="true">
      <canvas
        ref={canvas}
        onMouseMove={(e) => onLight(at(e))}
        onMouseLeave={() => onLight(-1)}
        onClick={(e) => at(e) >= 0 && onPick(at(e), e)}
        onDoubleClick={(e) => !picks(e) && at(e) >= 0 && onOpen(at(e))}
      />
    </div>
  );
}
