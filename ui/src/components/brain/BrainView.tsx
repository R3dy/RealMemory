import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadAnatomy, type BrainAnatomy } from '@/lib/brain-anatomy';
import { placeMemories } from '@/lib/brain-places';
import type { Memory } from '@/lib/data';
import { systemOf, type SystemKey } from '@/studio/systems';
import { BrainScene, REST, type Arc, type Insets, type Light, type Pose } from './brain-scene';

export interface BrainHandle {
  /** Back to how the brain rests on this page. */
  rest: () => void;
  /** Light up a recall. Returns how long that takes, in ms. */
  showRecall: (ids: string[], quiet?: boolean) => number;
  clearRecall: () => void;
  flash: (ids: string[]) => void;
}

/** A label outside the brain with a line to a point in it. */
export interface BrainLabel {
  key: string;
  label: ReactNode;
  note: ReactNode;
  /** Scene coordinates; null hides the line. */
  at: [number, number, number] | null;
  className: string;
  pressed?: boolean;
  onClick?: () => void;
}

export interface BrainViewProps {
  memories: Memory[];
  labels?: BrainLabel[];
  /** How the brain rests on this page. Keep the object stable. */
  pose?: Pose;
  /** Light up only these. `null` is all. */
  shown?: ReadonlySet<string> | null;
  /** Make these stand out. */
  marked?: ReadonlySet<string> | null;
  /** Other strengths than today's. */
  strengths?: ((id: string) => number) | null;
  arcs?: Arc[] | null;
  /** Turn here, unless a memory is focused. */
  lookAt?: [number, number, number] | null;
  /** The memory to turn to and mark. */
  focusId?: string | null;
  /** Only show what was saved by then (ms). */
  until?: number | null;
  /** 0 when the service is stopped. */
  life?: number;
  insets: Insets;
  still: boolean;
  onPick?: (id: string | null) => void;
  onTurned?: () => void;
  /** The brain is on screen. `fresh` when it builds itself up now, the first time after the app opened. */
  onReady?: (fresh: boolean) => void;
  onFailed?: () => void;
}

const TONE: Record<SystemKey, number> = { episodic: 0, semantic: 1, procedural: 2, working: 0 };

/** One scene for the whole app: a page borrows it. */
let engine: BrainScene | null = null;
let loadedAnatomy: BrainAnatomy | null = null;

function borrow(): BrainScene {
  if (engine?.lost) {
    engine.dispose();
    engine = null;
  }
  engine ??= new BrainScene();
  return engine;
}

/** React around the brain scene: its place on the page, its data and the labels that point into it. */
const BrainView = forwardRef<BrainHandle, BrainViewProps>(function BrainView(
  { memories, labels = NONE, pose = REST, shown = null, marked = null, strengths = null, arcs = null, lookAt = null, focusId = null, until = null, life = 1, insets, still, onPick, onTurned, onReady, onFailed },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<BrainScene | null>(null);
  const boxes = useRef(new Map<string, HTMLElement>());
  const lines = useRef(new Map<string, SVGPolylineElement>());
  const dots = useRef(new Map<string, SVGCircleElement>());
  const reticle = useRef<HTMLDivElement>(null);
  const [anatomy, setAnatomy] = useState<BrainAnatomy | null>(loadedAnatomy);
  const events = useRef({ onPick, onTurned, onReady, onFailed });
  useEffect(() => {
    events.current = { onPick, onTurned, onReady, onFailed };
  }, [onPick, onTurned, onReady, onFailed]);

  useEffect(() => {
    if (!host.current) return;
    const at = host.current;
    let s: BrainScene;
    try {
      s = borrow();
      s.attach(at, { onPick: (id) => events.current.onPick?.(id), onTurned: () => events.current.onTurned?.() });
    } catch {
      events.current.onFailed?.();
      return;
    }
    scene.current = s;
    s.setReticle(reticle.current);
    let gone = false;
    loadAnatomy(`${import.meta.env.BASE_URL}studio/brain.bin`).then(
      (a) => {
        if (loadedAnatomy !== a || !s.built) s.setAnatomy(a);
        loadedAnatomy = a;
        if (gone) return;
        setAnatomy(a);
        events.current.onReady?.(!s.grown);
      },
      () => !gone && events.current.onFailed?.(),
    );
    if (import.meta.env.DEV) (window as unknown as { brainScene?: BrainScene }).brainScene = s;
    return () => {
      gone = true;
      scene.current = null;
      s.detach(at);
    };
  }, []);

  const lights = useMemo<Light[]>(() => {
    const order = [...memories].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const turn = new Map(order.map((m, i) => [m.id, order.length > 1 ? i / (order.length - 1) : 0]));
    return memories.map((m) => ({ id: m.id, strength: m.weight, archived: m.status === 'archived', turn: turn.get(m.id) ?? 0, savedAt: Date.parse(m.createdAt) || 0, tone: TONE[systemOf(m.type)] }));
  }, [memories]);

  useEffect(() => scene.current?.setStill(still), [still]);
  useEffect(() => {
    if (anatomy) scene.current?.setLights(lights, placeMemories(memories, anatomy.anchors));
  }, [anatomy, lights, memories]);
  useEffect(() => scene.current?.setShown(shown), [shown, anatomy, lights]);
  useEffect(() => scene.current?.setMarked(marked), [marked, anatomy, lights]);
  useEffect(() => scene.current?.setStrengths(strengths), [strengths, anatomy, lights]);
  useEffect(() => scene.current?.setUntil(until), [until, anatomy, lights]);
  useEffect(() => scene.current?.setLife(life), [life]);
  useEffect(() => scene.current?.setInsets(insets), [insets]);
  useEffect(() => {
    if (arcs && anatomy) scene.current?.showArcs(arcs);
  }, [arcs, anatomy, lights]);
  useEffect(() => scene.current?.setRest(pose), [pose]);
  useEffect(() => {
    if (lookAt) scene.current?.lookAt(lookAt);
    else scene.current?.rest();
  }, [lookAt]);
  useEffect(() => {
    if (focusId) scene.current?.focus(focusId);
    else scene.current?.unfocus();
  }, [focusId, anatomy, lights]);
  useEffect(() => {
    scene.current?.setCallouts(
      labels.flatMap(({ key, at }) => {
        const label = boxes.current.get(key);
        const line = lines.current.get(key);
        const dot = dots.current.get(key);
        return at && label && line && dot ? [{ at, label, line, dot }] : [];
      }),
    );
  }, [labels, insets, anatomy]);

  useImperativeHandle(
    ref,
    () => ({
      rest: () => scene.current?.rest(),
      showRecall: (ids, quiet) => scene.current?.showRecall(ids, quiet) ?? 0,
      clearRecall: () => scene.current?.clearRecall(),
      flash: (ids) => scene.current?.flash(ids),
    }),
    [],
  );

  return (
    <>
      <div ref={host} className="ov-canvas" role="img" aria-label="Your memories as lights inside a brain. Drag to turn it, pick a light to read the memory." />
      {labels.length > 0 && (
        <svg className="ov-lines" aria-hidden="true">
          {labels.map(({ key, pressed, at }) => (
            <g key={key} className={pressed ? 'on' : ''} style={at ? undefined : { display: 'none' }}>
              <polyline ref={(el) => keep(lines.current, key, el)} />
              <circle ref={(el) => keep(dots.current, key, el)} r="5" />
            </g>
          ))}
        </svg>
      )}
      <div ref={reticle} className="ov-reticle" aria-hidden="true" hidden />
      {labels.map((r) =>
        r.onClick ? (
          <button key={r.key} ref={(el) => keep(boxes.current, r.key, el)} type="button" className={r.className} aria-pressed={!!r.pressed} onClick={r.onClick}>
            <span>{r.label}</span>
            <small>{r.note}</small>
          </button>
        ) : (
          <div key={r.key} ref={(el) => keep(boxes.current, r.key, el)} className={r.className}>
            <span>{r.label}</span>
            <small>{r.note}</small>
          </div>
        ),
      )}
    </>
  );
});

export default BrainView;

const NONE: BrainLabel[] = [];

function keep<T>(map: Map<string, T>, key: string, el: T | null): void {
  if (el) map.set(key, el);
  else map.delete(key);
}
