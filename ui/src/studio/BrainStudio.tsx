import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { CortexHandle } from '@/components/cortex/CortexView';
import { webglAvailable } from '@/components/cortex/webgl';
import { getMemory, type Memory } from '@/lib/data';
import { countProjects, projectLabel } from '@/lib/projects';
import { useLiveFeed, useLivePings } from '@/lib/live-events';
import { useUiStore } from '@/lib/ui-store';
import { useBrainStream } from '@/lib/use-brain-stream';
import { useMemories } from '@/lib/use-memories';
import Icon from './Icon';
import MemoryDialog from './MemoryDialog';
import TraceDialog from './TraceDialog';
import { canCommand, useStudio, type EvalRun, type InspectRecord, type Knowledge, type RecallTrace, type SystemInfo } from './api';
import { SYSTEM_COPY, SYSTEM_ORDER, SYSTEM_TYPES, codeFor, fmtDate, fmtPct, splitContent, systemOf, type SystemKey } from './systems';
import { ago } from './service-api';
import { DEMO_EVAL, demoRules } from './demo';

const CortexView = lazy(() => import('@/components/cortex/CortexView'));
const NO_INSETS = { top: 70, right: 20, bottom: 60, left: 20 };

/**
 * BRAIN STUDIO: the approved anatomy view, bound to the real store. Regions
 * are the four memory systems; the inspector shows real memories in the
 * selected system; "Connectome" is the data-backed 3D cortex; the timeline
 * counts the stored memories per day, never interpolated.
 */
export default function BrainStudio() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { memories, edges } = useMemories();
  const { reducedMotion } = useUiStore();
  const region = (SYSTEM_ORDER.includes(params.get('system') as SystemKey) ? params.get('system') : 'episodic') as SystemKey;
  const [render, setRender] = useState<'anatomy' | 'connectome'>('anatomy');
  const [gl] = useState(() => webglAvailable());
  const cortex = useRef<CortexHandle>(null);
  const [browse, setBrowse] = useState<{ region: SystemKey; i: number } | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [tracing, setTracing] = useState<{ step: number; text: string } | null>(null);
  /** What the last test recall found. Cleared by "Reset view". */
  const [result, setResult] = useState<string | null>(null);
  const traceTimers = useRef<number[]>([]);

  const systems = useStudio<{ systems: SystemInfo[] }>('/api/systems');
  const knowledge = useStudio<{ knowledge: Knowledge[] }>('/api/knowledge');
  const setUp = useStudio<{ projects: unknown[] }>('/api/service/projects').data?.projects.length;
  const evals = useStudio<{ runs: EvalRun[] }>('/api/evals');
  const live = systems.live;

  const active = useMemo(() => memories.filter((m) => m.status === 'active'), [memories]);
  const workingIds = useMemo(() => systems.data?.systems.find((s) => s.key === 'working')?.ids ?? [], [systems.data]);
  const inSystem = useMemo(() => {
    if (region === 'working') return workingIds.map((id) => getMemory(id)).filter((m): m is Memory => !!m);
    return active.filter((m) => SYSTEM_TYPES[region].includes(m.type)).sort((a, b) => b.weight - a.weight);
  }, [active, region, workingIds]);

  const selectedParam = params.get('m');
  const paramIndex = selectedParam ? inSystem.findIndex((m) => m.id === selectedParam) : -1;
  const index = browse && browse.region === region ? browse.i : Math.max(0, paramIndex);
  const setIndex = (f: (i: number) => number) => setBrowse({ region, i: f(index) });
  const current = inSystem[Math.min(index, Math.max(0, inSystem.length - 1))];
  const detail = useStudio<InspectRecord>(current && live ? `/api/inspect/${current.id}` : null);

  const setRegion = useCallback(
    (k: SystemKey) => {
      const next = new URLSearchParams(params);
      next.set('system', k);
      next.delete('m');
      setParams(next, { replace: true });
      setBrowse(null);
    },
    [params, setParams],
  );

  const stopTrace = useCallback(() => {
    traceTimers.current.forEach((t) => window.clearTimeout(t));
    traceTimers.current = [];
    setTracing(null);
  }, []);
  useEffect(() => stopTrace, [stopTrace]);

  /** Walk the scene through what the real trace did, region by region. */
  const animateTrace = useCallback(
    (t: RecallTrace) => {
      stopTrace();
      const regions = [...new Set(t.selected.map((s) => systemOf(s.type)))];
      const steps: Array<[SystemKey, string]> = [
        [regions[0] ?? 'episodic', `Searched ${plural(t.eligibleCount, 'memory', 'memories')}.`],
        ...regions.map((r) => [r, `Picked ${t.selected.filter((s) => systemOf(s.type) === r).length} from ${SYSTEM_COPY[r].region.toLowerCase()}.`] as [SystemKey, string]),
        [regions[regions.length - 1] ?? 'episodic', t.selected.length ? `An agent would get ${plural(t.selected.length, 'memory', 'memories')}.` : 'Nothing matched well enough.'],
      ];
      const gap = reducedMotion ? 0 : 900;
      steps.forEach(([r, text], i) =>
        traceTimers.current.push(
          window.setTimeout(() => {
            setTracing({ step: i, text });
            const next = new URLSearchParams(window.location.search);
            next.set('system', r);
            setParams(next, { replace: true });
            if (t.selected[0]) cortex.current?.focusMemory(t.selected[0].id);
          }, i * gap),
        ),
      );
      traceTimers.current.push(
        window.setTimeout(() => {
          setTracing(null);
          setResult(steps[steps.length - 1][1]);
        }, steps.length * gap + 1200),
      );
    },
    [reducedMotion, setParams, stopTrace],
  );

  // live pings for the connectome
  const stream = useBrainStream(render === 'connectome');
  const feed = useLiveFeed(stream, render === 'connectome');
  const pings = useLivePings(feed.events);

  // ---- timeline: stored memories per day, in the reader's own time zone -----
  const days = useMemo(() => buildDays(memories), [memories]);
  const [dayIdx, setDayIdx] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    let i = 0;
    const t = window.setInterval(() => {
      i++;
      if (i >= days.length - 1) {
        setDayIdx(null);
        setPlaying(false);
        window.clearInterval(t);
      } else setDayIdx(i);
    }, reducedMotion ? 1 : 120);
    return () => window.clearInterval(t);
  }, [playing, days.length, reducedMotion]);
  const at = dayIdx === null ? days[days.length - 1] : days[dayIdx];
  const playhead = dayIdx === null || !at ? null : endOfDay(at.d);

  // ---- stats ------------------------------------------------------------------
  const kList = knowledge.data?.knowledge ?? [];
  const activeK = kList.filter((k) => k.status === 'active').length;
  const doubtK = kList.filter((k) => k.status === 'needs_review').length;
  const hunchK = kList.filter((k) => k.status === 'candidate').length;
  const projects = countProjects(memories).filter((p) => p.name && p.count > 0).length;
  const archived = memories.length - active.length;
  const lastEval = live ? evals.data?.runs.find((r) => r.status === 'completed' && r.summary) : null;
  const evalSummary = live ? lastEval?.summary ?? null : DEMO_EVAL.summary;
  const spark = sparkPath(days.map((d) => d.cum));

  const copy = SYSTEM_COPY[region];
  const { head, rest } = current ? splitContent(current.content) : { head: '', rest: '' };
  const rules = [...(detail.data?.knowledge ?? [])].sort((a, b) => ruleRank(a.status) - ruleRank(b.status));
  const rule = rules[0];
  const sourceLine = current
    ? [current.source?.session ? `Session ${String(current.source.session).slice(-6)}` : null, current.source?.ref ?? null, `Saved ${fmtDate(current.createdAt)}`]
        .filter(Boolean)
        .join(' · ')
    : '';
  const workingInfo = systems.data?.systems.find((s) => s.key === 'working');

  return (
    <section className="studio-view brain-view" aria-labelledby="brain-heading">
      <div className="view-heading">
        <div>
          <p className="overline">Brain</p>
          <h1 id="brain-heading">
            Overview<span>.</span>
          </h1>
          <p className="rm-lede">What your agents remember, and what they get when they ask.</p>
        </div>
        <div className="heading-actions">
          <button
            className="subtle-button"
            type="button"
            onClick={() => {
              stopTrace();
              setRegion('episodic');
              setDayIdx(null);
              cortex.current?.fit();
              setResult(null);
            }}
          >
            <Icon name="rotate" />
            Reset view
          </button>
          <button className="primary-button" type="button" onClick={() => setTraceOpen(true)} disabled={!!tracing}>
            <Icon name="pulse" />
            {tracing ? 'Testing a recall' : 'Test a recall'}
          </button>
        </div>
      </div>

      <div className="brain-stats">
        <div>
          <span>Active memories</span>
          <strong>
            {active.length.toLocaleString()}
            {archived > 0 && <small>{archived.toLocaleString()} archived</small>}
          </strong>
          {spark && (
            <svg viewBox="0 0 110 30" aria-hidden="true">
              <path d={spark} />
            </svg>
          )}
        </div>
        <div>
          <span>Rules believed</span>
          <strong>
            {live ? activeK : demoRules(memories, edges).filter((k) => k.status === 'active').length}
            <small>{live ? [doubtK && `${doubtK} in doubt`, hunchK && plural(hunchK, 'hunch', 'hunches')].filter(Boolean).join(', ') || (activeK ? 'none in doubt' : 'none formed yet') : 'example'}</small>
          </strong>
          <Icon name="layers" />
        </div>
        <div>
          <span>Projects</span>
          <strong>
            {projects}
            <small>{setUp === undefined ? 'named on memories' : `${setUp} set up here`}</small>
          </strong>
          <Icon name="folder" />
        </div>
        <button className="stat-link" type="button" onClick={() => navigate('/lab')}>
          <span>Latest evaluation</span>
          {evalSummary && evalSummary.completedPairs > 0 ? (
            <strong>
              {fmtPct(evalSummary.taskSuccess.on, evalSummary.completedPairs)}
              <small>% of tasks passed with memory</small>
            </strong>
          ) : (
            <strong className="rm-stat-empty">
              —<small>No evaluation yet</small>
            </strong>
          )}
          <b>{evalSummary && evalSummary.completedPairs > 0 ? 'Compare with memory off' : 'Set one up'}</b>
        </button>
      </div>

      <div className="brain-workbench">
        <div className={`brain-scene${tracing ? ' tracing' : ''}`} data-active-region={region}>
          <div className="scene-toolbar">
            <div className="segmented" aria-label="Brain visualization">
              <button className={render === 'anatomy' ? 'selected' : ''} aria-pressed={render === 'anatomy'} type="button" onClick={() => setRender('anatomy')}>
                Anatomy
              </button>
              <button
                className={render === 'connectome' ? 'selected' : ''}
                aria-pressed={render === 'connectome'}
                type="button"
                onClick={() => setRender('connectome')}
                disabled={!gl}
                title={gl ? 'Every stored memory and link, in 3D' : 'This browser cannot draw 3D'}
              >
                Connectome
              </button>
            </div>
            <span className="scene-view-label">
              {render === 'anatomy' ? 'FOUR KINDS OF MEMORY' : `${memories.length.toLocaleString()} MEMORIES, ${edges.length.toLocaleString()} LINKS`}
            </span>
          </div>
          <div className="scene-grid" />
          <div className="scene-orbit scene-orbit-one" />
          <div className="scene-orbit scene-orbit-two" />
          <img
            className="anatomy-image"
            src={`${import.meta.env.BASE_URL}studio/brain-anatomy-brand-v3.webp`}
            alt="Translucent sculpted brain with fine internal neural fibers and illuminated memory pathways"
            width={1536}
            height={1024}
            hidden={render === 'connectome'}
          />
          {render === 'connectome' && (
            <div id="brain-canvas" aria-label="Three-dimensional connectome of stored memories; drag to rotate">
              <Suspense fallback={null}>
                <CortexView
                  ref={cortex}
                  memories={memories}
                  edges={edges}
                  lens="type"
                  selectedId={current?.id ?? null}
                  matches={region === 'working' ? new Set(workingIds) : new Set(inSystem.map((m) => m.id))}
                  playhead={playhead}
                  pings={pings}
                  insets={NO_INSETS}
                  reducedMotion={reducedMotion}
                  onSelect={(id) => id && openMemory(id)}
                  onHover={() => undefined}
                />
              </Suspense>
            </div>
          )}
          <svg className="anatomy-links" viewBox="0 0 800 520" aria-hidden="true" style={{ display: render === 'connectome' ? 'none' : undefined }}>
            <defs>
              <linearGradient id="recallRoute">
                <stop stopColor="#FA2F4C" />
                <stop offset=".5" stopColor="#FA2F4C" />
                <stop offset="1" stopColor="#CDD7DC" />
              </linearGradient>
            </defs>
            <g fill="none">
              <path className="connector" d="M144 166H207L297 239" />
              <path className="connector blue-stroke" d="M669 133H616L530 235" />
              <path className="connector violet-stroke" d="M672 380H607L513 330" />
              <path className="connector mint-stroke" d="M150 386H222L331 311" />
              <path className="recall-route" d="M297 239C366 178 455 188 530 235S561 292 513 330C442 391 364 369 331 311" stroke="url(#recallRoute)" strokeWidth="2" />
            </g>
            <g className="focus-point">
              <circle cx="297" cy="239" r="15" />
              <circle cx="297" cy="239" r="5" />
            </g>
            <g className="focus-point blue-point">
              <circle cx="530" cy="235" r="12" />
              <circle cx="530" cy="235" r="4" />
            </g>
            <g className="focus-point violet-point">
              <circle cx="513" cy="330" r="12" />
              <circle cx="513" cy="330" r="4" />
            </g>
          </svg>
          {SYSTEM_ORDER.map((k) => (
            <button key={k} type="button" className={`region-label region-${k}${region === k ? ' selected' : ''}`} aria-pressed={region === k} onClick={() => setRegion(k)}>
              <span className="swatch coral" />
              <span>
                {SYSTEM_COPY[k].region}
                <small>{SYSTEM_COPY[k].small}</small>
              </span>
            </button>
          ))}
          <div className="scene-state" aria-live="polite">
            <span className="live-pulse" />
            <span>{tracing?.text ?? result ?? `${copy.region}: ${plural(inSystem.length, 'memory', 'memories')}`}</span>
            {result && !tracing && (
              <button type="button" className="rm-linkish" onClick={() => setTraceOpen(true)}>
                See them
              </button>
            )}
          </div>
          <div className="scene-bottom">
            <span>
              <Icon name={render === 'connectome' ? 'rotate' : 'cursor'} />
              {render === 'connectome' ? 'Drag to orbit · click a memory to inspect it' : 'Pick a kind of memory'}
            </span>
            <span>{render === 'anatomy' ? 'ILLUSTRATION' : playhead ? `SAVED UP TO ${fmtDay(at.d).toUpperCase()}` : ''}</span>
          </div>
        </div>

        <aside className="knowledge-inspector" aria-label="Inspector">
          <div className="inspector-top">
            <span className="overline">{copy.label}</span>
            <span className="inspector-icon">
              <Icon name={copy.icon} />
            </span>
          </div>
          <div className="memory-state">
            <span className="swatch coral" />
            <span>{copy.state}</span>
          </div>
          <h2>
            {copy.title[0]}
            <br /> {copy.title[1]}
          </h2>
          <p>{region === 'working' && workingInfo?.at ? lastGiven(workingInfo) : copy.description}</p>
          <div className="inspector-divider" />
          <div className="rm-inspector-row">
            <p className="overline">{region === 'working' ? 'WHAT IT GOT' : 'STRONGEST FIRST'}</p>
            {inSystem.length > 1 && (
              <div className="rm-stepper" aria-label="Browse memories in this system">
                <button type="button" aria-label="Previous memory" onClick={() => setIndex((i) => (i - 1 + inSystem.length) % inSystem.length)}>
                  ‹
                </button>
                <span>
                  {Math.min(index, inSystem.length - 1) + 1} / {inSystem.length}
                </span>
                <button type="button" aria-label="Next memory" onClick={() => setIndex((i) => (i + 1) % inSystem.length)}>
                  ›
                </button>
              </div>
            )}
          </div>
          {current ? (
            <div className="selected-memory">
              <div>
                <span className="episode-code">{codeFor(current)}</span>
                <span className="source-tag">{projectLabel(current).toUpperCase()}</span>
              </div>
              <h3>{head}</h3>
              {rest && <p>{rest.length > 220 ? `${rest.slice(0, 219)}…` : rest}</p>}
              <div className="evidence-source">
                <Icon name="link" />
                <span>{sourceLine}</span>
              </div>
            </div>
          ) : (
            <div className="selected-memory rm-empty-card">
              <h3>{region === 'working' ? (workingInfo?.available ? 'Nothing matched.' : 'No recall yet.') : 'None yet.'}</h3>
              <p>
                {region === 'working'
                  ? workingInfo?.available
                    ? 'The agent asked, and no memory fitted well enough.'
                    : live
                      ? 'The memories show up here once a connected agent recalls something.'
                      : 'Connect to a running RealMemory to see what your agents get.'
                  : 'They show up here once your agents save some.'}
              </p>
            </div>
          )}
          <div className="knowledge-emergence">
            <span className="emergence-icon">
              <Icon name="sparkles" />
            </span>
            <div>
              <span>{rule ? RULE_NOTE[rule.status] ?? 'WAS PART OF AN OLDER RULE' : 'RULES'}</span>
              <strong>{rule ? rule.title : live ? 'No rule was made from this memory.' : 'Connect to a running RealMemory to see the rules made from your memories.'}</strong>
            </div>
          </div>
          <div className="rm-inspector-actions">
            {current && (
              <button className="inspector-action" type="button" onClick={() => openMemory(current.id)}>
                {canCommand() ? 'Inspect and manage' : 'Inspect this memory'}
                <Icon name="eye" />
              </button>
            )}
            <button
              className="inspector-action"
              type="button"
              onClick={() => navigate(rule ? `/forge?k=${rule.id}` : '/forge')}
            >
              {rule ? 'Open the rule' : 'See all rules'}
              <Icon name="layers" />
            </button>
          </div>
        </aside>
      </div>

      <div className="experience-timeline">
        <button className="timeline-play" type="button" aria-label={playing ? 'Pause' : 'Play the last 60 days'} onClick={() => {
            if (!playing) setDayIdx(0);
            setPlaying((p) => !p);
          }} disabled={days.length < 2}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <div className="timeline-title">
          <strong>Memories over time</strong>
          <span title="Memories still stored that were saved by the end of this day, archived ones included">
            {at ? `${fmtDay(at.d)} · ${at.cum.toLocaleString()} saved` : 'Nothing saved yet'}
          </span>
        </div>
        <div className="timeline-track">
          <div className="timeline-wave" aria-hidden="true">
            {days.map((d, i) => (
              <span
                key={d.d}
                style={{ height: `${Math.max(3, Math.round((d.n / Math.max(1, ...days.map((x) => x.n))) * 29))}px`, opacity: dayIdx === null || i <= dayIdx ? 1 : 0.18 }}
                className={dayIdx !== null && i < dayIdx ? 'past' : ''}
                title={`${fmtDay(d.d)}: ${d.n} saved`}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0, days.length - 1)}
            value={dayIdx ?? Math.max(0, days.length - 1)}
            onChange={(e) => {
              setPlaying(false);
              const v = Number(e.target.value);
              setDayIdx(v >= days.length - 1 ? null : v);
            }}
            aria-label="Day"
            disabled={days.length < 2}
          />
          <div className="timeline-ticks">
            <span>{days[0] ? fmtDay(days[0].d).toUpperCase() : ''}</span>
            <span>{live ? 'SAVED PER DAY' : 'SAMPLE DATA'}</span>
            <span>TODAY</span>
          </div>
        </div>
        <div className="timeline-end">
          <span className="tiny-diamond" />
          Memory persists.
          <br /> <strong>Understanding evolves.</strong>
        </div>
      </div>

      <TraceDialog
        open={traceOpen}
        onClose={() => setTraceOpen(false)}
        onTraced={(t) => {
          setTraceOpen(false);
          animateTrace(t);
        }}
      />
      <MemoryDialog id={inspectId} onClose={() => setInspectId(null)} />
    </section>
  );

  function openMemory(id: string) {
    setInspectId(id);
  }
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** What a rule's status means for the memory it was made from. */
const RULE_NOTE: Record<string, string> = {
  active: 'PART OF A RULE IT BELIEVES',
  candidate: 'PART OF A HUNCH',
  needs_review: 'PART OF A RULE IN DOUBT',
};
const ruleRank = (status: string) => (status === 'active' ? 0 : RULE_NOTE[status] ? 1 : 2);

function lastGiven(w: SystemInfo): string {
  return w.from === 'recall' && w.query ? `An agent asked “${w.query.length > 160 ? `${w.query.slice(0, 159)}…` : w.query}” ${ago(w.at)}.` : `Loaded for the last OpenCode request, ${ago(w.at)}.`;
}

/** A local calendar day as `2026-12-28`. Days from an ISO string would be UTC days, one off for most evenings. */
function dayKey(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}
/** Local noon, so the date never slips to a neighbour. */
const fmtDay = (key: string) => fmtDate(`${key}T12:00:00`);
const endOfDay = (key: string) => new Date(`${key}T23:59:59.999`).getTime();

function buildDays(memories: Memory[]): Array<{ d: string; n: number; cum: number }> {
  const span = 60;
  const perDay = new Map<string, number>();
  for (const m of memories) {
    const d = dayKey(new Date(m.createdAt));
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  const today = new Date();
  const keys = Array.from({ length: span }, (_, i) => dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (span - 1 - i))));
  let cum = 0;
  for (const [d, n] of perDay) if (d < keys[0]) cum += n;
  return keys.map((d) => {
    const n = perDay.get(d) ?? 0;
    cum += n;
    return { d, n, cum };
  });
}

function sparkPath(values: number[]): string | null {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return null;
  const step = 108 / (values.length - 1);
  return values.map((v, i) => `${i ? 'L' : 'M'}${(1 + i * step).toFixed(1)} ${(27 - ((v - min) / (max - min)) * 24).toFixed(1)}`).join(' ');
}
