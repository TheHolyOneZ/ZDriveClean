import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./Button";

interface Props {
  title: string;
  lead?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  wide?: boolean;
  children?: ReactNode;
}

export function Dialog({ title, lead, onClose, footer, wide, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const el = ref.current;
    const before = document.activeElement as HTMLElement | null;
    if (el && !el.open) el.showModal();
    return () => {
      el?.close();
      before?.focus?.();
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    const held = document.activeElement;
    if (!el || (held !== el && el.contains(held) && !held?.matches("button[aria-label='Close']"))) return;
    (el.querySelector<HTMLElement>("[data-focus]") ?? el.querySelector<HTMLElement>("h2"))?.focus();
  }, [title]);

  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? " is-wide" : ""}`}
      aria-labelledby={`${id}-title`}
      aria-describedby={lead ? `${id}-lead` : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-inner">
        <header className="dialog-head">
          <div>
            <h2 id={`${id}-title`} className="sharp" tabIndex={-1}>{title}</h2>
            {lead && <p id={`${id}-lead`}>{lead}</p>}
          </div>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        {children}
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}
