import type { GraphEdge, Memory } from './data';

/**
 * 3D layout for the memory cortex.
 *
 * Groups (projects, or kinds of memory inside one project) become lobes spread
 * over an ellipsoid (the "cortex"); each memory is a neuron inside its lobe. Strong memories sit near the lobe's heart, weak
 * ones drift to its edge, archived ones sink toward the core. Everything is
 * deterministic: positions come from a hash of the memory id, never from
 * Math.random, so the same memories always draw the same brain.
 */

export type Vec3 = [number, number, number];

export interface CortexLobe {
  name: string;
  center: Vec3;
  /** unit vector from the cortex centre to the lobe */
  normal: Vec3;
  radius: number;
  count: number;
}

export interface CortexLayout {
  positions: Map<string, Vec3>;
  lobes: CortexLobe[];
  /** The grouping the lobes were built from. */
  groupOf: (m: Memory) => string;
  /** ellipsoid radii of the whole cortex (x = width, y = height, z = front-back) */
  extent: Vec3;
  /** half-width of the gap between the two hemispheres */
  fissure: number;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: small seeded PRNG */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** evenly spread directions on a sphere (Fibonacci lattice) */
function fibonacciDirections(n: number): Vec3[] {
  if (n === 1) return [[0, 0, 1]];
  const out: Vec3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = golden * i;
    out.push([Math.cos(th) * r, y * 0.82, Math.sin(th) * r]);
  }
  return out.map(norm);
}

function randomUnit(rand: () => number): Vec3 {
  const u = rand() * 2 - 1;
  const th = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - u * u);
  return [r * Math.cos(th), u, r * Math.sin(th)];
}

/** `groupOf` names the lobe a memory sits in. */
export function layoutCortex(memories: Memory[], groupOf: (m: Memory) => string): CortexLayout {
  const groups = new Map<string, Memory[]>();
  for (const m of memories) {
    const g = groupOf(m);
    const list = groups.get(g) ?? [];
    list.push(m);
    groups.set(g, list);
  }
  const lists = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const n = Math.max(1, memories.length);
  const R = 14 + 2.1 * Math.sqrt(n);
  const extent: Vec3 = [R * 1.02, R * 0.8, R * 1.3];
  const fissure = lists.length > 1 ? R * 0.12 : 0;
  const avg = n / Math.max(1, lists.length);

  // Interleave big and small groups around the lattice so the large lobes
  // don't bunch up at one pole.
  const dirs = fibonacciDirections(lists.length);
  const order: number[] = [];
  for (let lo = 0, hi = lists.length - 1; lo <= hi; lo++, hi--) {
    order.push(lo);
    if (hi !== lo) order.push(hi);
  }

  const positions = new Map<string, Vec3>();
  const lobes: CortexLobe[] = [];

  lists.forEach(([name, list], di) => {
    const dir = lists.length === 1 ? ([0, 0, 0] as Vec3) : dirs[order.indexOf(di)];
    const normal: Vec3 = lists.length === 1 ? [0, 0, 1] : dir;
    const center: Vec3 = [dir[0] * extent[0] * 0.6, dir[1] * extent[1] * 0.6, dir[2] * extent[2] * 0.6];
    // two hemispheres: keep every lobe off the midline
    const side = dir[0] >= 0 ? 1 : -1;
    if (lists.length > 1) center[0] = side * Math.max(Math.abs(center[0]), fissure + R * 0.2);
    const radius = Math.min(R * 0.55, Math.max(4.5, R * 0.3 * Math.cbrt(list.length / avg))) * (lists.length === 1 ? 1.8 : 1);
    lobes.push({ name, center, normal, radius, count: list.filter((m) => m.status === 'active').length });

    const sorted = [...list].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
    const pts: Vec3[] = [];
    sorted.forEach((m, k) => {
      const rand = seeded(hashString(m.id));
      const u = randomUnit(rand);
      // flatten along the lobe normal: neurons form a thick cortical sheet
      const along = u[0] * normal[0] + u[1] * normal[1] + u[2] * normal[2];
      const flat: Vec3 = [u[0] - normal[0] * along * 0.55, u[1] - normal[1] * along * 0.55, u[2] - normal[2] * along * 0.55];
      const r = radius * (0.12 + 0.88 * Math.sqrt((k + 0.5) / sorted.length)) * (0.82 + rand() * 0.36);
      const sink = m.status === 'archived' ? radius * 0.75 : 0;
      pts.push([
        center[0] + flat[0] * r - normal[0] * sink,
        center[1] + flat[1] * r - normal[1] * sink,
        center[2] + flat[2] * r - normal[2] * sink,
      ]);
    });

    // light relaxation so neurons don't sit on top of each other
    if (pts.length > 1 && pts.length <= 700) {
      const minD = 1.7;
      for (let it = 0; it < 24; it++) {
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const dx = pts[j][0] - pts[i][0];
            const dy = pts[j][1] - pts[i][1];
            const dz = pts[j][2] - pts[i][2];
            const d = Math.hypot(dx, dy, dz) || 0.001;
            if (d < minD) {
              const push = (minD - d) / d / 2;
              pts[i][0] -= dx * push;
              pts[i][1] -= dy * push;
              pts[i][2] -= dz * push;
              pts[j][0] += dx * push;
              pts[j][1] += dy * push;
              pts[j][2] += dz * push;
            }
          }
        }
      }
    }
    if (lists.length > 1) {
      const side = center[0] >= 0 ? 1 : -1;
      for (const p of pts) if (p[0] * side < fissure) p[0] = side * (fissure + Math.abs(p[0] - side * fissure) * 0.35);
    }
    sorted.forEach((m, k) => positions.set(m.id, pts[k]));
  });

  return { positions, lobes, groupOf, extent, fissure };
}

/**
 * Faint "dendrite" threads: each neuron is joined to its nearest neighbours in
 * the same lobe. They show which memories live close together, not stored
 * links, and are drawn much fainter than real links.
 */
export function nearestThreads(memories: Memory[], layout: CortexLayout, k = 2): [number, number][] {
  const byLobe = new Map<string, number[]>();
  memories.forEach((m, i) => {
    const g = layout.groupOf(m);
    const list = byLobe.get(g) ?? [];
    list.push(i);
    byLobe.set(g, list);
  });
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const idx of byLobe.values()) {
    if (idx.length > 900) continue;
    for (const i of idx) {
      const p = layout.positions.get(memories[i].id)!;
      const near = idx
        .filter((j) => j !== i)
        .map((j) => {
          const q = layout.positions.get(memories[j].id)!;
          return { j, d: (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 };
        })
        .sort((a, b) => a.d - b.d)
        .slice(0, k);
      for (const { j } of near) {
        const key = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([i, j]);
      }
    }
  }
  return out;
}

export function edgeIndex(memories: Memory[], edges: GraphEdge[]) {
  const index = new Map(memories.map((m, i) => [m.id, i]));
  return edges
    .map((e) => [index.get(e.source), index.get(e.target), e] as const)
    .filter((x): x is readonly [number, number, GraphEdge] => x[0] !== undefined && x[1] !== undefined && x[0] !== x[1]);
}
