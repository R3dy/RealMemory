/**
 * Shared memory semantics for the UI: strength tiers, decay forecast,
 * plain-language labels. Pure functions, no React.
 *
 * Decay model mirrors the store: exponential decay with a 30-day half-life,
 * and memories below 0.05 are archived by the scrub pass.
 */
import type { EdgeType, Memory, MemoryType } from './data';

export const HALF_LIFE_DAYS = 30;
export const ARCHIVE_THRESHOLD = 0.05;
export const LAMBDA = Math.LN2 / HALF_LIFE_DAYS;
const DAY = 86_400_000;

export type Strength = 'strong' | 'stable' | 'fading' | 'archived';

export function strengthOf(m: Pick<Memory, 'weight' | 'status'>): Strength {
  if (m.status === 'archived') return 'archived';
  if (m.weight >= 0.66) return 'strong';
  if (m.weight >= 0.33) return 'stable';
  return 'fading';
}

export const STRENGTH_COLOR: Record<Strength, string> = {
  strong: '#e9eef1',
  stable: '#97a3ab',
  fading: '#ff6b80',
  archived: '#6b7380',
};

export const STRENGTH_LABEL: Record<Strength, string> = {
  strong: 'Strong',
  stable: 'Stable',
  fading: 'Fading',
  archived: 'Archived',
};

/** Days until the weight crosses the archive line if it is never used again. */
export function daysUntilArchive(m: Pick<Memory, 'weight' | 'status'>): number | null {
  if (m.status === 'archived') return null;
  if (m.weight <= ARCHIVE_THRESHOLD) return 0;
  return Math.log(m.weight / ARCHIVE_THRESHOLD) / LAMBDA;
}

/** Projected weight `days` from now with no further recalls. */
export function projectedWeight(weight: number, days: number): number {
  return weight * Math.exp(-LAMBDA * days);
}

/** "In use": touched in the last few hours. */
export const RECENT_HOURS = 6;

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
 * Type colors from the RealHax palette only (no blue/purple/mint category
 * colors): a steel-to-bone ramp, with Signal Red reserved for lessons and
 * Ember for the self-model.
 */
export const TYPE_COLOR: Record<MemoryType, string> = {
  user_preference: '#dce8f8',
  task_pattern: '#f4f2ee',
  codebase_fact: '#b8c3c8',
  lesson_learned: '#fa2f4c',
  session_summary: '#8c979a',
  contextual_note: '#5f6870',
  self_model: '#ab2b41',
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
