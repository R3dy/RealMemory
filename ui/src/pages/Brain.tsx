import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight, CircleHelp } from 'lucide-react';
import { ActionSheet } from '@/components/mobile/ActionSheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { Hex } from '@/components/memory/parts';
import { getMemory, type Memory } from '@/lib/data';
import { describeEvent, useLiveFeed, useLivePings } from '@/lib/live-events';
import LiveCortex from '@/components/cortex/LiveCortex';
import { TYPE_COLOR, TYPE_LABEL, relativeTime } from '@/lib/memory-model';
import { useBrainStream, type BrainEvent, type LivenessBadge } from '@/lib/use-brain-stream';
import { cn } from '@/lib/utils';

/**
 * LIVE: what the agent is doing with its memory right now. Driven by the real
 * brain event stream; on demo data it plays a labelled scripted replay. The
 * badge reflects real event recency.
 */
const BADGE_CONFIG: Record<LivenessBadge, { label: string; cls: string; hint: string }> = {
  live: { label: 'LIVE', cls: 'is-live', hint: 'Events arriving from your agent' },
  stale: { label: 'STALE', cls: 'is-demo', hint: 'No events for a while' },
  idle: { label: 'IDLE', cls: '', hint: 'Connected, waiting for the agent' },
  empty: { label: 'NO SIGNAL', cls: '', hint: 'No events yet' },
  demo: { label: 'DEMO REPLAY', cls: 'is-demo', hint: 'A scripted replay over the demo memories' },
};

const STAGES = [
  { key: 'Perceive', blurb: 'Reads what you asked for' },
  { key: 'Recall', blurb: 'Loads the memories that matter' },
  { key: 'Predict', blurb: 'Guesses how each step will go' },
  { key: 'Reflex', blurb: 'Stops repeat mistakes' },
  { key: 'Learn', blurb: 'Stores what surprised it' },
  { key: 'Sleep', blurb: 'Merges, decays, tidies up' },
] as const;

const STAGE_COLOR: Record<string, string> = {
  Perceive: '#cdd7dc',
  Recall: '#fa2f4c',
  Predict: '#dce8f8',
  Reflex: '#ab2b41',
  Learn: '#f4f2ee',
  Sleep: '#8c979a',
  Focus: '#929aa6',
  Event: '#929aa6',
};

export default function Brain() {
  const stream = useBrainStream();
  const { events, badge, isReplay } = useLiveFeed(stream);
  const cfg = BADGE_CONFIG[badge];
  const pings = useLivePings(events);
  // Phones lead with what is happening now (totals and the event stream);
  // the explanation of the loop moves behind a help button.
  const isPhone = useIsMobile();
  const [help, setHelp] = useState(false);

  const described = useMemo(() => events.map((e) => ({ e, ...describeEvent(e, getMemory) })), [events]);
  const latest = described[described.length - 1];
  const stageCounts = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of described) c.set(d.stage, (c.get(d.stage) ?? 0) + 1);
    return c;
  }, [described]);

  const wm = useMemo(() => [...events].reverse().find((e) => e.kind === 'wm.assembled'), [events]);
  const totals = useMemo(
    () => ({
      recalled: events.filter((e) => e.kind === 'wm.assembled').reduce((n, e) => n + (Array.isArray(e.payload.delivered) ? (e.payload.delivered as unknown[]).length : 0), 0),
      learned: events.filter((e) => e.kind === 'encode.stored').length,
      reinforced: events.filter((e) => e.kind === 'encode.reinforced').length,
      reflexes: events.filter((e) => e.kind.startsWith('reflex.')).length,
    }),
    [events],
  );

  const loop = (
    <ol className="relative grid grid-cols-3 gap-y-8 lg:grid-cols-6">
      <span className="pointer-events-none absolute left-[8%] right-[8%] top-[27px] hidden h-px bg-[linear-gradient(90deg,transparent,#30363f_8%,#30363f_92%,transparent)] lg:block" />
      {STAGES.map((s, i) => {
        const active = latest?.stage === s.key;
        const n = stageCounts.get(s.key) ?? 0;
        return (
          <li key={s.key} className="relative flex flex-col items-center text-center">
            <span className="relative grid h-14 w-14 place-items-center">
              <svg viewBox="0 0 56 50" className="absolute inset-0 m-auto h-[50px] w-14" aria-hidden>
                <path
                  d="M14 1h28l13 24-13 24H14L1 25z"
                  fill={active ? 'rgba(250,47,76,0.14)' : '#101318'}
                  stroke={active ? '#fa2f4c' : '#30363f'}
                  strokeWidth={1.4}
                  style={{ filter: active ? 'drop-shadow(0 0 10px rgba(250,47,76,0.55))' : undefined, transition: 'all .4s' }}
                />
              </svg>
              <span className={cn('rm-mono relative text-[12px]', active ? 'text-hi' : 'text-dim')}>{String(i + 1).padStart(2, '0')}</span>
            </span>
            <span className={cn('mt-3 text-[14.5px] font-semibold', active ? 'text-hi' : 'text-steel')}>{s.key}</span>
            <span className="mt-1 max-w-[150px] text-[12.5px] leading-snug text-faint">{s.blurb}</span>
            <span className="rm-mono mt-2 text-[11px] text-dim">{n} event{n === 1 ? '' : 's'}</span>
          </li>
        );
      })}
    </ol>
  );

  const totalsGrid = (
    <section className={cn('grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-line bg-line lg:grid-cols-4', isPhone ? 'mt-6' : 'mt-12')}>
      <Total label="Memories recalled" value={totals.recalled} />
      <Total label="New memories" value={totals.learned} />
      <Total label="Reinforced" value={totals.reinforced} />
      <Total label="Reflexes fired" value={totals.reflexes} accent />
    </section>
  );

  const streamCard = (
    <section className={cn('rm-card flex flex-col overflow-hidden', isPhone ? 'mt-6' : 'min-h-[420px]')}>
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="text-[15px] font-semibold text-hi">Event stream</h2>
        <span className="rm-label">{isReplay ? 'demo replay' : `${events.length} buffered`}</span>
      </header>
      {described.length === 0 ? (
        <Empty />
      ) : (
        <ol className={cn('flex-1 px-2 py-2', isPhone ? '' : 'max-h-[560px] overflow-y-auto')}>
          {[...described]
            .reverse()
            .slice(0, isPhone ? 40 : undefined)
            .map(({ e, stage, text }, i) =>
              isPhone ? (
                <li key={e.seq} className={cn('flex flex-col gap-1 rounded-[10px] px-3 py-3 text-[14px]', i === 0 && 'bg-[rgba(250,47,76,0.05)]')}>
                  <span className="flex items-center gap-2">
                    <span className="rm-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: STAGE_COLOR[stage] }}>
                      {stage}
                    </span>
                    <span className="rm-mono ml-auto text-[11px] text-faint">{e.recordedAt.slice(11, 19)}</span>
                  </span>
                  <span className={cn('leading-snug', i === 0 ? 'text-hi' : 'text-steel')}>{text}</span>
                </li>
              ) : (
                <li key={e.seq} className={cn('grid grid-cols-[64px_76px_1fr] items-baseline gap-2 rounded-[10px] px-3 py-2.5 text-[13px]', i === 0 && 'bg-[rgba(250,47,76,0.05)]')}>
                  <span className="rm-mono text-[11px] text-faint">{e.recordedAt.slice(11, 19)}</span>
                  <span className="rm-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: STAGE_COLOR[stage] }}>
                    {stage}
                  </span>
                  <span className={cn('leading-snug', i === 0 ? 'text-hi' : 'text-steel')}>{text}</span>
                </li>
              ),
            )}
        </ol>
      )}
    </section>
  );

  const cortex = <LiveCortex pings={pings} caption={latest ? { stage: latest.stage, text: latest.text, color: STAGE_COLOR[latest.stage] ?? '#929aa6' } : null} replay={isReplay} />;
  const signal = (
    <span className={cn('rm-chip h-9 px-3.5 text-[11.5px] tracking-[0.12em]', cfg.cls)} title={cfg.hint}>
      <i className={badge === 'live' ? 'animate-pulse' : ''} />
      {cfg.label}
    </span>
  );

  if (isPhone) {
    return (
      <div className="safe-bottom w-full px-4 pb-12 pt-5">
        <header>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="rm-eyebrow">Live recall</p>
              <h1 className="rm-display mt-3 text-[28px] leading-[1.05]">
                What your agent is thinking<span className="dot">.</span>
              </h1>
            </div>
            <button type="button" className="rm-touch-btn mt-1" onClick={() => setHelp(true)} aria-label="How the loop works" aria-haspopup="dialog">
              <CircleHelp size={19} />
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
            {signal}
            <span className="text-[13px] text-dim">{cfg.hint}</span>
          </div>
        </header>
        {totalsGrid}
        {streamCard}
        {cortex}
        <div className="mt-6">
          <ContextWindow ev={wm} />
        </div>
        <ActionSheet open={help} onClose={() => setHelp(false)} title="How the loop works">
          <p className="text-[15px] leading-[1.6] text-steel">
            Every request runs through the same loop. Watch it recall what matters, catch a repeat mistake before it happens, and write down what it learned.
          </p>
          <ol className="mt-5 flex flex-col gap-3">
            {STAGES.map((st, i) => {
              const n = stageCounts.get(st.key) ?? 0;
              return (
                <li key={st.key} className="flex items-start gap-3 rounded-[12px] border border-line bg-[#192029] px-4 py-3">
                  <span className="rm-mono mt-[3px] text-[12px] text-dim">{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-[15px] font-semibold text-hi">{st.key}</b>
                    <span className="text-[13.5px] text-dim">{st.blurb}</span>
                  </span>
                  <span className="rm-mono mt-[3px] text-[11.5px] text-faint">{n} event{n === 1 ? '' : 's'}</span>
                </li>
              );
            })}
          </ol>
        </ActionSheet>
      </div>
    );
  }

  return (
    <div className="safe-bottom mx-auto w-full max-w-[1320px] px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-[720px]">
          <p className="rm-eyebrow">Live recall</p>
          <h1 className="rm-display mt-4 text-[clamp(34px,4.6vw,60px)]">
            What your agent is thinking<span className="dot">.</span>
          </h1>
          <p className="mt-4 max-w-[560px] text-[15px] leading-[1.65] text-dim">
            Every request runs through the same loop. Watch it recall what matters, catch a repeat mistake before it happens, and write down what it learned.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          {signal}
          <span className="text-[12.5px] text-faint">{cfg.hint}</span>
        </div>
      </header>

      {/* the cortex, firing as events arrive */}
      {cortex}

      {/* the loop */}
      <section className="mt-10">{loop}</section>

      {/* totals */}
      {totalsGrid}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <ContextWindow ev={wm} />
        {streamCard}
      </div>
    </div>
  );
}

function Total({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="bg-surface px-5 py-5">
      <p className="rm-label">{label}</p>
      <p className={cn('rm-num mt-2 text-[34px] leading-none', accent && 'text-red')}>{value}</p>
    </div>
  );
}

const SLOTS: { key: string; label: string; hint: string }[] = [
  { key: 'identity', label: 'Who you are', hint: 'Your preferences, always loaded' },
  { key: 'taskFrame', label: 'This task', hint: 'Facts and patterns for the request' },
  { key: 'queriedLessons', label: 'Lessons it looked up', hint: 'Past mistakes that match' },
  { key: 'freshLessons', label: 'Fresh lessons', hint: 'Learned in the last few sessions' },
  { key: 'openPredictions', label: 'Open predictions', hint: 'Bets it is still waiting on' },
];

/** Letta-style context viewer: exactly which memories reached the prompt. */
function ContextWindow({ ev }: { ev?: BrainEvent }) {
  const p = (ev?.payload ?? {}) as Record<string, unknown>;
  const budget = typeof p.tokenBudget === 'number' ? p.tokenBudget : 800;
  const slots = SLOTS.map((s) => ({
    ...s,
    mems: (Array.isArray(p[s.key]) ? (p[s.key] as string[]) : []).map((id) => getMemory(id)).filter(Boolean) as Memory[],
  }));
  const all = slots.flatMap((s) => s.mems);
  // rough token estimate: ~4 characters per token
  const used = Math.round(all.reduce((n, m) => n + m.content.length, 0) / 4);
  const pct = Math.min(1, used / budget);

  return (
    <section className="rm-card overflow-hidden">
      <header className="border-b border-line px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-hi">In the agent's context now</h2>
          {ev && <span className="rm-label">{relativeTime(ev.recordedAt)}</span>}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="rm-meter h-[6px] flex-1">
            <span style={{ width: `${pct * 100}%`, background: pct > 0.9 ? '#ab2b41' : '#fa2f4c' }} />
          </div>
          <span className="rm-mono shrink-0 text-[11.5px] text-dim">
            ~{used} / {budget} tokens
          </span>
        </div>
      </header>
      {!ev ? (
        <Empty text="Nothing loaded yet. The next request your agent handles will show here." />
      ) : (
        <div className="divide-y divide-line">
          {slots
            .filter((s) => s.mems.length)
            .map((s) => (
              <div key={s.key} className="px-5 py-4">
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <p className="text-[13px] font-semibold text-steel">{s.label}</p>
                  <p className="text-[12px] text-faint">{s.hint}</p>
                </div>
                <ul className="flex flex-col gap-1">
                  {s.mems.map((m) => (
                    <li key={m.id}>
                      <Link to={`/memories/${m.id}`} className="group flex items-start gap-3 rounded-[10px] px-2 py-1.5 hover:bg-surface-2">
                        <i className="mt-[7px] h-2 w-2 shrink-0 rotate-45 rounded-[2px]" style={{ background: TYPE_COLOR[m.type] }} title={TYPE_LABEL[m.type]} />
                        <span className="line-clamp-2 flex-1 text-[13.5px] leading-snug text-dim group-hover:text-hi">{m.content}</span>
                        <ArrowUpRight size={13} className="mt-1 shrink-0 text-faint opacity-0 group-hover:opacity-100" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

function Empty({ text = 'Waiting for your agent. Start a session in OpenCode and events will stream in here.' }: { text?: string }) {
  return (
    <div className="grid flex-1 place-items-center px-6 py-14 text-center">
      <div>
        <Hex size={26} fill="#252a34" className="mx-auto" />
        <p className="mx-auto mt-4 max-w-[320px] text-[13.5px] leading-relaxed text-dim">{text}</p>
      </div>
    </div>
  );
}
