import { useEffect, useRef, useState } from "react";
import type { CoreScene, CoreSpec } from "../three/cores";
import { canRender3d } from "../three/rock";
import { usePrefs } from "../store/prefs";
import type { Stratum } from "../lib/layers";
import { Size } from "./Bits";

interface Props {
  cores: CoreSpec[];
  focus: string;
  strata?: Stratum[];
  drilling?: boolean;
  marks?: { at: number; text: string }[];
}

export function CoreStage({ cores, focus, strata = [], drilling = false, marks = [] }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const scene = useRef<CoreScene | null>(null);
  const [ready, setReady] = useState(false);
  const { scenes, still, tone } = usePrefs();
  const solid = scenes && canRender3d();

  useEffect(() => {
    if (!solid || !canvas.current) return;
    let live = true;
    void import("../three/cores").then(({ CoreScene }) => {
      if (!live || !canvas.current) return;
      try {
        scene.current = new CoreScene(canvas.current);
        setReady(true);
      } catch {
        usePrefs.getState().set({ scenes: false });
      }
    });
    return () => {
      live = false;
      scene.current?.dispose();
      scene.current = null;
      setReady(false);
    };
  }, [solid]);

  useEffect(() => {
    if (scene.current) scene.current.still = still;
  }, [ready, still]);

  useEffect(() => scene.current?.retint(), [ready, tone]);

  useEffect(() => {
    scene.current?.setCores(cores);
    scene.current?.focus(focus);
  }, [ready, cores, focus]);

  useEffect(() => scene.current?.setDrilling(drilling), [ready, drilling]);

  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.onFrame = () => {
      const box = layer.current;
      if (!box) return;
      let floor = Infinity;
      box.querySelectorAll<HTMLElement>("[data-layer]").forEach((el) => {
        const { x, y } = s.place(s.layerAt(Number(el.dataset.layer)), 1);
        const shown = floor - y >= 19;
        if (shown) floor = y;
        el.style.opacity = shown ? "1" : "0";
        el.style.transform = `translate(${x}px, ${y}px)`;
      });
      box.querySelectorAll<HTMLElement>("[data-mark]").forEach((el) => {
        const { x, y } = s.place(Number(el.dataset.mark), -1);
        el.style.transform = `translate(${x}px, ${y}px) translateX(-100%)`;
      });
    };
    s.onFrame();
    return () => {
      s.onFrame = null;
    };
  }, [ready, strata, marks, focus]);

  if (!solid) return <FlatCore spec={cores.find((c) => c.id === focus)} strata={strata} marks={marks} drilling={drilling} />;

  return (
    <div className={`stage${ready ? " is-ready" : ""}`}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={layer} className="stage-notes" aria-hidden="true">
        {strata.map((s, i) => (
          <span key={s.name} data-layer={i} className="stage-layer">
            <span className="cut">{s.name}</span>
            <Size bytes={s.size} />
          </span>
        ))}
        {marks.map((m) => <span key={m.at} data-mark={m.at} className="stage-mark data">{m.text}</span>)}
      </div>
    </div>
  );
}

function FlatCore({ spec, strata, marks, drilling }: { spec?: CoreSpec; strata: Stratum[]; marks: { at: number; text: string }[]; drilling: boolean }) {
  if (!spec) return <div className="stage" />;
  const layers = spec.layers.length ? spec.layers : [{ share: 1, rock: "other" as const }];
  return (
    <div className="stage is-flat">
      <div className="flat-core" aria-hidden="true">
        {marks.map((m) => <span key={m.at} className="stage-mark data" style={{ bottom: `${m.at * 100}%` }}>{m.text}</span>)}
        <div className={`flat-fill${drilling ? " is-drilling" : ""}`} style={{ height: `${Math.max(1, spec.fill * 100)}%` }}>
          {layers.map((l, i) => (
            <div key={i} className={`rock-${l.rock}`} style={{ flexGrow: l.share }}>
              {strata[i] && strata[i].share * spec.fill > 0.045 && (
                <span className="stage-layer"><span className="cut">{strata[i].name}</span><Size bytes={strata[i].size} /></span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
