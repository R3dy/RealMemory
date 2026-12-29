import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import type { GraphEdge, Memory } from '@/lib/data';
import { layoutCortex } from '@/lib/cortex-layout';
import { byProject, type GroupOf } from '@/lib/map-groups';
import { CortexScene, type CortexInsets, type CortexLens } from './cortex-scene';

export interface CortexHandle {
  /** Fly to a lobe or island by its label. */
  flyTo: (group: string) => void;
  /** Fly to a memory; `coverBottom` px at the bottom are hidden by a sheet. */
  focusMemory: (id: string, coverBottom?: number) => void;
  fit: () => void;
  zoomBy: (f: number) => void;
}

interface Props {
  memories: Memory[];
  edges: GraphEdge[];
  /** Names the lobe each memory sits in. Pass a stable function. */
  groupOf?: GroupOf;
  lens: CortexLens;
  selectedId: string | null;
  matches: Set<string> | null;
  playhead: number | null;
  /** memory id -> time it was touched by the brain stream (ms) */
  pings: Map<string, number>;
  insets: CortexInsets;
  reducedMotion: boolean;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null, at: { x: number; y: number } | null) => void;
}

/**
 * React shell around the WebGL cortex: owns the scene's lifetime, feeds it
 * data and style, and renders the floating lobe labels and the selection
 * reticle that the scene positions every frame.
 */
const CortexView = forwardRef<CortexHandle, Props>(function CortexView(
  { memories, edges, groupOf = byProject, lens, selectedId, matches, playhead, pings, insets, reducedMotion, onSelect, onHover },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CortexScene | null>(null);
  const labelRefs = useRef(new Map<string, HTMLElement>());
  const reticleRef = useRef<HTMLDivElement>(null);
  const cb = useRef({ onSelect, onHover });
  useEffect(() => {
    cb.current = { onSelect, onHover };
  }, [onSelect, onHover]);

  const layout = useMemo(() => layoutCortex(memories, groupOf), [memories, groupOf]);

  useEffect(() => {
    const scene = new CortexScene(hostRef.current!, {
      onSelect: (id) => cb.current.onSelect(id),
      onHover: (id, at) => cb.current.onHover(id, at),
    });
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setData(memories, edges, layout);
    sceneRef.current?.setLabels(labelRefs.current, reticleRef.current);
  }, [memories, edges, layout]);

  useEffect(() => {
    sceneRef.current?.setStyle({ lens, selectedId, matches, playhead, reducedMotion, insets });
  }, [lens, selectedId, matches, playhead, reducedMotion, insets]);

  // fire neurons for fresh brain-stream touches
  const fired = useRef(new Map<string, number>());
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    for (const [id, at] of pings) {
      if (fired.current.get(id) === at) continue;
      fired.current.set(id, at);
      const delay = Math.max(0, at - Date.now());
      window.setTimeout(() => scene.fire(id, { kind: 'live', depth: 2 }), delay);
    }
    if (fired.current.size > 500) fired.current = new Map([...fired.current].slice(-200));
  }, [pings]);

  useImperativeHandle(
    ref,
    () => ({
      flyTo: (d) => sceneRef.current?.flyTo(d),
      focusMemory: (id, coverBottom) => sceneRef.current?.focusMemory(id, coverBottom),
      fit: () => sceneRef.current?.fit(),
      zoomBy: (f) => sceneRef.current?.zoomBy(f),
    }),
    [],
  );

  return (
    <div className="absolute inset-0">
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" aria-label="Memory cortex: drag to orbit, scroll to zoom, click a neuron" role="img" />
      {/* holographic vignette */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(5,7,10,0.85)_100%)]" />
      <div className="pointer-events-none absolute inset-0 isolate overflow-hidden">
        {layout.lobes.map((l) => (
          <div
            key={l.name}
            ref={(el) => {
              if (el) labelRefs.current.set(l.name, el);
              else labelRefs.current.delete(l.name);
            }}
            className="rm-lobe-label absolute left-0 top-0 will-change-transform"
            style={{ opacity: 0 }}
          >
            <span className="rm-lobe-name">{l.name}</span>
            <span className="rm-lobe-count">{l.count}</span>
          </div>
        ))}
        <div ref={reticleRef} className="rm-reticle absolute left-0 top-0" style={{ opacity: 0 }} aria-hidden>
          <span>
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
      </div>
    </div>
  );
});

export default CortexView;
