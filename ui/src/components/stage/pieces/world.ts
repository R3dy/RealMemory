import * as THREE from 'three';
import { COLORS, NOISE } from '../glsl';
import { BONE, clamp, ease, Lights, seeded, smooth, TONES, type Frame, type Piece } from '../kit';
import type { WorldData } from '../types';
import { planet, planetClock, planetRing, stars, type PlanetLook } from './planet-look';

/**
 * One project as a world of its own. Every memory is a light on its night
 * side, in the colour of its kind. While a project is being set up the world
 * is still forming: dust falls in, the crust glows, then it cools.
 */

const R = 29;
const DUST = 9000;
const SUN = new THREE.Vector3(-0.86, 0.44, 0.16).normalize();

export default function world(): Piece<WorldData> {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const sky = stars();
  root.add(sky);

  const air = new THREE.Mesh(
    new THREE.SphereGeometry(1.17, 96, 64),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTone: { value: new THREE.Color() }, uShow: { value: 1 }, uSun: { value: SUN } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform vec3 uTone; uniform float uShow; uniform vec3 uSun;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN);
          float f = clamp(-dot(n, normalize(vV)), 0.0, 1.0);
          float a = pow(f, 3.4) * 4.6;
          float day = smoothstep(-0.35, 0.9, dot(n, uSun));
          float red = smoothstep(0.25, 1.0, n.x);
          gl_FragColor = vec4((mix(uTone, vec3(1.0), 0.25) * day * 0.85 + RED * red * 0.42) * a * uShow, 1.0);
        }
      `,
    }),
  );
  body.add(air);

  // Dust that has not fallen in yet, in a turning disc.
  const s = seeded(12);
  const d = new Float32Array(DUST * 4);
  const h = new Float32Array(DUST * 2);
  for (let i = 0; i < DUST; i++) {
    d.set([1.12 + s() ** 1.4 * 1.55, s() * 6.2832, (s() + s() - 1) * 0.5, s()], i * 4);
    h.set([s(), s()], i * 2);
  }
  const dust = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3)).setAttribute('aD', new THREE.BufferAttribute(d, 4)).setAttribute('aH', new THREE.BufferAttribute(h, 2)),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uFormed: { value: 1 }, uPx: { value: 1 }, uGrow: { value: 0 } },
      vertexShader: /* glsl */ `
        ${COLORS}
        attribute vec4 aD; attribute vec2 aH;
        uniform float uTime; uniform float uFormed; uniform float uPx; uniform float uGrow;
        varying vec3 vC;
        void main() {
          // Each grain falls in at its own moment; the closest ones first.
          float due = clamp((aD.x - 1.12) / 1.55 * 0.62 + aD.w * 0.30 + 0.04, 0.0, 1.0);
          float in01 = smoothstep(due - 0.10, due + 0.04, uFormed);
          float r = mix(aD.x, 0.96, in01) + (1.0 - uGrow) * (0.8 + aH.x);
          float a = aD.y + uTime * 0.24 / pow(r, 1.5) + in01 * 2.2;
          float band = 0.55 + 0.45 * sin(r * 23.0 + aH.y * 1.6);
          vec3 p = vec3(cos(a) * r, aD.z * 0.14 * (0.3 + r * 0.35), sin(a) * r);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float hot = smoothstep(1.9, 1.05, r);
          vC = mix(mix(EMBER * 1.3, STEEL, step(0.72, aH.x) * 0.7), mix(FLAME, GOLD, aH.y), hot) * (0.75 + 1.5 * hot) * band * (1.0 - in01) * uGrow;
          gl_PointSize = (0.9 + aH.x * aH.x * aH.x * 3.0) * uPx;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: 'varying vec3 vC; void main() { float d = length(gl_PointCoord * 2.0 - 1.0); if (d > 1.0) discard; gl_FragColor = vec4(vC * smoothstep(1.0, 0.2, d), 1.0); }',
    }),
  );
  dust.frustumCulled = false;
  dust.rotation.set(0.12, 0, -0.16);
  body.add(dust);

  // The gas between the grains: it glows close to the planet.
  const gas = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 2.75, 128, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uShow: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${NOISE}
        uniform float uTime; uniform float uShow;
        varying vec3 vP;
        void main() {
          float r = length(vP.xz);
          // Turn back each ring by how far it has gone, so the inner ones run ahead.
          float a = uTime * 0.24 / pow(r, 1.5) + r * 2.4;
          vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * vP.xz;
          float n = fbm(vec3(q * 2.4, r * 7.0)) * fbm(vec3(q * 6.0, r * 16.0 + 3.0)) * 3.4;
          float k = smoothstep(2.7, 0.95, r);
          vec3 c = mix(EMBER * 0.5, mix(RED, GOLD, smoothstep(1.5, 0.9, r)), k) * n * k * k * 1.25;
          gl_FragColor = vec4(c * uShow, 1.0);
        }
      `,
    }),
  );
  gas.rotation.copy(dust.rotation);
  body.add(gas);

  let look: PlanetLook | null = null;
  let ring: ReturnType<typeof planetRing> | null = null;
  let lights: Lights | null = null;
  let where: { n: THREE.Vector3; id: string; tone: number; strength: number; late: number }[] = [];
  const moons = new Lights(8);
  root.add(moons.points);
  let data: WorldData | null = null;
  let who = '';
  let same: string | null = null;
  let formed = -1;
  let size = 1;

  function build(x: WorldData): void {
    if (look) body.remove(look.mesh);
    look?.mesh.material.dispose();
    if (ring) body.remove(ring);
    ring?.geometry.dispose();
    ring?.material.dispose();
    look = planet(x.id, true);
    look.sun.copy(SUN);
    look.mesh.rotation.z = 0.24;
    body.add(look.mesh);
    ring = x.ringed ? planetRing(x.id, 1.42, 2.02) : null;
    if (ring) {
      ring.rotation.set(-Math.PI / 2 + 0.16, 0.24, 0);
      ring.material.uniforms.uSun.value = SUN;
      body.add(ring);
    }
    size = x.ringed ? 0.8 : 1;
    (air.material as THREE.ShaderMaterial).uniforms.uTone.value.copy(look.mesh.material.uniforms.uMid.value);
  }

  function light(x: WorldData): void {
    if (lights) look!.mesh.remove(lights.points);
    // Lights come in towns, like on any world; each town is one kind of memory.
    const list = [...x.lights].sort((a, b) => a.tone - b.tone || b.strength - a.strength);
    const r = seeded(who.length * 131 + 7);
    const towns: THREE.Vector3[] = [];
    const n = Math.max(1, Math.round(Math.sqrt(list.length) * 1.5));
    for (let i = 0; i < n; i++) {
      const y = 0.86 - (1.72 * (i + 0.5)) / n;
      const a = i * 2.39996 + r() * 0.5;
      const w = Math.sqrt(1 - y * y);
      towns.push(new THREE.Vector3(Math.cos(a) * w, y, Math.sin(a) * w));
    }
    const side = new THREE.Vector3();
    where = list.map((m, i) => {
      const t = towns[i % n];
      const k = Math.floor(i / n);
      const a = k * 2.39996 + (i % n);
      const far = 0.03 + Math.sqrt(k) * 0.055 * (0.8 + r() * 0.5);
      side.set(-t.z, 0, t.x).normalize();
      const up = side.clone().cross(t);
      const p = t.clone().addScaledVector(side, Math.cos(a) * far).addScaledVector(up, Math.sin(a) * far).normalize();
      return { n: p, id: m.id, tone: m.tone, strength: m.strength, late: r() };
    });
    lights = new Lights(where.length);
    look!.mesh.add(lights.points);
  }

  const v = new THREE.Vector3();
  const q = new THREE.Vector3();
  const spot = new THREE.Vector3();
  return {
    root,
    half: { w: 46, h: 35 },
    rest: { yaw: 0, pitch: 0.2 },
    tip: [-0.7, 0.9],
    intro: 2,
    set(x) {
      data = x;
      const look1 = `${x.id}|${x.ringed}`;
      if (look1 !== who) {
        who = look1;
        same = null;
        formed = -1;
        build(x);
      }
      const key = x.lights.map((l) => `${l.id}${l.tone}`).join();
      if (key !== same) {
        same = key;
        light(x);
      }
    },
    step(f: Frame) {
      if (!data || !look || !lights) return;
      planetClock.value = f.t;
      const to = clamp(data.formed, 0, 1);
      formed = formed < 0 || f.still ? to : smooth(formed, to, 1.6, f.dt);
      const whole = clamp((formed - 0.06) / 0.94, 0, 1);
      const big = R * size * (0.34 + 0.66 * ease(whole)) * (0.86 + 0.14 * ease(f.grow));
      body.scale.setScalar(1);
      look.mesh.scale.setScalar(big);
      look.mesh.rotation.y = f.t * 0.045 + 0.6;
      const m = look.mesh.material.uniforms;
      m.uMolten.value = clamp((1 - formed) * 1.5, 0, 1);
      air.scale.setScalar(big);
      (air.material as THREE.ShaderMaterial).uniforms.uShow.value = f.grow * (0.35 + 0.65 * formed);
      if (ring) {
        ring.scale.setScalar(big);
        ring.material.uniforms.uShow.value = ease(f.grow * 1.4 - 0.4) * clamp(formed * 3 - 2, 0, 1);
      }
      dust.visible = formed < 0.995;
      dust.scale.setScalar(R * size * (0.62 + 0.38 * formed));
      gas.visible = dust.visible;
      gas.scale.copy(dust.scale);
      const g = gas.material.uniforms;
      g.uTime.value = f.t * 3;
      g.uShow.value = ease(f.grow) * (1 - formed) ** 0.8;
      const u = (dust.material as THREE.ShaderMaterial).uniforms;
      u.uTime.value = f.t * 3;
      u.uFormed.value = formed;
      u.uGrow.value = ease(f.grow);
      u.uPx.value = f.px;
      (sky.material as THREE.ShaderMaterial).uniforms.uPx.value = f.px;

      root.updateWorldMatrix(true, true);
      const cool = clamp(formed * 2.5 - 1.5, 0, 1);
      where.forEach((w, i) => {
        v.copy(w.n).transformDirection(look!.mesh.matrixWorld);
        const night = 1 - THREE.MathUtils.smoothstep(v.dot(SUN), -0.12, 0.5);
        const on = clamp(f.grow * 2.6 - 0.8 - w.late, 0, 1);
        lights!.put(i, q.copy(w.n).multiplyScalar(1.012), TONES[w.tone], 1.7 + w.strength * 2.3, (0.16 + 0.95 * night) * (0.45 + 0.55 * w.strength) * on * cool);
      });
      lights.flush(f);
      for (let i = 0; i < moons.count; i++) {
        const a = f.t * 0.32 + (i * 6.2832) / Math.max(1, Math.min(8, data.moons));
        q.set(Math.cos(a) * big * 1.3, Math.sin(a) * big * 0.42, Math.sin(a) * big * 1.3);
        moons.put(i, q, BONE, 7.5, i < data.moons ? f.grow : 0);
      }
      moons.flush(f);
    },
    *spots() {
      if (!look || formed < 0.9) return;
      for (const w of where) {
        // Only what faces you.
        v.copy(w.n).applyEuler(look.mesh.rotation);
        q.copy(v).applyEuler(root.parent?.rotation ?? root.rotation);
        if (q.z > 0.12) yield [w.id, spot.copy(v).multiplyScalar(look.mesh.scale.x)];
      }
    },
  };
}
