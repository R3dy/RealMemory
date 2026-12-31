import * as THREE from 'three';
import { COLORS, STUDIO } from '../glsl';
import { clamp, ease, GOLD, Lights, RED, smooth, STEEL, TONES, type Frame, type Piece } from '../kit';
import type { HelixData } from '../types';

/**
 * Every memory as one rung of a double helix, oldest at one end and newest at
 * the other. The two halves of a rung reach for each other: they meet when the
 * memory is at full strength. A filter takes the other rungs out and closes
 * the gaps; the open memory turns to face you in red.
 */

const R = 15;
/** Along the axis: between two rungs, and for one full turn. */
const GAP = 3.3;
const TURN = 46;
const TWIST = (Math.PI * 2) / TURN;
/** How far to each side it can be seen, in units. */
const REACH = 104;
const MOST = Math.ceil((REACH / GAP) * 2) + 4;
/** Rungs a second it passes by on its own. */
const DRIFT = 0.55;
/** Rungs between the end of the strand and the middle of the picture. */
const EDGE = 9;

interface Rung {
  id: string;
  tone: number;
  strength: number;
  archived: boolean;
  /** Where it is in the row, and where it goes. */
  at: number;
  to: number;
  show: number;
  want: number;
  hot: number;
  link: number;
}

/** A flat band that winds around the axis. */
function band(phase: number): THREE.BufferGeometry {
  const long = 560;
  const round = 20;
  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const r = new THREE.Vector3();
  const t = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i <= long; i++) {
    const x = (i / long - 0.5) * 2 * REACH;
    const a = x * TWIST + phase;
    r.set(0, Math.sin(a), Math.cos(a));
    t.set(1 / (R * TWIST), Math.cos(a), -Math.sin(a)).normalize();
    b.crossVectors(t, r).normalize();
    for (let j = 0; j <= round; j++) {
      const c = Math.cos((j / round) * Math.PI * 2);
      const s = Math.sin((j / round) * Math.PI * 2);
      const w = 2.7 * Math.sign(c) * Math.abs(c) ** 0.55;
      const h = 0.62 * Math.sign(s) * Math.abs(s) ** 0.55;
      pos.push(x + b.x * w + r.x * h, r.y * (R + h) + b.y * w, r.z * (R + h) + b.z * w);
      const nw = (Math.sign(c) * Math.abs(c) ** 1.45) / 2.7;
      const nh = (Math.sign(s) * Math.abs(s) ** 1.45) / 0.62;
      const k = Math.hypot(nw, nh) || 1;
      nor.push((b.x * nw + r.x * nh) / k, (b.y * nw + r.y * nh) / k, (b.z * nw + r.z * nh) / k);
      if (i < long && j < round) {
        const p = i * (round + 1) + j;
        index.push(p, p + round + 1, p + 1, p + 1, p + round + 1, p + round + 2);
      }
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    .setIndex(index);
}

const FADE = /* glsl */ `
  uniform vec2 uEnds;
  float seen(float x) {
    float a = smoothstep(${REACH.toFixed(1)}, ${(REACH * 0.42).toFixed(1)}, abs(x));
    return a * a * smoothstep(uEnds.x - 34.0, uEnds.x, x) * smoothstep(uEnds.y + 34.0, uEnds.y, x);
  }
`;

export default function helix(): Piece<HelixData> {
  const root = new THREE.Group();
  const lean = new THREE.Group();
  lean.rotation.z = 0.075;
  const wind = new THREE.Group();
  lean.add(wind);
  root.add(lean);
  const ends = { value: new THREE.Vector2(-REACH, REACH) };
  const grow = { value: 0 };

  const steel = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uEnds: ends, uGrow: grow },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vX; varying vec3 vR;
      void main() {
        vX = position.x;
        vR = vec3(0.0, normalize(position.yz));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COLORS}
      ${STUDIO}
      ${FADE}
      uniform float uGrow;
      varying vec3 vN; varying vec3 vV; varying float vX; varying vec3 vR;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        float f = 1.0 - clamp(abs(dot(n, v)), 0.0, 1.0);
        vec3 m = min(studio(reflect(-v, n), 0.16), vec3(1.5));
        vec3 c = NIGHT * 0.12 + m * (0.17 + 0.60 * pow(f, 3.0));
        c += RED * pow(f, 2.4) * smoothstep(-0.5, 0.9, n.x) * 0.95;
        c += RED * 0.035 * (0.4 + 0.6 * f);
        float a = seen(vX) * smoothstep(0.0, 0.25, uGrow * 1.3 - abs(vX) / ${REACH.toFixed(1)});
        gl_FragColor = vec4(mix(PAGE, c, a), 1.0);
      }
    `,
  });
  for (const phase of [0, Math.PI]) {
    const m = new THREE.Mesh(band(phase), steel);
    m.frustumCulled = false;
    wind.add(m);
  }

  // Two rods per rung, one from each band.
  const rod = new THREE.CapsuleGeometry(1, 1, 6, 14);
  rod.translate(0, 0.5, 0);
  const tint = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2 * 4), 4);
  rod.setAttribute('aTint', tint);
  const size = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2 * 2), 2);
  rod.setAttribute('aSize', size);
  const rods = new THREE.InstancedMesh(
    rod,
    new THREE.ShaderMaterial({
      uniforms: { uEnds: ends },
      vertexShader: /* glsl */ `
        attribute vec4 aTint;
        attribute vec2 aSize;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying float vX; varying float vK;
        void main() {
          vTint = aTint;
          vK = clamp(position.y, 0.0, 1.0);
          // The round ends keep their shape, however long the rod is.
          vec3 at = vec3(position.x * aSize.x, vK * aSize.y + (position.y - vK) * aSize.x, position.z * aSize.x);
          vec4 p = instanceMatrix * vec4(at, 1.0);
          vX = p.x;
          vec4 mv = modelViewMatrix * p;
          vN = normalize(normalMatrix * (mat3(instanceMatrix) * normal));
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        uniform vec2 uEnds;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying float vX; varying float vK;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          // Coloured glass with a light that gets stronger toward the tip.
          vec3 m = min(studio(reflect(-v, n), 0.05), 1.6) * (0.04 + 0.7 * pow(1.0 - f, 4.0));
          float k = vK * vK;
          float core = f * f * f;
          vec3 c = vTint.rgb * (0.07 + (0.16 + 1.25 * k) * vTint.a) * (0.25 + 0.75 * f);
          c += mix(vTint.rgb, vec3(1.0), 0.45) * core * k * k * vTint.a * 1.15;
          c += m;
          float a = smoothstep(${REACH.toFixed(1)}, ${(REACH * 0.42).toFixed(1)}, abs(vX));
          gl_FragColor = vec4(mix(PAGE, c, a * a), 1.0);
        }
      `,
    }),
    MOST * 2,
  );
  rods.frustumCulled = false;
  wind.add(rods);
  const tips = new Lights(MOST * 2 + 1);
  wind.add(tips.points);

  // Threads from the open memory to the ones it is linked with.
  const THREADS = 16;
  const BITS = 40;
  const threads = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(THREADS * BITS * 6), 3)),
    new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  threads.frustumCulled = false;
  wind.add(threads);

  let rungs: Rung[] = [];
  let by = new Map<string, Rung>();
  let shown = 0;
  let centre = 0;
  let goal: number | null = null;
  let way = -1;
  let speed = 0;
  let push = 0;
  let turn = 0;
  let at: string | null = null;
  let linked: readonly string[] = [];
  let lit: ReadonlySet<string> | null = null;
  let first = true;

  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const from = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const tone = new THREE.Color();
  const spot = new THREE.Vector3();
  const low = () => Math.min(EDGE, (shown - 1) / 2);
  const high = () => Math.max(shown - 1 - EDGE, (shown - 1) / 2);

  return {
    root,
    half: { w: 41, h: 21 },
    rest: { yaw: -0.3, pitch: 0.1 },
    tip: [-0.6, 0.6],
    sway: 0.05,
    intro: 2,
    bloom: 0.5,
    set(d) {
      const fresh = d.rungs.map((r, i): Rung => by.get(r.id) ?? { ...r, at: i, to: i, show: 0, want: 1, hot: 0, link: 0 });
      d.rungs.forEach((r, i) => Object.assign(fresh[i], { tone: r.tone, strength: r.strength, archived: r.archived }));
      rungs = fresh;
      by = new Map(rungs.map((r) => [r.id, r]));
      // Close the gaps: what a filter takes out waits where its neighbours meet.
      let n = 0;
      for (const r of rungs) {
        r.want = !d.lit || d.lit.has(r.id) ? 1 : 0;
        r.to = r.want ? n++ : n - 0.5;
        if (first) r.at = r.to;
      }
      shown = n;
      if (first || d.lit !== lit) {
        goal = high();
        way = -1;
        if (first) centre = goal;
      }
      if (d.at !== at && d.at) goal = by.get(d.at)?.to ?? goal;
      if (d.at !== at && !d.at) goal = null;
      if (rungs.length) first = false;
      lit = d.lit;
      at = d.at;
      linked = d.linked;
    },
    slide(dx) {
      push -= dx / GAP;
      goal = null;
    },
    step(f: Frame) {
      grow.value = ease(f.grow);
      const now = at ? by.get(at) : undefined;
      if (now && goal !== null) goal = now.to;
      if (push) {
        centre += push;
        speed = clamp(push / Math.max(f.dt, 0.008), -40, 40);
        push = 0;
      } else if (goal !== null) {
        centre = f.still ? goal : smooth(centre, goal, 3.2, f.dt);
        speed = 0;
        if (!now && Math.abs(centre - goal) < 0.05) goal = null;
      } else {
        centre += speed * f.dt;
        speed *= Math.exp(-2.2 * f.dt);
        if (!now && !f.still) centre += way * DRIFT * f.dt * clamp(f.t - 2, 0, 1);
      }
      if (centre <= low()) way = 1;
      if (centre >= high()) way = -1;
      centre = clamp(centre, Math.min(low(), high()), Math.max(low(), high()));

      if (now) {
        // The open one stands upright, seen from its side.
        const a = (now.at - centre) * GAP * TWIST;
        const need = Math.PI / 2 - a + Math.round((turn + a - Math.PI / 2) / Math.PI) * Math.PI;
        turn = f.still ? need : smooth(turn, need, 3, f.dt);
      } else if (!f.still) turn -= f.dt * 0.16;
      wind.rotation.x = -turn;

      const k = f.still ? 1 : 1 - Math.exp(-4.5 * f.dt);
      let i = 0;
      const links = new Set(linked);
      let left = Infinity;
      let right = -Infinity;
      for (const r of rungs) {
        r.at += (r.to - r.at) * k;
        r.show += (r.want - r.show) * k;
        r.hot += ((r.id === at ? 1 : 0) - r.hot) * k;
        r.link += ((links.has(r.id) ? 1 : 0) - r.link) * k;
        const x = (r.at - centre) * GAP;
        if (r.want) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
        if (Math.abs(x) > REACH || r.show < 0.01 || i >= MOST) continue;
        const a = x * TWIST;
        const built = ease(f.grow * 2.2 - 0.5 - (Math.abs(x) / REACH) * 0.7);
        const quiet = now ? 1 - 0.62 * (1 - Math.max(r.hot, r.link)) : 1;
        const power = r.archived ? 0.1 : (0.35 + 0.65 * r.strength) * quiet;
        const long = (R - 1.6) * clamp(r.archived ? 0.18 : 0.16 + 0.84 * r.strength, 0, 1);
        const len = THREE.MathUtils.lerp(long, R - 0.4, r.hot) * r.show * built;
        const thick = (0.62 + 0.28 * r.strength) * r.show * (1 + r.hot * 0.9);
        tone.copy(r.archived ? STEEL : TONES[r.tone]).lerp(GOLD, r.link * 0.8).lerp(RED, r.hot);
        for (const s of [1, -1]) {
          dir.set(0, Math.sin(a) * s, Math.cos(a) * s);
          from.copy(dir).multiplyScalar(R - 0.4).setX(x);
          quat.setFromUnitVectors(up, dir.negate());
          m4.compose(from, quat, scale.set(1, 1, 1));
          size.setXY(i * 2 + (s < 0 ? 1 : 0), thick, Math.max(0.001, len));
          rods.setMatrixAt(i * 2 + (s < 0 ? 1 : 0), m4);
          tint.setXYZW(i * 2 + (s < 0 ? 1 : 0), tone.r, tone.g, tone.b, power * (1 + r.hot * 1.4));
          const seen = THREE.MathUtils.smoothstep(REACH - Math.abs(x), 0, REACH * 0.58) ** 2;
          tips.put(i * 2 + (s < 0 ? 1 : 0), from.addScaledVector(dir, len), tone, 5 + r.strength * 6 + r.hot * 8, power * seen * r.show * built * 0.8);
        }
        i++;
      }
      rods.count = i * 2;
      rods.instanceMatrix.needsUpdate = true;
      tint.needsUpdate = true;
      size.needsUpdate = true;
      for (let j = i * 2; j < tips.count; j++) tips.put(j, from.set(0, 0, 0), RED, 0, 0);
      if (now) tips.put(tips.count - 1, from.set((now.at - centre) * GAP, 0, 0), RED, 34, now.hot * 0.9);
      tips.flush(f);
      ends.value.set(Number.isFinite(left) ? left : 0, Number.isFinite(right) ? right : 0);

      // Threads
      const p = threads.geometry.attributes.position as THREE.BufferAttribute;
      let o = 0;
      if (now) {
        const x0 = (now.at - centre) * GAP;
        for (const id of linked.slice(0, THREADS)) {
          const r = by.get(id);
          if (!r || r.show < 0.5) continue;
          const x1 = clamp((r.at - centre) * GAP, -REACH * 1.2, REACH * 1.2);
          const high1 = 4 + Math.min(12, Math.abs(x1 - x0) * 0.18);
          for (let j = 0; j < BITS; j++) {
            for (const e of [j, j + 1]) {
              const u = e / BITS;
              // In the plane of the open rung, so the thread faces you.
              const w = Math.sin(u * Math.PI) * high1;
              const a = x0 * TWIST;
              p.setXYZ(o++, x0 + (x1 - x0) * u, Math.sin(a) * w, Math.cos(a) * w);
            }
          }
        }
        threads.material.opacity = now.hot * 0.75;
      }
      threads.geometry.setDrawRange(0, o);
      p.needsUpdate = true;
    },
    *spots() {
      // `wind` and `lean` turn inside `root`, so their part is added here.
      wind.updateMatrix();
      lean.updateMatrix();
      m4.multiplyMatrices(lean.matrix, wind.matrix);
      for (const r of rungs) {
        const x = (r.at - centre) * GAP;
        if (Math.abs(x) > REACH * 0.8 || r.show < 0.5) continue;
        const a = x * TWIST;
        for (const s of [0, 0.5, -0.5, 1, -1]) yield [r.id, spot.set(x, Math.sin(a) * R * s, Math.cos(a) * R * s).applyMatrix4(m4)];
      }
    },
  };
}
