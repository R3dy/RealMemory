/**
 * The Map: every memory is a cell in living tissue, one colony per project (or
 * kind). Cells fire in their own memory's rhythm, links carry the impulses,
 * and a recall lights up what the agent just got. Zoom in and the cells show
 * their branches, then what they say. Drawn on a plain canvas, so it needs no
 * graphics card. Nothing here is random.
 */
import type { GraphEdge, Memory } from '@/lib/data';
import { NEVER, firingOf, hash, type Firing } from '@/lib/firing';
import { claim, type LabelBox } from '@/lib/label-boxes';
import { TYPE_COLOR, headlineOf, isRecent } from '@/lib/memory-model';
import { SPACING, type TissueLayout } from '@/lib/tissue-layout';
import { backdrop, branches, glow, haze, soma } from './cell-art';

export type TissueLens = 'state' | 'type';
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** One name on the picture, moved by the scene. */
export interface TissueName {
  el: HTMLElement;
  count: HTMLElement;
}

interface Cell {
  id: string;
  m: Memory;
  group: number;
  /** Where it is and where it belongs. It glides when that changes. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  z: number;
  /** 0 not there, 1 full grown. */
  grown: number;
  /** Seconds after the picture opened at which it appears. */
  born: number;
  leaving: boolean;
  created: number;
  strength: number;
  recent: boolean;
  archived: boolean;
  fire: Firing;
  turn: number;
  shape: number;
  phase: number;
  /** On screen in the last frame. */
  sx: number;
  sy: number;
  heat: number;
  lines: string[] | null;
  wide: number;
}

interface Link {
  from: Cell;
  to: Cell;
  bend: number;
}

const RED = '#fa2f4c';
const LIGHT = '#dce8f8';
const MIDDLE = '#a4b8ca';
const DIM = '#74879a';
const GONE = '#46525e';

/** Cell with its branches, in map units. */
const REACH = 52;
const CLOSEST = 6.4;
/** Distance between cells on screen (px) from which their text shows. */
const READABLE = 78;
const TEXT_W = 134;
/** A colony smaller than this on screen (px) keeps its name to itself until you come closer. */
const NAMED = 25;
/** Seconds an impulse needs along a link. */
const RUN = 1.1;

const ease = (k: number) => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;

export class TissueScene {
  onSelect: (id: string | null) => void = () => {};
  onHover: (id: string | null, at: { x: number; y: number } | null) => void = () => {};

  private g: CanvasRenderingContext2D;
  private cells = new Map<string, Cell>();
  private links: Link[] = [];
  private layout: TissueLayout = { cells: [], colonies: [], width: 0, height: 0 };
  private names: (TissueName | null)[] = [];
  private lens: TissueLens = 'state';
  private selected: string | null = null;
  private near = new Set<string>();
  private matches: Set<string> | null = null;
  private playhead: number | null = null;
  private pings = new Map<string, number>();
  private insets: Insets = { top: 20, right: 20, bottom: 20, left: 20 };
  private still = false;

  private w = 0;
  private h = 0;
  private ratio = 1;
  /** Middle of the free part of the screen, in map units, and pixels per unit. */
  private cam = { x: 0, y: 0, s: 1 };
  private to = { x: 0, y: 0, s: 1 };
  private speed = { x: 0, y: 0 };
  /** Higher follows faster. */
  private pull = 9;
  private cover = 0;
  private coverNow = 0;
  private fitted = true;

  private t0 = 0;
  private last = 0;
  private raf = 0;
  private visible = true;
  private slow = 0;
  private quality = 1;
  private chrome: LabelBox[] = [];
  private chromeAt = -1;
  private dense = 1;
  private measured = new Map<number, { w: number; h: number }>();
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private moved = false;
  private tapAt = 0;
  private io: IntersectionObserver;
  private ro: ResizeObserver;
  private gone = false;

  private canvas: HTMLCanvasElement;
  /** Places the names keep clear of. */
  private boxes: () => LabelBox[];

  constructor(canvas: HTMLCanvasElement, boxes: () => LabelBox[]) {
    this.canvas = canvas;
    this.boxes = boxes;
    this.g = canvas.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.io = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      this.wake();
    });
    this.io.observe(canvas);
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    canvas.addEventListener('pointerleave', this.leave);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    canvas.addEventListener('keydown', this.key);
    this.resize();
  }

  destroy(): void {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.down);
    c.removeEventListener('pointermove', this.move);
    c.removeEventListener('pointerup', this.up);
    c.removeEventListener('pointercancel', this.up);
    c.removeEventListener('pointerleave', this.leave);
    c.removeEventListener('wheel', this.wheel);
    c.removeEventListener('keydown', this.key);
  }

  /* ---- what is on it ---- */

  setData(memories: Memory[], edges: GraphEdge[], layout: TissueLayout, now: number): void {
    const first = this.cells.size === 0;
    const by = new Map(memories.map((m) => [m.id, m]));
    const seen = new Set<string>();
    const order = first ? new Map([...memories].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((m, i) => [m.id, i / memories.length])) : null;
    for (const at of layout.cells) {
      const m = by.get(at.id);
      if (!m) continue;
      seen.add(at.id);
      const h = hash(at.id);
      const old = this.cells.get(at.id);
      const facts = {
        m,
        group: at.group,
        hx: at.x,
        hy: at.y,
        z: at.z,
        leaving: false,
        created: Date.parse(m.createdAt),
        strength: m.weight,
        recent: m.status !== 'archived' && isRecent(m, now),
        archived: m.status === 'archived',
        fire: m.status === 'archived' ? NEVER : firingOf(m.id, m.accessCount),
        lines: null,
        wide: 0,
      };
      if (old) Object.assign(old, facts);
      else
        this.cells.set(at.id, {
          ...facts,
          id: at.id,
          x: at.x,
          y: at.y,
          grown: 0,
          born: order ? 0.25 + (order.get(at.id) ?? 0) * 1.5 : 0,
          turn: ((h >>> 4) & 0xff) / 40.6,
          shape: h >>> 24,
          phase: (h & 0xffff) / 10430,
          sx: -1e4,
          sy: -1e4,
          heat: 0,
        });
    }
    for (const c of this.cells.values()) if (!seen.has(c.id)) c.leaving = true;
    this.layout = layout;
    this.links = [];
    for (const e of edges) {
      const from = this.cells.get(e.source);
      const to = this.cells.get(e.target);
      if (from && to && from !== to) this.links.push({ from, to, bend: hash(e.source + e.target) & 1 ? 0.22 : -0.22 });
    }
    this.around();
    this.clamp();
    if (first) {
      const f = this.frame();
      this.to = f;
      // It opens close to the memory used last and draws back.
      const used = memories.reduce<Memory | null>((a, m) => (m.status === 'active' && (!a || m.updatedAt > a.updatedAt) ? m : a), null);
      const c = used && this.cells.get(used.id);
      this.cam = this.still || !c ? { ...f } : { x: f.x + (c.hx - f.x) * 0.7, y: f.y + (c.hy - f.y) * 0.7, s: f.s * 2.3 };
      this.pull = 2.1;
      this.t0 = 0;
    } else if (this.fitted) this.fit();
    this.wake();
  }

  setNames(names: (TissueName | null)[]): void {
    this.names = names;
    this.measured.clear();
    this.wake();
  }

  setLens(lens: TissueLens): void {
    this.lens = lens;
    this.wake();
  }

  setSelected(id: string | null): void {
    this.selected = id;
    if (!id) this.cover = 0;
    this.around();
    this.wake();
  }

  /** Lights only these, and brings them into view. */
  setMatches(ids: Set<string> | null): void {
    const had = this.matches;
    this.matches = ids;
    if (ids?.size) this.show([...ids]);
    else if (had && !this.selected) this.fit();
    this.wake();
  }

  setPlayhead(t: number | null): void {
    this.playhead = t;
    this.wake();
  }

  setPings(p: Map<string, number>): void {
    this.pings = p;
    this.wake();
  }

  setInsets(i: Insets): void {
    this.insets = i;
    if (this.fitted) this.to = this.frame();
    this.wake();
  }

  setStill(on: boolean): void {
    this.still = on;
    if (on) this.cam = { ...this.to };
    this.wake();
  }

  private around(): void {
    this.near.clear();
    if (!this.selected) return;
    for (const l of this.links) {
      if (l.from.id === this.selected) this.near.add(l.to.id);
      if (l.to.id === this.selected) this.near.add(l.from.id);
    }
  }

  /* ---- the camera ---- */

  private room() {
    const { top, right, bottom, left } = this.insets;
    return { w: Math.max(60, this.w - left - right), h: Math.max(60, this.h - top - bottom) };
  }

  /** The view that shows this part of the map, or all of it. */
  private frame(box?: { x0: number; y0: number; x1: number; y1: number }, most = 2.6) {
    const b = box ?? { x0: 0, y0: 0, x1: Math.max(1, this.layout.width), y1: Math.max(1, this.layout.height) };
    const room = this.room();
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, s: Math.min(most, room.w / Math.max(40, b.x1 - b.x0), room.h / Math.max(40, b.y1 - b.y0)) };
  }

  private go(to: { x: number; y: number; s: number }, pull = 5): void {
    this.to = to;
    this.pull = pull;
    this.speed = { x: 0, y: 0 };
    if (this.still) this.cam = { ...to };
    this.wake();
  }

  fit(): void {
    this.cover = 0;
    this.fitted = true;
    this.go(this.frame());
  }

  zoomBy(k: number): void {
    this.fitted = false;
    this.go({ ...this.to, s: this.limit(this.to.s * k) }, 9);
    this.clamp();
  }

  private limit(s: number): number {
    return Math.min(CLOSEST, Math.max(this.frame().s * 0.75, s));
  }

  /** Near enough to read it, in the middle of what a sheet over the bottom `cover` pixels leaves free. */
  focus(id: string, cover = 0): void {
    const c = this.cells.get(id);
    if (!c) return;
    this.cover = cover;
    this.fitted = false;
    this.go({ x: c.hx, y: c.hy, s: Math.min(CLOSEST, Math.max(this.to.s, 2.7)) }, 4);
  }

  focusColony(i: number): void {
    const c = this.layout.colonies[i];
    if (!c) return;
    this.fitted = false;
    this.go(this.frame({ x0: c.x - c.r, y0: c.y - c.r, x1: c.x + c.r, y1: c.y + c.r }, 3.4), 4);
  }

  private show(ids: string[]): void {
    const at = ids.map((id) => this.cells.get(id)).filter((c) => c !== undefined);
    if (!at.length) return;
    this.fitted = false;
    this.go(
      this.frame({
        x0: Math.min(...at.map((c) => c.hx)) - 40,
        y0: Math.min(...at.map((c) => c.hy)) - 40,
        x1: Math.max(...at.map((c) => c.hx)) + 40,
        y1: Math.max(...at.map((c) => c.hy)) + 40,
      }),
      4,
    );
  }

  private clamp(): void {
    this.to.x = Math.min(this.layout.width, Math.max(0, this.to.x));
    this.to.y = Math.min(this.layout.height, Math.max(0, this.to.y));
  }

  /** The point on screen where the camera's middle is. */
  private middle() {
    const { top, right, bottom, left } = this.insets;
    const free = this.h - this.coverNow;
    const y = this.coverNow ? free / 2 + 6 : (top + this.h - bottom) / 2;
    return { x: (left + this.w - right) / 2, y };
  }

  /* ---- hands ---- */

  private at(e: { clientX: number; clientY: number }) {
    const b = this.canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  private hit(p: { x: number; y: number }, reach: number): Cell | null {
    let best: Cell | null = null;
    let d = Math.max(reach, 7 * this.cam.s) ** 2;
    for (const c of this.cells.values()) {
      if (c.leaving || c.grown < 0.4) continue;
      const q = (c.sx - p.x) ** 2 + (c.sy - p.y) ** 2;
      if (q < d) {
        d = q;
        best = c;
      }
    }
    return best;
  }

  private down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, this.at(e));
    this.moved = this.pointers.size > 1;
    this.speed = { x: 0, y: 0 };
    this.to = { ...this.cam };
    this.pinch = this.spread();
    this.wake();
  };

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private move = (e: PointerEvent) => {
    const p = this.at(e);
    const was = this.pointers.get(e.pointerId);
    if (!was) {
      if (e.pointerType !== 'mouse') return;
      const c = this.hit(p, 12);
      this.canvas.style.cursor = c ? 'pointer' : 'grab';
      this.onHover(c?.id ?? null, c ? { x: c.sx, y: c.sy } : null);
      return;
    }
    const others = this.pointers.size > 1;
    const dx = p.x - was.x;
    const dy = p.y - was.y;
    if (!this.moved && Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 3 : 7)) return;
    if (!this.moved) {
      this.moved = true;
      this.fitted = false;
      this.onHover(null, null);
      this.canvas.style.cursor = 'grabbing';
    }
    this.pointers.set(e.pointerId, p);
    const share = others ? 0.5 : 1;
    this.to.x -= (dx * share) / this.cam.s;
    this.to.y -= (dy * share) / this.cam.s;
    this.speed = { x: this.speed.x * 0.5 - (dx / this.cam.s) * 0.5, y: this.speed.y * 0.5 - (dy / this.cam.s) * 0.5 };
    if (others) {
      const [a, b] = [...this.pointers.values()];
      const now = this.spread();
      if (this.pinch > 0) this.zoomAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, now / this.pinch);
      this.pinch = now;
      this.speed = { x: 0, y: 0 };
    }
    this.pull = 40;
    this.clamp();
    if (this.still) this.cam = { ...this.to };
    this.wake();
  };

  /** Zooms and keeps the point under the fingers where it is. */
  private zoomAt(p: { x: number; y: number }, k: number): void {
    const s = this.limit(this.to.s * k);
    const mid = this.middle();
    const real = 1 / this.to.s - 1 / s;
    this.to.x += (p.x - mid.x) * real;
    this.to.y += (p.y - mid.y) * real;
    this.to.s = s;
    this.fitted = false;
  }

  private up = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    this.pinch = this.spread();
    this.canvas.style.cursor = 'grab';
    if (this.pointers.size || e.type === 'pointercancel') return;
    if (this.moved) {
      // It keeps gliding for a moment.
      const fast = Math.hypot(this.speed.x, this.speed.y) * this.cam.s;
      if (fast > 1.5 && !this.still) {
        this.to.x += this.speed.x * 11;
        this.to.y += this.speed.y * 11;
        this.pull = 5;
        this.clamp();
        this.wake();
      }
      return;
    }
    const p = this.at(e);
    const c = this.hit(p, e.pointerType === 'mouse' ? 12 : 24);
    const twice = performance.now() - this.tapAt < 320;
    this.tapAt = performance.now();
    if (!c && twice) {
      this.zoomAt(p, 1.9);
      this.pull = 7;
      this.clamp();
      if (this.still) this.cam = { ...this.to };
      this.wake();
      return;
    }
    this.onSelect(c?.id ?? null);
  };

  private leave = () => this.onHover(null, null);

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoomAt(this.at(e), Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0024)));
    this.pull = 14;
    this.clamp();
    if (this.still) this.cam = { ...this.to };
    this.wake();
  };

  private key = (e: KeyboardEvent) => {
    const step = 90 / this.cam.s;
    const go = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (go) {
      this.fitted = false;
      this.go({ x: this.to.x + go[0], y: this.to.y + go[1], s: this.to.s }, 9);
      this.clamp();
    } else if (e.key === '+' || e.key === '=') this.zoomBy(1.35);
    else if (e.key === '-') this.zoomBy(1 / 1.35);
    else if (e.key === '0') this.fit();
    else return;
    e.preventDefault();
  };

  /* ---- drawing ---- */

  private resize(): void {
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    // Never below one: words must stay sharp.
    this.ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1) * this.quality);
    this.canvas.width = Math.round(this.w * this.ratio);
    this.canvas.height = Math.round(this.h * this.ratio);
    this.chromeAt = -1;
    if (this.fitted) {
      this.to = this.frame();
      if (this.still) this.cam = { ...this.to };
    }
    if (this.layout.cells.length) this.paint(performance.now());
    this.wake();
  }

  private wake(): void {
    if (!this.raf && this.visible && !this.gone) this.raf = requestAnimationFrame(this.loop);
  }

  private loop = (ms: number) => {
    this.raf = 0;
    if (this.gone) return;
    this.paint(ms);
    if (this.visible && !this.still) this.raf = requestAnimationFrame(this.loop);
  };

  private colour(c: Cell): string {
    if (c.archived) return GONE;
    if (this.lens === 'type') return TYPE_COLOR[c.m.type];
    if (c.recent) return RED;
    return c.strength >= 0.5 ? LIGHT : c.strength >= 0.2 ? MIDDLE : DIM;
  }

  private paint(ms: number): void {
    const { g, w, h, still } = this;
    if (w < 2 || h < 2) return;
    this.t0 ||= ms;
    const t = (ms - this.t0) / 1000;
    const dt = Math.min(0.05, Math.max(0.001, (ms - this.last) / 1000));
    // A slow device gets fewer pixels, not fewer frames.
    if (this.last && t > 3 && !still) {
      this.slow = this.slow * 0.95 + (ms - this.last) * 0.05;
      if (this.slow > 27 && this.ratio > 1) {
        this.quality *= 0.75;
        this.slow = 16;
        this.last = ms;
        this.resize();
        return;
      }
    }
    this.last = ms;
    const wall = Date.now();

    // Camera
    const f = still ? 1 : 1 - Math.exp(-dt * this.pull);
    this.cam.x += (this.to.x - this.cam.x) * f;
    this.cam.y += (this.to.y - this.cam.y) * f;
    this.cam.s *= (this.to.s / this.cam.s) ** f;
    this.coverNow += (this.cover - this.coverNow) * (still ? 1 : 1 - Math.exp(-dt * 6));
    if (Math.abs(this.coverNow - this.cover) < 0.5) this.coverNow = this.cover;
    const { x: cx, y: cy, s } = this.cam;
    const mid = this.middle();
    const swayX = still ? 0 : Math.sin(t * 0.21) * 5;
    const swayY = still ? 0 : Math.cos(t * 0.17) * 4;

    // Every frame starts from a clean state: some WebKit builds carry the last one over, and apply it twice.
    g.save();
    g.scale(this.ratio, this.ratio);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';

    // Far behind, out of focus
    const bs = Math.max(w, h) * 1.35 * (0.85 + 0.15 * Math.min(2.4, s));
    g.globalAlpha = 0.9;
    g.drawImage(backdrop(), w / 2 - bs / 2 - (cx - this.layout.width / 2) * s * 0.12 - swayX * 1.6, h / 2 - bs / 2 - (cy - this.layout.height / 2) * s * 0.12 - swayY * 1.6, bs, bs);

    const chosen = this.selected;
    const focusing = chosen !== null || this.matches !== null;

    // Colonies
    const shown = new Array<number>(this.layout.colonies.length).fill(0);
    this.layout.colonies.forEach((c, i) => {
      const x = mid.x + (c.x - cx) * s;
      const y = mid.y + (c.y - cy) * s;
      const open = ease((t - 0.2 - i * 0.03) / 1.1);
      const r = c.r * s * (still ? 1 : open);
      if (x + r * 1.6 < 0 || x - r * 1.6 > w || y + r * 1.6 < 0 || y - r * 1.6 > h) return;
      g.globalAlpha = focusing ? 0.35 : 0.8;
      g.drawImage(haze('#4c6f8d'), x - r * 1.5, y - r * 1.5, r * 3, r * 3);
      // Its skin, never quite still.
      g.globalAlpha = (focusing ? 0.1 : 0.24) * (still ? 1 : open);
      g.strokeStyle = '#a9c4da';
      g.lineWidth = 1;
      g.beginPath();
      const steps = r > 90 ? 64 : 32;
      for (let k = 0; k <= steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const own = still ? 0 : t;
        const wob = 1 + 0.022 * Math.sin(a * 3 + own * 0.7 + i) + 0.014 * Math.sin(a * 5 - own * 0.5 + i * 2);
        const px = x + Math.cos(a) * r * wob;
        const py = y + Math.sin(a) * r * wob;
        if (k) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.stroke();
    });

    // Cells: where they are and how hot
    const glide = still ? 1 : 1 - Math.exp(-dt * 3.4);
    for (const c of this.cells.values()) {
      const there = !c.leaving && (this.playhead === null || c.created <= this.playhead) && (still || t >= c.born);
      c.grown = still ? Number(there) : c.grown + (Number(there) - c.grown) * (1 - Math.exp(-dt * (there ? 4.5 : 8)));
      if (c.leaving && c.grown < 0.02) {
        this.cells.delete(c.id);
        continue;
      }
      c.x += (c.hx - c.x) * glide;
      c.y += (c.hy - c.y) * glide;
      const depth = 1 + c.z * 0.055;
      const drift = still ? 0 : 0.9;
      c.sx = mid.x + (c.x + Math.sin(t * 0.6 + c.phase) * drift - cx) * s * depth + swayX * c.z;
      c.sy = mid.y + (c.y + Math.cos(t * 0.5 + c.phase * 1.7) * drift - cy) * s * depth + swayY * c.z;
      if (there && !c.archived) shown[c.group]++;
      let heat = 0;
      if (!still && c.fire.every) {
        const since = (t + c.fire.offset) % c.fire.every;
        heat = Math.min(1, since / 0.05) * Math.exp(-since * 3.1);
      }
      c.heat = heat;
    }

    // Links, and what runs along them. The more there are in view, the fainter each one.
    this.dense = Math.min(1, (36 / Math.max(1, this.links.length)) ** 0.8 * (s / this.frame().s));
    for (const l of this.links) this.link(l, t, wall, focusing);

    // The branches first, bodies over them
    const readable = Math.min(1, Math.max(0, (SPACING * s - READABLE) / 22));
    const big = REACH * s > 92;
    for (const c of this.cells.values()) {
      const r = (REACH * s * (0.78 + 0.34 * c.strength) * (1 + c.z * 0.08)) / 2;
      if (c.grown < 0.02 || c.sx < -r || c.sx > w + r || c.sy < -r || c.sy > h + r) continue;
      const on = this.lit(c);
      const k = c.grown;
      const colour = this.colour(c);
      const red = colour === RED;
      const found = this.matches?.has(c.id) ?? false;
      const level = found ? 1 : c.archived ? 0.3 : 0.34 + 0.66 * c.strength;
      const size = r * (0.5 + 0.5 * k);
      g.save();
      g.translate(c.sx, c.sy);
      g.rotate(c.turn);
      const arms = branches(c.shape, colour, big);
      g.globalAlpha = on * k * level * 0.62;
      g.drawImage(arms, -size, -size, size * 2, size * 2);
      if (c.heat > 0.05) {
        g.globalAlpha = on * k * c.heat * 0.85;
        g.drawImage(branches(c.shape, red ? RED : LIGHT, big), -size * 1.03, -size * 1.03, size * 2.06, size * 2.06);
      }
      g.restore();
      const body = this.body(c, found) * k * (1 + 0.22 * c.heat);
      const halo = body * (3 + 3.2 * c.heat + (red ? 1 : 0) + (found ? 2.4 + (still ? 0 : 0.8 * Math.sin(t * 2.6 + c.phase)) : 0));
      g.globalAlpha = on * k * Math.min(1, level * (red ? 0.62 : 0.42) + 0.7 * c.heat);
      g.drawImage(glow(colour), c.sx - halo, c.sy - halo, halo * 2, halo * 2);
      g.globalAlpha = on * k * Math.min(1, level + c.heat);
      g.drawImage(soma(colour), c.sx - body, c.sy - body, body * 2, body * 2);
      this.recalled(c, wall, body);
    }

    if (chosen) this.ring(chosen, t);
    this.words(readable, shown, mid, focusing);
    g.restore();
  }

  /** Radius on screen. It grows slower than the map does, so close up there is room for words. */
  private body(c: Cell, found: boolean): number {
    return Math.max(found ? 3 : 1.5, (2.5 + 3.6 * c.strength) * this.cam.s ** 0.72 * (1 + c.z * 0.08));
  }

  /** How much of it to show while something else has the attention. */
  private lit(c: Cell): number {
    if (this.matches && !this.matches.has(c.id)) return 0.1;
    if (this.selected && c.id !== this.selected && !this.near.has(c.id)) return this.matches ? 1 : 0.34;
    return 1;
  }

  /** An agent just got this one: a red wave leaves it. */
  private recalled(c: Cell, wall: number, body: number): void {
    const at = this.pings.get(c.id);
    if (at === undefined) return;
    const age = (wall - at) / 1000;
    if (age < 0 || age > 3.4) return;
    const { g } = this;
    const k = age / 3.4;
    g.globalAlpha = (1 - k) ** 2;
    g.drawImage(glow(RED), c.sx - body * 9, c.sy - body * 9, body * 18, body * 18);
    g.strokeStyle = '#ff5a72';
    for (const late of [0, 0.35]) {
      const q = ease((age - late) / 2.2);
      if (q <= 0 || q >= 1) continue;
      g.globalAlpha = (1 - q) * 0.9;
      g.lineWidth = 2 * (1 - q) + 0.4;
      g.beginPath();
      g.arc(c.sx, c.sy, body + q * 62, 0, 7);
      g.stroke();
    }
  }

  private link(l: Link, t: number, wall: number, focusing: boolean): void {
    const { g } = this;
    const [a, b] = [l.from, l.to];
    const k = Math.min(a.grown, b.grown);
    if (k < 0.05) return;
    const mine = this.selected !== null && (a.id === this.selected || b.id === this.selected);
    const quiet = focusing && !mine ? 0.3 : 1;
    const qx = (a.sx + b.sx) / 2 - (b.sy - a.sy) * l.bend;
    const qy = (a.sy + b.sy) / 2 + (b.sx - a.sx) * l.bend;
    if (Math.max(a.sx, b.sx, qx) < 0 || Math.min(a.sx, b.sx, qx) > this.w || Math.max(a.sy, b.sy, qy) < 0 || Math.min(a.sy, b.sy, qy) > this.h) return;
    g.lineCap = 'round';
    for (const [wide, alpha] of [[5, 0.07], [1.5, 0.5]] as const) {
      g.globalAlpha = k * quiet * alpha * (mine ? 1.6 : this.dense);
      g.strokeStyle = LIGHT;
      g.lineWidth = wide;
      g.beginPath();
      g.moveTo(a.sx, a.sy);
      g.quadraticCurveTo(qx, qy, b.sx, b.sy);
      g.stroke();
    }
    if (this.still) return;
    const run = (at: number, back: boolean, colour: string) => {
      if (at < 0 || at > 1) return;
      for (let i = 6; i >= 0; i--) {
        const q = at - i * 0.028;
        if (q < 0) continue;
        const u = back ? 1 - q : q;
        const v = 1 - u;
        const x = v * v * a.sx + 2 * v * u * qx + u * u * b.sx;
        const y = v * v * a.sy + 2 * v * u * qy + u * u * b.sy;
        const r = 9 - i;
        g.globalAlpha = k * quiet * (mine ? 1 : 0.3 + 0.7 * this.dense) * (i ? 0.32 * (1 - i / 7) : 1);
        g.drawImage(glow(colour), x - r, y - r, r * 2, r * 2);
      }
    };
    for (const [c, back] of [[a, false], [b, true]] as const) {
      if (c.fire.every) run(((t + c.fire.offset) % c.fire.every) / RUN, back, LIGHT);
      const ping = this.pings.get(c.id);
      if (ping !== undefined) run((wall - ping) / 1000 / RUN, back, RED);
    }
  }

  private ring(id: string, t: number): void {
    const c = this.cells.get(id);
    if (!c) return;
    const { g } = this;
    const r = Math.max(15, 12 * this.cam.s) + (this.still ? 0 : Math.sin(t * 2.4) * 1.6);
    g.globalAlpha = 0.6;
    g.drawImage(glow(RED), c.sx - r * 2, c.sy - r * 2, r * 4, r * 4);
    g.globalAlpha = 1;
    g.strokeStyle = '#ff4a63';
    g.lineWidth = 2;
    const turn = this.still ? 0 : t * 0.5;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.arc(c.sx, c.sy, r, turn + i * 2.094, turn + i * 2.094 + 1.5);
      g.stroke();
    }
  }

  /** Names of the colonies, then what the cells say once you are close enough. */
  private words(readable: number, shown: number[], mid: { x: number; y: number }, focusing: boolean): void {
    const { g, w, h } = this;
    const now = performance.now();
    if (this.chromeAt < 0 || now - this.chromeAt > 600) {
      this.chrome = this.boxes();
      this.chromeAt = now;
    }
    const taken = [...this.chrome];
    const { x: cx, y: cy, s } = this.cam;
    const edge = w - Math.max(4, this.insets.right - 14);
    this.layout.colonies.forEach((c, i) => {
      const name = this.names[i];
      if (!name) return;
      let box = this.measured.get(i);
      if (!box) {
        box = { w: name.el.offsetWidth, h: name.el.offsetHeight };
        if (box.w) this.measured.set(i, box);
      }
      const count = shown[i].toLocaleString();
      if (name.count.textContent !== count) name.count.textContent = count;
      const x = mid.x + (c.x - cx) * s;
      const top = mid.y + (c.y - c.r - cy) * s;
      const bottom = mid.y + (c.y + c.r - cy) * s;
      // On its upper edge; a colony larger than the screen keeps its name in view.
      let y = top - box.h * 0.6;
      if (y < 4 && bottom > box.h + 30) y = 4;
      const at = { x: Math.min(edge - box.w, Math.max(4, x - box.w / 2)), y, w: box.w, h: box.h };
      const off = x + c.r * s < 10 || x - c.r * s > w - 10 || bottom < 10 || y > h - 10;
      const ok = !off && shown[i] > 0 && c.r * s >= NAMED && claim(taken, at, 2);
      name.el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      name.el.classList.toggle('is-off', !ok);
      name.el.classList.toggle('is-quiet', focusing);
    });

    if (readable <= 0) return;
    g.globalCompositeOperation = 'source-over';
    g.font = '500 12px Inter, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    const near = [...this.cells.values()]
      .filter((c) => c.grown > 0.6 && c.sx > -60 && c.sx < w + 60 && c.sy > -60 && c.sy < h + 30)
      .sort((a, b) => Number(b.id === this.selected) - Number(a.id === this.selected) || b.strength - a.strength || a.id.localeCompare(b.id));
    // No words over another cell's body.
    for (const c of near) {
      const r = this.body(c, false);
      taken.push({ x: c.sx - r, y: c.sy - r, w: r * 2, h: r * 2 });
    }
    for (const c of near) {
      const on = this.lit(c);
      if (on < 0.2) continue;
      if (!c.lines) {
        c.lines = wrap(g, headlineOf(c.m), TEXT_W, 3);
        c.wide = Math.max(...c.lines.map((l) => g.measureText(l).width));
      }
      const plate = { x: c.sx - c.wide / 2 - 8, y: c.sy + this.body(c, false) + 5, w: c.wide + 16, h: c.lines.length * 16 + 9 };
      if (!claim(taken, plate, 2)) continue;
      g.globalAlpha = readable * (on < 1 ? 0.5 : 1);
      g.fillStyle = 'rgba(11,15,20,.78)';
      g.beginPath();
      g.roundRect(plate.x, plate.y, plate.w, plate.h, 8);
      g.fill();
      g.fillStyle = c.archived ? '#97a3ab' : '#f4f2ee';
      c.lines.forEach((line, i) => g.fillText(line, c.sx, plate.y + 6 + i * 16));
    }
  }
}

function wrap(g: CanvasRenderingContext2D, text: string, width: number, most: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
    if (lines.length === most) break;
  }
  if (lines.length < most && line) lines.push(line);
  else if (lines.length === most) lines[most - 1] += '…';
  return lines.map((l) => {
    if (g.measureText(l).width <= width + 8) return l;
    while (l.length > 4 && g.measureText(`${l}…`).width > width) l = l.slice(0, -1);
    return `${l.replace(/…$/, '')}…`;
  });
}
