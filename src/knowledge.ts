/**
 * Knowledge: what the brain works out by putting several things together that
 * its agents ran into.
 *
 * A piece of knowledge is a true statement that explains: what the cause is,
 * what it made go wrong, and what ends it. The same advice or the same error
 * seen again and again is not knowledge, however often it comes back. Mistakes
 * that repeat are warnings (see learning/), and they are one of the things
 * knowledge is made from.
 *
 * So the brain asks the processing model one question about memories that are
 * close in meaning: is there one cause that explains different things that
 * happened? It believes the answer only when
 *
 *  - a memory says the cause in so many words, so somebody found it out;
 *  - two of three looks at the same memories, each from scratch, find it;
 *  - attempts to refute it fail, two of three: every sentence is backed, it
 *    still holds, and it is no plan, status or record of one piece of work.
 *
 * Without a processing model nothing new is worked out.
 *
 * Nobody approves knowledge. Evidence decides where it stands, and that changes
 * the moment the evidence does:
 *
 *  - hunch (`candidate`): what is behind it comes from fewer than
 *    {@link SESSIONS_TO_BELIEVE} sessions. The brain keeps it to itself.
 *  - belief (`active`): enough separate sessions are behind it and nothing
 *    disputes it. It is written as a retrievable `task_pattern` memory, linked
 *    to its sources with `derived_from`, and agents get it.
 *  - doubt (`needs_review`): a memory behind it was corrected, archived or
 *    deleted, or it was corrected itself. Agents stop getting it at once.
 *    It is believed again only when the evidence holds up again.
 *
 * What a person says is strong evidence, not a required step: calling something
 * wrong ends it (`rejected`), and the same memories never bring it back.
 *
 * Rules from before this (`kind` is not {@link EXPLANATION}) say when to do
 * what. Each is looked at once more, and put as an explanation or retired.
 * The original experiences are never modified.
 */

import { createHash } from "node:crypto";
import { generateUlid } from "./db/ulid";
import type { DbConnection } from "./db/connection";
import { recordEvent, relateMemories, ruleText, storeMemory, withdrawRule } from "./lifecycle";
import { embeddingFromBuffer } from "./similarity";
import { MemoryStoreError } from "./errors";
import type { MemoryStore } from "./store";
import { callSummaryProvider, providerName } from "./summarize";
import type { MemoryType } from "./types";

/** Experiences a run reads from. Existing task patterns are knowledge, not sources. */
export const SOURCE_TYPES: MemoryType[] = ["lesson_learned", "contextual_note", "session_summary", "codebase_fact"];
const MAX_SOURCES = 40;
/** Most memories of one project compared by meaning in one run, newest first. */
const MAX_COMPARED = 1000;
/** Memories this close in meaning, on average, may have one cause. Different things that went wrong are less alike than two notes on one thing. */
const SAME_THEME = 0.45;
/** Most memories in one group. More than this is a subject, not a cause. */
const MAX_THEME = 12;
/** Most groups of memories the processing model is asked about in one background pass. */
const MAX_BACKGROUND_GROUPS = 5;
/** Groups the model is asked about at the same time. */
const AT_ONCE = 5;
/** As much of a memory as the model gets to read. */
const MAX_NOTE = 1200;
/** Most groups one run looks at when someone asked for it. */
const MAX_GROUPS = 20;
/** Counted from one again whenever the question changes, so every group is asked the new one. */
const CONSIDERED_KEY = "knowledge:considered:explains";
/** `kind` of knowledge that explains. Anything else is a rule from before. */
export const EXPLANATION = "explanation";
/** How many separate sessions must be behind knowledge before the brain believes it. */
export const SESSIONS_TO_BELIEVE = 2;

/** Stored names: `candidate` is a hunch, `active` a belief, `needs_review` a doubt. */
export type KnowledgeStatus = "candidate" | "active" | "needs_review" | "superseded" | "rejected" | "retired";

export interface EvidenceNote {
  memoryId: string;
  note: string;
  /** "supports": something that happened and is explained. "cause": where the cause is said, `note` has its words. Or "counterexample", "exception". */
  role: string;
  /** What is known rests on this memory, so the sessions behind it count. */
  shows?: boolean;
}

/** Where a rule stands, worked out from what is stored right now. */
export interface Standing {
  stand: "hunch" | "belief" | "doubt";
  /** Separate known sessions behind it. */
  sessions: number;
  needed: number;
  /** A person said it is right. */
  vouched: boolean;
  /** Memories that correct the rule or something it was built on. */
  against: EvidenceNote[];
  /** One plain sentence that says why it stands there. */
  why: string;
}

export interface Knowledge {
  id: string;
  code: string;
  lineage: string;
  version: number;
  status: KnowledgeStatus;
  kind: string;
  title: string;
  pattern: string;
  when: string;
  then: string;
  steps: string[];
  scope: string;
  projectId: string | null;
  domain: string | null;
  sourceIds: string[];
  evidence: EvidenceNote[];
  counterexamples: EvidenceNote[];
  exceptions: EvidenceNote[];
  issues: string[];
  memoryId: string | null;
  runId: string | null;
  supersedes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConsolidationRun {
  id: string;
  scope: Record<string, unknown>;
  status: string;
  method: string;
  summary: Record<string, unknown>;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ConsolidationRequest {
  ids?: string[];
  domain?: string;
  /** Whether the processing model may be asked. Without it nothing is worked out. */
  useModel?: boolean;
  /** Nobody is waiting: only so many groups, and nothing is written down when there is nothing to do. */
  background?: { groupsLeft: number };
}

interface SourceRow {
  id: string;
  content: string;
  type: string;
  category: string | null;
  scope: string;
  project_id: string | null;
  domain: string | null;
  tags: string;
  weight: number;
  confidence: number;
  created_at: string;
  embedding: Uint8Array | null;
}

const now = () => new Date().toISOString();
const j = <T>(v: unknown, d: T): T => {
  try {
    return v == null ? d : (JSON.parse(String(v)) as T);
  } catch {
    return d;
  }
};

function rowToKnowledge(r: Record<string, unknown>): Knowledge {
  return {
    id: String(r.id),
    code: String(r.code),
    lineage: String(r.lineage),
    version: Number(r.version),
    status: r.status as KnowledgeStatus,
    kind: String(r.kind),
    title: String(r.title),
    pattern: String(r.pattern ?? ""),
    when: String(r.when_text ?? ""),
    then: String(r.then_text ?? ""),
    steps: j(r.steps, []),
    scope: String(r.scope),
    projectId: (r.project_id as string | null) ?? null,
    domain: (r.domain as string | null) ?? null,
    sourceIds: j(r.source_ids, []),
    evidence: j(r.evidence, []),
    counterexamples: j(r.counterexamples, []),
    exceptions: j(r.exceptions, []),
    issues: j(r.issues, []),
    memoryId: (r.memory_id as string | null) ?? null,
    runId: (r.run_id as string | null) ?? null,
    supersedes: (r.supersedes as string | null) ?? null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function listKnowledge(db: DbConnection, opts: { status?: string; includeHistory?: boolean } = {}): Knowledge[] {
  const rows = db.prepare("SELECT * FROM knowledge ORDER BY updated_at DESC").all() as Array<Record<string, unknown>>;
  return rows
    .map(rowToKnowledge)
    .filter((k) => (opts.status ? k.status === opts.status : opts.includeHistory || (k.status !== "superseded" && k.status !== "rejected")));
}

export function getKnowledge(db: DbConnection, id: string): Knowledge | null {
  const r = db.prepare("SELECT * FROM knowledge WHERE id = ? OR code = ? ORDER BY status = 'active' DESC, version DESC LIMIT 1").get(id, id) as Record<string, unknown> | undefined;
  return r ? rowToKnowledge(r) : null;
}

export function knowledgeVersions(db: DbConnection, lineage: string): Knowledge[] {
  return (db.prepare("SELECT * FROM knowledge WHERE lineage = ? ORDER BY version DESC").all(lineage) as Array<Record<string, unknown>>).map(rowToKnowledge);
}

export function listRuns(db: DbConnection, limit = 20): ConsolidationRun[] {
  return (db.prepare("SELECT * FROM consolidation_runs ORDER BY created_at DESC LIMIT ?").all(limit) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    scope: j(r.scope, {}),
    status: String(r.status),
    method: String(r.method),
    summary: j(r.summary, {}),
    error: (r.error as string | null) ?? null,
    createdAt: String(r.created_at),
    finishedAt: (r.finished_at as string | null) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Source selection

function selectSources(store: MemoryStore, req: ConsolidationRequest): SourceRow[] {
  const db = store.connection();
  const pid = store.projectId;
  // what a newer memory corrected is history, not experience to learn from
  const scopeSql = `(project_id IS ? OR project_id IS NULL) AND NOT EXISTS (
    SELECT 1 FROM relationships r JOIN memories n ON n.id = r.source_id AND n.status = 'active' WHERE r.target_id = memories.id AND r.type = 'contradicts')`;
  if (req.ids && req.ids.length > 0) {
    const ids = req.ids.slice(0, MAX_SOURCES);
    const ph = ids.map(() => "?").join(",");
    return db
      .prepare(`SELECT id, content, type, category, scope, project_id, domain, tags, weight, confidence, created_at, embedding FROM memories WHERE status = 'active' AND id IN (${ph}) AND ${scopeSql}`)
      .all(...ids, pid) as unknown as SourceRow[];
  }
  const tph = SOURCE_TYPES.map(() => "?").join(",");
  const params: unknown[] = [...SOURCE_TYPES, pid];
  let sql = `SELECT id, content, type, category, scope, project_id, domain, tags, weight, confidence, created_at, embedding FROM memories WHERE status = 'active' AND type IN (${tph}) AND ${scopeSql}`;
  if (req.domain) {
    sql += " AND domain = ?";
    params.push(req.domain);
  }
  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(MAX_COMPARED);
  return db.prepare(sql).all(...params) as unknown as SourceRow[];
}

/**
 * Group memories that are close in meaning, closest pairs first. A group only
 * grows while its members stay close on average, so one memory in between does
 * not chain two subjects together.
 */
function groupByMeaning(rows: SourceRow[]): SourceRow[][] {
  const items = rows.flatMap((row) => {
    const v = embeddingFromBuffer(row.embedding);
    const norm = v ? Math.hypot(...v) : 0;
    return v && norm > 0 ? [{ row, v: v.map((x) => x / norm) }] : [];
  });
  const dot = (a: Float32Array, b: Float32Array) => {
    if (a.length !== b.length) return 0;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  };
  const pairs: Array<[number, number, number]> = [];
  for (let i = 0; i < items.length; i++) {
    for (let k = i + 1; k < items.length; k++) {
      const s = dot(items[i].v, items[k].v);
      if (s >= SAME_THEME) pairs.push([s, i, k]);
    }
  }
  pairs.sort((a, b) => b[0] - a[0]);
  const groups = items.map((x, i) => ({ members: [i], sum: Float32Array.from(x.v) }));
  const at = items.map((_, i) => i);
  for (const [, i, k] of pairs) {
    const [a, b] = [groups[at[i]], groups[at[k]]];
    if (a === b || a.members.length + b.members.length > MAX_THEME) continue;
    if (dot(a.sum, b.sum) / (a.members.length * b.members.length) < SAME_THEME) continue;
    for (let d = 0; d < a.sum.length; d++) a.sum[d] += b.sum[d];
    for (const m of b.members) at[m] = at[i];
    a.members.push(...b.members);
    b.members = [];
  }
  return groups.filter((g) => g.members.length >= 2).map((g) => g.members.map((m) => items[m].row));
}

function groupSources(db: DbConnection, rows: SourceRow[], explicit: boolean): SourceRow[][] {
  if (explicit) return rows.length >= 2 ? [rows] : [];
  // One session is not enough to believe anything, however much it wrote about it.
  const fromSeveral = (g: SourceRow[]) => new Set(g.flatMap((r) => [...sessionsBehind(db, r.id)])).size >= SESSIONS_TO_BELIEVE;
  if (rows.some((r) => r.embedding)) return groupByMeaning(rows).filter(fromSeveral);
  // Without search by meaning, the topic tag is all there is.
  const by = new Map<string, SourceRow[]>();
  for (const r of rows) {
    const k = r.domain ?? "(no domain)";
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(r);
  }
  return [...by.values()].filter((g) => g.length >= 2).map((g) => g.sort((a, b) => b.weight - a.weight).slice(0, MAX_SOURCES)).filter(fromSeveral);
}

// ---------------------------------------------------------------------------
// Working something out

/** One thing worked out from a group of memories. */
interface Finding {
  title: string;
  /** What is true, what it causes and what ends it. */
  text: string;
  evidence: EvidenceNote[];
}

function firstSentence(s: string, max = 160): string {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  const out = m ? m[1] : t;
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

/** Only the words, so a quote is found whatever its marks and spaces. */
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const notes = (group: SourceRow[]) =>
  group.map((r) => `- [${r.id}] (${r.created_at.slice(0, 10)}) ${r.category === "learned" ? "Went wrong in several sessions: " : ""}${r.content.slice(0, MAX_NOTE)}`).join("\n");

const QUESTION = `Below are things AI agents ran into or wrote down, in different work sessions. Each starts with its id and date.

Is there something TRUE that you only see by putting several of them together: one cause or fact that explains different things that happened?
That is knowledge. It reads like this:
"The weekly backup fills the disk that the report job and the photo uploads share. That is why both fail on Monday mornings; neither has a bug of its own. Moving the backup to another disk ends both."
First the cause, then what it makes go wrong, then what ends it or how to work with it.

This is NOT knowledge:
- the same advice, error or fact said more than once
- several facts about one subject in a row: everything in it must happen because of the one cause
- something one note tells, while the others are only about the same subject and nothing in them is explained by it
- a plan, a to-do, a status, a decision somebody still has to make, or what happened to one pull request, version or release
- something that was fixed or changed since, so it no longer goes wrong
- why people do something, how a product works, or what somebody prefers
- a cause you would have to guess: a note must say it

It IS knowledge when one note says the cause and others are what it causes, even if that note names them itself.

Many groups hold none. Then return {"knowledge": null}.
Otherwise return {"title": str, "knowledge": str, "explains": [{"id": str, "what": str}], "cause": {"id": str, "quote": str}}
- title: the point itself as a statement in the same plain words, under 12 words, no order
- knowledge: three or four short sentences, about 50 words, the way you would tell it to a smart person who does not program and has not seen the notes. Say what a thing does, not what it is called in the code: no functions, files, settings, formulas or test scores. Keep only a name or command the reader has to recognize or type, exactly as written, and say what it is. No ids, dates or history.
- explains: the different things that happened and that this explains, at least two, each from its own note and in a few words
- cause: the note that says the cause, with its exact words
Return JSON only.`;

const REFUTE = `Try to refute it. Answer each with true or false:
- backed: the notes back every sentence, and nothing is guessed or stretched
- connects: it has one cause, and at least two different things happen because of it; it is not one thing told twice, and nothing in it stands apart from that cause
- current: by the notes it still holds today; it was not fixed, replaced or taken back
- lasting: it will help with work nobody has thought of yet; it is no plan, status, open decision or record of one piece of work
Return JSON only: {"backed": bool, "connects": bool, "current": bool, "lasting": bool}`;

async function askModel(store: MemoryStore, prompt: string): Promise<Record<string, unknown>> {
  const text = await callSummaryProvider(store.settings.summaryProvider!, prompt);
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Model reply had no JSON object.");
  return JSON.parse(m[0]) as Record<string, unknown>;
}

/** One look at a group. Null when there is nothing in it, or when the cause is a guess. */
async function look(store: MemoryStore, group: SourceRow[]): Promise<Finding | null> {
  const raw = (await askModel(store, `${QUESTION}\n\n${notes(group)}`)) as {
    title?: unknown;
    knowledge?: unknown;
    explains?: Array<{ id?: string; what?: unknown }>;
    cause?: { id?: string; quote?: unknown };
  };
  if (!raw.title || !raw.knowledge || !Array.isArray(raw.explains)) return null;
  const byId = new Map(group.map((g) => [g.id, g]));
  // drop what points at anything that is not one of the memories
  const explains = [...new Map(raw.explains.filter((e) => e?.id && byId.has(e.id)).map((e) => [e.id!, String(e.what ?? "").slice(0, 240)]))];
  const quote = String(raw.cause?.quote ?? "").trim().slice(0, 400);
  const from = byId.get(raw.cause?.id ?? "");
  const isSaid = !!from && words(quote).split(" ").length >= 3 && words(from.content).includes(words(quote));
  if (explains.length < 2 || !isSaid) return null;
  return {
    title: String(raw.title).trim().replace(/\.$/, "").slice(0, 120),
    text: String(raw.knowledge).trim().slice(0, 900),
    evidence: [
      ...explains.map(([memoryId, note]) => ({ memoryId, note, role: "supports", shows: true })),
      { memoryId: from.id, note: quote, role: "cause", shows: true },
    ],
  };
}

const memoriesIn = (f: Finding) => new Set(f.evidence.map((e) => e.memoryId));
const sameThing = (a: Finding, b: Finding) => [...memoriesIn(a)].filter((id) => memoriesIn(b).has(id)).length >= 2;

/**
 * What a group of memories teaches, if anything. A model answers a little
 * differently each time, so one answer decides nothing: two of three looks have
 * to find it, and two of three checks have to let each point stand.
 */
async function workOut(store: MemoryStore, group: SourceRow[]): Promise<Finding | null> {
  const [a, b] = await Promise.all([look(store, group), look(store, group)]);
  if (!a && !b) return null;
  let found = a && b && sameThing(a, b) ? a : null;
  if (!found) {
    const c = await look(store, group);
    found = (c && [a, b].find((x) => x && sameThing(x, c))) || null;
  }
  if (!found) return null;
  const claim = `An AI brain put this together from the notes below and wants to tell it to every agent as knowledge:\n\n"${found.title}. ${found.text}"\nIt says this explains: ${found.evidence.filter((e) => e.role === "supports").map((e) => e.note).join("; ")}`;
  const checks = await Promise.all([1, 2, 3].map(() => askModel(store, `${claim}\n\n${REFUTE}\n\n${notes(group)}`)));
  return ["backed", "connects", "current", "lasting"].every((point) => checks.filter((c) => c[point] === true).length >= 2) ? found : null;
}

/**
 * Memories linked to any of `ids` by a link that points at them. A correction
 * nobody used for so long that it faded still corrects: only one that was taken
 * back on purpose no longer counts.
 */
function pointingAt(db: DbConnection, ids: string[], type: "contradicts" | "exception_to"): EvidenceNote[] {
  if (ids.length === 0) return [];
  const rows = db
    .prepare(
      `SELECT DISTINCT m.id, m.content, m.status FROM relationships r JOIN memories m ON m.id = r.source_id
       WHERE r.type = ? AND r.target_id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(type, ...ids) as Array<{ id: string; content: string; status: string }>;
  const counts = (m: { id: string; status: string }) => m.status === "active" || (type === "contradicts" && lastSwitch(db, m.id) !== "archive");
  return rows.filter(counts).map((m) => ({ memoryId: m.id, role: type === "contradicts" ? "counterexample" : "exception", note: firstSentence(m.content, 160) }));
}

// ---------------------------------------------------------------------------
// Belief

/**
 * The known sessions that back a memory: the one that wrote it, and each one
 * that confirmed it or said it again. A session is a conversation where its log
 * tells which one it was, so an agent that reconnects, or a subagent, is no
 * second witness. Without a log it is the agent's connection. A mistake the
 * brain noticed itself has every session that made it.
 */
export function sessionsBehind(db: DbConnection, memoryId: string): Set<string> {
  const who = (json: string) => `COALESCE(json_extract(${json}, '$.conversation'), json_extract(${json}, '$.session'))`;
  const rows = db
    .prepare(
      `SELECT CASE WHEN json_valid(source) THEN ${who("source")} END AS s FROM memories WHERE id = ?
       UNION
       SELECT ${who("detail")} FROM memory_events WHERE memory_id = ? AND action = 'reinforce'
       UNION
       SELECT j.value FROM memories m, json_each(m.metadata, '$.seenIn') j WHERE m.id = ? AND m.category = 'learned'`,
    )
    .all(memoryId, memoryId, memoryId) as Array<{ s: string | null }>;
  return new Set(rows.map((x) => x.s).filter((x): x is string => !!x));
}

/** The last thing done on purpose to switch this memory on or off. Fading is logged as `fade` and merging not at all, so neither counts. */
function lastSwitch(db: DbConnection, memoryId: string): string | undefined {
  return (db.prepare("SELECT action FROM memory_events WHERE memory_id = ? AND action IN ('archive', 'restore') ORDER BY seq DESC LIMIT 1").get(memoryId) as { action: string } | undefined)?.action;
}

/**
 * Where a rule stands on the evidence stored right now. Reads only: call it on
 * every page and in every context, so a rule is never presented as true while
 * something it rests on is not.
 */
export function weigh(db: DbConnection, k: Knowledge): Standing {
  const status = db.prepare("SELECT status FROM memories WHERE id = ?");
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  const rests = restsOn(k);
  const sessions = new Set(shown.flatMap((id) => [...sessionsBehind(db, id)]));
  if (k.memoryId) for (const s of sessionsBehind(db, k.memoryId)) sessions.add(s);
  const vouched =
    !!k.memoryId && !!db.prepare("SELECT 1 FROM memory_events WHERE memory_id = ? AND actor = 'ui' AND action IN ('knowledge', 'reinforce', 'restore') AND COALESCE(reason, '') NOT LIKE 'confirmed by agent:%' LIMIT 1").get(k.memoryId);
  // A correction of an earlier version holds for this one too, unless this one was built from it.
  const stated = (db.prepare("SELECT memory_id FROM knowledge WHERE lineage = ? AND memory_id IS NOT NULL").all(k.lineage) as Array<{ memory_id: string }>).map((x) => x.memory_id);
  const ruleWrong = pointingAt(db, stated, "contradicts").filter((e) => !k.sourceIds.includes(e.memoryId));
  const sourceWrong = pointingAt(db, rests, "contradicts").filter((e) => !ruleWrong.some((x) => x.memoryId === e.memoryId));
  // Faded with time is not the same as taken back: the experience still happened.
  const takenBack = rests.some((id) => (status.get(id) as { status: string } | undefined)?.status === "archived" && lastSwitch(db, id) === "archive");
  const deleted = k.issues.some((x) => /\bdeleted\b|\bpurged\b/.test(x));

  const base = { sessions: sessions.size, needed: SESSIONS_TO_BELIEVE, vouched, against: [...ruleWrong, ...sourceWrong] };
  const doubt = ruleWrong.length
    ? "A newer memory corrects it."
    : sourceWrong.length
      ? "A newer memory corrects something it was built on."
      : takenBack
        ? "A memory it was built on was archived."
        : deleted
          ? "A memory it was built on was deleted."
          : null;
  if (doubt) return { ...base, stand: "doubt", why: doubt };
  if (vouched) return { ...base, stand: "belief", why: "You confirmed it, and nothing disputes it." };
  if (sessions.size >= SESSIONS_TO_BELIEVE) return { ...base, stand: "belief", why: `${sessions.size} separate sessions are behind it, and nothing disputes it.` };
  return {
    ...base,
    stand: "hunch",
    why: sessions.size ? "Only one session is behind it so far." : "No session is known to be behind it yet.",
  };
}

/** Rules agents may be given: believed, and the evidence still holds at this moment. */
export function beliefs(db: DbConnection, projectId: string | null): Array<Knowledge & { standing: Standing }> {
  const live = db.prepare("SELECT 1 FROM memories WHERE id = ? AND status = 'active'");
  return listKnowledge(db, { status: "active" })
    .filter((k) => (k.projectId === projectId || k.projectId === null) && k.memoryId && live.get(k.memoryId))
    .map((k) => ({ ...k, standing: weigh(db, k) }))
    .filter((k) => k.standing.stand === "belief")
    .sort((a, b) => b.standing.sessions - a.standing.sessions);
}

const OPEN_STATUS: KnowledgeStatus[] = ["candidate", "active", "needs_review"];

/** What {@link settleKnowledge} changed, as rule codes. */
export interface Settled {
  believed: string[];
  doubted: string[];
}

const settling = new WeakMap<DbConnection, Promise<unknown>>();

/**
 * Bring every open rule in line with its evidence. Cheap (a few indexed reads
 * per rule), so it runs after anything that can change what is known. Calls on
 * one store run one after the other, so a rule is never written down twice.
 */
export function settleKnowledge(root: MemoryStore): Promise<Settled> {
  const db = root.connection();
  const run = (settling.get(db) ?? Promise.resolve()).then(() => settle(root));
  settling.set(db, run.catch(() => undefined));
  return run;
}

async function settle(root: MemoryStore): Promise<Settled> {
  const db = root.connection();
  const out: Settled = { believed: [], doubted: [] };
  for (const k of listKnowledge(db).filter((x) => OPEN_STATUS.includes(x.status))) {
    const { stand, why, sessions } = weigh(db, k);
    if (stand === "belief") {
      if (k.status !== "active") {
        await believe(root, k, why, sessions);
        out.believed.push(k.code);
      } else if (k.memoryId && (db.prepare("SELECT status FROM memories WHERE id = ?").get(k.memoryId) as { status: string } | undefined)?.status !== "active") {
        // Nobody used it for so long that it wore off, like any memory.
        setStatus(db, k.id, "retired");
      }
      continue;
    }
    const next: KnowledgeStatus = stand === "doubt" ? "needs_review" : "candidate";
    if (k.memoryId) withdrawRule(db, k.memoryId, `Rule ${k.code} is ${stand === "doubt" ? "in doubt" : "a hunch again"}: ${why}`, k.id);
    if (k.status !== next) {
      setStatus(db, k.id, next);
      if (stand === "doubt") out.doubted.push(k.code);
    }
  }
  return out;
}

function setStatus(db: DbConnection, id: string, status: KnowledgeStatus): void {
  db.prepare("UPDATE knowledge SET status = ?, updated_at = ? WHERE id = ?").run(status, now(), id);
}

function nextCode(db: DbConnection): string {
  const row = db.prepare("SELECT code FROM knowledge ORDER BY created_at DESC, code DESC LIMIT 200").all() as Array<{ code: string }>;
  const max = row.reduce((m, r) => Math.max(m, Number(r.code.replace(/\D/g, "")) || 0), 0);
  return `K-${String(max + 1).padStart(3, "0")}`;
}

function overlap(a: string[], b: string[]): number {
  const A = new Set(a);
  const inter = b.filter((x) => A.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union ? inter / union : 0;
}

// ---------------------------------------------------------------------------
// Forming knowledge

/** The memories a rule rests on: the ones that show it, or all of them for a rule from before that was recorded. */
function restsOn(k: Knowledge): string[] {
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  return shown.length ? shown : k.sourceIds;
}

/** Those of them that no newer memory corrects. */
function uncorrected(db: DbConnection, k: Knowledge): string[] {
  return restsOn(k).filter((id) => pointingAt(db, [id], "contradicts").length === 0);
}

/** True when `ids` is the same experience the rule came from, possibly with more added. */
function sameExperience(k: Knowledge, ids: string[]): boolean {
  if (overlap(k.sourceIds, ids) >= 0.5) return true;
  if (!k.evidence.some((e) => e.shows)) return false;
  const rests = restsOn(k);
  return rests.filter((x) => ids.includes(x)).length * 2 > rests.length;
}

/** Memories to ask about, and the knowledge the question is about when it is a second look. */
interface Group {
  rows: SourceRow[];
  of?: string;
}

interface RunCounts {
  sources: number;
  groups: number;
  created: number;
  versioned: number;
  unchanged: number;
  noRule: number;
}

/** What was made from the same memories before, and whether this group is worth a question. */
function before(db: DbConnection, { rows, of }: Group, explicit: boolean): { prior: Knowledge | undefined; skip: boolean } {
  const ids = rows.map((g) => g.id);
  const near = listKnowledge(db, { includeHistory: true }).filter((k) => sameExperience(k, ids)).sort((a, b) => b.version - a.version);
  const prior = [of ? getKnowledge(db, of) : null, ...near].find((k): k is Knowledge => !!k && OPEN_STATUS.includes(k.status));
  const settled = near.some((k) => k.status === "rejected" || (k.status === "retired" && k.kind === EXPLANATION && sameSet(k.sourceIds, ids)));
  const seen = prior?.kind === EXPLANATION && sameSet(prior.sourceIds, ids);
  // What a person confirmed is not reworded behind their back.
  return { prior, skip: seen || (!prior && !explicit && settled) || (prior?.status === "active" && weigh(db, prior).vouched) };
}

/** Store what a group of memories taught. Returns it, or null when that is nothing new. */
function keep(db: DbConnection, from: Group, found: Finding | null, run: { id: string; explicit: boolean; counts: RunCounts }): Knowledge | null {
  const { counts } = run;
  const group = from.rows;
  const ids = group.map((g) => g.id);
  // Asked again: another group may have been stored since.
  const { prior, skip } = before(db, from, run.explicit);
  // Groups can share memories. What one of them just taught is not undone by the next.
  if (skip || prior?.runId === run.id) {
    counts.unchanged++;
    return null;
  }
  const isOld = !!prior && prior.kind !== EXPLANATION;
  if (!found) {
    counts.noRule++;
    if (isOld) letGo(db, prior, "It says what to do, but explains nothing that several things have in common.");
    else if (prior && prior.status !== "active") letGo(db, prior, prior.status === "needs_review" ? "It no longer holds: something it was built on was corrected." : "On a second look its memories have no cause in common.");
    return null;
  }

  // One project's experience never becomes knowledge for the others.
  const projectId = group.find((g) => g.project_id)?.project_id ?? null;
  const domains = group.map((g) => g.domain).filter((d): d is string => !!d);
  const id = generateUlid();
  const k: Knowledge = {
    id,
    code: prior ? prior.code : nextCode(db),
    lineage: prior?.lineage ?? id,
    version: prior ? prior.version + 1 : 1,
    status: "candidate",
    kind: EXPLANATION,
    title: found.title,
    pattern: "",
    when: "",
    then: found.text,
    steps: [],
    scope: projectId ? "project" : "global",
    projectId,
    domain: domains.sort((a, b) => domains.filter((d) => d === b).length - domains.filter((d) => d === a).length)[0] ?? null,
    sourceIds: ids,
    evidence: found.evidence,
    counterexamples: [],
    exceptions: pointingAt(db, ids, "exception_to"),
    issues: [],
    memoryId: null,
    runId: run.id,
    supersedes: prior?.id ?? null,
    createdAt: now(),
    updatedAt: now(),
  };
  // What the brain believes is only replaced by something it would believe as well.
  if (prior?.status === "active" && !isOld && weigh(db, k).stand !== "belief") {
    counts.unchanged++;
    return null;
  }
  insertKnowledge(db, k);
  if (prior && prior.status !== "active") setStatus(db, prior.id, "superseded");
  else if (isOld && weigh(db, k).stand !== "belief") {
    setStatus(db, prior.id, "superseded");
    if (prior.memoryId) withdrawRule(db, prior.memoryId, `Replaced by ${k.code} v${k.version}`, prior.id);
  }
  prior ? counts.versioned++ : counts.created++;
  return k;
}

function letGo(db: DbConnection, k: Knowledge, why: string): void {
  if (k.memoryId) withdrawRule(db, k.memoryId, `${k.code} is no longer used: ${why}`, k.id);
  db.prepare("UPDATE knowledge SET status = 'retired', issues = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...k.issues, why]), now(), k.id);
}

/** Groups the model has looked at. The same memories get the same answer, so it is not asked again. */
class Considered {
  private seen: string[];
  constructor(private store: MemoryStore, raw: string | null) {
    this.seen = j<string[]>(raw, []);
  }
  key(group: SourceRow[]): string {
    return createHash("sha256").update(group.map((g) => g.id).sort().join(",")).digest("hex").slice(0, 16);
  }
  has(group: SourceRow[]): boolean {
    return this.seen.includes(this.key(group));
  }
  async add(group: SourceRow[]): Promise<void> {
    if (this.has(group)) return;
    this.seen = [...this.seen, this.key(group)].slice(-2000);
    await this.store.setMeta(CONSIDERED_KEY, JSON.stringify(this.seen));
  }
}

/** Answers for all, a few at a time. One that fails does not lose the others. */
async function inTurns<T, R>(items: T[], most: number, work: (item: T) => Promise<R>): Promise<Array<PromiseSettledResult<R>>> {
  const out: Array<PromiseSettledResult<R>> = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]).then((value) => ({ status: "fulfilled" as const, value }), (reason: unknown) => ({ status: "rejected" as const, reason }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(most, items.length) }, worker));
  return out;
}

/** Look for knowledge in the memories one view can see: the given ones, or every group that is close in meaning. */
export async function runConsolidation(store: MemoryStore, req: ConsolidationRequest = {}): Promise<{ run: ConsolidationRun | null; knowledge: Knowledge[] }> {
  const db = store.connection();
  const runId = generateUlid();
  const explicit = !!(req.ids && req.ids.length);
  const provider = store.settings.summaryProvider;
  if (!provider?.apiKey || req.useModel === false) {
    if (req.background) return { run: null, knowledge: [] };
    throw new MemoryStoreError("Seeing what several memories have in common takes a processing model. Set one up in Settings first.");
  }
  const counts: RunCounts = { sources: 0, groups: 0, created: 0, versioned: 0, unchanged: 0, noRule: 0 };
  const sources = selectSources(store, req);
  let groups: Group[] = groupSources(db, sources, explicit).map((rows) => ({ rows }));
  const considered = new Considered(store, await store.getMeta(CONSIDERED_KEY));
  if (req.background && store.projectId) groups = groups.filter((g) => g.rows.some((r) => r.project_id)); // shared memories by themselves are looked at in the view of no project
  if (!explicit) {
    endCorrected(db, store.projectId ?? null);
    const all = [...secondLooks(store, sources), ...groups];
    groups = all.filter((g, i) => !considered.has(g.rows) && all.findIndex((x) => considered.key(x.rows) === considered.key(g.rows)) === i && !before(db, g, false).skip).slice(0, req.background?.groupsLeft ?? MAX_GROUPS);
  }
  if (req.background) {
    req.background.groupsLeft -= groups.length;
    if (!groups.length) return { run: null, knowledge: [] };
  }
  counts.sources = sources.length;
  counts.groups = groups.length;

  const created: Knowledge[] = [];
  db.prepare("INSERT INTO consolidation_runs (id, scope, status, method, summary, created_at) VALUES (?, ?, 'running', ?, '{}', ?)").run(
    runId,
    JSON.stringify({ ids: req.ids ?? null, domain: req.domain ?? null, projectId: store.projectId, ...(req.background ? { background: true } : {}) }),
    `model:${providerName(provider)}/${provider.model}`,
    now(),
  );
  try {
    if (explicit && sources.length < 2) throw new MemoryStoreError("Select at least two active experiences in scope to consolidate.");
    const answers = await inTurns(groups, AT_ONCE, async (g) => (before(db, g, explicit).skip ? null : workOut(store, g.rows)));
    for (const [i, answer] of answers.entries()) {
      if (answer.status === "rejected") continue;
      const k = keep(db, groups[i], answer.value, { id: runId, explicit, counts });
      if (k) created.push(k);
      await considered.add(groups[i].rows);
    }
    await settleKnowledge(store);
    const failed = answers.find((a) => a.status === "rejected");
    if (failed) throw failed.reason;
    db.prepare("UPDATE consolidation_runs SET status = 'completed', summary = ?, finished_at = ? WHERE id = ?").run(JSON.stringify(counts), now(), runId);
  } catch (err) {
    db.prepare("UPDATE consolidation_runs SET status = 'failed', error = ?, summary = ?, finished_at = ? WHERE id = ?").run(
      err instanceof Error ? err.message : String(err),
      JSON.stringify(counts),
      now(),
      runId,
    );
    throw err;
  }
  return { run: listRuns(db, 50).find((r) => r.id === runId) ?? null, knowledge: created.map((k) => getKnowledge(db, k.id)!) };
}

/**
 * Let go of what is in doubt with too little left to explain: all but one of
 * the memories it was built on are corrected. Not at the moment of the
 * correction, so that one taken back soon makes it true again.
 */
function endCorrected(db: DbConnection, projectId: string | null): void {
  for (const k of listKnowledge(db, { status: "needs_review" })) {
    if (k.projectId === projectId && weigh(db, k).stand === "doubt" && restsOn(k).some((id) => pointingAt(db, [id], "contradicts").length) && uncorrected(db, k).length < 2) letGo(db, k, "It is over: what it was built on was corrected.");
  }
}

/**
 * What has to be looked at once more: a rule from before knowledge had to
 * explain something, with the memories it was made from, and knowledge in doubt,
 * with what is left of its memories and what corrects them. It is reworded, or
 * it goes.
 */
function secondLooks(store: MemoryStore, sources: SourceRow[]): Group[] {
  const db = store.connection();
  const byId = new Map(sources.map((r) => [r.id, r]));
  return listKnowledge(db)
    .filter((k) => OPEN_STATUS.includes(k.status) && k.projectId === (store.projectId ?? null))
    .flatMap((k) => {
      const against = k.status === "needs_review" ? weigh(db, k).against.map((e) => e.memoryId) : [];
      // without the correction itself, it would only find the old answer again
      if ((k.kind === EXPLANATION && !against.length) || against.some((id) => !byId.has(id))) return [];
      return [{ rows: [...new Set([...k.sourceIds, ...against])].flatMap((id) => byId.get(id) ?? []), of: k.id }];
    })
    .filter((g) => g.rows.length >= 2);
}

/**
 * The brain looking back over what it went through, one project at a time so
 * two projects are never mixed. Part of the background maintenance. Returns how
 * many things it worked out or reworded.
 */
export async function formRules(root: MemoryStore, projectIds: string[], opts: { useModel: boolean }): Promise<number> {
  const background = { groupsLeft: MAX_BACKGROUND_GROUPS };
  let formed = 0;
  for (const projectId of [null, ...projectIds]) {
    const { knowledge } = await runConsolidation(root.forProject(projectId), { background, useModel: opts.useModel });
    formed += knowledge.length;
  }
  return formed;
}

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function insertKnowledge(db: DbConnection, k: Knowledge): void {
  db.prepare(
    `INSERT INTO knowledge (id, code, lineage, version, status, kind, title, pattern, when_text, then_text, steps, scope, project_id, domain, source_ids, evidence, counterexamples, exceptions, issues, memory_id, run_id, supersedes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    k.id, k.code, k.lineage, k.version, k.status, k.kind, k.title, k.pattern, k.when, k.then, JSON.stringify(k.steps), k.scope, k.projectId, k.domain,
    JSON.stringify(k.sourceIds), JSON.stringify(k.evidence), JSON.stringify(k.counterexamples), JSON.stringify(k.exceptions), JSON.stringify(k.issues),
    k.memoryId, k.runId, k.supersedes, k.createdAt, k.updatedAt,
  );
}

/**
 * Start believing a rule: write its retrievable `task_pattern` memory (or bring
 * it back), link the memories that show it with `derived_from`, and let go of
 * the version it replaces.
 */
async function believe(root: MemoryStore, k: Knowledge, why: string, sessions: number): Promise<void> {
  const db = root.connection();
  // a project's rule is stored in that project, whichever view settles it
  const store = k.scope === "project" && k.projectId && k.projectId !== root.projectId ? root.forProject(k.projectId) : root;
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  let memoryId = k.memoryId;
  if (memoryId) {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(now(), memoryId);
  } else {
    const mem = await store.store({
      content: ruleText(k),
      type: "task_pattern",
      scope: k.scope === "project" ? "project" : "global",
      domain: k.domain ?? undefined,
      confidence: Math.min(0.95, 0.5 + 0.1 * sessions),
      tags: ["knowledge", k.code.toLowerCase()],
      metadata: { knowledgeId: k.id, lineage: k.lineage, version: k.version, synthesized: true, sourceEpisodeIds: shown },
    });
    memoryId = mem.id;
    for (const sid of shown) {
      try {
        await store.relate(sid, mem.id, "derived_from");
      } catch {
        /* already linked, or the source has faded */
      }
    }
  }

  db.exec("BEGIN");
  try {
    for (const old of knowledgeVersions(db, k.lineage)) {
      if (old.id === k.id || old.status !== "active") continue;
      setStatus(db, old.id, "superseded");
      if (old.memoryId && old.memoryId !== memoryId) withdrawRule(db, old.memoryId, `Replaced by ${k.code} v${k.version}`, old.id);
    }
    db.prepare("UPDATE knowledge SET status = 'active', memory_id = ?, updated_at = ? WHERE id = ?").run(memoryId, now(), k.id);
    recordEvent(db, memoryId, "knowledge", `Believed: ${why}`, { knowledgeId: k.id, sources: shown }, "brain");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Someone says a rule is wrong. That ends it, and the same memories never bring
 * it back. With `instead`, what is right is kept as a correction, so agents
 * learn that too.
 */
export async function rejectKnowledge(root: MemoryStore, id: string, reason: string, instead?: string): Promise<Knowledge> {
  const db = root.connection();
  const k = getKnowledge(db, id);
  if (!k) throw new MemoryStoreError(`Knowledge ${id} not found.`);
  if (!OPEN_STATUS.includes(k.status)) throw new MemoryStoreError(`${k.code} is already out of use.`);
  const given = reason?.trim();
  const why = given || "You said it is wrong";
  const right = instead?.trim();
  if (right) {
    const store = k.scope === "project" && k.projectId && k.projectId !== root.projectId ? root.forProject(k.projectId) : root;
    const mem = await storeMemory(
      store,
      { content: right, type: "lesson_learned", scope: k.scope === "project" ? "project" : "global", domain: k.domain ?? undefined, confidence: 0.9, tags: ["correction"], category: "correction", metadata: { corrects: k.code } },
      why,
      "ui",
    );
    if (k.memoryId) await relateMemories(store, mem.id, k.memoryId, "contradicts", why, "ui");
  }
  db.prepare("UPDATE knowledge SET status = 'rejected', issues = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...k.issues, given ? `You said it is wrong: ${given}` : "You said it is wrong."]), now(), k.id);
  if (k.memoryId) withdrawRule(db, k.memoryId, `Rule ${k.code} is wrong: ${why}`, k.id, "ui");
  return getKnowledge(db, k.id)!;
}
