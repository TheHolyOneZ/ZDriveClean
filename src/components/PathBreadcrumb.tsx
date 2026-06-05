import { ChevronRight } from "lucide-react";
import { useScanStore } from "../store/scan";

export function PathBreadcrumb() {
  const { breadcrumb, navigateToIndex } = useScanStore();

  return (
    <nav className="breadcrumb">
      {breadcrumb.map((node, i) => (
        <span key={node.path} style={{ display: "flex", alignItems: "center" }}>
          {i > 0 && (
            <ChevronRight size={12} strokeWidth={1.5} className="breadcrumb-sep" />
          )}
          <button
            className={`breadcrumb-btn ${i === breadcrumb.length - 1 ? "active" : ""}`}
            onClick={() => navigateToIndex(i)}
          >
            {node.name || node.path}
          </button>
        </span>
      ))}
    </nav>
  );
}
