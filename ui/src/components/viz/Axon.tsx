import { useCallback, useRef, type ReactNode } from 'react';
import { along, type Point } from '@/lib/nerve-cell';
import { useCanvas } from './motion';
import './viz.css';

/** How far the connection is: still being built, built but silent, heard, in use. */
export type AxonState = 'growing' | 'waiting' | 'linked' | 'firing';

/** Seconds an impulse takes from one end to the other. */
const RUN = 1.5;
const EVERY: Record<AxonState, number> = { growing: 2.6, waiting: 2.2, linked: 1.5, firing: 0.55 };

/**
 * A nerve fibre between two things, one sheath per step of the setup. Finished
 * steps light up and impulses run as far as the fibre has grown. While nothing
 * answers they stop at the gap on the right; once the other side is really
 * there, they cross it.
 */
export function Axon({ steps, done, state, from, to, fromLabel, toLabel }: { steps: number; done: number; state: AxonState; from: ReactNode; to: ReactNode; fromLabel: ReactNode; toLabel: ReactNode }) {
  const grown = useRef(0);
  const joined = useRef(0);
  const last = useRef(0);

  const draw = useCallback(
    (g: CanvasRenderingContext2D, w: number, h: number, t: number) => {
      const dt = Math.min(0.05, Math.max(0, t - last.current));
      last.current = t;
      const open = state === 'linked' || state === 'firing';
      const ease = (now: number, goal: number, rate: number) => (t > 1e3 ? goal : now + (goal - now) * (1 - Math.exp(-rate * dt)));
      grown.current = ease(grown.current, done / steps, 2.6);
      joined.current = ease(joined.current, open ? 1 : 0, 3);
      const gap = 16 - 11 * joined.current;
      const end = w - 26 - gap;
      const mid = h / 2;
      const line: Point[] = Array.from({ length: 41 }, (_, i) => {
        const k = i / 40;
        return [4 + (end - 4) * k, mid + Math.sin(k * Math.PI * 2.2 + 0.4) * h * 0.13 * Math.sin(k * Math.PI)];
      });
      g.lineCap = 'round';
      g.lineJoin = 'round';

      const part = (a: number, b: number, width: number, colour: string) => {
        if (b <= a) return;
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        const n = Math.max(2, Math.ceil((b - a) * 40));
        for (let i = 0; i <= n; i++) {
          const [x, y] = along(line, a + ((b - a) * i) / n);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.stroke();
      };

      part(0, 1, 1.4, 'rgba(205,215,220,.32)');
      const space = 11 / Math.max(1, end);
      for (let i = 0; i < steps; i++) {
        const a = i / steps + space;
        const b = (i + 1) / steps - space;
        part(a, b, 9, 'rgba(205,215,220,.13)');
        const to = Math.min(b, grown.current);
        if (to > a + 0.004) {
          part(a, to, 18, 'rgba(220,232,248,.07)');
          part(a, to, 9, 'rgba(214,226,238,.62)');
          part(a, to, 3, 'rgba(255,255,255,.75)');
        }
      }

      // The end of the fibre, the gap, and the side that listens.
      const reach = Math.min(1, grown.current * 1.02);
      const full = reach > 0.98;
      const bulb = (x: number, r: number, lit: number, flip: number) => {
        const far = Math.min(mid, w - x);
        const glow = g.createRadialGradient(x, mid, 0, x, mid, far);
        glow.addColorStop(0, `rgba(220,232,248,${0.12 + 0.6 * lit})`);
        glow.addColorStop(1, 'rgba(220,232,248,0)');
        g.fillStyle = glow;
        g.fillRect(x - far, mid - far, far * 2, far * 2);
        g.fillStyle = `rgba(${lit > 0.5 ? '244,248,252' : '190,204,216'},${0.28 + 0.7 * lit})`;
        g.beginPath();
        g.ellipse(x, mid, r * 0.62, r, 0, -Math.PI / 2, Math.PI / 2, flip < 0);
        g.quadraticCurveTo(x - flip * r * 1.7, mid, x, mid - r);
        g.fill();
      };

      const every = EVERY[state];
      let arrived = 0;
      let crossed = 0;
      if (t < 1e3) {
        g.globalCompositeOperation = 'lighter';
        for (let k = Math.max(0, Math.floor((t - 4) / every)); k * every <= t; k++) {
          const s = t - k * every;
          const at = s / RUN;
          if (at < reach) comet(g, line, at, state === 'firing' ? '255,120,140' : '235,242,250');
          else if (!full && at < reach + 0.2) spark(g, along(line, reach), 1 - (at - reach) / 0.2);
          else if (full) {
            const after = (at - 1) * RUN;
            arrived = Math.max(arrived, Math.exp(-after * 3));
            if (open) {
              crossed = Math.max(crossed, after > 0.12 ? Math.exp(-(after - 0.12) * 2.4) : 0);
              if (after < 0.16) spark(g, [end + gap * (after / 0.16), mid], 0.8);
            } else {
              // Nobody is listening: the signal fades in the gap.
              for (let j = 0; j < 5; j++) {
                const out = after * (9 + j * 3);
                if (after < 1) spark(g, [end + 4 + Math.min(gap * 0.7, out), mid + (j - 2) * 3.4 * (0.5 + after)], (1 - after) * 0.45);
              }
            }
          }
        }
        g.globalCompositeOperation = 'source-over';
      } else {
        arrived = full ? 1 : 0;
        crossed = open ? 1 : 0;
      }
      bulb(end, 9, full ? 0.3 + 0.7 * arrived : 0.05, 1);
      bulb(end + gap, 12, 0.04 + 0.35 * joined.current + 0.6 * crossed, -1);
      g.strokeStyle = `rgba(205,215,220,${0.3 + 0.5 * crossed})`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(end + gap + 12, mid);
      g.lineTo(w, mid);
      g.stroke();
    },
    [steps, done, state],
  );

  return (
    <div className={`vz-axon is-${state}`}>
      <span className="vz-axon-end">{from}</span>
      <canvas ref={useCanvas(draw)} aria-hidden="true" />
      <span className="vz-axon-end is-to">{to}</span>
      <span className="vz-axon-name">{fromLabel}</span>
      <span className="vz-axon-name is-to">{toLabel}</span>
    </div>
  );
}

function comet(g: CanvasRenderingContext2D, line: Point[], at: number, rgb: string): void {
  for (let i = 8; i >= 0; i--) {
    const k = at - i * 0.011;
    if (k <= 0) continue;
    const [x, y] = along(line, k);
    g.fillStyle = `rgba(${rgb},${0.75 * (1 - i / 9) ** 2})`;
    g.beginPath();
    g.arc(x, y, 4.6 * (1 - i / 11), 0, 7);
    g.fill();
  }
  spark(g, along(line, at), 1);
}

function spark(g: CanvasRenderingContext2D, [x, y]: Point, power: number): void {
  const r = 5 + 11 * power;
  const glow = g.createRadialGradient(x, y, 0, x, y, r);
  glow.addColorStop(0, `rgba(235,242,250,${0.8 * power})`);
  glow.addColorStop(0.3, `rgba(200,218,236,${0.3 * power})`);
  glow.addColorStop(1, 'rgba(200,218,236,0)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}
