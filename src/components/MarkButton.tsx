import { Trash2 } from "lucide-react";
import { useQueueStore } from "../store/queue";

interface Props {
  path: string;
  size: number;
  name: string;
  className?: string;
}

export function MarkButton({ path, size, name, className = "" }: Props) {
  const { isMarked, mark, unmark } = useQueueStore();
  const marked = isMarked(path);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (marked) unmark(path);
    else mark(path, size, name);
  };

  return (
    <button
      onClick={toggle}
      title={marked ? "Remove from cleanup queue" : "Mark for cleanup"}
      className={`mark-btn ${marked ? "marked" : ""} ${className}`}
    >
      <Trash2 size={13} strokeWidth={1.75} />
    </button>
  );
}
