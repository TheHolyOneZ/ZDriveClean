import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useToasts } from "../store/toasts";
import { Button, IconButton, Kbd } from "./Button";

interface Tip { text: string; keys?: string; box: DOMRect; host: Element }

export function TipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: 0, top: 0 });

  useEffect(() => {
    let timer = 0;
    let host: HTMLElement | null = null;
    const show = (el: HTMLElement) => {
      if (!el.isConnected || !el.dataset.tip) return;
      setTip({ text: el.dataset.tip, keys: el.dataset.keys, box: el.getBoundingClientRect(), host: el.closest("dialog") ?? document.body });
    };
    const hide = () => {
      window.clearTimeout(timer);
      host = null;
      setTip(null);
    };
    const over = (e: Event) => {
      const el = (e.target as Element).closest?.<HTMLElement>("[data-tip]") ?? null;
      if (el === host) return;
      hide();
      if (!el) return;
      host = el;
      timer = window.setTimeout(() => show(el), 420);
    };
    const focus = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (el.matches?.(":focus-visible") && el.dataset?.tip) show(el);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", hide);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("scroll", hide, true);
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("scroll", hide, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, tip.box.left + tip.box.width / 2 - width / 2));
    const under = tip.box.bottom + 8;
    setAt({ left, top: under + height > window.innerHeight - 8 ? tip.box.top - height - 8 : under });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={ref} className="tip" role="tooltip" style={at}>
      {tip.text}
      {tip.keys && <Kbd>{tip.keys}</Kbd>}
    </div>,
    tip.host,
  );
}

export function ToastLayer() {
  const { list, drop } = useToasts();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (list.length) el.showPopover();
  }, [list]);

  return (
    <div ref={ref} className="toasts" popover="manual" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast${t.tone === "danger" ? " is-danger" : ""}`}>
          <div>
            <p className="selectable">{t.text}</p>
            {t.detail && <p className="toast-detail selectable">{t.detail}</p>}
          </div>
          {t.action && (
            <Button small onClick={() => { t.action!.run(); drop(t.id); }}>{t.action.label}</Button>
          )}
          <IconButton label="Dismiss" onClick={() => drop(t.id)}>
            <X size={14} strokeWidth={1.75} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
