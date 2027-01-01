/**
 * Shared memory semantics for the UI: strength tiers, decay forecast,
 * plain-language labels. Pure functions, no React.
 *
 * Decay mirrors the store (`src/weighting.ts`): unused, a memory keeps
 * exp(-days / 90) of its weight, so it halves about every 62 days, and below
 * 0.05 it is archived. `tests/decay-model.test.ts` holds the two together.
 */
import type { EdgeType, Memory, MemoryType } from './data';

let decayDays = 90;
let archiveBelow = 0.05;
/** Ids the store never archives for age. Until it says which, every preference. */
let ageless: ReadonlySet<string> | null = null;
const DAY = 86_400_000;

/** Take over the store's own settings, sent with the memories. Anything unusable is ignored. */
export function setDecay(d?: { days?: unknown; archiveBelow?: unknown; ageless?: unknown }): void {
  if (typeof d?.days === 'number' && d.days > 0) decayDays = d.days;
  if (typeof d?.archiveBelow === 'number' && d.archiveBelow > 0 && d.archiveBelow < 1) archiveBelow = d.archiveBelow;
  ageless = Array.isArray(d?.ageless) ? new Set(d.ageless) : null;
}

/** The weight below which the store archives a memory. */
export function archiveLine(): number {
  return archiveBelow;
}

/** Days without use until a memory has lost half its weight. */
export function halfLifeDays(): number {
  return decayDays * Math.LN2;
}

/**
 * How strong a memory is today. Every memory weakens when it isn't used, so
 * the words describe the level, not a direction: a new one can start out weak.
 */
export type Strength = 'strong' | 'medium' | 'weak' | 'archived';

export function strengthOf(m: Pick<Memory, 'weight' | 'status'>): Strength {
  if (m.status === 'archived') return 'archived';
  if (m.weight >= 0.66) return 'strong';
  if (m.weight >= 0.33) return 'medium';
  return 'weak';
}

export const STRENGTH_COLOR: Record<Strength, string> = {
  strong: '#e9eef1',
  medium: '#97a3ab',
  weak: '#ff6b80',
  archived: '#6b7380',
};

export const STRENGTH_LABEL: Record<Strength, string> = {
  strong: 'Strong',
  medium: 'Medium',
  weak: 'Weak',
  archived: 'Archived',
};

/** True for what a person asked for, and for what replaced it: it holds until someone changes it. */
export function neverFades(m: Pick<Memory, 'id' | 'type'>): boolean {
  return ageless ? ageless.has(m.id) : m.type === 'user_preference';
}

/** Days until the weight crosses the archive line if nobody uses it again. `null` when that won't happen or already has. */
export function daysUntilArchive(m: Pick<Memory, 'id' | 'weight' | 'status' | 'type'>): number | null {
  if (m.status === 'archived' || neverFades(m)) return null;
  if (m.weight <= archiveBelow) return 0;
  return Math.log(m.weight / archiveBelow) * decayDays;
}

/** Projected weight `days` from now with no further recalls. */
export function projectedWeight(weight: number, days: number): number {
  return weight * Math.exp(-days / decayDays);
}

/** "Recent": recalled, added or changed within this many hours (all three set `updatedAt`). */
export const RECENT_HOURS = 6;
export const RECENT_LABEL = `Recalled, added or changed in the last ${RECENT_HOURS} hours`;

export function isRecent(m: Pick<Memory, 'updatedAt'>, now = Date.now(), hours = RECENT_HOURS): boolean {
  return now - new Date(m.updatedAt).getTime() < hours * 3_600_000;
}

export const TYPE_LABEL: Record<MemoryType, string> = {
  user_preference: 'Preference',
  task_pattern: 'Pattern',
  codebase_fact: 'Codebase fact',
  lesson_learned: 'Lesson',
  session_summary: 'Session',
  contextual_note: 'Note',
  self_model: 'Self-model',
};

export const TYPE_HINT: Record<MemoryType, string> = {
  user_preference: 'How you like things done',
  task_pattern: 'A repeatable way of working',
  codebase_fact: 'Something true about the code',
  lesson_learned: 'A mistake it will not repeat',
  session_summary: 'What happened in a session',
  contextual_note: 'Background worth keeping',
  self_model: 'How the agent sees itself',
};

/**
 * One colour per type, in three families like `TONE_COLOR`: ice for what
 * happened, gold for what is true, bone for how to do things. Red stays free
 * for what just happened or needs attention. A name always stands next to it.
 */
export const TYPE_COLOR: Record<MemoryType, string> = {
  session_summary: '#5db6e6',
  contextual_note: '#2b6794',
  codebase_fact: '#ffb23e',
  user_preference: '#ff6a35',
  self_model: '#8a5420',
  task_pattern: '#f4f2ee',
  lesson_learned: '#a9a19e',
};

export const TYPE_ORDER: MemoryType[] = [
  'lesson_learned',
  'user_preference',
  'codebase_fact',
  'task_pattern',
  'session_summary',
  'contextual_note',
  'self_model',
];

export const EDGE_LABEL: Record<EdgeType, string> = {
  reinforces: 'Reinforces',
  contradicts: 'Contradicts',
  extends: 'Extends',
  exception_to: 'Exception to',
  derived_from: 'Derived from',
};

export function relativeTime(isoOrMs: string | number, now = Date.now()): string {
  const t = typeof isoOrMs === 'number' ? isoOrMs : new Date(isoOrMs).getTime();
  const diff = now - t;
  const abs = Math.abs(diff);
  const future = diff < 0;
  const fmt = (n: number, unit: string) => (future ? `in ${n}${unit}` : `${n}${unit} ago`);
  if (abs < 60_000) return 'just now';
  if (abs < 3_600_000) return fmt(Math.round(abs / 60_000), 'm');
  if (abs < DAY) return fmt(Math.round(abs / 3_600_000), 'h');
  if (abs < 60 * DAY) return fmt(Math.round(abs / DAY), 'd');
  return fmt(Math.round(abs / (30 * DAY)), 'mo');
}

export function formatDate(iso: string | number): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Short, readable headline for a memory (lessons lead with the lesson). */
export function headlineOf(m: Memory): string {
  if (m.type === 'lesson_learned' && typeof m.metadata?.lesson === 'string') return m.metadata.lesson;
  return m.content;
}
