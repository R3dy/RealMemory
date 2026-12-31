import * as THREE from 'three';
import { COLORS, NOISE, STUDIO } from '../glsl';
import { BONE, clamp, ease, GOLD, ICE, lerp, Lights, RED, seeded, type Frame, type Piece } from '../kit';
import type { MazeData } from '../types';

/**
 * An evaluation as a labyrinth: the same way in for both, and each light gets
 * as far as the share of the tasks it solved, one without memory and one with
 * it. Before the first evaluation the labyrinth waits, with nobody in it.
 */

const ROOM = 6.2;
const WIDE = 4.95;
const CELLS = [8, 16, 16, 32, 32, 32, 32];
const EDGE = ROOM + WIDE * CELLS.length;
const HIGH = 3.7;
const THICK = 0.36;
const ALL = Math.PI * 2;
/** The way in is at the front. */
const GATE = 8;

const mid = (k: number) => ROOM + WIDE * (k + 0.5);

/** The same labyrinth every time: one way from every place to the middle, no loops. */
function plan() {
  const r = seeded(41);
  const key = (k: number, j: number) => k * 100 + j;
  const from = new Map<number, number>();
  const inside = (k: number, j: number) => Math.floor((j * CELLS[k - 1]) / CELLS[k]);
  const around = (id: number): number[] => {
    const k = Math.floor(id / 100);
    const j = id % 100;
    const n = CELLS[k];
    const out = [key(k, (j + 1) % n), key(k, (j + n - 1) % n)];
    if (k > 0) out.push(key(k - 1, inside(k, j)));
    if (k < CELLS.length - 1) for (let i = 0; i < CELLS[k + 1]; i++) if (inside(k + 1, i) === j) out.push(key(k + 1, i));
    return out;
  };
  const start = key(0, 5);
  from.set(start, -1);
  const stack = [start];
  while (stack.length) {
    const at = stack[stack.length - 1];
    const next = around(at).filter((x) => !from.has(x));
    if (!next.length) {
      stack.pop();
      continue;
    }
    const to = next[Math.floor(r() * next.length)];
    from.set(to, at);
    stack.push(to);
  }
  const open = (a: number, b: number) => from.get(a) === b || from.get(b) === a;

  const arcs: { r: number; a: number; b: number }[] = [];
  const spokes: { a: number; r: number }[] = [];
  CELLS.forEach((n, k) => {
    for (let j = 0; j < n; j++) {
      const a = (j / n) * ALL;
      const b = ((j + 1) / n) * ALL;
      const way = k === 0 ? key(0, j) === start : open(key(k, j), key(k - 1, inside(k, j)));
      if (!way) arcs.push({ r: ROOM + WIDE * k, a, b });
      if (k === CELLS.length - 1 && j !== GATE) arcs.push({ r: EDGE, a, b });
      if (!open(key(k, j), key(k, (j + 1) % n))) spokes.push({ a: b, r: ROOM + WIDE * k });
    }
  });

  // The way from the gate to the middle, as points on circles and spokes.
  const cells: number[] = [];
  for (let at: number | undefined = key(CELLS.length - 1, GATE); at !== undefined && at >= 0; at = from.get(at)) cells.push(at);
  const angle = (id: number) => (((id % 100) + 0.5) / CELLS[Math.floor(id / 100)]) * ALL;
  const polar: [number, number][] = [[EDGE + 5, angle(cells[0])], [mid(CELLS.length - 1), angle(cells[0])]];
  for (let i = 1; i < cells.length; i++) {
    const a = Math.floor(cells[i - 1] / 100);
    const b = Math.floor(cells[i] / 100);
    const last = polar[polar.length - 1][1];
    const turn = (to: number) => last + Math.atan2(Math.sin(to - last), Math.cos(to - last));
    if (b > a) polar.push([mid(a), turn(angle(cells[i]))]);
    if (b !== a) polar.push([mid(b), polar[polar.length - 1][1]]);
    if (b <= a) polar.push([mid(b), turn(angle(cells[i]))]);
  }
  polar.push([0.1, polar[polar.length - 1][1]]);
  const raw: THREE.Vector2[] = [];
  for (let i = 1; i < polar.length; i++) {
    const [r0, a0] = polar[i - 1];
    const [r1, a1] = polar[i];
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(r1 - r0), Math.abs(a1 - a0) * r0) / 0.4));
    for (let j = 0; j < n; j++) {
      const rr = lerp(r0, r1, j / n);
      const aa = lerp(a0, a1, j / n);
      raw.push(new THREE.Vector2(Math.cos(aa) * rr, Math.sin(aa) * rr));
    }
  }
  // Round the corners.
  const path = raw.map((_, i) => {
    const p = new THREE.Vector2();
    let n = 0;
    for (let j = -5; j <= 5; j++) {
      const q = raw[i + j];
      if (q) {
        p.add(q);
        n++;
      }
    }
    return p.divideScalar(n);
  });
  return { arcs, spokes, path };
}

/** Walls with a round top edge that catches light. */
function walls(arcs: { r: number; a: number; b: number }[], spokes: { a: number; r: number }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  // Half a cross-section: out to the side, up, over the top.
  const shape: [number, number, number, number][] = [
    [-THICK, 0, -1, 0],
    [-THICK, HIGH - 0.22, -1, 0],
    [-THICK + 0.07, HIGH - 0.06, -0.7, 0.7],
    [-THICK + 0.22, HIGH, 0, 1],
    [THICK - 0.22, HIGH, 0, 1],
    [THICK - 0.07, HIGH - 0.06, 0.7, 0.7],
    [THICK, HIGH - 0.22, 1, 0],
    [THICK, 0, 1, 0],
  ];
  const run = (row: { x: number; z: number; nx: number; nz: number }[]) => {
    const start = pos.length / 3;
    row.forEach((p, i) => {
      for (const [o, y, n, u] of shape) {
        pos.push(p.x + p.nx * o, y, p.z + p.nz * o);
        nor.push(p.nx * n, u, p.nz * n);
      }
      if (!i) return;
      for (let j = 0; j < shape.length - 1; j++) {
        const q = start + (i - 1) * shape.length + j;
        idx.push(q, q + 1, q + shape.length, q + 1, q + shape.length + 1, q + shape.length);
      }
    });
    // Close both ends.
    for (const [at, s] of [[row[0], -1], [row[row.length - 1], 1]] as const) {
      const from = pos.length / 3;
      for (const [o, y] of shape) {
        pos.push(at.x + at.nx * o, y, at.z + at.nz * o);
        nor.push(-at.nz * s, 0, at.nx * s);
      }
      for (let j = 1; j < shape.length - 1; j++) idx.push(from, from + j, from + j + 1);
    }
  };
  for (const { r, a, b } of arcs) {
    const n = Math.max(2, Math.ceil(((b - a) * r) / 0.9));
    const more = THICK / r;
    run(Array.from({ length: n + 1 }, (_, i) => {
      const t = lerp(a - more, b + more, i / n);
      return { x: Math.cos(t) * r, z: Math.sin(t) * r, nx: Math.cos(t), nz: Math.sin(t) };
    }));
  }
  for (const { a, r } of spokes) run([0, 1].map((i) => ({ x: Math.cos(a) * (r + i * WIDE), z: Math.sin(a) * (r + i * WIDE), nx: -Math.sin(a), nz: Math.cos(a) })));
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)).setIndex(idx);
}

const LAMPS = /* glsl */ `
  uniform vec3 uOff; uniform vec3 uOn; uniform vec2 uLive; uniform float uCore; uniform float uBorn;
  vec3 lamp(vec3 p, vec3 n, vec3 at, vec3 tint, float wide) {
    vec3 d = at - p;
    float l = length(d);
    return tint * (0.35 + 0.65 * clamp(dot(n, d / l), 0.0, 1.0)) / (1.0 + l * l / wide);
  }
  vec3 lamps(vec3 p, vec3 n) {
    return lamp(p, n, vec3(0.0, 3.5, 0.0), RED * 1.5 * uCore, 42.0)
      + lamp(p, n, uOff, ICE * 1.25 * uLive.x, 9.0)
      + lamp(p, n, uOn, GOLD * 1.7 * uLive.y, 12.0);
  }
`;

export default function maze(): Piece<MazeData> {
  const root = new THREE.Group();
  const { arcs, spokes, path } = plan();
  const lamps = { uOff: { value: new THREE.Vector3() }, uOn: { value: new THREE.Vector3() }, uLive: { value: new THREE.Vector2() }, uCore: { value: 1 }, uBorn: { value: 0 } };
  const base = new THREE.Group();
  base.position.y = -2;
  root.add(base);

  const wall = new THREE.Mesh(
    walls(arcs, spokes),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: lamps,
      vertexShader: /* glsl */ `
        uniform float uBorn;
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO;
        void main() {
          // It rises from the middle outward.
          float k = smoothstep(0.0, 0.3, uBorn * 1.3 - length(position.xz) / ${EDGE.toFixed(1)});
          vP = vec3(position.x, position.y * k - 0.05 * (1.0 - k), position.z);
          vO = normal;
          vec4 mv = modelViewMatrix * vec4(vP, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        ${LAMPS}
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          if (dot(n, v) < 0.0) n = -n;
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float top = smoothstep(0.5, 0.95, vO.y);
          vec3 c = NIGHT * 0.16 + min(studio(reflect(-v, n), 0.14), 1.3) * (0.20 + 0.6 * pow(f, 3.0)) * (0.35 + 0.65 * vP.y / ${HIGH.toFixed(1)});
          c += lamps(vP, normalize(vO)) * mix(0.55, 0.30, top);
          // The edge on top glows, warmer toward the middle.
          float r = length(vP.xz) / ${EDGE.toFixed(1)};
          c += top * mix(RED * 0.9, mix(STEEL * 0.17, EMBER * 0.8, smoothstep(-0.6, 1.0, vP.x / ${EDGE.toFixed(1)})), smoothstep(0.08, 0.75, r));
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  wall.frustumCulled = false;
  base.add(wall);

  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(EDGE + 1.6, EDGE + 1.6, 1.6, 160, 1).translate(0, -0.8, 0),
    new THREE.ShaderMaterial({
      uniforms: lamps,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO; void main() { vP = position; vO = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        ${NOISE}
        ${LAMPS}
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float side = step(abs(vO.y), 0.5);
          float worn = 0.7 + 0.6 * fbm(vP * 0.5);
          vec3 c = NIGHT * 0.10 * worn + min(studio(reflect(-v, n), 0.12), 1.2) * mix(0.012 * worn, 0.45, side) * (0.4 + pow(f, 2.0));
          c += lamps(vP, vO) * 0.26 * worn * (1.0 - side);
          c += side * RED * 0.5 * smoothstep(0.0, 1.0, n.x);
          gl_FragColor = vec4(c * smoothstep(0.0, 0.2, uBorn), 1.0);
        }
      `,
    }),
  );
  base.add(floor);

  // How far along the way each point is.
  const far = [0];
  for (let i = 1; i < path.length; i++) far.push(far[i - 1] + path[i].distanceTo(path[i - 1]));
  const long = far[far.length - 1];
  const place = (k: number, lane: number, y: number, out: THREE.Vector3) => {
    const d = clamp(k, 0, 1) * long;
    let lo = 0;
    let hi = far.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (far[m] <= d) lo = m;
      else hi = m;
    }
    const t = (d - far[lo]) / Math.max(1e-6, far[hi] - far[lo]);
    const dx = path[hi].x - path[lo].x;
    const dz = path[hi].y - path[lo].y;
    const l = Math.hypot(dx, dz) || 1;
    return out.set(lerp(path[lo].x, path[hi].x, t) - (dz / l) * lane, y, lerp(path[lo].y, path[hi].y, t) + (dx / l) * lane);
  };

  const trail = (lane: number, tint: THREE.Color) => {
    const n = 900;
    const pos: number[] = [];
    const at: number[] = [];
    const idx: number[] = [];
    const p = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      for (const s of [-1, 1]) {
        place(i / n, lane + s * 0.72, 0.07, p);
        pos.push(p.x, p.y, p.z);
        at.push(i / n, s);
      }
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const m = new THREE.Mesh(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('aAt', new THREE.Float32BufferAttribute(at, 2)).setIndex(idx),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTint: { value: tint }, uTo: { value: 0 }, uShow: { value: 0 } },
        vertexShader: 'attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec3 uTint; uniform float uTo; uniform float uShow;
          varying vec2 vAt;
          void main() {
            float d = uTo - vAt.x;
            if (d < 0.0) discard;
            float a = exp(-vAt.y * vAt.y * 5.0) - 0.007;
            float head = exp(-d * 16.0);
            gl_FragColor = vec4(mix(uTint, vec3(1.0), head * 0.35) * a * (0.62 + 1.3 * head) * uShow, 1.0);
          }
        `,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 6;
    base.add(m);
    return m;
  };
  const off = trail(-0.95, ICE);
  const on = trail(0.95, GOLD);

  // What it is all about: solving the task, in the middle.
  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(2.1, 0).scale(1, 1.5, 1),
    new THREE.ShaderMaterial({
      uniforms: { uCore: lamps.uCore },
      vertexShader: 'varying vec3 vV; varying vec3 vM; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vM = mv.xyz; vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        uniform float uCore;
        varying vec3 vV; varying vec3 vM;
        void main() {
          vec3 n = normalize(cross(dFdx(vM), dFdy(vM)));
          vec3 v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          vec3 c = RED * (0.18 + 1.1 * f * f) * uCore + min(studio(reflect(-v, n), 0.04), 2.0) * 0.6;
          c += mix(RED, vec3(1.0), 0.6) * pow(f, 8.0) * 0.6 * uCore;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  base.add(gem);

  const glow = new Lights(6);
  base.add(glow.points);
  let data: MazeData = { without: null, with: null };
  let kOff = 0;
  let kOn = 0;
  const v = new THREE.Vector3();
  const tagOff = new THREE.Vector3();
  const tagOn = new THREE.Vector3();
  const middle = new THREE.Vector3(0, 4, 0);
  /** Walks at an even pace and slows down where it ends. */
  const walk = (now: number, to: number, f: Frame) => (f.still ? to : now + clamp((to - now) * 1.6, -0.3, 0.3) * f.dt);

  return {
    root,
    half: { w: 45, h: 33 },
    rest: { yaw: 0.35, pitch: 0.88 },
    tip: [0.45, 1.45],
    sway: 0.16,
    intro: 2.4,
    set(d) {
      data = d;
    },
    step(f: Frame) {
      const go = f.grow > 0.75 || f.still;
      kOff = data.without === null ? 0 : walk(kOff, go ? data.without : 0, f);
      kOn = data.with === null ? 0 : walk(kOn, go ? data.with : 0, f);
      const aOff = data.without === null ? 0 : ease((f.grow - 0.7) / 0.3);
      const aOn = data.with === null ? 0 : ease((f.grow - 0.7) / 0.3);
      const beat = f.still ? 1 : 0.9 + 0.1 * Math.sin(f.t * 1.4);
      lamps.uBorn.value = f.grow;
      lamps.uCore.value = ease(f.grow * 1.6) * beat;
      lamps.uLive.value.set(aOff, aOn);
      place(kOff, -0.95, 1.3, lamps.uOff.value);
      place(kOn, 0.95, 1.3, lamps.uOn.value);
      off.material.uniforms.uTo.value = kOff;
      on.material.uniforms.uTo.value = kOn;
      off.material.uniforms.uShow.value = aOff;
      on.material.uniforms.uShow.value = aOn;
      gem.position.y = 4.6 + (f.still ? 0 : Math.sin(f.t * 0.7) * 0.35);
      gem.rotation.y = f.t * 0.35;
      gem.scale.setScalar(Math.max(0.001, ease(f.grow * 1.8 - 0.3)));
      glow.put(0, gem.position, RED, 34, 0.32 * lamps.uCore.value);
      glow.put(1, lamps.uOff.value, ICE, 11, 1.3 * aOff);
      glow.put(2, lamps.uOff.value, BONE, 3.6, 1.2 * aOff);
      glow.put(3, lamps.uOn.value, GOLD, 14, 1.4 * aOn);
      glow.put(4, lamps.uOn.value, BONE, 4.4, 1.3 * aOn);
      glow.put(5, v.set(0, 0, 0), RED, 0, 0);
      glow.flush(f);
      tagOff.copy(lamps.uOff.value).add(base.position);
      tagOn.copy(lamps.uOn.value).add(base.position);
    },
    *spots() {
      // Nothing has been through it yet: the middle is where to start.
      if (data.without === null && data.with === null) yield ['goal', middle, 9];
      if (data.without !== null) yield ['off', tagOff];
      if (data.with !== null) yield ['on', tagOn];
    },
  };
}
