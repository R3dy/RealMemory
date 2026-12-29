import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { GraphEdge, Memory } from '@/lib/data';
import { edgeIndex, hashString, nearestThreads, seeded, type CortexLayout } from '@/lib/cortex-layout';
import { isRecent, strengthOf, TYPE_COLOR } from '@/lib/memory-model';
import { chromeBoxes, claim, slideClear, type LabelBox } from '@/lib/label-boxes';

/**
 * The memory cortex: a WebGL scene where every memory is a neuron and every
 * stored link is a synapse. Plain three.js (no React in the render loop) so it
 * stays smooth with thousands of memories.
 *
 * What moves and why:
 *  - every neuron breathes slowly (a visual breathing effect, not data);
 *  - memories used in the last few hours pulse red;
 *  - a recall, a new memory or a reinforcement from the brain stream (or the
 *    labelled demo replay) fires that neuron, and the signal travels along its
 *    synapses to its neighbours: spreading activation;
 *  - the selected neuron keeps sending pulses down its own links.
 * Nothing fires on its own: there is no Math.random in here.
 */

export type CortexLens = 'state' | 'type';

export interface CortexInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CortexStyle {
  lens: CortexLens;
  selectedId: string | null;
  matches: Set<string> | null;
  playhead: number | null;
  reducedMotion: boolean;
  insets: CortexInsets;
}

export interface CortexCallbacks {
  onHover: (id: string | null, at: { x: number; y: number } | null) => void;
  onSelect: (id: string | null) => void;
}

const COLORS = {
  strong: new THREE.Color('#dce8f8'),
  medium: new THREE.Color('#8fa3b3'),
  weak: new THREE.Color('#55606c'),
  archived: new THREE.Color('#2c333c'),
  recent: new THREE.Color('#fa2f4c'),
  red: new THREE.Color('#ff3b57'),
  ice: new THREE.Color('#9fd0ff'),
  synapse: new THREE.Color('#6f93c8'),
  thread: new THREE.Color('#56657a'),
  membrane: new THREE.Color('#7da3d6'),
};

const CURVE_SEGMENTS = 20;
const DAY = 86_400_000;

// --------------------------------------------------------------------------
// shaders
// --------------------------------------------------------------------------

const NEURON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPx;
  uniform float uPlay;
  uniform float uMotion;
  uniform float uFar;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aHot;
  attribute vec2 aFire;
  attribute float aDim;
  attribute float aBirth;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFire;
  varying float vRing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float born = step(aBirth, uPlay);
    float since = uPlay - aBirth;
    float birth = born * exp(-max(since, 0.0) * 1.6) * step(uPlay, 1.0e6);
    float breathe = 1.0 + uMotion * (0.07 + 0.22 * aHot) * sin(uTime * (1.1 + 2.2 * aHot) + aPhase);
    float f = uTime - aFire.x;
    float fire = aFire.x > 0.0 && f >= 0.0 ? exp(-f * 1.25) : 0.0;
    vFire = fire;
    vRing = f;
    float size = aSize * breathe * (1.0 + 1.6 * fire + 1.4 * birth);
    gl_PointSize = clamp(size * uPx * (260.0 / -mv.z), 1.5, 180.0);
    gl_Position = projectionMatrix * mv;
    float depth = clamp(1.35 - (-mv.z) / uFar, 0.28, 1.0);
    vec3 fireColor = aFire.y > 0.5 ? vec3(1.0, 0.03, 0.07) : vec3(0.3, 0.65, 1.0);
    vColor = mix(aColor, fireColor, clamp(fire * 1.1, 0.0, 1.0)) + birth * vec3(0.5, 0.6, 0.7);
    vAlpha = born * (1.0 - aDim * 0.88) * depth;
  }
`;

const NEURON_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFire;
  varying float vRing;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = length(c);
    if (d > 1.0) discard;
    float core = smoothstep(0.26, 0.0, d);
    float body = smoothstep(0.5, 0.18, d) * 0.55;
    float halo = exp(-d * d * 6.0) * 0.4;
    float ring = vFire > 0.03 ? smoothstep(0.07, 0.0, abs(d - clamp(0.25 + vRing * 0.9, 0.0, 0.97))) * vFire : 0.0;
    float a = (core + body + halo + ring) * vAlpha;
    vec3 col = vColor * (1.0 + core * 1.4) + ring * vec3(1.0, 0.08, 0.14);
    gl_FragColor = vec4(col, a);
  }
`;

const SYNAPSE_VERT = /* glsl */ `
  uniform sampler2D uEdges;
  uniform vec2 uTexSize;
  uniform float uFar;
  uniform float uPlay;
  attribute float aT;
  attribute float aEdge;
  attribute float aBirth;
  attribute float aSeed;
  varying float vT;
  varying vec4 vState;
  varying float vDepth;
  varying float vSeed;
  varying float vBorn;
  void main() {
    vec2 uv = vec2((mod(aEdge, uTexSize.x) + 0.5) / uTexSize.x, (floor(aEdge / uTexSize.x) + 0.5) / uTexSize.y);
    vState = texture2D(uEdges, uv);
    vT = aT;
    vSeed = aSeed;
    vBorn = step(aBirth, uPlay);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = clamp(1.35 - (-mv.z) / uFar, 0.22, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const SYNAPSE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  uniform vec3 uBase;
  uniform vec3 uRed;
  uniform vec3 uIce;
  uniform float uBaseAlpha;
  varying float vT;
  varying vec4 vState;
  varying float vDepth;
  varying float vSeed;
  varying float vBorn;
  void main() {
    // state: r = fire start (s), g = direction + 2 * kind, b = emphasis, a = dim
    float kind = step(1.5, vState.g);
    float dir = mod(vState.g, 2.0);
    float along = dir > 0.5 ? 1.0 - vT : vT;
    float t = uTime - vState.r;
    float head = t * 1.05;
    float spark = 0.0;
    if (vState.r > 0.0 && t > 0.0 && head < 1.6) {
      float trail = along < head ? exp(-(head - along) * 7.0) : exp(-(along - head) * 40.0);
      spark = trail * (1.0 - smoothstep(1.0, 1.5, head));
    }
    float flow = uMotion * smoothstep(0.9, 1.0, fract(vT * 2.0 - uTime * 0.22 + vSeed)) * 0.5;
    float base = uBaseAlpha * (1.0 + vState.b * 3.5) + flow * uBaseAlpha * 2.0;
    vec3 fireCol = kind > 0.5 ? uRed : uIce;
    vec3 col = mix(uBase * (1.0 + vState.b), fireCol, clamp(spark * 1.4, 0.0, 1.0));
    float a = (base + spark * 1.5) * (1.0 - vState.a * 0.9) * vDepth * vBorn;
    gl_FragColor = vec4(col * (1.0 + spark), a);
  }
`;

const THREAD_VERT = /* glsl */ `
  uniform float uFar;
  uniform float uPlay;
  attribute float aT;
  attribute float aBirth;
  attribute float aSeed;
  varying float vT;
  varying float vDepth;
  varying float vSeed;
  varying float vBorn;
  void main() {
    vT = aT;
    vSeed = aSeed;
    vBorn = step(aBirth, uPlay);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = clamp(1.3 - (-mv.z) / uFar, 0.2, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const THREAD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  uniform vec3 uColor;
  uniform float uAlpha;
  varying float vT;
  varying float vDepth;
  varying float vSeed;
  varying float vBorn;
  void main() {
    float flow = uMotion * smoothstep(0.82, 1.0, fract(vT - uTime * 0.3 + vSeed));
    gl_FragColor = vec4(uColor, (uAlpha + flow * uAlpha * 1.6) * vDepth * vBorn);
  }
`;

const MEMBRANE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPx;
  uniform vec3 uExtent;
  uniform float uMotion;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position * (1.0 + uMotion * 0.006 * sin(uTime * 0.7 + aSeed * 6.28));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec3 n = normalize(normalMatrix * normalize(position / (uExtent * uExtent)));
    vec3 v = normalize(-mv.xyz);
    float rim = 1.0 - abs(dot(n, v));
    vAlpha = pow(rim, 2.4) * 0.8 + 0.03;
    gl_PointSize = clamp(uPx * (1.0 + aSeed) * (110.0 / -mv.z), 1.0, 4.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const MEMBRANE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    if (dot(c, c) > 1.0) discard;
    gl_FragColor = vec4(uColor, vAlpha);
  }
`;

const DUST_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPx;
  uniform float uMotion;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position + uMotion * vec3(sin(uTime * 0.11 + aSeed * 40.0), cos(uTime * 0.09 + aSeed * 23.0), sin(uTime * 0.07 + aSeed * 11.0)) * 0.8;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vAlpha = 0.04 + 0.1 * fract(aSeed * 13.7);
    gl_PointSize = clamp(uPx * 1.4 * (70.0 / -mv.z), 0.8, 3.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const DUST_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = dot(c, c);
    if (d > 1.0) discard;
    gl_FragColor = vec4(vec3(0.3, 0.42, 0.62), vAlpha * (1.0 - d));
  }
`;

const SPARK_VERT = /* glsl */ `
  uniform float uPx;
  attribute float aLife;
  attribute float aKind;
  varying float vLife;
  varying float vKind;
  void main() {
    vLife = aLife;
    vKind = aKind;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aLife <= 0.0 ? 0.0 : clamp(uPx * 2.6 * (120.0 / -mv.z), 2.0, 22.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const SPARK_FRAG = /* glsl */ `
  varying float vLife;
  varying float vKind;
  void main() {
    if (vLife <= 0.0) discard;
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = length(c);
    if (d > 1.0) discard;
    float a = (smoothstep(0.45, 0.0, d) + exp(-d * d * 4.0) * 0.5) * vLife;
    vec3 col = vKind > 0.5 ? vec3(1.0, 0.06, 0.12) : vec3(0.45, 0.75, 1.0);
    gl_FragColor = vec4(col * 1.8, a);
  }
`;

// --------------------------------------------------------------------------

interface Spark {
  edge: number;
  start: number;
  reverse: boolean;
  kind: number;
}

interface Pending {
  at: number;
  node: number;
  depth: number;
  kind: number;
  from: number;
}

interface FlyAnim {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  start: number;
  dur: number;
}

const fissureOf = (l: CortexLayout) => l.fissure;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class CortexScene {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock0 = performance.now();
  private raf = 0;
  private disposed = false;
  private resizeObs: ResizeObserver;
  private width = 1;
  private height = 1;
  private mobile = false;

  // data
  private memories: Memory[] = [];
  private layout: CortexLayout | null = null;
  private idIndex = new Map<string, number>();
  private links: (readonly [number, number, GraphEdge])[] = [];
  private nodeEdges: number[][] = [];
  private curves: Float32Array[] = []; // per edge: sampled points (CURVE_SEGMENTS + 1) * 3
  private pos = new Float32Array(0);
  private baseDay = 0;

  // objects
  private group = new THREE.Group();
  private neurons: THREE.Points | null = null;
  private neuronMat: THREE.ShaderMaterial;
  private synapses: THREE.LineSegments | null = null;
  private synapseMat: THREE.ShaderMaterial;
  private edgeTex: THREE.DataTexture | null = null;
  private edgeData = new Float32Array(0);
  private texW = 1;
  private threads: THREE.LineSegments | null = null;
  private threadMat: THREE.ShaderMaterial;
  private membrane: THREE.Points | null = null;
  private membraneMat: THREE.ShaderMaterial;
  private dust: THREE.Points | null = null;
  private dustMat: THREE.ShaderMaterial;
  private sparkPts: THREE.Points;
  private sparkMat: THREE.ShaderMaterial;
  private sparks: Spark[] = [];
  private readonly maxSparks = 240;
  private pending: Pending[] = [];

  // state
  private style: CortexStyle = {
    lens: 'state',
    selectedId: null,
    matches: null,
    playhead: null,
    reducedMotion: false,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  };
  private fly: FlyAnim | null = null;
  private lastInteraction = 0;
  private lastSelectedPulse = 0;
  private hoverIndex = -1;
  private down: { x: number; y: number } | null = null;
  private labelEls = new Map<string, HTMLElement>();
  private reticle: HTMLElement | null = null;
  private needsFit = true;

  private host: HTMLElement;
  private callbacks: CortexCallbacks;

  constructor(host: HTMLElement, callbacks: CortexCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
    this.mobile = window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.mobile, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.6 : 2));
    this.renderer.setClearColor(0x000000, 1);
    this.scene.background = new THREE.Color('#04060a');
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
    this.camera.position.set(0, 18, 120);
    this.scene.add(this.group);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.8;
    this.controls.autoRotateSpeed = 0.45;
    this.controls.addEventListener('start', () => {
      this.lastInteraction = performance.now();
      this.controls.autoRotate = false;
      this.fly = null;
    });

    const px = this.renderer.getPixelRatio();
    const common = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.neuronMat = new THREE.ShaderMaterial({
      ...common,
      vertexShader: NEURON_VERT,
      fragmentShader: NEURON_FRAG,
      uniforms: { uTime: { value: 0 }, uPx: { value: px }, uPlay: { value: 1e9 }, uMotion: { value: 1 }, uFar: { value: 200 } },
    });
    this.synapseMat = new THREE.ShaderMaterial({
      ...common,
      vertexShader: SYNAPSE_VERT,
      fragmentShader: SYNAPSE_FRAG,
      uniforms: {
        uEdges: { value: null },
        uTexSize: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uFar: { value: 200 },
        uPlay: { value: 1e9 },
        uBase: { value: COLORS.synapse },
        uRed: { value: COLORS.red },
        uIce: { value: COLORS.ice },
        uBaseAlpha: { value: 0.17 },
      },
    });
    this.threadMat = new THREE.ShaderMaterial({
      ...common,
      vertexShader: THREAD_VERT,
      fragmentShader: THREAD_FRAG,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uFar: { value: 200 }, uPlay: { value: 1e9 }, uColor: { value: COLORS.thread }, uAlpha: { value: 0.07 } },
    });
    this.membraneMat = new THREE.ShaderMaterial({
      ...common,
      vertexShader: MEMBRANE_VERT,
      fragmentShader: MEMBRANE_FRAG,
      uniforms: { uTime: { value: 0 }, uPx: { value: px }, uExtent: { value: new THREE.Vector3(1, 1, 1) }, uMotion: { value: 1 }, uColor: { value: COLORS.membrane } },
    });
    this.dustMat = new THREE.ShaderMaterial({
      ...common,
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      uniforms: { uTime: { value: 0 }, uPx: { value: px }, uMotion: { value: 1 } },
    });
    this.sparkMat = new THREE.ShaderMaterial({
      ...common,
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      uniforms: { uPx: { value: px } },
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxSparks * 3), 3));
    sg.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(this.maxSparks), 1));
    sg.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(this.maxSparks), 1));
    this.sparkPts = new THREE.Points(sg, this.sparkMat);
    this.sparkPts.frustumCulled = false;
    this.group.add(this.sparkPts);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.mobile ? 1.0 : 1.2, 0.5, 0.3);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointerleave', this.onPointerLeave);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.raf = requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ data

  setData(memories: Memory[], edges: GraphEdge[], layout: CortexLayout) {
    this.memories = memories;
    this.layout = layout;
    this.idIndex = new Map(memories.map((m, i) => [m.id, i]));
    this.links = edgeIndex(memories, edges);
    this.nodeEdges = memories.map(() => []);
    this.links.forEach(([a, b], ei) => {
      this.nodeEdges[a].push(ei);
      this.nodeEdges[b].push(ei);
    });
    this.pending = [];
    this.sparks = [];

    const days = memories.map((m) => new Date(m.createdAt).getTime() / DAY);
    this.baseDay = days.length ? Math.min(...days) : 0;

    this.clearObjects();
    const n = memories.length;
    this.pos = new Float32Array(n * 3);
    memories.forEach((m, i) => {
      const p = layout.positions.get(m.id) ?? [0, 0, 0];
      this.pos.set(p, i * 3);
    });

    // neurons
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const size = new Float32Array(n);
    const phase = new Float32Array(n);
    const birth = new Float32Array(n);
    memories.forEach((m, i) => {
      const archived = m.status === 'archived';
      size[i] = archived ? 1.4 : 2.4 + m.weight * 4.4 + Math.min(1.6, Math.log1p(m.accessCount) * 0.3);
      phase[i] = (hashString(m.id) % 6283) / 1000;
      birth[i] = days[i] - this.baseDay;
    });
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aBirth', new THREE.BufferAttribute(birth, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aHot', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aDim', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aFire', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.neurons = new THREE.Points(g, this.neuronMat);
    this.neurons.frustumCulled = false;
    this.neurons.renderOrder = 3;
    this.group.add(this.neurons);

    // synapses: stored links as arcs
    const E = this.links.length;
    this.curves = [];
    const segVerts = CURVE_SEGMENTS * 2;
    const sPos = new Float32Array(E * segVerts * 3);
    const sT = new Float32Array(E * segVerts);
    const sEdge = new Float32Array(E * segVerts);
    const sBirth = new Float32Array(E * segVerts);
    const sSeed = new Float32Array(E * segVerts);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const ctrl = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    this.links.forEach(([ia, ib, e], ei) => {
      a.fromArray(this.pos, ia * 3);
      b.fromArray(this.pos, ib * 3);
      mid.addVectors(a, b).multiplyScalar(0.5);
      const len = a.distanceTo(b);
      const out = mid.lengthSq() > 0.01 ? mid.clone().normalize() : new THREE.Vector3(0, 1, 0);
      // organic fibres: bow outward plus a seeded sideways sway
      const sway = seeded(hashString(e.id));
      const side = new THREE.Vector3().subVectors(b, a).cross(out);
      if (side.lengthSq() > 1e-6) side.normalize();
      ctrl.copy(mid).addScaledVector(out, len * 0.14).addScaledVector(side, (sway() - 0.5) * len * 0.5);
      const pts = new Float32Array((CURVE_SEGMENTS + 1) * 3);
      for (let s = 0; s <= CURVE_SEGMENTS; s++) {
        const t = s / CURVE_SEGMENTS;
        const u = 1 - t;
        tmp.set(0, 0, 0).addScaledVector(a, u * u).addScaledVector(ctrl, 2 * u * t).addScaledVector(b, t * t);
        tmp.toArray(pts, s * 3);
      }
      this.curves.push(pts);
      const bd = Math.max(birth[ia], birth[ib], new Date(e.createdAt).getTime() / DAY - this.baseDay);
      const seed = (hashString(e.id) % 1000) / 1000;
      for (let s = 0; s < CURVE_SEGMENTS; s++) {
        const o = ei * segVerts + s * 2;
        sPos.set(pts.subarray(s * 3, s * 3 + 3), o * 3);
        sPos.set(pts.subarray((s + 1) * 3, (s + 1) * 3 + 3), (o + 1) * 3);
        sT[o] = s / CURVE_SEGMENTS;
        sT[o + 1] = (s + 1) / CURVE_SEGMENTS;
        sEdge[o] = sEdge[o + 1] = ei;
        sBirth[o] = sBirth[o + 1] = Number.isFinite(bd) ? bd : 0;
        sSeed[o] = sSeed[o + 1] = seed;
      }
    });
    this.texW = 256;
    const texH = Math.max(1, Math.ceil(Math.max(1, E) / this.texW));
    this.edgeData = new Float32Array(this.texW * texH * 4);
    this.edgeTex = new THREE.DataTexture(this.edgeData, this.texW, texH, THREE.RGBAFormat, THREE.FloatType);
    this.edgeTex.needsUpdate = true;
    this.synapseMat.uniforms.uEdges.value = this.edgeTex;
    this.synapseMat.uniforms.uTexSize.value.set(this.texW, texH);
    if (E) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
      sg.setAttribute('aT', new THREE.BufferAttribute(sT, 1));
      sg.setAttribute('aEdge', new THREE.BufferAttribute(sEdge, 1));
      sg.setAttribute('aBirth', new THREE.BufferAttribute(sBirth, 1));
      sg.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 1));
      this.synapses = new THREE.LineSegments(sg, this.synapseMat);
      this.synapses.frustumCulled = false;
      this.synapses.renderOrder = 2;
      this.group.add(this.synapses);
    }

    // dendrite threads (nearest neighbours in the same lobe)
    const pairs = nearestThreads(memories, layout, this.mobile ? 1 : 2);
    if (pairs.length) {
      const tPos = new Float32Array(pairs.length * 2 * 3);
      const tT = new Float32Array(pairs.length * 2);
      const tB = new Float32Array(pairs.length * 2);
      const tS = new Float32Array(pairs.length * 2);
      pairs.forEach(([i, j], k) => {
        tPos.set(this.pos.subarray(i * 3, i * 3 + 3), k * 6);
        tPos.set(this.pos.subarray(j * 3, j * 3 + 3), k * 6 + 3);
        tT[k * 2] = 0;
        tT[k * 2 + 1] = 1;
        tB[k * 2] = tB[k * 2 + 1] = Math.max(birth[i], birth[j]);
        tS[k * 2] = tS[k * 2 + 1] = ((i * 7919 + j * 104729) % 1000) / 1000;
      });
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
      tg.setAttribute('aT', new THREE.BufferAttribute(tT, 1));
      tg.setAttribute('aBirth', new THREE.BufferAttribute(tB, 1));
      tg.setAttribute('aSeed', new THREE.BufferAttribute(tS, 1));
      this.threads = new THREE.LineSegments(tg, this.threadMat);
      this.threads.frustumCulled = false;
      this.threads.renderOrder = 1;
      this.group.add(this.threads);
    }

    // membrane: a holographic point shell in the shape of a brain
    const [ex, ey, ez] = layout.extent;
    const shellN = this.mobile ? 3200 : 6400;
    const rand = seeded(42);
    const mPos = new Float32Array(shellN * 3);
    const mSeed = new Float32Array(shellN);
    const fis = layout.fissure;
    for (let i = 0; i < shellN; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      let x = r * Math.cos(th);
      let y = u;
      const z = r * Math.sin(th);
      // gyri: folds so it reads as tissue, not a ball
      const fold = 1.1 + 0.05 * Math.sin(x * 13 + y * 7) * Math.sin(y * 11 + z * 9) * Math.sin(z * 12 + x * 5);
      if (y < 0) y *= 0.72; // flatter underside
      // the longitudinal fissure between the hemispheres, deepest on top
      const nearMid = Math.exp(-((x * 7) ** 2));
      y -= nearMid * Math.max(0, y) * 0.35;
      x = x * ex * fold + Math.sign(x || 1) * fis;
      mPos[i * 3] = x;
      mPos[i * 3 + 1] = y * ey * fold;
      mPos[i * 3 + 2] = z * ez * fold;
      mSeed[i] = rand();
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    mg.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 1));
    this.membraneMat.uniforms.uExtent.value.set(ex * 1.1 + fis, ey * 1.1, ez * 1.1);
    this.membrane = new THREE.Points(mg, this.membraneMat);
    this.membrane.frustumCulled = false;
    this.membrane.renderOrder = 0;
    this.group.add(this.membrane);

    // dust inside and around the cortex
    const dustN = this.mobile ? 500 : 1400;
    const dPos = new Float32Array(dustN * 3);
    const dSeed = new Float32Array(dustN);
    for (let i = 0; i < dustN; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const k = 0.2 + rand() * 1.9;
      dPos[i * 3] = r * Math.cos(th) * ex * k;
      dPos[i * 3 + 1] = u * ey * k;
      dPos[i * 3 + 2] = r * Math.sin(th) * ez * k;
      dSeed[i] = rand();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    dg.setAttribute('aSeed', new THREE.BufferAttribute(dSeed, 1));
    this.dust = new THREE.Points(dg, this.dustMat);
    this.dust.frustumCulled = false;
    this.group.add(this.dust);

    const far = Math.max(ex, ey, ez) * 4.2;
    for (const m of [this.neuronMat, this.synapseMat, this.threadMat]) m.uniforms.uFar.value = far;
    this.controls.minDistance = 6;
    this.controls.maxDistance = Math.max(ex, ey, ez) * 7;

    this.applyStyle();
    if (this.needsFit) {
      this.fit(false);
      this.needsFit = false;
    }
  }

  private clearObjects() {
    for (const o of [this.neurons, this.synapses, this.threads, this.membrane, this.dust]) {
      if (!o) continue;
      this.group.remove(o);
      o.geometry.dispose();
    }
    this.neurons = this.synapses = this.threads = this.membrane = this.dust = null;
    this.edgeTex?.dispose();
    this.edgeTex = null;
  }

  // ----------------------------------------------------------------- style

  setStyle(style: CortexStyle) {
    const prevSel = this.style.selectedId;
    const prevInsets = this.style.insets;
    this.style = style;
    this.applyStyle();
    const ins = style.insets;
    if (ins.top !== prevInsets.top || ins.right !== prevInsets.right || ins.bottom !== prevInsets.bottom || ins.left !== prevInsets.left) this.resize();
    if (style.selectedId && style.selectedId !== prevSel) this.lastSelectedPulse = 0;
    // Desktop zooms back out when a selection clears. On phones the reader
    // closed a sheet and expects the map exactly where they left it.
    if (prevSel && !style.selectedId && this.layout && !this.mobile) this.fit();
  }

  private applyStyle() {
    if (!this.neurons) return;
    const { lens, selectedId, matches, playhead, reducedMotion } = this.style;
    const g = this.neurons.geometry;
    const color = g.getAttribute('aColor') as THREE.BufferAttribute;
    const hot = g.getAttribute('aHot') as THREE.BufferAttribute;
    const dim = g.getAttribute('aDim') as THREE.BufferAttribute;
    const now = Date.now();
    const sel = selectedId ? this.idIndex.get(selectedId) : undefined;
    const neighbours = new Set<number>();
    if (sel !== undefined) {
      neighbours.add(sel);
      for (const ei of this.nodeEdges[sel]) {
        neighbours.add(this.links[ei][0]);
        neighbours.add(this.links[ei][1]);
      }
    }
    const c = new THREE.Color();
    this.memories.forEach((m, i) => {
      const s = strengthOf(m);
      const recent = s !== 'archived' && playhead === null && isRecent(m, now);
      if (lens === 'type') c.set(TYPE_COLOR[m.type]);
      else c.copy(recent ? COLORS.recent : COLORS[s]);
      if (s === 'archived' && lens === 'type') c.multiplyScalar(0.35);
      color.setXYZ(i, c.r, c.g, c.b);
      hot.setX(i, recent ? 1 : 0);
      let d = 0;
      if (sel !== undefined) d = neighbours.has(i) ? 0 : 0.8;
      if (matches) d = Math.max(d, matches.has(m.id) ? 0 : 0.9);
      dim.setX(i, d);
    });
    color.needsUpdate = hot.needsUpdate = dim.needsUpdate = true;

    // synapse emphasis + dim
    this.links.forEach(([a, b], ei) => {
      const o = ei * 4;
      const touchesSel = sel !== undefined && (a === sel || b === sel);
      this.edgeData[o + 2] = touchesSel ? 1 : 0;
      let d = 0;
      if (sel !== undefined) d = touchesSel ? 0 : 0.85;
      if (matches) d = Math.max(d, matches.has(this.memories[a].id) && matches.has(this.memories[b].id) ? 0 : 0.92);
      this.edgeData[o + 3] = d;
    });
    if (this.edgeTex) this.edgeTex.needsUpdate = true;
    this.threadMat.uniforms.uAlpha.value = sel !== undefined || matches ? 0.025 : 0.07;
    this.membraneMat.uniforms.uColor.value = sel !== undefined || matches ? COLORS.membrane.clone().multiplyScalar(0.55) : COLORS.membrane;

    const play = playhead === null ? 1e9 : playhead / DAY - this.baseDay;
    for (const m of [this.neuronMat, this.synapseMat, this.threadMat]) m.uniforms.uPlay.value = play;
    const motion = reducedMotion ? 0 : 1;
    for (const m of [this.neuronMat, this.synapseMat, this.threadMat, this.membraneMat, this.dustMat]) m.uniforms.uMotion.value = motion;
    if (reducedMotion) this.controls.autoRotate = false;
  }

  // ---------------------------------------------------------------- firing

  private now() {
    return (performance.now() - this.clock0) / 1000;
  }

  /** Fire a memory's neuron and let the signal spread along its links. */
  fire(id: string, opts: { kind?: 'live' | 'focus'; depth?: number } = {}) {
    const i = this.idIndex.get(id);
    if (i === undefined || !this.neurons) return;
    this.pending.push({ at: this.now(), node: i, depth: opts.depth ?? 2, kind: opts.kind === 'focus' ? 0 : 1, from: -1 });
  }

  private runPending(t: number) {
    if (!this.pending.length || !this.neurons) return;
    const fireAttr = this.neurons.geometry.getAttribute('aFire') as THREE.BufferAttribute;
    const keep: Pending[] = [];
    let touchedEdges = false;
    for (const p of this.pending) {
      if (p.at > t) {
        keep.push(p);
        continue;
      }
      fireAttr.setXY(p.node, p.at, p.kind);
      fireAttr.needsUpdate = true;
      if (p.depth <= 0) continue;
      const edges = this.nodeEdges[p.node].slice(0, 10);
      for (const ei of edges) {
        const [a, b] = this.links[ei];
        const other = a === p.node ? b : a;
        if (other === p.from) continue;
        const reverse = a !== p.node;
        const o = ei * 4;
        this.edgeData[o] = p.at;
        this.edgeData[o + 1] = (reverse ? 1 : 0) + p.kind * 2;
        touchedEdges = true;
        this.addSpark({ edge: ei, start: p.at, reverse, kind: p.kind });
        keep.push({ at: p.at + 0.95, node: other, depth: p.depth - 1, kind: p.kind, from: p.node });
      }
    }
    this.pending = keep.length > 600 ? keep.slice(-600) : keep;
    if (touchedEdges && this.edgeTex) this.edgeTex.needsUpdate = true;
  }

  private addSpark(s: Spark) {
    this.sparks.push(s);
    if (this.sparks.length > this.maxSparks) this.sparks.splice(0, this.sparks.length - this.maxSparks);
  }

  private updateSparks(t: number) {
    const g = this.sparkPts.geometry;
    const posA = g.getAttribute('position') as THREE.BufferAttribute;
    const life = g.getAttribute('aLife') as THREE.BufferAttribute;
    const kind = g.getAttribute('aKind') as THREE.BufferAttribute;
    this.sparks = this.sparks.filter((s) => t - s.start < 1.05 && this.curves[s.edge]);
    for (let k = 0; k < this.maxSparks; k++) {
      const s = this.sparks[k];
      if (!s || t < s.start) {
        life.setX(k, 0);
        continue;
      }
      const u = Math.min(1, (t - s.start) * 1.05);
      const along = s.reverse ? 1 - u : u;
      const pts = this.curves[s.edge];
      const f = along * CURVE_SEGMENTS;
      const i0 = Math.min(CURVE_SEGMENTS - 1, Math.floor(f));
      const fr = f - i0;
      posA.setXYZ(
        k,
        pts[i0 * 3] + (pts[i0 * 3 + 3] - pts[i0 * 3]) * fr,
        pts[i0 * 3 + 1] + (pts[i0 * 3 + 4] - pts[i0 * 3 + 1]) * fr,
        pts[i0 * 3 + 2] + (pts[i0 * 3 + 5] - pts[i0 * 3 + 2]) * fr,
      );
      life.setX(k, 1 - u * 0.6);
      kind.setX(k, s.kind);
    }
    posA.needsUpdate = life.needsUpdate = kind.needsUpdate = true;
  }

  // ---------------------------------------------------------------- camera

  private viewCenter() {
    const { top, right, bottom, left } = this.style.insets;
    const freeW = Math.max(120, this.width - left - right);
    const freeH = Math.max(120, this.height - top - bottom);
    return { cx: left + freeW / 2, cy: top + freeH / 2, freeW, freeH };
  }

  /** distance at which a sphere of radius r fills the free (un-inset) area */
  private fitDistance(r: number) {
    const { freeW, freeH } = this.viewCenter();
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tanH = tanV * (this.width / this.height);
    const angV = Math.atan(tanV * (freeH / this.height));
    const angH = Math.atan(tanH * (freeW / this.width));
    return r / Math.sin(Math.min(angV, angH));
  }

  private flyTo3(target: THREE.Vector3, position: THREE.Vector3, animate = true) {
    if (!animate || this.style.reducedMotion) {
      this.controls.target.copy(target);
      this.camera.position.copy(position);
      this.controls.update();
      this.fly = null;
      return;
    }
    this.fly = {
      fromPos: this.camera.position.clone(),
      toPos: position,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      start: performance.now(),
      dur: 1100,
    };
    this.controls.autoRotate = false;
    this.lastInteraction = performance.now();
  }

  fit(animate = true) {
    if (!this.layout) return;
    const [ex, ey, ez] = this.layout.extent;
    // phones frame the whole cortex; wide screens crop it slightly for drama
    const d = this.fitDistance(Math.max(ex + fissureOf(this.layout), ey, ez) * 1.12 * (this.mobile ? 0.9 : 0.86));
    const dir = new THREE.Vector3(0.62, 0.42, 0.66).normalize();
    this.flyTo3(new THREE.Vector3(0, 0, 0), dir.multiplyScalar(d), animate);
  }

  flyTo(group: string) {
    const lobe = this.layout?.lobes.find((l) => l.name === group);
    if (!lobe) return;
    const c = new THREE.Vector3(...lobe.center);
    const n = new THREE.Vector3(...lobe.normal);
    if (n.lengthSq() < 0.01) n.set(0, 0, 1);
    const d = this.fitDistance(lobe.radius * 1.6);
    const pos = c.clone().addScaledVector(n.normalize(), d).add(new THREE.Vector3(0, lobe.radius * 0.5, 0));
    this.flyTo3(c, pos);
  }

  /**
   * Fly to one memory. `coverBottom` is how many pixels at the bottom of the
   * view something opaque (a phone's bottom sheet) covers: the memory is
   * placed in the middle of what stays visible.
   */
  focusMemory(id: string, coverBottom = 0) {
    const i = this.idIndex.get(id);
    if (i === undefined) return;
    const p = new THREE.Vector3().fromArray(this.pos, i * 3);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const out = p.lengthSq() > 0.01 ? p.clone().normalize() : dir;
    const blend = dir.multiplyScalar(0.4).add(out.multiplyScalar(0.6)).normalize();
    // phones keep the reader's sense of place: move to the memory, zooming in
    // only as far as needed to tell it from its neighbours
    const current = this.camera.position.distanceTo(this.controls.target);
    const d = this.mobile ? Math.min(current, this.fitDistance(34)) : this.fitDistance(14);
    let target = p.clone();
    if (coverBottom > 0) {
      // move the orbit centre down so the memory sits higher on screen
      const unitsPerPx = (2 * d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / Math.max(1, this.height);
      const fwd = blend.clone().negate();
      const right = new THREE.Vector3().crossVectors(fwd, this.camera.up).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
      target = p.clone().addScaledVector(up, -(coverBottom / 2) * unitsPerPx);
    }
    this.flyTo3(target, target.clone().addScaledVector(blend, d));
  }

  zoomBy(f: number) {
    const off = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(off.length() / f, this.controls.minDistance, this.controls.maxDistance);
    this.flyTo3(this.controls.target.clone(), this.controls.target.clone().add(off.setLength(len)));
  }

  // ---------------------------------------------------------------- labels

  setLabels(els: Map<string, HTMLElement>, reticle: HTMLElement | null) {
    this.labelEls = els;
    this.reticle = reticle;
  }

  private project(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.width, y: (-p.y * 0.5 + 0.5) * this.height, z: p.z };
  }

  private chrome: LabelBox[] = [];
  private chromeAt = -Infinity;

  private updateLabels() {
    if (!this.layout) return;
    const camDist = this.camera.position.length();
    const camDir = this.camera.position.clone().normalize();
    // With dozens of projects the names would cover each other: where two meet,
    // the bigger project keeps its label. Zooming in brings the others back.
    const front = (l: { normal: [number, number, number] }) => Number(new THREE.Vector3(...l.normal).dot(camDir) > 0.1);
    // Measuring the page on every frame would be slow, and the controls rarely move.
    const now = performance.now();
    if (now - this.chromeAt > 500) {
      this.chrome = chromeBoxes(this.renderer.domElement);
      this.chromeAt = now;
    }
    const taken: LabelBox[] = [];
    for (const lobe of [...this.layout.lobes].sort((a, b) => front(b) - front(a) || b.count - a.count)) {
      const el = this.labelEls.get(lobe.name);
      if (!el) continue;
      const anchor = new THREE.Vector3(...lobe.center).addScaledVector(new THREE.Vector3(...lobe.normal), lobe.radius * 0.6);
      const s = this.project(anchor);
      const facing = new THREE.Vector3(...lobe.normal).dot(camDir);
      const behind = s.z > 1;
      const w = (lobe.name.length + String(lobe.count).length + 1) * 7.8 + 28;
      const box: LabelBox = { x: s.x - w / 2, y: s.y - 24, w, h: 24 };
      const dy = slideClear(this.chrome, box);
      const op = behind || facing < -0.35 || dy === null || !claim(taken, { ...box, y: box.y + dy }) ? 0 : THREE.MathUtils.clamp(0.3 + facing * 0.9, 0.1, 1);
      el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${(s.y + (dy ?? 0)).toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = String(op);
      el.style.zIndex = String(Math.round(1000 + facing * 100));
      el.style.visibility = camDist > 3 ? 'visible' : 'hidden';
    }
    if (this.reticle) {
      const sel = this.style.selectedId ? this.idIndex.get(this.style.selectedId) : undefined;
      if (sel === undefined) {
        this.reticle.style.opacity = '0';
      } else {
        const s = this.project(new THREE.Vector3().fromArray(this.pos, sel * 3));
        this.reticle.style.opacity = s.z > 1 ? '0' : '1';
        this.reticle.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }
  }

  // --------------------------------------------------------------- picking

  private pick(x: number, y: number): number {
    if (!this.neurons) return -1;
    const v = new THREE.Vector3();
    const play = this.style.playhead === null ? Infinity : this.style.playhead;
    let best = -1;
    let bestScore = Infinity;
    const radius = this.mobile ? 22 : 14;
    for (let i = 0; i < this.memories.length; i++) {
      if (play !== Infinity && new Date(this.memories[i].createdAt).getTime() > play) continue;
      v.fromArray(this.pos, i * 3).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * this.width;
      const sy = (-v.y * 0.5 + 0.5) * this.height;
      const d = Math.hypot(sx - x, sy - y);
      if (d < radius) {
        const score = d + v.z * 40; // prefer nearer neurons
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
    }
    return best;
  }

  private onPointerMove = (e: PointerEvent) => {
    if (this.down || e.pointerType === 'touch') return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const i = this.pick(x, y);
    if (i !== this.hoverIndex) {
      this.hoverIndex = i;
      this.renderer.domElement.style.cursor = i >= 0 ? 'pointer' : 'grab';
    }
    this.callbacks.onHover(i >= 0 ? this.memories[i].id : null, i >= 0 ? { x, y } : null);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const i = this.pick(e.clientX - r.left, e.clientY - r.top);
    this.callbacks.onSelect(i >= 0 ? this.memories[i].id : null);
  };

  private onPointerLeave = () => {
    this.down = null;
    if (this.hoverIndex !== -1) {
      this.hoverIndex = -1;
      this.callbacks.onHover(null, null);
    }
  };

  private onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(this.raf);
    else if (!this.disposed) this.raf = requestAnimationFrame(this.frame);
  };

  // ------------------------------------------------------------ main loop

  private resize() {
    const r = this.host.getBoundingClientRect();
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.domElement.style.width = `${this.width}px`;
    this.renderer.domElement.style.height = `${this.height}px`;
    this.composer.setSize(this.width, this.height);
    const scale = this.mobile ? 0.5 : 0.75;
    this.bloom.resolution.set(this.width * scale, this.height * scale);
    this.camera.aspect = this.width / this.height;
    const { cx, cy } = this.viewCenter();
    this.camera.setViewOffset(this.width, this.height, this.width / 2 - cx, this.height / 2 - cy, this.width, this.height);
    this.camera.updateProjectionMatrix();
  }

  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const t = this.now();
    const wall = performance.now();

    if (this.fly) {
      const k = Math.min(1, (wall - this.fly.start) / this.fly.dur);
      const e = ease(k);
      this.camera.position.lerpVectors(this.fly.fromPos, this.fly.toPos, e);
      this.controls.target.lerpVectors(this.fly.fromTarget, this.fly.toTarget, e);
      if (k >= 1) this.fly = null;
    } else if (!this.style.reducedMotion && !this.style.selectedId && wall - this.lastInteraction > 7000) {
      this.controls.autoRotate = true;
    }
    if (this.style.selectedId) this.controls.autoRotate = false;
    this.controls.update();

    // the selected neuron keeps pulsing down its own links
    if (this.style.selectedId && t - this.lastSelectedPulse > 2.4) {
      this.lastSelectedPulse = t;
      this.fire(this.style.selectedId, { kind: 'focus', depth: 1 });
    }

    this.runPending(t);
    this.updateSparks(t);
    for (const m of [this.neuronMat, this.synapseMat, this.threadMat, this.membraneMat, this.dustMat]) m.uniforms.uTime.value = t;
    this.composer.render();
    this.updateLabels();
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.resizeObs.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    this.controls.dispose();
    this.clearObjects();
    this.sparkPts.geometry.dispose();
    for (const m of [this.neuronMat, this.synapseMat, this.threadMat, this.membraneMat, this.dustMat, this.sparkMat]) m.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    el.remove();
  }
}

