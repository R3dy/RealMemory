import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowUpRight, Maximize2, Minus, Plus, Search, X } from 'lucide-react';
import BasaltField, { type FieldLens } from '@/components/field/BasaltField';
import type { CortexHandle } from '@/components/cortex/CortexView';
import { webglAvailable } from '@/components/cortex/webgl';
import FieldTimeline from '@/components/field/FieldTimeline';
import MemoryDossier from '@/components/memory/MemoryDossier';
import { Hex, TypeTag } from '@/components/memory/parts';
import { getDataSourceInfo, getMemory, type Memory } from '@/lib/data';
import { NO_DOMAIN, layoutField } from '@/lib/field-layout';
import { describeEvent, useLiveFeed, useLivePings } from '@/lib/live-events';
import { TYPE_COLOR, TYPE_LABEL, TYPE_ORDER, daysUntilArchive, headlineOf, isRecent, relativeTime, strengthOf } from '@/lib/memory-model';
import { uiStore, useUiStore } from '@/lib/ui-store';
import { useBrainStream } from '@/lib/use-brain-stream';
import { useMemories } from '@/lib/use-memories';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

// three.js is only loaded for the cortex view
const CortexView = lazy(() => import('@/components/cortex/CortexView'));

type View = 'cortex' | 'map';

/**
 * CORTEX: the home screen. Every memory is a neuron in a 3D cortex, every
 * stored link a synapse, every domain a lobe; recalls light up and spread
 * along links in real time. The Map view shows the same memories as a flat
 * basalt field (and is the fallback without WebGL). Both answer "what does my
 * agent know, what is strong, what is fading, what did it just use?"
 */
export default function Home() {
  const { memories, edges } = useMemories();
  const { scope, reducedMotion } = useUiStore();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const isWide = useWide();
  const fieldRef = useRef<CortexHandle>(null);
  const [gl] = useState(() => webglAvailable());
  const view: View = gl && params.get('view') !== 'map' ? 'cortex' : 'map';

  const [lens, setLens] = useState<FieldLens>('state');
  const [query, setQuery] = useState('');
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const selectedId = params.get('m');
  const domainParam = params.get('domain');
  const selected = selectedId ? getMemory(selectedId) : undefined;

  const layout = useMemo(() => layoutField(memories, isMobile ? 0.7 : 3.2), [memories, isMobile]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle && !domainParam) return null;
    return new Set(
      memories
        .filter((m) => (!domainParam || (m.domain || NO_DOMAIN) === domainParam) && (!needle || `${m.content} ${m.tags.join(' ')} ${m.domain ?? ''}`.toLowerCase().includes(needle)))
        .map((m) => m.id),
    );
  }, [memories, query, domainParam]);

  // live pings from the brain stream (or the demo replay)
  const stream = useBrainStream();
  const live = useLiveFeed(stream);
  const pings = useLivePings(live.events);
  const lastEvent = live.events[live.events.length - 1];

  const [now] = useState(() => Date.now());
  const stats = useMemo(() => {
    const active = memories.filter((m) => m.status === 'active');
    return {
      total: memories.length,
      domains: new Set(memories.map((m) => m.domain || NO_DOMAIN)).size,
      fading: active.filter((m) => strengthOf(m) === 'fading').length,
      recent: active.filter((m) => isRecent(m, now)).length,
      archived: memories.length - active.length,
    };
  }, [memories, now]);

  const select = useCallback(
    (id: string | null) => {
      const next = new URLSearchParams(params);
      if (id) next.set('m', id);
      else next.delete('m');
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const showDomain = useCallback(
    (d: string | null) => {
      const next = new URLSearchParams(params);
      if (d) next.set('domain', d);
      else next.delete('domain');
      next.delete('m');
      setParams(next, { replace: true });
      if (d) fieldRef.current?.flyTo(d);
      else fieldRef.current?.fit();
    },
    [params, setParams],
  );

  const setView = useCallback(
    (v: View) => {
      const next = new URLSearchParams(params);
      if (v === 'map') next.set('view', 'map');
      else next.delete('view');
      setParams(next, { replace: true });
      setHover(null);
    },
    [params, setParams],
  );

  // honour ?domain= on first load
  useEffect(() => {
    if (domainParam) {
      const t = setTimeout(() => fieldRef.current?.flyTo(domainParam), 450);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest('input')) select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [select]);

  const short = useShort();
  const insets = useMemo(
    () =>
      isWide
        ? { top: short ? 220 : 300, right: 450, bottom: 140, left: 40 }
        : isMobile
          ? { top: 172, right: 10, bottom: 168, left: 10 }
          : { top: short ? 220 : 290, right: 24, bottom: 150, left: 24 },
    [isWide, isMobile, short],
  );

  const onSelect = useCallback((id: string | null) => select(id && id === selectedId ? null : id), [select, selectedId]);
  const onHover = useCallback((id: string | null, at: { x: number; y: number } | null) => setHover(id && at ? { id, ...at } : null), []);

  const source = getDataSourceInfo().mode;
  const hoverMem = hover ? getMemory(hover.id) : undefined;

  return (
    <div className="relative h-[calc(100dvh-var(--topbar))] overflow-hidden bg-night">
      {/* atmosphere */}
      <div className="rm-dotgrid pointer-events-none absolute inset-0 opacity-70" />
      <div className="pointer-events-none absolute inset-x-0 bottom-[-30%] h-[80%] bg-[radial-gradient(ellipse_at_center,rgba(250,47,76,0.10)_0%,rgba(83,18,35,0.08)_35%,transparent_65%)]" />

      {memories.length > 0 && view === 'cortex' ? (
        <Suspense fallback={<div className="absolute inset-0 grid place-items-center"><p className="rm-eyebrow">Loading cortex</p></div>}>
          <CortexView
            ref={fieldRef}
            memories={memories}
            edges={edges}
            lens={lens}
            selectedId={selectedId}
            matches={matches}
            playhead={playhead}
            pings={pings}
            insets={insets}
            reducedMotion={reducedMotion}
            onSelect={onSelect}
            onHover={onHover}
          />
        </Suspense>
      ) : memories.length > 0 ? (
        <BasaltField
          ref={fieldRef}
          memories={memories}
          edges={edges}
          layout={layout}
          lens={lens}
          selectedId={selectedId}
          matches={matches}
          playhead={playhead}
          pings={pings}
          insets={insets}
          reducedMotion={reducedMotion}
          onSelect={onSelect}
          onHover={onHover}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center px-6 text-center">
          <div>
            <Hex size={40} fill="#252a34" className="mx-auto" />
            <p className="rm-display mt-5 text-[28px]">No memories yet<span className="dot">.</span></p>
            <p className="mt-2 text-[14px] text-dim">Once your agent starts working, what it learns shows up here.</p>
          </div>
        </div>
      )}

      {/* headline + controls */}
      <div className="pointer-events-none absolute left-0 top-0 z-10 w-full px-4 pt-5 sm:px-8 sm:pt-8 lg:w-auto lg:max-w-[620px]">
        <p className="rm-eyebrow">
          Memory {view === 'cortex' ? 'cortex' : 'map'} · {source === 'live' ? 'live' : source === 'import' ? 'imported' : 'demo data'}
        </p>
        <h1 className="rm-display mt-3 whitespace-nowrap text-[clamp(28px,3.4vw,46px)]">
          {stats.total} memories<span className="dot">.</span>
          <br />
          <span className="text-[#5d6571]">
            {stats.recent} in use, {stats.fading} fading.
          </span>
        </h1>
        <p className="mt-3 hidden max-w-[440px] text-[14px] leading-[1.6] text-dim sm:block [@media(max-height:820px)]:hidden">
          {view === 'cortex' ? (
            <>
              Each neuron is one thing your agent remembers, wired to related memories. Brighter is stronger. <span className="text-red-soft">Red neurons</span>{' '}
              were used in the last few hours. Watch a recall fire and spread along its links.
            </>
          ) : (
            <>
              Each column is one thing your agent remembers. Taller is stronger. <span className="text-red-soft">Red tops</span> were used in the last few
              hours. What goes unused sinks and archives itself.
            </>
          )}
        </p>

        <div className="pointer-events-auto mt-4 flex flex-wrap items-center gap-2 pb-1">
          {gl && (
            <div className="rm-seg shrink-0" role="group" aria-label="View">
              <button type="button" aria-pressed={view === 'cortex'} onClick={() => setView('cortex')}>
                Cortex
              </button>
              <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>
                Map
              </button>
            </div>
          )}
          <label className="relative flex h-[40px] min-w-0 flex-1 basis-[170px] items-center sm:h-[36px] sm:flex-none sm:basis-auto sm:min-w-[220px]">
            <Search size={14} className="pointer-events-none absolute left-3 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Highlight memories…"
              className="rm-input h-[40px] pl-8 text-[16px] sm:h-[36px] sm:text-[13px]"
              aria-label="Highlight memories"
              type="search"
            />
          </label>
          <div className="rm-seg shrink-0" role="group" aria-label="Color by">
            <button type="button" aria-pressed={lens === 'state'} onClick={() => setLens('state')}>
              Strength
            </button>
            <button type="button" aria-pressed={lens === 'type'} onClick={() => setLens('type')}>
              Type
            </button>
          </div>
          <div className="rm-seg shrink-0" role="group" aria-label="Scope">
            {(['all', 'project', 'global'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => uiStore.set({ scope: s })} className="capitalize">
                {s}
              </button>
            ))}
          </div>
          {domainParam && (
            <button type="button" onClick={() => showDomain(null)} className="rm-chip is-red h-[36px] shrink-0 uppercase">
              <i />
              {domainParam}
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* live ticker */}
      {lastEvent && (
        <Link
          to="/live"
          className={cn(
            'rm-glass absolute z-10 hidden max-w-[360px] items-center gap-3 rounded-full py-2 pl-3 pr-4 text-[12.5px] text-steel transition-colors hover:text-hi md:flex',
            isWide ? 'right-[436px] top-5' : 'right-5 top-5',
          )}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-red" />
          </span>
          <span className="truncate">{describeEvent(lastEvent, getMemory).text}</span>
          {live.isReplay && <span className="rm-mono shrink-0 text-[10px] uppercase tracking-[0.12em] text-faint">demo</span>}
        </Link>
      )}

      {/* hover card */}
      {hoverMem && hover && (
        <div
          className="rm-glass pointer-events-none absolute z-20 w-[280px] rounded-[14px] p-3.5"
          style={{ left: Math.min(hover.x + 16, window.innerWidth - 300), top: Math.max(8, hover.y - 30) }}
        >
          <div className="flex items-center justify-between gap-2">
            <TypeTag type={hoverMem.type} />
            <span className="rm-mono text-[11px] text-dim">w {hoverMem.weight.toFixed(2)}</span>
          </div>
          <p className="mt-2 line-clamp-3 text-[13.5px] leading-snug text-hi">{headlineOf(hoverMem)}</p>
          <p className="rm-mono mt-2 text-[10.5px] uppercase tracking-[0.12em] text-faint">
            {hoverMem.domain ?? 'unsorted'} · touched {relativeTime(hoverMem.updatedAt)}
          </p>
        </div>
      )}

      {/* zoom controls */}
      <div className={cn('absolute z-10 hidden flex-col gap-1.5 md:flex', isWide ? 'bottom-[112px] right-[436px]' : isMobile ? 'bottom-[176px] right-3' : 'bottom-[118px] right-5')}>
        <button type="button" className="rm-icon-btn" onClick={() => fieldRef.current?.zoomBy(1.35)} aria-label="Zoom in">
          <Plus size={15} />
        </button>
        <button type="button" className="rm-icon-btn" onClick={() => fieldRef.current?.zoomBy(1 / 1.35)} aria-label="Zoom out">
          <Minus size={15} />
        </button>
        <button type="button" className="rm-icon-btn" onClick={() => showDomain(null)} aria-label="Show everything">
          <Maximize2 size={14} />
        </button>
      </div>

      {/* timeline + legend */}
      <div className={cn('absolute z-10 flex flex-col gap-2', isWide ? 'bottom-5 left-8 right-[436px]' : isMobile ? 'bottom-[84px] left-3 right-3' : 'bottom-5 left-5 right-5')}>
        {!isMobile && <Legend lens={lens} archived={stats.archived} view={view} />}
        <FieldTimeline memories={memories} playhead={playhead} onPlayhead={setPlayhead} />
      </div>

      {/* inspector */}
      {isWide ? (
        <aside className="rm-glass absolute bottom-5 right-5 top-5 z-20 flex w-[400px] flex-col overflow-hidden">
          {selected ? (
            <SelectedPanel m={selected} onClose={() => select(null)} onOpen={(id) => { select(id); fieldRef.current?.focusMemory(id); }} onLibrary={() => navigate(`/memories/${selected.id}`)} />
          ) : (
            <Summary memories={memories} onDomain={showDomain} onPick={(id) => { select(id); fieldRef.current?.focusMemory(id); }} activeDomain={domainParam} />
          )}
        </aside>
      ) : (
        selected && (
          <aside className="rm-glass fixed inset-x-0 bottom-0 z-[65] flex max-h-[72dvh] flex-col overflow-hidden rounded-b-none md:inset-x-auto md:right-4 md:top-[calc(var(--topbar)+16px)] md:bottom-4 md:max-h-none md:w-[400px] md:rounded-b-[18px]">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-[#3a414b] md:hidden" />
            <SelectedPanel m={selected} onClose={() => select(null)} onOpen={(id) => select(id)} onLibrary={() => navigate(`/memories/${selected.id}`)} />
          </aside>
        )
      )}
    </div>
  );
}

function SelectedPanel({ m, onClose, onOpen, onLibrary }: { m: Memory; onClose: () => void; onOpen: (id: string) => void; onLibrary: () => void }) {
  return (
    <>
      <div className="flex items-center gap-2 border-b border-[rgba(205,215,220,0.08)] px-5 py-3.5">
        <p className="rm-label">Memory</p>
        <button type="button" onClick={onLibrary} className="rm-btn rm-btn-quiet ml-auto h-8 px-2.5 text-[12.5px]">
          Open in library <ArrowUpRight size={13} />
        </button>
        <button type="button" onClick={onClose} className="rm-icon-btn h-8 w-8" aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-5 safe-bottom md:pb-5">
        <MemoryDossier memory={m} onOpenMemory={onOpen} dense />
      </div>
    </>
  );
}

function Summary({
  memories,
  onDomain,
  onPick,
  activeDomain,
}: {
  memories: Memory[];
  onDomain: (d: string | null) => void;
  onPick: (id: string) => void;
  activeDomain: string | null;
}) {
  const [now] = useState(() => Date.now());
  const domains = useMemo(() => {
    const map = new Map<string, { n: number; w: number; recent: number }>();
    for (const m of memories) {
      const d = m.domain || NO_DOMAIN;
      const e = map.get(d) ?? { n: 0, w: 0, recent: 0 };
      e.n++;
      e.w += m.weight;
      if (m.status === 'active' && isRecent(m, now)) e.recent++;
      map.set(d, e);
    }
    return [...map.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [memories, now]);
  const maxN = Math.max(1, ...domains.map(([, v]) => v.n));

  const fadingSoon = useMemo(
    () =>
      memories
        .filter((m) => m.status === 'active')
        .map((m) => ({ m, d: daysUntilArchive(m) ?? Infinity }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 4),
    [memories],
  );
  const recent = useMemo(
    () =>
      memories
        .filter((m) => m.status === 'active')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 4),
    [memories],
  );
  const typeCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const m of memories) c.set(m.type, (c.get(m.type) ?? 0) + 1);
    return c;
  }, [memories]);

  return (
    <div className="flex-1 overflow-y-auto px-5 py-5">
      <p className="rm-label">What it knows about</p>
      <ul className="mt-3 flex flex-col">
        {domains.map(([d, v]) => (
          <li key={d}>
            <button
              type="button"
              onClick={() => onDomain(activeDomain === d ? null : d)}
              className={cn('group grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-[rgba(255,255,255,0.03)]', activeDomain === d && 'bg-[rgba(250,47,76,0.07)]')}
            >
              <span className="rm-mono truncate text-[12px] uppercase tracking-[0.1em] text-steel group-hover:text-hi">{d}</span>
              <span className="rm-mono text-[11.5px] text-faint">
                {v.recent > 0 && <span className="mr-2 text-red-soft">{v.recent} in use</span>}
                {v.n}
              </span>
              <span className="col-span-2 h-[3px] overflow-hidden rounded-full bg-[#1b2028]">
                <span className="block h-full rounded-full" style={{ width: `${(v.n / maxN) * 100}%`, background: activeDomain === d ? '#fa2f4c' : `rgba(205,215,220,${0.25 + (v.w / v.n) * 0.6})` }} />
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="rm-rule my-5" />
      <p className="rm-label">Fading soon</p>
      <ul className="mt-2 flex flex-col">
        {fadingSoon.map(({ m, d }) => (
          <MiniRow key={m.id} m={m} onPick={onPick} right={d === 0 ? 'now' : `${Math.round(d)}d`} rightClass="text-red-soft" />
        ))}
      </ul>

      <div className="rm-rule my-5" />
      <p className="rm-label">Touched most recently</p>
      <ul className="mt-2 flex flex-col">
        {recent.map((m) => (
          <MiniRow key={m.id} m={m} onPick={onPick} right={relativeTime(m.updatedAt)} />
        ))}
      </ul>

      <div className="rm-rule my-5" />
      <p className="rm-label">Kinds of memory</p>
      <div className="mt-3 flex h-2 overflow-hidden rounded-full">
        {TYPE_ORDER.map((t) => (
          <span key={t} style={{ flex: typeCounts.get(t) ?? 0, background: TYPE_COLOR[t] }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {TYPE_ORDER.map((t) => (
          <li key={t} className="flex items-center justify-between text-[12.5px] text-dim">
            <span className="rm-type text-[12.5px] text-dim">
              <i style={{ background: TYPE_COLOR[t] }} />
              {TYPE_LABEL[t]}
            </span>
            <span className="rm-mono text-[11.5px] text-faint">{typeCounts.get(t) ?? 0}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MiniRow({ m, onPick, right, rightClass }: { m: Memory; onPick: (id: string) => void; right: string; rightClass?: string }) {
  return (
    <li>
      <button type="button" onClick={() => onPick(m.id)} className="group flex w-full items-start gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-[rgba(255,255,255,0.03)]">
        <i className="mt-[7px] h-2 w-2 shrink-0 rotate-45 rounded-[2px]" style={{ background: TYPE_COLOR[m.type] }} />
        <span className="line-clamp-2 flex-1 text-[13px] leading-snug text-steel group-hover:text-hi">{headlineOf(m)}</span>
        <span className={cn('rm-mono mt-[2px] shrink-0 text-[11px] text-faint', rightClass)}>{right}</span>
      </button>
    </li>
  );
}

function Legend({ lens, archived, view }: { lens: FieldLens; archived: number; view: View }) {
  if (view === 'cortex') {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-dim">
        {lens === 'state' ? (
          <>
            <LegendDot color="#dce8f8" label="Strong" />
            <LegendDot color="#8fa3b3" label="Stable" />
            <LegendDot color="#55606c" label="Fading" />
            <LegendDot color="#fa2f4c" label="Used in last 6h" glow />
          </>
        ) : (
          TYPE_ORDER.map((t) => <LegendDot key={t} color={TYPE_COLOR[t]} label={TYPE_LABEL[t]} />)
        )}
        <span className="flex items-center gap-1.5">
          <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden>
            <path d="M1 7 Q9 -2 17 7" fill="none" stroke="#9fb0c0" strokeWidth="1" />
          </svg>
          Link
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-red shadow-[0_0_6px_2px_rgba(250,47,76,0.7)]" />
          Recall signal
        </span>
        <span className="ml-auto hidden text-faint lg:inline">Drag to orbit · scroll to zoom · click a neuron</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-dim">
      {lens === 'state' ? (
        <>
          <LegendHex color="#e9eef1" label="Strong" />
          <LegendHex color="#97a3ab" label="Stable" />
          <LegendHex color="#4d5761" label="Fading" />
          <LegendHex color="#fa2f4c" label="In use (last 6h)" glow />
        </>
      ) : (
        TYPE_ORDER.map((t) => <LegendHex key={t} color={TYPE_COLOR[t]} label={TYPE_LABEL[t]} />)
      )}
      {archived > 0 && (
        <span className="flex items-center gap-1.5">
          <svg width="12" height="10" viewBox="0 0 10 8.66" aria-hidden>
            <path d="M2.5 0.5h5L9.5 4.33 7.5 8.16h-5L0.5 4.33z" fill="none" stroke="#6b7380" strokeDasharray="1.5 1.5" />
          </svg>
          {archived} archived
        </span>
      )}
      <span className="ml-auto hidden text-faint lg:inline">Drag to move · scroll to zoom · click a column</span>
    </div>
  );
}

function LegendDot({ color, label, glow }: { color: string; label: string; glow?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ background: color, boxShadow: glow ? `0 0 6px 2px ${color}aa` : `0 0 5px ${color}66` }} />
      {label}
    </span>
  );
}

function LegendHex({ color, label, glow }: { color: string; label: string; glow?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <Hex size={11} fill={color} className={glow ? 'drop-shadow-[0_0_4px_rgba(250,47,76,0.9)]' : ''} />
      {label}
    </span>
  );
}

function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1180);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= 1180);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return wide;
}

/** Short windows (an embedded pane, a small laptop) drop the intro paragraph. */
function useShort() {
  const [short, setShort] = useState(() => typeof window !== 'undefined' && window.innerHeight <= 820);
  useEffect(() => {
    const on = () => setShort(window.innerHeight <= 820);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return short;
}
