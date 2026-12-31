/**
 * Shared building blocks for the RealMemory app: page headers, cards, form
 * fields, buttons with busy states, switches, choice cards, status badges,
 * notices, copyable code with the machine it runs on, disclosures, dialogs
 * and an action hook for pending / success / failure feedback. Styles live in
 * ui.css. Every setup and service screen is built from these.
 */
import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { ActionState } from './use-action';
import { Link } from 'react-router';
import Icon from './Icon';
import { isLive } from './api';
import { isBooting } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';

export type Tone = 'ok' | 'warn' | 'error' | 'info' | 'pending';

/** Page title block: optional back link, eyebrow, title, one-line description, actions. */
export function PageHeader({ title, eyebrow, lede, actions, back }: { title: string; eyebrow?: string; lede?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <header className="ui-page-head">
      <div>
        {back && (
          <Link className="ui-back" to={back.to}>
            <Icon name="chevron" /> {back.label}
          </Link>
        )}
        {eyebrow && <p className="ui-eyebrow">{eyebrow}</p>}
        <h1>
          {title}
          <span className="ui-dot">.</span>
        </h1>
        {lede && <p className="ui-lede">{lede}</p>}
      </div>
      {actions && <div className="ui-page-actions">{actions}</div>}
    </header>
  );
}

/** A surface with an optional heading, description and actions. */
export function Card({ title, description, actions, children, id, hero, level = 2, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; id?: string; hero?: boolean; level?: 2 | 3; className?: string }) {
  const headingId = useId();
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <section id={id} className={`ui-card${hero ? ' ui-card-hero' : ''}${className ? ` ${className}` : ''}`} aria-labelledby={title ? headingId : undefined}>
      {(title || actions) && (
        <div className="ui-card-head">
          <div>
            {title && <H id={headingId}>{title}</H>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="ui-card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid';

/** Button with variants and a busy state that keeps its width and announces itself. */
export function Button({ variant = 'secondary', size, busy, icon, iconEnd, children, className, block, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'lg'; busy?: boolean; icon?: string; iconEnd?: string; block?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      aria-busy={busy || undefined}
      disabled={rest.disabled || busy}
      className={`ui-btn ui-btn-${variant}${size ? ` ui-btn-${size}` : ''}${block ? ' ui-btn-block' : ''}${className ? ` ${className}` : ''}`}
    >
      {busy ? <span className="ui-spinner" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children}
      {iconEnd && !busy && <Icon name={iconEnd} />}
    </button>
  );
}

/** Router link styled as a button. */
export function ButtonLink({ to, variant = 'secondary', size, icon, children, block }: { to: string; variant?: Variant; size?: 'sm' | 'lg'; icon?: string; children: ReactNode; block?: boolean }) {
  return (
    <Link to={to} className={`ui-btn ui-btn-${variant}${size ? ` ui-btn-${size}` : ''}${block ? ' ui-btn-block' : ''}`}>
      {icon && <Icon name={icon} />}
      {children}
    </Link>
  );
}

/** Label, control, hint and error. Pass `htmlFor` when the child is not the only control. */
export function Field({ label, hint, error, children, optional, htmlFor }: { label: string; hint?: ReactNode; error?: ReactNode; children: ReactNode; optional?: boolean; htmlFor?: string }) {
  const auto = useId();
  // A single form control child gets the label, hint and error wired to it, so
  // screen readers announce "Model" (not the hint) as its name.
  const single = !htmlFor && isValidElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>(children) ? children : null;
  const controlId = htmlFor ?? (single ? single.props.id ?? `${auto}-c` : undefined);
  const noteId = error || hint ? `${auto}-n` : undefined;
  const control = single
    ? cloneElement(single, { id: controlId, 'aria-describedby': [single.props['aria-describedby'], noteId].filter(Boolean).join(' ') || undefined, 'aria-invalid': error ? true : single.props['aria-invalid'] })
    : children;
  return (
    <div className="ui-field">
      <label className="ui-label" htmlFor={controlId}>
        {label}
        {optional && <em>Optional</em>}
      </label>
      {control}
      {error ? <span className="ui-error-text" id={noteId}>{error}</span> : hint ? <span className="ui-hint" id={noteId}>{hint}</span> : null}
    </div>
  );
}

/** On/off switch (role="switch") with a title and description. */
export function Switch({ checked, onChange, label, description, disabled, busy }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: ReactNode; disabled?: boolean; busy?: boolean }) {
  const id = useId();
  return (
    <div className="ui-switch-row">
      <div>
        <strong id={`${id}-l`}>{label}</strong>
        {description && <span className="ui-hint" id={`${id}-d`}>{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        className="ui-switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={description ? `${id}-d` : undefined}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}

/** Radio cards. Native radios, so arrow keys move the selection. */
export function Choices<T extends string>({ name, value, onChange, options, columns, legend }: { name: string; value: T; onChange: (v: T) => void; options: Array<{ value: T; title: string; description?: ReactNode; mark?: ReactNode }>; columns?: 2; legend: string }) {
  return (
    <fieldset className={`ui-choices${columns === 2 ? ' ui-choices-2' : ''}`}>
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="ui-choice">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.mark && <span className="ui-choice-mark">{o.mark}</span>}
          <div>
            <strong>{o.title}</strong>
            {o.description && <span className="ui-choice-desc">{o.description}</span>}
          </div>
          <span className="ui-choice-check" aria-hidden="true">
            {value === o.value && <Icon name="check" />}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Compact segmented radio group. */
export function Segmented<T extends string>({ name, value, onChange, options, label }: { name: string; value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div className="ui-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

/** Small status dot. */
export function Dot({ tone }: { tone: Tone | 'idle' }) {
  return <span className={`ui-dot-status ${tone}`} aria-hidden="true" />;
}

/** Pill-shaped status. */
export function Badge({ tone, children }: { tone?: Tone | 'accent'; children: ReactNode }) {
  return <span className={`ui-badge${tone ? ` ${tone}` : ''}`}>{children}</span>;
}

const NOTICE_ICON: Record<Tone, string> = { ok: 'check', warn: 'warning', error: 'warning', info: 'info', pending: 'info' };

/** Inline message with an optional title and actions. */
export function Notice({ tone = 'info', title, children, action }: { tone?: Tone; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`ui-notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={NOTICE_ICON[tone]} />
      <div>
        {title && <span className="ui-notice-title">{title}</span>}
        {children}
        {action && <div className="ui-notice-action">{action}</div>}
      </div>
    </div>
  );
}

/** Copyable command or config. Lines never wrap; the block scrolls sideways inside itself. */
export function CodeBlock({ code, label, machine, copyLabel = 'Copy' }: { code: string; label?: ReactNode; machine?: string; copyLabel?: string }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
    window.setTimeout(() => setCopied('idle'), 1800);
  };
  return (
    <div className="ui-code">
      <div className="ui-code-bar">
        {machine && (
          <span className="ui-machine" title={`Run this on ${machine}`}>
            <Icon name="terminal" /> {machine}
          </span>
        )}
        {label && <span className="ui-code-label">{label}</span>}
        <button type="button" className={`ui-copy${copied === 'ok' ? ' copied' : ''}`} onClick={() => void copy()} aria-label={copied === 'ok' ? 'Copied' : `${copyLabel} to clipboard`}>
          <Icon name={copied === 'ok' ? 'check' : 'copy'} />
          {copied === 'ok' ? 'Copied' : copied === 'fail' ? 'Select and copy' : copyLabel}
        </button>
      </div>
      <pre tabIndex={0} aria-label="Code">{code}</pre>
      <span className="sr-only" aria-live="polite">{copied === 'ok' ? 'Copied to clipboard' : ''}</span>
    </div>
  );
}

/** Collapsible section for IDs, paths and troubleshooting. */
export function Details({ summary, children, icon, plain, defaultOpen }: { summary: ReactNode; children: ReactNode; icon?: string; plain?: boolean; defaultOpen?: boolean }) {
  return (
    <details className={`ui-details${plain ? ' ui-details-plain' : ''}`} open={defaultOpen}>
      <summary>
        {icon && <Icon name={icon} />}
        <span>{summary}</span>
        <Icon name="chevron" className="ui-chev" />
      </summary>
      <div className="ui-details-body">{children}</div>
    </details>
  );
}

/** Definition list of label/value pairs. */
export function KeyValues({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="ui-kv">
      {items.map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Live status text beside an action (pending, saved, failed). */
export function InlineStatus({ state, text }: { state: ActionState; text?: string | null }) {
  return (
    <span className={`ui-inline-status ${state === 'success' ? 'ok' : state === 'error' ? 'error' : state === 'warn' ? 'warn' : ''}`} role="status" aria-live="polite">
      {state === 'pending' && <span className="ui-spinner" aria-hidden="true" />}
      {state === 'success' && <Icon name="check" />}
      {(state === 'error' || state === 'warn') && <Icon name="warning" />}
      {state !== 'idle' && text}
    </span>
  );
}

/** Modal confirmation on a native <dialog>: focus is trapped, Escape cancels. */
export function ConfirmDialog({ open, title, children, confirmLabel, onConfirm, onCancel, danger, busy }: { open: boolean; title: string; children: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; danger?: boolean; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const trigger = useRef<Element | null>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      trigger.current = document.activeElement;
      d.showModal();
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && d.open) {
      d.close();
      (trigger.current as HTMLElement | null)?.focus?.();
    }
  }, [open]);
  useEffect(() => () => ref.current?.close(), []);
  return (
    <dialog
      ref={ref}
      className="ui-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <div className="ui-dialog-body">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
      <div className="ui-dialog-foot">
        <Button variant="ghost" onClick={onCancel} disabled={busy} data-autofocus>
          Cancel
        </Button>
        <Button variant={danger ? 'danger-solid' : 'primary'} onClick={onConfirm} busy={busy}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}

/** Centered empty state with an icon, a title, one line and actions. */
export function EmptyState({ icon, title, children, actions }: { icon: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ui-empty">
      <span className="ui-empty-icon">
        <Icon name={icon} />
      </span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {actions && <div className="ui-row">{actions}</div>}
    </div>
  );
}

/** Loading placeholder bars. */
export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="ui-stack-sm" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="ui-skeleton" style={{ height: i === 0 ? 22 : 14, width: i === 0 ? '40%' : `${88 - i * 12}%` }} />
      ))}
    </div>
  );
}

/** Shown on service pages when the app is not served by a running RealMemory (demo or imported file). */
export function NeedsService({ children, title }: { children: ReactNode; title: string }) {
  const { dataVersion } = useUiStore(); // re-render once the data source has been detected
  void dataVersion;
  if (isLive()) return <>{children}</>;
  if (isBooting()) {
    return (
      <div className="ui-page ui-narrow" aria-busy="true">
        <PageHeader title={title} />
        <Card>
          <InlineStatus state="pending" text="Connecting to RealMemory…" />
          <Skeleton />
        </Card>
      </div>
    );
  }
  return (
    <div className="ui-page ui-narrow">
      <PageHeader title={title} />
      <Card>
        <EmptyState icon="server" title="This needs the RealMemory service">
          You are looking at demo data. Start RealMemory on your computer, then open the app it serves.
        </EmptyState>
        <CodeBlock code={'realmemory start\nrealmemory open'} label="Start the service and open the app" />
      </Card>
    </div>
  );
}

/** Lessons quote commands in backticks. */
export function inCode(text: string) {
  return text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
}
