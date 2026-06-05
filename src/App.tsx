import { useEffect, useState } from "react";
import { HardDrive, ArrowLeft, RefreshCw, AlertTriangle } from "lucide-react";
import { api, onScanProgress } from "./lib/tauri";
import { viewCache } from "./lib/viewCache";
import { useScanStore } from "./store/scan";
import { useQueueStore } from "./store/queue";
import { DrivePicker } from "./views/DrivePicker";
import { ScanProgress } from "./views/ScanProgress";
import { BrowserView } from "./views/BrowserView";
import { TreemapView } from "./views/TreemapView";
import { SunburstView } from "./views/SunburstView";
import { LargestFilesView } from "./views/LargestFilesView";
import { AppsView } from "./views/AppsView";
import { SuggestionsView } from "./views/SuggestionsView";
import { ViewSwitcher, type ViewType } from "./components/ViewSwitcher";
import { PathBreadcrumb } from "./components/PathBreadcrumb";
import { QueueDock } from "./components/QueueDock";

export default function App() {
  const scan = useScanStore();
  const queue = useQueueStore();
  const [view, setView] = useState<ViewType>("browser");

  useEffect(() => { queue.load(); }, []);


  useEffect(() => {
    let unlisten: (() => void) | null = null;
    onScanProgress((p) => {
      const s = useScanStore.getState();
      if (s.status !== "scanning" && s.status !== "preparing") return;
      s.setProgress(p);
      if (p.done) {
        s.setStatus("preparing");
        api.getScanTree(p.scan_id).then((tree) => {
          if (tree) {
            useScanStore.getState().setTree(tree);
            requestAnimationFrame(() =>
              requestAnimationFrame(() => useScanStore.getState().setStatus("done"))
            );
          }
        });
      }
    }).then((fn) => (unlisten = fn));
    return () => unlisten?.();
  }, []);

  const startScan = async (path: string) => {
    viewCache.clear();
    scan.reset();
    scan.setStatus("scanning");
    try {
      const scanId = await api.scanPath(path);
      scan.setScanId(scanId);
    } catch (e) {
      useScanStore.getState().setError(String(e));
      useScanStore.getState().setStatus("error");
    }
  };

  if (scan.status === "idle") {
    return <DrivePicker onSelect={startScan} />;
  }

  if (scan.status === "error") {
    return (
      <div className="scan-progress">
        <div className="scan-error-icon"><AlertTriangle size={52} strokeWidth={1.4} /></div>
        <p className="scan-title scan-title--error">Scan failed</p>
        <p className="scan-path">{scan.error}</p>
        <button className="btn-primary" style={{ marginTop: 24 }} onClick={() => scan.reset()}>
          Go Back
        </button>
      </div>
    );
  }

  if (scan.status === "scanning" || scan.status === "preparing") {
    return (
      <ScanProgress
        progress={scan.progress}
        path={scan.scanRoot ?? ""}
        scanId={scan.scanId}
        preparing={scan.status === "preparing"}
        onCancel={() => {
          if (scan.scanId) api.cancelScan(scan.scanId);
          scan.reset();
        }}
      />
    );
  }

  const currentView = {
    browser:  <BrowserView />,
    treemap:  <TreemapView />,
    sunburst: <SunburstView />,
    largest:  <LargestFilesView />,
    apps:     <AppsView />,
  }[view];

  const handleRescan = () => startScan(scan.scanRoot!);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <span className="app-logo">
          <img src="/icon.png" className="app-logo-icon" alt="" />
          ZDriveClean
          <span className="app-version-badge">v1.0.0</span>
        </span>
        <div className="top-bar-divider" />
        <PathBreadcrumb />
        <div className="top-spacer" />
        <ViewSwitcher active={view} onChange={setView} />
        <div className="top-bar-divider" />
        <button className="btn-ghost" onClick={handleRescan} title="Re-scan this folder">
          <RefreshCw size={12} strokeWidth={2} />
          Rescan
        </button>
        <button className="btn-ghost" onClick={() => { viewCache.clear(); scan.reset(); }}>
          <ArrowLeft size={12} strokeWidth={2} />
          Drives
        </button>
      </header>

      <div className="main-content">
        <div className="viz-area">{currentView}</div>
        <aside className="suggestions-sidebar">
          <SuggestionsView />
        </aside>
      </div>

      <QueueDock onRescan={handleRescan} />
      <div className="app-copyright">ZDriveClean v1.0.0 · TheHolyOneZ · GPL-3.0</div>
    </div>
  );
}
