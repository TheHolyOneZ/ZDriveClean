import type { ReactNode } from "react";
import { Flag, FolderOpen } from "lucide-react";
import type { Kind, Safety } from "../lib/tauri";
import { api } from "../lib/tauri";
import { KIND_LABEL, rockOf, type Rock } from "../lib/kinds";
import { splitBytes } from "../lib/format";
import { useQueueStore } from "../store/queue";
import { useSelectStore } from "../store/select";
import { complain } from "../store/toasts";
import { IconButton } from "./Button";
import mark from "../assets/mark.png";

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <img src={mark} width={size} height={size} alt="" className="mark" draggable={false} />
  );
}

export function Size({ bytes, strong }: { bytes: number; strong?: boolean }) {
  const [n, unit] = splitBytes(bytes);
  return (
    <span className={`size data${strong ? " is-strong" : ""}`}>
      {n}
      <span> {unit}</span>
    </span>
  );
}

export function Swatch({ kind, rock }: { kind?: Kind; rock?: Rock }) {
  const r = rock ?? rockOf(kind ?? "other");
  return <span className={`swatch rock-${r}`} data-tip={kind ? KIND_LABEL[kind] : undefined} />;
}

export function SafetyTag({ safety }: { safety: Safety }) {
  return (
    <span
      className={`tag is-${safety}`}
      data-tip={safety === "safe" ? "Recreated automatically when it's needed" : "Look through the list before you flag it"}
    >
      {safety === "safe" ? "Safe" : "Check first"}
    </span>
  );
}

export function FlagButton({ path, size, name }: { path: string; size: number; name: string }) {
  const state = useQueueStore((s) => s.stateOf(path));
  const toggle = useQueueStore((s) => s.toggle);
  const label = state === "on" ? "Unflag" : state === "inside" ? "Covered by a flagged folder" : "Flag for cleanup";
  return (
    <IconButton
      label={label}
      keys={state === "inside" ? undefined : "Space"}
      className={`flag-btn is-${state}`}
      aria-pressed={state !== "off"}
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        const picked = useSelectStore.getState();
        if (picked.items.has(path) && picked.items.size > 1) {
          void useQueueStore.getState().toggleAll([...picked.items.values()]);
          picked.clear();
        } else toggle({ path, size, name });
      }}
    >
      <Flag size={15} strokeWidth={1.75} fill={state === "off" ? "none" : "currentColor"} />
    </IconButton>
  );
}

export const reveal = (path: string) => void api.reveal(path).catch(complain);

export function RevealButton({ path }: { path: string }) {
  return (
    <IconButton
      label="Show in file manager"
      keys="O"
      className="reveal-btn"
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        reveal(path);
      }}
    >
      <FolderOpen size={15} strokeWidth={1.75} />
    </IconButton>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3 className="sharp">{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ rows = 9, tall }: { rows?: number; tall?: boolean }) {
  return (
    <div className={`skeleton${tall ? " is-tall" : ""}`} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} style={{ width: `${88 - ((i * 37) % 46)}%`, opacity: 1 - i * 0.09 }} />
      ))}
    </div>
  );
}
