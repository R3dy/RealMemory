import * as THREE from 'three';
import { COLORS, NOISE, STUDIO } from '../glsl';
import { clamp, ease, EMBER, GOLD, Lights, RED, seeded, smooth, type Frame, type Piece } from '../kit';
import type { TreeData } from '../types';

/**
 * What it learned by itself, as a red maple. Every leaf is a session it read,
 * every fruit a mistake it learned from, bigger the more often it saw it. The
 * lessons that went quiet lie on the ground.
 */

const GROUND = -34;
/** Places a leaf can grow. The tree has the same shape however many it has. */
const PLACES = 760;
const DRY = new THREE.Color(0x6e5138);

/** The crown is made of clouds, like a tree somebody has shaped for years. */
const CLOUDS: [x: number, y: number, z: number, rx: number, ry: number, rz: number, share: number][] = [
  [3, 21, -1, 20, 7.5, 15, 0.27],
  [-23, 9, 3, 15, 5.5, 11, 0.19],
  [27, 7, -3, 15, 5.5, 11, 0.19],
  [9, 5, 13, 12, 4.2, 8, 0.11],
  [-9, 13, -13, 14, 5, 8, 0.1],
  [-34, -4, 1, 8.5, 3.4, 7, 0.07],
  [37, -5.5, 3, 8, 3.2, 6.5, 0.07],
];

/** The trunk up to where the crown begins. */
const TRUNK: [number, number, number][] = [
  [-3, GROUND - 0.4, 0],
  [-3.4, GROUND + 3, 0.2],
  [-1.2, GROUND + 7.5, 1],
  [3.6, GROUND + 12, 1.4],
  [6.2, GROUND + 16.5, 0.6],
  [4.8, GROUND + 21, -0.6],
  [0.8, GROUND + 25.5, -1],
  [-1.4, GROUND + 30, -0.4],
];

interface Place {
  p: THREE.Vector3;
  /** Out of the middle of its cloud. */
  out: THREE.Vector3;
  shade: number;
}

/** Leaves first ask for a place, then the branches grow to them: that is how trees fill their crown. */
function grow() {
  const r = seeded(20);
  const places: Place[] = [];
  CLOUDS.forEach(([x, y, z, rx, ry, rz, share]) => {
    const n = Math.round(PLACES * share);
    for (let i = 0; i < n; i++) {
      // Spread evenly over the ball, most of them near its skin.
      const h = 1 - (2 * (i + 0.5)) / n;
      const a = i * 2.39996 + r() * 0.4;
      const w = Math.sqrt(1 - h * h);
      const k = 0.55 + 0.45 * Math.sqrt(r());
      const out = new THREE.Vector3(Math.cos(a) * w, h, Math.sin(a) * w);
      const p = new THREE.Vector3(x + out.x * rx * k, y + (out.y > 0 ? out.y : out.y * 0.45) * ry * k, z + out.z * rz * k);
      places.push({ p, out, shade: clamp(0.35 + 0.65 * (out.y * 0.6 + 0.4) * k + (r() - 0.5) * 0.25, 0.08, 1) });
    }
  });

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
  const curve = new THREE.CatmullRomCurve3(TRUNK.map((t) => new THREE.Vector3(...t)));
  let last = -1;
  const steps = 26;
  for (let i = 0; i <= steps; i++) last = add(curve.getPoint(i / steps), last);
  const step = 1.7;
  const near = places.map(() => ({ i: -1, d: Infinity }));
  const done = places.map(() => false);
  const look = (from: number) => {
    for (let k = 0; k < places.length; k++) {
      if (done[k]) continue;
      for (let i = from; i < nodes.length; i++) {
        // Nothing grows out of the lower trunk.
        if (i < steps * 0.62) continue;
        const d = nodes[i].p.distanceToSquared(places[k].p);
        if (d < near[k].d) near[k] = { i, d };
      }
      if (near[k].d < 3.4) done[k] = true;
    }
  };
  look(0);
  const v = new THREE.Vector3();
  for (let round = 0; round < 60 && nodes.length < 2600; round++) {
    const from = nodes.length;
    for (const n of nodes) n.n = 0;
    places.forEach((q, k) => {
      if (done[k]) return;
      const n = nodes[near[k].i];
      if (!n.n) n.pull.set(0, 0, 0);
      n.pull.add(v.copy(q.p).sub(n.p).normalize());
      n.n++;
    });
    for (let i = 0; i < from; i++) {
      const n = nodes[i];
      if (!n.n) continue;
      const before = n.up >= 0 ? v.copy(n.p).sub(nodes[n.up].p).normalize() : v.set(0, 1, 0);
      const go = n.pull.normalize().addScaledVector(before, 0.45);
      go.x += (r() - 0.5) * 0.4;
      go.y += (r() - 0.5) * 0.4 + 0.04;
      go.z += (r() - 0.5) * 0.4;
      add(n.p.clone().addScaledVector(go.normalize(), step), i);
    }
    if (nodes.length === from) break;
    look(from);
  }
  // A branch is as thick as everything it carries.
  const P = 2.35;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.r = n.kids.length ? n.kids.reduce((s, k) => s + nodes[k].r ** P, 0) ** (1 / P) : 0.13;
  }
  const thick = nodes[steps].r;
  nodes.forEach((n, i) => {
    if (i <= steps) n.r = 1.9 + 1.5 * (1 - i / steps) ** 1.4 + 1.9 * Math.max(0, 1 - i / 5) ** 2;
    else n.r = 0.05 + (n.r / thick) ** 1.12 * 1.9;
  });

  // One tube per branch: follow the thickest child, start a new tube for the others.
  const pos: number[] = [];
  const nor: number[] = [];
  const far: number[] = [];
  const idx: number[] = [];
  const tube = (row: number[]) => {
    if (row.length < 2) return;
    const wide = nodes[row[1]].r;
    const seg = wide > 1 ? 16 : wide > 0.35 ? 8 : 5;
    const side = new THREE.Vector3(0, 0, 1);
    const t = new THREE.Vector3();
    const b = new THREE.Vector3();
    const start = pos.length / 3;
    row.forEach((i, k) => {
      const n = nodes[i];
      t.copy(nodes[row[Math.min(row.length - 1, k + 1)]].p).sub(nodes[row[Math.max(0, k - 1)]].p).normalize();
      side.addScaledVector(t, -side.dot(t)).normalize();
      b.crossVectors(t, side);
      const rr = k === 0 ? Math.min(n.r, wide * 1.25) : n.r;
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        // Bark: ridges that run up the trunk, roots where it meets the ground.
        const ridge = wide > 1 ? 1 + 0.07 * Math.sin(a * 5 + k * 0.35) + 0.05 * Math.sin(a * 9 - k * 0.6) + (i < 6 ? 0.5 * (1 - i / 6) ** 2 * Math.sin(a * 5 + 0.8) : 0) : 1;
        const nx = side.x * c + b.x * s;
        const ny = side.y * c + b.y * s;
        const nz = side.z * c + b.z * s;
        pos.push(n.p.x + nx * rr * ridge, n.p.y + ny * rr * ridge, n.p.z + nz * rr * ridge);
        nor.push(nx, ny, nz);
        far.push(n.d, n.r);
        if (k < row.length - 1 && j < seg) {
          const q = start + k * (seg + 1) + j;
          idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1);
        }
      }
    });
  };
  const open: [number, number[]][] = [[0, []]];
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
    tube(row);
  }
  const wood = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    .setAttribute('aFar', new THREE.Float32BufferAttribute(far, 2))
    .setIndex(idx);
  return { wood, places, tall: Math.max(...nodes.map((n) => n.d)) };
}

/** A maple leaf, two units long, with its stem at the origin. */
function leafShape(): THREE.BufferGeometry {
  const half: [number, number][] = [[0.03, 0.45], [0.36, 0.36], [0.3, 0.55], [0.8, 0.8], [0.67, 0.93], [1, 1.28], [0.68, 1.24], [0.62, 1.42], [0.33, 1.22], [0.42, 1.72], [0.23, 1.64]];
  const s = new THREE.Shape();
  s.moveTo(0.03, 0);
  for (const [x, y] of half) s.lineTo(x, y);
  s.lineTo(0, 2.08);
  for (const [x, y] of [...half].reverse()) s.lineTo(-x, y);
  s.lineTo(-0.03, 0);
  const g = new THREE.ShapeGeometry(s);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setZ(i, -0.34 * Math.abs(x) - 0.12 * (y - 1) ** 2);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

export default function tree(): Piece<TreeData> {
  const root = new THREE.Group();
  const made = grow();
  const time = { value: 0 };
  const born = { value: 0 };
  const awake = { value: 1 };

  const wood = new THREE.Mesh(
    made.wood,
    new THREE.ShaderMaterial({
      uniforms: { uBorn: born, uTall: { value: made.tall }, uAwake: awake },
      vertexShader: /* glsl */ `
        attribute vec2 aFar; // along the wood, how thick
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
        void main() {
          vP = position; vFar = aFar;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        ${NOISE}
        uniform float uBorn; uniform float uTall; uniform float uAwake;
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
        void main() {
          if (vFar.x > uBorn * uTall * 1.02 || vP.y < ${GROUND.toFixed(1)}) discard;
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float wide = smoothstep(0.25, 1.8, vFar.y);
          vec3 q = vec3(vP.x * 2.2, vP.y * 0.55, vP.z * 2.2);
          float bark = mix(0.5, smoothstep(0.25, 0.7, fbm(q + fbm(vP * 0.7) * 1.4)), wide);
          float e = fbm(q + vec3(0.25, 0.0, 0.0) + fbm(vP * 0.7) * 1.4) - fbm(q - vec3(0.25, 0.0, 0.0) + fbm(vP * 0.7) * 1.4);
          n = normalize(n + vec3(-e * 2.4, 0.0, e * 1.2) * wide);
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          vec3 c = vec3(0.020, 0.015, 0.014) * (0.6 + 0.6 * bark);
          c += vec3(0.30, 0.38, 0.44) * 0.32 * pow(clamp(dot(n, normalize(vec3(-0.85, 0.35, 0.45))), 0.0, 1.0), 1.4) * (0.5 + 0.5 * bark);
          c += RED * 0.62 * pow(clamp(dot(n, normalize(vec3(0.95, 0.05, 0.1))), 0.0, 1.0), 1.5) * mix(0.25, 1.0, uAwake);
          c += min(studio(reflect(-v, n), 0.3), 1.0) * 0.10 * pow(f, 2.0);
          c *= mix(0.30, 1.0, wide) * (0.35 + 0.65 * bark);
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  wood.frustumCulled = false;
  root.add(wood);

  const leaf = leafShape();
  const look = new THREE.InstancedBufferAttribute(new Float32Array(PLACES * 2 * 4), 4);
  leaf.setAttribute('aLook', look);
  const leaves = new THREE.InstancedMesh(
    leaf,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: time, uBorn: born, uAwake: awake },
      vertexShader: /* glsl */ `
        attribute vec4 aLook; // colour, shade, when it opens, rhythm
        uniform float uTime; uniform float uBorn;
        varying vec3 vN; varying vec4 vLook; varying vec3 vP;
        void main() {
          vLook = aLook; vP = position;
          float open = smoothstep(aLook.z, aLook.z + 0.16, uBorn);
          vec3 p = position * open;
          float gust = 0.55 + 0.45 * sin(uTime * 0.31 + instanceMatrix[3].x * 0.05);
          float s = (sin(uTime * (0.9 + aLook.w) + aLook.w * 40.0) * 0.16 + sin(uTime * 2.3 + aLook.w * 90.0) * 0.045) * gust;
          p.z += p.y * s; p.x += p.y * s * 0.4;
          vec4 q = instanceMatrix * vec4(p, 1.0);
          q.x += sin(uTime * 0.5 + q.y * 0.08) * 0.25 * gust;
          vN = normalize(normalMatrix * (mat3(instanceMatrix) * normalize(normal + vec3(0.0, 0.0, -s))));
          gl_Position = projectionMatrix * modelViewMatrix * q;
        }
      `,
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform float uAwake;
        varying vec3 vN; varying vec4 vLook; varying vec3 vP;
        void main() {
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 c = mix(EMBER * 0.85, RED, smoothstep(0.05, 0.6, vLook.x));
          c = mix(c, FLAME, smoothstep(0.72, 0.98, vLook.x) * 0.85);
          float vein = smoothstep(0.05, 0.0, abs(vP.x)) + 0.6 * smoothstep(0.05, 0.0, abs(abs(vP.x) - (vP.y - 0.45) * 0.75));
          float cold = clamp(dot(n, normalize(vec3(-0.7, 0.6, 0.45))) * 0.7 + 0.3, 0.0, 1.0);
          float through = clamp(dot(-n, normalize(vec3(0.6, 0.55, -0.4))), 0.0, 1.0);
          vec3 o = c * (0.07 + 1.0 * cold * vLook.y + 1.15 * through * (0.25 + 0.75 * vLook.y));
          o += vec3(0.8, 0.9, 1.0) * pow(cold, 7.0) * 0.12 * vLook.y;
          o *= 1.0 - 0.30 * clamp(vein, 0.0, 1.0);
          float g = dot(o, vec3(0.3, 0.6, 0.1));
          o = mix(vec3(g) * vec3(0.9, 1.0, 1.1) * 0.75, o, uAwake);
          gl_FragColor = vec4(o, 1.0);
        }
      `,
    }),
    PLACES * 2,
  );
  leaves.frustumCulled = false;
  root.add(leaves);

  // Fruit: a glowing ball on a thin stem.
  const ball = new THREE.SphereGeometry(1, 32, 24);
  const skin = (tint: THREE.Color, heat: number) =>
    new THREE.ShaderMaterial({
      uniforms: { uTint: { value: tint }, uHeat: { value: heat }, uAwake: awake },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        ${STUDIO}
        uniform vec3 uTint; uniform float uHeat; uniform float uAwake;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          vec3 deep = uTint * vec3(1.0, 0.55, 0.45);
          vec3 c = mix(deep, uTint, f) * (0.06 + uHeat * (0.16 + 0.95 * f * f)) * mix(0.35, 1.0, uAwake);
          c += mix(uTint, vec3(1.0), 0.35) * pow(f, 7.0) * uHeat * 0.35 * uAwake;
          c += min(studio(reflect(-v, n), 0.03), 1.6) * (0.05 + 0.55 * pow(1.0 - f, 3.0));
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
  interface Fruit {
    id: string;
    r: number;
    at: THREE.Vector3;
    from: THREE.Vector3;
    mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
    down: boolean;
    hot: number;
    rhythm: number;
  }
  let fruit: Fruit[] = [];
  const lit = new Lights(80);
  root.add(lit.points);
  const stems = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(80 * 6), 3)), new THREE.LineBasicMaterial({ color: 0x6b2a22 }));
  stems.frustumCulled = false;
  root.add(stems);

  // Which places get a leaf first: spread over the whole crown.
  const order = made.places.map((_, i) => i).sort((a, b) => ((a * 0.61803) % 1) - ((b * 0.61803) % 1));
  let data: TreeData | null = null;
  let count = -1;
  let same = '';

  function dress(n: number): void {
    count = n;
    const shown = Math.min(n, PLACES * 2);
    // Fewer leaves are larger ones, so a young tree looks young but not bare.
    const size = clamp(50 / Math.sqrt(Math.max(1, shown)), 1.3, 3.4);
    const r = seeded(8);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const roll = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const face = new THREE.Vector3();
    const up = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < shown; i++) {
      const at = made.places[order[i % PLACES]];
      const again = i >= PLACES;
      const a = [r(), r(), r(), r(), r(), r()];
      // Leaves lie like roof tiles: facing up and out, tips hanging.
      face.copy(at.out).multiplyScalar(0.8).add(p.set((a[0] - 0.5) * 1.1, 0.5 + (a[1] - 0.5) * 0.7, (a[2] - 0.5) * 1.1 + 0.35)).normalize();
      q.setFromUnitVectors(up, face).multiply(roll.setFromAxisAngle(up, Math.PI + (a[3] - 0.5) * 2.6));
      p.copy(at.p);
      if (again) p.add(s.set(a[4] - 0.5, a[5] - 0.5, a[0] - 0.5).multiplyScalar(4));
      m.compose(p, q, s.setScalar(size * (0.78 + a[4] * 0.44)));
      leaves.setMatrixAt(i, m);
      look.setXYZW(i, a[5], at.shade, 0.42 + 0.4 * clamp((p.y - GROUND) / 62, 0, 1) + a[3] * 0.02, a[1]);
    }
    leaves.count = shown;
    leaves.instanceMatrix.needsUpdate = true;
    look.needsUpdate = true;
  }

  function hang(d: TreeData): void {
    for (const f of fruit) {
      root.remove(f.mesh);
      f.mesh.material.dispose();
    }
    const most = Math.max(1, ...d.fruits.map((x) => x.size), ...d.fallen.map((x) => x.size));
    const size = (n: number) => 1.15 + 1.75 * Math.sqrt(n / most);
    const make = (id: string, r: number, at: THREE.Vector3, from: THREE.Vector3, down: boolean, i: number): Fruit => {
      const mesh = new THREE.Mesh(ball, skin((down ? DRY : GOLD).clone(), down ? 0.05 : 1));
      mesh.position.copy(at);
      root.add(mesh);
      return { id, r, at, from, mesh, down, hot: 0, rhythm: (i * 0.618) % 1 };
    };
    const r = seeded(5);
    const seats = [0, 1, 2, 3, 0, 5, 6, 1, 2, 0, 3, 1, 2, 4];
    fruit = d.fruits.slice(0, 60).map((x, i) => {
      const c = CLOUDS[seats[i % seats.length]];
      const a = 0.35 + ((i * 0.618) % 1) * (Math.PI - 0.7) + (r() - 0.5) * 0.3;
      const k = 0.5 + 0.42 * ((i * 0.382) % 1);
      const from = new THREE.Vector3(c[0] + Math.cos(a) * c[3] * k, c[1] - c[4] * 0.32, c[2] + Math.sin(a) * c[5] * k);
      const s = size(x.size);
      return make(x.id, s, from.clone().setY(from.y - 2.2 - s - r() * 2.4), from, false, i);
    });
    d.fallen.slice(0, 20).forEach((x, i) => {
      const s = size(x.size) * 0.9;
      const a = 0.5 + i * 2.39996;
      const far = 13 + ((i * 0.618) % 1) * 20;
      const at = new THREE.Vector3(Math.cos(a) * far * 1.15, GROUND + s, Math.abs(Math.sin(a)) * far * 0.7 + 4);
      fruit.push(make(x.id, s, at, at, true, i));
    });
  }

  const v = new THREE.Vector3();
  return {
    root,
    half: { w: 45, h: 34 },
    rest: { yaw: 0, pitch: 0.09 },
    tip: [0.02, 0.5],
    floor: GROUND,
    sway: 0.09,
    intro: 3,
    set(d) {
      data = d;
      if (d.leaves !== count) dress(d.leaves);
      const key = `${d.fruits.map((x) => `${x.id}${x.size}`).join()}|${d.fallen.map((x) => `${x.id}${x.size}`).join()}`;
      if (key !== same) {
        same = key;
        hang(d);
      }
    },
    step(f: Frame) {
      if (!data) return;
      time.value = f.still ? 3 : f.t;
      born.value = 0.02 + 0.98 * f.grow;
      awake.value = f.still ? Number(data.awake) : smooth(awake.value, data.awake ? 1 : 0, 2, f.dt);
      const line = stems.geometry.attributes.position as THREE.BufferAttribute;
      let o = 0;
      fruit.forEach((x, i) => {
        const on = data!.at === x.id;
        x.hot = f.still ? Number(on) : smooth(x.hot, on ? 1 : 0, 6, f.dt);
        const k = ease(f.grow * 3.2 - 2 - x.rhythm * 0.3);
        const s = x.down || f.still ? 0 : Math.sin(f.t * 0.8 + x.rhythm * 9) * 0.07;
        x.mesh.position.set(x.at.x + s * (x.from.y - x.at.y), x.at.y, x.at.z);
        x.mesh.scale.setScalar(Math.max(0.001, x.r * k * (1 + x.hot * 0.35)));
        const u = x.mesh.material.uniforms;
        u.uTint.value.copy(x.down ? DRY : GOLD).lerp(RED, x.hot);
        u.uHeat.value = THREE.MathUtils.lerp(x.down ? 0.02 : 0.8, 1.5, x.hot);
        lit.put(i, v.copy(x.mesh.position), x.hot > 0.5 ? RED : GOLD, x.r * (9 + x.hot * 9), (x.down ? x.hot * 0.8 : 0.2 + x.hot * 0.6) * k * (0.2 + 0.8 * awake.value));
        if (!x.down && k > 0) {
          line.setXYZ(o++, x.from.x, x.from.y, x.from.z);
          line.setXYZ(o++, x.mesh.position.x, x.mesh.position.y + x.r * k * 0.9, x.mesh.position.z);
        }
      });
      for (let i = fruit.length; i < lit.count; i++) lit.put(i, v.set(0, 0, 0), EMBER, 0, 0);
      lit.flush(f);
      stems.geometry.setDrawRange(0, o);
      line.needsUpdate = true;
    },
    *spots() {
      for (const x of fruit) yield [x.id, x.mesh.position, x.r];
    },
  };
}
