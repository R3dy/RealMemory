import * as THREE from 'three';
import { COLORS, STUDIO } from '../glsl';
import { BONE, clamp, ease, EMBER, GOLD, ICE, Lights, RED, smooth, STEEL, type Frame, type Piece } from '../kit';
import type { HelixData } from '../types';

/**
 * Knowledge: what every agent inherits, as a double helix. Each rule is a pair
 * of rods that belong together: one band carries when it applies, the other
 * what to do then. They are bonded once the brain believes the rule, thicker
 * with every session that showed it. The halves of a hunch do not reach each
 * other yet, and a rule in doubt is broken and red.
 */

const R = 15;
/** Along the axis: between two rungs, and for one full turn. */
const GAP = 7.2;
const TURN = 46;
const TWIST = (Math.PI * 2) / TURN;
/** How far to each side it can be seen, in units. */
const REACH = 104;
const MOST = Math.ceil((REACH / GAP) * 2) + 4;
/** Rungs a second it passes by on its own. */
const DRIFT = 0.22;
/** Rungs between the end of the strand and the middle of the picture. */
const EDGE = 4;

interface Rung {
  id: string;
  stage: 'believed' | 'doubt' | 'hunch';
  support: number;
  lesson: boolean;
  /** Where it is in the row, and where it goes. */
  at: number;
  to: number;
  show: number;
  hot: number;
}

/** How far each half reaches toward the other. */
const REACHES = { believed: 1, doubt: 0.74, hunch: 0.5 };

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
  const tips = new Lights(MOST * 3 + 1);
  wind.add(tips.points);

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
    half: { w: 33, h: 20 },
    rest: { yaw: -0.3, pitch: 0.1 },
    tip: [-0.6, 0.6],
    sway: 0.05,
    intro: 2,
    bloom: 0.5,
    set(d) {
      rungs = d.rungs.map((r, i): Rung => Object.assign(by.get(r.id) ?? { at: i, show: 0, hot: 0 }, r, { to: i }));
      by = new Map(rungs.map((r) => [r.id, r]));
      shown = rungs.length;
      if (first) {
        centre = high();
        goal = null;
      }
      if (d.at !== at) goal = d.at ? by.get(d.at)?.to ?? null : null;
      if (first && goal !== null) centre = goal + 3;
      if (rungs.length) first = false;
      at = d.at;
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
        const need = Math.PI / 2 - a + Math.round((turn + a - Math.PI / 2) / (Math.PI * 2)) * Math.PI * 2;
        turn = f.still ? need : smooth(turn, need, 3, f.dt);
      } else if (!f.still) turn -= f.dt * 0.16;
      wind.rotation.x = -turn;

      const k = f.still ? 1 : 1 - Math.exp(-4.5 * f.dt);
      let i = 0;
      let left = Infinity;
      let right = -Infinity;
      for (const r of rungs) {
        r.at += (r.to - r.at) * k;
        r.show += (1 - r.show) * k;
        r.hot += ((r.id === at ? 1 : 0) - r.hot) * k;
        const x = (r.at - centre) * GAP;
        left = Math.min(left, x);
        right = Math.max(right, x);
        if (Math.abs(x) > REACH || i >= MOST) continue;
        const a = x * TWIST;
        const built = ease(f.grow * 2.2 - 0.5 - (Math.abs(x) / REACH) * 0.7) * r.show;
        const sure = clamp(r.support / 6, 0, 1);
        const power = ({ believed: 0.62 + 0.38 * sure, doubt: 0.42, hunch: 0.26 }[r.stage]) * (now ? 0.5 + 0.5 * r.hot : 1);
        const len = (R - 0.4) * REACHES[r.stage] * built;
        const thick = (r.lesson ? 0.72 : 0.95) + sure * 0.55 + r.hot * 0.45;
        for (const s of [1, -1]) {
          const o = i * 2 + (s < 0 ? 1 : 0);
          // The upper half is when it applies, the lower one what to do then.
          tone.copy(s > 0 ? ICE : BONE);
          if (r.stage === 'doubt') tone.copy(RED);
          if (r.stage === 'hunch') tone.lerp(STEEL, 0.45);
          // A broken pair has slipped out of line.
          const slip = r.stage === 'doubt' ? 0.16 * s : 0;
          dir.set(slip, Math.sin(a) * s, Math.cos(a) * s).normalize();
          from.copy(dir).multiplyScalar(R - 0.4).setX(x + slip * R);
          quat.setFromUnitVectors(up, dir.negate());
          m4.compose(from, quat, scale.set(1, 1, 1));
          size.setXY(o, thick * Math.min(1, built * 1.4), Math.max(0.001, len));
          rods.setMatrixAt(o, m4);
          tint.setXYZW(o, tone.r, tone.g, tone.b, power * (1 + r.hot * 0.5));
          const seen = THREE.MathUtils.smoothstep(REACH - Math.abs(x), 0, REACH * 0.58) ** 2;
          tips.put(o, from.addScaledVector(dir, len), tone, 7 + r.hot * 5, power * seen * built * (r.stage === 'believed' ? 0.25 : 0.75));
          // What holds them together: brighter with every session that showed it.
          if (s > 0) tips.put(MOST * 2 + i, from.set(x, 0, 0), r.stage === 'believed' ? GOLD : EMBER, r.stage === 'believed' ? 10 + sure * 12 + r.hot * 8 : 0, seen * built * (0.55 + 0.45 * sure) * (now ? 0.45 + 0.55 * r.hot : 1));
        }
        i++;
      }
      rods.count = i * 2;
      rods.instanceMatrix.needsUpdate = true;
      tint.needsUpdate = true;
      size.needsUpdate = true;
      for (let j = i; j < MOST; j++) for (const o of [j * 2, j * 2 + 1, MOST * 2 + j]) tips.put(o, from.set(0, 0, 0), RED, 0, 0);
      tips.put(tips.count - 1, from.set(now ? (now.at - centre) * GAP : 0, 0, 0), now?.stage === 'doubt' ? RED : GOLD, 60, now ? now.hot * 0.22 * f.grow : 0);
      tips.flush(f);
      ends.value.set(Number.isFinite(left) ? left - GAP : 0, Number.isFinite(right) ? right + GAP : 0);
    },
    *spots() {
      // `wind` and `lean` turn inside `root`, so their part is added here.
      wind.updateMatrix();
      lean.updateMatrix();
      m4.multiplyMatrices(lean.matrix, wind.matrix);
      const now = at ? by.get(at) : undefined;
      if (now) {
        const x = (now.at - centre) * GAP;
        const a = x * TWIST;
        yield ['when', spot.set(x + 1.6, Math.sin(a) * R * 0.86, Math.cos(a) * R * 0.86).applyMatrix4(m4)];
        yield ['then', spot.set(x + 1.6, -Math.sin(a) * R * 0.62, -Math.cos(a) * R * 0.62).applyMatrix4(m4)];
      }
      for (const r of rungs) {
        const x = (r.at - centre) * GAP;
        if (Math.abs(x) > REACH * 0.8 || r.show < 0.5) continue;
        const a = x * TWIST;
        for (const s of [0, 0.5, -0.5, 1, -1]) yield [r.id, spot.set(x, Math.sin(a) * R * s, Math.cos(a) * R * s).applyMatrix4(m4)];
      }
    },
  };
}
