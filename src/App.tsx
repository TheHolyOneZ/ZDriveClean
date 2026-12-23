import { useEffect, useState } from "react";
import { mod, loadApp, useApp } from "./lib/platform";
import { useQueueStore } from "./store/queue";
import { useSelectStore } from "./store/select";
import { usePrefs } from "./store/prefs";
import { useScanStore, watchScans } from "./store/scan";
import { complain } from "./store/toasts";
import { tidy } from "./lib/paths";
import { TitleBar, useViews } from "./shell/TitleBar";
import { PathBar } from "./shell/PathBar";
import { Palette } from "./shell/Palette";
import { Settings } from "./shell/Settings";
import { QueueDock } from "./shell/QueueDock";
import { TipLayer, ToastLayer } from "./ui/Layers";
import { Button } from "./ui/Button";
import { Guard } from "./ui/Guard";
import { flagPicked } from "./ui/Select";
import { DrivePicker } from "./views/DrivePicker";
import { ScanProgress } from "./views/ScanProgress";
import { BrowserView } from "./views/BrowserView";
import { TreemapView } from "./views/TreemapView";
import { SunburstView } from "./views/SunburstView";
import { LargestFilesView } from "./views/LargestFilesView";
import { SearchView } from "./views/SearchView";
import { AppsView } from "./views/AppsView";
import { DeveloperView } from "./views/DeveloperView";
import { SuggestionsView } from "./views/SuggestionsView";
import { CleanupQueue } from "./views/CleanupQueue";

const VIEW = {
  browser: BrowserView,
  treemap: TreemapView,
  sunburst: SunburstView,
  largest: LargestFilesView,
  search: SearchView,
  apps: AppsView,
  developer: DeveloperView,
};

export default function App() {
  const status = useScanStore((s) => s.status);
  const [panel, setPanel] = useState<"palette" | "settings" | null>(null);
  const reviewing = useQueueStore((s) => s.open);
  const views = useViews();

  useEffect(() => {
    loadApp().catch(complain);
    void useQueueStore.getState().load();
    return watchScans();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useScanStore.getState();
      const open = s.status === "done";
      const held = useApp.getState().os === "macos" ? e.metaKey : e.ctrlKey;
      const modal = Boolean(document.querySelector("dialog[open]"));
      if (e.key === "F5" && open && !modal) {
        e.preventDefault();
        s.rescan();
        return;
      }
      const typing = (e.target as Element).closest?.("input, textarea");
      if (e.key === "Escape" && open && !modal && !typing) {
        useSelectStore.getState().clear();
        return;
      }
      if ((e.key === " " || e.key === "Delete") && open && !modal && !typing && !e.defaultPrevented && !(e.target as Element).closest?.("button, [role='radio']")) {
        if (useSelectStore.getState().items.size) {
          e.preventDefault();
          flagPicked();
        }
        return;
      }
      if (!held || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setPanel((p) => (p === "palette" ? null : modal ? p : "palette"));
        return;
      }
      if (modal) {
        if (key === "r" || key === "f") e.preventDefault();
        return;
      }
      const view = views[Number(e.key) - 1];
      if (key === "a" && typing) return;
      if (key === "a") {
        const s = useSelectStore.getState();
        s.add(s.scope);
      } else if (key === ",") setPanel("settings");
      else if (open && key === "f") s.setView("search");
      else if (open && key === "r") s.rescan();
      else if (open && key === "enter" && useQueueStore.getState().items.size) useQueueStore.getState().setOpen(true);
      else if (open && view) s.setView(view.id);
      else if (key !== "r" && key !== "f") return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [views]);

  return (
    <div className="shell">
      <TitleBar onSettings={() => setPanel("settings")} onPalette={() => setPanel("palette")} />
      {status === "idle" && <DrivePicker />}
      {status === "scanning" && <ScanProgress />}
      {status === "error" && <ScanFailed />}
      {status === "done" && <Workspace />}
      {panel === "palette" && <Palette onClose={() => setPanel(null)} onSettings={() => setPanel("settings")} />}
      {panel === "settings" && <Settings onClose={() => setPanel(null)} />}
      {reviewing && <CleanupQueue />}
      <TipLayer />
      <ToastLayer />
    </div>
  );
}

function Workspace() {
  const { view, setView } = useScanStore();
  const { sidebar, developer } = usePrefs();
  const flagged = useQueueStore((s) => s.items.size > 0);
  const picking = useSelectStore((s) => s.items.size > 0);
  const shown = view === "developer" && !developer ? "browser" : view;
  const View = VIEW[shown];

  useEffect(() => {
    if (shown !== view) setView(shown);
  }, [shown, view, setView]);

  return (
    <div className={`work${flagged || picking ? " has-dock" : ""}`}>
      <main className="pane">
        <PathBar steps={shown === "browser" || shown === "treemap" || shown === "sunburst"} />
        <Guard key={shown}><View /></Guard>
        <QueueDock />
      </main>
      {sidebar && <SuggestionsView />}
    </div>
  );
}

function ScanFailed() {
  const { error, requested, start, leave, expected } = useScanStore();
  return (
    <main className="failed-scan">
      <h1 className="sharp">That scan didn't start</h1>
      <p className="selectable">{error}</p>
      <p className="data selectable">{tidy(requested)}</p>
      <div>
        <Button look="primary" autoFocus onClick={leave}>Choose something else</Button>
        <Button onClick={() => void start(requested, expected)}>Try again</Button>
      </div>
      <p className="failed-tip">Press {mod("K")} for every command.</p>
    </main>
  );
}
