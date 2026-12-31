/**
 * Where each memory's light sits in the brain. The kind of memory picks the
 * region, the project picks the neighbourhood, so what belongs together glows
 * together. Same memories in, same places out: nothing here is random.
 */
import type { Memory } from './data';
import type { BrainAnatomy } from './brain-anatomy';
import { systemOf, type SystemKey } from '../studio/systems';

const STORED: Exclude<SystemKey, 'working'>[] = ['episodic', 'semantic', 'procedural'];

/** xyz per memory, in the order given. */
export function placeMemories(memories: Pick<Memory, 'id' | 'type' | 'project'>[], anchors: BrainAnatomy['anchors']): Float32Array<ArrayBuffer> {
  const out = new Float32Array(memories.length * 3);
  for (const system of STORED) {
    const mine = memories.map((m, i) => ({ m, i })).filter(({ m }) => systemOf(m.type) === system);
    const spots = anchors[system];
    const room = spots.length / 3;
    if (!mine.length || !room) continue;
    // Biggest project first: it gets the first pick of a neighbourhood.
    const groups = new Map<string, typeof mine>();
    for (const e of mine) groups.set(e.m.project ?? '', [...(groups.get(e.m.project ?? '') ?? []), e]);
    const order = [...groups].sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b));
    // Use only as many spots as needed, spread over the whole region.
    const used = Math.min(room, Math.max(mine.length, 24));
    const free = new Set(Array.from({ length: used }, (_, i) => i));
    let last = 0;
    for (const [, list] of order) {
      list.sort((a, b) => a.m.id.localeCompare(b.m.id));
      const seed = farthestFree(spots, free, last);
      const near = [...free].sort((a, b) => gap(spots, a, seed) - gap(spots, b, seed));
      list.forEach((e, k) => {
        // More memories than spots: share one, a little apart.
        const spot = near.length ? near[k % near.length] : k % used;
        const lap = near.length ? Math.floor(k / near.length) : 1 + Math.floor(k / used);
        for (let a = 0; a < 3; a++) out[e.i * 3 + a] = spots[spot * 3 + a] + (lap ? Math.sin(lap * 2.4 + a * 2.1 + k) * 1.6 : 0);
        free.delete(spot);
      });
      last = seed;
    }
  }
  return out;
}

function gap(p: Float32Array, a: number, b: number): number {
  return (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2;
}

function farthestFree(p: Float32Array, free: Set<number>, from: number): number {
  let best = from;
  let far = -1;
  for (const i of free) {
    const d = gap(p, i, from);
    if (d > far) {
      far = d;
      best = i;
    }
  }
  return best;
}
