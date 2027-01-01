import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { COLORS, STUDIO } from './glsl';
import { clamp, smooth, type Frame, type Piece } from './kit';
import type { Insets } from './types';

/**
 * The stage every page's own picture stands on: one graphics context, the same
 * studio light and the same glow, with a different picture on each page. It
 * fits the picture into the part of the page the text leaves free, turns it by
 * hand, and stops drawing when nobody can see it.
 */

export interface StageEvents {
  onPick: (id: string | null) => void;
  onHover: (id: string | null) => void;
}

/** A label that follows a point in the picture. */
export interface StageTag {
  id: string;
  el: HTMLElement;
}

const FOV = 27;
const DEEP = 600;
/** A still picture is drawn this many frames in a row: WebKit does not always show the last draw of a canvas that then stays quiet. */
const STILL_FRAMES = 3;

/** Draws the picture, and under it its mirror image in the floor. */
class PicturePass extends Pass {
  private readonly draw: (r: THREE.WebGLRenderer) => void;

  constructor(draw: (r: THREE.WebGLRenderer) => void) {
    super();
    this.draw = draw;
    this.needsSwap = false;
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(read);
    renderer.clear();
    this.draw(renderer);
  }
}

/** Rolls bright light off softly and leaves the dark page exactly as dark as the page around it. */
class FinishPass extends Pass {
  private readonly mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec3 c = max(texture2D(tDiffuse, vUv).rgb, 0.0);
        c += max(max(c.r, max(c.g, c.b)) - 1.0, 0.0) * 0.10;
        c = min(c, 0.7) + 0.3 * (1.0 - exp(-max(c - 0.7, 0.0) / 0.3));
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        gl_FragColor = vec4(c + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
      }
    `,
  });
  private readonly quad = new FullScreenQuad(this.mat);

  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    this.mat.uniforms.tDiffuse.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }
}

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly back = new THREE.Scene();
  private readonly scene = new THREE.Scene();
  private readonly ground = new THREE.Scene();
  private readonly rig = new THREE.Group();
  private readonly deck: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 10, 3000);
  private readonly backdrop: THREE.ShaderMaterial;
  private observers: { disconnect(): void }[] = [];

  private host: HTMLElement | null = null;
  private events: StageEvents | null = null;
  private piece: Piece<unknown> | null = null;
  private tags: StageTag[] = [];

  private yaw = 0;
  private pitch = 0;
  private toYaw = 0;
  private toPitch = 0;
  private fling = 0;
  private wander = 0;
  private zoom = 1;
  private readonly aim = new THREE.Vector3();
  private fit = 400;
  private toFit = 400;
  private shift = { x: 0, y: 0 };
  private toShift = { x: 0, y: 0 };
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private width = 0;
  private height = 0;
  private ratio = 1;
  private raf = 0;
  private last = 0;
  private t = 0;
  private grow = 0;
  /** Frames a still picture has yet to draw. */
  private owed = 0;
  private visible = true;
  private still = false;
  private slow = 0;
  private late = 0;
  private fresh = true;
  private hovered: string | null = null;
  private drag: { x: number; y: number; id: number; moved: boolean; t: number } | null = null;
  private dragged = false;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x07090c, 1);
    this.renderer.autoClear = false;
    const el = this.renderer.domElement;
    el.style.display = 'block';
    // Sideways turns the picture, up and down still scrolls the page.
    el.style.touchAction = 'pan-y';
    el.style.setProperty('-webkit-tap-highlight-color', 'transparent');

    const env = this.studioLight();
    this.scene.environment = env;
    this.scene.add(this.rig);

    this.backdrop = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uCentre: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 }, uRadius: { value: 0.6 }, uGrow: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        ${COLORS}
        uniform vec2 uCentre;
        uniform float uAspect;
        uniform float uRadius;
        uniform float uGrow;
        varying vec2 vUv;
        void main() {
          vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0) / uRadius;
          float edge = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
          vec2 l = d - vec2(-0.45, 0.25), r = d - vec2(0.50, -0.05);
          vec3 c = vec3(0.0022, 0.0046, 0.0076) * exp(-dot(l, l) * 2.2) + RED * 0.0115 * exp(-dot(r, r) * 2.8);
          gl_FragColor = vec4(PAGE + c * edge * uGrow, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdrop);
    sky.frustumCulled = false;
    this.back.add(sky);

    this.deck = new THREE.Mesh(
      new THREE.PlaneGeometry(DEEP * 2, DEEP * 2).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uReach: { value: 160 } },
        vertexShader: 'varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          ${COLORS}
          uniform float uReach;
          varying vec3 vAt;
          void main() {
            float r = length(vAt.xz) / uReach;
            float a = smoothstep(2.2, 1.1, r);
            vec3 c = PAGE + (GLASS * 0.006 + RED * 0.007 * smoothstep(-0.4, 1.0, vAt.x / uReach)) * exp(-r * r * 2.2);
            gl_FragColor = vec4(c, a * mix(0.74, 0.97, smoothstep(0.1, 1.2, r)));
          }
        `,
      }),
    );
    this.ground.add(this.deck);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new PicturePass((r) => this.paint(r)));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.6, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new FinishPass());

    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('click', this.onClick);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('pointerleave', this.onLeave);
    document.addEventListener('visibilitychange', this.wake);
  }

  /** The lamps, as something metal can mirror. */
  private studioLight(): THREE.Texture {
    const room = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${COLORS}${STUDIO} varying vec3 vD; void main() { gl_FragColor = vec4(studio(normalize(vD), 0.03) * 1.6, 1.0); }`,
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
    room.add(ball);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const tex = pmrem.fromScene(room, 0, 0.1, 100).texture;
    pmrem.dispose();
    ball.geometry.dispose();
    mat.dispose();
    return tex;
  }

  /** The browser can take the graphics context away; then the page needs its still picture. */
  get lost(): boolean {
    return this.renderer.getContext().isContextLost();
  }

  attach(host: HTMLElement, piece: Piece<unknown>, events: StageEvents): void {
    this.detach();
    this.host = host;
    this.events = events;
    this.piece = piece;
    this.rig.clear();
    this.rig.add(piece.root);
    host.appendChild(this.renderer.domElement);
    this.yaw = this.toYaw = piece.rest.yaw;
    this.pitch = this.toPitch = piece.rest.pitch;
    this.wander = this.fling = 0;
    this.zoom = 1;
    this.aim.set(0, 0, 0);
    this.t = 0;
    this.grow = this.still ? 1 : 0;
    this.fresh = true;
    this.bloom.strength = piece.bloom ?? 0.42;
    this.deck.visible = piece.floor !== undefined;
    this.deck.material.uniforms.uReach.value = Math.max(piece.half.w, piece.half.h) * 1.1;
    const size = new ResizeObserver(() => this.resize());
    size.observe(host);
    const seen = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      this.wake();
    });
    seen.observe(host);
    this.observers = [size, seen];
    this.visible = true;
    this.width = 0;
    this.resize();
    this.wake();
  }

  detach(host = this.host): void {
    if (!host || host !== this.host) return;
    this.observers.forEach((o) => o.disconnect());
    this.observers = [];
    this.renderer.domElement.remove();
    this.rig.clear();
    this.host = null;
    this.events = null;
    this.piece = null;
    this.tags = [];
    this.drag = null;
    this.hovered = null;
    this.wake();
  }

  setInsets(i: Insets): void {
    this.insets = i;
    this.frameUp();
    this.redraw();
  }

  setTags(tags: StageTag[]): void {
    this.tags = tags;
  }

  setStill(still: boolean): void {
    this.still = still;
    if (still) this.grow = 1;
    this.wake();
    this.redraw();
  }

  /** Something changed. Moving pictures show it by themselves, a still one is drawn again. */
  redraw(): void {
    if (!this.still) return;
    this.owed = STILL_FRAMES;
    this.wake();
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
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.frameUp();
    // A new size empties the canvas. Waiting for the next frame would show that.
    this.step(0);
    this.draw();
    this.redraw();
  }

  private frameUp(): void {
    if (!this.piece || !this.width) return;
    const { top, right, bottom, left } = this.insets;
    const w = Math.max(60, this.width - left - right);
    const h = Math.max(60, this.height - top - bottom);
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const half = this.piece.half;
    this.toFit = Math.max((half.h * this.height) / (h * tan), (half.w * this.width) / (w * tan * this.camera.aspect));
    this.toShift = { x: (right - left) / 2, y: (bottom - top) / 2 };
    if (this.fresh || this.still) {
      this.shift = { ...this.toShift };
      this.fit = this.toFit;
    }
    this.backdrop.uniforms.uCentre.value.set((left + w / 2) / this.width, 1 - (top + h / 2) / this.height);
    this.backdrop.uniforms.uAspect.value = this.camera.aspect;
    this.backdrop.uniforms.uRadius.value = (Math.max(w * 0.6, h * 0.75) / this.height) * 1.05;
  }

  private wake = () => {
    const run = !!this.host && this.visible && (!this.still || this.owed > 0) && document.visibilityState === 'visible';
    if (run && !this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.tick);
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  };

  private tick = (ms: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (this.still) {
      this.step(0);
      this.draw();
      this.owed--;
      this.wake();
      return;
    }
    const gap = this.last ? (ms - this.last) / 1000 : 1 / 60;
    this.last = ms;
    this.pace(gap);
    this.step(Math.min(gap, 0.05));
    this.draw();
  };

  /** A device that cannot keep up gets fewer pixels rather than a stutter. */
  private pace(gap: number): void {
    if (gap > 0.25 || this.slow >= 3 || this.t < 1) return;
    this.late = Math.max(0, this.late + (gap > 0.024 ? 1 : -0.5));
    if (this.late < 45) return;
    this.late = 0;
    this.slow++;
    this.resize();
  }

  private step(dt: number): void {
    const p = this.piece;
    if (!p) return;
    this.fresh = this.t < 0.3;
    this.t += dt;
    this.grow = this.still ? 1 : Math.min(1, this.t / (p.intro ?? 1.8));
    if (!this.drag) {
      this.toYaw += this.fling * dt;
      this.fling *= Math.exp(-2.4 * dt);
      if (p.spin && !this.still) this.toYaw += p.spin * dt;
    }
    if (p.turn !== undefined) this.toYaw = clamp(this.toYaw, p.rest.yaw - p.turn, p.rest.yaw + p.turn);
    const rate = this.drag ? 18 : 3.4;
    this.yaw = this.still ? this.toYaw : smooth(this.yaw, this.toYaw, rate, dt);
    this.pitch = this.still ? this.toPitch : smooth(this.pitch, this.toPitch, rate, dt);
    const k = this.still ? 1 : 1 - Math.exp(-2.6 * dt);
    const f = p.focus?.() ?? null;
    this.zoom += ((f?.zoom ?? 1) - this.zoom) * k;
    if (f) this.aim.lerp(f.at, k);
    else this.aim.multiplyScalar(1 - k);
    this.shift.x = smooth(this.shift.x, this.toShift.x, 4, dt);
    this.shift.y = smooth(this.shift.y, this.toShift.y, 4, dt);
    this.fit = smooth(this.fit, this.toFit, 4, dt);
    this.wander = this.still ? 0 : Math.sin(this.t * 0.17) * (p.sway ?? 0);
    this.backdrop.uniforms.uGrow.value = this.grow;

    const settle = (1 - this.grow) ** 3;
    this.rig.rotation.set(this.pitch + this.wander * 0.2, this.yaw + this.wander - settle * 0.5, 0);
    this.rig.position.set(0, 0, 0);
    this.rig.updateMatrixWorld();
    const aim = this.aim.clone().applyMatrix4(this.rig.matrixWorld);
    const far = (this.fit / this.zoom) * (1 + settle * 0.12);
    this.camera.position.set(aim.x, aim.y, aim.z + far);
    this.camera.near = Math.max(2, far * 0.12);
    this.camera.far = far + DEEP * 2;
    this.camera.setViewOffset(this.width, this.height, this.shift.x, this.shift.y, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const frame: Frame = { t: this.t, dt, grow: this.grow, still: this.still, px: this.ratio, height: this.height, camera: this.camera };
    p.step(frame);
  }

  private paint(r: THREE.WebGLRenderer): void {
    const floor = this.piece?.floor;
    r.render(this.back, this.camera);
    r.clearDepth();
    if (floor !== undefined) {
      const root = this.piece!.root;
      root.scale.y = -1;
      root.position.y = 2 * floor;
      r.render(this.scene, this.camera);
      root.scale.y = 1;
      root.position.y = 0;
      r.clearDepth();
      this.deck.position.y = floor;
      this.ground.rotation.copy(this.rig.rotation);
      r.render(this.ground, this.camera);
    }
    r.render(this.scene, this.camera);
  }

  private draw(): void {
    if (!this.width) return;
    this.composer.render();
    if (!this.tags.length || !this.piece?.spots) return;
    const want = new Map(this.tags.map((t) => [t.id, t.el]));
    const boxes = new Map<HTMLElement, { x: number; y: number; w: number; h: number }>();
    // Pictures hand out the same vector again and again, so each spot is used at once.
    for (const [id, at, r = 0] of this.piece.spots()) {
      const el = want.get(id);
      if (!el) continue;
      want.delete(id);
      const p = this.project(at);
      const off = Math.max(0, r) * p.scale * 0.72;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const centred = el.classList.contains('is-centre');
      const side = centred ? -w / 2 : p.x + off + w + 22 > this.width ? -off - w - 28 : off;
      el.style.visibility = this.grow > 0.85 ? '' : 'hidden';
      // Names of what is behind go above it, so they don't cover what is in front.
      const down = r > 0 && p.z < 0 ? -off - h - 22 : off;
      const y = centred ? p.y + down : Math.max(6, p.y + down);
      el.style.transform = `translate(${(p.x + side).toFixed(1)}px, ${y.toFixed(1)}px)`;
      boxes.set(el, { x: p.x + side, y, w, h });
    }
    for (const el of want.values()) el.style.visibility = 'hidden';
    // Where two names meet, the one pointed at stays, then the one that comes first.
    const kept: { x: number; y: number; w: number; h: number }[] = [];
    for (const { el } of [...this.tags].sort((a, b) => Number(b.el.classList.contains('is-over')) - Number(a.el.classList.contains('is-over')))) {
      const b = boxes.get(el);
      if (!b) continue;
      // A control never hides.
      const meets = !el.classList.contains('is-centre') && kept.some((k) => b.x < k.x + k.w + 4 && k.x < b.x + b.w + 4 && b.y < k.y + k.h + 4 && k.y < b.y + b.h + 4);
      el.classList.toggle('is-under', meets);
      if (!meets) kept.push(b);
    }
  }

  private project(at: THREE.Vector3): { x: number; y: number; z: number; scale: number } {
    const v = at.clone().applyMatrix4(this.rig.matrixWorld);
    const z = v.z;
    const scale = this.height / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.max(1, this.camera.position.z - z));
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height, z, scale };
  }

  // ------------------------------------------------------------------ hands

  private onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, t: e.timeStamp };
    this.fling = 0;
  };

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) {
      if (e.pointerType === 'mouse') this.hover(this.pick(e));
      return;
    }
    if (e.pointerId !== d.id || !this.piece) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      this.renderer.domElement.setPointerCapture(d.id);
      this.renderer.domElement.style.cursor = 'grabbing';
    }
    const by = 3.4 / Math.min(this.width, 700);
    const dt = Math.max(1, e.timeStamp - d.t) / 1000;
    if (this.piece.slide) this.piece.slide((dx * this.fit) / this.height);
    else {
      this.toYaw += dx * by;
      this.fling = clamp((dx * by) / dt, -4, 4);
    }
    this.toPitch = clamp(this.toPitch + dy * by * 0.6, ...this.piece.tip);
    Object.assign(d, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    this.redraw();
  };

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    this.drag = null;
    this.dragged = !!d?.moved;
    this.renderer.domElement.style.cursor = 'grab';
    if (d?.moved && e.timeStamp - d.t > 80) this.fling = 0;
  };

  // On the click, not on the finger going up: a phone sends the click after that, and
  // it would land on, and close, whatever the pick has just opened under the finger.
  private onClick = (e: MouseEvent) => {
    if (!this.dragged) this.events?.onPick(this.pick(e as PointerEvent));
  };

  private onCancel = () => {
    this.drag = null;
  };

  private onLeave = () => this.hover(null);

  private hover(id: string | null): void {
    this.renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
    if (id === this.hovered) return;
    this.hovered = id;
    this.events?.onHover(id);
  }

  /** What is under the pointer: the closest thing within a fingertip, nearer ones first. */
  private pick(e: PointerEvent): string | null {
    if (!this.host || !this.piece?.spots) return null;
    const box = this.host.getBoundingClientRect();
    const reach = e.pointerType === 'mouse' ? 26 : 40;
    let best: string | null = null;
    let score = Infinity;
    for (const [id, at, r = 0] of this.piece.spots()) {
      // Less than nothing: only a place for a name.
      if (r < 0) continue;
      const p = this.project(at);
      const d = Math.max(0, Math.hypot(p.x - (e.clientX - box.left), p.y - (e.clientY - box.top)) - r * p.scale);
      if (d > reach) continue;
      const s = d - p.z * 0.05;
      if (s < score) {
        score = s;
        best = id;
      }
    }
    return best;
  }
}
