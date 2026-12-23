import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { formatCount } from "../lib/format";
import { mod } from "../lib/platform";
import { useQueueStore } from "../store/queue";
import { useSelectStore, type Picked } from "../store/select";
import { Checkbox } from "./Controls";

export function flagPicked() {
  const { items, clear } = useSelectStore.getState();
  if (!items.size) return;
  void useQueueStore.getState().toggleAll([...items.values()]);
  clear();
}

export function PickBox({ item, on, children }: { item: Picked; on: boolean; children?: ReactNode }) {
  return (
    <button
      type="button"
      role="checkbox"
      className="pick"
      aria-checked={on}
      aria-label={`Select ${item.name}`}
      data-tip={`Select. ${mod("click")} or Shift+click a row does the same`}
      tabIndex={-1}
      onMouseDown={(e) => {
        e.preventDefault();
        e.currentTarget.closest<HTMLElement>("[data-rows]")?.focus();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const s = useSelectStore.getState();
        if (e.shiftKey) s.reach(item);
        else s.flip(item);
      }}
    >
      {children}
      <span className="check-box">{on && <Check size={12} strokeWidth={3} />}</span>
    </button>
  );
}

export function AllBox({ items, onDone }: { items: Picked[]; onDone: () => void }) {
  const picked = useSelectStore((s) => s.items);
  const { add, drop } = useSelectStore();
  const some = picked.size > 0;
  const all = items.length > 0 && picked.size >= items.length;
  return (
    <Checkbox
      label={all ? "Clear the selection" : `Select all ${formatCount(items.length)}`}
      checked={all ? true : some ? "mixed" : false}
      onChange={() => {
        if (all) drop(items);
        else add(items);
        onDone();
      }}
    />
  );
}
