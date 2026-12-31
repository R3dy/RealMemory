export type SystemKey = 'episodic' | 'semantic' | 'procedural' | 'working';

/**
 * How the seven stored memory types group into the four memory systems the
 * Studio shows. Presentation only: it mirrors MEMORY_SYSTEMS on the server.
 * "Working" is not a stored type; it is what an agent was last given: its
 * latest recall, or its latest turn when the OpenCode plugin reported one.
 */
export const SYSTEM_TYPES: Record<Exclude<SystemKey, 'working'>, string[]> = {
  episodic: ['session_summary', 'contextual_note'],
  semantic: ['codebase_fact', 'user_preference', 'self_model'],
  procedural: ['task_pattern', 'lesson_learned'],
};

export function systemOf(type: string): SystemKey {
  for (const [k, types] of Object.entries(SYSTEM_TYPES)) if (types.includes(type)) return k as SystemKey;
  return 'episodic';
}

export const SYSTEM_ORDER: SystemKey[] = ['episodic', 'semantic', 'procedural', 'working'];

/** Product copy for each system (from the approved design), not data. */
export const SYSTEM_COPY: Record<SystemKey, { label: string; region: string; small: string; state: string; title: [string, string]; description: string; icon: string }> = {
  episodic: {
    label: 'EPISODIC MEMORY',
    region: 'Episodic memory',
    small: 'What happened',
    state: 'Session summaries and notes',
    title: ['Every lesson', 'leaves a trace.'],
    description: 'Session summaries and situational notes: what happened, when, and in which project.',
    icon: 'fingerprint',
  },
  semantic: {
    label: 'SEMANTIC MEMORY',
    region: 'Semantic memory',
    small: 'What is true',
    state: 'Facts, preferences and self-model',
    title: ['What your agents', 'know for a fact.'],
    description: 'Facts about your projects, how you like things done, and what agents noted about themselves.',
    icon: 'globe',
  },
  procedural: {
    label: 'PROCEDURAL MEMORY',
    region: 'Procedural memory',
    small: 'How to do things',
    state: 'Lessons, patterns and rules',
    title: ['Knowing how.', 'And knowing why.'],
    description: 'Lessons from what worked and what failed, ways to do recurring tasks, and the rules RealMemory believes.',
    icon: 'layers',
  },
  working: {
    label: 'LAST RECALL',
    region: 'Last recall',
    small: 'What an agent just got',
    state: 'Given to an agent',
    title: ['The right memory.', 'At the right time.'],
    description: 'The memories an agent got the last time it asked.',
    icon: 'pulse',
  },
};

export function shortId(id: string): string {
  return id.length > 8 ? id.slice(-6) : id;
}

export function codeFor(m: { id: string; type: string }): string {
  const prefix: Record<string, string> = {
    session_summary: 'EP',
    contextual_note: 'EP',
    codebase_fact: 'F',
    user_preference: 'P',
    self_model: 'S',
    task_pattern: 'K',
    lesson_learned: 'L',
  };
  return `${prefix[m.type] ?? 'M'}-${shortId(m.id)}`;
}

/** Split content into a headline (first sentence) and the rest. */
export function splitContent(content: string): { head: string; rest: string } {
  const t = content.replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.{12,140}?[.!?])\s+(.*)$/);
  if (m) return { head: m[1], rest: m[2] };
  if (t.length <= 110) return { head: t, rest: '' };
  const cut = t.lastIndexOf(' ', 100);
  return { head: `${t.slice(0, cut > 40 ? cut : 100)}…`, rest: t };
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);
export const fmtPct = (n: number, d: number) => (d > 0 ? pct(n, d).toFixed(1) : '—');
