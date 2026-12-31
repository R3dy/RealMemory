import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { atTemplate, loadAnatomy, type BrainAnatomy } from '@/lib/brain-anatomy';
import { placeMemories } from '@/lib/brain-places';
import type { Memory } from '@/lib/data';
import { systemOf, type SystemKey } from '@/studio/systems';
import { BrainScene, type Insets, type Light } from './brain-scene';

export interface BrainHandle {
  /** Back to the whole brain from the side. */
  rest: () => void;
  /** Light up a recall. Returns how long that takes, in ms. */
  showRecall: (ids: string[], quiet?: boolean) => number;
  clearRecall: () => void;
  flash: (ids: string[]) => void;
}

export interface Region {
  key: SystemKey;
  label: string;
  note: string;
}

interface Props {
  memories: Memory[];
  regions: Region[];
  region: SystemKey | null;
  /** The memory to turn to and mark. */
  focusId: string | null;
  /** Only show what was saved by then (ms). */
  until: number | null;
  insets: Insets;
  still: boolean;
  onRegion: (key: SystemKey) => void;
  onPick: (id: string | null) => void;
  onTurned: () => void;
  /** The brain starts to build up now. */
  onReady: () => void;
  onFailed: () => void;
}

/** Where each label points, in template millimetres on the left half. */
const POINT: Record<SystemKey, [number, number, number]> = {
  episodic: atTemplate(-27, -24, -13),
  semantic: atTemplate(-50, -48, 32),
  procedural: atTemplate(-30, -66, -40),
  working: atTemplate(-24, 50, 16),
};

/** React around the brain scene: its lifetime, its data and the labels that point into it. */
const BrainView = forwardRef<BrainHandle, Props>(function BrainView({ memories, regions, region, focusId, until, insets, still, onRegion, onPick, onTurned, onReady, onFailed }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<BrainScene | null>(null);
  const labels = useRef(new Map<SystemKey, HTMLButtonElement>());
  const lines = useRef(new Map<SystemKey, SVGPolylineElement>());
  const dots = useRef(new Map<SystemKey, SVGCircleElement>());
  const reticle = useRef<HTMLDivElement>(null);
  const [anatomy, setAnatomy] = useState<BrainAnatomy | null>(null);
  const events = useRef({ onPick, onTurned, onReady, onFailed });
  useEffect(() => {
    events.current = { onPick, onTurned, onReady, onFailed };
  }, [onPick, onTurned, onReady, onFailed]);

  useEffect(() => {
    if (!host.current) return;
    let s: BrainScene;
    try {
      s = new BrainScene(host.current, { onPick: (id) => events.current.onPick(id), onTurned: () => events.current.onTurned() });
    } catch {
      events.current.onFailed();
      return;
    }
    scene.current = s;
    s.setReticle(reticle.current);
    let gone = false;
    loadAnatomy(`${import.meta.env.BASE_URL}studio/brain.bin`).then(
      (a) => {
        if (gone) return;
        s.setAnatomy(a);
        setAnatomy(a);
        events.current.onReady();
      },
      () => !gone && events.current.onFailed(),
    );
    if (import.meta.env.DEV) (window as unknown as { brainScene?: BrainScene }).brainScene = s;
    return () => {
      gone = true;
      scene.current = null;
      s.dispose();
    };
  }, []);

  const lights = useMemo<Light[]>(() => {
    const order = [...memories].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const turn = new Map(order.map((m, i) => [m.id, order.length > 1 ? i / (order.length - 1) : 0]));
    return memories.map((m) => ({ id: m.id, strength: m.weight, archived: m.status === 'archived', turn: turn.get(m.id) ?? 0, savedAt: Date.parse(m.createdAt) || 0 }));
  }, [memories]);
  const shown = useMemo(() => {
    if (!region || region === 'working') return null;
    return new Set(memories.filter((m) => systemOf(m.type) === region).map((m) => m.id));
  }, [memories, region]);

  useEffect(() => scene.current?.setStill(still), [still]);
  useEffect(() => {
    if (anatomy) scene.current?.setLights(lights, placeMemories(memories, anatomy.anchors));
  }, [anatomy, lights, memories]);
  useEffect(() => scene.current?.setShown(shown), [shown, anatomy, lights]);
  useEffect(() => scene.current?.setUntil(until), [until, anatomy, lights]);
  useEffect(() => scene.current?.setInsets(insets), [insets]);
  useEffect(() => {
    if (!region) scene.current?.rest();
    else if (region !== 'working') scene.current?.lookAt(POINT[region]);
  }, [region]);
  useEffect(() => scene.current?.focus(focusId), [focusId, anatomy, lights]);
  useEffect(() => {
    scene.current?.setCallouts(
      regions.flatMap(({ key }) => {
        const label = labels.current.get(key);
        const line = lines.current.get(key);
        const dot = dots.current.get(key);
        return label && line && dot ? [{ at: POINT[key], label, line, dot }] : [];
      }),
    );
  }, [regions, insets]);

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
      <svg className="ov-lines" aria-hidden="true">
        {regions.map(({ key }) => (
          <g key={key} className={region === key ? 'on' : ''}>
            <polyline ref={(el) => keep(lines.current, key, el)} />
            <circle ref={(el) => keep(dots.current, key, el)} r="5" />
          </g>
        ))}
      </svg>
      <div ref={reticle} className="ov-reticle" aria-hidden="true" hidden />
      {regions.map((r) => (
        <button key={r.key} ref={(el) => keep(labels.current, r.key, el)} type="button" className={`ov-region ov-region-${r.key}`} aria-pressed={region === r.key} onClick={() => onRegion(r.key)}>
          <span>{r.label}</span>
          <small>{r.note}</small>
        </button>
      ))}
    </>
  );
});

export default BrainView;

function keep<T>(map: Map<SystemKey, T>, key: SystemKey, el: T | null): void {
  if (el) map.set(key, el);
  else map.delete(key);
}
