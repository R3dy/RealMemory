import * as THREE from 'three';
import { COLORS, NOISE, STUDIO } from '../glsl';
import { clamp, ease, GOLD, ICE, Lights, RED, seeded, smooth, STEEL, type Frame, type Piece } from '../kit';
import type { NerveData } from '../types';

/**
 * Learning: a nerve cell, because this is what learning is. Every knot on its
 * branches is a mistake it learned from, bigger the more often it happened.
 * Every fibre that arrives there is a session that made the mistake: signals
 * that arrive together build the knot. A lesson that went quiet let go of the
 * branch. When learning is off, the cell is dark.
 */

/** Where the branches go: direction, how far, how wide. The way to the lower right is for the axon. */
const ARMS: [x: number, y: number, z: number, wide: number, share: number][] = [
  [-26, 15, 4, 12, 0.2],
  [-33, -4, 6, 11, 0.16],
  [-15, -20, 8, 10, 0.13],
  [-3, 24, -4, 11, 0.15],
  [21, 19, 6, 12, 0.18],
  [34, 5, 2, 9, 0.1],
  [-8, 4, -26, 11, 0.08],
];
const PLACES = 300;
const SEATS = 60;
const FIBRES = 520;
const BITS = 20;
const R = 7.2;

interface Seat {
  at: THREE.Vector3;
  out: THREE.Vector3;
}

/** Branches grow toward the places that want one, the way dendrites do. The same cell every time. */
function grow() {
  const r = seeded(77);
  const places: THREE.Vector3[] = [];
  for (const [x, y, z, wide, share] of ARMS) {
    const n = Math.round(PLACES * share);
    for (let i = 0; i < n; i++) {
      const h = 1 - (2 * (i + 0.5)) / n;
      const a = i * 2.39996;
      const w = Math.sqrt(1 - h * h);
      const k = 0.5 + 0.5 * Math.cbrt(r());
      places.push(new THREE.Vector3(x + Math.cos(a) * w * wide * k * 1.25, y + h * wide * k * 0.85, z + Math.sin(a) * w * wide * k));
    }
  }
  interface Node {
    p: THREE.Vector3;
    up: number;
    d: number;
    kids: number[];
    pull: THREE.Vector3;
    n: number;
    r: number;
  }
  const nodes: Node[] = [];
  const add = (p: THREE.Vector3, up: number) => {
    nodes.push({ p, up, d: up < 0 ? 0 : nodes[up].d + p.distanceTo(nodes[up].p), kids: [], pull: new THREE.Vector3(), n: 0, r: 0 });
    if (up >= 0) nodes[up].kids.push(nodes.length - 1);
    return nodes.length - 1;
  };
  add(new THREE.Vector3(), -1);
  for (const [x, y, z] of ARMS) {
    let last = 0;
    const dir = new THREE.Vector3(x, y, z).normalize();
    for (let i = 1; i <= 7; i++) last = add(dir.clone().multiplyScalar(i * 1.8).add(new THREE.Vector3((r() - 0.5) * 0.7, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7)), last);
  }
  const step = 1.55;
  const near = places.map(() => ({ i: -1, d: Infinity }));
  const done = places.map(() => false);
  const look = (from: number) => {
    for (let k = 0; k < places.length; k++) {
      if (done[k]) continue;
      for (let i = Math.max(1, from); i < nodes.length; i++) {
        const d = nodes[i].p.distanceToSquared(places[k]);
        if (d < near[k].d) near[k] = { i, d };
      }
      if (near[k].d < 3) done[k] = true;
    }
  };
  look(0);
  const v = new THREE.Vector3();
  for (let round = 0; round < 48 && nodes.length < 2200; round++) {
    const from = nodes.length;
    for (const n of nodes) n.n = 0;
    places.forEach((q, k) => {
      if (done[k]) return;
      const n = nodes[near[k].i];
      if (!n.n) n.pull.set(0, 0, 0);
      n.pull.add(v.copy(q).sub(n.p).normalize());
      n.n++;
    });
    for (let i = 1; i < from; i++) {
      const n = nodes[i];
      if (!n.n) continue;
      const before = v.copy(n.p).sub(nodes[n.up].p).normalize();
      const go = n.pull.normalize().addScaledVector(before, 0.8);
      go.x += (r() - 0.5) * 0.55;
      go.y += (r() - 0.5) * 0.55;
      go.z += (r() - 0.5) * 0.55;
      add(n.p.clone().addScaledVector(go.normalize(), step), i);
    }
    if (nodes.length === from) break;
    look(from);
  }
  const P = 2.1;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.r = n.kids.length ? n.kids.reduce((s, k) => s + nodes[k].r ** P, 0) ** (1 / P) : 0.13;
  }
  const thick = Math.max(...nodes.slice(1).map((n) => n.r));
  nodes.forEach((n) => {
    n.r = 0.16 + (n.r / thick) ** 0.9 * 1.25 + 3.4 * Math.exp(-Math.max(0, n.d - 3) / 3.1);
  });

  const pos: number[] = [];
  const nor: number[] = [];
  const far: number[] = [];
  const idx: number[] = [];
  const tube = (row: { p: THREE.Vector3; r: number; d: number }[], seg: number) => {
    if (row.length < 2) return;
    const side = new THREE.Vector3(0.3, 0.2, 1);
    const t = new THREE.Vector3();
    const b = new THREE.Vector3();
    const start = pos.length / 3;
    row.forEach((n, k) => {
      t.copy(row[Math.min(row.length - 1, k + 1)].p).sub(row[Math.max(0, k - 1)].p).normalize();
      side.addScaledVector(t, -side.dot(t)).normalize();
      b.crossVectors(t, side);
      const rr = k === 0 ? Math.min(n.r, row[1].r * 1.2) : k === row.length - 1 ? 0.02 : n.r;
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const nx = side.x * Math.cos(a) + b.x * Math.sin(a);
        const ny = side.y * Math.cos(a) + b.y * Math.sin(a);
        const nz = side.z * Math.cos(a) + b.z * Math.sin(a);
        pos.push(n.p.x + nx * rr, n.p.y + ny * rr, n.p.z + nz * rr);
        nor.push(nx, ny, nz);
        far.push(n.d, n.r);
        if (k < row.length - 1 && j < seg) {
          const q = start + k * (seg + 1) + j;
          idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1);
        }
      }
    });
  };
  const open: [number, number[]][] = nodes[0].kids.map((k) => [k, [0]]);
  while (open.length) {
    const [from, lead] = open.pop()!;
    const row = [...lead, from];
    let i = from;
    while (nodes[i].kids.length) {
      const kids = [...nodes[i].kids].sort((a, b) => nodes[b].r - nodes[a].r);
      for (const k of kids.slice(1)) open.push([k, [i]]);
      i = kids[0];
      row.push(i);
    }
    tube(row.map((n) => nodes[n]), nodes[row[1]].r > 1 ? 14 : 7);
  }
  // The axon: the way out, wrapped in sheaths.
  const axon = new THREE.CatmullRomCurve3([[0, 0, 0], [5, -5, 1], [12, -12, 3], [22, -19, 2], [35, -23, -3], [52, -26, -12]].map((p) => new THREE.Vector3(...(p as [number, number, number]))));
  const sheath = (k: number) => {
    const s = (k - 0.2) * 9;
    return s < 0 ? 0 : Math.sqrt(Math.max(0, 1 - (2 * (s % 1) - 1) ** 8));
  };
  tube(Array.from({ length: 161 }, (_, i) => ({ p: axon.getPoint(i / 160), r: 0.75 + 0.95 * sheath(i / 160) + 3 * Math.exp(-i / 9), d: i * 0.42 })), 14);

  // Knots sit on tips: the first in front and far apart, so they can be told apart.
  const tips = nodes.filter((n) => !n.kids.length && n.d > 14).map((n): Seat => ({ at: n.p, out: n.p.clone().sub(nodes[n.up].p).normalize().lerp(n.p.clone().normalize(), 0.5).normalize() }));
  const seats: Seat[] = [];
  const front = (s: Seat) => 1 + clamp(s.at.z / 40, -0.45, 0.4);
  let next = tips.reduce((a, b) => (front(b) * b.at.length() > front(a) * a.at.length() ? b : a), tips[0]);
  const gap = new Map(tips.map((t) => [t, Infinity]));
  while (next && seats.length < Math.min(SEATS, tips.length)) {
    seats.push(next);
    gap.delete(next);
    let best = -1;
    const last: Seat = next;
    for (const [t, d] of gap) {
      const now = Math.min(d, Math.hypot(t.at.x - last.at.x, t.at.y - last.at.y, (t.at.z - last.at.z) * 0.4));
      gap.set(t, now);
      if (now * front(t) > best) {
        best = now * front(t);
        next = t;
      }
    }
    if (best < 0) break;
  }
  const flesh = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    .setAttribute('aFar', new THREE.Float32BufferAttribute(far, 2))
    .setIndex(idx);
  return { flesh, seats, tall: Math.max(...nodes.map((n) => n.d)) };
}

export default function nerve(): Piece<NerveData> {
  const root = new THREE.Group();
  const made = grow();
  const time = { value: 0 };
  const born = { value: 0 };
  const awake = { value: 1 };

  // ---- the cell
  const skin = new THREE.ShaderMaterial({
    uniforms: { uBorn: born, uTall: { value: made.tall }, uAwake: awake, uTime: time },
    vertexShader: /* glsl */ `
      ${NOISE}
      attribute vec2 aFar;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
      void main() {
        vP = position; vFar = aFar;
        // Flesh is never quite round.
        float lump = fbm(position * 0.45) - 0.45;
        vec3 p = position + normal * lump * min(aFar.y, 2.6) * 0.55;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COLORS}
      ${STUDIO}
      ${NOISE}
      uniform float uBorn; uniform float uTall; uniform float uAwake; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
      void main() {
        if (vFar.x > uBorn * uTall * 1.05) discard;
        vec3 v = normalize(vV);
        float e = 0.35;
        float h = fbm(vP * 0.8);
        vec3 bump = vec3(fbm(vP * 0.8 + vec3(e, 0.0, 0.0)) - h, fbm(vP * 0.8 + vec3(0.0, e, 0.0)) - h, 0.0);
        vec3 n = normalize(normalize(vN) - bump * 1.5);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        // Wet, half clear flesh with a warm light that comes from the middle of the cell.
        vec3 c = mix(vec3(0.020, 0.016, 0.020), vec3(0.075, 0.018, 0.026), h);
        float heart = exp(-vFar.x / 9.0);
        float wave = exp(-pow(fract(vFar.x / 70.0 - uTime * 0.045) * 70.0 - 35.0, 2.0) / 26.0);
        c += RED * uAwake * (0.95 * heart * (0.35 + 0.65 * (1.0 - f)) + 0.05 + 0.20 * wave * smoothstep(0.2, 1.2, vFar.y));
        c += FLAME * uAwake * 0.55 * heart * heart * pow(1.0 - f, 4.0);
        c += vec3(0.40, 0.62, 0.80) * 0.42 * pow(clamp(dot(n, normalize(vec3(-0.8, 0.45, 0.35))), 0.0, 1.0), 2.2) * (0.35 + 0.65 * f);
        c += RED * 0.75 * pow(f, 2.2) * smoothstep(-0.1, 0.9, n.x) * mix(0.25, 1.0, uAwake);
        c += min(studio(reflect(-v, n), 0.12), 1.4) * (0.05 + 0.30 * pow(f, 3.0));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const cell = new THREE.Mesh(made.flesh, skin);
  cell.frustumCulled = false;
  const body = new THREE.SphereGeometry(R, 64, 48).scale(1.12, 0.94, 0.98);
  const n = body.attributes.position.count;
  body.setAttribute('aFar', new THREE.Float32BufferAttribute(Array.from({ length: n * 2 }, (_, i) => (i % 2 ? 4 : 1.5)), 2));
  root.add(cell, new THREE.Mesh(body, skin));

  // ---- knots
  interface Knot {
    id: string;
    r: number;
    quiet: boolean;
    seat: Seat;
    at: THREE.Vector3;
    mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    hot: number;
    from: number;
    to: number;
  }
  const ball = new THREE.SphereGeometry(1, 32, 24);
  const drop = () =>
    new THREE.ShaderMaterial({
      uniforms: { uTint: { value: new THREE.Color() }, uHeat: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        uniform vec3 uTint; uniform float uHeat;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN), v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          vec3 c = mix(uTint * vec3(1.0, 0.55, 0.45), uTint, f) * (0.05 + uHeat * (0.14 + 0.9 * f * f));
          c += mix(uTint, vec3(1.0), 0.35) * pow(f, 7.0) * uHeat * 0.35;
          c += min(studio(reflect(-v, n), 0.03), 1.6) * (0.05 + 0.55 * pow(1.0 - f, 3.0));
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
  let knots: Knot[] = [];
  const lit = new Lights(SEATS + 1);
  root.add(lit.points);

  // ---- fibres: flat ribbons that always face you, thin where they come from
  const strip = new THREE.BufferGeometry();
  const at = new THREE.BufferAttribute(new Float32Array(FIBRES * BITS * 2 * 3), 3);
  const along = new THREE.BufferAttribute(new Float32Array(FIBRES * BITS * 2 * 3), 3);
  const look = new THREE.BufferAttribute(new Float32Array(FIBRES * BITS * 2 * 4), 4);
  strip.setAttribute('position', at).setAttribute('aAlong', along).setAttribute('aLook', look);
  const index: number[] = [];
  for (let i = 0; i < FIBRES; i++)
    for (let j = 0; j < BITS - 1; j++) {
      const q = (i * BITS + j) * 2;
      index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  strip.setIndex(index);
  const fibres = new THREE.Mesh(
    strip,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: time, uBorn: born, uAwake: awake, uAt: { value: -1 }, uPick: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aAlong;
        attribute vec4 aLook; // which side, how far in, rhythm, which knot
        varying vec4 vLook;
        void main() {
          vLook = aLook;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 t = normalize((modelViewMatrix * vec4(aAlong, 0.0)).xyz);
          mv.xyz += normalize(cross(t, normalize(mv.xyz))) * aLook.x * (0.05 + 0.13 * aLook.y);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform float uTime; uniform float uBorn; uniform float uAwake; uniform float uAt; uniform float uPick;
        varying vec4 vLook;
        void main() {
          float u = vLook.y;
          float mine = step(abs(vLook.w - uAt), 0.5);
          float run = fract(uTime * 0.09 + vLook.z);
          float pulse = exp(-pow((u - run * 1.25) * 11.0, 2.0));
          float soft = 1.0 - abs(vLook.x);
          float a = smoothstep(0.0, 0.7, u) * (0.13 + 0.12 * u) + pulse * 0.75 * smoothstep(0.02, 0.4, u);
          a *= mix(1.0, mix(0.22, 2.6, mine), uPick);
          gl_FragColor = vec4(mix(ICE, vec3(0.75, 0.9, 1.0), pulse * 0.5) * a * soft * smoothstep(0.62, 0.95, uBorn) * uAwake, 1.0);
        }
      `,
    }),
  );
  fibres.frustumCulled = false;
  root.add(fibres);

  let data: NerveData | null = null;
  let same = '';
  const v = new THREE.Vector3();

  function wire(d: NerveData): void {
    for (const k of knots) {
      root.remove(k.mesh);
      k.mesh.material.dispose();
    }
    const most = Math.max(1, ...d.knots.map((x) => x.times));
    const all = Math.max(1, d.knots.reduce((s, x) => s + (x.quiet ? 0 : x.sessions), 0));
    const r = seeded(9);
    let fibre = 0;
    knots = [...d.knots].sort((a, b) => Number(a.quiet) - Number(b.quiet) || b.times - a.times).slice(0, made.seats.length).map((x, i): Knot => {
      const seat = made.seats[i];
      const size = 0.95 + 2.1 * Math.sqrt(x.times / most);
      const spot = seat.at.clone().addScaledVector(seat.out, x.quiet ? size + 2.6 : size * 0.7);
      const mesh = new THREE.Mesh(ball, drop());
      mesh.position.copy(spot);
      root.add(mesh);
      const from = fibre;
      const n = x.quiet ? 0 : Math.min(FIBRES - fibre, all > FIBRES ? Math.max(1, Math.floor((x.sessions / all) * FIBRES)) : x.sessions);
      const side = new THREE.Vector3(0.2, 1, 0.3).cross(seat.out).normalize();
      const up = seat.out.clone().cross(side);
      for (let j = 0; j < n; j++, fibre++) {
        const a = j * 2.39996 + i;
        const wide = 0.25 + 0.75 * Math.sqrt((j + 0.5) / n);
        const spread = side.clone().multiplyScalar(Math.cos(a) * wide).addScaledVector(up, Math.sin(a) * wide);
        const start = spot.clone().addScaledVector(seat.out, 15 + r() * 12).addScaledVector(spread, 12 + r() * 5);
        const end = spot.clone().addScaledVector(seat.out, size * 0.5).addScaledVector(spread, size * 0.75);
        const curve = new THREE.CubicBezierCurve3(start, start.clone().lerp(end, 0.4).addScaledVector(spread, 2 + r() * 3), end.clone().addScaledVector(seat.out, 7).addScaledVector(spread, 1), end);
        const seed = r();
        for (let b = 0; b < BITS; b++) {
          const u = b / (BITS - 1);
          const p = curve.getPoint(u);
          const t = curve.getTangent(u);
          for (const s of [0, 1]) {
            const o = (fibre * BITS + b) * 2 + s;
            at.setXYZ(o, p.x, p.y, p.z);
            along.setXYZ(o, t.x, t.y, t.z);
            look.setXYZW(o, s * 2 - 1, u, seed, i);
          }
        }
      }
      return { id: x.id, r: size, quiet: x.quiet, seat, at: spot, mesh, hot: 0, from, to: fibre };
    });
    strip.setDrawRange(0, fibre * (BITS - 1) * 6);
    at.needsUpdate = along.needsUpdate = look.needsUpdate = true;
  }

  return {
    root,
    half: { w: 50, h: 34 },
    rest: { yaw: 0.05, pitch: 0.08 },
    tip: [-0.7, 0.7],
    sway: 0.12,
    intro: 3,
    bloom: 0.55,
    set(d) {
      data = d;
      const key = d.knots.map((x) => `${x.id}:${x.times}:${x.sessions}:${x.quiet}`).join();
      if (key !== same) {
        same = key;
        wire(d);
      }
    },
    step(f: Frame) {
      if (!data) return;
      time.value = f.still ? 4.2 : f.t;
      born.value = 0.03 + 0.97 * f.grow;
      awake.value = f.still ? Number(data.awake) : smooth(awake.value, data.awake ? 1 : 0, 2, f.dt);
      const u = fibres.material.uniforms;
      const pick = knots.findIndex((k) => k.id === data!.at);
      if (pick >= 0) u.uAt.value = pick;
      u.uPick.value = f.still ? Number(pick >= 0) : smooth(u.uPick.value, pick >= 0 ? 1 : 0, 6, f.dt);
      knots.forEach((k, i) => {
        const on = i === pick;
        k.hot = f.still ? Number(on) : smooth(k.hot, on ? 1 : 0, 6, f.dt);
        const up = ease(f.grow * 3.2 - 2 - ((i * 0.618) % 1) * 0.3);
        k.mesh.scale.setScalar(Math.max(0.001, k.r * up * (1 + k.hot * 0.3)));
        const m = k.mesh.material.uniforms;
        m.uTint.value.copy(k.quiet ? STEEL : GOLD).lerp(RED, k.hot);
        m.uHeat.value = (k.quiet ? 0.05 : 0.85) * (0.15 + 0.85 * awake.value) + k.hot * 0.6;
        lit.put(i, k.mesh.position, k.hot > 0.5 ? RED : k.quiet ? ICE : GOLD, k.r * (8 + k.hot * 8), (k.quiet ? k.hot * 0.6 : 0.26 + k.hot * 0.5) * up * (0.1 + 0.9 * awake.value));
      });
      for (let i = knots.length; i < SEATS; i++) lit.put(i, v.set(0, 0, 0), RED, 0, 0);
      const beat = f.still ? 0.9 : 0.85 + 0.15 * Math.sin(f.t * 1.1);
      lit.put(SEATS, v.set(0, 0, 2), RED, 62, 0.34 * beat * awake.value * f.grow);
      lit.flush(f);
    },
    *spots() {
      for (const k of knots) yield [k.id, k.at, k.r];
    },
  };
}
