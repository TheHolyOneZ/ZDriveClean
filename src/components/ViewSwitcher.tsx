import { Columns3, LayoutGrid, PieChart, BarChart3, AppWindow } from "lucide-react";

export type ViewType = "browser" | "treemap" | "sunburst" | "largest" | "apps";

const VIEWS: { id: ViewType; label: string; Icon: React.FC<{ size?: number; strokeWidth?: number }> }[] = [
  { id: "browser",  label: "Browser",  Icon: Columns3   },
  { id: "treemap",  label: "Treemap",  Icon: LayoutGrid  },
  { id: "sunburst", label: "Sunburst", Icon: PieChart    },
  { id: "largest",  label: "Largest",  Icon: BarChart3   },
  { id: "apps",     label: "Apps",     Icon: AppWindow   },
];

interface Props {
  active: ViewType;
  onChange: (v: ViewType) => void;
}

export function ViewSwitcher({ active, onChange }: Props) {
  return (
    <div className="view-switcher">
      {VIEWS.map(({ id, label, Icon }) => (
        <button
          key={id}
          className={`view-tab ${active === id ? "active" : ""}`}
          onClick={() => onChange(id)}
        >
          <Icon size={13} strokeWidth={1.75} />
          {label}
        </button>
      ))}
    </div>
  );
}
