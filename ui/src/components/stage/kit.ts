import * as THREE from 'three';
import { COLORS, LIT_VERT, STUDIO } from './glsl';

/** Building blocks the pictures share. Nothing here is random: a seed gives the same numbers every time. */

/** What the stage tells a picture on every frame. */
export interface Frame {
  /** Seconds since the picture came on. */
  t: number;
  dt: number;
  /** 0 to 1 while it builds up. */
  grow: number;
  /** The person asked for less motion. */
  still: boolean;
  /** Canvas pixels per CSS pixel, and the height of the canvas in CSS pixels. */
  px: number;
  height: number;
  camera: THREE.PerspectiveCamera;
}

/** A picture on the stage. */
export interface Piece<D> {
  /** Everything it draws. The stage turns it. */
  readonly root: THREE.Object3D;
  /** Half the width and height it needs. */
  readonly half: { w: number; h: number };
  readonly rest: { yaw: number; pitch: number };
  /** How far a hand can tip it. */
  readonly tip: [number, number];
  /** How far a hand can turn it to each side. Free when left out. */
  readonly turn?: number;
  /** Height of the polished floor it stands on. */
  readonly floor?: number;
  /** How it sways by itself: how far, in radians. */
  readonly sway?: number;
  /** Turns by itself, radians a second. */
  readonly spin?: number;
  /** Seconds it takes to build up. */
  readonly intro?: number;
  /** Strength of the glow. */
  readonly bloom?: number;
  set(data: D): void;
  step(f: Frame): void;
  /** What can be picked, in the coordinates of `root`, and how big it is. */
  spots?(): Iterable<[id: string, at: THREE.Vector3, radius?: number]>;
  /** A sideways drag moves something else than the camera. */
  slide?(dx: number): void;
  /** Come closer to something: a point in `root` and how much bigger. */
  focus?(): { at: THREE.Vector3; zoom: number } | null;
}

export const RED = new THREE.Color(0xfa2f4c);
export const EMBER = new THREE.Color(0xab2b41);
export const FLAME = new THREE.Color(0xff6a35);
export const GOLD = new THREE.Color(0xffb23e);
export const ICE = new THREE.Color(0x5db6e6);
export const BONE = new THREE.Color(0xf4f2ee);
export const STEEL = new THREE.Color(0xcdd7dc);
/** By kind of memory: what happened, what is true, how to do things. */
export const TONES = [ICE, GOLD, BONE];

export const smooth = (now: number, to: number, rate: number, dt: number) => now + (to - now) * (1 - Math.exp(-rate * dt));
export const clamp = THREE.MathUtils.clamp;
export const ease = (k: number) => 1 - (1 - clamp(k, 0, 1)) ** 3;
export const lerp = THREE.MathUtils.lerp;

/** The same row of numbers for the same seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Metal that mirrors the studio lamps. */
export function metal(color: THREE.ColorRepresentation, roughness = 0.3, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, ...more });
}

/** Clear glass: its edges and the lamps in it are all you see. */
export function glass(tint = new THREE.Color(0.44, 0.56, 0.66), edge = 0.5, side: THREE.Side = THREE.FrontSide, lamps = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTint: { value: tint }, uEdge: { value: edge }, uLamps: { value: lamps } },
    vertexShader: LIT_VERT,
    fragmentShader: /* glsl */ `
      ${COLORS}
      ${STUDIO}
      uniform vec3 uTint;
      uniform float uEdge;
      uniform float uLamps;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(vV);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(f, 4.0);
        vec3 lamps = min(studio(reflect(-v, n), 0.01), 1.6);
        vec3 c = lamps * (0.035 + 0.40 * fres) * uLamps;
        c += uTint * pow(f, 3.2) * uEdge * 0.42;
        c += RED * pow(f, 3.6) * smoothstep(0.1, 0.95, n.x) * uEdge * 0.75;
        gl_FragColor = vec4(c, clamp(pow(f, 2.6) * 0.55, 0.015, 0.6));
      }
    `,
  });
}

const GLOW = {
  vertexShader: /* glsl */ `
    uniform float uPx;
    uniform float uView;
    attribute vec3 aColor;
    attribute float aSize;
    attribute float aBright;
    varying vec3 vColor;
    varying float vBright;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vColor = aColor;
      vBright = aBright;
      gl_PointSize = aBright < 0.004 ? 0.0 : clamp(aSize * uPx * uView / -mv.z, 1.5, 220.0);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    varying float vBright;
    void main() {
      float d = length(gl_PointCoord * 2.0 - 1.0);
      if (d > 1.0 || vBright < 0.004) discard;
      float core = smoothstep(0.26, 0.08, d);
      float glow = exp(-d * d * 7.0) * 0.42 * (1.0 - d);
      gl_FragColor = vec4((mix(vColor, vec3(1.0), 0.45) * core * 1.2 + vColor * glow) * vBright, 1.0);
    }
  `,
};

/** Points of light. Sizes are in scene units, measured over the whole glow. */
export class Lights {
  readonly count: number;
  readonly points: THREE.Points;
  readonly at: THREE.BufferAttribute;
  readonly color: THREE.BufferAttribute;
  readonly size: THREE.BufferAttribute;
  readonly bright: THREE.BufferAttribute;
  private readonly mat: THREE.ShaderMaterial;

  constructor(count: number, depthTest = true) {
    this.count = count;
    const g = new THREE.BufferGeometry();
    const make = (n: number) => new THREE.BufferAttribute(new Float32Array(Math.max(1, count) * n), n);
    this.at = make(3);
    this.color = make(3);
    this.size = make(1);
    this.bright = make(1);
    g.setAttribute('position', this.at).setAttribute('aColor', this.color).setAttribute('aSize', this.size).setAttribute('aBright', this.bright);
    g.setDrawRange(0, count);
    this.mat = new THREE.ShaderMaterial({ ...GLOW, transparent: true, depthWrite: false, depthTest, blending: THREE.AdditiveBlending, uniforms: { uPx: { value: 1 }, uView: { value: 400 } } });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }

  put(i: number, p: THREE.Vector3, color: THREE.Color, size: number, bright: number): void {
    this.at.setXYZ(i, p.x, p.y, p.z);
    this.color.setXYZ(i, color.r, color.g, color.b);
    this.size.setX(i, size);
    this.bright.setX(i, bright);
  }

  /** Send changes to the graphics card, and keep the size right for this canvas. */
  flush(f: Frame, moved = true): void {
    const tan = Math.tan(THREE.MathUtils.degToRad(f.camera.fov / 2));
    this.mat.uniforms.uPx.value = f.px;
    this.mat.uniforms.uView.value = f.height / (2 * tan);
    if (moved) this.at.needsUpdate = true;
    this.color.needsUpdate = true;
    this.size.needsUpdate = true;
    this.bright.needsUpdate = true;
  }
}

/** Free everything below an object. */
export function free(o: THREE.Object3D): void {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of [m.material].flat()) mat?.dispose();
  });
}

/** Several geometries in one, with their own places baked in. */
export { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
