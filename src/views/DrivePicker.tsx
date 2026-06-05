import { useEffect, useState } from "react";
import { HardDrive, FolderOpen, ArrowRight, Loader2 } from "lucide-react";
import { api } from "../lib/tauri";
import type { Drive } from "../lib/tauri";
import { formatBytes } from "../lib/format";

interface Props {
  onSelect: (mount: string) => void;
}

function UsageArc({ pct, color }: { pct: number; color: string }) {
  const r = 22;
  const circ = 2 * Math.PI * r;
  const dash = (Math.min(pct, 100) / 100) * circ;
  return (
    <svg width={56} height={56} viewBox="0 0 56 56" style={{ flexShrink: 0 }}>
      <circle cx={28} cy={28} r={r} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth={4} />
      <circle
        cx={28} cy={28} r={r} fill="none"
        stroke={color} strokeWidth={4}
        strokeDasharray={`${dash} ${circ - dash}`}
        strokeLinecap="round"
        transform="rotate(-90 28 28)"
        style={{ transition: "stroke-dasharray .5s ease" }}
      />
      <text
        x={28} y={28}
        textAnchor="middle" dominantBaseline="central"
        fill={color} fontSize={9} fontWeight={700}
        fontFamily="inherit"
      >
        {Math.round(pct)}%
      </text>
    </svg>
  );
}

function DriveCard({ drive, onSelect }: { drive: Drive; onSelect: () => void }) {
  const pct = drive.total_bytes > 0 ? (drive.used_bytes / drive.total_bytes) * 100 : 0;
  const accentColor = pct > 88 ? "var(--rd)" : pct > 68 ? "var(--amber)" : "var(--ac)";
  const barGradient =
    pct > 88
      ? "linear-gradient(90deg, #c0392b, var(--rd))"
      : pct > 68
      ? "linear-gradient(90deg, #c07a1a, var(--amber))"
      : "linear-gradient(90deg, #3b5bdb, var(--ac))";

  return (
    <button className="dp-card" onClick={onSelect}>
      <div className="dp-card-left">
        <div className="dp-card-icon-badge">
          <HardDrive size={17} strokeWidth={1.5} />
        </div>
        <div className="dp-card-meta">
          <div className="dp-card-name">{drive.name || drive.mount}</div>
          <div className="dp-card-mount">{drive.mount}</div>
          <div className="dp-card-stats">
            <span>
              <strong>{formatBytes(drive.used_bytes)}</strong> used
            </span>
            <span className="dp-stat-dot" />
            <span>
              <strong>{formatBytes(drive.available_bytes)}</strong> free
            </span>
            <span className="dp-stat-dot" />
            <span>{formatBytes(drive.total_bytes)}</span>
          </div>
        </div>
      </div>

      <div className="dp-card-right">
        <UsageArc pct={pct} color={accentColor} />
      </div>

      <div className="dp-card-bar">
        <div
          className="dp-card-bar-fill"
          style={{ width: `${pct}%`, background: barGradient }}
        />
      </div>

      <div className="dp-card-hover-arrow">
        <ArrowRight size={14} strokeWidth={2} />
        <span>Scan</span>
      </div>
    </button>
  );
}

export function DrivePicker({ onSelect }: Props) {
  const [drives, setDrives] = useState<Drive[]>([]);
  const [customPath, setCustomPath] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.listDrives()
      .then(setDrives)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="dp-bg">
      <div className="dp-container">


        <div className="dp-hero">
          <div className="dp-logo-icon">
            <HardDrive size={26} color="#fff" strokeWidth={1.4} />
          </div>
          <div className="dp-hero-text">
            <h1 className="dp-title">ZDriveClean</h1>
            <p className="dp-tagline">Visualize · Analyze · Reclaim</p>
          </div>
        </div>


        <div className="dp-section-hd">
          <span>Available volumes</span>
        </div>

        <div className="dp-drive-list">
          {loading ? (
            <div className="dp-placeholder">
              <Loader2 size={15} className="spin" />
              Detecting volumes…
            </div>
          ) : drives.length === 0 ? (
            <div className="dp-placeholder">No drives detected.</div>
          ) : (
            drives.map((d) => (
              <DriveCard key={d.mount} drive={d} onSelect={() => onSelect(d.mount)} />
            ))
          )}
        </div>


        <div className="dp-divider">
          <span>or scan a specific folder</span>
        </div>

        <div className="dp-path-row">
          <div className="dp-path-wrap">
            <FolderOpen size={14} strokeWidth={1.5} className="dp-path-icon" />
            <input
              className="dp-path-input"
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              placeholder="~/Downloads  or  /var/log"
              onKeyDown={(e) => e.key === "Enter" && customPath && onSelect(customPath)}
            />
          </div>
          <button
            className="btn-primary dp-path-btn"
            disabled={!customPath}
            onClick={() => customPath && onSelect(customPath)}
          >
            Scan
            <ArrowRight size={13} strokeWidth={2.2} />
          </button>
        </div>

        <div className="dp-credit">
          <img src="/icon.png" className="dp-credit-icon" alt="" />
          <span>
            <strong>ZDriveClean</strong> v1.0.0 &nbsp;·&nbsp; by <strong>TheHolyOneZ</strong> &nbsp;·&nbsp; GPL-3.0
          </span>
        </div>

      </div>
    </div>
  );
}
