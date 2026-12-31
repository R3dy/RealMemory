import { useCallback, useRef } from 'react';
import { along, growCell, type Fibre, type NerveCell, type Point } from '@/lib/nerve-cell';
import { TONE_COLOR, toneOf } from '@/lib/tones';
import { useCanvas } from './motion';
import './viz.css';

/** Boutons drawn at most; the caption gives the real number. */
const MOST = 14;
/** An impulse arrives, runs down the axon, reaches the boutons (seconds). */
const ARRIVE = 0.9;
const RUN = 0.75;
const LAND = 0.55;

/** Seconds after it opens at which a memory that was ever recalled fires. */
const HELLO = 1.5;

/** A colour as `r,g,b`, mixed with white by `k`. */
const mix = (hex: string, k: number) => [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(v + (255 - v) * k); }).join();

/**
 * One memory as a nerve cell in the colour of its kind. The body glows as
 * strongly as the memory is, and the axon ends in one bouton per linked
 * memory. If agents ever recalled it, it fires once when it opens; after that
 * it rests until you tap it.
 */
export function Neuron({ id, type, used, strength, links, off, height = 190 }: { id: string; type: string; used: boolean; strength: number; links: { key: string; red: boolean }[]; off?: boolean; height?: number }) {
  const colour = TONE_COLOR[toneOf(type)];
  const cache = useRef<{ key: string; cell: NerveCell; still: HTMLCanvasElement } | null>(null);
  const poked = useRef<number[]>([]);
  const clock = useRef(0);
  const reds = links.map((l) => (l.red ? '1' : '0')).join('');
  const shown = Math.min(MOST, links.length);

  const draw = useCallback(
    (g: CanvasRenderingContext2D, w: number, h: number, t: number) => {
      if (w < 40) return;
      clock.current = t;
      const [deep, warm, pale] = [mix(colour, 0), mix(colour, 0.25), mix(colour, 0.7)];
      const key = `${id}|${colour}|${w}|${h}|${shown}`;
      if (cache.current?.key !== key) {
        const cell = growCell(id, w, h, shown);
        cache.current = { key, cell, still: portrait(cell, w, h, off ? 0.4 : 1, shown > 0, warm) };
      }
      const { cell, still } = cache.current;
      const grown = Math.min(1, t / 1.1);
      const ease = 1 - (1 - grown) ** 3;

      // It grows out of its body.
      g.save();
      g.globalAlpha = ease;
      if (ease < 1) {
        g.beginPath();
        g.arc(cell.soma[0], cell.soma[1], ease * w * 0.8, 0, 7);
        g.clip();
      }
      g.drawImage(still, 0, 0, w, h);
      g.restore();

      const since: number[] = [];
      if (used && !off && t < 60) since.push(t - HELLO - ARRIVE);
      for (const at of poked.current) since.push(t - at);
      poked.current = poked.current.filter((at) => t - at < 4);

      g.globalCompositeOperation = 'lighter';
      let heat = 0;
      for (const s of since) {
        if (s < -ARRIVE || s > RUN + LAND + 1.2) continue;
        if (s < 0) {
          cell.inward.forEach((path, i) => {
            const own = (i % 4) * 0.1;
            const k = (s + ARRIVE - own) / (ARRIVE - own);
            if (k > 0) comet(g, path, k, 0.16, 1.5, pale, 0.75);
          });
          continue;
        }
        heat = Math.max(heat, Math.min(1, s / 0.04) * Math.exp(-s * 3.6));
        if (s < RUN) comet(g, cell.axon, s / RUN, 0.22, 2.6, '255,255,255', 1);
        else if (s < RUN + LAND) cell.ends.slice(0, Math.max(1, shown)).forEach((path) => comet(g, path, (s - RUN) / LAND, 0.4, 1.8, pale, 0.95));
      }

      // Body
      const [x, y] = cell.soma;
      const level = off ? 0.12 : 0.25 + 0.75 * strength;
      const breath = 1 + 0.05 * Math.sin(t * 1.4);
      const r = (h * 0.055 + h * 0.05 * level) * breath * ease;
      const halo = g.createRadialGradient(x, y, 0, x, y, r * (4 + heat * 3));
      halo.addColorStop(0, `rgba(${warm},${0.55 * level + 0.45 * heat})`);
      halo.addColorStop(0.3, `rgba(${deep},${0.24 * level + 0.24 * heat})`);
      halo.addColorStop(1, `rgba(${deep},0)`);
      g.fillStyle = halo;
      g.beginPath();
      g.arc(x, y, r * (4 + heat * 3), 0, 7);
      g.fill();
      const core = g.createRadialGradient(x - r * 0.2, y - r * 0.2, 0, x, y, r);
      core.addColorStop(0, `rgba(255,255,255,${0.35 + 0.65 * level})`);
      core.addColorStop(0.55, `rgba(${warm},${0.25 + 0.65 * level})`);
      core.addColorStop(1, `rgba(${deep},.06)`);
      g.fillStyle = core;
      g.beginPath();
      g.arc(x, y, r * (1 + 0.25 * heat), 0, 7);
      g.fill();

      // Boutons: one per linked memory.
      for (let i = 0; i < shown; i++) {
        const [bx, by] = cell.ends[i][cell.ends[i].length - 1];
        const red = reds[i] === '1';
        let lit = 0;
        for (const s of since) if (s > RUN + LAND) lit = Math.max(lit, Math.exp(-(s - RUN - LAND) * 3.2));
        g.globalAlpha = ease;
        const size = 2.6 + 2.4 * lit;
        const glow = g.createRadialGradient(bx, by, 0, bx, by, size * 4);
        glow.addColorStop(0, red ? `rgba(250,47,76,${0.5 + 0.5 * lit})` : `rgba(${warm},${0.35 + 0.6 * lit})`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(bx, by, size * 4, 0, 7);
        g.fill();
        g.fillStyle = red ? '#ff5a72' : `rgb(${pale})`;
        g.beginPath();
        g.arc(bx, by, size, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    },
    [id, colour, used, strength, shown, reds, off],
  );
  const canvas = useCanvas(draw);
  return <canvas ref={canvas} className="vz-neuron" style={{ height }} aria-hidden="true" onPointerDown={() => poked.current.push(clock.current)} />;
}

/** A bright head with a tail, `k` of the way along a path. */
function comet(g: CanvasRenderingContext2D, path: Point[], k: number, tail: number, width: number, rgb: string, alpha: number): void {
  const n = 7;
  g.strokeStyle = `rgba(${rgb},${alpha})`;
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = k - (tail * (i + 1)) / n;
    const b = k - (tail * i) / n;
    if (b <= 0) break;
    const [x0, y0] = along(path, Math.max(0, a));
    const [x1, y1] = along(path, b);
    g.globalAlpha = (1 - i / n) ** 2;
    g.lineWidth = width * (1 - i / n) + 0.4;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  const [x, y] = along(path, Math.min(1, k));
  g.globalAlpha = 1;
  const glow = g.createRadialGradient(x, y, 0, x, y, width * 4);
  glow.addColorStop(0, `rgba(${rgb},.75)`);
  glow.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = glow;
  g.beginPath();
  g.arc(x, y, width * 4, 0, 7);
  g.fill();
}

/** The cell at rest, drawn once. */
function portrait(cell: NerveCell, w: number, h: number, level: number, linked: boolean, rgb: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const r = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(w * r);
  c.height = Math.round(h * r);
  const g = c.getContext('2d')!;
  g.scale(r, r);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // A soft glow first, the fibre itself over it.
  for (const [grow, alpha] of [[3.6, 0.07], [1.7, 0.14], [1, 0.62]] as const) {
    for (const f of cell.dendrites) taper(g, f, grow, alpha * level, rgb);
    taper(g, { points: cell.axon, from: 3.4, to: 2.4 }, grow, alpha * level * 1.15, rgb);
    for (const e of cell.ends) {
      if (linked) taper(g, { points: e, from: 1.7, to: 0.9 }, grow, alpha * level * 0.8, rgb);
      else taper(g, { points: e.slice(0, 6), from: 1.7, to: 0.2 }, grow, alpha * level * 0.5, rgb);
    }
  }
  return c;
}

function taper(g: CanvasRenderingContext2D, { points, from, to }: Fibre, grow: number, alpha: number, rgb: string): void {
  g.strokeStyle = `rgba(${rgb},${alpha})`;
  for (let i = 1; i < points.length; i++) {
    const k = i / points.length;
    g.lineWidth = Math.max(0.5, from + (to - from) * k) * grow;
    g.beginPath();
    g.moveTo(points[i - 1][0], points[i - 1][1]);
    g.lineTo(points[i][0], points[i][1]);
    g.stroke();
  }
}
