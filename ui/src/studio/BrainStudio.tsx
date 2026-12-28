import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { CortexHandle } from '@/components/cortex/CortexView';
import { webglAvailable } from '@/components/cortex/webgl';
import { getMemory, type Memory } from '@/lib/data';
import { useLiveFeed, useLivePings } from '@/lib/live-events';
import { useUiStore } from '@/lib/ui-store';
import { useBrainStream } from '@/lib/use-brain-stream';
import { useMemories } from '@/lib/use-memories';
import Icon from './Icon';
import MemoryDialog from './MemoryDialog';
import TraceDialog from './TraceDialog';
import { canCommand, useStudio, type EvalRun, type InspectRecord, type Knowledge, type RecallTrace, type SystemInfo, type Timeline } from './api';
import { SYSTEM_COPY, SYSTEM_ORDER, SYSTEM_TYPES, codeFor, fmtDate, fmtPct, splitContent, systemOf, type SystemKey } from './systems';
import { DEMO_EVAL } from './demo';

const CortexView = lazy(() => import('@/components/cortex/CortexView'));
const DAY = 86_400_000;
const NO_INSETS = { top: 70, right: 20, bottom: 60, left: 20 };

/**
 * BRAIN STUDIO: the approved anatomy view, bound to the real store. Regions
 * are the four memory systems; the inspector shows real memories in the
 * selected system; "Connectome" is the data-backed 3D cortex; the timeline is
 * built from recorded rows and events, never interpolated.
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
  const [sceneText, setSceneText] = useState('Experience is becoming structure.');
  const traceTimers = useRef<number[]>([]);

  const systems = useStudio<{ systems: SystemInfo[] }>('/api/systems');
  const knowledge = useStudio<{ knowledge: Knowledge[] }>('/api/knowledge');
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
        [regions[0] ?? 'episodic', `Ranked ${t.candidates.length} of ${t.eligibleCount} eligible memories (${t.mode}).`],
        ...regions.slice(1).map((r) => [r, `Selected ${t.selected.filter((s) => systemOf(s.type) === r).length} from ${SYSTEM_COPY[r].region.toLowerCase()}.`] as [SystemKey, string]),
        [regions[regions.length - 1] ?? 'episodic', `Followed ${t.related.length} link${t.related.length === 1 ? '' : 's'} to related memories.`],
        ['working', t.selected.length ? `${t.selected.length} memories delivered to working context.` : 'Nothing passed the threshold; no context delivered.'],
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
          setSceneText(steps[steps.length - 1][1]);
        }, steps.length * gap + 1200),
      );
    },
    [reducedMotion, setParams, stopTrace],
  );

  // live pings for the connectome
  const stream = useBrainStream(render === 'connectome');
  const feed = useLiveFeed(stream, render === 'connectome');
  const pings = useLivePings(feed.events);

  // ---- timeline: recorded rows per day (still on record) --------------------
  const tl = useStudio<Timeline>('/api/timeline?days=60');
  const days = useMemo(() => buildDays(tl.data, memories), [tl.data, memories]);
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
  const playhead = dayIdx === null || !at ? null : Date.parse(at.d) + DAY - 1;

  // ---- stats ------------------------------------------------------------------
  const kList = knowledge.data?.knowledge ?? [];
  const activeK = kList.filter((k) => k.status === 'active').length;
  const candK = kList.filter((k) => k.status === 'candidate' || k.status === 'needs_review').length;
  const domains = new Set(active.map((m) => m.domain).filter(Boolean)).size;
  const lastEval = live ? evals.data?.runs.find((r) => r.status === 'completed' && r.summary) : null;
  const evalSummary = live ? lastEval?.summary ?? null : DEMO_EVAL.summary;
  const spark = sparkPath(days.map((d) => d.cum));

  const copy = SYSTEM_COPY[region];
  const { head, rest } = current ? splitContent(current.content) : { head: '', rest: '' };
  const contributes = detail.data?.knowledge ?? [];
  const sourceLine = current
    ? [current.source?.session ? `Session ${String(current.source.session).slice(-6)}` : null, current.source?.ref ?? null, `Recorded ${fmtDate(current.createdAt)}`]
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
          <p className="rm-lede">What this brain remembers, how its memories connect, and how a recall finds them.</p>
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
              setSceneText('Experience is becoming structure.');
            }}
          >
            <Icon name="rotate" />
            Reset view
          </button>
          <button className="primary-button" type="button" onClick={() => setTraceOpen(true)} disabled={!!tracing}>
            <Icon name="pulse" />
            {tracing ? 'Tracing recall' : 'Trace a recall'}
          </button>
        </div>
      </div>

      <div className="brain-stats">
        <div>
          <span>Current memory inventory</span>
          <strong>
            {active.length.toLocaleString()}
            <small>{memories.length - active.length > 0 ? `${(memories.length - active.length).toLocaleString()} archived` : 'active memories'}</small>
          </strong>
          {spark && (
            <svg viewBox="0 0 110 30" aria-hidden="true">
              <path d={spark} />
            </svg>
          )}
        </div>
        <div>
          <span>Knowledge schemas</span>
          <strong>
            {live ? activeK : 1}
            <small>{live ? (candK ? `${candK} awaiting review` : activeK ? 'evidence linked' : 'none promoted yet') : 'evidence linked'}</small>
          </strong>
          <Icon name="layers" />
        </div>
        <div>
          <span>Connected domains</span>
          <strong>
            {domains}
            <small>{edges.length.toLocaleString()} links</small>
          </strong>
          <Icon name="globe" />
        </div>
        <button className="stat-link" type="button" onClick={() => navigate('/lab')}>
          <span>Latest transfer evaluation</span>
          {evalSummary && evalSummary.completedPairs > 0 ? (
            <strong>
              {fmtPct(evalSummary.taskSuccess.on, evalSummary.completedPairs)}
              <small>% task success</small>
            </strong>
          ) : (
            <strong className="rm-stat-empty">
              —<small>No evaluation yet</small>
            </strong>
          )}
          <b>View learning evidence</b>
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
                title={gl ? 'Every stored memory and link, in 3D' : 'Needs WebGL'}
              >
                Connectome
              </button>
            </div>
            <span className="scene-view-label">
              {render === 'anatomy' ? 'FUNCTIONAL MAP' : 'STORED MEMORIES'} <span>/</span> {memories.length.toLocaleString()} NODES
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
            <span>{tracing?.text ?? sceneText}</span>
          </div>
          <div className="scene-bottom">
            <span>
              <Icon name={render === 'connectome' ? 'rotate' : 'cursor'} />
              {render === 'connectome' ? 'Drag to orbit · click a memory to inspect it' : 'Select a memory system to inspect'}
            </span>
            <span>{playhead ? `AS RECORDED BY ${fmtDate(at?.d).toUpperCase()}` : 'FUNCTIONAL MEMORY MAP'}</span>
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
          <p>{copy.description}</p>
          <div className="inspector-divider" />
          <div className="rm-inspector-row">
            <p className="overline">SELECTED EXPERIENCE</p>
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
                <span className="source-tag">{(current.domain ?? current.type.replace(/_/g, ' ')).toUpperCase()}</span>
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
              <h3>{region === 'working' ? (workingInfo?.available ? 'Nothing held right now.' : 'No working-context record yet.') : 'No memories in this system yet.'}</h3>
              <p>
                {region === 'working'
                  ? workingInfo?.available
                    ? 'The last assembled turn delivered no memories.'
                    : live
                      ? 'Working context appears after the agent assembles a turn with RealMemory loaded.'
                      : 'Working context comes from the live brain-event tape; connect a RealMemory server to see it.'
                  : 'Memories of these types will show here as the agent records them.'}
              </p>
            </div>
          )}
          <div className="knowledge-emergence">
            <span className="emergence-icon">
              <Icon name="sparkles" />
            </span>
            <div>
              <span>CONTRIBUTES TO KNOWLEDGE</span>
              <strong>{contributes.length ? contributes[0].title : live ? 'Not part of any knowledge yet.' : 'Connect a server to see derived knowledge.'}</strong>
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
              onClick={() => navigate(contributes.length ? `/forge?k=${contributes[0].id}` : current ? `/forge?ids=${current.id}` : '/forge')}
            >
              {contributes.length ? 'Explore how this became a rule' : 'Consolidate in the Forge'}
              <Icon name="layers" />
            </button>
          </div>
        </aside>
      </div>

      <div className="experience-timeline">
        <button className="timeline-play" type="button" aria-label={playing ? 'Pause experience replay' : 'Replay experience'} onClick={() => {
            if (!playing) setDayIdx(0);
            setPlaying((p) => !p);
          }} disabled={days.length < 2}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <div className="timeline-title">
          <strong>Experience timeline</strong>
          <span title="Rows still on record that were created by this day">
            {at ? `${fmtDate(at.d)} · ${at.cum.toLocaleString()} on record` : 'No recorded history'}
          </span>
        </div>
        <div className="timeline-track">
          <div className="timeline-wave" aria-hidden="true">
            {days.map((d, i) => (
              <span
                key={d.d}
                style={{ height: `${Math.max(3, Math.round((d.n / Math.max(1, ...days.map((x) => x.n))) * 29))}px`, opacity: dayIdx === null || i <= dayIdx ? 1 : 0.18 }}
                className={dayIdx !== null && i < dayIdx ? 'past' : ''}
                title={`${fmtDate(d.d)}: ${d.n} recorded${d.events ? `, ${d.events} telemetry events` : ''}`}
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
            aria-label="Experience day"
            disabled={days.length < 2}
          />
          <div className="timeline-ticks">
            <span>{days[0] ? fmtDate(days[0].d).toUpperCase() : 'FIRST EXPERIENCE'}</span>
            <span>{live ? 'RECORDED PER DAY' : 'DEMO DATASET'}</span>
            <span>NOW</span>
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

function buildDays(tl: Timeline | null, memories: Memory[]): Array<{ d: string; n: number; events: number; cum: number }> {
  const span = 60;
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const keys: string[] = [];
  for (let i = span - 1; i >= 0; i--) keys.push(new Date(end.getTime() - i * DAY).toISOString().slice(0, 10));
  const rec = new Map<string, number>();
  const ev = new Map<string, number>();
  if (tl) {
    for (const r of tl.recorded) rec.set(r.d, (rec.get(r.d) ?? 0) + r.c);
    for (const r of tl.events) ev.set(r.d, (ev.get(r.d) ?? 0) + r.c);
  } else {
    for (const m of memories) {
      const d = m.createdAt.slice(0, 10);
      rec.set(d, (rec.get(d) ?? 0) + 1);
    }
  }
  const before = memories.filter((m) => m.createdAt.slice(0, 10) < keys[0]).length;
  let cum = before;
  return keys.map((d) => {
    const n = rec.get(d) ?? 0;
    cum += n;
    return { d, n, events: ev.get(d) ?? 0, cum };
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
