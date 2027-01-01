import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GraphEdge, Memory } from '@/lib/data';
import { chromeBoxes } from '@/lib/label-boxes';
import type { GroupOf } from '@/lib/map-groups';
import { layoutTissue } from '@/lib/tissue-layout';
import { TissueScene, type Insets, type TissueLens, type TissueName } from './tissue-scene';
import './tissue.css';

export interface TissueHandle {
  /** Bring everything into view. */
  fit: () => void;
  zoomBy: (k: number) => void;
  /** Fly to one memory, above a sheet that covers the bottom `cover` pixels. */
  focusMemory: (id: string, cover?: number) => void;
}

interface Props {
  memories: Memory[];
  edges: GraphEdge[];
  groupOf: GroupOf;
  lens: TissueLens;
  selectedId: string | null;
  matches: Set<string> | null;
  playhead: number | null;
  pings: Map<string, number>;
  insets: Insets;
  reducedMotion: boolean;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null, at: { x: number; y: number } | null) => void;
  /** A colony's name was pressed. Without it, the map flies to that colony. */
  onColony?: (name: string) => void;
}

/** The living tissue of the Map. See `tissue-scene.ts`. */
const Tissue = forwardRef<TissueHandle, Props>(function Tissue({ memories, edges, groupOf, lens, selectedId, matches, playhead, pings, insets, reducedMotion, onSelect, onHover, onColony }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const names = useRef<(TissueName | null)[]>([]);
  const scene = useRef<TissueScene | null>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const room = useRef(insets);
  const layout = useMemo(() => (aspect ? layoutTissue(memories, groupOf, aspect) : null), [memories, groupOf, aspect]);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const s = new TissueScene(el, () => chromeBoxes(el));
    scene.current = s;
    // The shape follows the width only: a phone's keyboard must not rearrange the map.
    let width = 0;
    const ro = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - width) < 40 || !el.clientHeight) return;
      width = el.clientWidth;
      const { top, right, bottom, left } = room.current;
      setAspect(Math.round(((width - left - right) / Math.max(80, el.clientHeight - top - bottom)) * 10) / 10);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      s.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => scene.current?.setStill(reducedMotion), [reducedMotion]);
  useEffect(() => scene.current?.setInsets(insets), [insets]);
  useEffect(() => scene.current?.setLens(lens), [lens]);
  useEffect(() => {
    if (!layout || !scene.current) return;
    scene.current.setData(memories, edges, layout, Date.now());
    scene.current.setNames(names.current.slice(0, layout.colonies.length));
  }, [memories, edges, layout]);
  useEffect(() => scene.current?.setSelected(selectedId), [selectedId, layout]);
  useEffect(() => {
    // Wait until the person stops typing before the map moves.
    const t = setTimeout(() => scene.current?.setMatches(matches), matches ? 260 : 0);
    return () => clearTimeout(t);
  }, [matches, layout]);
  useEffect(() => scene.current?.setPlayhead(playhead), [playhead]);
  useEffect(() => scene.current?.setPings(pings), [pings]);
  useEffect(() => {
    if (!scene.current) return;
    scene.current.onSelect = onSelect;
    scene.current.onHover = onHover;
  }, [onSelect, onHover]);

  useImperativeHandle(
    ref,
    () => ({
      fit: () => scene.current?.fit(),
      zoomBy: (k) => scene.current?.zoomBy(k),
      focusMemory: (id, cover) => scene.current?.focus(id, cover),
    }),
    [],
  );

  return (
    <div className="ts">
      <canvas ref={canvas} tabIndex={0} role="application" aria-label={`Map of ${memories.length.toLocaleString()} memories. Arrow keys move it, plus and minus zoom, 0 shows all of it. The same memories are listed on the Memories page.`} />
      {layout?.colonies.map((c, i) => (
        <button
          key={c.name}
          type="button"
          className="ts-name is-off"
          ref={(el) => {
            names.current[i] = el ? { el, count: el.lastElementChild as HTMLElement } : null;
          }}
          onClick={() => (onColony ? onColony(c.name) : scene.current?.focusColony(i))}
        >
          <span>{c.name}</span>
          <small>{c.count.toLocaleString()}</small>
        </button>
      ))}
    </div>
  );
});
export default Tissue;
