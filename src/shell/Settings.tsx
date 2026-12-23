import { api } from "../lib/tauri";
import { useApp } from "../lib/platform";
import { canRender3d } from "../three/rock";
import { usePrefs, type ThemeChoice } from "../store/prefs";
import { complain } from "../store/toasts";
import { Segmented, Switch } from "../ui/Controls";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/Button";
import { Mark } from "../ui/Bits";

const REPO = "https://github.com/TheHolyOneZ/ZDriveClean";

export function Settings({ onClose }: { onClose: () => void }) {
  const p = usePrefs();
  const version = useApp((s) => s.version);
  const able = canRender3d();

  return (
    <Dialog title="Settings" onClose={onClose}>
      <div className="dialog-body settings">
        <div className="setting">
          <div>
            <h3>Developer mode</h3>
            <p>Adds a tab that lists every project's packages, builds and environments, plus the caches your tools share.</p>
          </div>
          <Switch label="Developer mode" checked={p.developer} onChange={(developer) => p.set({ developer })} />
        </div>
        <div className="setting">
          <div>
            <h3>Theme</h3>
            <p>Slate is dark, chalk is light.</p>
          </div>
          <Segmented<ThemeChoice>
            label="Theme"
            value={p.theme}
            onChange={(theme) => p.set({ theme })}
            options={[{ value: "system", label: "System" }, { value: "dark", label: "Slate" }, { value: "light", label: "Chalk" }]}
          />
        </div>
        <div className="setting">
          <div>
            <h3>3D scenes</h3>
            <p>{able ? "Draws drives and scans as drill cores. Off uses flat drawings and less power." : "Your system can't draw these, so you'll see flat drawings."}</p>
          </div>
          <Switch label="3D scenes" checked={able && p.scenes} onChange={(scenes) => p.set({ scenes: able && scenes })} />
        </div>
        <div className="setting">
          <div>
            <h3>Motion</h3>
            <p>Reduced shows every change at once, without movement.</p>
          </div>
          <Segmented
            label="Motion"
            value={p.motion}
            onChange={(motion) => p.set({ motion })}
            options={[{ value: "full", label: "Full" }, { value: "reduced", label: "Reduced" }]}
          />
        </div>
      </div>
      <footer className="dialog-foot about">
        <Mark size={26} />
        <p>
          <strong>ZDriveClean {version}</strong>
          <span>Made by TheHolyOneZ. Free software under the GPL-3.0.</span>
        </p>
        <Button look="quiet" small onClick={() => void api.openUrl(REPO).catch(complain)}>View the source</Button>
      </footer>
    </Dialog>
  );
}
