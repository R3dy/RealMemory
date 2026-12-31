import * as THREE from 'three';
import { COLORS, NOISE, STUDIO } from '../glsl';
import { clamp, ease, lerp, Lights, free, RED, GOLD, seeded, smooth, TONES, type Frame, type Piece } from '../kit';
import type { CrystalData } from '../types';

/**
 * Knowledge as crystals. The ground is made of the memories, one shard each.
 * Where several say the same, a rule grows out of them: tall and ruby when the
 * brain believes it (gold when it is a mistake it learned from by itself),
 * cracked and dim when it is in doubt, small and clear when it is only a hunch.
 */

/** A six-sided crystal of height 1 with a slanted point. */
function crystal(seed: number, sides = 6): THREE.BufferGeometry {
  const r = seeded(seed);
  const low: THREE.Vector3[] = [];
  const high: THREE.Vector3[] = [];
  const spin = r() * 6;
  for (let i = 0; i < sides; i++) {
    const a = spin + ((i + (r() - 0.5) * 0.34) / sides) * Math.PI * 2;
    const w = 0.135 * (0.86 + r() * 0.3);
    low.push(new THREE.Vector3(Math.cos(a) * w * 0.8, 0, Math.sin(a) * w * 0.8));
    high.push(new THREE.Vector3(Math.cos(a) * w, 0.68 + r() * 0.12, Math.sin(a) * w));
  }
  const tip = new THREE.Vector3((r() - 0.5) * 0.09, 1, (r() - 0.5) * 0.09);
  const pos: number[] = [];
  const edge: number[] = [];
  const face = (...p: [THREE.Vector3, [number, number]][]) => p.forEach(([v, e]) => (pos.push(v.x, v.y, v.z), edge.push(...e)));
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    // `edge` runs 0 to 1 across each side, so the shader can find the rims.
    face([low[i], [0, 0]], [high[i], [0, 1]], [high[j], [1, 1]]);
    face([low[i], [0, 0]], [high[j], [1, 1]], [low[j], [1, 0]]);
    face([high[i], [0, 0]], [tip, [0.5, 1]], [high[j], [1, 0]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(edge, 2));
  g.computeVertexNormals();
  return g;
}

const time = { value: 0 };

function gem(shard = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: shard ? { SHARD: 1 } : {},
    uniforms: { uTint: { value: new THREE.Color() }, uGlow: { value: 1 }, uCrack: { value: 0 }, uSize: { value: 50 }, uPick: { value: 0 }, uTime: time, uClear: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vE; varying float vFace;
      #ifdef USE_INSTANCING
      varying vec3 vTint;
      attribute vec3 aTint;
      #endif
      void main() {
        vE = uv;
        vFace = fract(sin(dot(normal, vec3(12.9898, 78.233, 37.719))) * 43.7585);
        vP = position;
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
        p = instanceMatrix * p;
        n = mat3(instanceMatrix) * n;
        vTint = aTint;
        #endif
        vec4 mv = modelViewMatrix * p;
        vN = normalize(normalMatrix * n);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COLORS}
      ${STUDIO}
      ${NOISE}
      uniform vec3 uTint;
      uniform float uGlow;
      uniform float uCrack;
      uniform float uSize;
      uniform float uPick;
      uniform float uClear;
      uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vE; varying float vFace;
      #ifdef SHARD
      varying vec3 vTint;
      #endif
      void main() {
        vec3 tint = uTint;
        #ifdef SHARD
        tint = vTint;
        #endif
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        float up = clamp(vP.y, 0.0, 1.0);
        // The lamps on the face, and the lamps bent through the stone.
        vec3 lamps = min(studio(reflect(-v, n), 0.02), 2.2) * (0.10 + 0.75 * pow(f, 4.0));
        vec3 bent = refract(-v, n, 0.62);
        vec3 deep = min(studio(normalize(bent + vec3(0.25, -0.1, 0.0) * sin(vP.y * 7.0)), 0.16), 1.4);
        vec3 far = min(studio(normalize(bent * vec3(-1.0, 1.0, 1.0)), 0.22), 1.4);
        float veil = fbm(vP * vec3(26.0, 9.0, 26.0) * (uSize / 50.0) + 3.0);
        // Every face lets another amount through, so the stone looks cut and not poured.
        float cut = 0.30 + 1.15 * vFace * vFace;
        vec3 c = tint * (deep * 0.52 + far * 0.34) * (0.25 + 1.0 * veil) * cut;
        // Light that comes up from the root.
        c += tint * uGlow * (pow(1.0 - up, 2.8) * 1.35 + 0.035) * (0.35 + 1.0 * veil) * (0.55 + 0.6 * vFace);
        c += tint * pow(f, 2.6) * 0.34 * (0.4 + 0.6 * up);
        #ifdef SHARD
        c += lamps * tint * 0.55;
        #else
        c += lamps * mix(vec3(1.0), tint + 0.35, 0.35) * 1.15;
        #endif
        // Rims.
        vec2 w = fwidth(vE) * 1.3;
        float rim = 1.0 - min(smoothstep(0.0, w.x, min(vE.x, 1.0 - vE.x)), smoothstep(0.0, w.y, 1.0 - vE.y));
        #ifdef SHARD
        c += tint * 0.30 * rim * up;
        #else
        c += (tint * 0.85 + BONE * 0.12) * rim * (0.25 + 0.75 * up);
        #endif
        if (uCrack > 0.0) {
          float q = abs(fbm(vP * vec3(15.0, 5.5, 15.0) + 7.0) - 0.48);
          float crack = smoothstep(0.020, 0.004, q);
          c *= 1.0 - 0.55 * uCrack;
          c = mix(c, vec3(0.0015), smoothstep(0.055, 0.0, q) * 0.8 * uCrack);
          c += FLAME * crack * uCrack * (0.55 + 0.25 * sin(uTime * 0.9)) * smoothstep(0.95, 0.2, up);
        }
        c += (tint + 0.2) * uPick * (0.10 + 0.5 * pow(f, 2.0));
        c = mix(c, c * (0.75 + 0.5 * f), uClear);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
}

const LOOK = {
  believed: { color: new THREE.Color(0xff1f3f), tall: 82, glow: 1.3, crack: 0 },
  lesson: { color: new THREE.Color(0xffa21f), tall: 46, glow: 0.95, crack: 0 },
  doubt: { color: new THREE.Color(0xa5303f), tall: 52, glow: 0.35, crack: 1 },
  hunch: { color: new THREE.Color(0x9fd4f2), tall: 34, glow: 0.35, crack: 0 },
};
const FLOOR = -40;
/** Fewer memories than this, and bare rock fills up the ground. */
const BED = 240;

export default function crystals(): Piece<CrystalData> {
  const root = new THREE.Group();
  let shards: THREE.InstancedMesh | null = null;
  const shape = crystal(11, 5);
  const small = gem(true);
  small.uniforms.uSize.value = 8;
  small.uniforms.uGlow.value = 0.34;
  let stones: { id: string; mesh: THREE.Mesh; tall: number; tip: THREE.Vector3; pick: number; delay: number; glow: number }[] = [];
  let data: CrystalData | null = null;
  let ground: string | null = null;
  let grown = '';
  let glow: Lights | null = null;

  function buildGround(d: CrystalData): void {
    if (shards) {
      root.remove(shards);
      shards.geometry.dispose();
      shards.dispose();
      shards = null;
    }
    const n = Math.min(1600, Math.max(BED, d.ground.length));
    const g = shape.clone();
    const tint = new Float32Array(n * 3);
    const c = new THREE.Color();
    const r = seeded(n + 5);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    shards = new THREE.InstancedMesh(g, small, n);
    shards.frustumCulled = false;
    // The strongest memories sit in the middle, where the rules grow.
    const list = [...d.ground].sort((a, b) => b.strength - a.strength).slice(0, n);
    const wide = 60;
    for (let i = 0; i < n; i++) {
      const x = list[i] ?? { strength: 0.3, tone: null };
      const k = Math.sqrt((i + 0.5) / n);
      const a = i * 2.39996;
      const off = (r() - 0.5) * 5;
      const at = new THREE.Vector3(Math.cos(a) * (k * wide + off), FLOOR - 0.5, Math.sin(a) * (k * wide + off) * 0.86);
      const h = lerp(4, 17, x.strength) * (1.5 - 1.05 * k) * (0.45 + r() ** 2 * 1.25) * clamp(Math.sqrt(500 / n), 0.6, 1.5);
      const lean = new THREE.Vector3(Math.cos(a) * k * 0.95 + (r() - 0.5) * 0.5, 1, Math.sin(a) * k * 0.95 + (r() - 0.5) * 0.5).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6));
      const fat = Math.max(h, 4) * (1.6 + r() * 1.3);
      shards!.setMatrixAt(i, m.compose(at, q, new THREE.Vector3(fat, h, fat)));
      if (x.tone === null) c.setRGB(0.055, 0.060, 0.070);
      else c.copy(TONES[x.tone]).multiplyScalar(lerp(0.10, 1.15, x.strength ** 1.4) * (1.15 - 0.6 * k));
      c.toArray(tint, i * 3);
    }
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
    root.add(shards);
  }

  function buildStones(d: CrystalData): void {
    for (const s of stones) {
      root.remove(s.mesh);
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
    }
    if (glow) {
      root.remove(glow.points);
      free(glow.points);
    }
    const rank = (x: CrystalData['rules'][number]) => (x.stage === 'believed' ? Number(x.lesson) : x.stage === 'doubt' ? 2 : 3);
    const rules = [...d.rules].sort((a, b) => rank(a) - rank(b) || b.support - a.support || a.id.localeCompare(b.id)).slice(0, 60);
    const nth = { believed: 0, doubt: 0, hunch: 0 };
    stones = rules.map((x, i) => {
      const look = LOOK[x.stage === 'believed' && x.lesson ? 'lesson' : x.stage];
      let seed = 0;
      for (const ch of x.id) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
      const r = seeded(seed);
      const k = nth[x.stage]++;
      const tall = look.tall * (0.86 + Math.min(1, x.support / 12) * 0.26) * (x.stage === 'believed' ? Math.max(0.55, 1 - k * 0.06) : 0.9 + r() * 0.2);
      // The believed ones stand together in the middle, the others around them.
      const a = i === 0 ? 0 : x.stage === 'believed' ? i * 2.39996 + 0.7 : x.stage === 'doubt' ? 2.2 + k * 2.39996 : 0.95 + k * 2.39996;
      const far = i === 0 ? 0 : x.stage === 'believed' ? 12 + 5.4 * Math.sqrt(k) : x.stage === 'doubt' ? 30 + 4 * Math.sqrt(k) : 40 + 4 * Math.sqrt(k);
      const mat = gem();
      mat.uniforms.uTint.value = look.color;
      mat.uniforms.uGlow.value = look.glow;
      mat.uniforms.uCrack.value = look.crack;
      mat.uniforms.uSize.value = tall;
      mat.uniforms.uClear.value = x.stage === 'hunch' ? 1 : 0;
      const mesh = new THREE.Mesh(crystal(seed), mat);
      mesh.position.set(Math.cos(a) * far, FLOOR - 1.5, Math.sin(a) * far * 0.8);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a) * far * 0.017 + (i === 0 ? 0.05 : 0), 1, Math.sin(a) * far * 0.017).normalize());
      root.add(mesh);
      const tip = new THREE.Vector3(0, tall * 0.62, 0).applyQuaternion(mesh.quaternion).add(mesh.position);
      return { id: x.id, mesh, tall, tip, pick: 0, delay: (i / rules.length) * 0.34, glow: look.glow };
    });
    glow = new Lights(stones.length + 1);
    root.add(glow.points);
  }

  const v = new THREE.Vector3();
  return {
    root,
    half: { w: 62, h: 49 },
    rest: { yaw: 0.3, pitch: 0.2 },
    tip: [0.03, 0.85],
    spin: 0.05,
    floor: FLOOR,
    intro: 2.2,
    set(d) {
      data = d;
      const a = d.ground.map((g) => g.id).join();
      if (a !== ground) {
        ground = a;
        buildGround(d);
      }
      const b = d.rules.map((r) => `${r.id}${r.stage}${r.support}`).join();
      if (b !== grown) {
        grown = b;
        buildStones(d);
      }
    },
    step(f: Frame) {
      time.value = f.t;
      stones.forEach((s, i) => {
        s.pick = f.still ? Number(data?.at === s.id) : smooth(s.pick, data?.at === s.id ? 1 : 0, 5, f.dt);
        const u = (s.mesh.material as THREE.ShaderMaterial).uniforms;
        u.uPick.value = s.pick;
        const k = ease((f.grow * 1.55 - 0.3 - s.delay) / 0.9);
        s.mesh.scale.set(s.tall * lerp(0.6, 1, k), Math.max(0.001, s.tall * k), s.tall * lerp(0.6, 1, k));
        glow?.put(i, v.copy(s.mesh.position).setY(FLOOR + 5), RED, 60, s.glow > 1 ? 0.30 * k : 0);
      });
      if (shards) shards.scale.set(1, 1, 1);
      glow?.put(stones.length, v.set(0, FLOOR + 3, 0), GOLD, 150, 0.05 * f.grow);
      glow?.flush(f);
    },
    *spots() {
      for (const s of stones) yield [s.id, s.tip];
    },
    focus() {
      const s = stones.find((x) => x.id === data?.at);
      return s ? { at: v.copy(s.mesh.position).setY(FLOOR + s.tall * 0.5).multiplyScalar(0.55), zoom: 1.22 } : null;
    },
  };
}
