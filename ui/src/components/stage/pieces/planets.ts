import * as THREE from 'three';
import { COLORS, LIT_VERT, NOISE } from '../glsl';
import { BONE, clamp, ease, FLAME, GOLD, Lights, free, seeded, smooth, type Frame, type Piece } from '../kit';
import type { PlanetData } from '../types';
import { planet, planetClock, planetRing, planetSize, stars, type PlanetLook } from './planet-look';

/**
 * Projects as planets: the more memories, the bigger. The ones set up on this
 * computer have a ring. The sun in the middle is what every project shares,
 * one spark per memory without a project of its own.
 */

const SUN = 13;
interface Body {
  id: string;
  g: THREE.Group;
  look: PlanetLook;
  ring: ReturnType<typeof planetRing> | null;
  r: number;
  far: number;
  at: number;
  speed: number;
  turn: number;
  pick: number;
  here: THREE.Vector3;
}

export default function planets(): Piece<PlanetData> {
  const root = new THREE.Group();
  const time = { value: 0 };
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(SUN, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: { uTime: time },
      vertexShader: LIT_VERT,
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${NOISE}
        uniform float uTime;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          vec3 q = vP * 0.17;
          float w = fbm(q + vec3(uTime * 0.03));
          float n = fbm(q * 2.6 + w * 2.2 - vec3(0.0, uTime * 0.05, 0.0));
          vec3 c = mix(RED * 0.9, FLAME * 1.9, smoothstep(0.28, 0.62, n));
          c = mix(c, GOLD * 3.0, smoothstep(0.56, 0.80, n));
          c *= 0.45 + 0.75 * f;
          c += FLAME * pow(1.0 - f, 2.0) * 1.1;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  root.add(sun);
  const sky = stars();
  root.add(sky);

  let bodies: Body[] = [];
  let orbits: THREE.LineLoop[] = [];
  let sparks: Lights | null = null;
  let around: { far: number; at: number; up: number; speed: number }[] = [];
  const aura = new Lights(2);
  root.add(aura.points);
  let data: PlanetData | null = null;
  let same = '';
  let flow = 1;
  let days = 0;

  function build(d: PlanetData): void {
    for (const b of bodies) {
      root.remove(b.g);
      b.look.mesh.material.dispose();
      b.ring?.geometry.dispose();
      b.ring?.material.dispose();
    }
    for (const o of orbits) {
      root.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    if (sparks) {
      root.remove(sparks.points);
      free(sparks.points);
    }
    const list = [...d.planets].sort((a, b) => b.size - a.size || a.id.localeCompare(b.id));
    const most = list[0]?.size ?? 1;
    const big = list.slice(0, 9);
    const rest = list.slice(9);
    // The largest ones closest to the sun, where they stay in the picture.
    const row = big;
    const radius = (x: { size: number }) => 11.5 * planetSize(x.size, most);
    const total = row.reduce((s, x) => s + radius(x) * 2 + 2.2, 0);
    // Few planets keep their distance, many move closer together.
    const room = clamp(78 / Math.max(total, 1), 0.55, 2.1);
    let far = SUN + 9;
    bodies = [];
    orbits = [];
    const add = (x: PlanetData['planets'][number], r: number, f: number, at: number) => {
      const look = planet(x.id);
      const g = new THREE.Group();
      look.mesh.scale.setScalar(r);
      const seed = seeded(Math.round(f * 977) + x.id.length);
      look.mesh.rotation.z = 0.2 + seed() * 0.4;
      const ring = x.ringed ? planetRing(x.id) : null;
      if (ring) {
        ring.scale.setScalar(r);
        ring.rotation.x = -Math.PI / 2 + 0.34;
        ring.rotation.y = 0.2;
        g.add(ring);
      }
      g.add(look.mesh);
      root.add(g);
      bodies.push({ id: x.id, g, look, ring, r, far: f, at, speed: 3.4 / Math.sqrt(f ** 3), turn: 0.12 + seed() * 0.2, pick: 0, here: new THREE.Vector3() });
    };
    row.forEach((x, i) => {
      const r = radius(x) * clamp(room, 0.8, 1.35);
      far += r + 1.1 * room;
      add(x, r, far, 1.15 + i * 2.39996);
      const o = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 200 }, (_, k) => new THREE.Vector3(Math.cos((k / 100) * Math.PI) * far, 0, Math.sin((k / 100) * Math.PI) * far))), new THREE.LineBasicMaterial({ color: 0xcdd7dc, transparent: true, opacity: 0.17, depthWrite: false }));
      orbits.push(o);
      root.add(o);
      far += r + 1.1 * room;
    });
    // Small projects share a belt outside.
    rest.forEach((x, i) => {
      const s = seeded(i + 31);
      add(x, Math.max(1.05, radius(x) * 0.95), far + 6 + s() * 15, i * 2.39996 + s() * 0.3);
    });
    const n = Math.min(700, d.shared);
    sparks = new Lights(n);
    const s = seeded(n + 3);
    around = Array.from({ length: n }, () => ({ far: SUN + 1.5 + s() ** 1.8 * 9, at: s() * 6.283, up: (s() - 0.5) * 5, speed: 0.10 + s() * 0.12 }));
    root.add(sparks.points);
  }

  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  const spark = new THREE.Vector3();
  const centre = new THREE.Vector3();
  return {
    root,
    half: { w: 84, h: 46 },
    rest: { yaw: 0, pitch: 0.46 },
    tip: [0.06, 1.3],
    sway: 0.1,
    intro: 2.2,
    set(d) {
      data = d;
      const key = `${d.planets.map((p) => `${p.id}${p.size}${p.ringed}`).join()}|${d.shared}`;
      if (key !== same) {
        same = key;
        build(d);
      }
    },
    step(f: Frame) {
      time.value = planetClock.value = f.t;
      (sky.material as THREE.ShaderMaterial).uniforms.uPx.value = f.px;
      // Everything waits while you look at one.
      flow = f.still ? 0 : smooth(flow, data?.at == null ? 1 : 0, 3, f.dt);
      days += f.dt * flow;
      sun.rotation.y = f.t * 0.05;
      sun.scale.setScalar(ease(f.grow * 1.6));
      root.updateWorldMatrix(true, false);
      w.set(0, 0, 0).applyMatrix4(root.matrixWorld);
      bodies.forEach((b, i) => {
        const k = ease(f.grow * 1.7 - (i / bodies.length) * 0.6);
        const a = b.at + days * b.speed * 2 - (1 - k) * 1.1;
        b.here.set(Math.cos(a) * b.far, 0, Math.sin(a) * b.far);
        b.g.position.copy(b.here);
        b.g.scale.setScalar(Math.max(0.001, k));
        b.look.mesh.rotation.y = days * b.turn + i;
        b.pick = f.still ? Number(data?.at === b.id) : smooth(b.pick, data?.at === b.id ? 1 : 0, 5, f.dt);
        const u = b.look.mesh.material.uniforms;
        u.uPick.value = b.pick;
        // From the planet to the sun; a little from above and in front, so you always see a lit side.
        v.copy(b.here).applyMatrix4(root.matrixWorld).sub(w).normalize().negate();
        b.look.sun.copy(v).add(spark.set(-0.22, 0.30, 0.42)).normalize();
        b.ring?.material.uniforms.uSun.value.copy(b.look.sun);
      });
      orbits.forEach((o, i) => ((o.material as THREE.LineBasicMaterial).opacity = 0.17 * ease(f.grow * 1.8 - i * 0.09)));
      around.forEach((s, i) => {
        const a = s.at + f.t * s.speed;
        sparks!.put(i, spark.set(Math.cos(a) * s.far, s.up, Math.sin(a) * s.far), i % 3 ? GOLD : BONE, 1.7, 0.75 * f.grow);
      });
      sparks?.flush(f);
      aura.put(0, v.set(0, 0, 0), FLAME, 92, 0.85 * f.grow);
      aura.put(1, v, GOLD, 48, 0.55 * f.grow);
      aura.flush(f);
    },
    *spots() {
      for (const b of bodies) yield [b.id, b.here, b.r];
      yield ['', centre, SUN];
    },
    focus() {
      if (data?.at === '') return { at: centre, zoom: 1.7 };
      const b = bodies.find((x) => x.id === data?.at);
      return b ? { at: b.here, zoom: clamp(15 / b.r, 1.5, 6) } : null;
    },
  };
}
