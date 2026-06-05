import { Loader2, CheckCircle2 } from "lucide-react";
import { formatBytes, formatCount } from "../lib/format";
import type { ScanProgress as Progress } from "../lib/tauri";

interface Props {
  progress: Progress | null;
  path: string;
  scanId: string | null;
  preparing?: boolean;
  onCancel?: () => void;
}

export function ScanProgress({ progress, path, scanId, preparing = false, onCancel }: Props) {
  return (
    <div className="scan-progress">
      {preparing ? (
        <div className="scan-done-icon">
          <CheckCircle2 size={52} strokeWidth={1.4} />
        </div>
      ) : (
        <div className="scan-ring">
          <Loader2 size={52} strokeWidth={1.5} color="var(--ac)" />
        </div>
      )}

      <p className="scan-title">
        {preparing ? "Scan complete" : "Scanning…"}
      </p>
      <p className="scan-path">{path}</p>

      {progress && (
        <>
          <div className="scan-counters">
            <span>{formatCount(progress.scanned_paths)} items</span>
            <span className="scan-dot">·</span>
            <span>{formatBytes(progress.total_bytes)}</span>
          </div>
          {preparing
            ? <p className="scan-hint scan-hint--preparing">Building dashboard…</p>
            : <p className="scan-hint">Staying on the same filesystem — no /proc or /sys</p>}
        </>
      )}

      {!preparing && onCancel && (
        <button
          className="btn-ghost scan-cancel"
          onClick={onCancel}
          disabled={!scanId}
        >
          Cancel
        </button>
      )}
    </div>
  );
}
