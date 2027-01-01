import * as THREE from 'three';
import { COLORS, NOISE } from '../glsl';
import { hash } from '@/lib/hash';
import { planetColors } from '@/lib/planets';
import { clamp, seeded } from '../kit';

/** What a project's planet looks like. The same project always gets the same planet. */

export interface PlanetLook {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** Where the sun is, from the planet, as the camera sees it. */
  sun: THREE.Vector3;
}

const time = { value: 0 };
export const planetClock = time;
const ball = new THREE.SphereGeometry(1, 64, 44);
const large = new THREE.SphereGeometry(1, 144, 96);

export function planet(id: string, close = false): PlanetLook {
  const h = hash(id);
  const p = planetColors(id).map((c) => new THREE.Color(c));
  const r = seeded(h);
  const sun = new THREE.Vector3(-1, 0.3, 0.5);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uDark: { value: p[0] },
      uMid: { value: p[1] },
      uLight: { value: p[2] },
      uSeed: { value: new THREE.Vector3(r() * 40, r() * 40, r() * 40) },
      /** Gas in bands, or rock. */
      uBands: { value: h % 5 < 2 ? 1 : 0 },
      uSun: { value: sun },
      uTime: time,
      uMolten: { value: 0 },
      uPick: { value: 0 },
      uFine: { value: close ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vP = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COLORS}
      ${NOISE}
      uniform vec3 uDark; uniform vec3 uMid; uniform vec3 uLight; uniform vec3 uSeed; uniform vec3 uSun;
      uniform float uBands; uniform float uTime; uniform float uMolten; uniform float uPick; uniform float uFine;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float land(vec3 p) {
        float w = fbm(p * 2.1 + uSeed);
        return fbm(p * 3.1 + uSeed.yzx + w * 1.3) + (uFine > 0.5 ? (fbm(p * 13.0 + uSeed) - 0.47) * 0.22 : 0.0);
      }
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 s = normalize(uSun);
        float a;
        vec3 bump = vec3(0.0);
        if (uBands > 0.5) {
          vec3 q = vP + 0.10 * vec3(fbm(vP * 4.0 + uSeed) - 0.5);
          float turb = fbm(vec3(q.x * 1.5, q.y * 9.0, q.z * 1.5) + uSeed);
          a = 0.5 + 0.5 * sin(q.y * 13.0 + turb * 5.0 + uSeed.x);
          a = mix(a, turb, 0.35);
        } else {
          a = land(vP);
          float e = uFine > 0.5 ? 0.012 : 0.03;
          bump = vec3(land(vP + vec3(e, 0.0, 0.0)) - a, land(vP + vec3(0.0, e, 0.0)) - a, 0.0) / e;
          a = smoothstep(0.26, 0.66, a);
        }
        vec3 nb = normalize(n - bump * (uFine > 0.5 ? 0.10 : 0.16));
        vec3 c = mix(mix(uDark, uMid, smoothstep(0.0, 0.55, a)), uLight, smoothstep(0.62, 1.0, a) * 0.75);
        float day = smoothstep(-0.10, 0.75, dot(nb, s));
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        vec3 o = c * day * 1.15;
        // A thin sky on the lit side, and the red lamp of the studio on the dark one.
        o += mix(uMid, uLight, 0.5) * pow(f, 3.0) * smoothstep(-0.35, 0.6, dot(n, s)) * 0.75;
        o += RED * pow(f, 2.6) * smoothstep(0.2, 1.0, n.x) * 0.55;
        o += uDark * 0.05;
        if (uMolten > 0.0) {
          float q = abs(fbm(vP * 3.4 + uSeed.zxy + uTime * 0.02) - 0.48);
          float lava = smoothstep(0.018 + uMolten * 0.055, 0.0, q);
          vec3 crust = vec3(0.012, 0.008, 0.008) + EMBER * 0.10 * day;
          o = mix(o, crust + mix(RED * 0.8, mix(FLAME, GOLD, 0.45), lava * lava) * lava * 1.35 + RED * pow(f, 2.0) * 0.4, clamp(uMolten * 1.6, 0.0, 1.0));
        }
        o += (uMid + 0.12) * uPick * (0.06 + pow(f, 2.0));
        gl_FragColor = vec4(o, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(close ? large : ball, mat), sun };
}

/** The ring of a project that is set up here. */
export function planetRing(id: string, inner = 1.45, outer = 2.25): THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial> {
  const p = planetColors(id);
  const m = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 160, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: { uIn: { value: inner }, uOut: { value: outer }, uTone: { value: new THREE.Color(p[2]) }, uSun: { value: new THREE.Vector3(-1, 0.3, 0.5) }, uShow: { value: 1 } },
      vertexShader: 'varying vec3 vAt; varying vec3 vW; void main() { vAt = position; vW = mat3(modelViewMatrix) * position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform float uIn; uniform float uOut; uniform vec3 uTone; uniform vec3 uSun; uniform float uShow;
        varying vec3 vAt; varying vec3 vW;
        float h(float x) { return fract(sin(x * 91.7) * 4375.5); }
        void main() {
          float k = (length(vAt.xy) - uIn) / (uOut - uIn);
          float i = k * 46.0;
          float band = mix(h(floor(i)), h(floor(i) + 1.0), smoothstep(0.0, 1.0, fract(i)));
          float gap = smoothstep(0.018, 0.035, abs(k - 0.62));
          float a = smoothstep(0.0, 0.05, k) * smoothstep(1.0, 0.90, k) * (0.22 + 0.70 * band) * gap;
          // The planet's shadow falls across it.
          vec3 s = normalize(uSun);
          vec3 w = vW / length(vAt.xy) * length(vAt.xy);
          float along = dot(w, s);
          float off = length(w - s * along) / max(length(vW) / length(vAt.xy), 1e-4);
          float shade = 1.0 - smoothstep(1.02, 0.92, off) * step(along, 0.0);
          gl_FragColor = vec4(mix(uTone, STEEL, 0.35) * (0.12 + 0.88 * shade), a * 0.85 * uShow);
        }
      `,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 8;
  return m;
}

/** Dim stars far behind, so the dark reads as space. They stand for nothing. */
export function stars(): THREE.Points {
  const n = 420;
  const r = seeded(77);
  const at = new Float32Array(n * 3);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = r() * 2 - 1;
    const a = r() * 6.2832;
    const w = Math.sqrt(1 - y * y);
    at.set([Math.cos(a) * w * 480, y * 480, Math.sin(a) * w * 480], i * 3);
    b[i] = 0.08 + r() ** 5 * 0.6;
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)).setAttribute('aB', new THREE.BufferAttribute(b, 1));
  const p = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPx: { value: 1 } },
      vertexShader: 'attribute float aB; varying float vB; uniform float uPx; void main() { vB = aB; gl_PointSize = (1.1 + aB * 1.6) * uPx; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vB; void main() { float d = length(gl_PointCoord * 2.0 - 1.0); gl_FragColor = vec4(vec3(0.62, 0.72, 0.80) * vB * smoothstep(1.0, 0.3, d), 1.0); }',
    }),
  );
  p.frustumCulled = false;
  return p;
}

/** Radius for a number of memories. */
export const planetSize = (n: number, most: number) => clamp(Math.cbrt(n / Math.max(1, most)), 0.16, 1);
