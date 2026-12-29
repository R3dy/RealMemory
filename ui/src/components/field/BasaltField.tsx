import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import type { GraphEdge, Memory } from '@/lib/data';
import { hexToWorld, type FieldLayout } from '@/lib/field-layout';
import { chromeBoxes, claim, type LabelBox } from '@/lib/label-boxes';
import { TYPE_COLOR, isRecent, strengthOf } from '@/lib/memory-model';

/**
 * The Basalt field: every memory is a hex column on an isometric plane.
 * Height is weight. Tops show state (strong / medium / weak, red when the
 * memory was touched in the last 24 hours) or type. Canvas 2D, no WebGL, so it
 * runs on any laptop or phone.
 */

export type FieldLens = 'state' | 'type';

export interface FieldInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BasaltFieldHandle {
  flyTo: (island: string) => void;
  /** Centre a memory; `coverBottom` px at the bottom are hidden by a sheet. */
  focusMemory: (id: string, coverBottom?: number) => void;
  fit: () => void;
  zoomBy: (factor: number) => void;
}

interface Props {
  memories: Memory[];
  edges: GraphEdge[];
  layout: FieldLayout;
  lens: FieldLens;
  selectedId: string | null;
  /** ids that match the current search / filter; null = everything matches */
  matches: Set<string> | null;
  /** ms epoch: hide memories created after this (timeline replay); null = now */
  playhead: number | null;
  /** memory id -> ms epoch when a live event touched it */
  pings: Map<string, number>;
  insets: FieldInsets;
  reducedMotion?: boolean;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null, at: { x: number; y: number } | null) => void;
}

const SQUASH = 0.56;
const HEX_R = 0.9; // world radius of a column (cell = 1), leaves a seam
const MAX_H = 7.5; // world height of a weight-1.0 column
const MIN_H = 0.35;
const BG = [11, 15, 20] as const; // Night #0B0F14
const DAY = 86_400_000;

type RGB = [number, number, number];
const hex2rgb = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: RGB | readonly number[], b: RGB | readonly number[], t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB | readonly number[], a = 1) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

const STATE_TOP: Record<string, RGB> = {
  strong: hex2rgb('#e9eef1'),
  medium: hex2rgb('#97a3ab'),
  weak: hex2rgb('#4d5761'),
};
const RED = hex2rgb('#fa2f4c');
const GHOST = hex2rgb('#1a2027');

// unit flat-top hex corners, y down; indices 0..5 at 0,60,...,300 degrees
const CORNERS = Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 3) * i;
  return [Math.cos(a), Math.sin(a)] as const;
});

interface Geo {
  id: string;
  poly: [number, number][]; // screen hull for hit testing
  topX: number;
  topY: number;
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

const BasaltField = forwardRef<BasaltFieldHandle, Props>(function BasaltField(
  { memories, edges, layout, lens, selectedId, matches, playhead, pings, insets, reducedMotion, onSelect, onHover },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Where the page's own controls sit, so labels stay out from under them. */
  const chromeRef = useRef<{ at: number; boxes: LabelBox[] }>({ at: -Infinity, boxes: [] });
  const wrapRef = useRef<HTMLDivElement>(null);
  const cam = useRef({ scale: 10, ox: 0, oy: 0 });
  const camAnim = useRef<{ from: typeof cam.current; to: typeof cam.current; t0: number; dur: number } | null>(null);
  const introT0 = useRef<number>(performance.now());
  const hoverId = useRef<string | null>(null);
  const geo = useRef<Geo[]>([]);
  const raf = useRef<number | null>(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const fitted = useRef(false);

  const byId = useMemo(() => new Map(memories.map((m) => [m.id, m])), [memories]);
  const now = useMemo(() => Date.now(), []);

  // world-space columns sorted back to front
  const columns = useMemo(() => {
    const cols = layout.cells
      .map((c) => {
        const m = byId.get(c.id);
        if (!m) return null;
        const w = hexToWorld(c.q, c.r);
        return { m, x: w.x, y: w.y, island: c.island };
      })
      .filter(Boolean) as { m: Memory; x: number; y: number; island: string }[];
    cols.sort((a, b) => a.y - b.y || a.x - b.x);
    return cols;
  }, [layout, byId]);

  const islandAnchors = useMemo(
    () =>
      layout.islands.map((is) => {
        const c = hexToWorld(is.q, is.r);
        return { ...is, x: c.x, y: c.y + Math.sqrt(3) * (is.radius + 0.9) };
      }),
    [layout],
  );

  const linked = useMemo(() => {
    if (!selectedId) return new Set<string>();
    const s = new Set<string>();
    for (const e of edges) {
      if (e.source === selectedId) s.add(e.target);
      else if (e.target === selectedId) s.add(e.source);
    }
    return s;
  }, [edges, selectedId]);

  const bounds = useCallback(() => {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const c of columns) {
      minX = Math.min(minX, c.x - 1);
      maxX = Math.max(maxX, c.x + 1);
      const sy = c.y * SQUASH;
      minY = Math.min(minY, sy - (MIN_H + c.m.weight * MAX_H) - 1);
      maxY = Math.max(maxY, sy + 1.6);
    }
    if (!isFinite(minX)) return { minX: -5, maxX: 5, minY: -5, maxY: 5 };
    return { minX, maxX, minY, maxY };
  }, [columns]);

  const fitCam = useCallback(
    (worldBox?: { minX: number; maxX: number; minY: number; maxY: number }, pad = 1) => {
      const { w, h } = sizeRef.current;
      const b = worldBox ?? bounds();
      const availW = Math.max(120, w - insets.left - insets.right);
      const availH = Math.max(120, h - insets.top - insets.bottom);
      // cap the zoom so a handful of memories doesn't fill the screen
      const scale = Math.min(24, Math.min(availW / (b.maxX - b.minX), availH / (b.maxY - b.minY)) * pad);
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      return {
        scale,
        ox: insets.left + availW / 2 - cx * scale,
        oy: insets.top + availH / 2 - cy * scale,
      };
    },
    [bounds, insets],
  );

  const animateCam = useCallback((to: typeof cam.current, dur = 650) => {
    camAnim.current = { from: { ...cam.current }, to, t0: performance.now(), dur };
    kick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      fit: () => animateCam(fitCam()),
      zoomBy: (f: number) => {
        const { w, h } = sizeRef.current;
        const c = cam.current;
        const px = insets.left + (w - insets.left - insets.right) / 2;
        const py = insets.top + (h - insets.top - insets.bottom) / 2;
        const scale = Math.min(80, Math.max(2, c.scale * f));
        const k = scale / c.scale;
        animateCam({ scale, ox: px - (px - c.ox) * k, oy: py - (py - c.oy) * k }, 300);
      },
      flyTo: (name: string) => {
        const is = layout.islands.find((i) => i.name === name);
        if (!is) return;
        const c = hexToWorld(is.q, is.r);
        const rad = (is.radius + 2) * 1.6;
        animateCam(
          fitCam({
            minX: c.x - rad,
            maxX: c.x + rad,
            minY: c.y * SQUASH - MAX_H - 1,
            maxY: c.y * SQUASH + rad * SQUASH + 2,
          }),
        );
      },
      focusMemory: (id: string, coverBottom = 0) => {
        const col = columns.find((c) => c.m.id === id);
        if (!col) return;
        const c = cam.current;
        const { w, h } = sizeRef.current;
        const scale = Math.max(c.scale, 18);
        const tx = insets.left + (w - insets.left - insets.right) / 2;
        const ty = insets.top + (h - insets.top - Math.max(insets.bottom, coverBottom)) / 2;
        const sy = col.y * SQUASH - (MIN_H + col.m.weight * MAX_H) / 2;
        animateCam({ scale, ox: tx - col.x * scale, oy: ty - sy * scale });
      },
    }),
    [animateCam, fitCam, layout, columns, insets],
  );

  // ---- drawing -------------------------------------------------------------
  const draw = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      const dpr = window.devicePixelRatio || 1;
      const { w, h } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      let animating = false;
      // camera tween
      if (camAnim.current) {
        const a = camAnim.current;
        const k = ease((t - a.t0) / a.dur);
        cam.current = {
          scale: a.from.scale + (a.to.scale - a.from.scale) * k,
          ox: a.from.ox + (a.to.ox - a.from.ox) * k,
          oy: a.from.oy + (a.to.oy - a.from.oy) * k,
        };
        if (k >= 1) camAnim.current = null;
        else animating = true;
      }
      const { scale, ox, oy } = cam.current;
      const introDur = reducedMotion ? 0 : 1400;
      const introK = introDur ? (t - introT0.current) / introDur : 1;
      if (introK < 1.4) animating = true;

      const out: Geo[] = [];
      const R = HEX_R * scale;
      const showLabels = scale > 5;

      // ground footprints for islands
      ctx.lineWidth = 1;
      for (const col of columns) {
        const cx = ox + col.x * scale;
        const cy = oy + col.y * SQUASH * scale;
        if (cx < -R * 2 || cx > w + R * 2 || cy < -R * 2 - MAX_H * scale || cy > h + R * 2) continue;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const px = cx + CORNERS[i][0] * R;
          const py = cy + CORNERS[i][1] * R * SQUASH;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(205,215,220,0.06)';
        ctx.stroke();
      }

      let topSelected: { x: number; y: number } | null = null;
      const tops = new Map<string, { x: number; y: number }>();

      for (let idx = 0; idx < columns.length; idx++) {
        const col = columns[idx];
        const m = col.m;
        const created = new Date(m.createdAt).getTime();
        let rise = 1;
        if (playhead !== null) {
          if (created > playhead) continue;
          rise = ease((playhead - created) / (5 * DAY));
        }
        // intro: islands rise in a wave from the back
        const delay = (idx / Math.max(1, columns.length)) * 0.45;
        rise *= ease((introK - delay) / 0.55);
        if (rise <= 0.001) continue;

        const cx = ox + col.x * scale;
        const cyGround = oy + col.y * SQUASH * scale;
        if (cx < -R * 2 || cx > w + R * 2 || cyGround - MAX_H * scale > h + R || cyGround < -R * 3) continue;

        const strength = strengthOf(m);
        const matched = !matches || matches.has(m.id);
        const archived = strength === 'archived';
        const recent = !archived && playhead === null && isRecent(m, now);
        const isSel = m.id === selectedId;
        const isHover = m.id === hoverId.current;
        const isLinked = linked.has(m.id);

        let hWorld = archived ? 0.05 : MIN_H + m.weight * MAX_H;
        if (!matched) hWorld = 0.12;
        hWorld *= rise;
        let lift = 0;
        if (isHover && matched) lift = 0.5 * scale;
        if (isSel) lift = 0.8 * scale;
        const hPx = hWorld * scale;
        const cyTop = cyGround - hPx - lift;

        let top: RGB;
        if (!matched) top = GHOST;
        else if (lens === 'type') {
          const base = hex2rgb(TYPE_COLOR[m.type]);
          top = strength === 'weak' ? mix(base, BG, 0.55) : strength === 'medium' ? mix(base, BG, 0.2) : base;
        } else if (recent) top = RED;
        else top = STATE_TOP[strength] ?? STATE_TOP.weak;

        // live ping: flash red and ring
        const pingAt = pings.get(m.id);
        let pingK = -1;
        if (pingAt !== undefined) {
          pingK = (Date.now() - pingAt) / 2200;
          if (pingK >= 0 && pingK < 1) {
            top = mix(RED, top, pingK);
            animating = true;
          }
        }

        // sides (front three faces): 0-60 right, 60-120 front, 120-180 left
        if (!archived && hPx > 0.5) {
          const faces: [number, number, number][] = [
            [0, 1, 0.42],
            [1, 2, 0.3],
            [2, 3, 0.55],
          ];
          for (const [a, b, shade] of faces) {
            const ax = cx + CORNERS[a][0] * R;
            const ay = cyTop + CORNERS[a][1] * R * SQUASH;
            const bx = cx + CORNERS[b][0] * R;
            const by = cyTop + CORNERS[b][1] * R * SQUASH;
            const g = ctx.createLinearGradient(0, cyTop, 0, cyGround + lift * 0 + R * SQUASH);
            const faceTop = matched ? mix(BG, top, shade) : mix(BG, GHOST, 0.8);
            g.addColorStop(0, css(faceTop));
            g.addColorStop(1, css(mix(BG, faceTop, 0.25)));
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.lineTo(bx, by + hPx + lift);
            ctx.lineTo(ax, ay + hPx + lift);
            ctx.closePath();
            ctx.fillStyle = g;
            ctx.fill();
          }
        }

        // top face
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const px = cx + CORNERS[i][0] * R;
          const py = cyTop + CORNERS[i][1] * R * SQUASH;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (archived) {
          ctx.fillStyle = matched ? 'rgba(205,215,220,0.04)' : 'rgba(205,215,220,0.02)';
          ctx.fill();
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = matched ? 'rgba(205,215,220,0.35)' : 'rgba(205,215,220,0.1)';
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          if (matched && (recent || (pingK >= 0 && pingK < 1)) && lens === 'state') {
            ctx.shadowColor = 'rgba(250,47,76,0.75)';
            ctx.shadowBlur = Math.min(18, 0.9 * scale);
          }
          ctx.fillStyle = css(top);
          ctx.fill();
          ctx.shadowBlur = 0;
          // subtle top bevel
          ctx.strokeStyle = matched ? css(mix(top, [255, 255, 255], 0.35), 0.5) : 'rgba(205,215,220,0.05)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (isSel || isHover || isLinked) {
          ctx.lineWidth = isSel ? 2.2 : 1.4;
          ctx.strokeStyle = isSel ? '#fa2f4c' : isLinked ? 'rgba(244,242,238,0.85)' : 'rgba(244,242,238,0.95)';
          ctx.stroke();
          ctx.lineWidth = 1;
        }

        // ping ring
        if (pingK >= 0 && pingK < 1) {
          ctx.beginPath();
          const rr = R * (1 + pingK * 2.6);
          ctx.ellipse(cx, cyTop, rr, rr * SQUASH, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(250,47,76,${0.8 * (1 - pingK)})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.lineWidth = 1;
        }

        const topPt = { x: cx, y: cyTop };
        tops.set(m.id, topPt);
        if (isSel) topSelected = topPt;

        out.push({
          id: m.id,
          topX: cx,
          topY: cyTop,
          poly: [
            [cx + CORNERS[0][0] * R, cyTop + CORNERS[0][1] * R * SQUASH],
            [cx + CORNERS[5][0] * R, cyTop + CORNERS[5][1] * R * SQUASH],
            [cx + CORNERS[4][0] * R, cyTop + CORNERS[4][1] * R * SQUASH],
            [cx + CORNERS[3][0] * R, cyTop + CORNERS[3][1] * R * SQUASH],
            [cx + CORNERS[3][0] * R, cyGround + CORNERS[3][1] * R * SQUASH],
            [cx + CORNERS[2][0] * R, cyGround + CORNERS[2][1] * R * SQUASH],
            [cx + CORNERS[1][0] * R, cyGround + CORNERS[1][1] * R * SQUASH],
            [cx + CORNERS[0][0] * R, cyGround + CORNERS[0][1] * R * SQUASH],
          ],
        });
      }

      // links from the selected column
      if (topSelected && linked.size) {
        const s = topSelected as { x: number; y: number };
        for (const id of linked) {
          const p = tops.get(id);
          if (!p) continue;
          const mx = (s.x + p.x) / 2;
          const my = Math.min(s.y, p.y) - Math.hypot(p.x - s.x, p.y - s.y) * 0.35;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.quadraticCurveTo(mx, my, p.x, p.y);
          ctx.strokeStyle = 'rgba(250,47,76,0.8)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = '#fa2f4c';
          ctx.fill();
        }
        ctx.lineWidth = 1;
      }

      // island labels
      if (showLabels && introK > 0.6) {
        ctx.font = '600 10.5px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        const t = performance.now();
        if (t - chromeRef.current.at > 500) chromeRef.current = { at: t, boxes: chromeBoxes(canvas) };
        const taken: LabelBox[] = [...chromeRef.current.boxes];
        for (const is of islandAnchors) {
          const x = ox + is.x * scale;
          const y = oy + is.y * SQUASH * scale + 6;
          if (x < -100 || x > w + 100 || y < -20 || y > h + 20) continue;
          const name = is.name.toUpperCase();
          const count = String(is.count);
          const nw = ctx.measureText(name).width;
          const cw = ctx.measureText(count).width;
          const total = nw + cw + 30;
          const lx = x - total / 2;
          // biggest project first; a smaller one shows once there is room for it
          if (!claim(taken, { x: lx, y: y - 11, w: total, h: 22 })) continue;
          ctx.fillStyle = 'rgba(11,15,20,0.82)';
          ctx.strokeStyle = 'rgba(205,215,220,0.16)';
          ctx.beginPath();
          ctx.roundRect(lx, y - 11, total, 22, 11);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fa2f4c';
          ctx.fillRect(lx + 10, y - 0.75, 5, 1.5);
          ctx.fillStyle = '#e4e9ec';
          ctx.fillText(name, lx + 19, y + 0.5);
          ctx.fillStyle = '#8b959b';
          ctx.fillText(count, lx + 19 + nw + 7, y + 0.5);
        }
      }

      geo.current = out;
      return animating;
    },
    [columns, islandAnchors, lens, linked, matches, now, pings, playhead, reducedMotion, selectedId],
  );

  const drawRef = useRef(draw);
  drawRef.current = draw;

  const loop = useCallback((t: number) => {
    raf.current = null;
    const more = drawRef.current(t);
    if (more) raf.current = requestAnimationFrame(loop);
  }, []);

  const kick = useCallback(() => {
    if (raf.current === null) raf.current = requestAnimationFrame(loop);
  }, [loop]);

  // redraw whenever inputs change
  useEffect(() => {
    kick();
  }, [draw, kick]);

  // restart the intro when the dataset changes
  useEffect(() => {
    introT0.current = performance.now();
    fitted.current = false;
    kick();
  }, [layout, kick]);

  // size + fit
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      sizeRef.current = { w, h };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (!fitted.current && w > 0) {
        cam.current = fitCam();
        fitted.current = true;
      }
      kick();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [fitCam, kick]);

  // refit when the dataset or insets change
  useEffect(() => {
    if (sizeRef.current.w > 0) {
      cam.current = fitCam();
      fitted.current = true;
      kick();
    }
  }, [layout, insets.left, insets.right, insets.top, insets.bottom, fitCam, kick]);

  // ---- interaction ---------------------------------------------------------
  const pick = useCallback((x: number, y: number): Geo | null => {
    const list = geo.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i].poly;
      let inside = false;
      for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
        const [xa, ya] = p[a];
        const [xb, yb] = p[b];
        if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inside = !inside;
      }
      if (inside) return list[i];
    }
    return null;
  }, []);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; pinch?: { d: number; scale: number; cx: number; cy: number } } | null>(null);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    camAnim.current = null;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      drag.current = {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        ox: cam.current.ox,
        oy: cam.current.oy,
        moved: true,
        pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), scale: cam.current.scale, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 },
      };
    } else {
      drag.current = { x: p.x, y: p.y, ox: cam.current.ox, oy: cam.current.oy, moved: false };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const d = drag.current;
    if (d && pointers.current.size > 0) {
      if (d.pinch && pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const scale = Math.min(80, Math.max(2, (d.pinch.scale * dist) / d.pinch.d));
        const k = scale / d.pinch.scale;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        cam.current = {
          scale,
          ox: mx - (d.pinch.cx - d.ox) * k,
          oy: my - (d.pinch.cy - d.oy) * k,
        };
        kick();
        return;
      }
      const dx = p.x - d.x;
      const dy = p.y - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 4) d.moved = true;
      if (d.moved) {
        cam.current = { ...cam.current, ox: d.ox + dx, oy: d.oy + dy };
        if (hoverId.current) {
          hoverId.current = null;
          onHover(null, null);
        }
        kick();
      }
      return;
    }
    if (e.pointerType === 'touch') return;
    const hit = pick(p.x, p.y);
    const id = hit?.id ?? null;
    if (id !== hoverId.current) {
      hoverId.current = id;
      onHover(id, hit ? { x: hit.topX, y: hit.topY } : null);
      if (canvasRef.current) canvasRef.current.style.cursor = id ? 'pointer' : 'grab';
      kick();
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      if (d && !d.moved) {
        const p = local(e);
        const hit = pick(p.x, p.y);
        onSelect(hit?.id ?? null);
      }
      drag.current = null;
    } else if (pointers.current.size === 1) {
      const [only] = [...pointers.current.values()];
      drag.current = { x: only.x, y: only.y, ox: cam.current.ox, oy: cam.current.oy, moved: true };
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camAnim.current = null;
      const r = canvas.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const c = cam.current;
      const scale = Math.min(80, Math.max(2, c.scale * Math.exp(-e.deltaY * 0.0015)));
      const k = scale / c.scale;
      cam.current = { scale, ox: px - (px - c.ox) * k, oy: py - (py - c.oy) * k };
      kick();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [kick]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        style={{ cursor: 'grab' }}
        role="img"
        aria-label={`Memory map: ${memories.length} memories as columns in ${layout.islands.length} labelled groups. Taller columns are stronger memories.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          if (hoverId.current) {
            hoverId.current = null;
            onHover(null, null);
            kick();
          }
        }}
      />
    </div>
  );
});

export default BasaltField;
