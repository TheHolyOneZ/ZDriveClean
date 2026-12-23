import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { mod } from "../lib/platform";
import { usePrefs } from "../store/prefs";
import { useQueueStore } from "../store/queue";
import { useScanStore } from "../store/scan";
import { Kbd } from "../ui/Button";
import { useViews } from "./TitleBar";

interface Command { group: string; label: string; keys?: string; run: () => void }

export function Palette({ onClose, onSettings }: { onClose: () => void; onSettings: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const views = useViews();
  const prefs = usePrefs();
  const scan = useScanStore();
  const flagged = useQueueStore((s) => s.items.size);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  const commands = useMemo<Command[]>(() => {
    const open = scan.status === "done";
    const all: Command[] = [];
    if (open) views.forEach((v, i) => all.push({ group: "Go to", label: v.label, keys: mod(String(i + 1)), run: () => scan.setView(v.id) }));
    if (open && flagged) all.push({ group: "Do", label: "Review flagged items", keys: mod("Enter"), run: () => useQueueStore.getState().setOpen(true) });
    if (open) all.push({ group: "Do", label: "Scan this again", keys: mod("R"), run: scan.rescan });
    if (open) all.push({ group: "Do", label: "Pick another drive or folder", run: scan.leave });
    all.push({ group: "Do", label: prefs.developer ? "Turn off developer mode" : "Turn on developer mode", run: () => {
      prefs.set({ developer: !prefs.developer });
      if (open) scan.setView(prefs.developer ? "browser" : "developer");
    } });
    all.push({ group: "Do", label: prefs.tone === "dark" ? "Use the chalk theme" : "Use the slate theme", run: () => prefs.set({ theme: prefs.tone === "dark" ? "light" : "dark" }) });
    all.push({ group: "Do", label: "Open settings", keys: mod(","), run: onSettings });
    const q = text.trim().toLowerCase();
    const hits = q ? all.filter((c) => c.label.toLowerCase().includes(q)) : all;
    if (q && open) hits.push({ group: "Search", label: `Search this scan for "${text.trim()}"`, run: () => scan.search(text.trim()) });
    return hits;
  }, [text, views, prefs, scan, flagged, onSettings]);

  const pick = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <dialog
      ref={ref}
      className="palette"
      aria-label="Search or run a command"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="palette-inner">
        <label className="palette-field">
          <Search size={16} strokeWidth={1.75} />
          <input
            autoFocus
            value={text}
            placeholder="Type a file name or a command"
            aria-label="Search or run a command"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={`cmd-${at}`}
            onChange={(e) => {
              setText(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setAt((i) => (i + step + commands.length) % Math.max(1, commands.length));
              }
              if (e.key === "Enter") pick(commands[at]);
            }}
          />
        </label>
        <ul id="palette-list" role="listbox" aria-label="Commands">
          {commands.map((c, i) => (
            <li key={c.label} role="presentation">
              {(i === 0 || commands[i - 1].group !== c.group) && <p className="palette-group">{c.group}</p>}
              <div id={`cmd-${i}`} role="option" aria-selected={i === at} className="palette-item" onMouseMove={() => setAt(i)} onClick={() => pick(c)}>
                <span className="cut">{c.label}</span>
                {c.keys && <Kbd>{c.keys}</Kbd>}
              </div>
            </li>
          ))}
          {!commands.length && <li className="palette-none">No command matches that.</li>}
        </ul>
      </div>
    </dialog>
  );
}
