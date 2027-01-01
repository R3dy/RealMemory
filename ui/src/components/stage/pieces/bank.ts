import * as THREE from 'three';
import { COLORS, STUDIO } from '../glsl';
import { clamp, ease, GOLD, Lights, metal, RED, smooth, STEEL, TONES, type Frame, type Piece } from '../kit';
import { BANK_MOST, type BankData } from '../types';

/**
 * Memories: the bank they are kept in. Every memory is a glass plate around a
 * glowing core, in the order they came: the oldest at the bottom, the newest
 * on top. The edge has the colour of its kind and is as bright as the memory
 * is strong. A search pushes the plates it found out of the drum; the one you
 * point at comes all the way out, with threads to what it is linked with. A
 * sideways drag spins the drum.
 */

const IN = 12;
const LONG = 11;
const OUT = IN + LONG;
const TALL = 30;
const SEAM = 1.5;
/** Where the open plate comes out: to the right of the front. */
const DESK = 0.86;
const THREADS = 14;
const BITS = 36;

interface Plate {
  id: string;
  a: number;
  y: number;
  tone: number;
  strength: number;
  archived: boolean;
  /** How far out it is, how bright, and whether it is the open one or linked with it. */
  out: number;
  lit: number;
  hot: number;
  link: number;
}

export default function bank(): Piece<BankData> {
  const root = new THREE.Group();
  const drum = new THREE.Group();
  root.add(drum);
  const u = { uGrow: { value: 0 }, uHigh: { value: 10 }, uThick: { value: 0.4 }, uFar: { value: 200 }, uTime: { value: 0 } };

  const box = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = box.index;
  g.attributes = { ...box.attributes };
  const where = new THREE.InstancedBufferAttribute(new Float32Array(BANK_MOST * 4), 4);
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(BANK_MOST * 4), 4);
  g.setAttribute('aAt', where).setAttribute('aTint', tint);
  g.instanceCount = 0;
  const plates = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `
        attribute vec4 aAt; // angle, height, how far out, open
        attribute vec4 aTint; // colour, light
        uniform float uGrow; uniform float uHigh; uniform float uThick;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying vec3 vAt; varying vec3 vFace; varying float vOpen; varying float vDeep; varying float vSeed;
        void main() {
          float s = sin(aAt.x), c = cos(aAt.x);
          vec3 dir = vec3(s, 0.0, c), side = vec3(c, 0.0, -s);
          // They come out of the core one after the other.
          float built = smoothstep(0.0, 0.35, uGrow * 1.35 - fract(aAt.x / 6.2832) * 0.75 - 0.2);
          float r = ${IN.toFixed(1)} + aAt.z + position.x * ${LONG.toFixed(1)} - (1.0 - built) * 7.0;
          vec3 p = dir * r + side * position.z * uThick * (1.0 + aAt.w * 0.9) + vec3(0.0, aAt.y + position.y * uHigh, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * (dir * normal.x + side * normal.z + vec3(0.0, normal.y, 0.0)));
          vV = normalize(-mv.xyz);
          vTint = vec4(aTint.rgb, aTint.a * built);
          vAt = vec3(position.x, position.y, position.z);
          vFace = normal;
          vOpen = aAt.w;
          vDeep = -mv.z;
          vSeed = aAt.x * 57.3 + aAt.y;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        uniform float uFar;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying vec3 vAt; varying vec3 vFace; varying float vOpen; varying float vDeep; varying float vSeed;
        float rnd(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
        void main() {
          vec3 n = normalize(vN), v = normalize(vV);
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float k = vAt.x;
          vec3 lamps = min(studio(reflect(-v, n), 0.03), 1.6);
          vec3 c = NIGHT * 0.25 + lamps * vec3(0.55, 1.0, 1.0) * (0.03 + 0.42 * pow(f, 3.0));
          // Light goes in at the core and comes out at the edge, the way it does in acrylic.
          float edge = step(0.5, vFace.x);
          float rim = max(smoothstep(0.455, 0.5, abs(vAt.y)), smoothstep(0.965, 1.0, k));
          c += vTint.rgb * vTint.a * (pow(k, 4.0) * 0.40 + rim * 0.62 * k * k);
          c += RED * pow(1.0 - k, 4.0) * 0.22;
          // Lines of writing on the glass. They are read on the open one.
          float row = (0.5 - vAt.y) * 9.0;
          float line = step(0.30, fract(row)) * step(fract(row), 0.62) * step(0.8, row) * step(row, 7.9);
          float ends = step(0.13, k) * step(k, 0.52 + 0.36 * rnd(floor(row) + floor(vSeed)));
          c += mix(vTint.rgb, vec3(1.0), 0.55) * line * ends * abs(vFace.z) * (0.03 + 0.42 * vOpen) * vTint.a;
          c = mix(c, vTint.rgb * vTint.a * 1.7 + vec3(1.0) * vTint.a * 0.10 + lamps * 0.2, edge);
          // The far side of the drum sinks into the dark.
          float near = smoothstep(uFar + 22.0, uFar - 20.0, vDeep);
          gl_FragColor = vec4(mix(PAGE, c, 0.16 + 0.84 * near), 1.0);
        }
      `,
    }),
  );
  plates.frustumCulled = false;
  drum.add(plates);

  // ---- the frame: a core with light in it, and steel rings above, below and between the storeys
  const steel = metal(0x7d868e, 0.24);
  const dark = metal(0x262c32, 0.34);
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(IN - 2.6, IN - 2.6, TALL + 4, 64, 1, true),
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec2 vU; void main() { vU = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform float uGrow; uniform float uTime;
        varying vec3 vN; varying vec3 vV; varying vec2 vU;
        void main() {
          float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          float band = 0.65 + 0.35 * sin(vU.y * 26.0 - uTime * 0.7);
          float rib = smoothstep(0.12, 0.3, abs(fract(vU.x * 24.0) - 0.5));
          gl_FragColor = vec4((RED * (0.22 + 0.9 * f * f) * band + FLAME * 0.35 * pow(f, 6.0)) * mix(0.25, 1.0, rib) * uGrow, 1.0);
        }
      `,
    }),
  );
  root.add(core);
  const ring = (r0: number, r1: number, h: number) =>
    new THREE.LatheGeometry([[r0, 0], [r1 - 0.5, 0], [r1, 0.5], [r1, h - 0.5], [r1 - 0.5, h], [r0, h], [r0, 0]].flatMap(([x, y], i) => (i ? [new THREE.Vector2(x, y), new THREE.Vector2(x, y + 1e-4)] : [new THREE.Vector2(x, y)])), 128);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(RED).multiplyScalar(0.9) });
  const frame = new THREE.Group();
  root.add(frame);
  const buildFrame = (floors: number, high: number) => {
    for (const m of frame.children as THREE.Mesh[]) m.geometry.dispose();
    frame.clear();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const x = new THREE.Mesh(geo, m);
      x.position.y = y;
      frame.add(x);
    };
    const half = (floors * high + (floors - 1) * SEAM) / 2;
    add(ring(4, OUT + 1.6, 2), dark, -half - 2.6);
    add(ring(OUT + 0.4, OUT + 2.4, 0.9), steel, -half - 1.6);
    add(ring(5.5, IN + 1.6, 1.8), dark, half + 0.8);
    add(ring(IN + 0.4, IN + 2.3, 0.8), steel, half + 1);
    add(new THREE.CylinderGeometry(5.6, 5.6, 0.6, 48), lamp, half + 2.2);
    add(ring(5.2, 6.4, 1.2), steel, half + 2);
    for (let i = 1; i < floors; i++) add(ring(IN - 1, IN + 3.4, 0.7), steel, -half + i * (high + SEAM) - SEAM / 2 - 0.35);
    core.scale.y = (half * 2 + 3) / (TALL + 4);
    return half;
  };

  const glow = new Lights(3 + 24);
  root.add(glow.points);
  const threads = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(THREADS * BITS * 6), 3)),
    new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  threads.frustumCulled = false;
  drum.add(threads);

  let list: Plate[] = [];
  let by = new Map<string, Plate>();
  let data: BankData | null = null;
  let links = new Set<string>();
  let half = TALL / 2;
  let built = '';
  let spin = 0;
  let goal: number | null = null;
  let speed = 0;
  let push = 0;
  const spot = new THREE.Vector3();
  const c = new THREE.Color();
  const near = (to: number) => spin + Math.atan2(Math.sin(to - spin), Math.cos(to - spin));
  /** The outer edge of a plate, in the drum's own coordinates. */
  const tip = (p: Plate, more = 0) => spot.set(Math.sin(p.a) * (OUT + p.out + more), p.y, Math.cos(p.a) * (OUT + p.out + more));

  return {
    root,
    half: { w: 35, h: 23 },
    rest: { yaw: 0, pitch: 0.36 },
    tip: [0.02, 1.1],
    floor: -TALL / 2 - 4,
    sway: 0.05,
    intro: 2.2,
    bloom: 0.5,
    set(d) {
      const rows = d.plates.slice(-BANK_MOST);
      const n = rows.length;
      const floors = n <= 90 ? 1 : n <= 260 ? 2 : n <= 620 ? 3 : n <= 1000 ? 4 : 5;
      const per = Math.max(1, Math.ceil(n / floors));
      const high = floors === 1 ? 22 : (TALL - (floors - 1) * SEAM) / floors;
      const key = `${floors}`;
      if (key !== built) {
        half = buildFrame(floors, high);
        built = key;
      }
      u.uHigh.value = high;
      u.uThick.value = clamp(((Math.PI * 2 * IN) / per) * 0.55, 0.14, 1.5);
      const old = by;
      list = rows.map((r, i): Plate => {
        const place = { a: ((i % per) / per) * Math.PI * 2, y: -half + high / 2 + Math.floor(i / per) * (high + SEAM), tone: r.tone, strength: r.strength, archived: r.archived };
        const was = old.get(r.id);
        return was ? Object.assign(was, place) : { id: r.id, out: 0, lit: 0, hot: 0, link: 0, ...place };
      });
      by = new Map(list.map((p) => [p.id, p]));
      if (d.at && (d.at !== data?.at || !old.size)) {
        const p = by.get(d.at);
        if (p) goal = DESK - p.a;
        if (p && !data?.at) spin = goal! - 1.2;
      }
      links = new Set(d.linked);
      data = d;
      g.instanceCount = list.length;
    },
    slide(dx) {
      push += dx / OUT;
      goal = null;
    },
    step(f: Frame) {
      u.uTime.value = f.still ? 0 : f.t;
      u.uGrow.value = f.grow;
      u.uFar.value = f.camera.position.z;
      if (push) {
        spin += push;
        speed = clamp(push / Math.max(f.dt, 0.008), -5, 5);
        push = 0;
      } else if (goal !== null) {
        spin = f.still ? goal : smooth(spin, near(goal), 3, f.dt);
        speed = 0;
      } else {
        spin += speed * f.dt;
        speed *= Math.exp(-1.6 * f.dt);
      }
      drum.rotation.y = spin;
      const k = f.still ? 1 : 1 - Math.exp(-6 * f.dt);
      const lit = data?.lit ?? null;
      list.forEach((p, i) => {
        const found = !lit || lit.has(p.id);
        const hot = p.id === data!.at ? 1 : 0;
        const link = links.has(p.id) ? 1 : 0;
        p.hot += (hot - p.hot) * k;
        p.link += (link - p.link) * k;
        p.out += ((hot ? 11 : link ? 4.5 : p.archived && !lit ? -4 : lit && found ? 4 : lit ? -1.5 : 0) - p.out) * k;
        p.lit += ((found ? (p.archived ? 0.10 : 0.22 + 0.78 * p.strength) : 0.05) - p.lit) * k;
        where.setXYZW(i, p.a, p.y, p.out, p.hot);
        c.copy(p.archived ? STEEL : TONES[p.tone]).lerp(GOLD, p.link * 0.7);
        tint.setXYZW(i, c.r, c.g, c.b, p.lit + p.hot * 0.7 + p.link * 0.4);
      });
      where.needsUpdate = tint.needsUpdate = true;

      glow.put(0, spot.set(0, half + 1, 0), RED, 0, 0);
      glow.put(1, spot.set(0, 0, 0), RED, 92, 0.16 * f.grow);
      const now = data?.at ? by.get(data.at) : undefined;
      const turned = (v: THREE.Vector3) => v.applyAxisAngle(THREE.Object3D.DEFAULT_UP, spin);
      if (now) glow.put(2, turned(tip(now, 0.4)), TONES[now.tone], 30, 0.16 * now.hot * f.grow);
      else glow.put(2, spot.set(0, 0, 0), RED, 0, 0);

      // Threads around the outside, from the open plate to the ones it is linked with.
      const at = threads.geometry.attributes.position as THREE.BufferAttribute;
      let o = 0;
      let e = 3;
      if (now)
        for (const id of data!.linked.slice(0, THREADS)) {
          const p = by.get(id);
          if (!p || p === now) continue;
          const da = Math.atan2(Math.sin(p.a - now.a), Math.cos(p.a - now.a));
          const lift = 2.5 + Math.abs(da) * 2.4;
          for (let j = 0; j < BITS; j++)
            for (const t of [j / BITS, (j + 1) / BITS]) {
              const a = now.a + da * t;
              const r = OUT + now.out + (p.out - now.out) * t + Math.sin(t * Math.PI) * lift;
              at.setXYZ(o++, Math.sin(a) * r, now.y + (p.y - now.y) * t, Math.cos(a) * r);
            }
          if (e < glow.count) glow.put(e++, turned(tip(p, 0.3)), GOLD, 9, 0.7 * p.link * f.grow);
        }
      for (; e < glow.count; e++) glow.put(e, spot.set(0, 0, 0), GOLD, 0, 0);
      threads.material.opacity = (now?.hot ?? 0) * 0.7 * ease(f.grow);
      threads.geometry.setDrawRange(0, o);
      at.needsUpdate = true;
      glow.flush(f);
    },
    *spots() {
      const now = data?.at ? by.get(data.at) : undefined;
      if (now) yield [now.id, tip(now, 1).applyAxisAngle(THREE.Object3D.DEFAULT_UP, spin), 2];
      for (const p of list) {
        // What is behind the core cannot be seen, so it cannot be picked.
        if (p === now || Math.cos(p.a + spin) < 0.05) continue;
        yield [p.id, tip(p).applyAxisAngle(THREE.Object3D.DEFAULT_UP, spin), 0.4];
      }
    },
  };
}
