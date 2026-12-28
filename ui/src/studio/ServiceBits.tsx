import { useState, type ReactNode } from 'react';
import Icon from './Icon';
import { isLive } from './api';
import { useUiStore } from '@/lib/ui-store';

/** A code or config block with a copy button. Never wraps lines. */
export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="svc-code">
      <div className="svc-code-bar">
        <span>{label ?? ''}</span>
        <button type="button" onClick={copy} aria-label="Copy to clipboard">
          <Icon name={copied ? 'check' : 'records'} />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

/** A titled panel. */
export function Panel({ title, sub, actions, children, id }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="svc-panel" aria-labelledby={id}>
      <div className="svc-panel-head">
        <div>
          <h2 id={id}>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {actions && <div className="svc-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Inline message: info, ok, warn or error. */
export function Notice({ kind = 'info', children }: { kind?: 'info' | 'ok' | 'warn' | 'error'; children: ReactNode }) {
  return (
    <div className={`svc-notice svc-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={kind === 'ok' ? 'check' : kind === 'info' ? 'diamond' : 'warning'} />
      <div>{children}</div>
    </div>
  );
}

/** Label + control. */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="svc-field">
      <span className="svc-label">{label}</span>
      {children}
      {hint && <span className="svc-hint">{hint}</span>}
    </label>
  );
}

/** Shown on service pages when the app is not served by a running RealMemory (demo or imported file). */
export function NeedsService({ children }: { children: ReactNode }) {
  const { dataVersion } = useUiStore(); // re-render once the data source has been detected
  void dataVersion;
  if (isLive()) return <>{children}</>;
  return (
    <div className="svc-page">
      <Notice kind="info">
        This page manages a running RealMemory service. Start it with <code>realmemory start</code> and open <code>http://127.0.0.1:9333</code>.
      </Notice>
    </div>
  );
}

/** Page heading in the studio style. */
export function Heading({ overline, title, actions }: { overline: string; title: string; actions?: ReactNode }) {
  return (
    <div className="view-heading">
      <div>
        <p className="overline">{overline}</p>
        <h1>
          {title}
          <span>.</span>
        </h1>
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </div>
  );
}
