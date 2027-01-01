/**
 * Memory lifecycle operations for the local UI (and anyone else who wants an
 * audited path): store, relate, reinforce, deweight, archive, restore, purge.
 *
 * Every operation goes through the existing MemoryStore domain methods where
 * one exists (store, relate, update) and records an append-only row in
 * `memory_events` with the reason and the before/after values it changed.
 *
 * Archive and purge are deliberately different:
 *  - archive keeps the row, its relationships and its history; the memory is
 *    excluded from recall (status = 'archived') and can be restored.
 *  - purge removes the row, its FTS entry, its embedding, its relationships,
 *    and redacts its content from recall traces and lifecycle events. Derived
 *    knowledge that cited it is put in doubt and taken out of recall. It does
 *    not erase backups or copies of the database file made outside RealMemory.
 *
 * Archiving or correcting a memory also puts every rule built on it in doubt,
 * at once: the brain does not keep telling agents something it has reason to
 * think is wrong. `knowledge.ts` decides when a rule is believed again.
 */

import type { DbConnection } from "./db/connection";
import { MemoryNotFoundError, MemoryStoreError } from "./errors";
import type { MemoryStore } from "./store";
import type { Memory, MemoryScope, MemorySource, MemoryType, RelationshipType, StoreInput } from "./types";

export type LifecycleAction =
  | "store"
  | "relate"
  | "reinforce"
  | "deweight"
  | "archive"
  | "fade"
  | "restore"
  | "purge"
  | "update"
  | "knowledge";

export interface MemoryEvent {
  seq: number;
  memoryId: string;
  action: LifecycleAction | string;
  reason: string | null;
  actor: string;
  detail: Record<string, unknown>;
  recordedAt: string;
}

export interface PurgeReach {
  memoryId: string;
  exists: boolean;
  status: string | null;
  relationships: number;
  knowledge: Array<{ id: string; code: string; title: string; status: string }>;
  recallTraces: number;
  lifecycleEvents: number;
  telemetryEvents: number;
  telemetryRetention: number;
  /** Plain statements about what purge does not reach. */
  limits: string[];
}

export interface PurgeResult extends PurgeReach {
  purged: true;
  knowledgeFlagged: number;
}

const DEWEIGHT_FACTOR = 0.6;
const MIN_CONFIDENCE = 0.05;

function nowIso(): string {
  return new Date().toISOString();
}

function snapshot(m: Pick<Memory, "weight" | "confidence" | "status" | "reinforcementCount">) {
  return {
    weight: Number(m.weight.toFixed(4)),
    confidence: Number(m.confidence.toFixed(4)),
    status: m.status,
    reinforcementCount: m.reinforcementCount,
  };
}

export function recordEvent(
  db: DbConnection,
  memoryId: string,
  action: LifecycleAction | string,
  reason: string | null,
  detail: Record<string, unknown> = {},
  actor = "ui",
): void {
  db.prepare(
    "INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(memoryId, action, reason, actor, JSON.stringify(detail), nowIso());
}

export function listEvents(db: DbConnection, memoryId: string, limit = 100): MemoryEvent[] {
  const rows = db
    .prepare(
      "SELECT seq, memory_id, action, reason, actor, detail, recorded_at FROM memory_events WHERE memory_id = ? ORDER BY seq DESC LIMIT ?",
    )
    .all(memoryId, limit) as Array<Record<string, unknown>>;
  return rows.map(rowToEvent);
}

export function recentEvents(db: DbConnection, limit = 200): MemoryEvent[] {
  const rows = db
    .prepare(
      "SELECT seq, memory_id, action, reason, actor, detail, recorded_at FROM memory_events ORDER BY seq DESC LIMIT ?",
    )
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(rowToEvent);
}

/**
 * Who really did it. Until 2026-12 corrections, links, confirmations and
 * archives made by agents were logged as `ui`; the reason they were logged with
 * still names the agent, so older rows can be read correctly.
 */
export function trueActor(actor: string, action: string, reason: string | null): string {
  if (actor !== "ui" || !reason) return actor;
  const named = reason.match(/^(?:correction|linked|confirmed) by (agent:.+)$/) ?? (action === "archive" ? reason.match(/\((agent:[^()]+)\)$/) : null);
  if (named) return named[1];
  return action === "deweight" && /^superseded by [0-9A-Z]{26}$/.test(reason) ? "agent" : actor;
}

function rowToEvent(r: Record<string, unknown>): MemoryEvent {
  let detail: Record<string, unknown> = {};
  try {
    detail = JSON.parse(String(r.detail ?? "{}")) as Record<string, unknown>;
  } catch {
    detail = {};
  }
  const action = String(r.action);
  const reason = (r.reason as string | null) ?? null;
  return {
    seq: Number(r.seq),
    memoryId: String(r.memory_id),
    action,
    reason,
    actor: trueActor(String(r.actor ?? "ui"), action, reason),
    detail,
    recordedAt: String(r.recorded_at),
  };
}

/** Read a memory regardless of status (store.get only returns active rows). */
export function readAnyMemory(store: MemoryStore, id: string): Memory | null {
  const db = store.connection();
  const row = db.prepare("SELECT * FROM memories WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const parse = <T>(v: unknown, d: T): T => {
    try {
      return JSON.parse(String(v)) as T;
    } catch {
      return d;
    }
  };
  return {
    id: String(row.id),
    content: String(row.content),
    type: row.type as MemoryType,
    scope: row.scope as MemoryScope,
    domain: (row.domain as string | null) ?? undefined,
    category: (row.category as string | null) ?? undefined,
    source: parse(row.source, {}),
    tags: parse(row.tags, [] as string[]),
    weight: Number(row.weight),
    confidence: Number(row.confidence),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    accessCount: Number(row.access_count),
    reinforcementCount: Number(row.reinforcement_count),
    metadata: parse(row.metadata, {}),
    status: row.status as "active" | "archived",
  };
}

function requireReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (!r) throw new MemoryStoreError("A reason is required for this action.");
  return r.slice(0, 500);
}

function transaction<T>(db: DbConnection, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// ---------------------------------------------------------------------------

/** Who stored or confirmed a memory, as it is kept with the event. */
export type Witness = Pick<MemorySource, "session" | "call" | "conversation">;

const witness = (w: Witness = {}): Witness => ({
  ...(w.session ? { session: w.session } : {}),
  ...(w.call ? { call: w.call } : {}),
  ...(w.conversation ? { conversation: w.conversation } : {}),
});

export async function storeMemory(store: MemoryStore, input: StoreInput, reason?: string, actor = "ui"): Promise<Memory> {
  const db = store.connection();
  const before = new Set(
    (db.prepare("SELECT id FROM memories").all() as Array<{ id: string }>).map((r) => r.id),
  );
  const memory = await store.store(input);
  const deduplicated = before.has(memory.id);
  recordEvent(db, memory.id, deduplicated ? "reinforce" : "store", reason?.trim() || null, {
    deduplicated,
    type: memory.type,
    scope: memory.scope,
    after: snapshot(memory),
    ...witness(input.source),
  }, actor);
  return memory;
}

export async function relateMemories(
  store: MemoryStore,
  sourceId: string,
  targetId: string,
  type: RelationshipType,
  reason?: string,
  actor = "ui",
) {
  const db = store.connection();
  const rel = await store.relate(sourceId, targetId, type);
  const detail = { relationshipId: rel.id, type, sourceId, targetId };
  recordEvent(db, sourceId, "relate", reason?.trim() || null, { ...detail, direction: "outgoing" }, actor);
  recordEvent(db, targetId, "relate", reason?.trim() || null, { ...detail, direction: "incoming" }, actor);
  if (type === "contradicts") transaction(db, () => doubtKnowledge(db, targetId, "corrected"));
  return rel;
}

/** Confirm a memory. `session` is the agent session that did, when one did: it is evidence that the memory holds. */
export async function reinforceMemory(store: MemoryStore, id: string, reason: string, actor = "ui", by?: Witness): Promise<Memory> {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] },
  });
  recordEvent(store.connection(), id, "reinforce", why, { before: snapshot(prev), after: snapshot(next), ...witness(by) }, actor);
  return next;
}

/**
 * Lower a memory's weight through the supported input: its confidence. Weight
 * is recomputed from recency x frequency x confidence on every access, so a
 * raw weight override would be undone by the next recall; confidence is the
 * lever that persists. The reason and the before/after values are recorded.
 */
export async function deweightMemory(store: MemoryStore, id: string, reason: string, actor = "ui"): Promise<Memory> {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id);
  const confidence = Math.max(MIN_CONFIDENCE, Number((prev.confidence * DEWEIGHT_FACTOR).toFixed(4)));
  const next = await store.update(id, { confidence });
  recordEvent(store.connection(), id, "deweight", why, {
    rule: `confidence x ${DEWEIGHT_FACTOR} (min ${MIN_CONFIDENCE}); weight recomputed`,
    before: snapshot(prev),
    after: snapshot(next),
  }, actor);
  return next;
}

/** Archive without dropping relationships, so restore brings back the whole record. */
export function archiveMemory(store: MemoryStore, id: string, reason: string, actor = "ui"): Memory {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id);
  if (!prev) throw new MemoryNotFoundError(id);
  if (prev.status === "archived") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), id);
    recordEvent(db, id, "archive", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "archived" } }, actor);
    doubtKnowledge(db, id, "archived", why);
  });
  return readAnyMemory(store, id)!;
}

export function restoreMemory(store: MemoryStore, id: string, reason: string, actor = "ui"): Memory {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id);
  if (!prev) throw new MemoryNotFoundError(id);
  if (prev.status === "active") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(nowIso(), id);
    recordEvent(db, id, "restore", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "active" } }, actor);
    // Bringing a rule's memory back says the rule is right after all.
    db.prepare("UPDATE knowledge SET status = 'candidate', updated_at = ? WHERE memory_id = ? AND status IN ('rejected', 'retired')").run(nowIso(), id);
  });
  return readAnyMemory(store, id)!;
}

/**
 * Archive a memory that nobody used for so long that its weight fell below the
 * line. It is logged as `fade`, never as `archive`: that one means somebody took
 * the memory back, which puts the rules built on it in doubt. What wore off
 * still happened, so those rules stand.
 */
export function fadeMemory(db: DbConnection, id: string, weight: number, why: { unusedDays: number; decayDays: number; archiveThreshold: number }): void {
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', weight = ? WHERE id = ?").run(weight, id);
    recordEvent(db, id, "fade", `Not used for ${why.unusedDays} ${why.unusedDays === 1 ? "day" : "days"}`, { ...why, weight: Number(weight.toFixed(4)) }, "system");
  });
}

/** Every rule built on this memory, and the rule this memory states, if it states one. */
function knowledgeCiting(db: DbConnection, id: string) {
  return (
    db
      .prepare("SELECT id, code, title, status, source_ids, evidence, issues, memory_id FROM knowledge WHERE source_ids LIKE ? OR memory_id = ?")
      .all(`%"${id}"%`, id) as Array<Record<string, string>>
  ).filter((k) => {
    if (k.memory_id === id) return true;
    try {
      return (JSON.parse(k.source_ids) as string[]).includes(id);
    } catch {
      return false;
    }
  });
}

const DOUBT_WHY = {
  corrected: "a memory behind it was corrected",
  archived: "a memory behind it was archived",
  purged: "a memory behind it was deleted",
} as const;

/** Rules the brain may still act on. The rest are history. */
const OPEN = new Set(["candidate", "active", "needs_review"]);

/**
 * Something happened to memory `id`: put the rules built on it in doubt and
 * stop giving them to agents. Archiving the memory a rule is stated in means
 * the rule itself is wrong. A purge also takes the memory's words out of every
 * rule, old versions included.
 */
function doubtKnowledge(db: DbConnection, id: string, what: keyof typeof DOUBT_WHY, reason?: string, purgedContent?: string): number {
  const rows = knowledgeCiting(db, id);
  for (const k of rows) {
    const isRule = k.memory_id === id;
    const purged = what === "purged";
    if (!purged && !OPEN.has(k.status)) continue;
    let sources = JSON.parse(k.source_ids) as string[];
    let evidence = JSON.parse(k.evidence || "[]") as Array<{ memoryId?: string; shows?: boolean }>;
    // A memory that is only about the same subject does not hold the rule up.
    const shown = evidence.filter((e) => e.shows);
    const rests = isRule || shown.length === 0 || shown.some((e) => e.memoryId === id);
    if (!purged && !rests) continue;
    const doubted = OPEN.has(k.status) && rests;
    const status = !doubted ? k.status : isRule && what !== "corrected" ? "rejected" : "needs_review";
    const issues = JSON.parse(k.issues || "[]") as string[];
    if (purged) {
      if (isRule) {
        db.prepare("UPDATE knowledge SET title = ?, pattern = '', when_text = '', then_text = '', steps = '[]' WHERE id = ?").run(REMOVED, k.id);
      } else {
        if (rests) issues.push("One of the memories behind it was deleted.");
        sources = sources.filter((s) => s !== id);
        evidence = evidence.filter((e) => e.memoryId !== id);
        if (purgedContent) scrubKnowledgeText(db, k.id, k.memory_id, purgedContent);
      }
    } else if (isRule && what === "archived") {
      issues.push(`Not true: ${reason ?? "its memory was archived"}`);
    }
    db.prepare("UPDATE knowledge SET status = ?, issues = ?, source_ids = ?, evidence = ?, updated_at = ? WHERE id = ?").run(
      status,
      JSON.stringify(issues),
      JSON.stringify(sources),
      JSON.stringify(evidence),
      nowIso(),
      k.id,
    );
    if (k.memory_id && doubted && !(isRule && what !== "corrected")) {
      withdrawRule(db, k.memory_id, `Rule ${k.code} is in doubt: ${isRule ? "it was corrected" : DOUBT_WHY[what]}.`, k.id);
    }
  }
  return rows.length;
}

/**
 * Stop giving agents a rule. Its memory and links are kept, so it can come back.
 * A rule can use an agent's own report that says it word for word. That memory is
 * not the rule's to take: it stays, unless a person says the rule is wrong.
 */
export function withdrawRule(db: DbConnection, memoryId: string, why: string, knowledgeId: string, actor = "brain"): void {
  const own = actor === "ui" ? "" : " AND CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.knowledgeId') END IS NOT NULL";
  const { changes } = db.prepare(`UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ? AND status = 'active'${own}`).run(nowIso(), memoryId) as { changes: number };
  if (changes) recordEvent(db, memoryId, "archive", why, { knowledgeId }, actor);
}

const REMOVED = "[removed: source purged]";

/** True when a derived text field was lifted from the purged content. */
function derivedFrom(field: string, purged: string): boolean {
  const f = field.replace(/…$/, "").trim();
  if (f.length < 12) return false;
  return purged.includes(f) || f.includes(purged.trim());
}

/** A rule as the memory agents read. */
export function ruleText(k: { title: string; when: string; then: string; steps: string[] }): string {
  const steps = k.steps.length ? ` Steps: ${k.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}` : "";
  // Without a condition the rule is a memory's own words, and the title only repeats them.
  return k.when ? `${k.title}. WHEN ${k.when} THEN ${k.then}${steps}` : `${k.then}${steps}`;
}

/**
 * Knowledge text built from a purged source must not keep its words. Fields
 * lifted from it are replaced, and the rule's memory text is rewritten so the
 * FTS index drops it too.
 */
function scrubKnowledgeText(db: DbConnection, knowledgeId: string, memoryId: string | null, purged: string): void {
  const k = db.prepare("SELECT title, when_text, then_text, steps, pattern FROM knowledge WHERE id = ?").get(knowledgeId) as Record<string, string>;
  const steps = (JSON.parse(k.steps || "[]") as string[]).map((x) => (derivedFrom(x, purged) ? REMOVED : x));
  const then = derivedFrom(k.then_text, purged) ? REMOVED : k.then_text;
  const when = derivedFrom(k.when_text, purged) ? REMOVED : k.when_text;
  const title = derivedFrom(k.title, purged) ? REMOVED : k.title;
  const pattern = derivedFrom(k.pattern, purged) ? REMOVED : k.pattern;
  db.prepare("UPDATE knowledge SET title = ?, pattern = ?, then_text = ?, when_text = ?, steps = ? WHERE id = ?").run(title, pattern, then, when, JSON.stringify(steps), knowledgeId);
  if (memoryId) db.prepare("UPDATE memories SET content = ? WHERE id = ?").run(ruleText({ title, when, then, steps }), memoryId);
}

export function purgeReach(store: MemoryStore, id: string): PurgeReach {
  const db = store.connection();
  const row = readAnyMemory(store, id);
  const count = (sql: string, ...p: unknown[]) => Number((db.prepare(sql).get(...p) as { c: number } | undefined)?.c ?? 0);
  const retention = store.settings.brain?.eventRetention ?? 20000;
  return {
    memoryId: id,
    exists: !!row,
    status: row?.status ?? null,
    relationships: count("SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?", id, id),
    knowledge: knowledgeCiting(db, id).map((k) => ({ id: k.id, code: k.code, title: k.title, status: k.status })),
    recallTraces: count("SELECT COUNT(*) AS c FROM recall_traces WHERE selected LIKE ? OR candidates LIKE ? OR related LIKE ?", `%${id}%`, `%${id}%`, `%${id}%`),
    lifecycleEvents: count("SELECT COUNT(*) AS c FROM memory_events WHERE memory_id = ?", id),
    telemetryEvents: count("SELECT COUNT(*) AS c FROM brain_events WHERE payload LIKE ?", `%${id}%`),
    telemetryRetention: retention,
    limits: [
      "Backups or copies of the database file made outside RealMemory are not touched.",
      `The brain-event telemetry tape keeps this id (never its content) until it rotates out (last ${retention} events).`,
      ...(count("SELECT COUNT(*) AS c FROM deliveries WHERE memories LIKE ?", `%${id}%`) ? ["The record of which agents were shown this memory keeps its id, never its content."] : []),
      "SQLite may keep freed pages on disk until the database is vacuumed.",
      ...(row?.metadata.learnedBy === "brain" ? ["The brain keeps the masked commands it learned this from until you delete them on the Learning page. It will not bring this lesson back."] : []),
    ],
  };
}

export function purgeMemory(store: MemoryStore, id: string, confirm: string): PurgeResult {
  if (confirm !== id) {
    throw new MemoryStoreError("Purge needs explicit confirmation: send the memory id as `confirm`.");
  }
  const db = store.connection();
  const reach = purgeReach(store, id);
  if (!reach.exists) throw new MemoryNotFoundError(id);
  let knowledgeFlagged = 0;
  const content = (db.prepare("SELECT content FROM memories WHERE id = ?").get(id) as { content: string }).content;
  transaction(db, () => {
    db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id, id);
    db.prepare("DELETE FROM memories WHERE id = ?").run(id); // FTS row goes via trigger; embedding lives in the row
    redactTraces(db, id, content);
    db.prepare("UPDATE memory_events SET detail = ? WHERE memory_id = ?").run(JSON.stringify({ redacted: true }), id);
    knowledgeFlagged = doubtKnowledge(db, id, "purged", undefined, content);
    recordEvent(db, id, "purge", "Explicit purge", {
      relationshipsRemoved: reach.relationships,
      knowledgeFlagged,
      tracesRedacted: reach.recallTraces,
    });
  });
  return { ...reach, purged: true, knowledgeFlagged };
}

/** Replace the purged text (whole, and each sentence of 12+ characters) wherever it was quoted. */
function scrubText(text: string, purged: string): string {
  let out = text.split(purged).join("[purged]");
  for (const sentence of purged.split(/(?<=[.!?])\s+/)) {
    const t = sentence.trim();
    if (t.length >= 12) out = out.split(t).join("[purged]");
  }
  return out;
}

function redactTraces(db: DbConnection, id: string, purged: string): void {
  const probe = `%${purged.trim().slice(0, 40)}%`;
  const rows = db
    .prepare("SELECT id, candidates, selected, related, context FROM recall_traces WHERE selected LIKE ? OR candidates LIKE ? OR related LIKE ? OR context LIKE ?")
    .all(`%${id}%`, `%${id}%`, `%${id}%`, probe) as Array<Record<string, string>>;
  for (const r of rows) {
    const scrub = (json: string) =>
      JSON.stringify(
        (JSON.parse(json || "[]") as Array<Record<string, unknown>>).map((e) =>
          e.id === id
            ? { ...e, content: "[purged]", domain: null, tags: [] }
            : typeof e.content === "string"
              ? { ...e, content: scrubText(e.content, purged) }
              : e,
        ),
      );
    db.prepare("UPDATE recall_traces SET candidates = ?, selected = ?, related = ?, context = ? WHERE id = ?").run(
      scrub(r.candidates),
      scrub(r.selected),
      scrub(r.related),
      scrubText(r.context ?? "", purged),
      r.id,
    );
  }
}
