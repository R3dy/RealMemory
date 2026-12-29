import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack } from 'lucide-react';
import type { Memory } from '@/lib/data';
import { formatDate } from '@/lib/memory-model';

const DAY = 86_400_000;
/** The start of that day where the reader is, so the dates on the track are theirs. */
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/**
 * Replay how the memory grew: a histogram of memories learned per day with a
 * draggable playhead. The field hides anything learned after the playhead.
 *
 * `variant="bar"` is the compact strip used on wider screens. `variant="panel"`
 * is the phone's replay mode: a large date readout, a tall scrubber with its
 * date range, big play and restart controls, and Done to return to today.
 */
export default function FieldTimeline({
  memories,
  playhead,
  onPlayhead,
  className,
  variant = 'bar',
  autoPlay = false,
  onDone,
}: {
  memories: Memory[];
  playhead: number | null;
  onPlayhead: (t: number | null) => void;
  className?: string;
  variant?: 'bar' | 'panel';
  /** Start playing as soon as it mounts (entering replay mode). */
  autoPlay?: boolean;
  /** Panel only: leave replay mode. */
  onDone?: () => void;
}) {
  const [now] = useState(() => Date.now());
  const { start, bins, max } = useMemo(() => {
    const times = memories.map((m) => new Date(m.createdAt).getTime());
    const first = times.length ? Math.min(...times) : now - 30 * DAY;
    // at least two weeks of track, ending today
    const start = Math.min(midnight(first), midnight(now) - 13 * DAY);
    const days = Math.ceil((now - start) / DAY) + 1;
    const bins = new Array(days).fill(0) as number[];
    for (const t of times) bins[Math.min(days - 1, Math.floor((t - start) / DAY))]++;
    return { start, bins, max: Math.max(1, ...bins) };
  }, [memories, now]);
  const end = start + bins.length * DAY;
  const [playing, setPlaying] = useState(autoPlay);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  const t = playhead ?? now;
  const frac = Math.min(1, Math.max(0, (t - start) / (end - start)));
  const shown = memories.filter((m) => new Date(m.createdAt).getTime() <= t).length;

  useEffect(() => {
    if (!playing) return;
    const total = 7000;
    let from = playhead ?? start;
    if (from >= now - DAY) from = start;
    const t0 = performance.now();
    const step = (ts: number) => {
      const k = Math.min(1, (ts - t0) / (total * (1 - (from - start) / (end - start)) || 1));
      const cur = from + (now - from) * k;
      if (k >= 1) {
        onPlayhead(null);
        setPlaying(false);
        return;
      }
      onPlayhead(cur);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const seek = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const k = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const v = start + k * (end - start);
    onPlayhead(v >= now - DAY / 2 ? null : v);
  };

  const track = (tall: boolean) => (
    <div
      ref={trackRef}
      className={`relative cursor-ew-resize touch-none ${tall ? 'h-14' : 'h-8'}`}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        setPlaying(false);
        seek(e.clientX);
      }}
      onPointerMove={(e) => e.buttons && seek(e.clientX)}
      onKeyDown={(e) => {
        const stepMs = (end - start) / 50;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          setPlaying(false);
          const v = Math.min(now, Math.max(start, t + (e.key === 'ArrowRight' ? stepMs : -stepMs)));
          onPlayhead(v >= now - DAY / 2 ? null : v);
        }
      }}
      tabIndex={0}
      role="slider"
      aria-label="Timeline"
      aria-valuetext={formatDate(t)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(frac * 100)}
    >
      <div className="absolute inset-0 flex items-end gap-px">
        {bins.map((n, i) => {
          const past = start + (i + 1) * DAY <= t + DAY;
          return (
            <span
              key={i}
              className="flex-1 rounded-t-[1px]"
              style={{
                height: `${8 + (n / max) * 92}%`,
                background: n === 0 ? 'rgba(205,215,220,0.08)' : past ? 'rgba(205,215,220,0.55)' : 'rgba(205,215,220,0.14)',
              }}
            />
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-y-[-4px] w-[2px] bg-red shadow-[0_0_12px_rgba(250,47,76,0.8)]" style={{ left: `calc(${frac * 100}% - 1px)` }}>
        <span className={`absolute left-1/2 -translate-x-1/2 rotate-45 bg-red ${tall ? '-top-[5px] h-3 w-3' : '-top-[3px] h-2 w-2'}`} />
      </div>
    </div>
  );

  if (variant === 'panel') {
    return (
      <section className={`rm-glass flex flex-col gap-3 px-4 pb-[calc(14px+env(safe-area-inset-bottom))] pt-4 ${className ?? ''}`} aria-label="Replay growth">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="rm-display text-[24px] leading-none text-hi">{playhead === null && !playing ? 'Today' : formatDate(t)}</p>
            <p className="mt-1.5 text-[14px] text-dim">
              <span className="text-steel">{shown}</span> of {memories.length} memories learned
            </p>
          </div>
          <button type="button" onClick={() => { setPlaying(false); onPlayhead(null); onDone?.(); }} className="rm-btn h-11 shrink-0 px-4 text-[15px]">
            Done
          </button>
        </div>
        <div>
          {track(true)}
          <div className="rm-mono mt-1.5 flex justify-between text-[11px] uppercase tracking-[0.1em] text-faint">
            <span>{formatDate(start)}</span>
            <span>Today</span>
          </div>
        </div>
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => { setPlaying(false); onPlayhead(start); }}
            className="rm-touch-btn"
            aria-label="Back to the first day"
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="grid h-14 w-14 place-items-center rounded-full bg-red text-[#131A20] shadow-[0_6px_24px_rgba(216,43,67,0.4)]"
            aria-label={playing ? 'Pause replay' : 'Play replay'}
          >
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" className="ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => { setPlaying(false); onPlayhead(null); }}
            className="rm-touch-btn"
            aria-label="Jump to today"
          >
            <RotateCcw size={17} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className={`rm-glass flex items-center gap-3 px-3 py-2.5 sm:gap-4 sm:px-4 ${className ?? ''}`}>
      <button
        type="button"
        onClick={() => setPlaying((p) => !p)}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-red text-white shadow-[0_4px_20px_rgba(216,43,67,0.35)] transition-transform hover:scale-105"
        aria-label={playing ? 'Pause replay' : 'Replay how memory grew'}
      >
        {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <span className="truncate text-[12.5px] text-steel">
            {playhead === null ? (
              <>
                Replay how it grew <span className="text-faint">· {bins.length} days</span>
              </>
            ) : (
              <>
                <span className="rm-mono text-hi">{formatDate(t)}</span>
                <span className="text-faint"> · {shown} memories learned so far</span>
              </>
            )}
          </span>
          {playhead !== null && !playing && (
            <button type="button" onClick={() => onPlayhead(null)} className="rm-mono flex shrink-0 items-center gap-1 text-[10.5px] uppercase tracking-[0.12em] text-faint hover:text-hi">
              <RotateCcw size={11} /> Today
            </button>
          )}
        </div>
        {track(false)}
      </div>
    </div>
  );
}
