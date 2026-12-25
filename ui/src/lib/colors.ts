import type { EdgeType, MemoryType } from './data';
import type { Memory } from './data';
import { BRAIN_REGIONS, UNASSIGNED_REGION_INDEX, regionIndexFor } from './domain-regions';

/** Color for a memory's domain region (when colorMode === 'domain'). */
export function domainColor(memory: Memory, regionMap: Map<string, number>): string {
  const ri = regionIndexFor(memory, regionMap);
  return BRAIN_REGIONS[ri].color;
}

/**
 * Semantic color maps. The meanings are fixed; the hues are tuned to sit with the
 * RealHax palette (Night/Canvas surfaces, Steel text, Signal Red accent) instead of neon.
 */

export const TYPE_COLORS: Record<MemoryType, string> = {
  user_preference: '#6ea8fe', // ice blue
  task_pattern: '#22c55e', // solve green
  codebase_fact: '#f5b342', // amber
  lesson_learned: '#fa2f4c', // signal red
  session_summary: '#a78bfa', // violet
  contextual_note: '#9ba5a7', // muted steel
};

export const TYPE_NICKNAMES: Record<MemoryType, string> = {
  user_preference: 'ice blue',
  task_pattern: 'solve green',
  codebase_fact: 'amber',
  lesson_learned: 'signal red',
  session_summary: 'violet',
  contextual_note: 'muted steel',
};

export const EDGE_COLORS: Record<EdgeType, string> = {
  reinforces: '#22c55e',
  contradicts: '#fa2f4c',
  extends: '#6ea8fe',
  exception_to: '#f5b342',
  derived_from: '#a78bfa',
};

export type WeightTier = 'strong' | 'medium' | 'weak' | 'archive';

export const WEIGHT_TIERS: Record<
  Exclude<WeightTier, 'archive'>,
  { min: number; color: string; label: string }
> = {
  strong: { min: 0.5, color: '#22c55e', label: 'Strong' },
  medium: { min: 0.25, color: '#f5b342', label: 'Stable' },
  weak: { min: 0, color: '#ff6b80', label: 'Fading' },
};

export const ARCHIVE_THRESHOLD = 0.05;
export const ARCHIVE_COLOR = '#fa2f4c'; // below the auto-archive threshold

export function weightTier(weight: number): WeightTier {
  if (weight < ARCHIVE_THRESHOLD) return 'archive';
  if (weight > 0.5) return 'strong';
  if (weight > 0.25) return 'medium';
  return 'weak';
}

export function weightColor(weight: number): string {
  const tier = weightTier(weight);
  if (tier === 'archive') return ARCHIVE_COLOR;
  return WEIGHT_TIERS[tier].color;
}

export function weightLabel(weight: number): string {
  const tier = weightTier(weight);
  if (tier === 'archive') return 'Archiving';
  return WEIGHT_TIERS[tier].label;
}

export type InhibitionLevel = 'off' | 'warn' | 'rewrite' | 'block';

export const INHIBITION_COLORS: Record<InhibitionLevel, string> = {
  off: '#9ba5a7',
  warn: '#f5b342',
  rewrite: '#fb8a3c',
  block: '#fa2f4c',
};

export type PredictionErrorLevel = 'low' | 'med' | 'high';

export const PREDICTION_ERROR_COLORS: Record<PredictionErrorLevel, string> = {
  low: '#22c55e',
  med: '#f5b342',
  high: '#fa2f4c',
};

export const SCOPE_COLORS = {
  project: '#cdd7dc',
  global: '#a78bfa',
} as const;

/** Core theme tokens: RealHax brand v1.1 (mirrors the CSS variables in index.css). */
export const THEME = {
  void: '#0b0f14', // Night
  space: '#131a20', // Canvas
  arc: '#fa2f4c', // Signal Red
  arcSoft: '#ff6b80',
  arcDim: '#ab2b41', // Ember
  reactor: '#f5b342',
  danger: '#ff4d66',
  ok: '#22c55e', // Solve Green
  textHi: '#f4f2ee', // Bone
  textMid: '#cdd7dc', // Steel
  textDim: '#8b959b', // Muted
  line: '#252a34', // Graphite
  ice: '#dce8f8', // Ice glow
} as const;
