import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { BrainAnatomy } from '@/lib/brain-anatomy';
import { BACKDROP_FRAG, BACKDROP_VERT, FIBRE_FRAG, FIBRE_VERT, HOT_SPOTS, LIGHT_FRAG, LIGHT_VERT, PATH_FRAG, PATH_VERT, SHELL_FRAG, SHELL_VERT, SPARK_FRAG, SPARK_VERT } from './brain-shaders';
import { firingOf, NEVER, type Firing } from '@/lib/firing';

/**
 * The living brain behind the app. The glass, the fibres and the slow sway are
 * anatomy: an illustration. Everything that lights up is data:
 *  - every light is one stored memory, brighter when it is stronger;
 *  - it fires more often the more often agents recalled it, and stays silent
 *    when they never did (see `lib/firing.ts`); the impulse then runs along the
 *    fibre next to it. Fibres without such a neighbour carry a faint impulse
 *    now and then, which is anatomy too;
 *  - red is a memory an agent just got, and the paths run from it to the front
 *    of the brain, where the agent's attention is;
 *  - a flash is a memory being saved or used while you watch.
 * Nothing is random: the same memories always fire in the same rhythm.
 *
 * There is one scene for the whole app. Pages take turns giving it a place in
 * the document (`attach`), so the brain flies from page to page.
 */

/** One memory's light. */
export interface Light {
  id: string;
  /** 0 to 1: how strong the memory is. */
  strength: number;
  archived: boolean;
  /** 0 to 1: its turn in the order the memories were saved. */
  turn: number;
  /** When it was saved, ms. */
  savedAt: number;
  /** How often agents recalled it. */
  uses: number;
}

/** Where the brain is looked at from. */
export interface Pose {
  yaw: number;
  pitch: number;
  zoom: number;
  /** Scene coordinates to look at; the middle when left out. */
  at?: [number, number, number];
}

/** A glowing line inside the brain. */
export interface Arc {
  from: string | [number, number, number];
  to: string | [number, number, number];
  /** 0 steel, 1 red. */
  red: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** A label outside the brain with a line to a point inside it. */
export interface Callout {
  /** Scene coordinates on the left half; the right half mirrors it. */
  at: [number, number, number];
  label: HTMLElement;
  line: SVGPolylineElement;
  dot: SVGCircleElement;
}

export interface SceneEvents {
  onPick: (id: string | null) => void;
  /** The person turned the brain by hand. */
  onTurned: () => void;
}

/** Side view, turned a little towards the viewer. */
export const REST: Pose = { yaw: 0.42, pitch: 0.16, zoom: 1 };
const FOV = 26;
/** Half the size of the brain, for fitting: length and height. */
const HALF = { w: 90, h: 70 };
const PATH_STEPS = 44;
/** As many as the server lists for one recall. */
const MAX_PATHS = 20;
const INTRO_S = 2.6;
/** How fast lights change when a page shows other memories. */
const FADE = 5;

const smooth = (now: number, to: number, rate: number, dt: number) => now + (to - now) * (1 - Math.exp(-rate * dt));

export class BrainScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 10, 3000);
  private readonly brain = new THREE.Group();
  private readonly shared = {
    uTime: { value: 0 },
    uMotion: { value: 1 },
    /** 0 to 1 while the brain builds up on arrival. */
    uGrow: { value: 0 },
    uHot: { value: Array.from({ length: HOT_SPOTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uPx: { value: 1 },
    /** Keeps a light the same size compared with the brain, in a low header as on a full page. */
    uView: { value: 430 },
    /** 1 awake, 0 out: the service stopped. */
    uLife: { value: 1 },
  };
  private readonly lightMat: THREE.ShaderMaterial;
  private readonly pathMat: THREE.ShaderMaterial;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly backdrop: THREE.ShaderMaterial;
  private observers: { disconnect(): void }[] = [];

  private anatomy: BrainAnatomy | null = null;
  private lights: Light[] = [];
  private index = new Map<string, number>();
  private places = new Float32Array(0);
  private points: THREE.Points | null = null;
  private paths: THREE.Mesh | null = null;
  private fibreGeo: THREE.BufferGeometry | null = null;
  private sparkGeo: THREE.BufferGeometry | null = null;
  private rhythm: Firing[] = [];
  /** Light attributes on their way to a new value. */
  private readonly fading = new Map<string, Float32Array>();
  private restPose: Pose = REST;
  private life = 1;
  /** Impulses step back while a page points at some memories only. */
  private hush = 1;
  private callouts: Callout[] = [];
  private labelBoxes: { x: number; y: number; w: number; h: number }[] = [];
  private reticle: HTMLElement | null = null;

  private yaw = REST.yaw;
  private pitch = REST.pitch;
  private toYaw = REST.yaw;
  private toPitch = REST.pitch;
  private spin = 0;
  private zoom = 1;
  private toZoom = 1;
  private readonly target = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  private fit = 420;
  private toFit = 420;
  private toShift = { x: 0, y: 0 };
  private shift = { x: 0, y: 0 };
  private focused: string | null = null;

  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private width = 1;
  private height = 1;
  private ratio = 1;
  private raf = 0;
  private last = 0;
  private born = 0;
  private visible = true;
  private still = false;
  private slow = 0;
  private past = false;
  private hot: { id: string; from: number; until: number }[] = [];
  /** The recall on screen and when its first memory lights up. */
  private recall: { ids: string[]; at: number } = { ids: [], at: 0 };
  private drag: { x: number; y: number; id: number; moved: boolean; t: number } | null = null;

  private host: HTMLElement | null = null;
  private events: SceneEvents | null = null;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x0b0f14, 1);
    const el = this.renderer.domElement;
    el.style.display = 'block';
    // Sideways turns the brain, up and down still scrolls the page.
    el.style.touchAction = 'pan-y';

    this.backdrop = new THREE.ShaderMaterial({ vertexShader: BACKDROP_VERT, fragmentShader: BACKDROP_FRAG, depthTest: false, depthWrite: false, uniforms: { uCentre: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 }, uRadius: { value: 0.6 }, uGrow: this.shared.uGrow } });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdrop);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.scene.add(sky, this.brain);

    const glow = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };
    this.lightMat = new THREE.ShaderMaterial({ ...glow, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, uniforms: { ...this.shared, uUntil: { value: 1e15 }, uBase: { value: 0 }, uPicking: { value: 0 }, uWave: { value: -1 }, uWaveFrom: { value: new THREE.Vector3() }, uSize: { value: 1 } } });
    this.pathMat = new THREE.ShaderMaterial({ ...glow, side: THREE.DoubleSide, vertexShader: PATH_VERT, fragmentShader: PATH_FRAG, uniforms: { ...this.shared, uStart: { value: 0 }, uScreen: { value: new THREE.Vector2(1, 1) }, uLoop: { value: 1 } } });
    this.sparkMat = new THREE.ShaderMaterial({ ...glow, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, uniforms: { ...this.shared, uFibres: { value: null }, uSteps: { value: 1 }, uHush: { value: 1 } } });

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.6, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('visibilitychange', this.wake);

  }

  /** Move into this place in the page. The brain glides there from where it was on screen. */
  attach(host: HTMLElement, events: SceneEvents): void {
    const was = this.host ? { box: this.host.getBoundingClientRect(), fit: this.fit, shift: { ...this.shift }, height: this.height } : this.left;
    this.detach();
    this.host = host;
    this.events = events;
    host.appendChild(this.renderer.domElement);
    const size = new ResizeObserver(() => this.resize());
    size.observe(host);
    const seen = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      this.wake();
    });
    seen.observe(host);
    this.observers = [size, seen];
    this.visible = true;
    // Always measure and draw anew here, also when this place has the size of the last one.
    this.width = 0;
    this.resize();
    if (was && this.born) {
      const box = host.getBoundingClientRect();
      const middle = (b: { left: number; top: number; width: number; height: number }) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
      const a = middle(was.box);
      const b = middle(box);
      this.shift = { x: was.shift.x + b.x - a.x, y: was.shift.y + b.y - a.y };
      this.fit = (was.fit * this.height) / was.height;
    }
    this.wake();
  }

  /** Where the brain was when the last page let go of it. */
  private left: { box: DOMRect; fit: number; shift: { x: number; y: number }; height: number } | null = null;

  /** Leave the page. Everything it showed is forgotten, the brain itself stays loaded. */
  detach(host = this.host): void {
    if (!host || host !== this.host) return;
    if (host.isConnected) this.left = { box: host.getBoundingClientRect(), fit: this.fit, shift: { ...this.shift }, height: this.height };
    this.observers.forEach((o) => o.disconnect());
    this.observers = [];
    this.renderer.domElement.remove();
    this.host = null;
    this.events = null;
    this.drag = null;
    this.callouts = [];
    this.reticle = null;
    this.focused = null;
    this.setShown(null);
    this.setMarked(null);
    this.setStrengths(null);
    this.setUntil(null);
    this.clearRecall();
    this.setLife(1);
    this.restPose = REST;
    this.wake();
  }

  /** The browser can take the graphics context away; then the page needs its still picture. */
  get lost(): boolean {
    return this.renderer.getContext().isContextLost();
  }

  // ------------------------------------------------------------------ content

  setAnatomy(a: BrainAnatomy): void {
    this.anatomy = a;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a.vertices, 3));
    g.setAttribute('aDepth', new THREE.BufferAttribute(a.depth, 1));
    g.setIndex(new THREE.BufferAttribute(a.faces, 1));
    g.computeVertexNormals();
    const shell = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, uniforms: this.shared }),
    );
    shell.renderOrder = 4;
    // Depth first, so only the nearest folds are drawn and the glass stays clear.
    const mask = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    mask.renderOrder = 1;
    this.brain.add(mask, shell, this.buildFibres(a), this.buildSparks(a));
    this.born = 0;
    this.wireFibres();
  }

  private buildFibres(a: BrainAnatomy): THREE.LineSegments {
    const n = a.fibrePoints;
    const count = a.fibres.length / 3 / n;
    const along = new Float32Array(count * n);
    const seed = new Float32Array(count * n);
    const dir = new Float32Array(count * n * 3);
    const idx = new Uint32Array(count * (n - 1) * 2);
    let k = 0;
    for (let f = 0; f < count; f++) {
      for (let i = 0; i < n; i++) {
        const v = f * n + i;
        along[v] = i / (n - 1);
        seed[v] = (f * 0.618034) % 1;
        const p = Math.max(0, i - 1) + f * n;
        const q = Math.min(n - 1, i + 1) + f * n;
        for (let c = 0; c < 3; c++) dir[v * 3 + c] = a.fibres[q * 3 + c] - a.fibres[p * 3 + c];
        if (i < n - 1) {
          idx[k++] = v;
          idx[k++] = v + 1;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a.fibres, 3));
    g.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aFire', new THREE.BufferAttribute(new Float32Array(count * n * 4), 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.fibreGeo = g;
    const lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, vertexShader: FIBRE_VERT, fragmentShader: FIBRE_FRAG, uniforms: this.shared }));
    lines.frustumCulled = false;
    lines.renderOrder = 5;
    return lines;
  }

  /** The heads of the impulses: two per fibre, one each way from where it starts. */
  private buildSparks(a: BrainAnatomy): THREE.Points {
    const n = a.fibrePoints;
    const count = a.fibres.length / 3 / n;
    const data = new Float32Array(count * n * 4);
    for (let i = 0; i < count * n; i++) data.set([a.fibres[i * 3], a.fibres[i * 3 + 1], a.fibres[i * 3 + 2], 1], i * 4);
    const tex = new THREE.DataTexture(data, n, count, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    this.sparkMat.uniforms.uFibres.value = tex;
    this.sparkMat.uniforms.uSteps.value = n;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3));
    g.setAttribute('aWhich', new THREE.BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 2 ? (i % 4 === 1 ? 1 : -1) : Math.floor(i / 4))), 2));
    g.setAttribute('aFire', new THREE.BufferAttribute(new Float32Array(count * 2 * 4), 4));
    this.sparkGeo = g;
    const p = new THREE.Points(g, this.sparkMat);
    p.frustumCulled = false;
    p.renderOrder = 6;
    return p;
  }

  /** Give each fibre the rhythm of the closest memory that fires, so the impulse starts at that memory when it fires. */
  private wireFibres(): void {
    const a = this.anatomy;
    if (!a || !this.fibreGeo || !this.sparkGeo) return;
    const n = a.fibrePoints;
    const count = a.fibres.length / 3 / n;
    const firing = this.lights
      .map((l, i) => ({ i, uses: l.archived ? 0 : l.uses }))
      .filter((l) => l.uses > 0)
      .sort((x, y) => y.uses - x.uses)
      .slice(0, 600);
    const onLine = this.fibreGeo.getAttribute('aFire') as THREE.BufferAttribute;
    const onHead = this.sparkGeo.getAttribute('aFire') as THREE.BufferAttribute;
    const probes = [0, 0.25, 0.5, 0.75, 1].map((k) => Math.round(k * (n - 1)));
    for (let f = 0; f < count; f++) {
      let best = 22 * 22;
      let who = -1;
      let from = 0;
      for (const k of probes) {
        const o = (f * n + k) * 3;
        for (const l of firing) {
          const d = (a.fibres[o] - this.places[l.i * 3]) ** 2 + (a.fibres[o + 1] - this.places[l.i * 3 + 1]) ** 2 + (a.fibres[o + 2] - this.places[l.i * 3 + 2]) ** 2;
          if (d < best) {
            best = d;
            who = l.i;
            from = k / (n - 1);
          }
        }
      }
      // No neighbour that fires: a faint impulse now and then.
      const own = (f * 0.618034) % 1;
      const r = who >= 0 ? this.rhythm[who] : { every: 9 + own * 14, offset: own * 23 };
      const v: [number, number, number, number] = [r.every, r.offset, who >= 0 ? from : 1, who >= 0 ? 1 : 0.34];
      for (let k = 0; k < n; k++) onLine.setXYZW(f * n + k, ...v);
      onHead.setXYZW(f * 2, ...v);
      onHead.setXYZW(f * 2 + 1, ...v);
    }
    onLine.needsUpdate = true;
    onHead.needsUpdate = true;
  }

  /** The memories, with one place (xyz) each. Lights that were already there keep their state. */
  setLights(lights: Light[], places: Float32Array<ArrayBuffer>): void {
    this.lights = lights;
    this.places = places;
    this.rhythm = lights.map((l) => (l.archived ? NEVER : firingOf(l.id, l.uses)));
    this.fading.clear();
    this.index = new Map(lights.map((l, i) => [l.id, i]));
    const n = lights.length;
    const base = n ? Math.min(...lights.map((l) => l.savedAt)) : 0;
    this.lightMat.uniforms.uBase.value = base;
    const g = new THREE.BufferGeometry();
    const attr = (name: string, size: number, fill: (i: number) => number) => g.setAttribute(name, new THREE.BufferAttribute(Float32Array.from({ length: n * size }, (_, i) => fill(i)), size));
    g.setAttribute('position', new THREE.BufferAttribute(places, 3));
    attr('aStrength', 1, (i) => lights[i].strength);
    attr('aArchived', 1, (i) => Number(lights[i].archived));
    attr('aTurn', 1, (i) => lights[i].turn);
    // Minutes since the first save: seconds since 1970 do not fit a 32-bit float.
    attr('aSaved', 1, (i) => (lights[i].savedAt - base) / 60_000);
    attr('aDim', 1, () => 0);
    attr('aMark', 1, () => 0);
    attr('aFire', 2, (i) => (i % 2 ? this.rhythm[i >> 1].offset : this.rhythm[i >> 1].every));
    attr('aPicked', 1, () => 0);
    attr('aFlash', 1, () => -100);
    if (this.points) {
      this.brain.remove(this.points);
      this.points.geometry.dispose();
    }
    this.points = new THREE.Points(g, this.lightMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.brain.add(this.points);
    this.lightMat.uniforms.uSize.value = Math.min(1.25, Math.max(0.62, Math.sqrt(420 / Math.max(1, n))));
    if (this.recall.ids.length) this.lightRecall();
    this.wireFibres();
  }

  /** Dim every memory that is not in the set. `null` shows them all. */
  setShown(ids: ReadonlySet<string> | null): void {
    this.fade('aDim', (l) => (ids && !ids.has(l.id) ? 1 : 0));
    this.hush = ids ? 0.35 : 1;
  }

  /** Make these stand out, without moving the brain. */
  setMarked(ids: ReadonlySet<string> | null): void {
    this.fade('aMark', (l) => (ids?.has(l.id) ? 1 : 0));
  }

  /** Show other strengths than today's, such as those in a month. `null` is today. */
  setStrengths(of: ((id: string) => number) | null): void {
    this.fade('aStrength', (l) => (of ? of(l.id) : l.strength));
  }

  /** 1 awake, 0 out. */
  setLife(life: number): void {
    this.life = life;
  }

  /** Where the brain rests on this page. */
  setRest(p: Pose): void {
    this.restPose = p;
    if (!this.focused) this.rest();
  }

  private fade(name: string, value: (l: Light) => number): void {
    if (!this.points) return;
    this.fading.set(name, Float32Array.from(this.lights, value));
  }

  private stepFades(dt: number): void {
    const k = this.still ? 1 : 1 - Math.exp(-FADE * dt);
    for (const [name, to] of this.fading) {
      const a = this.points?.geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!a || a.count !== to.length) {
        this.fading.delete(name);
        continue;
      }
      let open = 0;
      const now = a.array as Float32Array;
      for (let i = 0; i < to.length; i++) {
        now[i] += (to[i] - now[i]) * k;
        open = Math.max(open, Math.abs(to[i] - now[i]));
      }
      if (open < 0.004) {
        now.set(to);
        this.fading.delete(name);
      }
      a.needsUpdate = true;
    }
  }

  /** Only show what was saved by then (ms). `null` is now. */
  setUntil(ms: number | null): void {
    this.lightMat.uniforms.uUntil.value = ms === null ? 1e15 : (ms - (this.lightMat.uniforms.uBase.value as number)) / 60_000;
    // The recall belongs to now, not to the past being shown.
    this.past = ms !== null;
    if (this.paths) this.paths.visible = !this.past;
  }

  /** Flash memories that were just saved or used. */
  flash(ids: string[]): void {
    const now = this.shared.uTime.value;
    const want = new Map(ids.map((id, i) => [id, now + i * 0.09]));
    this.edit('aFlash', (l, was) => want.get(l.id) ?? was);
    this.heat(ids, now, now + 3);
  }

  /**
   * Show a recall: a wave of searching goes out from the front of the brain,
   * the picked memories light up in the order they ranked, and their paths run
   * back to the front. `quiet` shows only the result.
   */
  showRecall(ids: string[], quiet = false): number {
    const now = this.shared.uTime.value;
    const wait = quiet || this.still ? 0 : 1.25;
    this.recall = { ids, at: now + wait };
    this.lightMat.uniforms.uWave.value = wait ? now : -1;
    this.lightMat.uniforms.uWaveFrom.value.fromArray(this.front(0));
    const n = this.lightRecall();
    return this.still ? 0 : (wait + n * 0.16 + 1.3) * 1000;
  }

  private lightRecall(): number {
    const { at } = this.recall;
    const known = this.recall.ids.filter((id) => this.index.has(id)).slice(0, MAX_PATHS);
    const rank = new Map(known.map((id, i) => [id, i]));
    this.fill('aPicked', (l) => (rank.has(l.id) ? at + rank.get(l.id)! * 0.16 : 0));
    this.lightMat.uniforms.uPicking.value = known.length ? 1 : 0;
    this.hot = [];
    this.heat(known, at, Infinity);
    this.drawPaths(known.map((id, i) => ({ from: this.placeOf(id)!, to: this.front(i + 1), red: 1 })), at + 0.35);
    return known.length;
  }

  clearRecall(): void {
    this.recall = { ids: [], at: 0 };
    this.lightMat.uniforms.uWave.value = -1;
    this.lightRecall();
  }

  /** Lines between memories, or from a memory to a point. They draw themselves in order. */
  showArcs(arcs: Arc[]): void {
    const end = (e: Arc['from']) => (typeof e === 'string' ? this.placeOf(e) : e);
    this.drawPaths(
      arcs.flatMap((a) => {
        const from = end(a.from);
        const to = end(a.to);
        return from && to ? [{ from, to, red: a.red }] : [];
      }),
      this.shared.uTime.value + 0.1,
    );
  }

  /** Where a memory sits. */
  placeOf(id: string): [number, number, number] | null {
    const i = this.index.get(id);
    return i === undefined ? null : [this.places[i * 3], this.places[i * 3 + 1], this.places[i * 3 + 2]];
  }

  private heat(ids: string[], from: number, until: number): void {
    this.hot = [...this.hot.filter((h) => h.until > this.shared.uTime.value), ...ids.filter((id) => this.index.has(id)).map((id, i) => ({ id, from: from + i * 0.16, until }))].slice(-HOT_SPOTS);
  }

  /** The i-th place at the front of the brain where a memory arrives. */
  private front(i: number): [number, number, number] {
    const a = this.anatomy?.anchors.working;
    if (!a?.length) return [-60, 10, 20];
    const k = (i % (a.length / 3)) * 3;
    return [a[k], a[k + 1], a[k + 2]];
  }

  private drawPaths(lines: { from: [number, number, number]; to: [number, number, number]; red: number }[], start: number): void {
    if (this.paths) {
      this.brain.remove(this.paths);
      this.paths.geometry.dispose();
      this.paths = null;
    }
    if (!lines.length || !this.anatomy) return;
    const n = PATH_STEPS;
    const verts = lines.length * n * 2;
    const pos = new Float32Array(verts * 3);
    const next = new Float32Array(verts * 3);
    const side = new Float32Array(verts);
    const along = new Float32Array(verts);
    const lane = new Float32Array(verts);
    const red = new Float32Array(verts);
    const idx: number[] = [];
    lines.forEach((l, p) => {
      const from = new THREE.Vector3(...l.from);
      const to = new THREE.Vector3(...l.to);
      // Over the middle of the brain, like the long bundles that join its ends. Short ones stay low.
      const lift = Math.min(1, from.distanceTo(to) / 70) * (26 + (p % 4) * 7);
      const c1 = from.clone().multiplyScalar(0.55).add(new THREE.Vector3(6, lift, 0));
      const c2 = to.clone().multiplyScalar(0.55).add(new THREE.Vector3(8, lift * 0.9, 0));
      const curve = new THREE.CubicBezierCurve3(from, c1, c2, to).getPoints(n - 1);
      curve.forEach((q, k) => {
        const ahead = k < n - 1 ? curve[k + 1] : q.clone().multiplyScalar(2).sub(curve[k - 1]);
        for (const s of [0, 1]) {
          const v = (p * n + k) * 2 + s;
          q.toArray(pos, v * 3);
          ahead.toArray(next, v * 3);
          side[v] = s * 2 - 1;
          along[v] = k / (n - 1);
          lane[v] = p;
          red[v] = l.red;
        }
        if (k < n - 1) {
          const v = (p * n + k) * 2;
          idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        }
      });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aNext', new THREE.BufferAttribute(next, 3));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    g.setAttribute('aLane', new THREE.BufferAttribute(lane, 1));
    g.setAttribute('aRed', new THREE.BufferAttribute(red, 1));
    g.setIndex(idx);
    this.pathMat.uniforms.uStart.value = start;
    this.paths = new THREE.Mesh(g, this.pathMat);
    this.paths.frustumCulled = false;
    this.paths.visible = !this.past;
    this.paths.renderOrder = 6;
    this.brain.add(this.paths);
  }

  private fill(name: string, value: (l: Light) => number): void {
    this.edit(name, (l) => value(l));
  }

  private edit(name: string, value: (l: Light, was: number) => number): void {
    const a = this.points?.geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) return;
    this.lights.forEach((l, i) => a.setX(i, value(l, a.getX(i))));
    a.needsUpdate = true;
  }

  // ------------------------------------------------------------------ camera

  /** Turn to a point and come closer. */
  lookAt(at: [number, number, number], zoom = 1.14): void {
    const reach = Math.hypot(at[0], at[2]);
    if (reach > 6) {
      // Towards it, but never past the side view: from behind, a brain is a round blob that no longer fits.
      // A memory on the far half shows through the glass.
      const want = -Math.atan2(at[0], Math.abs(at[2]));
      this.toYaw = this.nearest(this.restPose.yaw + THREE.MathUtils.clamp((want - this.restPose.yaw) * 0.62, -0.55, 0.5));
    }
    this.toPitch = THREE.MathUtils.clamp(0.1 + at[1] * 0.004, -0.3, 0.5);
    // A wide stage is already filled from top to bottom: coming closer would run into the timeline.
    const wide = this.width > 900;
    this.toZoom = wide ? 0.95 : zoom;
    this.toTarget.fromArray(at).multiplyScalar(wide ? 0.04 : 0.3);
    this.spin = 0;
  }

  /** Turn to one memory and mark it. */
  focus(id: string | null): void {
    this.focused = id;
    const i = id ? this.index.get(id) : undefined;
    if (i === undefined) return;
    const p = this.places;
    this.lookAt([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], 1.2);
  }

  /** Take the mark off a memory. The page decides where to look next. */
  unfocus(): void {
    if (!this.focused) return;
    this.rest();
  }

  /** The build-up on arrival is over. */
  get grown(): boolean {
    return this.shared.uGrow.value >= 1;
  }

  /** The anatomy is in. */
  get built(): boolean {
    return !!this.anatomy;
  }

  rest(): void {
    this.focused = null;
    this.toYaw = this.nearest(this.restPose.yaw);
    this.toPitch = this.restPose.pitch;
    this.toZoom = this.restPose.zoom;
    this.toTarget.fromArray(this.restPose.at ?? [0, 0, 0]);
    this.spin = 0;
  }

  /** The same angle, on the turn closest to where the brain is now. */
  private nearest(a: number): number {
    const turn = Math.PI * 2;
    return a + Math.round((this.yaw - a) / turn) * turn;
  }

  setInsets(i: Insets): void {
    this.insets = i;
    this.frameUp();
  }

  setCallouts(list: Callout[]): void {
    this.callouts = list;
    this.measureLabels();
  }

  setReticle(el: HTMLElement | null): void {
    this.reticle = el;
  }

  /** No sway, no build-up, no waves. */
  setStill(still: boolean): void {
    this.still = still;
    this.shared.uMotion.value = still ? 0 : 1;
    this.pathMat.uniforms.uLoop.value = still ? 0 : 1;
    if (still) this.shared.uGrow.value = 1;
  }

  // ------------------------------------------------------------------ frame

  private resize(): void {
    if (!this.host) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2) * (1 - this.slow * 0.2);
    if (width === this.width && height === this.height && ratio === this.ratio) return;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(this.width, this.height);
    this.shared.uPx.value = this.ratio;
    this.shared.uView.value = 430 * (this.height / 780);
    this.pathMat.uniforms.uScreen.value.set(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.frameUp();
    this.measureLabels();
    // A new size empties the canvas. Waiting for the next frame would show that.
    this.draw();
  }

  /** Fit the brain into the part of the canvas that nothing covers. */
  private frameUp(): void {
    const { top, right, bottom, left } = this.insets;
    const w = Math.max(60, this.width - left - right);
    const h = Math.max(60, this.height - top - bottom);
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.toFit = Math.max((HALF.h * this.height) / (h * tan), (HALF.w * this.width) / (w * tan * this.camera.aspect));
    this.toShift = { x: (right - left) / 2, y: (bottom - top) / 2 };
    if (!this.born || this.still) {
      this.shift = { ...this.toShift };
      this.fit = this.toFit;
    }
    this.backdrop.uniforms.uCentre.value.set((left + w / 2) / this.width, 1 - (top + h / 2) / this.height);
    this.backdrop.uniforms.uAspect.value = this.camera.aspect;
    this.backdrop.uniforms.uRadius.value = (Math.max(w * 0.62, h * 0.7) / this.height) * 1.05;
  }

  private measureLabels(): void {
    if (!this.host) return;
    const box = this.host.getBoundingClientRect();
    this.labelBoxes = this.callouts.map(({ label }) => {
      const r = label.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
    });
  }

  private wake = () => {
    const run = !!this.host && this.visible && document.visibilityState === 'visible';
    if (run && !this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.tick);
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  };

  private late = 0;

  private tick = (ms: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const gap = this.last ? (ms - this.last) / 1000 : 1 / 60;
    this.last = ms;
    this.pace(gap);
    const dt = Math.min(gap, 0.05);
    this.shared.uTime.value += dt;
    this.step(dt);
    this.draw();
  };

  /** A device that cannot keep up gets fewer pixels rather than a stutter. */
  private pace(gap: number): void {
    if (gap > 0.25 || this.slow >= 3) return;
    this.late = Math.max(0, this.late + (gap > 0.024 ? 1 : -0.5));
    if (this.late < 45) return;
    this.late = 0;
    this.slow++;
    this.resize();
  }

  private step(dt: number): void {
    const t = this.shared.uTime.value;
    if (this.anatomy && this.shared.uGrow.value < 1) {
      this.born ||= t;
      this.shared.uGrow.value = this.still ? 1 : Math.min(1, (t - this.born) / INTRO_S);
    }
    if (!this.drag) {
      this.toYaw += this.spin * dt;
      this.spin *= Math.exp(-2.4 * dt);
    }
    const rate = this.drag ? 18 : 3.1;
    this.yaw = smooth(this.yaw, this.toYaw, rate, dt);
    this.pitch = smooth(this.pitch, this.toPitch, rate, dt);
    this.zoom = smooth(this.zoom, this.toZoom, 3.1, dt);
    this.shift.x = smooth(this.shift.x, this.toShift.x, 4, dt);
    this.shift.y = smooth(this.shift.y, this.toShift.y, 4, dt);
    this.fit = smooth(this.fit, this.toFit, 4, dt);
    this.shared.uLife.value = smooth(this.shared.uLife.value, this.life, 1.6, dt);
    this.sparkMat.uniforms.uHush.value = smooth(this.sparkMat.uniforms.uHush.value as number, this.hush, 4, dt);
    this.stepFades(dt);
    this.target.lerp(this.toTarget, 1 - Math.exp(-3.1 * dt));

    this.shared.uHot.value.forEach((v, i) => {
      const h = this.hot[i];
      const at = h ? this.index.get(h.id) : undefined;
      if (!h || at === undefined) {
        v.w = smooth(v.w, 0, 4, dt);
        return;
      }
      v.set(this.places[at * 3], this.places[at * 3 + 1], this.places[at * 3 + 2], smooth(v.w, !this.past && t >= h.from && t < h.until ? 1 : 0, 3, dt));
    });
  }

  private draw(): void {
    const t = this.shared.uTime.value;
    const sway = this.still ? 0 : this.shared.uLife.value;
    const settle = this.still ? 0 : (1 - this.shared.uGrow.value) ** 3;
    this.brain.rotation.set(this.pitch + sway * Math.sin(t * 0.21) * 0.035, this.yaw + sway * Math.sin(t * 0.16) * 0.17 - settle * 1.1, 0);
    this.brain.updateMatrixWorld();
    const aim = this.target.clone().applyMatrix4(this.brain.matrixWorld);
    const far = (this.fit / this.zoom) * (1 + settle * 0.25);
    this.camera.position.set(aim.x, aim.y, aim.z * 0.3 + far);
    this.camera.near = Math.max(1, far - 260);
    this.camera.far = far + 260;
    this.camera.setViewOffset(this.width, this.height, this.shift.x, this.shift.y, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.composer.render();
    this.drawOverlay();
  }

  private project(x: number, y: number, z: number): { x: number; y: number; z: number } {
    const v = new THREE.Vector3(x, y, z).applyMatrix4(this.brain.matrixWorld);
    const depth = v.z;
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height, z: depth };
  }

  private drawOverlay(): void {
    this.callouts.forEach((c, i) => {
      const box = this.labelBoxes[i];
      if (!box?.w) return;
      const [x, y, z] = c.at;
      const near = this.project(x, y, z);
      const other = this.project(x, y, -z);
      const p = near.z >= other.z ? near : other;
      const right = p.x > box.x + box.w / 2;
      const above = box.y + box.h < p.y;
      const sx = THREE.MathUtils.clamp(p.x, box.x + 10, box.x + box.w - 10);
      const inside = p.x > box.x && p.x < box.x + box.w;
      // Leave from the edge that faces the point, then one bend.
      const start = inside ? { x: sx, y: above ? box.y + box.h : box.y } : { x: right ? box.x + box.w : box.x, y: box.y + box.h / 2 };
      const bend = inside ? { x: sx, y: p.y } : { x: p.x - (right ? 1 : -1) * Math.min(Math.abs(p.x - start.x), Math.abs(p.y - start.y)), y: start.y };
      // Stop at the ring.
      const run = Math.hypot(p.x - bend.x, p.y - bend.y) || 1;
      const stop = Math.max(0, 1 - 5 / run);
      const tip = { x: bend.x + (p.x - bend.x) * stop, y: bend.y + (p.y - bend.y) * stop };
      c.line.setAttribute('points', `${start.x.toFixed(1)},${start.y.toFixed(1)} ${bend.x.toFixed(1)},${bend.y.toFixed(1)} ${tip.x.toFixed(1)},${tip.y.toFixed(1)}`);
      c.dot.setAttribute('cx', p.x.toFixed(1));
      c.dot.setAttribute('cy', p.y.toFixed(1));
    });
    if (this.reticle) {
      const i = this.focused ? this.index.get(this.focused) : undefined;
      this.reticle.hidden = i === undefined;
      if (i !== undefined) {
        const p = this.project(this.places[i * 3], this.places[i * 3 + 1], this.places[i * 3 + 2]);
        this.reticle.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      }
    }
  }

  // ------------------------------------------------------------------ hands

  private onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, t: e.timeStamp };
    this.spin = 0;
  };

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) {
      if (e.pointerType === 'mouse') this.renderer.domElement.style.cursor = this.pick(e) ? 'pointer' : 'grab';
      return;
    }
    if (e.pointerId !== d.id) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      this.renderer.domElement.setPointerCapture(d.id);
      this.renderer.domElement.style.cursor = 'grabbing';
      this.toYaw = this.yaw;
      this.events?.onTurned();
    }
    const turn = 3.4 / Math.min(this.width, 700);
    this.toYaw += dx * turn;
    this.toPitch = THREE.MathUtils.clamp(this.toPitch + dy * turn * 0.7, -0.9, 1.1);
    const dt = Math.max(1, e.timeStamp - d.t) / 1000;
    this.spin = THREE.MathUtils.clamp((dx * turn) / dt, -5, 5);
    Object.assign(d, { x: e.clientX, y: e.clientY, t: e.timeStamp });
  };

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    this.drag = null;
    this.renderer.domElement.style.cursor = 'grab';
    if (!d || d.moved) {
      if (d && e.timeStamp - d.t > 80) this.spin = 0;
      return;
    }
    this.events?.onPick(this.pick(e));
  };

  private onCancel = () => {
    this.drag = null;
  };

  /** Zoom with the wheel, unless the page itself needs it to scroll. */
  private onWheel = (e: WheelEvent) => {
    const page = this.host?.closest('main');
    if (!e.ctrlKey && page && page.scrollHeight > page.clientHeight + 4) return;
    e.preventDefault();
    this.toZoom = THREE.MathUtils.clamp(this.toZoom * Math.exp(-e.deltaY * 0.0012), 0.8, 3.2);
    this.events?.onTurned();
  };

  /** The memory under the pointer: the closest light within a fingertip, nearer ones first. */
  private pick(e: PointerEvent): string | null {
    if (!this.host) return null;
    const box = this.host.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const reach = e.pointerType === 'mouse' ? 11 : 24;
    const until = this.lightMat.uniforms.uUntil.value as number;
    const g = this.points?.geometry;
    if (!g) return null;
    let best: string | null = null;
    let score = Infinity;
    for (let i = 0; i < this.lights.length; i++) {
      if (g.getAttribute('aSaved').getX(i) > until || g.getAttribute('aDim').getX(i) > 0.5) continue;
      const p = this.project(this.places[i * 3], this.places[i * 3 + 1], this.places[i * 3 + 2]);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > reach) continue;
      const s = d - p.z * 0.06 - (g.getAttribute('aPicked').getX(i) > 0 ? 8 : 0);
      if (s < score) {
        score = s;
        best = this.lights[i].id;
      }
    }
    return best;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.detach();
    document.removeEventListener('visibilitychange', this.wake);
    this.observers.forEach((o) => o.disconnect());
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of [m.material].flat()) mat?.dispose();
    });
    this.bloom.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
