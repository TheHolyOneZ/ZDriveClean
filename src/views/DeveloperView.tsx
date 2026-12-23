import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Flag } from "lucide-react";
import { api, type Artifact, type DevReport, type Project } from "../lib/tauri";
import { cached } from "../lib/cache";
import { matcher } from "../lib/pattern";
import { daysSince, formatAge, formatBytes, formatCount, plural } from "../lib/format";
import { baseName, tidy } from "../lib/paths";
import { useQueueStore } from "../store/queue";
import { useScanStore } from "../store/scan";
import { picks, pickWith, useScope, useSelectStore } from "../store/select";
import { complain } from "../store/toasts";
import { Empty, FlagButton, RevealButton, SafetyTag, Size, Skeleton } from "../ui/Bits";
import { Button } from "../ui/Button";
import { SearchField, Segmented } from "../ui/Controls";
import { PickBox } from "../ui/Select";

type Part = "projects" | "stores";
type Idle = "0" | "30" | "180" | "365";

const sum = (list: { size: number }[]) => list.reduce((s, i) => s + i.size, 0);
const asItem = (a: Artifact, prefix = "") => ({ path: a.path, size: a.size, name: prefix + a.name });

export function DeveloperView() {
  const scanId = useScanStore((s) => s.scanId);
  const [report, setReport] = useState<DevReport | null>(null);
  const [part, setPart] = useState<Part>("projects");
  const [idle, setIdle] = useState<Idle>("0");
  const [tool, setTool] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [opened, setOpened] = useState<Set<string>>(new Set());
  useQueueStore((s) => s.items);
  const { toggleAll, stateOf } = useQueueStore();
  const rule = useMemo(() => matcher(text), [text]);

  useEffect(() => {
    if (!scanId) return;
    let live = true;
    cached("dev", () => api.devReport(scanId)).then((r) => live && setReport(r)).catch(complain);
    return () => {
      live = false;
    };
  }, [scanId]);

  const tools = useMemo(() => {
    const sums = new Map<string, number>();
    const all = part === "projects" ? report?.projects.flatMap((p) => p.artifacts) : report?.stores;
    for (const a of all ?? []) sums.set(a.tool, (sums.get(a.tool) ?? 0) + a.size);
    return [...sums].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  }, [report, part]);

  const projects = useMemo(() => {
    return (report?.projects ?? [])
      .filter((p) => rule.test(p.name, p.path))
      .filter((p) => idle === "0" || (daysSince(p.touched) ?? 0) >= Number(idle))
      .map((p) => {
        const artifacts = tool ? p.artifacts.filter((a) => a.tool === tool) : p.artifacts;
        return { ...p, artifacts, size: sum(artifacts) };
      })
      .filter((p) => p.artifacts.length)
      .sort((a, b) => b.size - a.size);
  }, [report, rule, idle, tool]);

  const stores = useMemo(() => {
    return (report?.stores ?? []).filter((s) => (!tool || s.tool === tool) && rule.test(s.name, `${s.name} ${s.path} ${s.tool}`));
  }, [report, rule, tool]);

  const rows = useMemo(
    () =>
      part === "projects"
        ? projects.flatMap((p) => p.artifacts.filter((a) => opened.has(p.path) || a.safety === "safe").map((a) => asItem(a, `${p.name}/`)))
        : stores.map((a) => asItem(a)),
    [part, projects, stores, opened],
  );
  useScope(rows);

  const flip = useCallback((path: string) => {
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }, []);

  if (!report) return <Skeleton tall />;

  const candidates = part === "projects"
    ? projects.flatMap((p) => p.artifacts.map((a) => ({ a, item: asItem(a, `${p.name}/`) })))
    : stores.map((a) => ({ a, item: asItem(a) }));
  const ready = candidates.filter(({ a }) => a.safety === "safe" && stateOf(a.path) === "off").map(({ item }) => item);

  return (
    <div className="view">
      <div className="toolbar">
        <Segmented<Part>
          label="Section"
          value={part}
          onChange={(p) => {
            setPart(p);
            setTool(null);
          }}
          options={[
            { value: "projects", label: <>Projects <span className="data">{formatBytes(sum(report.projects))}</span></> },
            { value: "stores", label: <>Shared caches <span className="data">{formatBytes(sum(report.stores))}</span></> },
          ]}
        />
        <SearchField patterns broken={rule.problem} value={text} onChange={setText} label="Filter by project or path" placeholder="Filter by name or path" />
        <Button small className="toolbar-end" icon={<Flag size={14} strokeWidth={1.75} />} disabled={!ready.length} data-tip="Only what your tools recreate on their own" onClick={() => void toggleAll(ready)}>
          {ready.length ? `Flag ${formatCount(ready.length)} safe, ${formatBytes(sum(ready))}` : "Nothing left to flag"}
        </Button>
      </div>
      <div className="toolbar is-second">
        {part === "projects" && (
          <>
            <span className="toolbar-label">Untouched for</span>
            <Segmented<Idle>
              label="Untouched for"
              value={idle}
              onChange={setIdle}
              options={[{ value: "0", label: "Any time" }, { value: "30", label: "1 month" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }]}
            />
          </>
        )}
        <div className="chips" role="group" aria-label="Tool">
          {tools.map((t) => <button key={t} type="button" className="chip" aria-pressed={tool === t} onClick={() => setTool(tool === t ? null : t)}>{t}</button>)}
        </div>
      </div>
      {part === "projects" ? (
        projects.length ? (
          <div className="dev-list" data-rows tabIndex={-1}>{projects.map((p) => <ProjectRow key={p.path} project={p} open={opened.has(p.path)} onToggle={flip} />)}</div>
        ) : (
          <Empty title={report.projects.length ? "No project matches" : "No projects in this scan"}>
            {report.projects.length ? "Try a shorter time or another tool." : "Scan the folder you keep your code in. Projects are found by files like package.json, Cargo.toml and pyproject.toml."}
          </Empty>
        )
      ) : stores.length ? (
        <div className="dev-list" data-rows tabIndex={-1}>
          {stores.map((s) => <ArtifactRow key={s.path} item={s} full={s.name} label={s.name} sub={tidy(s.path)} />)}
        </div>
      ) : (
        <Empty title="No shared caches found">Package managers and SDKs you use would show up here.</Empty>
      )}
    </div>
  );
}

function ProjectRow({ project, open, onToggle }: { project: Project; open: boolean; onToggle: (path: string) => void }) {
  const { stateOf, toggleAll } = useQueueStore();
  const picked = useSelectStore((s) => s.items);
  const safe = project.artifacts.filter((a) => a.safety === "safe");
  const done = safe.length > 0 && safe.every((a) => stateOf(a.path) !== "off");
  const age = formatAge(project.touched);
  const within = open || !safe.length ? project.artifacts : safe;
  const chosen = within.length > 0 && within.every((a) => picked.has(a.path));

  const choose = () => {
    if (!safe.length && !open) onToggle(project.path);
    const s = useSelectStore.getState();
    const list = within.map((a) => asItem(a, `${project.name}/`));
    if (chosen) s.drop(list);
    else s.add(list);
  };

  return (
    <section className={`project${open ? " is-open" : ""}${chosen ? " is-picked" : ""}`}>
      <div className="project-head">
        <button type="button" className="project-toggle" aria-expanded={open} onClick={(e) => (picks(e) ? choose() : onToggle(project.path))}>
          <ChevronRight size={15} strokeWidth={1.75} />
          <span className="project-name">
            <strong className="cut">{project.name}</strong>
            <span className="data cut">{tidy(project.path)}</span>
          </span>
          <span className="project-tools">{project.tools.join(", ")}</span>
          <span className="project-age num">{age && `Changed ${age}${/^(today|yesterday)$/.test(age) ? "" : " ago"}`}</span>
          <Size bytes={project.size} strong />
        </button>
        <Button
          small
          look="quiet"
          className={done ? "is-flagged" : ""}
          disabled={!safe.length}
          data-tip={safe.length ? `${plural(safe.length, "folder")} your tools recreate` : "Open this to look through it first"}
          icon={<Flag size={14} strokeWidth={1.75} fill={done ? "currentColor" : "none"} />}
          onClick={() => void toggleAll(safe.map((a) => asItem(a, `${project.name}/`)))}
        >
          {done ? "Flagged" : "Flag"}
        </Button>
      </div>
      {open && project.artifacts.map((a) => <ArtifactRow key={a.path} item={a} full={`${project.name}/${a.name}`} label={a.name || baseName(a.path)} sub={a.what} />)}
    </section>
  );
}

function ArtifactRow({ item, full, label, sub }: { item: Artifact; full: string; label: string; sub: string }) {
  const flag = useQueueStore((s) => s.stateOf(item.path));
  const on = useSelectStore((s) => s.items.has(item.path));
  const row = { path: item.path, size: item.size, name: full };
  return (
    <div className={`artifact flag-${flag}${on ? " is-picked" : ""}`} onClick={(e) => pickWith(e, row)}>
      <PickBox item={row} on={on} />
      <span className="artifact-name">
        <strong className="data cut" data-tip={item.path}>{label}</strong>
        <span className="cut">{sub}</span>
      </span>
      <span className="artifact-back">{item.back}</span>
      <SafetyTag safety={item.safety} />
      <Size bytes={item.size} />
      <span className="row-acts">
        <RevealButton path={item.path} />
        <FlagButton path={item.path} size={item.size} name={label} />
      </span>
    </div>
  );
}
