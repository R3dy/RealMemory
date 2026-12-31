import { useCallback, useRef } from 'react';
import { firingOf } from '@/lib/firing';
import { along, growCell, type Fibre, type NerveCell, type Point } from '@/lib/nerve-cell';
import { useCanvas } from './motion';
import './viz.css';

/** Boutons drawn at most; the caption gives the real number. */
const MOST = 14;
/** An impulse arrives, runs down the axon, reaches the boutons (seconds). */
const ARRIVE = 0.9;
const RUN = 0.75;
const LAND = 0.55;

/**
 * One memory as a living nerve cell. The body glows as strongly as the memory
 * is, it fires in the memory's own rhythm (more recalls, more often; never
 * recalled, never), and the axon ends in one bouton per linked memory. A tap
 * makes it fire once.
 */
export function Neuron({ id, uses, strength, links, off, height = 190 }: { id: string; uses: number; strength: number; links: { key: string; red: boolean }[]; off?: boolean; height?: number }) {
  const cache = useRef<{ key: string; cell: NerveCell; still: HTMLCanvasElement } | null>(null);
  const poked = useRef<number[]>([]);
  const clock = useRef(0);
  const reds = links.map((l) => (l.red ? '1' : '0')).join('');
  const shown = Math.min(MOST, links.length);

  const draw = useCallback(
    (g: CanvasRenderingContext2D, w: number, h: number, t: number) => {
      if (w < 40) return;
      clock.current = t;
      const key = `${id}|${w}|${h}|${shown}`;
      if (cache.current?.key !== key) {
        const cell = growCell(id, w, h, shown);
        cache.current = { key, cell, still: portrait(cell, w, h, off ? 0.4 : 1, shown > 0) };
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

      const { every, offset } = firingOf(id, off ? 0 : uses);
      const since: number[] = [];
      if (every > 0 && t < 1e3) {
        const p = (t + offset) % every;
        since.push(p, p + every, p - every);
      }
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
            if (k > 0) comet(g, path, k, 0.16, 1.5, 'rgba(220,232,248,.75)');
          });
          continue;
        }
        heat = Math.max(heat, Math.min(1, s / 0.04) * Math.exp(-s * 3.6));
        if (s < RUN) comet(g, cell.axon, s / RUN, 0.22, 2.6, '#ffffff');
        else if (s < RUN + LAND) cell.ends.slice(0, Math.max(1, shown)).forEach((path) => comet(g, path, (s - RUN) / LAND, 0.4, 1.8, 'rgba(235,242,250,.95)'));
      }

      // Body
      const [x, y] = cell.soma;
      const level = off ? 0.12 : 0.25 + 0.75 * strength;
      const breath = 1 + 0.05 * Math.sin(t * 1.4);
      const r = (h * 0.055 + h * 0.05 * level) * breath * ease;
      const halo = g.createRadialGradient(x, y, 0, x, y, r * (4 + heat * 3));
      halo.addColorStop(0, `rgba(220,232,248,${0.5 * level + 0.5 * heat})`);
      halo.addColorStop(0.3, `rgba(170,195,220,${0.16 * level + 0.26 * heat})`);
      halo.addColorStop(1, 'rgba(120,150,180,0)');
      g.fillStyle = halo;
      g.beginPath();
      g.arc(x, y, r * (4 + heat * 3), 0, 7);
      g.fill();
      const core = g.createRadialGradient(x - r * 0.2, y - r * 0.2, 0, x, y, r);
      core.addColorStop(0, `rgba(255,255,255,${0.35 + 0.65 * level})`);
      core.addColorStop(0.55, `rgba(215,228,242,${0.2 + 0.6 * level})`);
      core.addColorStop(1, 'rgba(140,165,190,.05)');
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
        glow.addColorStop(0, red ? `rgba(250,47,76,${0.5 + 0.5 * lit})` : `rgba(220,232,248,${0.3 + 0.6 * lit})`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(bx, by, size * 4, 0, 7);
        g.fill();
        g.fillStyle = red ? '#ff5a72' : '#eef4fa';
        g.beginPath();
        g.arc(bx, by, size, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    },
    [id, uses, strength, shown, reds, off],
  );
  const canvas = useCanvas(draw);
  return <canvas ref={canvas} className="vz-neuron" style={{ height }} aria-hidden="true" onPointerDown={() => poked.current.push(clock.current)} />;
}

/** A bright head with a tail, `k` of the way along a path. */
function comet(g: CanvasRenderingContext2D, path: Point[], k: number, tail: number, width: number, colour: string): void {
  const n = 7;
  g.strokeStyle = colour;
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
  glow.addColorStop(0, 'rgba(220,232,248,.75)');
  glow.addColorStop(1, 'rgba(220,232,248,0)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(x, y, width * 4, 0, 7);
  g.fill();
}

/** The cell at rest, drawn once. */
function portrait(cell: NerveCell, w: number, h: number, level: number, linked: boolean): HTMLCanvasElement {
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
    for (const f of cell.dendrites) taper(g, f, grow, alpha * level);
    taper(g, { points: cell.axon, from: 3.4, to: 2.4 }, grow, alpha * level * 1.15);
    for (const e of cell.ends) {
      if (linked) taper(g, { points: e, from: 1.7, to: 0.9 }, grow, alpha * level * 0.8);
      else taper(g, { points: e.slice(0, 6), from: 1.7, to: 0.2 }, grow, alpha * level * 0.5);
    }
  }
  return c;
}

function taper(g: CanvasRenderingContext2D, { points, from, to }: Fibre, grow: number, alpha: number): void {
  g.strokeStyle = `rgba(190,210,230,${alpha})`;
  for (let i = 1; i < points.length; i++) {
    const k = i / points.length;
    g.lineWidth = Math.max(0.5, from + (to - from) * k) * grow;
    g.beginPath();
    g.moveTo(points[i - 1][0], points[i - 1][1]);
    g.lineTo(points[i][0], points[i][1]);
    g.stroke();
  }
}
