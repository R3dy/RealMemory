/**
 * When a memory's neuron fires. Real cells that are used a lot fire a lot, so
 * here the rhythm is the memory's own record: the more often agents recalled
 * it, the shorter the pause, and a memory nobody ever recalled stays silent.
 * The rhythm is fixed per memory. Nothing here is random.
 */
export interface Firing {
  /** Seconds between two firings. 0 never fires. */
  every: number;
  /** Seconds into its rhythm when the clock starts, so they don't all fire at once. */
  offset: number;
}

export const NEVER: Firing = { every: 0, offset: 0 };

/** Longest pause: a memory recalled once. */
const SLOWEST_S = 13;
/** Shortest pause, however often it was used. */
const FASTEST_S = 1.7;

export function firingOf(id: string, uses: number): Firing {
  if (!(uses > 0)) return NEVER;
  const h = hash(id);
  // A little of its own, so equal counts drift apart.
  const own = 0.85 + ((h >>> 16) / 0xffff) * 0.3;
  const every = Math.max(FASTEST_S, SLOWEST_S / Math.sqrt(uses)) * own;
  return { every, offset: ((h & 0xffff) / 0xffff) * every };
}

/** FNV-1a. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  // Ids of memories saved together differ only in the last letters: mix those through.
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}
