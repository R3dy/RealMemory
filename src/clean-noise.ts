/**
 * `realmemory-mcp --clean-noise` (synthetic-purpose Phase 15).
 *
 * Archives the rows older versions wrote for ordinary, uninformative events.
 * A dry run unless `apply` is set. Never deletes. See `noise.ts` for what
 * counts as noise.
 */

import type { MemoryStore } from "./store";
import { NOISE_LABELS, type NoiseKind } from "./noise";

/** Marks rows this command archived, so they can be found and restored. */
export const CLEAN_NOISE_MARK = "clean-noise";

const EXAMPLES_PER_KIND = 3;

/**
 * Report noise rows and, with `apply`, archive them. Covers every project in
 * the database. Returns how many rows were found and how many were archived.
 */
export async function cleanNoise(
  store: MemoryStore,
  opts: { apply: boolean; dbPath?: string; write?: (line: string) => void },
): Promise<{ found: number; archived: number }> {
  const write = opts.write ?? ((line: string) => console.log(line));
  if (opts.dbPath) write(`Database: ${opts.dbPath}`);
  const total = await store.count();
  const noise = await store.findNoise();

  if (noise.length === 0) {
    write(`No noise found in ${total} active memories.`);
    return { found: 0, archived: 0 };
  }

  const percent = Math.round((100 * noise.length) / total);
  write(`${noise.length} of ${total} active memories (${percent}%) are noise written by older versions:`);

  const byKind = new Map<NoiseKind, typeof noise>();
  for (const n of noise) byKind.set(n.kind, [...(byKind.get(n.kind) ?? []), n]);
  for (const [kind, rows] of [...byKind].sort((a, b) => b[1].length - a[1].length)) {
    write("");
    write(`  ${rows.length} × ${NOISE_LABELS[kind]}`);
    for (const { memory } of rows.slice(0, EXAMPLES_PER_KIND)) {
      write(`      [${memory.weight.toFixed(2)}] ${memory.content.replace(/\s+/g, " ").slice(0, 100)}`);
    }
    if (rows.length > EXAMPLES_PER_KIND) write(`      … and ${rows.length - EXAMPLES_PER_KIND} more`);
  }
  write("");

  if (!opts.apply) {
    write("Dry run: nothing was changed. Re-run with --clean-noise --apply to archive these rows.");
    return { found: noise.length, archived: 0 };
  }

  const archived = await store.archiveMany(noise.map((n) => n.memory.id), CLEAN_NOISE_MARK);
  write(`Archived ${archived} rows. ${total - archived} active memories remain. Nothing was deleted; to undo:`);
  write(
    `  sqlite3 ${opts.dbPath ?? "<database>"} "UPDATE memories SET status='active' WHERE status='archived' AND json_extract(metadata,'$.archivedBy')='${CLEAN_NOISE_MARK}'"`,
  );
  return { found: noise.length, archived };
}
