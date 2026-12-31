import * as THREE from 'three';
import { COLORS, LIT_VERT, NOISE } from '../glsl';
import { FLAME, Lights, metal, RED, smooth, type Frame, type Piece } from '../kit';
import type { GyroData } from '../types';

/**
 * Settings as the machine that keeps the brain running: a hot core inside
 * nested rings. The core pulses once for every answer the service gives. When
 * the service stops, the rings run out and the core goes dark.
 */

/** A flat ring with soft edges: inner and outer radius, and how deep it is. */
function hoop(inner: number, outer: number, deep: number): THREE.LatheGeometry {
  const b = Math.min(outer - inner, deep) * 0.22;
  const h = deep / 2;
  const p = [
    [inner, -h + b], [inner + b, -h], [outer - b, -h], [outer, -h + b],
    [outer, h - b], [outer - b, h], [inner + b, h], [inner, h - b], [inner, -h + b],
  ];
  // Double corners keep the faces flat and the edges sharp enough to catch a lamp.
  const pts = p.flatMap(([x, y], i) => (i === 0 || i === p.length - 1 ? [new THREE.Vector2(x, y)] : [new THREE.Vector2(x, y), new THREE.Vector2(x, y + 1e-4)]));
  return new THREE.LatheGeometry(pts, 128);
}

const CORE = 14;

export default function gyro(): Piece<GyroData> {
  const root = new THREE.Group();
  const steel = metal(0xa9b2ba, 0.34, { envMapIntensity: 1.7 });
  const dark = metal(0x6f7880, 0.38, { envMapIntensity: 1.5 });
  const red = metal(0xfa2f4c, 0.36, { emissive: 0x3a0610, envMapIntensity: 1.3 });
  const mark = new THREE.MeshBasicMaterial({ color: 0xcfd6da });
  const lit = new THREE.MeshBasicMaterial({ color: RED.clone().multiplyScalar(1.2) });

  // Each ring hangs in the next one, on two pins.
  const specs = [
    { inner: 58, outer: 64, deep: 9, mat: steel, axis: 'z' as const, speed: 0.11, start: 0.5, marks: 96 },
    { inner: 45, outer: 50.5, deep: 8, mat: red, axis: 'x' as const, speed: -0.17, start: 0.95, marks: 0 },
    { inner: 33.5, outer: 38.5, deep: 7, mat: dark, axis: 'z' as const, speed: 0.24, start: -0.6, marks: 60 },
    { inner: 23.5, outer: 27.5, deep: 6, mat: steel, axis: 'x' as const, speed: -0.33, start: 0.8, marks: 0 },
  ];
  const pin = new THREE.CylinderGeometry(1.25, 1.25, 1, 20).rotateZ(Math.PI / 2);
  const nut = new THREE.SphereGeometry(2.3, 24, 16);
  const joints: { g: THREE.Group; axis: 'x' | 'z'; speed: number; at: number }[] = [];
  let into: THREE.Object3D = root;
  specs.forEach((s, k) => {
    const g = new THREE.Group();
    into.add(g);
    const ring = new THREE.Mesh(hoop(s.inner, s.outer, s.deep), s.mat);
    // Upright, so its opening faces you when it is at rest.
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    if (s.marks) {
      const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 1, 0.3), mark, s.marks);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      for (let i = 0; i < s.marks; i++) {
        const a = (i / s.marks) * Math.PI * 2;
        const long = i % 8 === 0 ? 3.0 : i % 4 === 0 ? 2.1 : 1.2;
        const r = s.outer - 0.9 - long / 2;
        q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2);
        m.compose(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, s.deep / 2 + 0.05), q, new THREE.Vector3(1, long, 1));
        ticks.setMatrixAt(i, m);
      }
      g.add(ticks);
    }
    const next = specs[k + 1];
    if (next) {
      const gap = s.inner - next.outer;
      for (const side of [1, -1]) {
        const holder = new THREE.Group();
        const p = new THREE.Mesh(pin, steel);
        p.scale.x = gap + 3;
        const end = new THREE.Mesh(nut, k === 0 ? lit : steel);
        end.position.x = gap / 2 + 0.4;
        end.scale.setScalar(k === 0 ? 0.62 : 0.9);
        holder.add(p, end);
        // The next ring turns around x or z of this one; z goes through its plane, so pins sit on y there.
        holder.position.set(next.axis === 'x' ? side * (next.outer + gap / 2) : 0, next.axis === 'x' ? 0 : side * (next.outer + gap / 2), 0);
        holder.rotation.z = next.axis === 'x' ? (side > 0 ? 0 : Math.PI) : (side * Math.PI) / 2;
        g.add(holder);
      }
    }
    joints.push({ g, axis: s.axis, speed: s.speed, at: s.start });
    into = g;
  });

  const heat = { value: 1 };
  const pulse = { value: 0 };
  const time = { value: 0 };
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(CORE, 72, 48),
    new THREE.ShaderMaterial({
      uniforms: { uHeat: heat, uPulse: pulse, uTime: time },
      vertexShader: LIT_VERT,
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${NOISE}
        uniform float uHeat;
        uniform float uPulse;
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        void main() {
          float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          vec3 q = vP * 0.15;
          float swirl = fbm(q + vec3(0.0, uTime * 0.10, uTime * 0.05));
          float n = fbm(q * 1.7 + swirl * 2.4 - vec3(uTime * 0.07));
          float veins = smoothstep(0.52, 0.36, abs(n - 0.48) * 6.0);
          vec3 c = mix(RED * 0.42, FLAME * 1.35, smoothstep(0.38, 0.72, n));
          c = mix(c, GOLD * 1.7, veins * veins * 0.6);
          c *= 0.55 + 0.75 * f + uPulse * 0.75;
          c += FLAME * pow(1.0 - f, 3.0) * 0.9;
          vec3 cold = NIGHT * 0.5 * f + EMBER * veins * 0.05 + GLASS * pow(1.0 - f, 4.0) * 0.12;
          gl_FragColor = vec4(mix(cold, c, uHeat), 1.0);
        }
      `,
    }),
  );
  root.add(core);

  // The pulse leaves as a thin ring of light.
  const wave = new THREE.Mesh(
    new THREE.PlaneGeometry(150, 150),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uAge: { value: 9 }, uHeat: heat },
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${COLORS} uniform float uAge; uniform float uHeat; varying vec2 vAt; void main() { float r = length(vAt); float w = 14.0 + uAge * 34.0; float k = exp(-(r - w) * (r - w) / 2.25) + 0.25 * smoothstep(14.0, 0.0, w - r) * step(r, w); gl_FragColor = vec4(RED * k * exp(-uAge * 2.1) * 0.55 * uHeat * step(14.0, r), 1.0); }`,
    }),
  );
  wave.rotation.x = -Math.PI / 2;
  root.add(wave);

  const aura = new Lights(1);
  root.add(aura.points);

  let running = true;
  let beat = -1;
  let since = 9;
  let speed = 0;
  return {
    root,
    half: { w: 67, h: 67 },
    rest: { yaw: -0.42, pitch: 0.24 },
    tip: [-0.6, 0.9],
    sway: 0.22,
    intro: 2,
    set(d) {
      running = d.running;
      if (beat !== -1 && d.beat !== beat && d.running) since = 0;
      beat = d.beat;
    },
    step(f: Frame) {
      since += f.dt;
      speed = smooth(speed, running ? 1 : 0, 0.9, f.dt);
      heat.value = f.still ? Number(running) : smooth(heat.value, running ? 1 : 0, 1.3, f.dt);
      pulse.value = Math.exp(-since * 2.6) * Math.min(1, since * 12);
      time.value += f.dt * (0.25 + 0.75 * heat.value);
      (wave.material as THREE.ShaderMaterial).uniforms.uAge.value = since;
      const wind = (1 - f.grow) ** 2 * 2.4;
      joints.forEach((j, i) => {
        j.at += j.speed * speed * f.dt;
        j.g.rotation[j.axis] = j.at + (i ? wind * (i % 2 ? 1 : -1) : 0);
      });
      core.scale.setScalar((0.25 + 0.75 * Math.min(1, f.grow * 1.6)) * (1 + pulse.value * 0.035));
      aura.put(0, new THREE.Vector3(), FLAME, 125, (0.33 + 0.3 * pulse.value) * heat.value * f.grow);
      aura.flush(f);
    },
  };
}
