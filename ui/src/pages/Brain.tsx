import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import type { BeamData } from '@/components/stage/types';
import Section from '@/components/stage/Section';
import { Count, Gauge } from '@/components/viz/Gauge';
import { Spikes, type SpikeRow } from '@/components/viz/Spikes';
import { clientName, describeActivity, whoDid, type ActivityItem } from '@/lib/activity';
import { useActivity, useActivityPings } from '@/lib/use-activity';
import { getDataSourceInfo, getMemory, getProjectName, type Memory } from '@/lib/data';
import { describeEvent, useLiveFeed } from '@/lib/live-events';
import { TYPE_LABEL, headlineOf } from '@/lib/memory-model';
import { NO_PROJECT, projectLabel } from '@/lib/projects';
import { toneOf } from '@/lib/tones';
import { useUiStore } from '@/lib/ui-store';
import { useBrainStream, type BrainEvent, type LivenessBadge } from '@/lib/use-brain-stream';
import { useStudio } from '@/studio/api';
import Icon from '@/studio/Icon';
import { Segmented } from '@/studio/kit';
import { ago } from '@/studio/service-api';
import './activity.css';
import { useNow } from '@/lib/use-now';

/**
 * ACTIVITY: what agents did with this memory. Any agent that connects shows
 * up here, from the records it leaves behind. It walks
 * through the latest recalls one after the other, each with who asked and when. The OpenCode
 * plugin also reports its inner steps; that view opens only when it has
 * reported some, and plays a labelled scripted replay on demo data.
 */
export default function Activity() {
  useUiStore(); // re-render when the data source swaps
  const [params, setParams] = useSearchParams();
  const mode = getDataSourceInfo().mode;
  const steps = useStudio<{ eventCount: number }>('/api/brain/state');
  if (mode === 'demo') return <AgentLoop />;
  if (mode === 'import') {
    return <PageHero title="No activity in an export" note="It holds memories, not what agents did with them." />;
  }
  const hasSteps = (steps.data?.eventCount ?? 0) > 0;
  const showSteps = hasSteps && params.get('view') === 'steps';
  const toggle = hasSteps ? (
    <button type="button" className="pg-link" onClick={() => setParams(showSteps ? {} : { view: 'steps' }, { replace: true })}>
      {showSteps ? 'All agents' : 'Step by step'}
      <Icon name="chevron" />
    </button>
  ) : null;
  return showSteps ? <AgentLoop action={toggle} /> : <AgentActivity action={toggle} />;
}

const PAGE = 20;
/** How long each recall stays before the next one, with time to read the question. */
const REEL_MS = 9000;
const REEL = 12;
const DAY = 86_400_000;

type By = 'kind' | 'agent' | 'project';

/** The rows by kind, in the order of what it means for the memory. */
/** In the colours of the lanes in the picture above. */
const KINDS: { label: string; of: string[]; color: string }[] = [
  { label: 'Recalled', of: ['recall'], color: '#fa2f4c' },
  { label: 'Saved', of: ['store'], color: '#ffb23e' },
  { label: 'Confirmed', of: ['reinforce'], color: '#f4f2ee' },
  { label: 'Weakened', of: ['deweight'], color: '#c4384f' },
  { label: 'Archived', of: ['archive', 'fade', 'purge'], color: '#97a3ab' },
  { label: 'Changed', of: ['update', 'relate', 'restore', 'knowledge'], color: '#5db6e6' },
];

const NOTHING: string[] = [];
/** Lights in the field that stand for a memory have `m:` before its id. */
const memoryOf = (id: string) => (id.startsWith('m:') ? getMemory(id.slice(2)) : undefined);
const gotOf = (ids: string[]) => ids.flatMap((id) => { const m = getMemory(id); return m ? [{ id, tone: toneOf(m.type) }] : []; });
const clip = (text: string) => (text.length > 90 ? `${text.slice(0, 90)}…` : text);

function AgentActivity({ action }: { action: ReactNode }) {
  const { data, error } = useActivity();
  // One lane of the picture: only that kind, there and in the list below.
  const [lane, setLane] = useState<number | null>(null);
  const longer = useStudio<{ items: ActivityItem[] }>('/api/activity?limit=200', { pollMs: 60_000 });
  const items = data?.items;
  const pings = useActivityPings(items);
  const [shown, setShown] = useState(PAGE);
  const [by, setBy] = useState<By>('kind');
  const active = data?.activeNow ?? [];
  const names = [...new Set(active.map((a) => clientName(a.client)))];
  const last = items?.find((i) => i.actor.startsWith('agent'));

  const reel = useMemo(() => (items ?? []).filter((i) => i.kind === 'recall' && i.actor !== 'ui' && i.memoryIds.some((id) => getMemory(id))).slice(0, REEL), [items]);
  const { at, go, held } = useReel(reel);
  const now = at ? reel.find((i) => i.id === at) ?? reel[0] : reel[0];

  const all = longer.data?.items ?? items;
  const rows = useMemo(() => spikeRows(all ?? [], by), [all, by]);
  const clock = useNow(60_000);
  const end = Math.max(clock, Date.parse(all?.[0]?.at ?? '') || 0);
  const from = all?.length ? Math.max(end - 7 * DAY, Math.min(end - 3_600_000, Date.parse(all[all.length - 1].at))) : 0;

  const field = useMemo<BeamData>(
    () => ({
      beams: (all ?? []).map((i) => ({ id: i.id, lane: Math.max(0, KINDS.findIndex((k) => k.of.includes(i.kind))), size: i.count })),
      only: lane,
      at: lane ? null : now?.id ?? null,
      got: lane ? [] : gotOf(now?.memoryIds ?? NOTHING),
    }),
    [all, now, lane],
  );
  const navigate = useNavigate();
  const perLane = useMemo(() => KINDS.map((k) => (all ?? []).filter((i) => k.of.includes(i.kind)).length), [all]);
  const feed = lane === null ? items : (all ?? []).filter((i) => KINDS[lane].of.includes(i.kind));
  const laneTags = field.beams.length
    ? KINDS.map((k, i) => ({ id: `lane:${i}`, className: `is-centre is-switch is-lane${lane === i ? ' is-on' : ''}`, checked: lane === i, onClick: () => { setLane((was) => (was === i ? null : i)); setShown(PAGE); }, node: <><b style={{ color: k.color }}>{k.label}</b><small>{perLane[i]}</small></> }))
    : undefined;

  return (
    <>
      <PageHero
        title="Activity"
        size="tall"
        piece="beams"
        data={field}
        tags={laneTags}
        label={`${field.beams.length} beams of light, one for each thing agents did, the newest in front, in a lane for each kind.`}
        nameOf={(id) => {
          const m = memoryOf(id);
          if (m) return clip(m.content);
          const i = all?.find((x) => x.id === id);
          return i && <>{describeActivity(i, getMemory).verb}<small>{whoDid(i.actor)}, {ago(i.at)}</small></>;
        }}
        onPick={(id) => {
          const m = id && memoryOf(id);
          if (m) navigate(`/memories/${m.id}`);
          else if (id && reel.some((r) => r.id === id)) go(id);
        }}
        figure={data ? <Count value={data.week.recalls} /> : '–'}
        unit={<>recalls by agents<br />in 7 days</>}
      >
        {now && (
          <div className="ac-reel" key={now.id}>
            <span className="ov-live" />
            <div>
              <p className="ac-who">
                {whoDid(now.actor)} asked {ago(now.at)}
              </p>
              {now.text && <p className="ac-asked">{now.text}</p>}
              <p className="ac-got">{describeActivity(now, getMemory).text}</p>
            </div>
            {reel.length > 1 && (
              <div className="ac-step">
                <button type="button" aria-label="Older recall" onClick={() => go(1)}>
                  <Icon name="back" />
                </button>
                <button type="button" aria-label="Newer recall" onClick={() => go(-1)}>
                  <Icon name="chevron" />
                </button>
              </div>
            )}
            {!held && reel.length > 1 && <i className="ac-left" style={{ animationDuration: `${REEL_MS}ms` }} />}
          </div>
        )}
        <p className={`ac-now${active.length ? ' is-on' : ''}`}>
          {active.length ? `${names.join(', ')} used it in the last 15 minutes` : last ? `Quiet. The last agent was here ${ago(last.at)}` : data ? 'No agent has used this memory yet' : 'Loading…'}
        </p>
      </PageHero>

      <div className="pg">
        {error && (
          <p className="ui-notice error" role="alert">
            Couldn't load the activity: {error}
          </p>
        )}
        {data && !items?.length && (
          <Section title="Nothing yet" note="Connect an agent. Its recalls and saves show up here.">
            <Link to="/connect" className="ov-go">
              Connect an agent
            </Link>
          </Section>
        )}
        {rows.length > 0 && (
          <Section
            plate
            title="Every signal"
            note={`One tick is one recall, save or change${(all?.length ?? 0) >= 200 ? '. The latest 200' : ''}.`}
            action={
              <Segmented
                name="spikes-by"
                label="One line per"
                value={by}
                onChange={setBy}
                options={[
                  { value: 'kind', label: 'Kind' },
                  { value: 'agent', label: 'Agent' },
                  { value: 'project', label: 'Project' },
                ]}
              />
            }
          >
            <Spikes rows={rows} from={from} to={end} fromText={new Date(from).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' })} describe={(row, t) => `${row.label}, ${new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`} />
          </Section>
        )}
        {data && (
          <div className="plate ac-week">
            {(
              [
                [data.week.added, 'memories added'],
                [data.week.confirmed, 'confirmed'],
                [data.week.sessions, 'agent sessions'],
              ] as const
            ).map(([n, label]) => (
              <p key={label}>
                <strong>
                  <Count value={n} />
                </strong>
                {label}
              </p>
            ))}
            <small>in 7 days</small>
          </div>
        )}
        {!!feed?.length && (
          <Section plate title={lane === null ? 'Latest' : `Latest ${KINDS[lane].label.toLowerCase()}`} action={lane === null ? action : <button type="button" className="pg-link" onClick={() => setLane(null)}>Show all kinds</button>}>
            <ol className="ac-feed">
              {feed.slice(0, shown).map((i) => (
                <ActivityRow
                  key={i.id}
                  item={i}
                  fresh={i.memoryIds.some((id) => pings.has(id))}
                  onReplay={
                    reel.some((r) => r.id === i.id)
                      ? () => {
                          go(i.id);
                          document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                      : undefined
                  }
                />
              ))}
            </ol>
            {feed.length > shown && (
              <button type="button" className="pg-link" onClick={() => setShown((n) => n + PAGE)}>
                Show {Math.min(PAGE, feed.length - shown)} more
              </button>
            )}
          </Section>
        )}
      </div>
    </>
  );
}

/** Goes from recall to recall by itself until someone picks one. */
function useReel(reel: ActivityItem[]) {
  const { reducedMotion } = useUiStore();
  const [at, setAt] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const stop = held || reducedMotion;
  const i = Math.max(0, reel.findIndex((r) => r.id === at));
  const next = reel[(i + 1) % Math.max(1, reel.length)]?.id;
  useEffect(() => {
    if (stop || !next) return;
    const t = window.setTimeout(() => setAt(next), REEL_MS);
    return () => window.clearTimeout(t);
  }, [stop, next]);
  const go = (to: number | string) => {
    setHeld(true);
    setAt(typeof to === 'string' ? to : reel[(i + to + reel.length) % reel.length].id);
  };
  return { at, go, held: stop };
}

function spikeRows(items: ActivityItem[], by: By): SpikeRow[] {
  const t = (i: ActivityItem) => Date.parse(i.at);
  if (by === 'kind') return KINDS.map((k) => ({ key: k.label, label: k.label, color: k.color, times: items.filter((i) => k.of.includes(i.kind)).map(t) })).filter((r) => r.times.length);
  const rows = new Map<string, number[]>();
  for (const i of items) {
    const key = by === 'agent' ? whoDid(i.actor) : projectOfItem(i) || NO_PROJECT;
    rows.set(key, [...(rows.get(key) ?? []), t(i)]);
  }
  const sorted = [...rows].sort((a, b) => b[1].length - a[1].length);
  const top = sorted.slice(0, 9).map(([key, times]) => ({ key, label: key, times }));
  const rest = sorted.slice(9);
  return rest.length ? [...top, { key: '…', label: `${rest.length} more`, times: rest.flatMap((r) => r[1]) }] : top;
}

function projectOfItem(i: ActivityItem): string {
  if (i.kind === 'recall') return i.projectId ? getProjectName(i.projectId) ?? 'Unnamed project' : NO_PROJECT;
  const found = new Set(i.memoryIds.map(getMemory).flatMap((m) => (m ? [projectLabel(m)] : [])));
  return found.size === 1 ? [...found][0] : found.size ? 'Several projects' : '';
}

function ActivityRow({ item, fresh, onReplay }: { item: ActivityItem; fresh: boolean; onReplay?: () => void }) {
  const d = describeActivity(item, getMemory);
  const mems = item.memoryIds.map(getMemory).filter((m): m is Memory => !!m);
  const project = projectOfItem(item);
  const single = item.count === 1 && item.kind !== 'recall' ? mems[0] : undefined;
  const isRecall = item.kind === 'recall';
  const meta = [whoDid(item.actor), project, item.kind === 'deweight' ? d.text : item.kind === 'archive' || (item.kind === 'fade' && item.count === 1) ? item.text : d.detail && !single ? d.text : null].filter(Boolean).join(' · ');
  return (
    <li className={fresh ? 'is-fresh' : ''} style={{ '--tone': KINDS.find((k) => k.of.includes(item.kind))?.color } as CSSProperties}>
      <div className="ac-top">
        <b>{d.verb}</b>
        <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>
          {ago(item.at)}
        </time>
      </div>
      {single ? (
        <Link to={`/memories/${single.id}`} className="ac-text pg-clamp">
          {d.detail}
        </Link>
      ) : (
        <p className="ac-text pg-clamp">{d.detail ?? d.text}</p>
      )}
      <p className="ac-meta">{meta}</p>
      {isRecall && mems.length > 0 && (
        <details>
          <summary>
            What it got
            <Icon name="chevron" />
          </summary>
          <ul>
            {mems.map((m) => (
              <li key={m.id}>
                <Link to={`/memories/${m.id}`} className="pg-clamp">
                  {headlineOf(m)}
                </Link>
              </li>
            ))}
          </ul>
          {item.count > item.memoryIds.length && <p className="ac-meta">The first {item.memoryIds.length} of {item.count}.</p>}
          {onReplay && (
            <button type="button" className="pg-link" onClick={onReplay}>
              <Icon name="play" /> Show it above
            </button>
          )}
        </details>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// The brain's inner steps, from the service and the OpenCode plugin

const BADGE_CONFIG: Record<LivenessBadge, { label: string; on?: boolean; hint: string }> = {
  live: { label: 'LIVE', on: true, hint: 'A step in the last 30 seconds' },
  stale: { label: 'STALE', hint: 'No step in the last 5 minutes' },
  idle: { label: 'IDLE', hint: 'A step in the last 5 minutes' },
  empty: { label: 'NO SIGNAL', hint: 'No events yet' },
  demo: { label: 'DEMO REPLAY', hint: 'A scripted replay over the demo memories' },
};

const STAGES = [
  { key: 'Perceive', blurb: 'Reads what you asked for' },
  { key: 'Recall', blurb: 'Loads the memories that matter' },
  { key: 'Predict', blurb: 'Guesses how each step will go' },
  { key: 'Reflex', blurb: 'Checks it against past lessons' },
  { key: 'Learn', blurb: 'Stores what surprised it' },
  { key: 'Sleep', blurb: 'Merges, decays, tidies up' },
] as const;

function AgentLoop({ action }: { action?: ReactNode }) {
  const stream = useBrainStream();
  const { events, badge, isReplay } = useLiveFeed(stream);
  const cfg = BADGE_CONFIG[badge];
  const described = useMemo(() => events.map((e) => ({ e, ...describeEvent(e, getMemory) })), [events]);
  const latest = described[described.length - 1];
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of described) c.set(d.stage, (c.get(d.stage) ?? 0) + 1);
    return c;
  }, [described]);
  const wm = useMemo(() => [...events].reverse().find((e) => e.kind === 'wm.assembled'), [events]);
  const count = (is: (kind: string) => boolean) => events.filter((e) => is(e.kind)).length;
  const recalled = events.filter((e) => e.kind === 'wm.assembled').reduce((n, e) => n + (Array.isArray(e.payload.delivered) ? e.payload.delivered.length : 0), 0);

  const field = useMemo<BeamData>(
    () => ({
      beams: [...described].reverse().map(({ e, stage }) => ({ id: String(e.seq), lane: Math.max(0, STAGES.findIndex((s) => s.key === stage)), size: Array.isArray(e.payload.delivered) ? e.payload.delivered.length : 1 })),
      at: wm ? String(wm.seq) : null,
      got: gotOf((wm?.payload.delivered as string[] | undefined) ?? NOTHING),
    }),
    [described, wm],
  );

  return (
    <>
      <PageHero
        title="Inside the brain"
        size="tall"
        piece="beams"
        data={field}
        label={`${field.beams.length} beams of light, one for each step, the newest in front.`}
        nameOf={(id) => {
          const m = memoryOf(id);
          return m ? clip(m.content) : described.find((d) => String(d.e.seq) === id)?.stage;
        }}
        figure={<Count value={recalled} />}
        unit={<>memories recalled in<br />{isReplay ? 'the demo replay' : `the last ${events.length} steps`}</>}
      >
        {latest && (
          <div className="ac-reel" key={latest.e.seq}>
            <span className="ov-live" />
            <div>
              <p className="ac-who">{latest.stage}</p>
              <p className="ac-asked">{latest.text}</p>
            </div>
          </div>
        )}
        <p className={`ac-now${cfg.on ? ' is-on' : ''}`} title={cfg.hint}>
          <b>{cfg.label}</b> {cfg.hint}
        </p>
      </PageHero>

      <div className="pg">
        <Section plate title="The loop" action={action}>
          <ol className="ac-loop">
            {STAGES.map((s) => (
              <li key={s.key} className={latest?.stage === s.key ? 'is-on' : ''}>
                <i />
                <strong>{s.key}</strong>
                <span>{s.blurb}</span>
                <b>{(counts.get(s.key) ?? 0).toLocaleString()}</b>
              </li>
            ))}
          </ol>
        </Section>
        <div className="plate ac-week">
          {(
            [
              [count((k) => k === 'encode.stored'), 'new memories'],
              [count((k) => k === 'encode.reinforced'), 'reinforced'],
              [count((k) => k.startsWith('reflex.')), 'reflexes fired'],
            ] as const
          ).map(([n, label]) => (
            <p key={label}>
              <strong>
                <Count value={n} />
              </strong>
              {label}
            </p>
          ))}
        </div>
        <div className="pg-2">
          <ContextWindow ev={wm} />
          <Section plate title="Steps" note={isReplay ? 'Demo replay.' : undefined}>
            {described.length === 0 ? (
              <p className="pg-dim">Waiting for the next step. It shows up here when a command fails or the brain learns something.</p>
            ) : (
              <ol className="ac-feed">
                {[...described]
                  .reverse()
                  .slice(0, 40)
                  .map(({ e, stage, text }) => (
                    <li key={e.seq} className={stage === 'Recall' ? 'is-recall' : ''}>
                      <div className="ac-top">
                        <b>{stage}</b>
                        <time>{new Date(e.recordedAt).toLocaleTimeString([], { hour12: false })}</time>
                      </div>
                      <p className="ac-text">{text}</p>
                    </li>
                  ))}
              </ol>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

const SLOTS: { key: string; label: string }[] = [
  { key: 'identity', label: 'Your preferences, always loaded' },
  { key: 'taskFrame', label: 'Facts and patterns for this task' },
  { key: 'queriedLessons', label: 'Past mistakes that match' },
  { key: 'freshLessons', label: 'Learned in the last few sessions' },
  { key: 'openPredictions', label: 'Predictions it is still waiting on' },
];

/** Exactly which memories reached the prompt. */
function ContextWindow({ ev }: { ev?: BrainEvent }) {
  const p = (ev?.payload ?? {}) as Record<string, unknown>;
  const budget = typeof p.tokenBudget === 'number' ? p.tokenBudget : 800;
  const slots = SLOTS.map((s) => ({ ...s, mems: (Array.isArray(p[s.key]) ? (p[s.key] as string[]) : []).map((id) => getMemory(id)).filter(Boolean) as Memory[] }));
  // rough token estimate: ~4 characters per token
  const used = Math.round(slots.flatMap((s) => s.mems).reduce((n, m) => n + m.content.length, 0) / 4);
  return (
    <Section plate title="What the last request loaded">
      {!ev ? (
        <p className="pg-dim">Nothing loaded yet.</p>
      ) : (
        <>
          <Gauge value={used} max={budget} label="tokens, estimated" note={`Room for ${budget.toLocaleString()}`} red={used > budget * 0.9}>
            <Count value={used} />
          </Gauge>
          {slots
            .filter((s) => s.mems.length)
            .map((s) => (
              <div key={s.key} className="ac-slot">
                <p>{s.label}</p>
                <ul className="pg-list">
                  {s.mems.map((m) => (
                    <li key={m.id}>
                      <Link to={`/memories/${m.id}`} className="pg-row" title={TYPE_LABEL[m.type]}>
                        <i className="ac-dot" />
                        <strong className="pg-clamp">{headlineOf(m)}</strong>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </>
      )}
    </Section>
  );
}
