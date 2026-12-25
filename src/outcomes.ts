/**
 * Learned success rates (synthetic-purpose Phase 15).
 *
 * `predictOutcome` used to assume every call had a 50% chance of working, so
 * every ordinary success looked surprising and was stored as a lesson. This
 * module tracks how often each tool, and each family of shell command, actually
 * succeeds, so only a real surprise crosses the encode threshold.
 *
 * Reflex path (ADR-010): `successRate` is two Map lookups and arithmetic, no
 * I/O. Loading and saving happen on the deliberative path.
 *
 * Persisted per project as one JSON value in the `meta` table, so there is no
 * schema change.
 */

import type { MemoryStore } from "./store";
import type { ToolCall } from "./reflex";

/** Assumed success rate for a tool never seen before. */
export const DEFAULT_SUCCESS_RATE = 0.85;

/** How many observations the prior is worth. Low, so real evidence wins fast. */
const PRIOR_STRENGTH = 4;

/** Counts are halved past this, so recent behavior outweighs old history. */
const MAX_OBSERVATIONS = 50;

/** Cap on tracked keys; the least recently updated is dropped first. */
const MAX_KEYS = 500;

interface Tally {
  ok: number;
  failed: number;
}

/** Success/failure counts by key. Insertion order is least-recently-updated first. */
export interface OutcomeStats {
  tallies: Map<string, Tally>;
  /** Observations not yet saved, so concurrent processes can merge. */
  unsaved: Map<string, Tally>;
}

export function emptyOutcomeStats(): OutcomeStats {
  return { tallies: new Map(), unsaved: new Map() };
}

/**
 * The family a shell command belongs to: the program, plus its subcommand when
 * it has one. `cd app && FOO=1 npm test -- x` → `npm test`, `ls -la src` → `ls`.
 */
export function commandFamily(command: string): string {
  const segments = command.trim().split(/\s*(?:&&|;|\n)\s*/).filter(Boolean);
  const main = segments.find((s) => !/^(?:cd|export|source|\.|set)(?:\s|$)/.test(s)) ?? segments[0] ?? "";
  const words = main.split(/\s+/).filter((w) => !/^[A-Za-z_]\w*=/.test(w));
  const program = (words[0] ?? "").slice(0, 60);
  const next = words[1] ?? "";
  // A subcommand is a plain word: not a flag, path, number, quote, or glob.
  const hasSubcommand = /^[a-z][a-z:-]{0,30}$/i.test(next);
  return hasSubcommand ? `${program} ${next}` : program;
}

/** Keys from general to specific. The specific key's prior is the general rate. */
function keysFor(call: ToolCall): string[] {
  const command = (call.args as { command?: unknown } | undefined)?.command;
  return typeof command === "string" && command.trim()
    ? [call.tool, `${call.tool} ${commandFamily(command)}`]
    : [call.tool];
}

/** Expected probability that this call succeeds, in (0, 1). Pure, no I/O. */
export function successRate(stats: OutcomeStats, call: ToolCall): number {
  let rate = DEFAULT_SUCCESS_RATE;
  for (const key of keysFor(call)) {
    const t = stats.tallies.get(key);
    if (t) rate = (t.ok + rate * PRIOR_STRENGTH) / (t.ok + t.failed + PRIOR_STRENGTH);
  }
  return rate;
}

/** Whether this tool, or this command's family, has failed before. */
export function hasFailedBefore(stats: OutcomeStats, call: ToolCall): boolean {
  const keys = keysFor(call);
  return (stats.tallies.get(keys[keys.length - 1]!)?.failed ?? 0) > 0;
}

function bump(map: Map<string, Tally>, key: string, add: Tally): void {
  const t = map.get(key) ?? { ok: 0, failed: 0 };
  let ok = t.ok + add.ok;
  let failed = t.failed + add.failed;
  while (ok + failed > MAX_OBSERVATIONS) {
    ok /= 2;
    failed /= 2;
  }
  map.delete(key); // re-insert last: Map order doubles as recency
  map.set(key, { ok, failed });
  if (map.size > MAX_KEYS) map.delete(map.keys().next().value!);
}

/** Record what happened. Deliberative path. */
export function recordOutcome(stats: OutcomeStats, call: ToolCall, success: boolean): void {
  const add = { ok: success ? 1 : 0, failed: success ? 0 : 1 };
  for (const key of keysFor(call)) {
    bump(stats.tallies, key, add);
    bump(stats.unsaved, key, add);
  }
}

// ---------------------------------------------------------------------------
// Persistence (deliberative path only)
// ---------------------------------------------------------------------------

function metaKey(projectId: string | null | undefined): string {
  return `outcomes:v1:${projectId ?? "default"}`;
}

/** Parse the stored JSON, dropping anything malformed. */
function parseTallies(raw: string | null): Map<string, Tally> {
  const out = new Map<string, Tally>();
  if (!raw) return out;
  try {
    for (const [key, value] of Object.entries(JSON.parse(raw) as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const [ok, failed] = value as unknown[];
      if (typeof ok === "number" && typeof failed === "number" && ok >= 0 && failed >= 0) {
        out.set(key, { ok, failed });
      }
    }
  } catch {
    // A corrupt value is the same as no history.
  }
  return out;
}

/**
 * Merge unsaved observations into the stored counts and adopt the result. Also
 * how history is first loaded: with nothing unsaved it only reads.
 */
export async function syncOutcomeStats(
  store: Pick<MemoryStore, "getMeta" | "setMeta">,
  stats: OutcomeStats,
  projectId: string | null | undefined,
): Promise<void> {
  const key = metaKey(projectId);
  const pending = stats.unsaved;
  stats.unsaved = new Map();
  try {
    const merged = parseTallies(await store.getMeta(key));
    for (const [k, t] of pending) bump(merged, k, t);
    if (pending.size > 0) {
      const json = Object.fromEntries([...merged].map(([k, t]) => [k, [t.ok, t.failed]]));
      await store.setMeta(key, JSON.stringify(json));
    }
    // Calls may have finished while we were awaiting.
    for (const [k, t] of stats.unsaved) bump(merged, k, t);
    stats.tallies = merged;
  } catch (error) {
    // Put the observations back so the next sync retries them.
    for (const [k, t] of pending) bump(stats.unsaved, k, t);
    throw error;
  }
}
