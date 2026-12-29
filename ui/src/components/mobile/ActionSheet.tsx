import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import './sheet.css';

/**
 * A modal bottom sheet for phones: settings that sit behind one button
 * (Display, Filters) and longer help. Uses the native `<dialog>` so focus is
 * trapped, Escape closes it and the page behind is inert. Tap the backdrop,
 * the close button, or drag the handle down to dismiss.
 */
export function ActionSheet({
  open,
  onClose,
  title,
  children,
  footer,
  label,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Sticky actions at the bottom, above the home indicator. */
  footer?: ReactNode;
  /** Accessible name when it should differ from the visible title. */
  label?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ y0: number; dy: number } | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      d.style.transform = '';
      // start on the close button, not the first option, so nothing changes by accident
      d.querySelector<HTMLElement>('.rm-sheet-close')?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { y0: e.clientY, dy: 0 };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = drag.current;
    const d = ref.current;
    if (!g || !d) return;
    g.dy = Math.max(0, e.clientY - g.y0);
    d.style.transform = `translateY(${g.dy}px)`;
  };
  const onPointerUp = () => {
    const g = drag.current;
    const d = ref.current;
    drag.current = null;
    if (!g || !d) return;
    if (g.dy > 90) onClose();
    else {
      d.style.transition = 'transform .2s ease-out';
      d.style.transform = '';
      window.setTimeout(() => d && (d.style.transition = ''), 220);
    }
  };

  return (
    <dialog
      ref={ref}
      className="rm-sheet"
      aria-label={label ?? title}
      onClose={() => open && onClose()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <>
          <div onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
            <div className="rm-sheet-grab" aria-hidden />
            <div className="rm-sheet-head">
              <h2>{title}</h2>
              <button type="button" className="rm-touch-btn rm-sheet-close" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="rm-sheet-body">{children}</div>
          {footer && <div className="rm-sheet-foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

/**
 * One choice in a sheet: a full-width row with a title, a hint and a mark.
 * Pass `multi` for a checkbox (several can be on) instead of a radio.
 */
export function SheetOption({
  selected,
  onSelect,
  title,
  hint,
  right,
  multi = false,
}: {
  selected: boolean;
  onSelect: () => void;
  title: ReactNode;
  hint?: ReactNode;
  right?: ReactNode;
  multi?: boolean;
}) {
  return (
    <button type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={selected} className={multi ? 'rm-option is-multi' : 'rm-option'} onClick={onSelect}>
      <span className="min-w-0 flex-1">
        <b>{title}</b>
        {hint && <small>{hint}</small>}
      </span>
      {right}
      <span className="rm-option-mark" aria-hidden />
    </button>
  );
}

/** A labelled group of {@link SheetOption}s: one radio group, or a checkbox group with `multi`. */
export function SheetSection({ title, children, multi = false }: { title: string; children: ReactNode; multi?: boolean }) {
  return (
    <section className="rm-sheet-section" role={multi ? 'group' : 'radiogroup'} aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
