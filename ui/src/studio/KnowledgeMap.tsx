import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useCanvas } from '@/components/viz/motion';
import type { Memory } from '@/lib/data';
import { firingOf, hash } from '@/lib/firing';
import { dotAt, layoutKnowledge, type Layer, type MapDot, type MapNode, type PlacedNode } from '@/lib/knowledge-layout';

const LAYER_COPY: Record<Layer, { title: string; line: string; none?: string }> = {
  belief: { title: 'Believed', line: 'The evidence holds. Agents get it.', none: 'Nothing yet. It takes two separate sessions.' },
  doubt: { title: 'In doubt', line: 'Something behind it was corrected or removed.' },
  hunch: { title: 'Hunches', line: 'Too few sessions show it. Agents don’t get it.' },
};

/** A thread between two memories, or a memory and a rule: the newer one corrects the other. */
export interface Correction {
  from: string;
  /** A memory id, or the key of a rule. */
  to: string;
}

export type Selection = { kind: 'node'; key: string } | { kind: 'memory'; id: string } | null;

/** Room around the drawing for the glow of lights at its edge. */
const PAD = 16;

/** How a rule or lesson looks. Shape and outline carry the meaning, color only helps. */
export function Glyph({ layer, shape, size = 20 }: { layer: Layer | 'gone'; shape: 'rule' | 'lesson'; size?: number }) {
  return (
    <svg className="km-glyph" width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
      <g className={`km-node km-${layer}`}>{shape === 'rule' ? <path className="km-shape" d="M0,-9L9,0L0,9L-9,0Z" /> : <circle className="km-shape" r="7" />}</g>
    </svg>
  );
}

/**
 * THE KNOWLEDGE MAP. One mark per rule and lesson, one dot per memory, one
 * thread for every "this rests on that". Hover or pick a mark and the threads
 * show where it comes from and what disputes it. Each dot is as bright as its
 * memory is strong and fires as often as it gets recalled; the impulses on the
 * threads run from the evidence to the rule.
 */
export default function KnowledgeMap({
  nodes,
  memories,
  byId,
  corrected,
  corrections,
  selection,
  onSelect,
  textOf,
}: {
  nodes: MapNode[];
  memories: MapDot[];
  byId: Map<string, Memory>;
  /** Memories a newer one corrects. */
  corrected: Set<string>;
  corrections: Correction[];
  selection: Selection;
  onSelect: (s: Selection) => void;
  textOf: (id: string) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<Selection>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const map = useMemo(() => (width > 0 ? layoutKnowledge(nodes, memories, width) : null), [nodes, memories, width]);
  const focus = hover ?? selection;
  const focusNode = focus?.kind === 'node' ? focus.key : null;
  const focusMemory = focus?.kind === 'memory' ? focus.id : null;

  const lit = useMemo(() => {
    const on = new Set<string>();
    if (focusMemory) on.add(focusMemory);
    const n = nodes.find((x) => x.key === focusNode);
    for (const id of n?.rests ?? []) on.add(id);
    for (const c of corrections) if (c.to === focusNode || on.has(c.to)) on.add(c.from);
    return on;
  }, [nodes, corrections, focusNode, focusMemory]);

  const lights = useMemo(
    () =>
      memories.map((m) => {
        const at = byId.get(m.id);
        return { id: m.id, strength: at?.weight ?? 0.3, fire: firingOf(m.id, at?.accessCount ?? 0) };
      }),
    [memories, byId],
  );
  const draw = useCallback(
    (g: CanvasRenderingContext2D, _w: number, _h: number, t: number) => {
      if (!map) return;
      const still = t > 1e3;
      // Pointing at something quiets the rest; what stays picked only steps forward.
      const quiet = hover ? 0.24 : focus ? 0.62 : 1;
      const r = map.dotRadius;
      g.save();
      g.translate(PAD, PAD);
      for (const l of lights) {
        const p = map.dots.get(l.id);
        if (!p) continue;
        // They arrive from the left.
        const born = still ? 1 : Math.min(1, Math.max(0, t * 1.6 - (p.x / map.width) * 1.1));
        if (!born) continue;
        const bad = corrected.has(l.id);
        const on = lit.has(l.id);
        const beat = !still && l.fire.every ? (t + l.fire.offset) % l.fire.every : 99;
        const fire = hover && !on ? 0 : Math.min(1, beat / 0.05) * Math.exp(-Math.max(0, beat - 0.05) * 4.5);
        if (fire > 0.04 || on) {
          const size = r * (on ? 4 + fire * 2 : 2 + fire * 3.4);
          const glow = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, size);
          const a = on ? 0.55 : fire * 0.8;
          glow.addColorStop(0, bad ? `rgba(250,47,76,${a})` : `rgba(220,232,248,${a})`);
          glow.addColorStop(1, 'rgba(220,232,248,0)');
          g.fillStyle = glow;
          g.beginPath();
          g.arc(p.x, p.y, size, 0, 7);
          g.fill();
        }
        g.globalAlpha = born * (on ? 1 : Math.min(1, (0.26 + l.strength * 0.7) * quiet + fire));
        g.beginPath();
        g.arc(p.x, p.y, on ? r + 1 : r * (0.82 + 0.3 * l.strength), 0, 7);
        if (bad && !on) {
          g.strokeStyle = '#fa2f4c';
          g.lineWidth = 1.3;
          g.stroke();
        } else {
          g.fillStyle = bad ? '#fa2f4c' : on || fire > 0.3 ? '#ffffff' : '#cdd7dc';
          g.fill();
        }
        g.globalAlpha = 1;
      }
      g.restore();
    },
    [map, lights, lit, corrected, focus, hover],
  );
  const canvas = useCanvas(draw);

  const spot = (id: string) => {
    const dot = map?.dots.get(id);
    if (dot) return { ...dot, up: -4 };
    const n = map?.nodes.find((x) => x.key === id);
    return n ? { x: n.x, y: n.y, up: 11 } : null;
  };
  const pointed = (e: PointerEvent<SVGRectElement> | { clientX: number; clientY: number }, reach: number) => {
    const r = box.current!.getBoundingClientRect();
    return map ? dotAt(map, e.clientX - r.left, e.clientY - r.top, reach) : null;
  };
  const press = (e: KeyboardEvent, n: PlacedNode) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onSelect({ kind: 'node', key: n.key });
  };
  const hovering = (n: PlacedNode | null) => {
    setHover(n ? { kind: 'node', key: n.key } : null);
    setTip(n ? { x: n.x, y: n.y - n.r - 6, text: n.title } : null);
  };

  return (
    <div className={`km${focus ? ' km-focus' : ''}`} ref={box}>
      {map && <canvas ref={canvas} className="km-lights" style={{ width: map.width + 2 * PAD, height: map.height + 2 * PAD, left: -PAD, top: -PAD }} aria-hidden="true" />}
      {map && (
        <svg width={map.width} height={map.height} viewBox={`0 0 ${map.width} ${map.height}`} role="group" aria-label={`Map of ${nodes.length} rules and lessons above ${memories.length} memories`}>
          <g className="km-threads" aria-hidden="true">
            {map.nodes.flatMap((n) =>
              n.rests.map((id) => {
                const p = map.dots.get(id);
                if (!p) return null;
                const on = focusNode === n.key || focusMemory === id;
                const mid = (p.y - n.y) / 2;
                const d = `M${p.x},${p.y - 4}C${p.x},${p.y - mid} ${n.x},${n.y + mid} ${n.x},${n.y + 11}`;
                const own = hash(n.key + id);
                return (
                  <g key={`${n.key}-${id}-${on}`} className={`${on ? 'on' : ''}${n.layer === 'doubt' ? ' km-doubted' : ''}`}>
                    <path pathLength={1} className={`km-thread${on ? ' on' : ''}${n.layer === 'doubt' ? ' km-thread-doubt' : ''}`} d={d} />
                    <path pathLength={1} className="km-impulse" d={d} style={{ animationDuration: `${3.4 + (own % 100) / 40}s`, animationDelay: `-${(own >>> 8) % 60 / 10}s` }} />
                  </g>
                );
              }),
            )}
            {corrections.map((c) => {
              if (!(c.to === focusNode || (lit.has(c.to) && lit.has(c.from)))) return null;
              const a = spot(c.from);
              const b = spot(c.to);
              if (!a || !b) return null;
              const toRule = b.up > 0;
              // between two dots it arcs over the others; to a rule it rises like any thread
              const d = toRule ? `M${a.x},${a.y - 4}C${a.x},${(a.y + b.y) / 2} ${b.x},${(a.y + b.y) / 2} ${b.x},${b.y + 11}` : `M${a.x},${a.y - 4}C${a.x},${Math.min(a.y, b.y) - 34} ${b.x},${Math.min(a.y, b.y) - 34} ${b.x},${b.y - 4}`;
              return <path key={`${c.from}-${c.to}`} pathLength={1} className="km-thread km-corrects on" d={d} />;
            })}
          </g>

          {map.layers.map((l) => (
            <g key={l.layer} className="km-head">
              <text x={0} y={14} transform={`translate(0 ${l.y})`} className="km-title">
                {LAYER_COPY[l.layer].title} <tspan className="km-count">{l.count}</tspan>
              </text>
              <text x={0} y={l.y + 31}>{l.count ? LAYER_COPY[l.layer].line : LAYER_COPY[l.layer].none}</text>
            </g>
          ))}
          <g className="km-head">
            <text x={0} y={map.memoriesY + 14} className="km-title">
              Memories <tspan className="km-count">{memories.length.toLocaleString()}</tspan>
            </text>
            <text x={0} y={map.memoriesY + 31}>{corrected.size ? 'By topic. Red ring: corrected since.' : 'By topic.'}</text>
          </g>

          {map.topics.map((t) => {
            const name = t.topic ?? `${t.topics} more topics`;
            const fits = Math.max(3, Math.floor(t.width / 6.6));
            return (
              <text key={t.topic ?? '*'} x={t.x} y={t.labelY} className="km-topic">
                {name.length > fits ? `${name.slice(0, fits - 1)}…` : name}
                <tspan x={t.x} dy={15} className="km-count">{t.count.toLocaleString()}</tspan>
                <title>{name}</title>
              </text>
            );
          })}
          <rect
            className="km-hit"
            x={0}
            y={map.dotsTop - 8}
            width={map.width}
            height={map.dotsBottom - map.dotsTop + 16}
            onPointerMove={(e) => {
              if (e.pointerType !== 'mouse') return;
              const id = pointed(e, 10);
              const p = id ? map.dots.get(id) : null;
              setHover(id ? { kind: 'memory', id } : null);
              setTip(id && p ? { x: p.x, y: p.y - 9, text: textOf(id) } : null);
            }}
            onPointerLeave={() => hovering(null)}
            onClick={(e) => {
              const id = pointed(e, 16);
              if (id) onSelect({ kind: 'memory', id });
            }}
          />

          {map.nodes.map((n) => {
            const chosen = selection?.kind === 'node' && selection.key === n.key;
            const on = focusNode === n.key || (!!focusMemory && n.rests.includes(focusMemory));
            return (
              <g
                key={n.key}
                transform={`translate(${n.x} ${n.y})`}
                className={`km-node km-${n.layer}${on ? ' on' : ''}${chosen ? ' chosen' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={chosen}
                aria-label={`${LAYER_COPY[n.layer].title}: ${n.code ? `${n.code}, ` : ''}${n.title}`}
                onClick={() => onSelect({ kind: 'node', key: n.key })}
                onKeyDown={(e) => press(e, n)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && hovering(n)}
                onPointerLeave={() => hovering(null)}
              >
                {n.shape === 'rule' ? (
                  <>
                    <rect className="km-tap" x={-28} y={-20} width={56} height={54} />
                    <path className="km-ring" d="M0,-15L15,0L0,15L-15,0Z" />
                    <path className="km-shape" d="M0,-10L10,0L0,10L-10,0Z" />
                    <text y={27}>{n.code}</text>
                  </>
                ) : (
                  <>
                    <rect className="km-tap" x={-Math.max(14, n.r + 4)} y={-20} width={2 * Math.max(14, n.r + 4)} height={40} />
                    <circle className="km-ring" r={n.r + 4} />
                    <circle className="km-shape" r={n.r} />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {tip && map && (
        <div className="km-tip" role="presentation" style={{ left: Math.min(Math.max(tip.x, 130), Math.max(130, map.width - 130)), top: tip.y }}>
          <span>{tip.text}</span>
        </div>
      )}
    </div>
  );
}
