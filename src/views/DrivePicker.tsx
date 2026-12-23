import { useEffect, useMemo, useRef, useState } from "react";
import { Folder } from "lucide-react";
import { api, type Drive } from "../lib/tauri";
import { useApp, win } from "../lib/platform";
import { formatAge, formatBytes, formatShare } from "../lib/format";
import { toStrata } from "../lib/layers";
import { usePrefs } from "../store/prefs";
import { useScanStore } from "../store/scan";
import { Button } from "../ui/Button";
import { Empty, Size, Skeleton } from "../ui/Bits";
import { CoreStage } from "../ui/CoreStage";

export function DrivePicker() {
  const start = useScanStore((s) => s.start);
  const surveys = usePrefs((s) => s.surveys);
  const places = useApp((s) => s.places);
  const [drives, setDrives] = useState<Drive[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState("");
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    api.listDrives()
      .then((d) => {
        setDrives(d);
        setFocus((f) => f || d[0]?.mount || "");
      })
      .catch((e) => {
        setDrives([]);
        setError(String(e));
      });
  }, []);

  useEffect(() => {
    let off: (() => void) | undefined;
    let live = true;
    void win.onDrop((e) => {
      setDropping(e.type === "enter" || e.type === "over");
      if (e.type === "drop" && e.paths?.[0]) void start(e.paths[0]);
    }).then((fn) => (live ? (off = fn) : fn()));
    return () => {
      live = false;
      off?.();
    };
  }, [start]);

  const cores = useMemo(
    () => (drives ?? []).map((d) => {
      const seen = surveys[d.mount];
      return {
        id: d.mount,
        fill: d.total_bytes ? d.used_bytes / d.total_bytes : 0,
        layers: seen ? toStrata(seen.layers, seen.bytes) : [],
      };
    }),
    [drives, surveys],
  );

  const shown = drives?.find((d) => d.mount === focus);
  const seen = shown ? surveys[shown.mount] : undefined;
  const strata = useMemo(() => (seen ? toStrata(seen.layers, seen.bytes) : []), [seen]);
  const marks = useMemo(
    () => (shown ? [0, 0.5, 1].map((at) => ({ at, text: at === 0 ? "0" : formatBytes(shown.total_bytes * at) })) : []),
    [shown],
  );

  return (
    <main className={`picker${dropping ? " is-dropping" : ""}`}>
      <section className="picker-side">
        <div className="picker-inner">
          <h1 className="sharp">Choose what to scan</h1>
          {drives === null ? (
            <Skeleton rows={4} tall />
          ) : drives.length === 0 ? (
            <Empty title="No drives found">{error ?? "Connect a drive, or type a folder below."}</Empty>
          ) : (
            <ul className="drives" aria-label="Drives">
              {drives.map((d) => (
                <DriveRow
                  key={d.mount}
                  drive={d}
                  lit={d.mount === focus}
                  survey={surveys[d.mount]}
                  onFocus={() => setFocus(d.mount)}
                  onPick={() => void start(d.mount, d.used_bytes)}
                />
              ))}
            </ul>
          )}
          <FolderField onPick={(p) => void start(p)} />
          {places.length > 0 && (
            <div className="places">
              {places.map((p) => (
                <Button key={p.path} look="quiet" small data-tip={p.path} onClick={() => void start(p.path)}>{p.label}</Button>
              ))}
            </div>
          )}
        </div>
      </section>
      <section className="picker-stage" aria-hidden="true">
        {shown && (
          <>
            <CoreStage cores={cores} focus={focus} strata={strata} marks={marks} />
            <p className="stage-caption">
              <strong className="sharp">{shown.label}</strong>
              <span>
                {seen
                  ? `Layers from your scan ${formatAge(seen.when / 1000) === "today" ? "today" : formatAge(seen.when / 1000) === "yesterday" ? "yesterday" : `${formatAge(seen.when / 1000)} ago`}`
                  : "Scan it to see its layers"}
              </span>
            </p>
          </>
        )}
      </section>
      {dropping && <div className="drop-note">Drop a folder to scan it</div>}
    </main>
  );
}

function DriveRow({ drive, lit, survey, onFocus, onPick }: {
  drive: Drive;
  lit: boolean;
  survey?: { bytes: number; layers: Parameters<typeof toStrata>[0] };
  onFocus: () => void;
  onPick: () => void;
}) {
  const used = drive.total_bytes ? drive.used_bytes / drive.total_bytes : 0;
  const full = used > 0.9;
  const strata = survey ? toStrata(survey.layers, survey.bytes) : [];
  return (
    <li>
      <button type="button" className={`drive${lit ? " is-lit" : ""}`} onMouseEnter={onFocus} onFocus={onFocus} onClick={onPick}>
        <span className="drive-name">
          <strong>{drive.label}</strong>
          <span className="data cut">{drive.mount === drive.label ? drive.name : drive.mount}</span>
        </span>
        <span className="drive-free">
          <Size bytes={drive.available_bytes} strong />
          <span> free of {formatBytes(drive.total_bytes)}</span>
        </span>
        <span className="staff" role="img" aria-label={`${formatShare(drive.used_bytes, drive.total_bytes)} used`}>
          <span className="staff-fill" style={{ width: `${used * 100}%` }}>
            {strata.map((s) => <span key={s.name} className={`rock-${s.rock}`} style={{ flexGrow: s.share }} />)}
          </span>
        </span>
        <span className="drive-meta">
          <span>{[drive.removable ? "Removable" : drive.medium, drive.fs].filter(Boolean).join(", ")}</span>
          <span className={full ? "is-full" : ""}>{full ? "Nearly full" : ""}</span>
          <span className="drive-go">Scan</span>
        </span>
      </button>
    </li>
  );
}

function FolderField({ onPick }: { onPick: (path: string) => void }) {
  const os = useApp((s) => s.os);
  const sep = useApp((s) => s.sep);
  const [text, setText] = useState("");
  const [options, setOptions] = useState<string[]>([]);
  const [at, setAt] = useState(-1);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!text.trim()) {
      setOptions([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void api.completePath(text).then((list) => {
        if (!live) return;
        setOptions(list);
        setAt(-1);
      }).catch(() => undefined);
    }, 90);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [text]);

  const fill = (path: string) => {
    setText(path.endsWith(sep) ? path : path + sep);
    input.current?.focus();
  };

  const visible = open && options.length > 0;

  return (
    <form
      className="folder-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onPick(text);
      }}
    >
      <label htmlFor="folder">Or scan one folder</label>
      <div className="folder-row">
        <div className="field">
          <Folder size={15} strokeWidth={1.75} />
          <input
            id="folder"
            ref={input}
            className="data"
            value={text}
            spellCheck={false}
            autoComplete="off"
            placeholder={os === "windows" ? "C:\\Users\\sam\\Downloads" : "~/Downloads"}
            role="combobox"
            aria-expanded={visible}
            aria-controls="folder-options"
            aria-activedescendant={at >= 0 ? `folder-${at}` : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (!visible) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const step = e.key === "ArrowDown" ? 1 : -1;
                setAt((i) => (i + step + options.length) % options.length);
              } else if (e.key === "Tab" && !e.shiftKey) {
                e.preventDefault();
                fill(options[Math.max(0, at)]);
              } else if (e.key === "Enter" && at >= 0) {
                e.preventDefault();
                fill(options[at]);
              } else if (e.key === "Escape") setOpen(false);
            }}
          />
          {visible && (
            <ul id="folder-options" role="listbox" className="menu" aria-label="Matching folders">
              {options.map((o, i) => (
                <li
                  key={o}
                  id={`folder-${i}`}
                  role="option"
                  aria-selected={i === at}
                  className="data cut"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    fill(o);
                  }}
                >
                  {o}
                </li>
              ))}
            </ul>
          )}
        </div>
        <Button type="submit" look="primary" disabled={!text.trim()}>Scan</Button>
      </div>
    </form>
  );
}
