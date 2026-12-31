import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { BrainHandle, Region } from '@/components/brain/BrainView';
import { webglAvailable } from '@/components/cortex/webgl';
import { whoDid, type ActivityItem } from '@/lib/activity';
import { getDataSourceInfo, getMemory, initDataSource, isBooting, type Memory } from '@/lib/data';
import { useLiveFeed } from '@/lib/live-events';
import { TYPE_LABEL } from '@/lib/memory-model';
import { timeSteps } from '@/lib/memory-timeline';
import { countProjects, projectLabel } from '@/lib/projects';
import { useUiStore } from '@/lib/ui-store';
import { useActivity } from '@/lib/use-activity';
import { useMemories } from '@/lib/use-memories';
import Icon from './Icon';
import MemoryDialog from './MemoryDialog';
import TraceDialog from './TraceDialog';
import { canCommand, command, useStudio, type EvalRun, type InspectRecord, type Knowledge, type RecallTrace, type SystemInfo } from './api';
import { DEMO_EVAL, demoRules } from './demo';
import { ago } from './service-api';
import { SYSTEM_COPY, SYSTEM_ORDER, SYSTEM_TYPES, fmtDate, fmtPct, splitContent, type SystemKey } from './systems';
import { SHARED, useProjectChoice } from './use-project-choice';
import './overview.css';

const BrainView = lazy(() => import('@/components/brain/BrainView'));

/** What agents get by default, so a question asked here returns the same number. */
const RECALL_LIMIT = 6;
const INTRO_MS = 2600;
const PLAY_MS = 7000;

/** A recall on screen: the last one an agent made, or the one just asked here. */
interface Recall {
  key: string;
  who: string;
  query: string | null;
  at: string;
  ids: string[];
  /** Set when it was asked here. */
  trace?: RecallTrace;
}

/**
 * OVERVIEW: the brain, with every stored memory as a light in it. The last
 * recall an agent made is lit in red and new ones light up as they happen.
 * Asking a question runs the real recall and shows it travel. Everything on
 * screen is counted from the store; only the anatomy is an illustration.
 */
export default function BrainStudio() {
  const [params, setParams] = useSearchParams();
  const { memories, edges } = useMemories();
  const { reducedMotion } = useUiStore();
  const wanted = params.get('system') as SystemKey;
  const region = SYSTEM_ORDER.includes(wanted) ? wanted : null;
  const brain = useRef<BrainHandle>(null);
  const [drawn, setDrawn] = useState(() => webglAvailable());
  const [ready, setReady] = useState(false);
  const [turned, setTurned] = useState(false);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [why, setWhy] = useState(false);

  const systems = useStudio<{ systems: SystemInfo[] }>('/api/systems', { pollMs: 10_000 });
  const live = systems.live;
  const active = useMemo(() => memories.filter((m) => m.status === 'active'), [memories]);

  // ---- the recall on screen ---------------------------------------------------
  const last = useLastRecall(systems.data?.systems.find((s) => s.key === 'working'));
  const [asked, setAsked] = useState<Recall | null>(null);
  const recall = asked ?? last.recall;
  // The first recall appears with its result. Later ones happen while you watch, so show them happen, once.
  const [arrived, setArrived] = useState<string[]>([]);
  const started = useRef<string | null>(null);
  const over = !recall || arrived.includes(recall.key) || (!arrived.length && !recall.trace);
  const travelling = drawn && !over;
  // By value: every refresh brings a new object for the same recall, which must not start the wait again.
  const recallKey = recall?.key;
  const recallIds = recall?.ids.join(' ') ?? '';
  const isQuestion = !!recall?.trace;
  const loaded = memories.length > 0;
  useEffect(() => {
    if (!ready || !loaded || !recallKey || started.current === recallKey) return;
    const intro = started.current === null && !isQuestion && !reducedMotion;
    const t = window.setTimeout(
      () => {
        started.current = recallKey;
        const ms = brain.current?.showRecall(recallIds.split(' '), over) ?? 0;
        window.setTimeout(() => setArrived((was) => (was.includes(recallKey) ? was : [...was, recallKey])), over ? 0 : ms);
      },
      intro ? INTRO_MS + 200 : 0,
    );
    return () => window.clearTimeout(t);
  }, [ready, recallKey, recallIds, isQuestion, over, loaded, reducedMotion]);
  /** Put the question away. What an agent asked meanwhile is over by now. */
  const done = () => {
    const back = last.recall?.key;
    if (back) setArrived((was) => (was.includes(back) ? was : [...was, back]));
    setAsked(null);
  };
  useEffect(() => {
    if (last.touched.length) brain.current?.flash(last.touched);
  }, [last.touched]);

  // ---- the memory on screen -----------------------------------------------------
  const inRegion = useMemo<Memory[]>(() => {
    if (!region) return [];
    if (region === 'working') return (recall?.ids ?? []).map((id) => getMemory(id)).filter((m): m is Memory => !!m);
    return active.filter((m) => SYSTEM_TYPES[region].includes(m.type)).sort((a, b) => b.weight - a.weight);
  }, [active, region, recall]);
  const linked = params.get('m');
  const linkedAt = linked && !touched ? inRegion.findIndex((m) => m.id === linked) : -1;
  const index = linkedAt >= 0 ? linkedAt : Math.min(step, Math.max(0, inRegion.length - 1));
  const current = inRegion[index];

  const open = useCallback(
    (key: SystemKey | null, at = 0) => {
      const next = new URLSearchParams(window.location.search);
      next.delete('m');
      if (key) next.set('system', key);
      else next.delete('system');
      setParams(next, { replace: true });
      setStep(at);
      setTouched(false);
      setTurned(false);
    },
    [setParams],
  );
  const go = (by: number) => {
    setStep((index + by + inRegion.length) % inRegion.length);
    setTouched(true);
  };
  const pick = (id: string | null) => {
    const m = id ? getMemory(id) : undefined;
    if (!m) return;
    if (recall?.ids.includes(m.id)) open('working', recall.ids.indexOf(m.id));
    else if (m.status === 'archived') return setInspectId(m.id);
    else {
      const key = SYSTEM_ORDER.find((k) => k !== 'working' && SYSTEM_TYPES[k].includes(m.type)) ?? 'episodic';
      const list = active.filter((x) => SYSTEM_TYPES[key as Exclude<SystemKey, 'working'>].includes(x.type)).sort((a, b) => b.weight - a.weight);
      open(key, list.findIndex((x) => x.id === m.id));
    }
    setTouched(true);
  };

  // ---- time ---------------------------------------------------------------------
  const steps = useMemo(() => timeSteps(memories), [memories]);
  const [at, setAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const from = performance.now();
    let raf = requestAnimationFrame(function run(t) {
      const i = Math.floor(((t - from) / PLAY_MS) * steps.length);
      if (i >= steps.length - 1) {
        setAt(null);
        setPlaying(false);
        return;
      }
      setAt(i);
      raf = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, steps.length]);
  const then = at === null ? null : steps[at];

  // ---- layout: the brain fits into what the panels leave free -----------------------
  const stage = useRef<HTMLDivElement>(null);
  const insets = useInsets(stage);

  const count = useCountUp(active.length, ready || !drawn, reducedMotion || !drawn);
  const empty = !memories.length && !isBooting();
  const regions = useMemo<Region[]>(
    () =>
      SYSTEM_ORDER.map((key) => ({
        key,
        label: key === 'working' && recall?.trace ? 'Your question' : SHORT[key],
        note: key === 'working' ? (recall ? plural(recall.ids.length, 'memory', 'memories') : 'None yet') : `${active.filter((m) => SYSTEM_TYPES[key].includes(m.type)).length.toLocaleString()} · ${SYSTEM_COPY[key].small}`,
      })),
    [active, recall],
  );

  return (
    <section className="ov" aria-labelledby="ov-heading">
      <div className={`ov-stage${region ? ' has-region' : ''}${ready ? ' is-ready' : ''}`} ref={stage} style={{ '--ov-low': `${insets.bottom - 42}px` } as React.CSSProperties}>
        {drawn ? (
          <Suspense fallback={null}>
            <BrainView
              ref={brain}
              memories={memories}
              regions={regions}
              region={region}
              focusId={region && current && (region !== 'working' || touched) ? current.id : null}
              until={then?.end ?? null}
              insets={insets}
              still={reducedMotion}
              onRegion={(k) => open(region === k ? null : k)}
              onPick={pick}
              onTurned={() => setTurned(true)}
              onReady={() => setReady(true)}
              onFailed={() => setDrawn(false)}
            />
          </Suspense>
        ) : (
          <FlatBrain regions={regions} region={region} onRegion={(k) => open(region === k ? null : k)} />
        )}

        <header className="ov-count" data-inset="top">
          <h1 id="ov-heading">
            <strong>{(then ? then.total : region ? inRegion.length : count).toLocaleString()}</strong>
            <span>{then ? <>saved by <br />{fmtMoment(then.end)}</> : region ? COUNTED[region] : active.length === 1 ? 'memory' : 'memories'}</span>
          </h1>
          {isBooting() && !memories.length ? <p>Loading…</p> : null}
        </header>

        {turned && !region && (
          <button
            type="button"
            className="ov-reset"
            aria-label="Reset view"
            title="Reset view"
            onClick={() => {
              brain.current?.rest();
              setTurned(false);
            }}
          >
            <Icon name="rotate" />
          </button>
        )}

        <div className="ov-dock" data-inset="dock">
          {empty ? (
            <div className="ov-card ov-empty">
              <h2>No memories yet</h2>
              <p>They light up here as your agents save them.</p>
              <Link className="ov-go" to="/connect">
                Connect an agent
              </Link>
            </div>
          ) : region ? (
            <MemoryCard
              region={region}
              recall={region === 'working' ? recall : null}
              memory={current}
              index={index}
              total={inRegion.length}
              live={live}
              onStep={go}
              onOpen={() => current && setInspectId(current.id)}
              onWhy={() => setWhy(true)}
              onClose={() => open(null)}
            />
          ) : recall ? (
            <RecallCard key={recall.key} recall={recall} travelling={travelling} onShow={(i) => (open('working', i), setTouched(true))} onWhy={() => setWhy(true)} onDone={asked ? done : undefined} />
          ) : null}
          {canCommand() && !empty && (
            <Ask
              busy={travelling}
              onAsked={(t) => {
                open(null);
                setAsked({ key: t.createdAt, who: 'You', query: t.query, at: t.createdAt, ids: t.selected.map((s) => s.id), trace: t });
              }}
            />
          )}
        </div>

        {steps.length > 0 && (
          <div className="ov-time" data-inset="bottom">
            <button
              type="button"
              className="ov-play"
              aria-label={playing ? 'Pause' : 'Play how the memories built up'}
              onClick={() => {
                if (!playing) setAt(0);
                setPlaying((p) => !p);
              }}
            >
              <Icon name={playing ? 'pause' : 'play'} />
            </button>
            <div className="ov-track">
              <div className="ov-bars" aria-hidden="true">
                {steps.map((s, i) => (
                  <i key={i} className={at !== null && i > at ? 'later' : i === (at ?? steps.length - 1) ? 'here' : ''} style={{ height: `${s.saved ? 12 + 88 * Math.sqrt(s.saved / Math.max(...steps.map((x) => x.saved))) : 4}%` }} />
                ))}
              </div>
              <input
                type="range"
                min={0}
                max={steps.length - 1}
                value={at ?? steps.length - 1}
                aria-label="Show the memories saved up to a moment"
                aria-valuetext={then ? `${then.total} saved by ${fmtMoment(then.end)}` : 'Now'}
                onChange={(e) => {
                  setPlaying(false);
                  const v = Number(e.target.value);
                  setAt(v >= steps.length - 1 ? null : v);
                }}
              />
              <div className="ov-ends">
                <span>{fmtMoment(steps[0].end)}</span>
                <span>Now</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <Facts memories={memories} edges={edges} live={live} />

      <TraceDialog open={why} onClose={() => setWhy(false)} show={recall?.trace ?? null} />
      <MemoryDialog id={inspectId} onClose={() => setInspectId(null)} />
    </section>
  );
}

const SHORT: Record<SystemKey, string> = { episodic: 'Episodic', semantic: 'Semantic', procedural: 'Procedural', working: 'Last recall' };

/** What the big number counts while a kind is picked. */
const COUNTED: Record<SystemKey, string> = { episodic: 'episodic', semantic: 'semantic', procedural: 'procedural', working: 'came back' };

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function fmtMoment(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric' });
}

/** Without WebGL: the same page around a still picture. */
function FlatBrain({ regions, region, onRegion }: { regions: Region[]; region: SystemKey | null; onRegion: (k: SystemKey) => void }) {
  return (
    <>
      <img className="ov-flat" src={`${import.meta.env.BASE_URL}studio/brain-anatomy-brand-v3.webp`} alt="" width={1536} height={1024} />
      {regions.map((r) => (
        <button key={r.key} type="button" className={`ov-region ov-region-${r.key}`} aria-pressed={region === r.key} onClick={() => onRegion(r.key)}>
          <span>{r.label}</span>
          <small>{r.note}</small>
        </button>
      ))}
    </>
  );
}

const NO_EVENTS: Parameters<typeof useLiveFeed>[0] = { events: [], badge: 'empty' };

/** The last recall any agent made, and which memories were just saved or changed while the page is open. */
function useLastRecall(working: SystemInfo | undefined): { recall: Recall | null; touched: string[] } {
  const activity = useActivity();
  const feed = useLiveFeed(NO_EVENTS);
  const items = activity.data?.items;
  const [touched, setTouched] = useState<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!items) return;
    const known = seen.current;
    seen.current = new Set(items.map((i) => i.id));
    const fresh = known ? items.filter((i) => !known.has(i.id) && i.kind !== 'recall') : [];
    if (!fresh.length) return;
    const ids = fresh.flatMap((i) => i.memoryIds);
    // A memory this page has not loaded yet: load it, then let it appear.
    const load = ids.some((id) => !getMemory(id)) ? initDataSource(getDataSourceInfo().baseUrl || undefined) : Promise.resolve();
    void load.then(() => setTouched(ids));
  }, [items]);

  const recall = useMemo<Recall | null>(() => {
    // Questions asked in this app are not an agent's. The time tells recalls apart: both lists have it.
    const a = items?.find((i: ActivityItem) => i.kind === 'recall' && i.actor !== 'ui' && i.memoryIds.length > 0);
    if (a && !(working?.at && working.ids?.length && working.at > a.at)) return { key: a.at, who: whoDid(a.actor), query: a.text, at: a.at, ids: a.memoryIds };
    if (working?.ids?.length && working.at) return { key: working.at, who: 'An agent', query: working.query ?? null, at: working.at, ids: working.ids };
    // Demo data: the labelled replay.
    if (!feed.isReplay) return null;
    const i = feed.events.map((e) => e.kind).lastIndexOf('wm.assembled');
    const ev = feed.events[i];
    const ask = feed.events.slice(0, i).reverse().find((e) => e.kind === 'perceive.intent');
    return ev ? { key: `demo-${ev.seq}`, who: 'Example agent', query: String(ask?.payload.textSnippet ?? ''), at: ev.recordedAt, ids: (ev.payload.delivered as string[]) ?? [] } : null;
  }, [items, working, feed.isReplay, feed.events]);
  return { recall, touched };
}

/** Counts up while the lights come on. */
function useCountUp(to: number, go: boolean, skip: boolean): number {
  const [n, setN] = useState(0);
  const done = useRef(false);
  useEffect(() => {
    if (!go || !to) return;
    if (skip || done.current) return;
    const from = performance.now();
    let raf = requestAnimationFrame(function run(t) {
      // The lights start a third of the way into the build-up.
      const k = Math.min(1, Math.max(0, ((t - from) / INTRO_MS - 0.32) / 0.62));
      setN(Math.round(to * k));
      if (k < 1) raf = requestAnimationFrame(run);
      else done.current = true;
    });
    return () => cancelAnimationFrame(raf);
  }, [to, go, skip]);
  return skip || done.current ? to : n;
}

/** How much of the stage the panels cover, so the brain can move into the rest. */
function useInsets(stage: React.RefObject<HTMLDivElement | null>) {
  const [insets, setInsets] = useState({ top: 60, right: 0, bottom: 200, left: 0 });
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const part = (k: string) => el.querySelector(`[data-inset="${k}"]`)?.getBoundingClientRect();
      const wide = box.width > 900;
      const dock = part('dock');
      const time = part('bottom');
      const style = getComputedStyle(el);
      const room = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
      const next = {
        top: Math.round(room('--ov-room-top')),
        right: Math.round((wide && dock ? box.right - dock.left : 0) + room('--ov-room-right')),
        left: Math.round(room('--ov-room-left')),
        bottom: Math.round((wide ? (time ? box.bottom - time.top : 0) : box.bottom - Math.min(dock?.height ? dock.top : box.bottom, time?.top ?? box.bottom)) + room('--ov-room-bottom')),
      };
      setInsets((was) => (Object.keys(next).every((k) => was[k as keyof typeof next] === next[k as keyof typeof next]) ? was : next));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const watch = () => el.querySelectorAll('[data-inset]').forEach((n) => ro.observe(n));
    watch();
    const mo = new MutationObserver(() => {
      watch();
      measure();
    });
    mo.observe(el, { childList: true });
    measure();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [stage]);
  return insets;
}

/** What was asked, by whom, and what came back. */
function RecallCard({ recall, travelling, onShow, onWhy, onDone }: { recall: Recall; travelling: boolean; onShow: (i: number) => void; onWhy: () => void; onDone?: () => void }) {
  const got = recall.ids.map((id) => getMemory(id)).filter((m): m is Memory => !!m);
  const mine = !!recall.trace;
  return (
    <div className={`ov-card ov-recall${mine ? ' is-mine' : ''}`}>
      <div className="ov-card-top">
        <span className="ov-live" />
        <span>{mine ? 'You asked' : `${recall.who} asked`}</span>
        {!mine && <span className="ov-dim">{ago(recall.at)}</span>}
        {onDone && (
          <button type="button" className="ov-x" aria-label="Clear this question" onClick={onDone}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {recall.query && <h2>{recall.query}</h2>}
      {travelling ? (
        <p className="ov-dim" aria-live="polite">
          {recall.trace ? `Searching ${plural(recall.trace.eligibleCount, 'memory', 'memories')}…` : 'Searching…'}
        </p>
      ) : got.length ? (
        <>
          <ol className="ov-picks" aria-label="Memories it got, best first">
            {got.map((m, i) => (
              <li key={m.id} style={{ animationDelay: `${i * 60}ms` }}>
                <button type="button" onClick={() => onShow(i)}>
                  <b>{i + 1}</b>
                  <span>{splitContent(m.content).head}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="ov-actions">
            <button type="button" className="ov-show" onClick={() => onShow(0)}>
              {plural(got.length, 'memory', 'memories')} came back
              <Icon name="chevron" />
            </button>
            {mine && (
              <button type="button" onClick={onWhy}>
                Why these?
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="ov-dim">{mine ? 'Nothing matched well enough.' : 'The memories it got have been deleted since.'}</p>
      )}
    </div>
  );
}

/** One memory, and the way to the next. */
function MemoryCard({
  region,
  recall,
  memory,
  index,
  total,
  live,
  onStep,
  onOpen,
  onWhy,
  onClose,
}: {
  region: SystemKey;
  recall: Recall | null;
  memory: Memory | undefined;
  index: number;
  total: number;
  live: boolean;
  onStep: (by: number) => void;
  onOpen: () => void;
  onWhy: () => void;
  onClose: () => void;
}) {
  const detail = useStudio<InspectRecord>(memory && live ? `/api/inspect/${memory.id}` : null);
  const rule = [...(detail.data?.knowledge ?? [])].filter((k) => RULE_NOTE[k.status]).sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active'))[0];
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const { head, rest: all } = memory ? splitContent(memory.content) : { head: '', rest: '' };
  // A heading cut mid-sentence goes on below instead of starting over.
  const rest = head.endsWith('…') && all.startsWith(head.slice(0, -1)) ? `…${all.slice(head.length - 1).trimStart()}` : all;
  return (
    <div
      className="ov-card ov-memory"
      onTouchStart={(e) => (swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s || total < 2) return;
        const dx = e.changedTouches[0].clientX - s.x;
        if (Math.abs(dx) > 44 && Math.abs(dx) > 1.6 * Math.abs(e.changedTouches[0].clientY - s.y)) onStep(dx < 0 ? 1 : -1);
      }}
    >
      <div className="ov-card-top">
        <strong>{recall?.trace ? 'Your question' : SHORT[region]}</strong>
        {total > 1 && (
          <div className="ov-stepper">
            <button type="button" aria-label="Previous memory" onClick={() => onStep(-1)}>
              <Icon name="chevron" />
            </button>
            <span>
              {(index + 1).toLocaleString()} <em>/</em> {total.toLocaleString()}
            </span>
            <button type="button" aria-label="Next memory" onClick={() => onStep(1)}>
              <Icon name="chevron" />
            </button>
          </div>
        )}
        <button type="button" className="ov-x" aria-label="Back to the whole brain" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <p className="ov-dim ov-about">{recall ? (recall.query ? `“${recall.query}”` : `Given to ${recall.who} ${ago(recall.at)}`) : `${SYSTEM_COPY[region].description} Strongest first.`}</p>
      {memory ? (
        <button type="button" className="ov-body" key={memory.id} onClick={onOpen} aria-label={`Open this memory: ${head}`}>
          <h2>{head}</h2>
          {rest && <p>{rest}</p>}
        </button>
      ) : (
        <p className="ov-body">{region === 'working' ? 'No agent has recalled anything yet.' : 'None yet.'}</p>
      )}
      {memory && (
        <div className="ov-meta">
          <span>{TYPE_LABEL[memory.type]}</span>
          <span>{projectLabel(memory)}</span>
          <span>Saved {fmtDate(memory.createdAt)}</span>
        </div>
      )}
      {rule && (
        <Link className="ov-rule" to={`/forge?k=${rule.id}`}>
          <Icon name="layers" />
          <span>
            <small>{RULE_NOTE[rule.status]}</small>
            {rule.title}
          </span>
        </Link>
      )}
      {memory && (
        <div className="ov-actions">
          <button type="button" className="ov-show" onClick={onOpen}>
            {canCommand() ? 'Open and manage' : 'Open'}
            <Icon name="chevron" />
          </button>
          {recall?.trace && (
            <button type="button" onClick={onWhy}>
              Why these?
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** What a rule's status means for the memory it was made from. */
const RULE_NOTE: Record<string, string> = {
  active: 'Part of a rule it believes',
  candidate: 'Part of a hunch',
  needs_review: 'Part of a rule in doubt',
};

/** Ask what an agent would ask. The same recall agents use, in the project you pick. */
function Ask({ busy, onAsked }: { busy: boolean; onAsked: (t: RecallTrace) => void }) {
  const [query, setQuery] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const project = useProjectChoice(true);
  const field = useRef<HTMLInputElement>(null);
  const run = async () => {
    if (!query.trim() || waiting) return;
    setWaiting(true);
    setError(null);
    try {
      onAsked(await command<RecallTrace>('trace', { query: query.trim(), projectId: project.projectId, limit: RECALL_LIMIT }));
      setQuery('');
      field.current?.blur();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWaiting(false);
    }
  };
  return (
    <form
      className="ov-ask"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <input ref={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ask what an agent would ask" aria-label="Question" enterKeyHint="search" autoComplete="off" />
      <button type="submit" aria-label="Ask" disabled={waiting || busy || project.loading || !query.trim()}>
        <Icon name="pulse" />
      </button>
      <div className="ov-ask-more">
        {project.known && (
          <label>
            As an agent in
            <select value={project.value} onChange={(e) => project.setValue(e.target.value)}>
              {project.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value={SHARED}>no project</option>
            </select>
          </label>
        )}
        <span>Counts as a use: what it finds gets stronger.</span>
      </div>
      {error && (
        <p className="ov-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** The other numbers, each a way to its page. */
function Facts({ memories, edges, live }: { memories: Memory[]; edges: ReturnType<typeof useMemories>['edges']; live: boolean }) {
  const knowledge = useStudio<{ knowledge: Knowledge[] }>('/api/knowledge');
  const setUp = useStudio<{ projects: unknown[] }>('/api/service/projects').data?.projects.length;
  const evals = useStudio<{ runs: EvalRun[] }>('/api/evals');
  const rules = live ? knowledge.data?.knowledge ?? [] : demoRules(memories, edges);
  const with_ = (s: string) => rules.filter((k) => k.status === s).length;
  const believed = with_('active');
  const doubt = with_('needs_review');
  const hunch = with_('candidate');
  const projects = countProjects(memories).filter((p) => p.name && p.count > 0).length;
  const archived = memories.filter((m) => m.status === 'archived').length;
  const summary = live ? evals.data?.runs.find((r) => r.status === 'completed' && r.summary)?.summary ?? null : DEMO_EVAL.summary;
  const scored = !!summary && summary.completedPairs > 0;
  return (
    <nav className="ov-facts" aria-label="More about this brain">
      <Link to="/forge">
        <strong>{believed}</strong>
        <span>{believed === 1 ? 'rule believed' : 'rules believed'}</span>
        <small>{[doubt && `${doubt} in doubt`, hunch && plural(hunch, 'hunch', 'hunches')].filter(Boolean).join(', ') || (believed ? 'None in doubt' : 'None formed yet')}</small>
      </Link>
      <Link to="/projects">
        <strong>{projects}</strong>
        <span>{projects === 1 ? 'project' : 'projects'}</span>
        <small>{setUp === undefined ? 'Named on memories' : `${setUp} set up here`}</small>
      </Link>
      <Link to="/memories">
        <strong>{archived.toLocaleString()}</strong>
        <span>archived</span>
        <small>{plural(edges.length, 'link', 'links')} between memories</small>
      </Link>
      <Link to="/lab">
        <strong>{scored ? `${fmtPct(summary.taskSuccess.on, summary.completedPairs)}%` : '—'}</strong>
        <span>{scored ? 'of tasks passed with memory' : 'evaluation'}</span>
        <small>{scored ? `${fmtPct(summary.taskSuccess.off, summary.completedPairs)}% without` : 'None yet'}</small>
      </Link>
    </nav>
  );
}
