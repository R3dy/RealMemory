/**
 * The anatomy behind the Overview page: a brain drawn as threads that run along
 * its folds and, per kind of memory, the places on them where its lights can
 * sit. Built once from a public brain template by `scripts/brain-asset/`.
 */
import type { SystemKey } from '../studio/systems';

/** What a thread belongs to, in the order `kind` counts them. */
export const THREAD_GROUPS = ['folds', 'cerebellum', 'stem', 'web', 'halo'] as const;

export interface BrainAnatomy {
  /** Every point of every thread, xyz. */
  points: Float32Array<ArrayBuffer>;
  /** Per point, how far along its thread it is, 0 to 1. */
  along: Float32Array<ArrayBuffer>;
  /** Per point, the number of its thread's group in `THREAD_GROUPS`. */
  kind: Float32Array<ArrayBuffer>;
  /** Per point, a fixed number from 0 to 1 that differs from thread to thread. */
  seed: Float32Array<ArrayBuffer>;
  /** Pairs of points to join. */
  lines: Uint32Array<ArrayBuffer>;
  /** A surface just under the threads. Not drawn: it hides what lies behind it. */
  cover: { points: Float32Array<ArrayBuffer>; faces: Uint32Array<ArrayBuffer> };
  /** Points on the threads, each with the number of the next one on its way to the front. The last one names itself. */
  roads: { points: Float32Array<ArrayBuffer>; next: Int16Array };
  /** Places for memories, xyz per place. The first n of a list always cover the whole region. */
  anchors: Record<SystemKey, Float32Array<ArrayBuffer>>;
}

interface Header {
  version: number;
  scale: number;
  arrays: Record<string, { type: 'i2'; count: number; offset: number }>;
}

/** The layout of `brain.bin` that this reader knows. */
const VERSION = 2;

/** Where the brain is served. Browsers keep the file for a day, so its version is part of the address: a new layout never meets an old copy. */
export const BRAIN_FILE = `studio/brain.bin?v=${VERSION}`;

/** Middle of the brain in template millimetres; the scene turns around it. */
const CENTRE = { y: -18, z: 6 };
/** A little longer and lower than the template, like the brand picture. */
const SHAPE = { long: 1.06, high: 0.9 };

/** Template space (right, front, up) to the scene's (back, up, left), so the face looks left at rest. */
function place(out: Float32Array, i: number, x: number, y: number, z: number): void {
  out[i] = -(y - CENTRE.y) * SHAPE.long;
  out[i + 1] = (z - CENTRE.z) * SHAPE.high;
  out[i + 2] = -x;
}

/** A point given in template millimetres, in scene coordinates. */
export function atTemplate(x: number, y: number, z: number): [number, number, number] {
  const p = new Float32Array(3);
  place(p, 0, x, y, z);
  return [p[0], p[1], p[2]];
}

/** Read the unpacked file. Throws when it is not one of ours. */
export function parseAnatomy(buf: ArrayBuffer): BrainAnatomy {
  const view = new DataView(buf);
  if (buf.byteLength < 8 || view.getUint32(0, false) !== 0x524d4231) throw new Error('Not a brain file');
  const headLength = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, headLength))) as Header;
  if (head.version !== VERSION) throw new Error(`A brain file of version ${head.version}`);
  const start = 8 + headLength;
  const read = (name: string) => {
    const a = head.arrays[name];
    if (!a) throw new Error(`The brain file has no ${name}`);
    return new Int16Array(buf, start + a.offset, a.count);
  };
  const points = (name: string) => {
    const raw = read(name);
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 3) place(out, i, raw[i] * head.scale, raw[i + 1] * head.scale, raw[i + 2] * head.scale);
    return out;
  };

  const groups = THREAD_GROUPS.map((name) => ({ runs: read(`${name}.runs`), steps: read(`${name}.points`) }));
  const total = groups.reduce((s, g) => s + g.steps.length / 3, 0);
  const threads = groups.reduce((s, g) => s + g.runs.length, 0);
  const at = new Float32Array(total * 3);
  const along = new Float32Array(total);
  const kind = new Float32Array(total);
  const seed = new Float32Array(total);
  const lines = new Uint32Array((total - threads) * 2);
  let v = 0;
  let l = 0;
  let thread = 0;
  groups.forEach(({ runs, steps }, group) => {
    // Points are stored as steps from the one before, all x, then all y, then all z.
    const n = steps.length / 3;
    let [x, y, z] = [0, 0, 0];
    let i = 0;
    for (const run of runs) {
      const own = (thread++ * 0.618034) % 1;
      for (let k = 0; k < run; k++, i++, v++) {
        x = ((x + steps[i]) << 16) >> 16;
        y = ((y + steps[n + i]) << 16) >> 16;
        z = ((z + steps[2 * n + i]) << 16) >> 16;
        place(at, v * 3, x * head.scale, y * head.scale, z * head.scale);
        along[v] = k / (run - 1);
        kind[v] = group;
        seed[v] = own;
        if (k) {
          lines[l++] = v - 1;
          lines[l++] = v;
        }
      }
    }
  });
  return {
    points: at,
    along,
    kind,
    seed,
    lines,
    cover: { points: points('cover.points'), faces: Uint32Array.from(read('cover.faces')) },
    roads: { points: points('roads.points'), next: read('roads.next').slice() },
    anchors: { episodic: points('anchors.episodic'), semantic: points('anchors.semantic'), procedural: points('anchors.procedural'), working: points('anchors.working') },
  };
}

/** The way from a place to the front of the brain, along the threads. */
export function roadFrom(from: readonly [number, number, number], { points, next }: BrainAnatomy['roads']): [number, number, number][] {
  let at = 0;
  let near = Infinity;
  for (let i = 0; i < next.length; i++) {
    const d = (points[i * 3] - from[0]) ** 2 + (points[i * 3 + 1] - from[1]) ** 2 + (points[i * 3 + 2] - from[2]) ** 2;
    if (d < near) {
      near = d;
      at = i;
    }
  }
  const way: [number, number, number][] = [[...from]];
  for (let steps = 0; steps < next.length; steps++) {
    way.push([points[at * 3], points[at * 3 + 1], points[at * 3 + 2]]);
    if (next[at] === at) break;
    at = next[at];
  }
  return way;
}

let loading: Promise<BrainAnatomy> | null = null;

/** Fetch and unpack the anatomy once per page load. A failed try can be repeated. */
export function loadAnatomy(url: string): Promise<BrainAnatomy> {
  loading ??= (async () => {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Could not load the brain (${res.status})`);
    return parseAnatomy(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}
