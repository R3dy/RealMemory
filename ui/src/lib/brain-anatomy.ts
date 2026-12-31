/**
 * The anatomy behind the Overview page: a brain surface, white matter fibres
 * and, per kind of memory, the places its lights can sit. Built once from a
 * public brain template by `scripts/brain-asset/build.py`.
 */
import type { SystemKey } from '../studio/systems';

export interface BrainAnatomy {
  /** Surface vertices, xyz per vertex. */
  vertices: Float32Array<ArrayBuffer>;
  faces: Uint32Array<ArrayBuffer>;
  /** Per vertex, 0 on the crown of a fold to 1 at the bottom of a groove. */
  depth: Float32Array<ArrayBuffer>;
  /** Fibres as xyz runs of `fibrePoints` points each. */
  fibres: Float32Array<ArrayBuffer>;
  fibrePoints: number;
  /** Places for memories, xyz per place. The first n of a list always cover the whole region. */
  anchors: Record<SystemKey, Float32Array>;
}

interface Header {
  version: number;
  scale: number;
  fibrePoints: number;
  arrays: Record<string, { type: 'i2' | 'i4' | 'u1'; count: number; offset: number }>;
}

/** Middle of the brain in template millimetres; the scene turns around it. */
const CENTRE = { y: -18, z: 6 };

/** Template space (right, front, up) to the scene's (back, up, left), so the face looks left at rest. */
function place(out: Float32Array, i: number, x: number, y: number, z: number): void {
  out[i] = -(y - CENTRE.y);
  out[i + 1] = z - CENTRE.z;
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
  const start = 8 + headLength;
  const read = (name: string) => {
    const a = head.arrays[name];
    if (!a) throw new Error(`The brain file has no ${name}`);
    const at = start + a.offset;
    return a.type === 'i2' ? new Int16Array(buf, at, a.count) : a.type === 'i4' ? new Int32Array(buf, at, a.count) : new Uint8Array(buf, at, a.count);
  };
  const points = (raw: ArrayLike<number>) => {
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 3) place(out, i, raw[i] * head.scale, raw[i + 1] * head.scale, raw[i + 2] * head.scale);
    return out;
  };

  // Vertices are stored as steps from the one before, all x, then all y, then all z.
  const steps = read('vertices');
  const n = steps.length / 3;
  const vertices = new Float32Array(n * 3);
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < n; i++) {
    x = ((x + steps[i]) << 16) >> 16;
    y = ((y + steps[n + i]) << 16) >> 16;
    z = ((z + steps[2 * n + i]) << 16) >> 16;
    place(vertices, i * 3, x * head.scale, y * head.scale, z * head.scale);
  }
  const jumps = read('faces');
  const faces = new Uint32Array(jumps.length);
  for (let i = 0, at = 0; i < jumps.length; i++) faces[i] = at += jumps[i];

  const bundles = Object.keys(head.arrays)
    .filter((k) => k.startsWith('fibres.'))
    .map((k) => points(read(k)));
  const fibres = new Float32Array(bundles.reduce((s, b) => s + b.length, 0));
  let at = 0;
  for (const b of bundles) {
    fibres.set(b, at);
    at += b.length;
  }
  return {
    vertices,
    faces,
    depth: Float32Array.from(read('depth'), (d) => d / 255),
    fibres,
    fibrePoints: head.fibrePoints,
    anchors: {
      episodic: points(read('anchors.episodic')),
      semantic: points(read('anchors.semantic')),
      procedural: points(read('anchors.procedural')),
      working: points(read('anchors.working')),
    },
  };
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
