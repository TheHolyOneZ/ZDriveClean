import { useMemo } from "react";
import { Flag, X } from "lucide-react";
import { mod } from "../lib/platform";
import { formatCount, plural } from "../lib/format";
import { useQueueStore } from "../store/queue";
import { netSize, useSelectStore } from "../store/select";
import { Size } from "../ui/Bits";
import { Button, IconButton } from "../ui/Button";
import { flagPicked } from "../ui/Select";

export function QueueDock() {
  const { items, total_bytes, setOpen, stateOf } = useQueueStore();
  const picked = useSelectStore((s) => s.items);
  const size = useMemo(() => netSize(picked), [picked]);
  const choosing = picked.size > 0;
  const off = useMemo(() => [...picked.values()].filter((i) => stateOf(i.path) === "off").length, [picked, items, stateOf]);
  if (!items.size && !choosing) return null;
  return (
    <div className="dock" role="region" aria-label="Selected and flagged items">
      {choosing && (
        <div className="dock-part">
          <span className="num" aria-live="polite">{plural(picked.size, "item")} selected</span>
          <Size bytes={size} strong />
          <Button look="primary" small keys="Space" onClick={flagPicked}>{off ? "Flag" : "Unflag"}</Button>
          <IconButton label="Clear the selection" keys="Esc" onClick={() => useSelectStore.getState().clear()}>
            <X size={15} strokeWidth={1.75} />
          </IconButton>
        </div>
      )}
      {items.size > 0 && <div className="dock-part">
      <Flag size={15} strokeWidth={1.75} fill="currentColor" className="dock-flag" />
      <span className="num">{choosing ? formatCount(items.size) : plural(items.size, "item")} flagged</span>
      <Size bytes={total_bytes} strong />
      <Button look={choosing ? "secondary" : "primary"} small keys={choosing ? undefined : mod("Enter")} onClick={() => setOpen(true)}>Review</Button>
      </div>}
    </div>
  );
}
