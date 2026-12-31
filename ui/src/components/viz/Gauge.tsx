import type { ReactNode } from 'react';
import { useGlide, useSeen } from './motion';
import './viz.css';

const TICKS = 48;
/** Open at the bottom. */
const SWEEP = 270;

/** The ticks get hotter as the dial fills: [start, end] in RGB. */
const RAMP = { gold: [[168, 96, 22], [255, 200, 92]], red: [[150, 28, 52], [255, 62, 88]] } as const;
const heat = (red: boolean | undefined, k: number) => {
  const [a, b] = RAMP[red ? 'red' : 'gold'];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join()})`;
};

/** A number that counts to its value when it comes into view and glides when it changes. */
export function Count({ value, digits = 0, suffix = '' }: { value: number; digits?: number; suffix?: string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const at = useGlide(value, seen);
  const text = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + suffix;
  return (
    <span ref={ref} className="vz-count">
      <span aria-hidden="true">{text(at)}</span>
      <span className="sr-only">{text(value)}</span>
    </span>
  );
}

/**
 * A dial of ticks that fills to `value` of `max`. `null` leaves it empty: there
 * is nothing to measure yet.
 */
export function Gauge({ value, max = 1, label, note, children, red, size }: { value: number | null; max?: number; label: ReactNode; note?: ReactNode; children?: ReactNode; red?: boolean; size?: 'sm' | 'lg' }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const share = value === null || max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  const at = useGlide(share, seen, 1500);
  const lit = at * TICKS;
  const head = Math.min(TICKS - 1, Math.max(0, Math.ceil(lit) - 1));
  return (
    <div ref={ref} className={`vz-gauge${red ? ' is-red' : ''}${size ? ` is-${size}` : ''}${value === null ? ' is-none' : ''}`}>
      <div className="vz-dial">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          {Array.from({ length: TICKS }, (_, i) => {
            const a = ((-SWEEP / 2 + (i / (TICKS - 1)) * SWEEP - 90) * Math.PI) / 180;
            const on = Math.min(1, Math.max(0, lit - i));
            const tip = share > 0 && i === head;
            const r0 = tip ? 43 : 46;
            return <line key={i} x1={60 + Math.cos(a) * r0} y1={60 + Math.sin(a) * r0} x2={60 + Math.cos(a) * 56} y2={60 + Math.sin(a) * 56} className={tip ? 'tip' : undefined} style={on ? { stroke: heat(red, i / TICKS), opacity: tip ? 1 : 0.2 + 0.8 * on } : undefined} />;
          })}
        </svg>
        <div className="vz-dial-in">{children}</div>
      </div>
      <div className="vz-gauge-text">
        <strong>{label}</strong>
        {note && <span>{note}</span>}
      </div>
    </div>
  );
}

/** A small ring for a row: how full, at a glance. The number belongs next to it. */
export function Ring({ share, red, color, size = 26 }: { share: number; red?: boolean; color?: string; size?: number }) {
  const [ref, seen] = useSeen<SVGSVGElement>();
  const at = useGlide(Math.min(1, Math.max(0, share)), seen, 900);
  const c = 2 * Math.PI * 10;
  return (
    <svg ref={ref} className={`vz-ring${red ? ' is-red' : ''}`} viewBox="0 0 26 26" width={size} height={size} style={color && !red ? { color } : undefined} aria-hidden="true">
      <circle cx="13" cy="13" r="10" />
      <circle cx="13" cy="13" r="10" className="on" strokeDasharray={`${at * c} ${c}`} transform="rotate(-90 13 13)" />
      <circle cx="13" cy="13" r={1.6 + 3 * at} className="heart" />
    </svg>
  );
}

/** A bar that fills. For a share of a known whole. */
export function Fill({ share, red, color }: { share: number; red?: boolean; color?: string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  return (
    <span ref={ref} className={`vz-fill${red ? ' is-red' : ''}`} aria-hidden="true">
      <i style={{ transform: `scaleX(${seen ? Math.min(1, Math.max(0, share)) : 0})`, background: red ? undefined : color }} />
    </span>
  );
}
