import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ArrowUpRight, CircleHelp, Maximize2, Minus, Play, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { ActionSheet, SheetOption, SheetSection } from '@/components/mobile/ActionSheet';
import MemoryReader, { readerPeekHeight } from '@/components/mobile/MemoryReader';
import BasaltField, { type FieldLens } from '@/components/field/BasaltField';
import type { CortexHandle } from '@/components/cortex/CortexView';
import { webglAvailable } from '@/components/cortex/webgl';
import FieldTimeline from '@/components/field/FieldTimeline';
import MemoryDossier from '@/components/memory/MemoryDossier';
import { FilterMenu } from '@/components/memory/LibraryParts';
import { Hex, TypeTag } from '@/components/memory/parts';
import { getDataSourceInfo, getMemory, type Memory } from '@/lib/data';
import { describeActivity, whoDid } from '@/lib/activity';
import { useActivity, useActivityPings } from '@/lib/use-activity';
import { layoutField } from '@/lib/field-layout';
import { describeEvent, useLiveFeed, useLivePings } from '@/lib/live-events';
import { mapScope } from '@/lib/map-groups';
import { RECENT_LABEL, TYPE_COLOR, TYPE_LABEL, TYPE_ORDER, daysUntilArchive, headlineOf, isRecent, relativeTime, strengthOf } from '@/lib/memory-model';
import { NO_PROJECT, projectLabel, type ProjectCount } from '@/lib/projects';
import { useUiStore } from '@/lib/ui-store';
import { useBrainStream } from '@/lib/use-brain-stream';
import { useMemories } from '@/lib/use-memories';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

// three.js is only loaded for the cortex view
const CortexView = lazy(() => import('@/components/cortex/CortexView'));

type View = 'cortex' | 'map';

/**
 * MAP: every memory is a neuron in a 3D cortex, every stored link a synapse,
 * every project a lobe; recalls light up and spread along links as they
 * happen. The Map view shows the same memories as a flat basalt field (and is
 * the fallback without WebGL). Picking a project shows only its memories,
 * grouped by kind. `?project=` holds the choice (empty for "No project").
 */
export default function Home() {
  const all = useMemories();
  const { reducedMotion } = useUiStore();
  const [params, setParams] = useSearchParams();
  const project = params.get('project');
  const { memories, edges, projects, groupOf, groupedBy } = useMemo(() => mapScope(all, project), [all, project]);
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  // phone-only states: the settings and help sheets, and replay mode
  const [sheet, setSheet] = useState<'display' | 'help' | null>(null);
  const [replay, setReplay] = useState(false);
  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const isWide = useWide();
  const fieldRef = useRef<CortexHandle>(null);
  const [gl] = useState(() => webglAvailable());
  const view: View = gl && params.get('view') !== 'map' ? 'cortex' : 'map';

  const [lens, setLens] = useState<FieldLens>('state');
  const [query, setQuery] = useState('');
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const selectedId = params.get('m');
  const selected = selectedId ? getMemory(selectedId) : undefined;

  const layout = useMemo(() => layoutField(memories, groupOf, isMobile ? 0.7 : 3.2), [memories, groupOf, isMobile]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return new Set(memories.filter((m) => `${m.content} ${m.tags.join(' ')} ${projectLabel(m)} ${m.domain ?? ''}`.toLowerCase().includes(needle)).map((m) => m.id));
  }, [memories, query]);

  // What lights up: recalls and saves by any connected agent, plus the OpenCode
  // plugin's own event stream (or the labelled replay on demo data).
  const activity = useActivity();
  const activityPings = useActivityPings(activity.data?.items);
  const stream = useBrainStream();
  const live = useLiveFeed(stream);
  const eventPings = useLivePings(live.events);
  const pings = useMemo(() => new Map([...eventPings, ...activityPings]), [eventPings, activityPings]);
  const lastEvent = live.events[live.events.length - 1];
  const lastItem = activity.data?.items[0];
  const ticker =
    lastItem && (!lastEvent || lastItem.at >= lastEvent.recordedAt)
      ? { text: `${whoDid(lastItem.actor)}: ${describeActivity(lastItem, getMemory).text}`, at: lastItem.at }
      : lastEvent
        ? { text: describeEvent(lastEvent, getMemory).text, at: lastEvent.recordedAt }
        : null;

  const [now] = useState(() => Date.now());
  const stats = useMemo(() => {
    const active = memories.filter((m) => m.status === 'active');
    return {
      active: active.length,
      weak: active.filter((m) => strengthOf(m) === 'weak').length,
      recent: active.filter((m) => isRecent(m, now)).length,
      archived: memories.length - active.length,
    };
  }, [memories, now]);

  const select = useCallback(
    (id: string | null) => {
      if (!id && !params.get('m')) return;
      const next = new URLSearchParams(params);
      if (id) next.set('m', id);
      else next.delete('m');
      const sheetEntry = (location.state as { rmSheet?: boolean } | null)?.rmSheet;
      if (isMobile && !id && sheetEntry) {
        // the reader was opened as its own history entry: Back closes it
        navigate(-1);
        return;
      }
      if (isMobile && id && !params.get('m')) {
        // opening the reader on a phone adds a history entry, so the
        // browser's Back gesture closes it instead of leaving the map
        setParams(next, { state: { rmSheet: true } });
        return;
      }
      setParams(next, { replace: true, state: location.state });
    },
    [params, setParams, isMobile, location.state, navigate],
  );

  /** Pixels of the map hidden by the reader's preview, for centring a memory above it. */
  const readerCover = useCallback(() => {
    const box = canvasBoxRef.current?.getBoundingClientRect();
    if (!box) return 0;
    return Math.max(0, box.bottom - (window.innerHeight - readerPeekHeight()));
  }, []);

  /** Show one project (`''` for memories without one), or all of them with `null`. */
  const showProject = useCallback(
    (p: string | null) => {
      const next = new URLSearchParams(params);
      if (p === null) next.delete('project');
      else next.set('project', p);
      next.delete('m');
      setParams(next, { replace: true });
    },
    [params, setParams],
  );
  const fitAll = useCallback(() => fieldRef.current?.fit(), []);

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

  // another project is another set of memories: bring all of it into view
  const shownProject = useRef(project);
  useEffect(() => {
    if (shownProject.current === project) return;
    shownProject.current = project;
    const t = setTimeout(() => fieldRef.current?.fit(), 60);
    return () => clearTimeout(t);
  }, [project]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape in an open sheet or menu closes that, and leaves the map as it is
      if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest('input, dialog, [role="menu"]')) select(null);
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
          ? { top: 14, right: 14, bottom: replay ? 14 : 52, left: 14 }
          : { top: short ? 220 : 290, right: 24, bottom: 150, left: 24 },
    [isWide, isMobile, short, replay],
  );

  const onSelect = useCallback(
    (id: string | null) => {
      const next = id && id === selectedId ? null : id;
      select(next);
      // keep the chosen memory in view above the reader on a phone
      if (isMobile && next) fieldRef.current?.focusMemory(next, readerCover());
    },
    [select, selectedId, isMobile, readerCover],
  );

  // a phone that opens /atlas?m=… (or comes back to it) shows that memory above the reader
  useEffect(() => {
    if (!isMobile || !selectedId) return;
    const t = setTimeout(() => fieldRef.current?.focusMemory(selectedId, readerCover()), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, view]);
  const onHover = useCallback((id: string | null, at: { x: number; y: number } | null) => setHover(id && at ? { id, ...at } : null), []);

  const source = getDataSourceInfo().mode;
  const hoverMem = hover ? getMemory(hover.id) : undefined;

  const canvas = memories.length > 0 && view === 'cortex' ? (
        <Suspense fallback={<div className="absolute inset-0 grid place-items-center"><p className="rm-eyebrow">Loading cortex</p></div>}>
          <CortexView
            ref={fieldRef}
            memories={memories}
            edges={edges}
            groupOf={groupOf}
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
            {project === null || all.memories.length === 0 ? (
              <>
                <p className="rm-display mt-5 text-[28px]">No memories yet<span className="dot">.</span></p>
                <p className="mt-2 text-[14px] text-dim">Once your agent starts working, what it learns shows up here.</p>
              </>
            ) : (
              <>
                <p className="mt-5 text-[17px] font-semibold text-hi">No memories from {project || 'outside a project'}</p>
                <button type="button" className="rm-btn mt-4 h-11 px-4 text-[14px]" onClick={() => showProject(null)}>
                  Show all projects
                </button>
              </>
            )}
          </div>
        </div>
      );

  if (isMobile) {
    return (
      <PhoneMap
        canvas={canvas}
        canvasBoxRef={canvasBoxRef}
        fieldRef={fieldRef}
        gl={gl}
        view={view}
        setView={setView}
        lens={lens}
        setLens={setLens}
        query={query}
        setQuery={setQuery}
        project={project}
        projects={projects}
        showProject={showProject}
        groupedBy={groupedBy}
        fitAll={fitAll}
        stats={stats}
        memories={memories}
        matchCount={matches ? matches.size : null}
        selected={selected && !replay ? selected : undefined}
        select={select}
        onOpen={(id) => {
          select(id);
          fieldRef.current?.focusMemory(id, readerCover());
        }}
        onLibrary={(id) => navigate(`/memories/${id}`)}
        playhead={playhead}
        setPlayhead={setPlayhead}
        replay={replay}
        setReplay={(on) => {
          if (on && selectedId) select(null);
          setReplay(on);
          if (!on) setPlayhead(null);
          // frame everything on the map once the panel has laid out
          if (on) window.setTimeout(() => fieldRef.current?.fit(), 80);
        }}
        sheet={sheet}
        setSheet={setSheet}
      />
    );
  }

  return (
    <div className="relative h-[calc(100dvh-var(--topbar))] overflow-hidden bg-night">
      {/* atmosphere */}
      <div className="rm-dotgrid pointer-events-none absolute inset-0 opacity-70" />
      <div className="pointer-events-none absolute inset-x-0 bottom-[-30%] h-[80%] bg-[radial-gradient(ellipse_at_center,rgba(250,47,76,0.10)_0%,rgba(83,18,35,0.08)_35%,transparent_65%)]" />

      {canvas}

      {/* headline + controls */}
      <div className="pointer-events-none absolute left-0 top-0 z-10 w-full px-4 pt-5 sm:px-8 sm:pt-8 lg:w-auto lg:max-w-[620px]">
        <p className="rm-eyebrow">
          Memory {view === 'cortex' ? 'cortex' : 'map'} · {source === 'live' ? 'live' : source === 'import' ? 'imported' : 'demo data'}
        </p>
        <h1 data-map-chrome className="rm-display mt-3 whitespace-nowrap text-[clamp(28px,3.4vw,46px)]">
          {stats.active.toLocaleString()} {stats.active === 1 ? 'memory' : 'memories'}<span className="dot">.</span>
          <br />
          <span className="text-[#5d6571]" title={RECENT_LABEL}>
            {stats.recent} recent, {stats.weak} weak.
          </span>
        </h1>
        <p data-map-chrome className="mt-3 hidden max-w-[440px] text-[14px] leading-[1.6] text-dim sm:block [@media(max-height:820px)]:hidden">
          {view === 'cortex' ? (
            <>
              Each neuron is one thing your agents remember, wired to the memories it is linked to, in one cluster per {groupedBy === 'project' ? 'project' : 'kind'}. Brighter is
              stronger. <span className="text-red-soft">Red neurons</span> were recalled, added or changed in the last few hours. When an agent recalls, its memories light up here.
            </>
          ) : (
            <>
              Each column is one thing your agents remember, on one island per {groupedBy === 'project' ? 'project' : 'kind'}. Taller is stronger.{' '}
              <span className="text-red-soft">Red tops</span> were recalled, added or changed in the last few hours. What goes unused sinks and archives itself, except your preferences.
            </>
          )}
        </p>

        <div data-map-chrome="children" className="pointer-events-auto mt-4 flex flex-wrap items-center gap-2 pb-1">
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
          {(projects.length > 1 || project !== null) && (
            <FilterMenu
              label="All projects"
              anyLabel="All projects"
              choices={projects.map((p) => ({ value: p.name, label: p.name || NO_PROJECT, count: p.count }))}
              selected={project === null ? [] : [project]}
              onToggle={(p) => showProject(p === project ? null : p)}
              onClear={() => showProject(null)}
            />
          )}
        </div>
      </div>

      {/* live ticker */}
      {ticker && (
        <Link
          to="/live"
          className={cn(
            'rm-glass absolute z-10 hidden max-w-[360px] items-center gap-3 rounded-full py-2 pl-3 pr-4 text-[12.5px] text-steel transition-colors hover:text-hi md:flex',
            isWide ? 'right-[436px] top-5' : 'right-5 top-5',
          )}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            {pings.size > 0 && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red opacity-60" />}
            <span className="relative inline-flex h-2 w-2 rounded-full bg-red" />
          </span>
          <span className="truncate">{ticker.text}</span>
          <span className="shrink-0 text-faint">{relativeTime(ticker.at)}</span>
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
            {projectLabel(hoverMem)} · last touched {relativeTime(hoverMem.updatedAt)}
          </p>
        </div>
      )}

      {/* zoom controls */}
      <div className={cn('absolute z-10 hidden flex-col gap-1.5 md:flex', isWide ? 'bottom-[172px] right-[436px]' : isMobile ? 'bottom-[176px] right-3' : 'bottom-[172px] right-5')}>
        <button type="button" className="rm-icon-btn" onClick={() => fieldRef.current?.zoomBy(1.35)} aria-label="Zoom in">
          <Plus size={15} />
        </button>
        <button type="button" className="rm-icon-btn" onClick={() => fieldRef.current?.zoomBy(1 / 1.35)} aria-label="Zoom out">
          <Minus size={15} />
        </button>
        <button type="button" className="rm-icon-btn" onClick={fitAll} aria-label="Fit the whole map" title="Fit the whole map">
          <Maximize2 size={14} />
        </button>
      </div>

      {/* timeline + legend */}
      <div data-map-chrome className={cn('absolute z-10 flex flex-col gap-2', isWide ? 'bottom-5 left-8 right-[436px]' : isMobile ? 'bottom-[84px] left-3 right-3' : 'bottom-5 left-5 right-5')}>
        {!isMobile && <Legend lens={lens} archived={stats.archived} view={view} />}
        <FieldTimeline memories={memories} playhead={playhead} onPlayhead={setPlayhead} />
      </div>

      {/* inspector */}
      {isWide ? (
        <aside className="rm-glass absolute bottom-5 right-5 top-5 z-20 flex w-[400px] flex-col overflow-hidden">
          {selected ? (
            <SelectedPanel m={selected} onClose={() => select(null)} onOpen={(id) => { select(id); fieldRef.current?.focusMemory(id); }} onLibrary={() => navigate(`/memories/${selected.id}`)} />
          ) : (
            <Summary all={all.memories} memories={memories} project={project} onProject={showProject} onPick={(id) => { select(id); fieldRef.current?.focusMemory(id); }} />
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
          Open in Memories <ArrowUpRight size={13} />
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

/** Beside the map: every project to switch to, then what stands out among the memories on screen. */
function Summary({
  all,
  memories,
  project,
  onProject,
  onPick,
}: {
  all: Memory[];
  memories: Memory[];
  project: string | null;
  onProject: (p: string | null) => void;
  onPick: (id: string) => void;
}) {
  const [now] = useState(() => Date.now());
  const projects = useMemo(() => {
    const map = new Map<string, { n: number; w: number; recent: number }>();
    for (const m of all) {
      const e = map.get(m.project ?? '') ?? { n: 0, w: 0, recent: 0 };
      if (m.status === 'active') {
        e.n++;
        e.w += m.weight;
        if (isRecent(m, now)) e.recent++;
      }
      map.set(m.project ?? '', e);
    }
    // the same order as every other project list: biggest first, "No project" last
    return [...map.entries()].sort((a, b) => Number(!a[0]) - Number(!b[0]) || b[1].n - a[1].n || a[0].localeCompare(b[0]));
  }, [all, now]);
  const maxN = Math.max(1, ...projects.map(([, v]) => v.n));

  const archivedFirst = useMemo(
    () =>
      memories
        .filter((m) => m.status === 'active')
        .map((m) => ({ m, d: daysUntilArchive(m) ?? Infinity }))
        .filter((x) => x.d < Infinity)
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
      <div className="flex items-baseline justify-between gap-3">
        <p className="rm-label">Projects</p>
        {project !== null && (
          <button type="button" className="text-[12.5px] text-red-soft hover:text-hi" onClick={() => onProject(null)}>
            Show all
          </button>
        )}
      </div>
      <ul className="mt-3 flex flex-col">
        {projects.map(([p, v]) => (
          <li key={p}>
            <button
              type="button"
              aria-pressed={project === p}
              onClick={() => onProject(project === p ? null : p)}
              className={cn('group grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-[rgba(255,255,255,0.03)]', project === p && 'bg-[rgba(250,47,76,0.07)]')}
            >
              <span className="truncate text-[13.5px] text-steel group-hover:text-hi">{p || NO_PROJECT}</span>
              <span className="rm-mono text-[11.5px] text-faint">
                {v.recent > 0 && <span className="mr-2 text-red-soft" title={RECENT_LABEL}>{v.recent} recent</span>}
                {v.n}
              </span>
              <span className="col-span-2 h-[3px] overflow-hidden rounded-full bg-[#1b2028]">
                <span className="block h-full rounded-full" style={{ width: `${(v.n / maxN) * 100}%`, background: project === p ? '#fa2f4c' : `rgba(205,215,220,${0.25 + (v.w / Math.max(1, v.n)) * 0.6})` }} />
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="rm-rule my-5" />
      <p className="rm-label">Archived first, if nobody uses them</p>
      <ul className="mt-2 flex flex-col">
        {archivedFirst.map(({ m, d }) => (
          <MiniRow key={m.id} m={m} onPick={onPick} right={d === 0 ? 'now' : `${Math.round(d)}d`} rightClass="text-red-soft" />
        ))}
      </ul>

      <div className="rm-rule my-5" />
      <p className="rm-label">Recalled, added or changed last</p>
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

function Legend({ lens, archived, view, compact, stacked }: { lens: FieldLens; archived: number; view: View; compact?: boolean; stacked?: boolean }) {
  if (compact || stacked) {
    const items: { color: string; label: string; glow?: boolean }[] =
      lens === 'state'
        ? [
            { color: view === 'cortex' ? '#dce8f8' : '#e9eef1', label: 'Strong' },
            { color: view === 'cortex' ? '#8fa3b3' : '#97a3ab', label: 'Medium' },
            { color: view === 'cortex' ? '#55606c' : '#4d5761', label: 'Weak' },
            { color: '#fa2f4c', label: stacked ? RECENT_LABEL : 'Recent', glow: true },
          ]
        : TYPE_ORDER.map((t) => ({ color: TYPE_COLOR[t], label: TYPE_LABEL[t] }));
    const shown = compact && lens === 'type' ? items.slice(0, 4) : items;
    const Mark = view === 'cortex' ? LegendDot : LegendHex;
    return (
      <div className={stacked ? 'grid grid-cols-2 gap-x-4 gap-y-2.5 text-[14px] text-steel' : 'flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-dim [text-shadow:0_1px_6px_#0b0f14]'}>
        {shown.map((i) => (
          <Mark key={i.label} color={i.color} label={i.label} glow={i.glow} />
        ))}
        {compact && lens === 'type' && items.length > 4 && <span className="text-faint">+{items.length - 4} more</span>}
        {stacked && archived > 0 && <span className="col-span-2 text-[13px] text-dim">{view === 'map' ? 'Dashed outlines are archived' : 'The faintest dots are archived'}: {archived}. Agents don't get those.</span>}
      </div>
    );
  }
  if (view === 'cortex') {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-dim">
        {lens === 'state' ? (
          <>
            <LegendDot color="#dce8f8" label="Strong" />
            <LegendDot color="#8fa3b3" label="Medium" />
            <LegendDot color="#55606c" label="Weak" />
            <LegendDot color="#fa2f4c" label={RECENT_LABEL} glow />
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
        {archived > 0 && <LegendDot color="#2c333c" label={`${archived} archived`} />}
        <span className="ml-auto hidden text-faint lg:inline">Drag to orbit · scroll to zoom · click a neuron</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11.5px] text-dim">
      {lens === 'state' ? (
        <>
          <LegendHex color="#e9eef1" label="Strong" />
          <LegendHex color="#97a3ab" label="Medium" />
          <LegendHex color="#4d5761" label="Weak" />
          <LegendHex color="#fa2f4c" label={RECENT_LABEL} glow />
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

/**
 * The Map on a phone. One summary line, the two controls people reach for
 * first (the view switch and search), everything else behind Display, and the
 * visualization filling what is left with its touch controls beside it.
 * Selecting a memory opens the reader sheet; replay is its own mode.
 */
function PhoneMap({
  canvas,
  canvasBoxRef,
  fieldRef,
  gl,
  view,
  setView,
  lens,
  setLens,
  query,
  setQuery,
  project,
  projects,
  showProject,
  groupedBy,
  fitAll,
  stats,
  memories,
  matchCount,
  selected,
  select,
  onOpen,
  onLibrary,
  playhead,
  setPlayhead,
  replay,
  setReplay,
  sheet,
  setSheet,
}: {
  canvas: React.ReactNode;
  canvasBoxRef: React.RefObject<HTMLDivElement | null>;
  fieldRef: React.RefObject<CortexHandle | null>;
  gl: boolean;
  view: View;
  setView: (v: View) => void;
  lens: FieldLens;
  setLens: (l: FieldLens) => void;
  query: string;
  setQuery: (q: string) => void;
  /** `''` for memories without a project, `null` for all projects. */
  project: string | null;
  projects: ProjectCount[];
  showProject: (p: string | null) => void;
  groupedBy: 'project' | 'kind';
  fitAll: () => void;
  stats: { active: number; weak: number; recent: number; archived: number };
  memories: Memory[];
  matchCount: number | null;
  selected: Memory | undefined;
  select: (id: string | null) => void;
  onOpen: (id: string) => void;
  onLibrary: (id: string) => void;
  playhead: number | null;
  setPlayhead: (t: number | null) => void;
  replay: boolean;
  setReplay: (on: boolean) => void;
  sheet: 'display' | 'help' | null;
  setSheet: (s: 'display' | 'help' | null) => void;
}) {
  const unit = view === 'cortex' ? 'neuron' : 'column';
  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (lens === 'type') chips.push({ key: 'lens', label: 'Coloured by type', clear: () => setLens('state') });
  if (project !== null) chips.push({ key: 'project', label: project || NO_PROJECT, clear: () => showProject(null) });

  return (
    <div className="relative flex h-[calc(100dvh-var(--topbar))] flex-col overflow-hidden bg-night">
      <div className="rm-dotgrid pointer-events-none absolute inset-0 opacity-50" />

      {replay ? (
        <header className="relative z-10 shrink-0 px-4 pb-1 pt-4">
          <p className="rm-eyebrow">Replay growth</p>
          <p className="mt-2 text-[14px] leading-snug text-dim">Watch the {view === 'cortex' ? 'cortex' : 'map'} fill in, one day at a time. Drag the timeline to any day.</p>
        </header>
      ) : (
        <header className="relative z-10 shrink-0 px-4 pb-3 pt-3">
          <div className="flex items-center gap-2">
            <h1 className="min-w-0 flex-1">
              <span className="rm-display text-[24px] leading-none text-hi">
                {stats.active.toLocaleString()} {stats.active === 1 ? 'memory' : 'memories'}<span className="dot">.</span>
              </span>
              <span className="mt-1 block truncate text-[13.5px] text-dim">
                <span className="text-red-soft">{stats.recent} recent</span> · {stats.weak} weak
                {stats.archived > 0 && <> · {stats.archived} archived</>}
              </span>
            </h1>
            <button type="button" className="rm-touch-btn" onClick={() => setSheet('help')} aria-label="How the map works" aria-haspopup="dialog">
              <CircleHelp size={19} />
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            {gl && (
              <div className="rm-seg rm-seg-touch shrink-0" role="group" aria-label="View">
                <button type="button" aria-pressed={view === 'cortex'} onClick={() => setView('cortex')}>
                  Cortex
                </button>
                <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>
                  Map
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setSheet('display')}
              aria-haspopup="dialog"
              className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[12px] border border-[rgba(205,215,220,0.12)] bg-[#161c23] px-3 text-left text-[14px] text-hi"
            >
              <SlidersHorizontal size={16} className="shrink-0 text-dim" />
              <span className="shrink-0">Display</span>
              <span className="ml-auto truncate text-[13px] text-dim">
                {project === null ? 'All projects' : project || NO_PROJECT}
              </span>
            </button>
          </div>

          <label className="relative mt-2 flex h-11 items-center">
            <Search size={16} className="pointer-events-none absolute left-3.5 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Highlight memories"
              className="rm-input h-11 pl-10 pr-[120px] text-[16px] [&::-webkit-search-cancel-button]:appearance-none"
              aria-label="Highlight memories"
              type="search"
              enterKeyHint="search"
            />
            {query && (
              <span className="absolute right-1 flex items-center gap-1">
                <span className="rm-mono text-[11px] uppercase tracking-[0.1em] text-faint" aria-live="polite">
                  {matchCount ?? 0} match{matchCount === 1 ? '' : 'es'}
                </span>
                <button type="button" onClick={() => setQuery('')} className="grid h-10 w-10 place-items-center text-dim hover:text-hi" aria-label="Clear search">
                  <X size={16} />
                </button>
              </span>
            )}
          </label>

          {chips.length > 0 && (
            <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 no-scrollbar" aria-label="Active display choices">
              {chips.map((c) => (
                <button key={c.key} type="button" className="rm-active-chip" onClick={c.clear} aria-label={`Remove ${c.label}`}>
                  {c.label}
                  <X size={14} />
                </button>
              ))}
            </div>
          )}
        </header>
      )}

      {/* the visualization: everything left between the controls and the bottom bar */}
      <div ref={canvasBoxRef} className="relative min-h-0 flex-1 overflow-hidden border-y border-[rgba(205,215,220,0.06)]">
        {canvas}
        {!replay && memories.length > 0 && (
          <>
            <div className="pointer-events-none absolute bottom-3 left-4 right-[72px] z-10">
              <Legend lens={lens} archived={0} view={view} compact />
            </div>
            <div className="rm-touch-stack absolute bottom-3 right-3 z-10">
              <button type="button" className="rm-touch-btn" onClick={() => fieldRef.current?.zoomBy(1.4)} aria-label="Zoom in">
                <Plus size={18} />
              </button>
              <button type="button" className="rm-touch-btn" onClick={() => fieldRef.current?.zoomBy(1 / 1.4)} aria-label="Zoom out">
                <Minus size={18} />
              </button>
              <button type="button" className="rm-touch-btn" onClick={fitAll} aria-label="Fit the whole map">
                <Maximize2 size={16} />
              </button>
            </div>
          </>
        )}
      </div>

      <footer className="relative z-10 shrink-0">
        {replay ? (
          <FieldTimeline memories={memories} playhead={playhead} onPlayhead={setPlayhead} variant="panel" autoPlay onDone={() => setReplay(false)} className="rounded-b-none border-x-0 border-b-0" />
        ) : (
          <div className="flex items-center gap-3 px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5">
            <button type="button" onClick={() => setReplay(true)} className="rm-btn h-11 shrink-0 gap-2 px-4 text-[15px]" disabled={memories.length === 0}>
              <Play size={15} fill="currentColor" className="text-red" /> Replay growth
            </button>
            <p className="min-w-0 text-[13px] leading-snug text-faint">Tap a {unit} to read it.</p>
          </div>
        )}
      </footer>

      {selected && <MemoryReader key="reader" memory={selected} onClose={() => select(null)} onOpenMemory={onOpen} onLibrary={() => onLibrary(selected.id)} />}

      <ActionSheet
        open={sheet === 'display'}
        onClose={() => setSheet(null)}
        title="Display"
        footer={
          <button type="button" className="rm-btn rm-btn-primary h-12 justify-center text-[15px] text-[#131A20]" onClick={() => setSheet(null)}>
            Done
          </button>
        }
      >
        <SheetSection title="Colour by">
          <SheetOption selected={lens === 'state'} onSelect={() => setLens('state')} title="Strength" hint={`${view === 'cortex' ? 'Brighter' : 'Taller and brighter'} is stronger. Red was recalled, added or changed in the last few hours.`} />
          <SheetOption selected={lens === 'type'} onSelect={() => setLens('type')} title="Type" hint="One colour per kind: lesson, preference, fact, pattern and more." />
        </SheetSection>
        {(projects.length > 1 || project !== null) && (
          <SheetSection title="Project">
            {[{ name: null, count: projects.reduce((n, p) => n + p.count, 0) }, ...projects].map((p) => (
              <SheetOption
                key={p.name ?? 'all'}
                selected={project === p.name}
                onSelect={() => {
                  showProject(p.name);
                  setSheet(null);
                }}
                title={p.name === null ? 'All projects' : p.name || NO_PROJECT}
                right={<span className="rm-mono text-[12px] text-faint">{p.count.toLocaleString()}</span>}
              />
            ))}
          </SheetSection>
        )}
      </ActionSheet>

      <ActionSheet open={sheet === 'help'} onClose={() => setSheet(null)} title="How the map works">
        <div className="flex flex-col gap-5 text-[15px] leading-[1.6] text-steel">
          <p>
            {view === 'cortex'
              ? 'Each neuron is one thing your agents remember, wired to the memories it is linked to.'
              : 'Each column is one thing your agents remember. Taller is stronger.'}{' '}
            {groupedBy === 'project'
              ? `Memories from the same project sit together, labelled with the project's name. Pick one project in Display to see only its memories, grouped by kind.`
              : 'Memories of the same kind sit together, labelled with the kind.'}{' '}
            What nobody uses gets weaker and is archived in the end. Your preferences stay until you change them.
          </p>
          <section>
            <h3 className="rm-label mb-3">Colours</h3>
            <Legend lens={lens} archived={stats.archived} view={view} stacked />
            <p className="mt-3 text-[13px] text-dim">Switch between strength and type colours in Display.</p>
          </section>
          <section>
            <h3 className="rm-label mb-3">Touch</h3>
            <ul className="flex flex-col gap-2.5 text-[14.5px]">
              <li><b className="font-medium text-hi">Drag</b> to {view === 'cortex' ? 'turn the cortex' : 'move around'}.</li>
              <li><b className="font-medium text-hi">Pinch</b> or use + and − to zoom.</li>
              <li><b className="font-medium text-hi">Tap a {unit}</b> to preview it. Swipe the preview up to read it, down to close it.</li>
              <li><b className="font-medium text-hi">Fit the whole map</b> (the square button) brings everything on it back into view.</li>
              <li><b className="font-medium text-hi">Replay growth</b> plays back how the memory built up, day by day.</li>
            </ul>
          </section>
        </div>
      </ActionSheet>
    </div>
  );
}
