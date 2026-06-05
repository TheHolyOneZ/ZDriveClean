import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useQueueStore } from "../store/queue";
import { formatBytes } from "../lib/format";
import { CleanupQueue } from "../views/CleanupQueue";

interface Props {
  onRescan?: () => void;
}

export function QueueDock({ onRescan }: Props) {
  const { items, total_bytes } = useQueueStore();
  const [open, setOpen] = useState(false);

  if (items.size === 0) return null;

  return (
    <>
      <div className="queue-dock" onClick={() => setOpen(true)}>
        <Trash2 size={15} strokeWidth={2} className="queue-dock-icon" />
        <span className="queue-dock-label">
          <strong>{items.size}</strong> item{items.size !== 1 ? "s" : ""} &middot;{" "}
          {formatBytes(total_bytes)}
        </span>
        <button className="btn-review" onClick={(e) => { e.stopPropagation(); setOpen(true); }}>
          Review &amp; Clean
        </button>
      </div>
      {open && (
        <CleanupQueue
          onClose={() => setOpen(false)}
          onRescan={onRescan}
        />
      )}
    </>
  );
}
