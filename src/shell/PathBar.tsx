import { useEffect, useRef } from "react";
import { ChevronRight, CornerLeftUp, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useScanStore } from "../store/scan";
import { usePrefs } from "../store/prefs";
import { useApp } from "../lib/platform";
import { plural } from "../lib/format";
import { IconButton } from "../ui/Button";
import { Size } from "../ui/Bits";

export function PathBar({ steps }: { steps: boolean }) {
  const { breadcrumb, denied, go, up } = useScanStore();
  const { sidebar, set } = usePrefs();
  const os = useApp((s) => s.os);
  const trail = useRef<HTMLElement>(null);
  const here = breadcrumb[breadcrumb.length - 1];

  useEffect(() => {
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth;
  }, [breadcrumb]);

  if (!here) return null;
  const shown = steps ? here : breadcrumb[0];

  return (
    <div className="pathbar">
      {steps && (
        <IconButton label="Up one folder" keys="Backspace" disabled={breadcrumb.length < 2} onClick={up}>
          <CornerLeftUp size={15} strokeWidth={1.75} />
        </IconButton>
      )}
      <nav ref={trail} className="trail" aria-label="Current folder">
        {(steps ? breadcrumb : breadcrumb.slice(0, 1)).map((node, i, all) => (
          <span key={node.path}>
            {i > 0 && <ChevronRight size={12} strokeWidth={1.75} aria-hidden="true" />}
            <button
              type="button"
              aria-current={i === all.length - 1 ? "location" : undefined}
              data-tip={node.path}
              onClick={() => void go(node.path)}
            >
              {i === 0 ? node.path : node.name}
            </button>
          </span>
        ))}
      </nav>
      {denied > 0 && (
        <span
          className="pathbar-note num"
          data-tip={os === "macos"
            ? "Give ZDriveClean Full Disk Access in System Settings to count these"
            : "They belong to another user or the system, so they aren't counted"}
        >
          {plural(denied, "folder")} couldn't be read
        </span>
      )}
      <span className="pathbar-total" data-tip="The size of the files themselves. A drive that compresses or shares data can report less.">
        <Size bytes={shown.size} strong />
        <span className="num"> in {plural(shown.files, "file")}</span>
      </span>
      <IconButton label={sidebar ? "Hide suggestions" : "Show suggestions"} aria-expanded={sidebar} onClick={() => set({ sidebar: !sidebar })}>
        {sidebar ? <PanelRightClose size={15} strokeWidth={1.75} /> : <PanelRightOpen size={15} strokeWidth={1.75} />}
      </IconButton>
    </div>
  );
}
