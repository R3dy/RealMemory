import { useCallback, useMemo, useRef, useState } from 'react';
import { firingOf } from '@/lib/firing';
import { packCircles } from '@/lib/pack';
import type { Memory } from '@/lib/data';
import { useCanvas, useWidth } from './motion';
import './viz.css';

export interface Colony {
  key: string;
  name: string;
  memories: Memory[];
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const DOT = 7.4;

/**
 * Projects as colonies of neurons: one dot per memory, brighter when stronger,
 * firing in the memory's own rhythm (more recalls, more often). The bigger the
 * colony, the more is known about the project.
 */
export function Colonies({ colonies, picked, onPick, maxHeight = 620 }: { colonies: Colony[]; picked: string | null; onPick: (key: string) => void; maxHeight?: number }) {
  const [wRef, w] = useWidth<HTMLDivElement>();
  const box = useRef<HTMLDivElement | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const layout = useMemo(() => {
    if (!w) return null;
    const radii = colonies.map((c) => Math.max(15, Math.sqrt(c.memories.length) * DOT * 0.62 + 9));
    return packCircles(radii, w, 5, maxHeight);
  }, [colonies, w, maxHeight]);
  const cells = useMemo(
    () =>
      colonies.map((c) =>
        [...c.memories]
          .sort((a, b) => b.weight - a.weight)
          .map((m, i) => ({ r: Math.sqrt(i + 0.35) * DOT * 0.56, a: i * GOLDEN, s: m.weight, fire: m.status === 'archived' ? { every: 0, offset: 0 } : firingOf(m.id, m.accessCount) })),
      ),
    [colonies],
  );

  const draw = useCallback(
    (g: CanvasRenderingContext2D, _w: number, _h: number, t: number) => {
      if (!layout) return;
      const k = layout.scale;
      layout.circles.forEach((c, i) => {
        const born = Math.min(1, Math.max(0, (t - i * 0.035) / 0.7));
        if (!born) return;
        const ease = 1 - (1 - born) ** 3;
        const key = colonies[i].key;
        const on = key === picked || key === over;
        const quiet = picked && !on ? 0.35 : 1;
        const turn = t > 1e3 ? 0 : t * 0.02 * (i % 2 ? 1 : -1);
        g.globalAlpha = quiet;
        const glow = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r * ease);
        glow.addColorStop(0, on ? 'rgba(250,47,76,.20)' : 'rgba(97,122,140,.15)');
        glow.addColorStop(1, 'rgba(20,28,35,.10)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(c.x, c.y, c.r * ease, 0, 7);
        g.fill();
        g.lineWidth = on ? 1.5 : 1;
        g.strokeStyle = on ? '#fa2f4c' : 'rgba(205,215,220,.20)';
        g.stroke();
        for (const m of cells[i]) {
          const x = c.x + Math.cos(m.a + turn) * m.r * k * ease;
          const y = c.y + Math.sin(m.a + turn) * m.r * k * ease;
          const beat = m.fire.every && t < 1e3 ? (t + m.fire.offset) % m.fire.every : 9;
          const fire = Math.exp(-beat * 4);
          if (fire > 0.04) {
            g.globalAlpha = quiet * fire * 0.34;
            g.fillStyle = '#dce8f8';
            g.beginPath();
            g.arc(x, y, (3.4 + 3.4 * fire) * k, 0, 7);
            g.fill();
          }
          g.globalAlpha = quiet * Math.min(1, 0.24 + 0.76 * m.s + fire);
          g.fillStyle = fire > 0.3 ? '#ffffff' : '#cdd7dc';
          g.beginPath();
          g.arc(x, y, (0.9 + 1.1 * m.s + 0.8 * fire) * Math.max(0.75, k), 0, 7);
          g.fill();
        }
        g.globalAlpha = 1;
      });
    },
    [layout, cells, colonies, picked, over],
  );
  const canvas = useCanvas(draw);

  const hit = (e: { clientX: number; clientY: number }) => {
    const b = box.current?.getBoundingClientRect();
    if (!b || !layout) return null;
    const i = layout.circles.findIndex((c) => Math.hypot(e.clientX - b.left - c.x, e.clientY - b.top - c.y) <= Math.max(c.r, 16));
    return i < 0 ? null : colonies[i].key;
  };

  return (
    <div
      ref={(el) => {
        box.current = el;
        wRef(el);
      }}
      className={`vz-colonies${over ? ' is-over' : ''}`}
      style={{ height: layout?.height ?? 320 }}
      onPointerMove={(e) => e.pointerType === 'mouse' && setOver(hit(e))}
      onPointerLeave={() => setOver(null)}
      onClick={(e) => {
        const k = hit(e);
        if (k !== null) onPick(k);
      }}
    >
      <canvas ref={canvas} aria-hidden="true" />
      {layout?.circles.map((c, i) => {
        const { key, name, memories } = colonies[i];
        // Inside when it fits; the small ones say their name when picked or pointed at.
        const fits = c.r > 34 && name.length * 6.4 < c.r * 2.1;
        const show = fits || key === over || key === picked;
        return (
          <button key={key} type="button" className={`vz-colony${show ? '' : ' is-quiet'}${fits ? '' : ' is-out'}`} aria-pressed={key === picked} style={{ left: c.x, top: fits ? c.y : c.y - c.r }} onClick={(e) => (e.stopPropagation(), onPick(key))}>
            <span>{name}</span>
            <small>{memories.length.toLocaleString()}</small>
          </button>
        );
      })}
    </div>
  );
}
