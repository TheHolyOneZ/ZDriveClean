import { AGE_STEPS, ROCK_LABEL, ROCKS } from "../lib/kinds";

export function Legend({ by, note }: { by: "kind" | "age"; note?: string }) {
  return (
    <div className="legend">
      {by === "kind"
        ? ROCKS.map((r) => <span key={r}><i className={`swatch rock-${r}`} />{ROCK_LABEL[r]}</span>)
        : <><span>Last changed</span>{AGE_STEPS.map((s, i) => <span key={s.label}><i className="swatch" style={{ background: `var(--age-${i})` }} />{s.label}</span>)}</>}
      {note && <span className="legend-note">{note}</span>}
    </div>
  );
}
