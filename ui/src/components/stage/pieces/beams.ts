import * as THREE from 'three';
import { COLORS } from '../glsl';
import { hash } from '@/lib/hash';
import { BONE, clamp, ease, EMBER, FLAME, GOLD, ICE, Lights, RED, smooth, STEEL, TONES, type Frame, type Piece } from '../kit';
import type { BeamData } from '../types';

/**
 * Everything agents did, as a field of light at night: one beam per action,
 * the newest in front, a lane and a colour for each kind, as tall as the
 * number of memories in it. You stand before one recall, and what it got
 * circles above it.
 */

const FLOOR = -21;
const STEP = 3.6;
const LANE = 10.4;
const FRONT = 6;
const MOST = 240;
/** Lanes from the middle outward. Six of them stand evenly around the middle. */
const SIDE = [0, 1, -1, 2, -2, 3, -3, 4].map((s) => s - 0.5);
const LANES = [RED, GOLD, BONE, EMBER, STEEL, ICE, FLAME, STEEL];
const RING = 24;

interface Beam {
  id: string;
  lane: number;
  tall: number;
  i: number;
  /** Place in the row now, and whether it is up. */
  z: number;
  up: number;
  hot: number;
  /** 1, or almost out while another lane is the one to look at. */
  lit: number;
  own: number;
}

export default function beams(): Piece<BeamData> {
  const root = new THREE.Group();
  const quad = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
  const base = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  const share = { uTime: { value: 0 }, uFar: { value: 100 }, uGrow: { value: 0 } };
  const make = (vertexShader: string, fragmentShader: string, from: THREE.BufferGeometry) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = from.index;
    g.attributes = { ...from.attributes };
    g.setAttribute('aBase', base).setAttribute('aLook', look);
    g.instanceCount = 0;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: share, vertexShader, fragmentShader }));
    m.frustumCulled = false;
    root.add(m);
    return m;
  };
  // What is far away sinks into the night; what is closer than the one you stand before goes soft.
  const DEPTH = /* glsl */ `
    uniform float uFar;
    vec2 depth(float z) {
      float d = z / uFar;
      float soft = 1.0 + 2.6 * smoothstep(0.95, 0.45, d) + 0.5 * smoothstep(1.2, 3.0, d);
      float seen = smoothstep(0.30, 0.70, d) * exp(-max(d - 1.0, 0.0) * 0.62);
      return vec2(soft, seen);
    }
  `;
  const rays = make(
    /* glsl */ `
      attribute vec4 aBase; // x, z, height, how far up it is
      attribute vec4 aLook; // colour, strength
      ${DEPTH}
      varying vec2 vAt; varying vec4 vLook; varying float vTall;
      void main() {
        vec3 foot = vec3(aBase.x, ${FLOOR.toFixed(1)}, aBase.y);
        vec4 a = modelViewMatrix * vec4(foot, 1.0);
        vec3 up = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        vec2 k = depth(-a.z);
        vec3 p = a.xyz + up * position.y * aBase.z * aBase.w;
        vec3 side = normalize(cross(up, p));
        p += side * position.x * 1.9 * k.x;
        vAt = vec2(position.x, position.y);
        vTall = aBase.z * aBase.w;
        vLook = vec4(aLook.rgb, aLook.a * k.y / k.x);
        gl_Position = projectionMatrix * vec4(p, 1.0);
      }
    `,
    /* glsl */ `
      uniform float uTime;
      varying vec2 vAt; varying vec4 vLook; varying float vTall;
      void main() {
        float x = abs(vAt.x);
        float core = exp(-x * x * 160.0);
        float glow = exp(-x * x * 13.0) * 0.30 + exp(-x * 5.0) * 0.10;
        float y = clamp(vAt.y, 0.0, 1.0);
        float fade = pow(1.0 - y, 1.25) * smoothstep(0.0, 0.015, y);
        float drift = 0.88 + 0.12 * sin(y * vTall * 0.55 - uTime * 0.9 + vLook.a * 9.0);
        vec3 c = vLook.rgb * (glow + core * 0.9) + mix(vLook.rgb, vec3(1.0), 0.7) * core * (0.25 + 0.75 * (1.0 - y));
        gl_FragColor = vec4(c * fade * drift * vLook.a * smoothstep(1.0, 0.7, x), 1.0);
      }
    `,
    quad,
  );
  const pools = make(
    /* glsl */ `
      attribute vec4 aBase; attribute vec4 aLook;
      ${DEPTH}
      varying vec2 vAt; varying vec4 vLook;
      void main() {
        vAt = position.xz;
        vec4 p = modelViewMatrix * vec4(aBase.x + position.x * 5.5, ${(FLOOR + 0.05).toFixed(2)}, aBase.y + position.z * 5.5, 1.0);
        vec2 k = depth(-p.z);
        vLook = vec4(aLook.rgb, aLook.a * k.y * aBase.w);
        gl_Position = projectionMatrix * p;
      }
    `,
    /* glsl */ `
      varying vec2 vAt; varying vec4 vLook;
      void main() {
        float d = length(vAt);
        float a = exp(-d * d * 5.5) * 0.30 + exp(-d * d * 90.0) * 1.1;
        float ring = smoothstep(0.05, 0.0, abs(d - 0.24)) * 0.20;
        gl_FragColor = vec4((vLook.rgb * (a + ring) + vec3(exp(-d * d * 260.0))) * vLook.a * smoothstep(1.0, 0.6, d), 1.0);
      }
    `,
    new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
  );

  // The lanes, as thin lines on the floor.
  const lines = new THREE.Mesh(
    new THREE.PlaneGeometry(130, 700, 1, 1).rotateX(-Math.PI / 2).translate(0, FLOOR + 0.02, -330),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...share, uLanes: { value: 6 } },
      vertexShader: 'varying vec3 vP; varying float vZ; void main() { vP = position; vec4 p = modelViewMatrix * vec4(position, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform float uFar; uniform float uGrow;
        varying vec3 vP; varying float vZ;
        void main() {
          float x = vP.x / ${LANE.toFixed(1)};
          float w = fwidth(x) * 1.2;
          float l = smoothstep(w, 0.0, abs(fract(x) - 0.5) < 0.5 ? min(fract(x), 1.0 - fract(x)) : 1.0);
          float d = vZ / uFar;
          gl_FragColor = vec4(STEEL * l * 0.05 * exp(-max(d - 0.8, 0.0) * 1.3) * smoothstep(0.35, 0.8, d) * smoothstep(4.2, 2.8, abs(x)) * uGrow, 1.0);
        }
      `,
    }),
  );
  root.add(lines);
  const got = new Lights(RING * 2, false);
  root.add(got.points);

  let list: Beam[] = [];
  let by = new Map<string, Beam>();
  let data: BeamData | null = null;
  let ring: { id: string; tone: number }[] = [];
  let ringAt = 0;
  const v = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const x = (b: Beam) => SIDE[b.lane % SIDE.length] * LANE + Math.sin(b.i * 0.31) * 2.2 + (b.own - 0.5) * 3;
  const z = (b: Beam) => FRONT - b.z * STEP;
  const top = (b: Beam) => FLOOR + b.tall * 0.62;
  const ringSpot = (i: number, t: number) => {
    const b = by.get(data?.at ?? '')!;
    const n = Math.min(RING, ring.length);
    const a = (i / n) * Math.PI * 2 + t * 0.22;
    const r = 3.2 + n * 0.36;
    return v.set(x(b) + Math.cos(a) * r, top(b) + 3 + Math.sin(a * 2 + i) * 0.7, z(b) + Math.sin(a) * r);
  };
  let now = 0;

  return {
    root,
    half: { w: 34, h: 25 },
    rest: { yaw: 0.14, pitch: 0.17 },
    tip: [0.04, 0.7],
    turn: 0.7,
    floor: FLOOR,
    sway: 0.05,
    intro: 2.6,
    bloom: 0.5,
    set(d) {
      data = d;
      const old = by;
      list = d.beams.slice(0, MOST).map((b, i): Beam => {
        const was = old.get(b.id);
        const tall = 9 + 6.4 * Math.sqrt(Math.max(1, b.size));
        return was ? Object.assign(was, { i, lane: b.lane, tall }) : { id: b.id, lane: b.lane, tall, i, z: old.size ? i - 1 : i, up: 0, hot: 0, lit: 1, own: (hash(b.id) % 1000) / 1000 };
      });
      by = new Map(list.map((b) => [b.id, b]));
      const same = ring.map((r) => r.id).join() === d.got.map((r) => r.id).join();
      if (!same) {
        ring = d.got;
        ringAt = now;
      }
    },
    step(f: Frame) {
      now = f.t;
      share.uTime.value = f.t;
      share.uGrow.value = f.grow;
      eye.setFromMatrixPosition(f.camera.matrixWorld);
      share.uFar.value = f.camera.far - 1200;
      list.forEach((b, i) => {
        b.z = f.still ? b.i : smooth(b.z, b.i, 3, f.dt);
        // They go up one after the other, front to back.
        const go = f.grow * 2.6 - 0.25 - Math.min(1.2, b.i * 0.018) > 0 || f.still;
        b.up = f.still ? 1 : smooth(b.up, go ? 1 : 0, 2.6, f.dt);
        b.hot = f.still ? Number(data!.at === b.id) : smooth(b.hot, data!.at === b.id ? 1 : 0, 3, f.dt);
        const lit = data!.only == null || data!.only === b.lane ? 1 : 0.1;
        b.lit = f.still ? lit : smooth(b.lit, lit, 4, f.dt);
        const c = LANES[b.lane % LANES.length];
        base.setXYZW(i, x(b), z(b), b.tall * (1 + b.hot * 0.25), b.up);
        look.setXYZW(i, c.r, c.g, c.b, ((data!.at ? 0.62 : 0.8) + b.hot * 1.3) * b.lit);
      });
      base.needsUpdate = look.needsUpdate = true;
      (rays.geometry as THREE.InstancedBufferGeometry).instanceCount = list.length;
      (pools.geometry as THREE.InstancedBufferGeometry).instanceCount = list.length;

      const b = data?.at ? by.get(data.at) : undefined;
      const n = b ? Math.min(RING, ring.length) : 0;
      for (let i = 0; i < RING; i++) {
        if (i >= n || !b) {
          got.put(i, v.set(0, 0, 0), RED, 0, 0);
          got.put(i + RING, v, RED, 0, 0);
          continue;
        }
        const k = f.still ? 1 : ease((f.t - ringAt - 0.5 - i * 0.07) / 1.2) * ease(f.grow * 2 - 1);
        ringSpot(i, f.t);
        // They come up out of the beam.
        v.x = THREE.MathUtils.lerp(x(b), v.x, k);
        v.z = THREE.MathUtils.lerp(z(b), v.z, k);
        v.y = THREE.MathUtils.lerp(FLOOR + 4, v.y, k);
        got.put(i, v, TONES[ring[i].tone], 5.2, 0.95 * clamp(k * 2, 0, 1));
        got.put(i + RING, v, BONE, 1.5, 0.5 * clamp(k * 2, 0, 1));
      }
      got.flush(f);
    },
    *spots() {
      // The names of the lanes, on the floor in front of you.
      for (let i = 0; i < 6; i++) yield [`lane:${i}`, spot.set(SIDE[i] * LANE, FLOOR - 1.5, FRONT + 1), -99];
      if (data?.at && by.has(data.at)) for (let i = 0; i < Math.min(RING, ring.length); i++) yield [`m:${ring[i].id}`, spot.copy(ringSpot(i, now))];
      for (const b of list.slice(0, 60)) yield [b.id, spot.set(x(b), FLOOR + 3, z(b)), 1];
    },
    focus() {
      const b = data?.at ? by.get(data.at) : undefined;
      return b ? { at: spot.set(x(b) * 0.3, 0, z(b)).clone(), zoom: 1 } : null;
    },
  };
}
