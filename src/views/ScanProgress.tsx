import { useMemo } from "react";
import { useScanStore } from "../store/scan";
import { formatCount } from "../lib/format";
import { toStrata } from "../lib/layers";
import { tidy } from "../lib/paths";
import { Button } from "../ui/Button";
import { Size, Swatch } from "../ui/Bits";
import { CoreStage } from "../ui/CoreStage";

export function ScanProgress() {
  const { progress, requested, expected, leave } = useScanStore();
  const bytes = progress?.total_bytes ?? 0;
  const items = progress?.scanned_paths ?? 0;
  const done = progress?.done ?? false;
  const share = expected ? Math.min(0.99, bytes / expected) : null;
  const strata = useMemo(() => toStrata(progress?.layers ?? [], bytes, 8), [progress, bytes]);
  const fill = done ? (expected ? Math.min(1, Math.max(0.05, bytes / expected)) : 0.92) : share ?? 0.9 * (1 - Math.exp(-items / 60000));
  const cores = useMemo(() => [{ id: "scan", fill, layers: strata }], [fill, strata]);

  return (
    <main className="scanning">
      <section className="scanning-side">
        <h1 className="sharp">{done ? "Scan finished" : "Scanning"}</h1>
        <p className="data selectable scanning-root">{tidy(requested)}</p>
        <p className="scanning-figure">
          <Size bytes={bytes} strong />
          <span className="num">{formatCount(items)} items{share !== null && !done ? `, ${Math.round(share * 100)}% of used space` : ""}</span>
        </p>
        <ol className="scanning-layers" aria-label="Largest so far">
          {strata.map((s) => (
            <li key={s.name}>
              <Swatch rock={s.rock} />
              <span className="cut">{s.name}</span>
              <Size bytes={s.size} />
            </li>
          ))}
        </ol>
        <p className="data cut cut-start scanning-at"><bdi>{progress && !done ? tidy(progress.current) : ""}</bdi></p>
        <p className="scanning-note">Only this drive is read. Other drives, network folders and system pseudo-files are skipped.</p>
        <Button onClick={leave} disabled={done}>Cancel</Button>
      </section>
      <section className="scanning-stage" aria-hidden="true">
        <CoreStage cores={cores} focus="scan" drilling={!done} />
      </section>
      <p className="sr" role="status">{done ? "Scan finished" : `Scanning ${requested}`}</p>
    </main>
  );
}
