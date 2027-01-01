import * as THREE from 'three';
import { COLORS } from '../glsl';
import { clamp, ease, lerp, Lights, mergeGeometries, metal, RED, smooth, type Frame, type Piece } from '../kit';
import type { BoardData } from '../types';

/**
 * Settings: the brain's switchboard. The big lever is the service itself, each
 * small one is something it does by itself, and every lever stands the way it
 * is set right now. Power runs from the lamp to the switches: one pulse for
 * every answer the service gives, and none when it is stopped.
 */

const W = 150;
const H = 88;
const MAIN = { x: -53, y: 1 };
const COLS = [-12, 22, 56];
const ROWS = [22, -19];
const LAMP = new THREE.Vector3(MAIN.x, 32, 4);
const UP = -0.62;
const DOWN = 0.4;

/** A plate with round corners and a soft edge, its front at z = 0. */
function slab(w: number, h: number, r: number, deep: number, bevel: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const x = w / 2 - bevel;
  const y = h / 2 - bevel;
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: deep, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 20 });
  g.translate(0, 0, -deep - bevel);
  return g;
}

/** Turned on a lathe, standing on the panel. */
const turned = (points: [number, number][], n = 48) => new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(r, z)), n).rotateX(Math.PI / 2);

/** A groove with light in it. `from` is how far along the wire it starts. */
function groove(points: [number, number][], from: number, wide: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let at = from;
  points.slice(1).forEach(([x, y], i) => {
    const [a, b] = points[i];
    const long = Math.hypot(x - a, y - b);
    const g = new THREE.PlaneGeometry(long + wide, wide);
    const p = g.getAttribute('position');
    const far = new Float32Array(p.count);
    for (let k = 0; k < p.count; k++) far[k] = at + p.getX(k) + long / 2;
    g.setAttribute('aFar', new THREE.BufferAttribute(far, 1));
    g.rotateZ(Math.atan2(y - b, x - a));
    g.translate((x + a) / 2, (y + b) / 2, 0.12);
    parts.push(g);
    at += long;
  });
  return mergeGeometries(parts)!;
}

export default function board(): Piece<BoardData> {
  const root = new THREE.Group();
  const chrome = metal(0xd5dde2, 0.3, { metalness: 0.8, emissive: 0x11161a, envMapIntensity: 1.7 });
  const steel = metal(0x7d868e, 0.3, { envMapIntensity: 1.3 });
  const dark = metal(0x2b343c, 0.42, { envMapIntensity: 1.4 });
  const face = metal(0x1d252c, 0.55, { metalness: 0.8, emissive: 0x05070a, envMapIntensity: 1.5 });
  const black = new THREE.MeshStandardMaterial({ color: 0x05070a, metalness: 0.3, roughness: 0.7 });
  const grip = metal(0xfa2f4c, 0.3, { emissive: 0x3a0610, envMapIntensity: 1.3 });

  // ---- the panel
  const frame = new THREE.Mesh(slab(W + 7, H + 7, 9, 9, 1.6), dark);
  frame.position.z = -1.6;
  const plate = new THREE.Mesh(slab(W, H, 6, 3, 0.8), face);
  root.add(frame, plate);
  const screw = new THREE.InstancedMesh(turned([[0, 0.9], [1.5, 0.9], [1.9, 0.5], [1.9, 0]], 24), steel, 4);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, y], i) => screw.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x * (W / 2 - 5), y * (H / 2 - 5), 0)));
  root.add(screw);

  // ---- the wires
  const power = { value: 1 };
  const age = { value: 9 };
  const wire = (g: THREE.BufferGeometry, on: { value: number }) => {
    const mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uPower: power, uAge: age, uOn: on },
        vertexShader: 'attribute float aFar; varying float vFar; varying vec2 vUv; void main() { vFar = aFar; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          ${COLORS}
          uniform float uPower; uniform float uAge; uniform float uOn;
          varying float vFar; varying vec2 vUv;
          void main() {
            float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
            float head = uAge * 150.0;
            float run = exp(-pow((vFar - head) / 9.0, 2.0)) + 0.35 * smoothstep(60.0, 0.0, head - vFar) * step(vFar, head);
            vec3 c = RED * (0.30 + 1.6 * run) + GOLD * run * 0.35;
            gl_FragColor = vec4(c * smoothstep(0.0, 0.7, across) * uPower * uOn + GLASS * 0.025 * across, 1.0);
          }
        `,
      }),
    );
    root.add(mesh);
  };
  const always = { value: 1 };
  const trunk = MAIN.x + 21;
  wire(groove([[LAMP.x + 6, LAMP.y], [trunk, LAMP.y], [trunk, ROWS[1]]], 0, 1.1), always);
  const branch = LAMP.y - ROWS[0] + trunk - LAMP.x - 6;
  ROWS.forEach((y, r) => wire(groove([[trunk, y], [COLS[0] - 9, y]], branch + r * (ROWS[0] - ROWS[1]), 1.1), always));

  // ---- the lamp the power comes from
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(4.6, 40, 24, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { uPower: power, uPulse: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `${COLORS} uniform float uPower; uniform float uPulse; varying vec3 vN; varying vec3 vV; void main() { float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0); vec3 lit = RED * (0.55 + 0.5 * f + uPulse * 0.8) + FLAME * pow(f, 5.0) * (0.7 + uPulse); vec3 off = NIGHT * 0.7 + GLASS * pow(1.0 - f, 3.0) * 0.3; vec3 h = vec3(1.0) * smoothstep(0.97, 0.995, dot(normalize(vN), normalize(vec3(-0.45, 0.6, 0.66)))) * 0.5; gl_FragColor = vec4(mix(off, lit, uPower) + h, 1.0); }`,
    }),
  );
  bulb.position.set(LAMP.x, LAMP.y, 0.6);
  const collar = new THREE.Mesh(turned([[4.7, 0], [4.7, 1.6], [5.4, 2.2], [6.6, 1.6], [7, 0]]), chrome);
  collar.position.set(LAMP.x, LAMP.y, 0);
  root.add(bulb, collar);

  // ---- the big lever
  const cheek = slab(4.6, 26, 2, 5, 0.6);
  const main = new THREE.Group();
  main.position.set(MAIN.x, MAIN.y, 0);
  const seat = new THREE.Mesh(slab(30, 40, 4, 1.4, 0.7), steel);
  seat.position.z = 1.8;
  const slot = new THREE.Mesh(slab(16, 34, 3, 0.4, 0.2), black);
  slot.position.z = 2.1;
  main.add(seat, slot);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(cheek, dark);
    c.position.set(s * 10.6, 0, 8);
    main.add(c);
  }
  const throwArm = new THREE.Group();
  throwArm.position.z = 4.5;
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2, 3.2, 21), chrome);
    arm.position.set(s * 6.2, 0, 10);
    throwArm.add(arm);
  }
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(3.1, 17, 10, 28).rotateZ(Math.PI / 2), grip);
  bar.position.z = 21;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 26, 24).rotateZ(Math.PI / 2), chrome);
  throwArm.add(bar, pin);
  main.add(throwArm);
  root.add(main);

  // ---- the switches
  const bezel = turned([[4.2, 1.2], [5.2, 2.6], [8.2, 2.6], [9.4, 1.6], [9.8, 0]], 64);
  const nut = turned([[3.6, 2.6], [3.6, 5], [5, 5.4], [6.1, 4.8], [6.1, 2.6]], 6);
  const well = turned([[0, 2.8], [4.4, 2.8]], 32);
  const stick = turned([[1.6, 0], [1.8, 5], [2.7, 12], [3.2, 15], [2.9, 17], [1.8, 18.2], [0, 18.6]], 32);
  const halo = new THREE.RingGeometry(9.9, 11.4, 64);
  const switches = ROWS.flatMap((y) => COLS.map((x) => ({ x, y }))).map(({ x, y }) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    const on = { value: 0 };
    const ring = new THREE.Mesh(
      halo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uOn: on, uPower: power, uPulse: { value: 0 } },
        vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `${COLORS} uniform float uOn; uniform float uPower; uniform float uPulse; void main() { gl_FragColor = vec4(mix(NIGHT * 0.6, RED * (1.0 + 0.7 * uPulse) + FLAME * 0.12, uOn * uPower), 1.0); }`,
      }),
    );
    ring.position.z = 0.14;
    const bat = new THREE.Mesh(stick, chrome);
    const tip = new THREE.Group();
    tip.position.z = 3.4;
    tip.add(bat);
    g.add(ring, new THREE.Mesh(bezel, steel), new THREE.Mesh(nut, chrome), new THREE.Mesh(well, black), tip);
    root.add(g);
    return { x, y, on, ring: ring.material as THREE.ShaderMaterial, tip, now: 0, to: 0, kick: 0 };
  });

  // ---- the cables it feeds
  const rubber = metal(0x1b2127, 0.45, { metalness: 0.6 });
  [-22, 4, 30].forEach((x, i) => {
    const path = new THREE.CatmullRomCurve3([new THREE.Vector3(x, H / 2 - 2, -7), new THREE.Vector3(x, H / 2 + 7, -7), new THREE.Vector3(x + 5 + i * 3, H / 2 + 14, -24), new THREE.Vector3(x + 22 + i * 8, H / 2 + 12, -70)]);
    const gland = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.2, 5, 32), steel);
    gland.position.set(x, H / 2 + 5, -7);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(path, 40, 2.5, 16), rubber), gland);
  });

  const lights = new Lights(1 + switches.length);
  root.add(lights.points);

  let ids: string[] = [];
  let first = true;
  let running = true;
  let beat = -1;
  let since = 9;
  const throwAt = { now: 1, to: 1 };
  const spot = new THREE.Vector3();
  return {
    root,
    half: { w: W / 2 + 7, h: H / 2 + 9 },
    rest: { yaw: -0.27, pitch: 0.07 },
    turn: 0.24,
    tip: [-0.35, 0.7],
    sway: 0.05,
    intro: 1.6,
    set(d) {
      running = d.running;
      throwAt.to = Number(d.running);
      if (beat !== -1 && d.beat !== beat && d.running) since = 0;
      beat = d.beat;
      ids = d.switches.map((s) => s.id);
      switches.forEach((s, i) => (s.to = Number(!!d.switches[i]?.on)));
      // They already stand the way they are set when you walk in.
      if (first && ids.length) {
        first = false;
        switches.forEach((s) => (s.now = s.to));
        throwAt.now = throwAt.to;
      }
    },
    step(f: Frame) {
      since += f.dt;
      const go = (now: number, to: number, rate: number) => (f.still ? to : smooth(now, to, rate, f.dt));
      power.value = go(power.value, Number(running), running ? 2.4 : 1.6);
      age.value = f.still ? 9 : since;
      const pulse = f.still ? 0 : Math.exp(-since * 2.4) * Math.min(1, since * 14);
      (bulb.material as THREE.ShaderMaterial).uniforms.uPulse.value = pulse;
      throwAt.now = go(throwAt.now, throwAt.to, 9);
      throwArm.rotation.x = lerp(0.72, -0.72, throwAt.now);
      const up = ease(clamp(f.grow * 1.8, 0, 1));
      lights.put(0, LAMP, RED, 58, (0.42 + 0.4 * pulse) * power.value * up);
      switches.forEach((s, i) => {
        s.now = go(s.now, s.to, 16);
        // A lever snaps over: slow to leave, quick to land.
        const k = s.now * s.now * (3 - 2 * s.now);
        s.tip.rotation.x = lerp(DOWN, UP, k);
        s.on.value = s.now * up;
        const late = f.still ? 0 : since - 0.35 - i * 0.05;
        const echo = late > 0 ? Math.exp(-late * 3) * Math.min(1, late * 14) : 0;
        s.ring.uniforms.uPulse.value = echo;
        lights.put(i + 1, spot.set(s.x, s.y, 1.5), RED, 46, (0.2 + 0.14 * echo) * s.now * power.value * up);
      });
      lights.flush(f);
    },
    *spots() {
      // The name hangs below each lever; the lever itself can be pressed as well.
      yield ['service', spot.set(MAIN.x, MAIN.y - 24, 2), 0];
      yield ['service', spot.set(MAIN.x, MAIN.y, 14), 17];
      for (const [i, id] of ids.entries()) {
        const s = switches[i];
        if (!s) return;
        yield [id, spot.set(s.x, s.y - 13.4, 2), 0];
        yield [id, spot.set(s.x, s.y + 2, 8), 11];
      }
    },
  };
}
