/**
 * Live feed for the Field and Live screens.
 *
 * With a running RealMemory server the events come from the real brain
 * stream (useBrainStream). With demo data there is no server, so a scripted
 * replay plays a fixed, labelled sequence of the same event kinds over the
 * demo memories. Nothing here is random: the replay is the same every time
 * and the UI marks it as a demo.
 */
import { useEffect, useRef, useState } from 'react';
import { MEMORIES, getDataSourceInfo, type Memory } from './data';
import type { BrainEvent, LivenessBadge } from './use-brain-stream';

interface Step {
  kind: string;
  payload: (ctx: ScriptCtx) => Record<string, unknown>;
}

interface ScriptCtx {
  domain: string;
  ask: string;
  pick: (filter: (m: Memory) => boolean, n: number, offset?: number) => Memory[];
}

const SESSIONS: { domain: string; ask: string; intent: string; tool: string }[] = [
  { domain: 'auth', ask: 'Add rate limiting to the login route', intent: 'implement', tool: 'edit' },
  { domain: 'postgres', ask: 'Why is the memories query slow on big projects?', intent: 'investigate', tool: 'bash' },
  { domain: 'testing', ask: 'Fix the flaky recall test in CI', intent: 'debug', tool: 'bash' },
  { domain: 'react', ask: 'Split the graph page into smaller components', intent: 'refactor', tool: 'edit' },
];

const STEPS: Step[] = [
  { kind: 'perceive.intent', payload: (c) => ({ intent: 'implement', textSnippet: c.ask }) },
  {
    kind: 'wm.assembled',
    payload: (c) => {
      const task = c.pick((m) => m.domain === c.domain && m.status === 'active' && m.type !== 'lesson_learned', 4);
      const lessons = c.pick((m) => m.domain === c.domain && m.type === 'lesson_learned' && m.status === 'active', 2);
      const fresh = c.pick((m) => m.type === 'lesson_learned' && m.status === 'active', 1, 3);
      const identity = c.pick((m) => m.type === 'user_preference' && m.status === 'active', 2);
      const ids = (l: Memory[]) => l.map((m) => m.id);
      return {
        delivered: [...ids(identity), ...ids(task), ...ids(lessons), ...ids(fresh)],
        identity: ids(identity),
        taskFrame: ids(task),
        queriedLessons: ids(lessons),
        freshLessons: ids(fresh),
        openPredictions: [],
        tokenBudget: 800,
        deliveredThisTurn: true,
      };
    },
  },
  { kind: 'predict.made', payload: () => ({ tool: 'bash', willSucceed: true, confidence: 0.82 }) },
  {
    kind: 'reflex.fire',
    payload: (c) => {
      const [l] = c.pick((m) => m.type === 'lesson_learned' && m.domain === c.domain, 1);
      return { memoryId: l?.id, tool: 'bash', note: (l?.metadata?.lesson as string) ?? 'Check before running', action: 'warn' };
    },
  },
  { kind: 'predict.resolved', payload: () => ({ tool: 'bash', willSucceed: true, actualSuccess: false, surprise: 0.74, bin: 'high' }) },
  {
    kind: 'encode.stored',
    payload: (c) => {
      const [m] = c.pick((x) => x.type === 'lesson_learned' && x.domain === c.domain, 1, 1);
      return { memoryId: m?.id, type: 'lesson_learned', tool: 'bash' };
    },
  },
  { kind: 'arousal.change', payload: () => ({ arousal: 0.46 }) },
  {
    kind: 'encode.reinforced',
    payload: (c) => {
      const [m] = c.pick((x) => x.domain === c.domain && x.type === 'codebase_fact', 1);
      return { memoryId: m?.id, tool: 'read' };
    },
  },
  {
    kind: 'encode.stored',
    payload: (c) => {
      const [m] = c.pick((x) => x.domain === c.domain && x.type === 'session_summary', 1);
      return { memoryId: m?.id, type: 'session_summary', tool: 'session' };
    },
  },
  { kind: 'decay.run', payload: () => ({ ran: true, intervalHours: 6 }) },
  { kind: 'consolidate.cluster', payload: () => ({ rulesSynthesized: 1 }) },
];

const STEP_MS = 2600;

function makeCtx(session: number): ScriptCtx {
  const s = SESSIONS[session % SESSIONS.length];
  // Some demo memories say the same thing: one of each is enough.
  const said = new Set<string>();
  const pool = [...MEMORIES].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id)).filter((m) => !said.has(m.content) && said.add(m.content));
  return {
    domain: s.domain,
    ask: s.ask,
    pick: (filter, n, offset = 0) => {
      const hits = pool.filter(filter);
      const fallback = hits.length ? hits : pool.filter((m) => m.status === 'active');
      return fallback.slice(offset, offset + n);
    },
  };
}

/**
 * Wraps the real stream. Pass the real stream's events + badge; returns the
 * same shape, swapping in the scripted replay only when the UI is on demo data
 * and the server sent nothing.
 */
export function useLiveFeed(real: { events: BrainEvent[]; badge: LivenessBadge }, enabled = true) {
  const demo = getDataSourceInfo().mode === 'demo' && real.events.length === 0;
  const [replay, setReplay] = useState<BrainEvent[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    if (!demo || !enabled) return;
    let step = 0;
    let session = 0;
    let ctx = makeCtx(session);
    const tick = () => {
      const s = STEPS[step];
      const payload = s.payload(ctx);
      if (s.kind === 'perceive.intent') {
        const sess = SESSIONS[session % SESSIONS.length];
        payload.intent = sess.intent;
      }
      seq.current += 1;
      const ev: BrainEvent = { seq: seq.current, kind: s.kind, payload, recordedAt: new Date().toISOString() };
      setReplay((prev) => [...prev.slice(-80), ev]);
      step += 1;
      if (step >= STEPS.length) {
        step = 0;
        session += 1;
        ctx = makeCtx(session);
      }
    };
    const first = window.setTimeout(tick, 600);
    const id = window.setInterval(tick, STEP_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [demo, enabled]);

  if (demo) return { events: replay, badge: 'demo' as LivenessBadge, isReplay: true };
  return { events: real.events, badge: real.badge, isReplay: false };
}

/** Memory ids an event touched, for pinging columns on the Field. */
export function memoryIdsOf(ev: BrainEvent): string[] {
  const p = ev.payload;
  if (ev.kind === 'wm.assembled') {
    const d = p.delivered;
    return Array.isArray(d) ? (d as string[]) : [];
  }
  const id = p.memoryId;
  return typeof id === 'string' ? [id] : [];
}

/** Fields the plugin puts on brain event payloads (all optional). */
interface EventPayload {
  memoryId?: string;
  intent?: string;
  textSnippet?: string;
  delivered?: unknown[];
  tool?: string;
  note?: string;
  willSucceed?: boolean;
  confidence?: number;
  actualSuccess?: boolean;
  surprise?: number;
  bin?: string;
  type?: string;
  rulesSynthesized?: number;
  ran?: boolean;
  arousal?: number;
  /** It looks like a failure from another session. Different mistakes can look the same. */
  repeat?: boolean;
  /** A lesson fit it and was right. No agent need have seen that lesson. */
  foreseen?: boolean;
}

/** One plain-English line per event. */
export function describeEvent(ev: BrainEvent, lookup: (id: string) => Memory | undefined): { stage: string; text: string } {
  const p = ev.payload as EventPayload;
  const mem = typeof p.memoryId === 'string' ? lookup(p.memoryId) : undefined;
  const snip = (s?: string, n = 72) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s ?? '');
  switch (ev.kind) {
    case 'perceive.intent':
      return { stage: 'Perceive', text: `New request (${p.intent ?? 'unknown'}): “${snip(p.textSnippet, 64)}”` };
    case 'wm.assembled': {
      const n = Array.isArray(p.delivered) ? p.delivered.length : 0;
      return { stage: 'Recall', text: n ? `Loaded ${n} memories into the agent's context` : 'Checked memory, nothing new to load' };
    }
    case 'reflex.fire':
      return { stage: 'Reflex', text: `Warned before ${p.tool ?? 'a tool call'}: ${snip(p.note, 70)}` };
    case 'reflex.block':
      return { stage: 'Reflex', text: `Blocked a ${p.tool ?? 'tool'} call that broke a known rule` };
    case 'reflex.rewrite':
      return { stage: 'Reflex', text: `Rewrote a ${p.tool ?? 'tool'} call to follow a known rule` };
    case 'reflex.override':
      return { stage: 'Reflex', text: `Agent overrode a reflex on ${p.tool ?? 'a tool'}` };
    case 'predict.made':
      return {
        stage: 'Predict',
        text: `Expects ${p.tool ?? 'the call'} to ${p.willSucceed === false ? 'fail' : 'succeed'} (${Math.round((p.confidence ?? 0) * 100)}% sure)`,
      };
    case 'predict.resolved':
      if (p.repeat !== undefined) {
        const what = p.foreseen ? 'A lesson said it would.' : p.repeat ? 'It looks like a failure from another session.' : 'No other session failed like this.';
        return { stage: 'Predict', text: `${p.tool ?? 'A command'} failed. ${what}` };
      }
      return {
        stage: 'Predict',
        text: `${p.tool ?? 'Call'} ${p.actualSuccess ? 'succeeded' : 'failed'}: ${p.bin ?? 'low'} surprise (${Number(p.surprise ?? 0).toFixed(2)})`,
      };
    case 'learn.asked':
      return { stage: 'Learn', text: `Asked the agent to explain: ${snip(p.note, 80)}` };
    case 'encode.stored':
      return { stage: 'Learn', text: `Stored a new ${String(p.type ?? 'memory').replace('_', ' ')}${mem ? `: ${snip(mem.content, 60)}` : ''}` };
    case 'encode.reinforced':
      return { stage: 'Learn', text: `Reinforced${mem ? `: ${snip(mem.content, 64)}` : ' a memory that proved right'}` };
    case 'consolidate.cluster':
      return { stage: 'Sleep', text: `Merged related lessons into ${p.rulesSynthesized ?? 1} new rule${p.rulesSynthesized === 1 ? '' : 's'}` };
    case 'decay.run':
      return { stage: 'Sleep', text: p.ran ? 'Ran decay: unused memories lost a little weight' : 'Decay skipped (ran recently)' };
    case 'arousal.change':
      return { stage: 'Focus', text: `Focus level now ${Number(p.arousal ?? 0).toFixed(2)}` };
    default:
      return { stage: 'Event', text: ev.kind };
  }
}

/** Older than this did not happen while you watched. */
const JUST_NOW_MS = 15_000;

/** What just happened, out of events that arrived. The stream starts with the ones from before the page opened: history, not news. */
export function newsIn(events: BrainEvent[], now = Date.now()): BrainEvent[] {
  return events.filter((e) => now - Date.parse(e.recordedAt) < JUST_NOW_MS);
}

/**
 * Memory id -> when the brain stream last touched it (ms), for lighting up
 * cells. Entries expire after a few seconds.
 */
export function useLivePings(events: BrainEvent[]) {
  const [pings, setPings] = useState<Map<string, number>>(new Map());
  const lastSeq = useRef(0);
  useEffect(() => {
    const fresh = events.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    const t = Date.now();
    const news = newsIn(fresh, t);
    if (!news.length) return;
    setPings((prev) => {
      const next = new Map(prev);
      for (const ev of news) memoryIdsOf(ev).forEach((id, i) => next.set(id, t + i * 90));
      for (const [id, at] of next) if (t - at > 4000) next.delete(id);
      return next;
    });
  }, [events]);
  return pings;
}
