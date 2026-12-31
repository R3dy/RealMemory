import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ArrowUpRight, CircleHelp, Maximize2, Minus, Play, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import PageHero from '@/components/stage/PageHero';
import type { WorldData } from '@/components/stage/types';
import { ActionSheet, SheetOption, SheetSection } from '@/components/mobile/ActionSheet';
import MemoryReader, { readerPeekHeight } from '@/components/mobile/MemoryReader';
import MemoryDossier from '@/components/memory/MemoryDossier';
import { FilterMenu } from '@/components/memory/LibraryParts';
import Growth from '@/components/tissue/Growth';
import Tissue, { type TissueHandle } from '@/components/tissue/Tissue';
import type { TissueLens } from '@/components/tissue/tissue-scene';
import { Cell } from '@/components/viz/Cell';
import { Count, Fill } from '@/components/viz/Gauge';
import { useHeight } from '@/components/viz/motion';
import { describeActivity, whoDid } from '@/lib/activity';
import { getMemory, type Memory, type MemoryType } from '@/lib/data';
import { describeEvent, useLiveFeed, useLivePings } from '@/lib/live-events';
import { mapScope } from '@/lib/map-groups';
import { SYSTEM_COPY, SYSTEM_ORDER } from '@/studio/systems';
import { TONE_COLOR } from '@/lib/tones';
import { RECENT_HOURS, RECENT_LABEL, STRENGTH_LABEL, TYPE_COLOR, TYPE_LABEL, TYPE_ORDER, daysUntilArchive, headlineOf, isRecent, relativeTime, strengthOf } from '@/lib/memory-model';
import { NO_PROJECT, projectLabel } from '@/lib/projects';
import { useUiStore } from '@/lib/ui-store';
import { useActivity, useActivityPings } from '@/lib/use-activity';
import { useBrainStream } from '@/lib/use-brain-stream';
import { useMemories } from '@/lib/use-memories';
import { ButtonLink, Button, Segmented } from '@/studio/kit';
import './map.css';

const LENSES: { value: TissueLens; label: string }[] = [
  { value: 'state', label: 'Recent' },
  { value: 'type', label: 'Kind' },
];
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * MAP: every memory is a cell in living tissue, one colony per project. Its
 * colour is its kind, its light its strength, and a recall lights up what the
 * agent just got. Picking a project opens it up into its kinds of
 * memory. `?project=` holds the choice (empty for "No project"), `?m=` the
 * memory that is open.
 */
export default function Home() {
  const all = useMemories();
  const { reducedMotion } = useUiStore();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const project = params.get('project');
  const selectedId = params.get('m');
  const { memories, edges, projects, groupOf, groupedBy } = useMemo(() => mapScope(all, project), [all, project]);
  const against = useMemo(() => edges.some((e) => e.type === 'contradicts'), [edges]);
  const selected = selectedId ? getMemory(selectedId) : undefined;

  const phone = useMedia('(max-width: 900px)');
  const wide = useMedia('(min-width: 1180px)');
  const tissue = useRef<TissueHandle>(null);
  const stage = useRef<HTMLDivElement>(null);

  const [lens, setLens] = useState<TissueLens>('state');
  const [query, setQuery] = useState('');
  const [playhead, setPlayhead] = useState<number | null>(null);
  const [replay, setReplay] = useState(false);
  const [sheet, setSheet] = useState<'display' | 'help' | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return new Set(memories.filter((m) => `${m.content} ${m.tags.join(' ')} ${projectLabel(m)} ${m.domain ?? ''}`.toLowerCase().includes(needle)).map((m) => m.id));
  }, [memories, query]);

  // What lights up: recalls and saves by any connected agent, plus the OpenCode
  // plugin's own event stream (or the labelled replay on demo data).
  const activity = useActivity();
  const activityPings = useActivityPings(activity.data?.items);
  const live = useLiveFeed(useBrainStream());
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
      then: playhead === null ? active.length : active.filter((m) => Date.parse(m.createdAt) <= playhead).length,
      weak: active.filter((m) => strengthOf(m) === 'weak').length,
      recent: active.filter((m) => isRecent(m, now)).length,
      archived: memories.length - active.length,
    };
  }, [memories, now, playhead]);

  const kinds = useMemo(() => new Set(memories.map((m) => m.type)), [memories]);

  const select = useCallback(
    (id: string | null) => {
      if (!id && !params.get('m')) return;
      const next = new URLSearchParams(params);
      if (id) next.set('m', id);
      else next.delete('m');
      const opened = (location.state as { rmSheet?: boolean } | null)?.rmSheet;
      if (phone && !id && opened) {
        // the reader was opened as its own history entry: Back closes it
        navigate(-1);
        return;
      }
      if (phone && id && !params.get('m')) {
        // opening the reader on a phone adds a history entry, so the
        // browser's Back gesture closes it instead of leaving the map
        setParams(next, { state: { rmSheet: true } });
        return;
      }
      setParams(next, { replace: true, state: location.state });
    },
    [params, setParams, phone, location.state, navigate],
  );

  /** Pixels of the map the reader's preview hides, so a memory can sit above it. */
  const cover = useCallback(() => {
    const box = stage.current?.getBoundingClientRect();
    return box && phone ? Math.max(0, box.bottom - (window.innerHeight - readerPeekHeight())) : 0;
  }, [phone]);
  const open = useCallback(
    (id: string) => {
      select(id);
      tissue.current?.focusMemory(id, cover());
    },
    [select, cover],
  );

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
  // another project is another set of memories: bring all of it into view
  const shownProject = useRef(project);
  useEffect(() => {
    if (shownProject.current === project) return;
    shownProject.current = project;
    tissue.current?.fit();
  }, [project]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape in an open sheet or menu closes that, and leaves the map as it is
      if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest('input, dialog, [role="menu"]')) select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [select]);

  // /atlas?m=… opens on that memory
  useEffect(() => {
    if (!selectedId) return;
    const t = setTimeout(() => tissue.current?.focusMemory(selectedId, cover()), 900);
    return () => clearTimeout(t);
    // Only when the page opens or the layout changes: later choices bring their own move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);

  /** Beside the map: always on a wide screen, on a smaller one only with a memory open. */
  const beside = !phone && (wide || selected !== undefined);
  const [head, headHeight] = useHeight<HTMLElement>();
  const [foot, footHeight] = useHeight<HTMLDivElement>();
  const insets = useMemo(
    () =>
      phone
        ? replay
          ? { top: 96, right: 12, bottom: 232, left: 12 }
          : { top: 112, right: 10, bottom: 92, left: 10 }
        : { top: Math.max(178, headHeight + 24), right: beside ? 440 : 24, bottom: Math.max(146, footHeight + 32), left: 24 },
    [phone, beside, replay, headHeight, footHeight],
  );

  const onSelect = useCallback(
    (id: string | null) => {
      if (id && id !== selectedId) open(id);
      else select(null);
    },
    [open, select, selectedId],
  );
  const onHover = useCallback((id: string | null, at: { x: number; y: number } | null) => setHover(id && at ? { id, ...at } : null), []);
  const pointed = hover && hover.id !== selectedId ? getMemory(hover.id) : undefined;

  if (memories.length === 0)
    return project === null || all.memories.length === 0 ? (
      <PageHero size="tall" piece="world" data={DUST} title="No memories yet" note="Once an agent works here, everything it learns shows up as a cell on this map." actions={<ButtonLink to="/connect" variant="primary">Connect an agent</ButtonLink>} />
    ) : (
      <PageHero size="tall" title={`Nothing saved ${project ? `in ${project}` : 'outside a project'}`} piece="world" data={DUST} actions={<Button onClick={() => showProject(null)}>Show all projects</Button>} />
    );

  const map = (
    <Tissue
      ref={tissue}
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
      onColony={groupedBy === 'project' ? (name) => showProject(name === NO_PROJECT ? '' : name) : undefined}
    />
  );
  const zoom = (
    <div className="mp-zoom" data-map-chrome>
      <button type="button" onClick={() => tissue.current?.zoomBy(1.5)} aria-label="Zoom in">
        <Plus />
      </button>
      <button type="button" onClick={() => tissue.current?.zoomBy(1 / 1.5)} aria-label="Zoom out">
        <Minus />
      </button>
      <button type="button" onClick={() => tissue.current?.fit()} aria-label="Show the whole map" title="Show the whole map">
        <Maximize2 />
      </button>
    </div>
  );
  const search = (
    <label className="mp-ask">
      <Search aria-hidden />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find on the map" aria-label="Find on the map" type="search" enterKeyHint="search" />
      {query && (
        <>
          <span aria-live="polite">{plural(matches?.size ?? 0, 'match', 'matches')}</span>
          <button type="button" onClick={() => setQuery('')} aria-label="Clear">
            <X />
          </button>
        </>
      )}
    </label>
  );
  const where = project === null ? 'All projects' : project || NO_PROJECT;
  const heading = (
    <h1 data-map-chrome>
      <strong>{playhead === null ? <Count value={stats.then} /> : <span className="vz-count">{stats.then.toLocaleString()}</span>}</strong>
      <span>{playhead !== null ? (stats.then === 1 ? 'memory by then' : 'memories by then') : project === null ? (stats.active === 1 ? 'memory' : 'memories') : `in ${project || 'no project'}`}</span>
    </h1>
  );

  if (phone)
    return (
      <div className="mp is-phone" ref={stage}>
        {map}
        <header className="mp-head">
          {heading}
          {!replay && (
            <>
              {lens === 'type' ? (
                <Legend lens="type" kinds={kinds} />
              ) : (
                <p data-map-chrome>
                  <em>{stats.recent.toLocaleString()} recent</em>, {stats.weak.toLocaleString()} weak
                </p>
              )}
              <button type="button" className="pg-round" onClick={() => setSheet('help')} aria-label="How the map works" aria-haspopup="dialog">
                <CircleHelp />
              </button>
            </>
          )}
        </header>

        {replay ? (
          <div className="mp-dock is-replay" data-map-chrome>
            <Growth
              memories={memories}
              playhead={playhead}
              onPlayhead={setPlayhead}
              autoPlay
              onDone={() => {
                setReplay(false);
                setPlayhead(null);
              }}
            />
          </div>
        ) : (
          <>
            {zoom}
            {project !== null && (
              <div className="mp-chips" data-map-chrome="children">
                <button type="button" onClick={() => showProject(null)} aria-label={`Stop showing only ${where}`}>
                  {where} <X />
                </button>
              </div>
            )}
            <div className="mp-dock" data-map-chrome>
              {search}
              <button type="button" className="pg-round" onClick={() => setSheet('display')} aria-label={`Display, showing ${where}`} aria-haspopup="dialog">
                <SlidersHorizontal />
              </button>
              <button
                type="button"
                className="pg-round is-red"
                aria-label="Replay how the memory grew"
                onClick={() => {
                  select(null);
                  setQuery('');
                  setReplay(true);
                  tissue.current?.fit();
                }}
              >
                <Play fill="currentColor" />
              </button>
            </div>
          </>
        )}

        {selected && !replay && <MemoryReader key="reader" memory={selected} onClose={() => select(null)} onOpenMemory={open} onLibrary={() => navigate(`/memories/${selected.id}`)} />}

        <ActionSheet
          open={sheet === 'display'}
          onClose={() => setSheet(null)}
          title="Display"
          footer={
            <Button variant="primary" size="lg" onClick={() => setSheet(null)}>
              Done
            </Button>
          }
        >
          <SheetSection title="Colour by">
            <SheetOption selected={lens === 'state'} onSelect={() => setLens('state')} title="Recent" hint={`Red was recalled, added or changed in the last ${RECENT_HOURS} hours. The rest show what sort of memory they are.`} />
            <SheetOption selected={lens === 'type'} onSelect={() => setLens('type')} title="Kind" hint="One colour each for lessons, preferences, facts and so on." />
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
                  right={<span className="mp-n">{p.count.toLocaleString()}</span>}
                />
              ))}
            </SheetSection>
          )}
        </ActionSheet>
        <ActionSheet open={sheet === 'help'} onClose={() => setSheet(null)} title="How the map works">
          <Help lens={lens} groupedBy={groupedBy} archived={stats.archived} kinds={kinds} against={against} />
        </ActionSheet>
      </div>
    );

  return (
    <div className={`mp${beside ? ' is-beside' : ''}`} ref={stage}>
      {map}
      <header className="mp-head" ref={head}>
        {heading}
        <p data-map-chrome>
          <em title={RECENT_LABEL}>{stats.recent.toLocaleString()}</em> recalled, added or changed in the last {RECENT_HOURS} hours. {stats.weak.toLocaleString()} weak.
        </p>
        <div className="mp-tools" data-map-chrome="children">
          {search}
          <Segmented name="lens" label="Colour by" value={lens} onChange={setLens} options={LENSES} />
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
      </header>

      {ticker && (
        <Link to="/live" className="mp-tick" data-map-chrome>
          <i className={pings.size > 0 ? 'is-on' : ''} />
          <span>{ticker.text}</span>
          <small>{relativeTime(ticker.at)}</small>
          {live.isReplay && <small>demo</small>}
        </Link>
      )}

      {pointed && hover && (
        <div className="mp-hover" style={{ left: Math.min(hover.x + 20, window.innerWidth - 560), top: Math.max(8, hover.y - 34) }}>
          <Cell type={pointed.type} strength={pointed.weight} red={isRecent(pointed, now)} off={pointed.status === 'archived'} size={34} />
          <div>
            <strong>{headlineOf(pointed)}</strong>
            <small>
              {projectLabel(pointed)} · {TYPE_LABEL[pointed.type]} · {STRENGTH_LABEL[strengthOf(pointed)]}, {Math.round(pointed.weight * 100)}%
            </small>
          </div>
        </div>
      )}

      {zoom}
      <div className="mp-foot" ref={foot} data-map-chrome="children">
        <Legend lens={lens} archived={stats.archived} kinds={kinds} against={against} />
        <Growth memories={memories} playhead={playhead} onPlayhead={setPlayhead} />
      </div>

      {beside && (
        <aside className="mp-side" data-map-chrome>
          {selected ? (
            <>
              <div className="mp-bar">
                <button type="button" className="pg-link" onClick={() => navigate(`/memories/${selected.id}`)}>
                  Open in Memories <ArrowUpRight />
                </button>
                <button type="button" className="pg-round" onClick={() => select(null)} aria-label="Close">
                  <X />
                </button>
              </div>
              <div className="mp-scroll" key={selected.id}>
                <MemoryDossier memory={selected} onOpenMemory={open} />
              </div>
            </>
          ) : (
            <Summary all={all.memories} memories={memories} project={project} onProject={showProject} onPick={open} />
          )}
        </aside>
      )}
    </div>
  );
}

/** Beside the map: every project to switch to, then what stands out among the memories on it. */
function Summary({ all, memories, project, onProject, onPick }: { all: Memory[]; memories: Memory[]; project: string | null; onProject: (p: string | null) => void; onPick: (id: string) => void }) {
  const [now] = useState(() => Date.now());
  const projects = useMemo(() => {
    const map = new Map<string, { n: number; recent: number }>();
    for (const m of all) {
      const e = map.get(m.project ?? '') ?? { n: 0, recent: 0 };
      if (m.status === 'active') {
        e.n++;
        if (isRecent(m, now)) e.recent++;
      }
      map.set(m.project ?? '', e);
    }
    // the same order as every other project list: biggest first, "No project" last
    return [...map.entries()].sort((a, b) => Number(!a[0]) - Number(!b[0]) || b[1].n - a[1].n || a[0].localeCompare(b[0]));
  }, [all, now]);
  const most = Math.max(1, ...projects.map(([, v]) => v.n));

  const active = useMemo(() => memories.filter((m) => m.status === 'active'), [memories]);
  const last = useMemo(() => [...active].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4), [active]);
  const leaving = useMemo(
    () =>
      active
        .map((m) => ({ m, d: daysUntilArchive(m) ?? Infinity }))
        .filter((x) => x.d < Infinity)
        .sort((a, b) => a.d - b.d)
        .slice(0, 4),
    [active],
  );
  const kinds = useMemo(() => TYPE_ORDER.map((t) => ({ t, n: active.filter((m) => m.type === t).length })).filter((k) => k.n > 0), [active]);

  const row = (m: Memory, end: string) => (
    <li key={m.id}>
      <button type="button" className="pg-row" onClick={() => onPick(m.id)}>
        <Cell type={m.type} strength={m.weight} red={isRecent(m, now)} />
        <span className="pg-clamp">{headlineOf(m)}</span>
        <span className="pg-end">{end}</span>
      </button>
    </li>
  );

  return (
    <div className="mp-scroll pg-enter">
      <section>
        <h2>
          Projects
          {project !== null && (
            <button type="button" className="pg-link" onClick={() => onProject(null)}>
              Show all
            </button>
          )}
        </h2>
        <ul className="mp-projects">
          {projects.map(([p, v]) => (
            <li key={p}>
              <button type="button" aria-pressed={project === p} onClick={() => onProject(project === p ? null : p)}>
                <span>{p || NO_PROJECT}</span>
                {v.recent > 0 && <em title={RECENT_LABEL}>{v.recent} recent</em>}
                <b>{v.n.toLocaleString()}</b>
                <Fill share={v.n / most} red={project === p} />
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Used last</h2>
        <ul className="pg-list">{last.map((m) => row(m, relativeTime(m.updatedAt)))}</ul>
      </section>
      {leaving.length > 0 && (
        <section>
          <h2>Archived first, if nobody uses them</h2>
          <ul className="pg-list">{leaving.map(({ m, d }) => row(m, d === 0 ? 'now' : `${Math.round(d)}d`))}</ul>
        </section>
      )}
      <section>
        <h2>Kinds of memory</h2>
        <ul className="mp-kinds">
          {kinds.map(({ t, n }) => (
            <li key={t}>
              <i style={{ background: TYPE_COLOR[t] }} />
              <span>{TYPE_LABEL[t]}</span>
              <b>{n.toLocaleString()}</b>
              <Fill share={n / active.length} color={TYPE_COLOR[t]} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Legend({ lens, archived = 0, kinds, against, tall }: { lens: TissueLens; archived?: number; kinds: Set<MemoryType>; /** Some links say that one memory corrects another. */ against?: boolean; tall?: boolean }) {
  const marks: [string, string][] =
    lens === 'state'
      ? [
          ['#fa2f4c', RECENT_LABEL],
          ...TONE_COLOR.map((c, i): [string, string] => [c, SYSTEM_COPY[SYSTEM_ORDER[i]].small]),
        ]
      : TYPE_ORDER.filter((t) => kinds.has(t)).map((t) => [TYPE_COLOR[t], TYPE_LABEL[t]]);
  return (
    <ul className={`mp-legend${tall ? ' is-tall' : ''}`} data-map-chrome>
      {marks.map(([c, label]) => (
        <li key={label}>
          <i style={{ background: c, boxShadow: `0 0 10px ${c}aa` }} />
          {label}
        </li>
      ))}
      {([['#e6dfd6', 'Link'], ...(against ? [['#fa2f4c', 'Correction']] : [])] as const).map(([c, label]) => (
        <li key={label}>
          <svg width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
            <path d="M1 7Q10-3 19 7" fill="none" stroke={c} strokeWidth="1.4" />
          </svg>
          {label}
        </li>
      ))}
      {archived > 0 && (
        <li>
          <i style={{ background: '#46525e' }} />
          {archived.toLocaleString()} archived
        </li>
      )}
    </ul>
  );
}

function Help({ lens, groupedBy, archived, kinds, against }: { lens: TissueLens; groupedBy: 'project' | 'kind'; archived: number; kinds: Set<MemoryType>; against: boolean }) {
  return (
    <div className="mp-help">
      <p>
        Every cell is one memory. {groupedBy === 'project' ? 'Memories of one project live together. Tap its name to open it up into kinds of memory.' : 'Memories of one kind live together. Tap the name to fly there.'} The strongest sit in the middle.
      </p>
      <p>The brighter a cell, the stronger the memory. When an agent recalls something while you watch, a red wave leaves those cells.</p>
      <h3>Colours</h3>
      <Legend lens={lens} archived={archived} kinds={kinds} against={against} tall />
      <h3>Moving around</h3>
      <ul>
        <li>
          <b>Drag</b> to move, <b>pinch</b> to zoom. Close up, the cells show what they say.
        </li>
        <li>
          <b>Tap a cell</b> to read it. Swipe the sheet up for all of it, down to close it.
        </li>
        <li>
          <b>The red button</b> replays how the memory grew.
        </li>
      </ul>
    </div>
  );
}

/** A place with nothing in it yet. */
const DUST: WorldData = { id: '', lights: [], ringed: false, formed: 0, moons: 0 };

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const read = () => setOn(m.matches);
    read();
    m.addEventListener('change', read);
    return () => m.removeEventListener('change', read);
  }, [query]);
  return on;
}
