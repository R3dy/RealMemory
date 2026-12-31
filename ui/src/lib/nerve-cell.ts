/**
 * The shape of one nerve cell, grown from a memory's id: the same memory always
 * has the same cell. Dendrites reach out to the left, the axon runs to the
 * right and ends in one bouton per linked memory. An illustration, except for
 * the number of boutons.
 */
import { hash } from './firing';

export type Point = [number, number];

export interface Fibre {
  points: Point[];
  /** Width at the start and at the end. */
  from: number;
  to: number;
}

export interface NerveCell {
  soma: Point;
  dendrites: Fibre[];
  /** From tip to soma, for impulses that arrive. */
  inward: Point[][];
  axon: Point[];
  /** From the end of the axon to each bouton. */
  ends: Point[][];
}

/** A fixed sequence of numbers between 0 and 1 for an id. */
function sequence(id: string): () => number {
  let s = hash(id) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function growCell(id: string, w: number, h: number, boutons: number): NerveCell {
  const next = sequence(id);
  const soma: Point = [Math.round(w * 0.36), Math.round(h * 0.5)];
  const dendrites: Fibre[] = [];
  const inward: Point[][] = [];
  const reach = Math.min(w * 0.34, h * 0.95);

  const branch = (start: Point, angle: number, length: number, width: number, depth: number, trail: Point[]) => {
    const steps = 9;
    const points: Point[] = [start];
    let [x, y] = start;
    let a = angle;
    for (let i = 0; i < steps; i++) {
      a += (next() - 0.5) * 0.42;
      // stay inside the picture
      if (y < 12) a += (Math.cos(a) < 0 ? -1 : 1) * 0.35 * (Math.sin(a) < 0 ? 1 : 0);
      if (y > h - 12) a -= (Math.cos(a) < 0 ? -1 : 1) * 0.35 * (Math.sin(a) > 0 ? 1 : 0);
      x += (Math.cos(a) * length) / steps;
      y += (Math.sin(a) * length) / steps;
      y = Math.min(h - 6, Math.max(6, y));
      points.push([x, y]);
    }
    const tip = width * (depth > 0 ? 0.62 : 0.3);
    dendrites.push({ points, from: width, to: tip });
    const path = [...trail, ...points];
    if (depth === 0) {
      inward.push(path.reverse());
      return;
    }
    const spread = 0.34 + next() * 0.36;
    branch([x, y], a - spread, length * (0.62 + next() * 0.26), tip, depth - 1, path);
    branch([x, y], a + spread * (0.7 + next() * 0.5), length * (0.62 + next() * 0.26), tip, depth - 1, path);
  };

  // Mostly to the left, two short ones towards the axon's side.
  const trunks: [number, number, number][] = [
    [Math.PI * 1.0, 1, 3],
    [Math.PI * 1.24, 0.92, 3],
    [Math.PI * 0.76, 0.92, 3],
    [Math.PI * 1.5, 0.6, 2],
    [Math.PI * 0.5, 0.6, 2],
    [Math.PI * 1.74, 0.5, 2],
    [Math.PI * 0.27, 0.5, 2],
  ];
  for (const [a, far, depth] of trunks) branch(soma, a + (next() - 0.5) * 0.3, reach * far * 0.42, 4.6 * (0.6 + far * 0.4), depth, []);

  const axon: Point[] = [];
  const endX = w * 0.74;
  const sway = h * (0.05 + next() * 0.05) * (next() < 0.5 ? -1 : 1);
  for (let i = 0; i <= 26; i++) {
    const k = i / 26;
    axon.push([soma[0] + (endX - soma[0]) * k, soma[1] + Math.sin(k * Math.PI * 1.7) * sway]);
  }
  const from = axon[axon.length - 1];
  const n = Math.max(1, boutons);
  const ends = Array.from({ length: n }, (_, i) => {
    const y = n === 1 ? from[1] : 14 + ((h - 28) * i) / (n - 1);
    const x = w - 16 - Math.abs(y - h / 2) * 0.1 - next() * 14;
    const c1: Point = [from[0] + (x - from[0]) * 0.45, from[1]];
    const c2: Point = [from[0] + (x - from[0]) * 0.5, y];
    return Array.from({ length: 15 }, (_, j): Point => {
      const t = j / 14;
      const u = 1 - t;
      return [u ** 3 * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * x, u ** 3 * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * y];
    });
  });
  return { soma, dendrites, inward, axon, ends };
}

/** The point at `k` (0 to 1) along a line of points. */
export function along(points: Point[], k: number): Point {
  const at = Math.min(1, Math.max(0, k)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(at));
  const f = at - i;
  const [a, b] = [points[i], points[i + 1]];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
