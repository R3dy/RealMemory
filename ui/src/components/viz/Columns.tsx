import { useSeen } from './motion';
import './viz.css';

export interface Column {
  key: string;
  label: string;
  value: number;
  /** Full sentence for the tooltip and screen readers. */
  text: string;
  red?: boolean;
  dim?: boolean;
}

/** Bars that rise one after the other. With `onPick` each one is a button. */
export function Columns({ items, height = 120, onPick, picked, labels = 'all' }: { items: Column[]; height?: number; onPick?: (key: string) => void; picked?: string | null; labels?: 'all' | 'ends' | 'none' }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const top = Math.max(1, ...items.map((i) => i.value));
  return (
    <div ref={ref} className={`vz-cols${seen ? ' is-in' : ''}${picked ? ' has-pick' : ''}`} style={{ '--n': items.length } as React.CSSProperties}>
      <div className="vz-cols-bars" style={{ height }}>
        {items.map((c, i) => {
          const bar = <i style={{ height: `${c.value ? Math.max(3, (c.value / top) * 100) : 0}%`, transitionDelay: `${Math.min(700, i * (700 / items.length))}ms` }} />;
          const cls = `vz-col${c.red ? ' is-red' : ''}${c.dim ? ' is-dim' : ''}${picked === c.key ? ' is-picked' : ''}`;
          return onPick ? (
            <button key={c.key} type="button" className={cls} title={c.text} aria-label={c.text} aria-pressed={picked === c.key} onClick={() => onPick(c.key)}>
              {bar}
            </button>
          ) : (
            <span key={c.key} className={cls} title={c.text} role="img" aria-label={c.text}>
              {bar}
            </span>
          );
        })}
      </div>
      {labels !== 'none' && (
        <div className={`vz-cols-labels is-${labels}`} aria-hidden="true">
          {(labels === 'ends' ? [items[0], items[items.length - 1]] : items).map((c, i) => c && <span key={`${c.key}${i}`}>{c.label}</span>)}
        </div>
      )}
    </div>
  );
}
