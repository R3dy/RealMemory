import type { Memory } from "./types";

/**
 * Compute the composite weight of a memory.
 * Weight = recencyFactor * relevanceFactor * frequencyFactor * confidenceFactor
 * Each factor is in [0, 1]. The product is also in [0, 1].
 *
 * Frequency uses a 0.5 baseline so a brand-new memory (0 accesses, 0 reinforcements)
 * gets frequencyFactor = 0.5, not 0 — ensuring fresh memories have non-zero weight.
 */
export function computeWeight(
  memory: Pick<Memory, "createdAt" | "accessCount" | "reinforcementCount" | "confidence">,
  relevanceScore: number,
  config: { decayHalfLifeDays: number },
): number {
  const recencyFactor = computeRecencyFactor(memory.createdAt, config.decayHalfLifeDays);
  const relevanceFactor = clamp01(relevanceScore);
  const frequencyFactor = computeFrequencyFactor(memory.accessCount, memory.reinforcementCount);
  const confidenceFactor = clamp01(memory.confidence);
  return clamp01(recencyFactor * relevanceFactor * frequencyFactor * confidenceFactor);
}

/**
 * What comes first in recall: how well a memory fits the question, and only
 * then how much it is used. Weight counts softly, because multiplying by it in
 * full let a few often-used memories push out the one that answers the
 * question, and every such recall raised their weight again. Softer still
 * (0.1) did not put the best memory first more often in a blind test.
 */
export function recallScore(relevance: number, weight: number): number {
  return clamp01(relevance) * clamp01(weight) ** 0.3;
}

/**
 * Recency factor using exponential decay.
 * recencyFactor = exp(-ageDays / decayDays)
 * A 0-day-old memory -> factor = 1.0
 * A memory aged decayDays -> factor = exp(-1) ~= 0.368
 * It halves every decayDays * ln 2 days: 62 for the default of 90. The setting
 * is called `decayHalfLifeDays`, but it is the time constant, not the half-life.
 *
 * @param now Optional reference time (defaults to Date.now()). Injected by
 *            callers that need deterministic decay (e.g. affect decay tests).
 */
export function computeRecencyFactor(
  createdAt: string,
  decayDays: number,
  now: Date = new Date(),
): number {
  const ageMs = now.getTime() - new Date(createdAt).getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  return Math.exp(-ageDays / decayDays);
}

/**
 * Frequency factor using logarithmic scaling (diminishing returns) with a 0.5 baseline.
 * frequencyFactor = 0.5 + 0.5 * (log(1 + accessCount + reinforcementCount) / log(1 + maxExpected))
 * A new memory (0,0) → 0.5 (baseline, not zero)
 * A memory accessed ~100 times → ~1.0
 */
export function computeFrequencyFactor(accessCount: number, reinforcementCount: number): number {
  const maxExpected = 100;
  const ratio = Math.log(1 + accessCount + reinforcementCount) / Math.log(1 + maxExpected);
  return clamp01(0.5 + 0.5 * ratio);
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
