import * as THREE from 'three';
import { BONE, clamp, EMBER, glass, GOLD, lerp, metal, RED, seeded, type Frame, type Piece } from '../kit';
import type { HourglassData } from '../types';

/**
 * Memory health as an hourglass. Every grain is one stored memory. The grains
 * above are the ones agents still get; the ones below are archived. Moving
 * ahead in time lets those that would be forgotten by then fall through, the
 * weakest first.
 */

/** The inside of the glass: radius at a height from -1 to 1. */
const TALL = 74;
const NECK = 4.2;
const WIDE = 43;
const inside = (y: number) => {
  const k = Math.abs(y) / TALL;
  const shoulder = Math.sqrt(Math.max(0, 1 - Math.max(0, (k - 0.72) / 0.28) ** 2.6));
  return Math.max(NECK, NECK + (WIDE - NECK) * (1 - (1 - Math.min(1, k * 1.42)) ** 2.1)) * Math.max(0.0, shoulder);
};
const MOST = 2400;

export default function hourglass(): Piece<HourglassData> {
  const root = new THREE.Group();

  // ---- the glass and its frame
  const profile = Array.from({ length: 97 }, (_, i) => {
    const y = lerp(-TALL, TALL, i / 96);
    return new THREE.Vector2(inside(y) + 2.4, y * 1.012);
  });
  const shell = new THREE.LatheGeometry(profile, 72);
  const front = new THREE.Mesh(shell, glass(new THREE.Color(0.5, 0.62, 0.72), 0.85));
  const rear = new THREE.Mesh(shell, glass(new THREE.Color(0.32, 0.42, 0.5), 0.3, THREE.BackSide, 0.25));
  rear.renderOrder = 1;
  front.renderOrder = 12;
  root.add(rear, front);

  const dark = metal(0x6d747b, 0.24);
  const disc = new THREE.LatheGeometry(
    [[0, 0], [45, 0], [51, 1.2], [53, 3.4], [53, 5.2], [51, 7.4], [46, 8.6], [0, 8.6]].map(([x, y]) => new THREE.Vector2(x, y)),
    96,
  );
  const ring = new THREE.TorusGeometry(47.5, 0.9, 12, 96).rotateX(Math.PI / 2);
  const hot = new THREE.MeshBasicMaterial({ color: RED.clone().multiplyScalar(1.15) });
  for (const s of [1, -1]) {
    const cap = new THREE.Mesh(disc, dark);
    cap.position.y = s * (TALL + 0.4);
    cap.scale.y = s;
    const glow = new THREE.Mesh(ring, hot);
    glow.position.y = s * (TALL + 0.2);
    root.add(cap, glow);
  }
  const post = new THREE.LatheGeometry(
    [[0, -TALL], [2.6, -TALL], [2.6, -TALL + 6], [1.5, -TALL + 9], [1.5, -14], [2.7, -9], [3.4, 0], [2.7, 9], [1.5, 14], [1.5, TALL - 9], [2.6, TALL - 6], [2.6, TALL], [0, TALL]].map(([x, y]) => new THREE.Vector2(x, y)),
    20,
  );
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(post, dark);
    const a = (i / 3) * Math.PI * 2 + 0.5;
    p.position.set(Math.cos(a) * 48.5, 0, Math.sin(a) * 48.5);
    root.add(p);
  }

  // ---- the grains
  const bead = new THREE.IcosahedronGeometry(1, 2);
  const mat = new THREE.MeshStandardMaterial({ metalness: 0.0, roughness: 0.2, envMapIntensity: 1.15 });
  mat.onBeforeCompile = (s) => {
    // A little light of their own, so the pile glows from within.
    s.fragmentShader = s.fragmentShader
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.30 * smoothstep(-0.35, 1.0, normal.y)) * (0.35 + 0.65 * normal.z);')
      .replace('#include <opaque_fragment>', 'outgoingLight *= 0.30 + 0.70 * smoothstep(-0.9, 0.5, normal.y);\n#include <opaque_fragment>');
  };
  let grains: THREE.InstancedMesh | null = null;
  let data: HourglassData | null = null;
  let order: number[] = [];
  let top: THREE.Vector3[] = [];
  let low: THREE.Vector3[] = [];
  /** 0 above, 1 below, in between while it falls. */
  let fell = new Float32Array(0);
  let dim = new Float32Array(0);
  let r = 3;
  const colour = new THREE.Color();
  const m = new THREE.Matrix4();

  /** Places for `n` beads in one half, from the bottom up. */
  function pack(n: number, half: 1 | -1, radius: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const layer = radius * 1.64;
    const from = half === 1 ? NECK * 1.3 : -TALL + radius * 0.8;
    const end = half === 1 ? TALL : 0;
    for (let k = 0, y = from; y < end && out.length < n; y += layer, k++) {
      const room = inside(y) - radius * 0.9;
      if (room <= 0) {
        if (half === 1) out.push(new THREE.Vector3(0, y, 0));
        continue;
      }
      const row: THREE.Vector3[] = [];
      const dx = radius * 2.03;
      const dz = dx * 0.866;
      const ox = (k % 2) * dx * 0.5;
      const oz = (k % 2) * dz * 0.667;
      for (let j = -40; j <= 40; j++) {
        for (let i = -40; i <= 40; i++) {
          const x = i * dx + (Math.abs(j) % 2) * dx * 0.5 + ox;
          const z = j * dz + oz;
          if (x * x + z * z <= room * room) row.push(new THREE.Vector3(x, y, z));
        }
      }
      // The last layer is a heap in the middle.
      row.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
      out.push(...row.slice(0, n - out.length));
    }
    return out;
  }

  function build(d: HourglassData): void {
    const n = Math.min(MOST, d.grains.length);
    if (grains) {
      root.remove(grains);
      grains.dispose();
      grains = null;
    }
    if (!n) return;
    // Big enough to fill most of the upper glass.
    r = clamp(15.5 / Math.cbrt(n / 14), 1.35, 6.2);
    let spots = pack(n, 1, r);
    while (spots.length < n && r > 0.8) spots = pack(n, 1, (r *= 0.95));
    low = pack(n, -1, r);
    top = spots;
    const jitter = seeded(n);
    for (const p of [...top, ...low]) p.add(new THREE.Vector3(jitter() - 0.5, (jitter() - 0.5) * 0.6, jitter() - 0.5).multiplyScalar(r * 0.22));
    // The ones that go first lie lowest, right above the neck.
    order = d.grains.map((_, i) => i).slice(0, n);
    order.sort((a, b) => Number(d.grains[b].archived) - Number(d.grains[a].archived) || d.grains[a].until - d.grains[b].until || d.grains[a].strength - d.grains[b].strength);
    grains = new THREE.InstancedMesh(bead, mat, n);
    grains.frustumCulled = false;
    grains.renderOrder = 5;
    grains.setColorAt(0, BONE);
    fell = new Float32Array(n);
    dim = new Float32Array(n);
    order.forEach((g, i) => (fell[i] = d.grains[g].archived ? 1 : 0));
    root.add(grains);
    paint(1);
  }

  /** Strong memories are pale gold, weak ones deep red. */
  function paint(k: number): void {
    if (!grains || !data) return;
    order.forEach((g, i) => {
      const x = data!.grains[g];
      const off = data!.lit && !data!.lit.has(x.id) ? 1 : 0;
      dim[i] = lerp(dim[i], off, k);
      const s = x.archived ? 0 : x.strength;
      if (s > 0.55) colour.lerpColors(GOLD, BONE, clamp((s - 0.55) / 0.4, 0, 1));
      else colour.lerpColors(RED, GOLD, clamp((s - 0.28) / 0.27, 0, 1));
      if (x.archived) colour.copy(EMBER).multiplyScalar(0.45);
      colour.multiplyScalar(1 - dim[i] * 0.93);
      grains!.setColorAt(i, colour);
    });
    grains.instanceColor!.needsUpdate = true;
  }

  const p = new THREE.Vector3();
  const neck = new THREE.Vector3();
  let same = '';
  return {
    root,
    half: { w: 60, h: 96 },
    rest: { yaw: 0.35, pitch: 0.1 },
    tip: [-0.12, 0.7],
    spin: 0.1,
    floor: -84,
    intro: 2.4,
    set(d) {
      const key = d.grains.map((g) => g.id).join();
      data = d;
      if (key !== same) {
        same = key;
        build(d);
      }
    },
    step(f: Frame) {
      if (!grains || !data) return;
      paint(f.still ? 1 : 1 - Math.exp(-7 * f.dt));
      const n = order.length;
      // Fallen ones pile up in the order they fell.
      let down = 0;
      for (let i = 0; i < n; i++) {
        const g = data.grains[order[i]];
        const to = g.archived || g.until <= data.day ? 1 : 0;
        const rate = to > fell[i] ? 0.95 : 1.9;
        fell[i] = f.still ? to : clamp(fell[i] + Math.sign(to - fell[i]) * rate * f.dt, Math.min(fell[i], to), Math.max(fell[i], to));
        const spot = fell[i] > 0 ? low[Math.min(down++, low.length - 1)] : null;
        const from = top[i];
        const k = fell[i];
        if (!spot || k <= 0) p.copy(from);
        else if (k >= 1) p.copy(spot);
        else if (k < 0.4) {
          // Slide to the neck...
          const a = k / 0.4;
          p.lerpVectors(from, neck.set(0, NECK, 0), a * a);
        } else {
          // ...and drop.
          const a = (k - 0.4) / 0.6;
          p.set(spot.x * a ** 2.4, lerp(NECK, spot.y, a * a), spot.z * a ** 2.4);
        }
        // They pour in when the page opens.
        if (f.grow < 1) {
          const late = clamp(f.grow * 1.5 - (p.y / TALL + 1) * 0.25, 0, 1);
          p.y += (1 - late) ** 2 * 46;
          m.makeScale(r * late, r * late, r * late).setPosition(p);
        } else m.makeScale(r, r, r).setPosition(p);
        grains.setMatrixAt(i, m);
      }
      grains.instanceMatrix.needsUpdate = true;
    },
    *spots() {
      if (!data) return;
      let down = 0;
      for (let i = 0; i < order.length; i++) yield [data.grains[order[i]].id, fell[i] >= 1 ? low[Math.min(down++, low.length - 1)] : top[i]];
    },
  };
}

