/** When memories were saved, in equal steps from the first one to now. Counted from the stored records only. */
import type { Memory } from './data';

export interface TimeStep {
  /** End of the step, ms. */
  end: number;
  /** Saved in this step. */
  saved: number;
  /** Saved up to its end. */
  total: number;
}

const HOUR = 3_600_000;

/** `steps` equal steps. A brain younger than that many hours gets hourly steps, so one busy hour is not the whole chart. */
export function timeSteps(memories: Pick<Memory, 'createdAt'>[], steps = 72, now = Date.now()): TimeStep[] {
  const times = memories.map((m) => Date.parse(m.createdAt)).filter((t) => t <= now);
  if (!times.length) return [];
  const first = times.reduce((a, b) => Math.min(a, b));
  const size = Math.max(HOUR, (now - first) / steps);
  const start = now - size * steps;
  const saved = new Array<number>(steps).fill(0);
  for (const t of times) saved[Math.min(steps - 1, Math.max(0, Math.floor((t - start) / size)))]++;
  let total = 0;
  return saved.map((n, i) => ({ end: start + size * (i + 1), saved: n, total: (total += n) }));
}
