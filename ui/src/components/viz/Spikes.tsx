import { useCallback, useMemo, useRef, useState } from 'react';
import { useCanvas } from './motion';
import './viz.css';

export interface SpikeRow {
  key: string;
  label: string;
  /** ms */
  times: number[];
  red?: boolean;
  /** Shown at the end of the row; the number of spikes when left out. */
  count?: number;
}

const ROW = 30;
const REPLAY_S = 9;

/**
 * A spike raster, the way neuroscientists draw activity: one line per source,
 * one tick per event, time to the right. A beam replays the window over and
 * over and relights each tick at its own moment. It ends now.
 */
export function Spikes({ rows, from, to, fromText, toText = 'Now', describe }: { rows: SpikeRow[]; from: number; to: number; fromText: string; toText?: string; describe: (row: SpikeRow, at: number) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const span = Math.max(1, to - from);
  const data = useMemo(() => rows.map((r) => ({ red: !!r.red, at: r.times.filter((t) => t >= from && t <= to).map((t) => (t - from) / span) })), [rows, from, to, span]);

  const draw = useCallback(
    (g: CanvasRenderingContext2D, w: number, h: number, t: number) => {
      const intro = Math.min(1, t / 1.6);
      const beam = t > 1e3 ? 2 : t < 1.6 ? intro : ((t - 1.6) % REPLAY_S) / (REPLAY_S - 1.2);
      data.forEach((r, i) => {
        const y = i * ROW + ROW / 2;
        g.fillStyle = 'rgba(205,215,220,.09)';
        g.fillRect(0, y + 9, w, 1);
        for (const at of r.at) {
          if (at > intro) continue;
          const since = beam - at;
          const lit = since >= 0 && since < 0.16 ? Math.exp(-since * 26) : 0;
          const x = 1 + at * (w - 4);
          const up = 7 + lit * 5;
          if (lit > 0.03) {
            g.globalAlpha = lit * 0.5;
            g.fillStyle = r.red ? '#fa2f4c' : '#dce8f8';
            g.fillRect(x - 3, y - up, 8, up + 9);
          }
          g.globalAlpha = 0.5 + 0.5 * lit;
          g.fillStyle = r.red ? '#fa2f4c' : lit > 0.4 ? '#ffffff' : '#cdd7dc';
          g.fillRect(x, y - up, 2, up + 9);
        }
        g.globalAlpha = 1;
      });
      if (beam <= 1) {
        const x = beam * w;
        const shade = g.createLinearGradient(x - 60, 0, x, 0);
        shade.addColorStop(0, 'rgba(205,215,220,0)');
        shade.addColorStop(1, 'rgba(205,215,220,.13)');
        g.fillStyle = shade;
        g.fillRect(x - 60, 0, 60, h);
        g.fillStyle = 'rgba(244,242,238,.5)';
        g.fillRect(x, 0, 1, h);
      }
    },
    [data],
  );
  const canvas = useCanvas(draw);

  const point = (e: React.PointerEvent) => {
    const b = box.current?.getBoundingClientRect();
    if (!b) return;
    const i = Math.floor((e.clientY - b.top) / ROW);
    const row = rows[i];
    if (!row) return setTip(null);
    const x = e.clientX - b.left;
    let best: number | null = null;
    for (const at of row.times) {
      const px = ((at - from) / span) * b.width;
      if (at >= from && at <= to && Math.abs(px - x) < 14 && (best === null || Math.abs(px - x) < Math.abs(((best - from) / span) * b.width - x))) best = at;
    }
    setTip(best === null ? null : { x: Math.min(b.width - 90, Math.max(90, ((best - from) / span) * b.width)), y: i * ROW, text: describe(row, best) });
  };

  return (
    <div className="vz-spikes">
      <ul className="vz-spike-names">
        {rows.map((r) => (
          <li key={r.key} style={{ height: ROW }}>
            {r.label}
          </li>
        ))}
      </ul>
      <div ref={box} className="vz-spike-box" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setTip(null)}>
        <canvas ref={canvas} style={{ height: rows.length * ROW }} aria-hidden="true" />
        {tip && (
          <div className="vz-tip" style={{ left: tip.x, top: tip.y }}>
            {tip.text}
          </div>
        )}
        <div className="vz-ends">
          <span>{fromText}</span>
          <span>{toText}</span>
        </div>
      </div>
      <ul className="vz-spike-counts">
        {rows.map((r) => (
          <li key={r.key} style={{ height: ROW }}>
            {(r.count ?? r.times.length).toLocaleString()}
          </li>
        ))}
      </ul>
    </div>
  );
}
