import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useCanvas } from '@/components/viz/motion';
import type { Memory } from '@/lib/data';
import { formatDate } from '@/lib/memory-model';
import { timeSteps } from '@/lib/memory-timeline';
import { useUiStore } from '@/lib/ui-store';

const WHOLE_MS = 9000;

/**
 * Replays how the memory grew. Every bar is what was saved in that stretch of
 * time and is still in use; the red line is the moment the map shows. Drag it,
 * or press play.
 */
export default function Growth({
  memories: all,
  playhead,
  onPlayhead,
  autoPlay = false,
  onDone,
}: {
  memories: Memory[];
  playhead: number | null;
  onPlayhead: (t: number | null) => void;
  autoPlay?: boolean;
  /** Phones: leaves the replay. */
  onDone?: () => void;
}) {
  const { reducedMotion } = useUiStore();
  const [now] = useState(() => Date.now());
  const memories = useMemo(() => all.filter((m) => m.status === 'active'), [all]);
  const steps = useMemo(() => timeSteps(memories, 56, now), [memories, now]);
  const start = steps.length ? steps[0].end - (now - steps[0].end) / Math.max(1, steps.length - 1) : now - 1;
  const max = Math.max(1, ...steps.map((s) => s.saved));
  const [playing, setPlaying] = useState(autoPlay);
  const track = useRef<HTMLDivElement>(null);
  const t = playhead ?? now;
  const share = Math.min(1, Math.max(0, (t - start) / (now - start)));
  const known = useMemo(() => memories.filter((m) => Date.parse(m.createdAt) <= t).length, [memories, t]);

  const at = useRef(share);
  useEffect(() => {
    at.current = share;
  }, [share]);

  useEffect(() => {
    if (!playing) return;
    const from = at.current >= 0.995 ? 0 : at.current;
    const began = performance.now();
    let raf = requestAnimationFrame(function run(ms) {
      const k = from + Math.max(0, ms - began) / WHOLE_MS;
      if (k >= 1) {
        setPlaying(false);
        onPlayhead(null);
        return;
      }
      onPlayhead(start + k * (now - start));
      raf = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, start, now, onPlayhead]);

  const draw = useCallback(
    (g: CanvasRenderingContext2D, w: number, h: number, s: number) => {
      const step = w / Math.max(1, steps.length);
      const x = at.current * w;
      steps.forEach((b, i) => {
        const up = Math.min(1, Math.max(0, (s - i * 0.012) / 0.7));
        const tall = b.saved ? Math.max(3, (b.saved / max) * (h - 12)) * (1 - (1 - up) ** 3) : 2;
        const left = i * step + 1;
        const past = left + step / 2 <= x;
        const close = Math.max(0, 1 - Math.abs(left + step / 2 - x) / 46);
        g.globalAlpha = b.saved ? (past ? 0.95 : 0.24) : 0.16;
        const fill = g.createLinearGradient(0, h - tall, 0, h);
        fill.addColorStop(0, past && close > 0.05 ? `rgb(${220 + 35 * close},${232 - 90 * close},${248 - 90 * close})` : '#dce8f8');
        fill.addColorStop(1, '#4b5a68');
        g.fillStyle = b.saved ? fill : '#cdd7dc';
        g.beginPath();
        g.roundRect(left, h - tall, Math.max(1.5, step - 2), tall, [Math.min(4, step / 3), Math.min(4, step / 3), 0, 0]);
        g.fill();
      });
      g.globalAlpha = 1;
      const beam = g.createLinearGradient(0, 0, 0, h);
      beam.addColorStop(0, '#ff5a72');
      beam.addColorStop(1, 'rgba(250,47,76,.25)');
      g.fillStyle = beam;
      g.fillRect(Math.min(w - 2, Math.max(0, x - 1)), 6, 2, h - 6);
      const px = Math.min(w - 5, Math.max(5, x));
      const halo = g.createRadialGradient(px, 6, 0, px, 6, 18);
      halo.addColorStop(0, `rgba(250,47,76,${0.6 + (s < 1e3 ? 0.25 * Math.sin(s * 3) : 0)})`);
      halo.addColorStop(1, 'rgba(250,47,76,0)');
      g.fillStyle = halo;
      g.fillRect(px - 18, -12, 36, 36);
      g.fillStyle = '#ff5a72';
      g.beginPath();
      g.arc(px, 6, 5, 0, 7);
      g.fill();
    },
    // It reads the moment every frame. Without motion there are no frames, so each new moment draws it once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [steps, max, reducedMotion ? share : 0],
  );
  const canvas = useCanvas(draw);

  const seek = (x: number) => {
    const b = track.current?.getBoundingClientRect();
    if (!b) return;
    const k = Math.min(1, Math.max(0, (x - b.left) / b.width));
    onPlayhead(k > 0.99 ? null : start + k * (now - start));
  };
  const nudge = (k: number) => {
    const next = Math.min(1, Math.max(0, share + k));
    setPlaying(false);
    onPlayhead(next > 0.99 ? null : start + next * (now - start));
  };

  return (
    <section className={`gr${onDone ? ' is-panel' : ''}`} aria-label="How the memory grew">
      <button type="button" className="gr-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause the replay' : 'Replay how the memory grew'}>
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <p className="gr-read">
        <strong>{playhead === null ? 'Today' : formatDate(t)}</strong>
        <span>
          {onDone ? 'Drag to any day' : `${known.toLocaleString()} ${known === 1 ? 'memory' : 'memories'}${playhead === null ? '' : ' by then'}`}
        </span>
      </p>
      <div
        ref={track}
        className="gr-track"
        role="slider"
        tabIndex={0}
        aria-label="Moment shown"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        aria-valuetext={`${playhead === null ? 'Today' : formatDate(t)}, ${known} memories`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setPlaying(false);
          seek(e.clientX);
        }}
        onPointerMove={(e) => e.buttons > 0 && seek(e.clientX)}
        onKeyDown={(e) => {
          const k = { ArrowLeft: -0.02, ArrowRight: 0.02, Home: -1, End: 1 }[e.key];
          if (k === undefined) return;
          e.preventDefault();
          nudge(k);
        }}
      >
        <canvas ref={canvas} aria-hidden="true" />
      </div>
      <p className="gr-ends">
        <span>{formatDate(start)}</span>
        <span>Today</span>
      </p>
      {onDone && (
        <button type="button" className="ui-btn ui-btn-secondary gr-done" onClick={onDone}>
          Done
        </button>
      )}
    </section>
  );
}
