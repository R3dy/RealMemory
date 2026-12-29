import { Suspense, lazy, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { getMemory } from '@/lib/data';
import { headlineOf } from '@/lib/memory-model';
import { projectLabel } from '@/lib/projects';
import { useMemories } from '@/lib/use-memories';
import { useUiStore } from '@/lib/ui-store';
import { webglAvailable } from './webgl';

const CortexView = lazy(() => import('./CortexView'));

interface Props {
  pings: Map<string, number>;
  caption: { stage: string; text: string; color: string } | null;
  /** What this picture shows, in words. */
  title: string;
}

/** The cortex as a live monitor: memories light up as they are used. */
export default function LiveCortex({ pings, caption, title }: Props) {
  const { memories, edges } = useMemories();
  const { reducedMotion } = useUiStore();
  const navigate = useNavigate();
  const [gl] = useState(() => webglAvailable());
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const insets = useMemo(() => ({ top: 24, right: 24, bottom: 70, left: 24 }), []);
  const hoverMem = hover ? getMemory(hover.id) : undefined;

  if (!gl || memories.length === 0) return null;

  return (
    <section className="relative mt-6 h-[clamp(280px,80vw,360px)] sm:mt-10 sm:h-[clamp(340px,56vh,580px)] overflow-hidden rounded-[18px] border border-line bg-[#05070a]">
      <Suspense fallback={null}>
        <CortexView
          memories={memories}
          edges={edges}
          lens="state"
          selectedId={null}
          matches={null}
          playhead={null}
          pings={pings}
          insets={insets}
          reducedMotion={reducedMotion}
          onSelect={(id) => id && navigate(`/memories/${id}`)}
          onHover={(id, at) => setHover(id && at ? { id, ...at } : null)}
        />
      </Suspense>
      <p className="pointer-events-none absolute left-5 right-5 top-4 text-[13px] text-dim">{title}</p>
      {caption && (
        <div className="rm-glass pointer-events-none absolute bottom-4 left-4 right-4 flex items-center gap-3 rounded-full py-2 pl-3 pr-4 sm:right-auto sm:max-w-[620px]">
          <span className="rm-mono shrink-0 rounded-full px-2 py-0.5 text-[10.5px] uppercase tracking-[0.12em]" style={{ color: caption.color, background: `${caption.color}1f` }}>
            {caption.stage}
          </span>
          <span className="truncate text-[13px] text-steel">{caption.text}</span>
        </div>
      )}
      {hoverMem && hover && (
        <div className="rm-glass pointer-events-none absolute z-20 w-[260px] rounded-[12px] p-3" style={{ left: Math.max(8, Math.min(hover.x + 14, 9999)), top: Math.max(8, hover.y - 24) }}>
          <p className="line-clamp-3 text-[13px] leading-snug text-hi">{headlineOf(hoverMem)}</p>
          <p className="mt-1.5 text-[12px] text-faint">{projectLabel(hoverMem)} · click to open</p>
        </div>
      )}
    </section>
  );
}
