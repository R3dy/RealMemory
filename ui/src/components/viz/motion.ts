/** Motion shared by the graphs: they build up when they come into view and glide when their value changes. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useUiStore } from '@/lib/ui-store';

const NARROW = '(max-width: 900px)';

/** Phone and tablet layout. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    (on) => {
      const m = window.matchMedia(NARROW);
      m.addEventListener('change', on);
      return () => m.removeEventListener('change', on);
    },
    () => window.matchMedia(NARROW).matches,
  );
}

/** True for good once the element has been on screen. */
export function useSeen<T extends Element>(): [(el: T | null) => void, boolean] {
  const [seen, setSeen] = useState(false);
  const io = useRef<IntersectionObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    io.current?.disconnect();
    if (!el) return;
    io.current = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.current?.disconnect();
      },
      { threshold: 0.12 },
    );
    io.current.observe(el);
  }, []);
  return [ref, seen];
}

/** Glides to `to`, from 0 the first time. Jumps when the person asked for less motion. */
export function useGlide(to: number, go = true, ms = 1100): number {
  const { reducedMotion } = useUiStore();
  const [at, setAt] = useState(0);
  const now = useRef(0);
  useEffect(() => {
    if (!go || reducedMotion) return;
    const from = now.current;
    if (from === to) return;
    const start = performance.now();
    let raf = requestAnimationFrame(function run(t) {
      const k = Math.min(1, Math.max(0, (t - start) / ms));
      now.current = from + (to - from) * (1 - (1 - k) ** 4);
      setAt(now.current);
      if (k < 1) raf = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(raf);
  }, [to, go, ms, reducedMotion]);
  return reducedMotion ? to : at;
}

/** Width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [w, setW] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    if (!el) return;
    setW(el.clientWidth);
    ro.current = new ResizeObserver(() => setW(el.clientWidth));
    ro.current.observe(el);
  }, []);
  return [ref, w];
}

/** Height of an element, kept up to date. */
export function useHeight<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [h, setH] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    if (!el) return;
    setH(el.offsetHeight);
    ro.current = new ResizeObserver(() => setH(el.offsetHeight));
    ro.current.observe(el);
  }, []);
  return [ref, h];
}

/** Several refs on one element. */
export function join<T>(...refs: ((el: T | null) => void)[]): (el: T | null) => void {
  return (el) => refs.forEach((r) => r(el));
}

/**
 * Draws a canvas every frame while it is on screen and the tab is open; once
 * when the person asked for less motion. `draw` gets CSS pixels and seconds
 * since it came into view. With `rest` the picture is finished after that many
 * seconds and is only drawn again when it changes.
 */
export function useCanvas(draw: (g: CanvasRenderingContext2D, w: number, h: number, t: number) => void, rest = Infinity): (el: HTMLCanvasElement | null) => void {
  const { reducedMotion } = useUiStore();
  const latest = useRef(draw);
  useEffect(() => {
    latest.current = draw;
  }, [draw]);
  const [el, setEl] = useState<HTMLCanvasElement | null>(null);
  // It builds up once, not again with every change.
  const born = useRef<{ el: HTMLCanvasElement; ms: number } | null>(null);
  useEffect(() => {
    const g = el?.getContext('2d');
    if (!el || !g) return;
    let raf = 0;
    let on = false;
    const paint = (ms: number) => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const r = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) {
        el.width = Math.round(w * r);
        el.height = Math.round(h * r);
      }
      // Every frame starts from a clean state: some WebKit builds carry the last one over, and apply it twice.
      g.save();
      g.scale(r, r);
      g.clearRect(0, 0, w, h);
      if (born.current?.el !== el) born.current = { el, ms };
      const t = reducedMotion ? 1e4 : (ms - born.current.ms) / 1000;
      latest.current(g, w, h, t);
      g.restore();
      return t;
    };
    const loop = (ms: number) => {
      raf = paint(ms) < rest && on ? requestAnimationFrame(loop) : 0;
    };
    if (reducedMotion) {
      const ro = new ResizeObserver(() => paint(1));
      ro.observe(el);
      return () => ro.disconnect();
    }
    const io = new IntersectionObserver(([e]) => {
      on = e.isIntersecting;
      if (on && !raf) raf = requestAnimationFrame(loop);
    });
    io.observe(el);
    // A picture at rest still has to follow its size.
    const ro = new ResizeObserver(() => {
      if (on && !raf) raf = requestAnimationFrame(loop);
    });
    ro.observe(el);
    return () => {
      on = false;
      io.disconnect();
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [el, reducedMotion, draw, rest]);
  return setEl;
}
