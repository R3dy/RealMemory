/**
 * Knowledge: rules the brain draws from what several sessions went through.
 *
 * Nobody approves a rule. Evidence decides where it stands, and that changes
 * the moment the evidence does:
 *
 *  - hunch (`candidate`): fewer than {@link SESSIONS_TO_BELIEVE} sessions show
 *    it. The brain keeps it to itself.
 *  - belief (`active`): enough separate sessions show it and nothing disputes
 *    it. It is written as a retrievable `task_pattern` memory, linked to its
 *    sources with `derived_from`, and agents get it.
 *  - doubt (`needs_review`): a memory behind it was corrected, archived or
 *    deleted, or the rule itself was corrected. Agents stop getting it at once.
 *    It is believed again only when the evidence holds up again.
 *
 * What a person says is strong evidence, not a required step: calling a rule
 * wrong ends it (`rejected`), and the same memories never bring it back.
 *
 * Not every source counts. A memory backs a rule only when it shows the rule by
 * itself (`EvidenceNote.shows`). Being about the same subject is not enough:
 * otherwise a second session confirming one of twenty loosely related memories
 * would make the brain believe whatever was drafted from all twenty.
 *
 * Rules form in the background ({@link formRules}) from memories that are close
 * in meaning and come from at least two sessions. Synthesis uses the processing
 * model when it is allowed to, and may answer that there is no rule. Without a
 * model, a rule is a memory's own words that another session said too.
 * The original experiences are never modified.
 */

import { createHash } from "node:crypto";
import { generateUlid } from "./db/ulid";
import type { DbConnection } from "./db/connection";
import { recordEvent, relateMemories, ruleText, storeMemory, withdrawRule } from "./lifecycle";
import { addsNothing } from "./lexical";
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
/** Memories this close in meaning, on average, may be about one rule. */
const SAME_THEME = 0.55;
/** Most memories in one group. More than this is a subject, not a rule. */
const MAX_THEME = 12;
/** Most questions to the processing model in one background pass. */
const MAX_MODEL_CALLS = 5;
/** Most groups one run looks at when someone asked for it. */
const MAX_GROUPS = 20;
const CONSIDERED_KEY = "knowledge:considered";
/** How many separate sessions must show a rule before the brain believes it. */
export const SESSIONS_TO_BELIEVE = 2;

/** Stored names: `candidate` is a hunch, `active` a belief, `needs_review` a doubt. */
export type KnowledgeStatus = "candidate" | "active" | "needs_review" | "superseded" | "rejected" | "retired";

export interface EvidenceNote {
  memoryId: string;
  note: string;
  /** "supports" | "counterexample" | "exception" */
  role: string;
  /** This memory shows the rule by itself, so the sessions behind it count. */
  shows?: boolean;
}

/** Where a rule stands, worked out from what is stored right now. */
export interface Standing {
  stand: "hunch" | "belief" | "doubt";
  /** Separate known sessions that show the rule. */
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
  /** Ask the processing model. Defaults to yes when one is set up. */
  useModel?: boolean;
  /** Nobody is waiting: skip groups looked at before, and store only what the model found or two sessions said. */
  background?: { modelCallsLeft: number };
}

interface SourceRow {
  id: string;
  content: string;
  type: string;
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
      .prepare(`SELECT id, content, type, scope, project_id, domain, tags, weight, confidence, created_at, embedding FROM memories WHERE status = 'active' AND id IN (${ph}) AND ${scopeSql}`)
      .all(...ids, pid) as unknown as SourceRow[];
  }
  const tph = SOURCE_TYPES.map(() => "?").join(",");
  const params: unknown[] = [...SOURCE_TYPES, pid];
  let sql = `SELECT id, content, type, scope, project_id, domain, tags, weight, confidence, created_at, embedding FROM memories WHERE status = 'active' AND type IN (${tph}) AND ${scopeSql}`;
  if (req.domain) {
    sql += " AND domain = ?";
    params.push(req.domain);
  }
  // Mistakes the brain noticed itself are rules already (see learning/).
  sql += " AND COALESCE(category, '') != 'learned' ORDER BY created_at DESC LIMIT ?";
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
  if (rows.some((r) => r.embedding)) {
    // One session cannot show a rule, however much it wrote about it.
    return groupByMeaning(rows).filter((g) => new Set(g.flatMap((r) => [...sessionsBehind(db, r.id)])).size >= SESSIONS_TO_BELIEVE);
  }
  // Without search by meaning, the topic tag is all there is.
  const by = new Map<string, SourceRow[]>();
  for (const r of rows) {
    const k = r.domain ?? "(no domain)";
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(r);
  }
  return [...by.values()].filter((g) => g.length >= 2).map((g) => g.sort((a, b) => b.weight - a.weight).slice(0, MAX_SOURCES));
}

// ---------------------------------------------------------------------------
// Synthesis

interface Draft {
  title: string;
  pattern: string;
  when: string;
  then: string;
  steps: string[];
  evidence: EvidenceNote[];
}

function firstSentence(s: string, max = 160): string {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  const out = m ? m[1] : t;
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

const IMPERATIVE = /^(always|never|avoid|check|confirm|do|don't|ensure|give|keep|make|prefer|rehearse|run|set|take|test|use|verify|wait)\b/i;

const sentences = (s: string) => s.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/);

/** The first sentence of a memory that reads as an instruction. */
function instruction(r: SourceRow): string | null {
  const t = sentences(r.content).find((x) => IMPERATIVE.test(x));
  return t && t.length > 220 ? `${t.slice(0, 219)}…` : t ?? null;
}

/**
 * Whether one sentence of a memory states the rule. Being close in meaning is
 * not enough: "install with npm" and "install with pnpm" are almost the same
 * vector, and counting one as support for the other would turn a disagreement
 * into a belief.
 */
const states = (r: SourceRow, rule: string) => sentences(r.content).some((x) => addsNothing(rule, x));

const RULE_TYPES = ["task_pattern", "lesson_learned", "codebase_fact"];

/** Deterministic synthesis from the sources' own words; no model involved. */
function heuristicDraft(group: SourceRow[], avoid: Set<string> = new Set()): Draft {
  // The rule comes from the strongest lesson or fact; exceptions stay out of
  // it (they are listed separately).
  const rank = (r: SourceRow) => (avoid.has(r.id) ? 2 : RULE_TYPES.includes(r.type) ? 0 : 1);
  const top = [...group].sort((a, b) => rank(a) - rank(b) || b.weight - a.weight);
  // The rule is one memory's own words, so only memories that say the same show it.
  const ruleOf = (r: SourceRow) => instruction(r) ?? firstSentence(r.content, 220);
  const saying = (from: SourceRow) => group.filter((r) => !avoid.has(r.id) && (r.id === from.id || states(r, ruleOf(from))));
  const from = top.filter((r) => !avoid.has(r.id)).sort((a, b) => saying(b).length - saying(a).length)[0] ?? top[0];
  const rule = ruleOf(from);
  const shown = new Set(saying(from).map((r) => r.id));
  return {
    title: firstSentence(rule, 90).replace(/[.!]$/, ""),
    pattern: shown.size > 1 ? `${shown.size} memories say this.` : "One memory says this. The others are about the same subject.",
    when: "",
    then: rule,
    steps: [],
    evidence: group.map((r) => ({
      memoryId: r.id,
      role: "supports",
      note: r.id === from.id ? "The rule is in its words." : shown.has(r.id) ? "Says the same." : "About the same subject.",
      ...(shown.has(r.id) ? { shows: true } : {}),
    })),
  };
}

/** Ask the processing model for the rule. Null without a model, "none" when it finds no shared rule. */
async function modelDraft(store: MemoryStore, group: SourceRow[]): Promise<Draft | "none" | null> {
  const provider = store.settings.summaryProvider;
  if (!provider || !provider.apiKey) return null;
  const list = group.map((r) => `- [${r.id}] (${r.type}) ${r.content.slice(0, 600)}`).join("\n");
  const prompt = `Below are things AI agents wrote down in different work sessions.
Is there ONE rule that at least two of them show, each on its own, without help from the others?
Being about the same subject is not enough. Two different facts about one subject are not a rule. If you would need "and" to join two pieces of advice, there is no single rule.
Only use what they say. Keep every name, number, command and path exactly as written.

If there is no such rule, return {"rule": null}.
Otherwise return {"title": str, "when": str, "then": str, "pattern": str, "steps": [str], "evidence": [{"memoryId": str, "note": str}]}
- title: the rule in under 12 words
- when: the situation it applies to, one sentence
- then: what to do or what is true, one or two short sentences
- pattern: why it holds, one sentence
- steps: only when order matters, otherwise []
- evidence: only the ones that show the rule on their own, by the id in brackets, with a note of a few words on what each shows
Return JSON only.

${list}`;
  const text = await callSummaryProvider(provider, prompt);
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Model reply had no JSON object.");
  const raw = JSON.parse(m[0]) as Partial<Draft> & { rule?: unknown; evidence?: Array<{ memoryId?: string; note?: string }> };
  const ids = new Set(group.map((g) => g.id));
  const shown = [...new Map((raw.evidence ?? []).filter((e) => e.memoryId && ids.has(e.memoryId)).map((e) => [e.memoryId!, e])).values()];
  if (!raw.title || !raw.then || shown.length < 2) return "none";
  return {
    title: String(raw.title ?? "Untitled pattern").slice(0, 120),
    pattern: String(raw.pattern ?? ""),
    when: String(raw.when ?? ""),
    then: String(raw.then ?? ""),
    steps: Array.isArray(raw.steps) ? raw.steps.map(String).slice(0, 8) : [],
    // drop citations to anything that is not one of the sources
    evidence: shown.map((e) => ({ memoryId: String(e.memoryId), note: String(e.note ?? ""), role: "supports", shows: true })),
  };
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
 * second witness. Without a log it is the agent's connection.
 */
export function sessionsBehind(db: DbConnection, memoryId: string): Set<string> {
  const who = (json: string) => `COALESCE(json_extract(${json}, '$.conversation'), json_extract(${json}, '$.session'))`;
  const rows = db
    .prepare(
      `SELECT CASE WHEN json_valid(source) THEN ${who("source")} END AS s FROM memories WHERE id = ?
       UNION
       SELECT ${who("detail")} FROM memory_events WHERE memory_id = ? AND action = 'reinforce'`,
    )
    .all(memoryId, memoryId) as Array<{ s: string | null }>;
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
  if (sessions.size >= SESSIONS_TO_BELIEVE) return { ...base, stand: "belief", why: `${sessions.size} separate sessions show it, and nothing disputes it.` };
  return {
    ...base,
    stand: "hunch",
    why: sessions.size ? "Only one session shows it so far." : "No session is known to show it yet.",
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
// Forming rules

/** The memories a rule rests on: the ones that show it, or all of them for a rule from before that was recorded. */
function restsOn(k: Knowledge): string[] {
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  return shown.length ? shown : k.sourceIds;
}

/** True when `ids` is the same experience the rule came from, possibly with more added. */
function sameExperience(k: Knowledge, ids: string[]): boolean {
  if (overlap(k.sourceIds, ids) >= 0.5) return true;
  if (!k.evidence.some((e) => e.shows)) return false;
  const rests = restsOn(k);
  return rests.filter((x) => ids.includes(x)).length * 2 > rests.length;
}

interface RunCounts {
  sources: number;
  groups: number;
  created: number;
  versioned: number;
  unchanged: number;
  noRule: number;
}

/** Look for one rule in one group of memories and store it. Returns the rule, or null when there is nothing new. */
async function considerGroup(store: MemoryStore, group: SourceRow[], run: { id: string; useModel: boolean; explicit: boolean; background: boolean; counts: RunCounts; modelFailed?: boolean }): Promise<Knowledge | null> {
  const db = store.connection();
  const { counts } = run;
  const ids = group.map((g) => g.id);
  const exceptions = pointingAt(db, ids, "exception_to");
  const near = listKnowledge(db, { includeHistory: true }).filter((k) => sameExperience(k, ids)).sort((a, b) => b.version - a.version);
  const prior = near.find((k) => OPEN_STATUS.includes(k.status));
  const settledBefore = near.some((k) => k.status === "rejected" || (k.status === "retired" && sameSet(k.sourceIds, ids)));
  // Rules from before `shows` existed are looked at once more.
  const seen = prior && sameSet(prior.sourceIds, ids) && prior.evidence.some((e) => e.shows);
  // What a person confirmed is not reworded behind their back.
  if (seen || (!prior && !run.explicit && settledBefore) || (prior?.status === "active" && weigh(db, prior).vouched)) {
    counts.unchanged++;
    return null;
  }

  run.modelFailed = false;
  const drafted = run.useModel
    ? await modelDraft(store, group).catch((e: unknown) => {
        if (run.background) throw e;
        run.modelFailed = true;
        return null;
      })
    : null;
  if (drafted === "none") {
    counts.noRule++;
    // On a second look its memories do not share a rule.
    if (prior && prior.status !== "active") retire(db, prior, "Its memories turned out not to share one rule.");
    return null;
  }
  const draft = drafted ?? heuristicDraft(group, new Set(exceptions.map((e) => e.memoryId)));

  // One project's experience never becomes a rule for the others.
  const projectId = group.find((g) => g.project_id)?.project_id ?? null;
  const domains = group.map((g) => g.domain).filter((d): d is string => !!d);
  const id = generateUlid();
  const k: Knowledge = {
    id,
    code: prior ? prior.code : nextCode(db),
    lineage: prior?.lineage ?? id,
    version: prior ? prior.version + 1 : 1,
    status: "candidate",
    kind: "procedure",
    title: draft.title,
    pattern: draft.pattern,
    when: draft.when,
    then: draft.then,
    steps: draft.steps,
    scope: projectId ? "project" : "global",
    projectId,
    domain: domains.sort((a, b) => domains.filter((d) => d === b).length - domains.filter((d) => d === a).length)[0] ?? null,
    sourceIds: ids,
    evidence: draft.evidence,
    counterexamples: [],
    exceptions,
    issues: run.modelFailed ? ["The processing model did not answer, so this is one memory's own words."] : [],
    memoryId: null,
    runId: run.id,
    supersedes: prior?.id ?? null,
    createdAt: now(),
    updatedAt: now(),
  };
  // A rule the brain believes is only replaced by one it would believe as well,
  // and it does not note down its own hunches when all it has is one memory's words.
  if ((prior?.status === "active" || (run.background && !drafted)) && weigh(db, k).stand !== "belief") {
    counts.unchanged++;
    return null;
  }
  insertKnowledge(db, k);
  if (prior && prior.status !== "active") setStatus(db, prior.id, "superseded");
  prior ? counts.versioned++ : counts.created++;
  return k;
}

function retire(db: DbConnection, k: Knowledge, why: string): void {
  db.prepare("UPDATE knowledge SET status = 'retired', issues = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...k.issues, why]), now(), k.id);
}

/** Groups the model has looked at. The same memories get the same answer, so it is not asked again. */
class Considered {
  private seen: string[];
  constructor(private store: MemoryStore, raw: string | null) {
    this.seen = j<string[]>(raw, []);
  }
  private key(group: SourceRow[]): string {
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

/** Look for rules in the memories one view can see: the given ones, or every group that is close in meaning. */
export async function runConsolidation(store: MemoryStore, req: ConsolidationRequest = {}): Promise<{ run: ConsolidationRun | null; knowledge: Knowledge[] }> {
  const db = store.connection();
  const runId = generateUlid();
  const explicit = !!(req.ids && req.ids.length);
  const provider = store.settings.summaryProvider;
  const useModel = !!provider?.apiKey && req.useModel !== false;
  const counts: RunCounts = { sources: 0, groups: 0, created: 0, versioned: 0, unchanged: 0, noRule: 0 };
  const sources = selectSources(store, req);
  let groups = groupSources(db, sources, explicit);
  const considered = new Considered(store, await store.getMeta(CONSIDERED_KEY));
  if (req.background && store.projectId) groups = groups.filter((g) => g.some((r) => r.project_id)); // shared memories by themselves are looked at in the view of no project
  if (useModel && !explicit) groups = [...secondLooks(store, sources), ...groups].filter((g) => !considered.has(g)).slice(0, req.background?.modelCallsLeft ?? MAX_GROUPS);
  if (req.background) {
    if (useModel) req.background.modelCallsLeft -= groups.length;
    if (!groups.length) return { run: null, knowledge: [] };
  }
  counts.sources = sources.length;
  counts.groups = groups.length;

  const created: Knowledge[] = [];
  db.prepare("INSERT INTO consolidation_runs (id, scope, status, method, summary, created_at) VALUES (?, ?, 'running', ?, '{}', ?)").run(
    runId,
    JSON.stringify({ ids: req.ids ?? null, domain: req.domain ?? null, projectId: store.projectId, ...(req.background ? { background: true } : {}) }),
    useModel ? `model:${providerName(provider!)}/${provider!.model}` : "heuristic",
    now(),
  );
  try {
    if (explicit && sources.length < 2) throw new MemoryStoreError("Select at least two active experiences in scope to consolidate.");
    const run = { id: runId, useModel, explicit, background: !!req.background, counts, modelFailed: false };
    for (const group of groups) {
      const k = await considerGroup(store, group, run);
      if (k) created.push(k);
      if (useModel && !run.modelFailed) await considered.add(group);
    }
    await settleKnowledge(store);
    if (req.background && !counts.created && !counts.versioned && !counts.noRule) db.prepare("DELETE FROM consolidation_runs WHERE id = ?").run(runId); // nothing happened
    else db.prepare("UPDATE consolidation_runs SET status = 'completed', summary = ?, finished_at = ? WHERE id = ?").run(JSON.stringify(counts), now(), runId);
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
 * Rules drafted before it was recorded which memories show them. The model gets
 * to say which do, or that they never shared a rule.
 */
function secondLooks(store: MemoryStore, sources: SourceRow[]): SourceRow[][] {
  const byId = new Map(sources.map((r) => [r.id, r]));
  return listKnowledge(store.connection())
    .filter((k) => OPEN_STATUS.includes(k.status) && !k.memoryId && k.projectId === (store.projectId ?? null) && !k.evidence.some((e) => e.shows))
    .map((k) => k.sourceIds.flatMap((id) => byId.get(id) ?? []))
    .filter((g) => g.length >= 2);
}

/**
 * The brain looking back over what it went through, one project at a time so
 * two projects are never mixed. Part of the background maintenance. Returns how
 * many rules it formed or reworded.
 */
export async function formRules(root: MemoryStore, projectIds: string[], opts: { useModel: boolean }): Promise<number> {
  const background = { modelCallsLeft: MAX_MODEL_CALLS };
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
