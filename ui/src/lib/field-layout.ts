/**
 * Basalt field layout. Every memory is one hex column; each group (a project,
 * or a kind of memory inside one project) becomes an island of columns on a
 * shared axial hex grid. Inside an island the
 * strongest memories sit in the middle, so islands read as peaks.
 *
 * Pure and deterministic (no DOM), so the same dataset always lands in the
 * same place.
 */

export interface FieldMemory {
  status?: string;
  id: string;
  weight: number;
}

export interface FieldCell {
  id: string;
  q: number;
  r: number;
  island: string;
}

export interface FieldIsland {
  name: string;
  q: number;
  r: number;
  radius: number;
  count: number;
}

export interface FieldLayout {
  cells: FieldCell[];
  islands: FieldIsland[];
}

const DIRS: [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/** Axial coordinates in spiral order around (0,0): center, ring 1, ring 2... */
export function spiral(count: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  for (let ring = 1; out.length < count; ring++) {
    let q = DIRS[4][0] * ring;
    let r = DIRS[4][1] * ring;
    for (let side = 0; side < 6; side++) {
      for (let step = 0; step < ring; step++) {
        out.push([q, r]);
        q += DIRS[side][0];
        r += DIRS[side][1];
      }
    }
  }
  return out.slice(0, count);
}

export function ringsFor(count: number): number {
  let r = 0;
  while (1 + 3 * r * (r + 1) < count) r++;
  return r;
}

const key = (q: number, r: number) => `${q},${r}`;

/**
 * `groupOf` names the island a memory stands on.
 * `spread` > 1 lays islands out wide (desktop); 1 keeps them round (phones).
 */
export function layoutField<M extends FieldMemory>(memories: M[], groupOf: (m: M) => string, spread = 3.2): FieldLayout {
  const groups = new Map<string, M[]>();
  for (const m of memories) {
    const k = groupOf(m);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const ordered = [...groups.entries()]
    .map(([name, list]) => ({
      name,
      list: [...list].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name));

  const occupied = new Set<string>();
  const cells: FieldCell[] = [];
  const islands: FieldIsland[] = [];
  // prefer wide over deep: islands spread sideways, so fewer hide behind others
  const candidates = spiral(6000)
    .map((c) => {
      const w = hexToWorld(c[0], c[1]);
      return { c, d: w.x * w.x + w.y * w.y * spread };
    })
    .sort((a, b) => a.d - b.d)
    .map((x) => x.c);
  const near = spiral(19).slice(1); // every cell within two steps: a two-cell moat

  for (const g of ordered) {
    const offsets = spiral(g.list.length);
    const radius = ringsFor(g.list.length);
    // first candidate center where the island (plus its moat) is free
    let center: [number, number] = [0, 0];
    for (const [cq, cr] of candidates) {
      let free = true;
      for (const [oq, or] of offsets) {
        const q = cq + oq;
        const r = cr + or;
        if (occupied.has(key(q, r))) {
          free = false;
          break;
        }
        for (const [dq, dr] of near) {
          if (occupied.has(key(q + dq, r + dr))) {
            free = false;
            break;
          }
        }
        if (!free) break;
      }
      if (free) {
        center = [cq, cr];
        break;
      }
    }
    g.list.forEach((m, i) => {
      const q = center[0] + offsets[i][0];
      const r = center[1] + offsets[i][1];
      occupied.add(key(q, r));
      cells.push({ id: m.id, q, r, island: g.name });
    });
    islands.push({ name: g.name, q: center[0], r: center[1], radius, count: g.list.filter((m) => m.status !== 'archived').length });
  }
  return { cells, islands };
}

/** Flat-top hex center in world units (cell size 1). */
export function hexToWorld(q: number, r: number): { x: number; y: number } {
  return { x: 1.5 * q, y: Math.sqrt(3) * (r + q / 2) };
}
