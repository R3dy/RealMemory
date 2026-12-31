import { useId, useState, type ReactNode } from 'react';
import { join, useGlide, useSeen, useWidth } from './motion';
import './viz.css';

export interface CurvePoint {
  x: number;
  y: number;
}

/**
 * A line that draws itself, with the area under it and a glowing head. Point at
 * it, drag along it or use the arrow keys to read a value; `onScrub` tells the
 * page, so a picture next to it can follow.
 */
export function Curve({ points, height = 180, max, xText, yText, label, onScrub, dashedFrom, red, ticks = [], at: held, limit }: { points: CurvePoint[]; height?: number; max?: number; xText: (x: number) => string; yText: (y: number) => ReactNode; label: string; onScrub?: (p: CurvePoint | null) => void; dashedFrom?: number; red?: boolean; ticks?: number[]; at?: number | null; /** A line it should stay above. */ limit?: { y: number; label: string } }) {
  const id = useId();
  const [seenRef, seen] = useSeen<HTMLDivElement>();
  const [widthRef, w] = useWidth<HTMLDivElement>();
  const [own, setAt] = useState<number | null>(null);
  const drawn = useGlide(1, seen && w > 0, 1800);
  const top = 26;
  const foot = 24;
  const h = height - top - foot;
  const x0 = points[0]?.x ?? 0;
  const x1 = points[points.length - 1]?.x ?? 1;
  const y1 = max ?? Math.max(1e-9, ...points.map((p) => p.y));
  const X = (x: number) => ((x - x0) / Math.max(1e-9, x1 - x0)) * w;
  const Y = (y: number) => top + h - (Math.min(y, y1) / y1) * h;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const valueAt = (x: number) => {
    const i = points.findIndex((p) => p.x >= x);
    if (i <= 0) return points[Math.max(0, i === 0 ? 0 : points.length - 1)]?.y ?? 0;
    const [a, b] = [points[i - 1], points[i]];
    return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(1e-9, b.x - a.x);
  };
  const headX = x0 + (x1 - x0) * drawn;
  const pick = (i: number | null) => {
    setAt(i);
    onScrub?.(i === null ? null : points[i]);
  };
  const nearest = (clientX: number, box: DOMRect) => {
    const x = x0 + ((clientX - box.left) / Math.max(1, box.width)) * (x1 - x0);
    return points.reduce((best, p, i) => (Math.abs(p.x - x) < Math.abs(points[best].x - x) ? i : best), 0);
  };
  // The page can move the head itself, for example to play the curve.
  const at = held === undefined || held === null ? own : points.reduce((best, p, i) => (Math.abs(p.x - held) < Math.abs(points[best].x - held) ? i : best), 0);
  const shown = at === null ? null : points[at];
  const split = dashedFrom === undefined ? w : X(dashedFrom);
  return (
    <div
      ref={join(seenRef, widthRef)}
      className={`vz-curve${red ? ' is-red' : ''}`}
      style={{ height }}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={x0}
      aria-valuemax={x1}
      aria-valuenow={shown?.x ?? x0}
      aria-valuetext={shown ? `${xText(shown.x)}: ${String(yText(shown.y))}` : `${xText(x0)}: ${String(yText(points[0]?.y ?? 0))}`}
      onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons > 0) && points.length && pick(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
      onPointerDown={(e) => points.length && pick(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
      onPointerLeave={(e) => e.pointerType === 'mouse' && pick(null)}
      onBlur={() => pick(null)}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (e.key === 'Escape') pick(null);
        if (!by) return;
        e.preventDefault();
        pick(Math.min(points.length - 1, Math.max(0, (at ?? 0) + by)));
      }}
    >
      {w > 0 && points.length > 1 && (
        <svg width={w} height={height} aria-hidden="true">
          <defs>
            <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" className="vz-stop" stopOpacity=".34" />
              <stop offset="1" className="vz-stop" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${id}c`}>
              <rect x="0" y="0" width={drawn * w} height={height} />
            </clipPath>
            <clipPath id={`${id}a`}>
              <rect x="0" y="0" width={split} height={height} />
            </clipPath>
            <clipPath id={`${id}b`}>
              <rect x={split} y="0" width={Math.max(0, w - split)} height={height} />
            </clipPath>
          </defs>
          {[0, 0.5, 1].map((k) => (
            <line key={k} className="vz-grid" x1="0" x2={w} y1={top + h * k} y2={top + h * k} />
          ))}
          {limit && (
            <g className="vz-limit">
              <line x1="0" x2={w} y1={Y(limit.y)} y2={Y(limit.y)} />
              <text x={w} y={Y(limit.y) - 6} textAnchor="end">
                {limit.label}
              </text>
            </g>
          )}
          <g clipPath={`url(#${id}c)`}>
            <path d={`${line}L${w},${top + h}L0,${top + h}Z`} fill={`url(#${id}g)`} />
            <g clipPath={`url(#${id}a)`}>
              <path d={line} className="vz-line" />
            </g>
            <g clipPath={`url(#${id}b)`}>
              <path d={line} className="vz-line is-later" />
            </g>
          </g>
          {drawn < 1 && <circle className="vz-head" cx={X(headX)} cy={Y(valueAt(headX))} r="4" />}
          {shown && (
            <>
              <line className="vz-cross" x1={X(shown.x)} x2={X(shown.x)} y1={top - 6} y2={top + h} />
              <circle className="vz-head" cx={X(shown.x)} cy={Y(shown.y)} r="5" />
            </>
          )}
          {ticks.map((t) => (
            <text key={t} className="vz-axis" x={X(t)} y={height - 5} textAnchor={X(t) < 20 ? 'start' : X(t) > w - 20 ? 'end' : 'middle'}>
              {xText(t)}
            </text>
          ))}
        </svg>
      )}
      <div className="vz-read" style={{ left: shown ? Math.min(w - 8, Math.max(8, X(shown.x))) : 0, transform: shown ? `translateX(${X(shown.x) > w / 2 ? '-100%' : '0'})` : undefined }}>
        {shown ? (
          <>
            <strong>{yText(shown.y)}</strong> {xText(shown.x)}
          </>
        ) : (
          <>
            <strong>{yText(points[0]?.y ?? 0)}</strong> {xText(x0)}
          </>
        )}
      </div>
    </div>
  );
}
