import { useEffect, useRef, type ReactNode } from 'react';
import Icon from './Icon';

/**
 * The reference's studio dialog on a native <dialog> (showModal): focus is
 * trapped by the browser, Escape closes it, focus returns to the trigger.
 */
export default function StudioDialog({ title, open, onClose, children, wide }: { title: string; open: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      trigger.current = document.activeElement;
      d.showModal();
      // showModal focuses the close button; start on the first field instead.
      d.querySelector<HTMLElement>('.rm-dialog-body :is(input, select, textarea):not([disabled]):not([type=hidden])')?.focus();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onClosed = () => {
      onClose();
      (trigger.current as HTMLElement | null)?.focus?.();
    };
    d.addEventListener('close', onClosed);
    return () => d.removeEventListener('close', onClosed);
  }, [onClose]);

  // never leave a modal open behind a route change
  useEffect(() => () => ref.current?.close(), []);

  return (
    <dialog
      ref={ref}
      className={`studio-dialog${wide ? ' rm-dialog-wide' : ''}`}
      aria-label={title}
      onClick={(e) => {
        if (e.target !== ref.current) return;
        const r = ref.current.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) ref.current.close();
      }}
    >
      <div className="dialog-header">
        <span>{title}</span>
        <button type="button" onClick={() => ref.current?.close()} aria-label="Close dialog">
          <Icon name="close" />
        </button>
      </div>
      <div className="rm-dialog-body">{open ? children : null}</div>
    </dialog>
  );
}
