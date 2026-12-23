import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { Check, Minus, Regex, Search, X } from "lucide-react";

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; tip?: string }[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = box.current?.querySelector<HTMLElement>('[aria-checked="true"]');
      if (el?.offsetWidth) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    const frame = requestAnimationFrame(measure);
    void document.fonts?.ready.then(measure);
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [value, options.length]);

  const move = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const at = options.findIndex((o) => o.value === value);
    const next = options[(at + step + options.length) % options.length];
    onChange(next.value);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };

  return (
    <div ref={box} className="segmented" role="radiogroup" aria-label={label} onKeyDown={move}>
      {thumb && <span className="segmented-thumb" style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }} />}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          data-tip={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value: string;
  onChange: (value: string) => void;
  label: string;
  inputRef?: Ref<HTMLInputElement>;
  lead?: ReactNode;
  patterns?: boolean;
  broken?: boolean;
}

export function SearchField({ value, onChange, label, inputRef, lead, patterns, broken, className = "", ...rest }: FieldProps) {
  return (
    <label className={`field ${className}${broken ? " is-broken" : ""}`}>
      {lead ?? <Search size={14} strokeWidth={1.75} />}
      <input
        ref={inputRef}
        value={value}
        aria-label={label}
        aria-invalid={broken || undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
      {value && (
        <button type="button" className="field-clear" aria-label="Clear" onClick={() => onChange("")}>
          <X size={13} strokeWidth={1.75} />
        </button>
      )}
      {patterns && <PatternHelp value={value} onChange={onChange} />}
    </label>
  );
}

const PATTERNS: [string, string][] = [
  ["1.5.9", "Names with this in them"],
  ["-1.5.9", "Leave these out"],
  ["*.rpm", "Wildcards, * for anything and ? for one character"],
  ["/_1\\.[0-5]\\./", "A regular expression between slashes"],
  ["-/beta|rc/", "Leave out whatever the expression finds"],
];

function PatternHelp({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  return (
    <span ref={box} className="pattern-help">
      <button
        type="button"
        className="field-clear"
        aria-label="Patterns you can use"
        aria-expanded={open}
        data-tip={open ? undefined : "Patterns and exclusions"}
        onClick={(e) => {
          e.preventDefault();
          setOpen(!open);
        }}
      >
        <Regex size={14} strokeWidth={1.75} />
      </button>
      {open && (
        <span className="pattern-menu" role="group" aria-label="Patterns">
          {PATTERNS.map(([sample, what]) => (
            <button
              key={sample}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                onChange(value.trim() ? `${value.trim()} ${sample}` : sample);
                setOpen(false);
                box.current?.parentElement?.querySelector("input")?.focus();
              }}
            >
              <code className="data">{sample}</code>
              <span>{what}</span>
            </button>
          ))}
          <span className="pattern-note">Put a space between them to combine. Upper and lower case don't matter.</span>
        </span>
      )}
    </span>
  );
}

interface CheckProps {
  checked: boolean | "mixed";
  onChange: (e: React.MouseEvent) => void;
  label: string;
  disabled?: boolean;
  children?: ReactNode;
}

export function Checkbox({ checked, onChange, label, disabled, children }: CheckProps) {
  return (
    <button
      type="button"
      role="checkbox"
      className="check"
      aria-checked={checked}
      aria-label={children ? undefined : label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(e);
      }}
    >
      <span className="check-box">
        {checked === true && <Check size={12} strokeWidth={3} />}
        {checked === "mixed" && <Minus size={12} strokeWidth={3} />}
      </span>
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}
