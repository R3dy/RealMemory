/**
 * Knowledge Forge: consolidate source experiences into reusable knowledge
 * with its evidence kept attached.
 *
 * A consolidation run reads a bounded set of active experiences (selected
 * ids, or a domain), groups them, and writes one *candidate* per group. A
 * candidate keeps: when it applies, the rule or procedure, the source ids,
 * per-source evidence notes, counterexamples (memories linked by
 * `contradicts`), exceptions (`exception_to`), and open issues such as thin
 * support. Candidates never shape recall. Promoting one writes a retrievable
 * `task_pattern` memory linked to every source with `derived_from`, so recall
 * can find it under its scope and anyone can trace it back.
 *
 * Re-running over overlapping sources does not duplicate: it creates the next
 * version in the same lineage and marks the older candidate superseded. The
 * original experiences are never modified.
 *
 * Synthesis uses the configured summary provider when one is set (the same
 * client auto-summarization uses). Without one, a deterministic heuristic
 * builds the candidate from the sources' own text, and says so.
 */

import { generateUlid } from "./db/ulid";
import type { DbConnection } from "./db/connection";
import { recordEvent } from "./lifecycle";
import { MemoryStoreError } from "./errors";
import type { MemoryStore } from "./store";
import { callSummaryProvider, providerName } from "./summarize";
import type { MemoryType } from "./types";

/** Experiences a run reads from. Existing task patterns are knowledge, not sources. */
export const SOURCE_TYPES: MemoryType[] = ["lesson_learned", "contextual_note", "session_summary", "codebase_fact"];
const MAX_SOURCES = 40;
const MIN_SUPPORT = 3;

export type KnowledgeStatus = "candidate" | "active" | "needs_review" | "superseded" | "rejected" | "retired";

export interface EvidenceNote {
  memoryId: string;
  note: string;
  /** "supports" | "counterexample" | "exception" */
  role: string;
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
  const r = db.prepare("SELECT * FROM knowledge WHERE id = ? OR code = ?").get(id, id) as Record<string, unknown> | undefined;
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
  const scopeSql = "(project_id IS ? OR project_id IS NULL)";
  if (req.ids && req.ids.length > 0) {
    const ids = req.ids.slice(0, MAX_SOURCES);
    const ph = ids.map(() => "?").join(",");
    return db
      .prepare(`SELECT id, content, type, scope, project_id, domain, tags, weight, confidence, created_at FROM memories WHERE status = 'active' AND id IN (${ph}) AND ${scopeSql}`)
      .all(...ids, pid) as unknown as SourceRow[];
  }
  const tph = SOURCE_TYPES.map(() => "?").join(",");
  const params: unknown[] = [...SOURCE_TYPES, pid];
  let sql = `SELECT id, content, type, scope, project_id, domain, tags, weight, confidence, created_at FROM memories WHERE status = 'active' AND type IN (${tph}) AND ${scopeSql}`;
  if (req.domain) {
    sql += " AND domain = ?";
    params.push(req.domain);
  }
  sql += " ORDER BY weight DESC LIMIT ?";
  params.push(MAX_SOURCES);
  return db.prepare(sql).all(...params) as unknown as SourceRow[];
}

function groupSources(rows: SourceRow[], explicit: boolean): SourceRow[][] {
  if (explicit) return rows.length >= 2 ? [rows] : [];
  const by = new Map<string, SourceRow[]>();
  for (const r of rows) {
    const k = r.domain ?? "(no domain)";
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(r);
  }
  return [...by.values()].filter((g) => g.length >= 2);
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

const STOP = new Set(
  "the a an and or of to in on for with is are was were be been it this that as at by from we you i not no but if then when into our their its use used using should must can will".split(" "),
);

function words(s: string): string[] {
  return s.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? [];
}

function firstSentence(s: string, max = 160): string {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  const out = m ? m[1] : t;
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

const IMPERATIVE = /^(always|never|avoid|check|confirm|do|don't|ensure|give|keep|make|prefer|rehearse|run|set|take|test|use|verify|wait)\b/i;

/** The first sentence, in source order, that reads as an instruction. */
function instruction(rows: SourceRow[]): string | null {
  for (const r of rows) {
    for (const sentence of r.content.replace(/\s+/g, " ").match(/[^.!?]+[.!?]?/g) ?? []) {
      const t = sentence.trim();
      if (IMPERATIVE.test(t)) return t.length > 220 ? `${t.slice(0, 219)}…` : t;
    }
  }
  return null;
}

/** Deterministic synthesis from the sources' own words; no model involved. */
const RULE_TYPES = ["task_pattern", "lesson_learned", "codebase_fact"];

function heuristicDraft(group: SourceRow[], avoid: Set<string> = new Set()): Draft {
  const freq = new Map<string, number>();
  for (const r of group) for (const w of new Set([...words(r.content), ...j<string[]>(r.tags, [])])) freq.set(w, (freq.get(w) ?? 0) + 1);
  const shared = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([w]) => w);
  // The rule comes from the strongest lesson or pattern; exceptions and
  // counterexamples stay out of it (they are listed separately).
  const rank = (r: SourceRow) => (avoid.has(r.id) ? 2 : RULE_TYPES.includes(r.type) ? 0 : 1);
  const top = [...group].sort((a, b) => rank(a) - rank(b) || b.weight - a.weight);
  const domain = group[0].domain ?? "general";
  const terms = shared.slice(0, 3);
  const title = terms.length ? `${capitalize(domain)}: ${terms.join(", ")}` : `${capitalize(domain)} pattern`;
  return {
    title,
    pattern: `${group.length} experiences in ${domain} share ${terms.length ? terms.join(", ") : "a domain but few common terms"}.`,
    when: terms.length ? `Work in ${domain} that involves ${terms.join(" or ")}.` : `Work in ${domain}.`,
    then: instruction(top.filter((r) => !avoid.has(r.id))) ?? firstSentence(top[0].content, 220),
    steps: top.slice(1, 4).filter((r) => !avoid.has(r.id)).map((r) => firstSentence(r.content)),
    evidence: group.map((r) => {
      const overlap = words(r.content).filter((w) => terms.includes(w));
      return {
        memoryId: r.id,
        role: "supports",
        note: overlap.length ? `Mentions ${[...new Set(overlap)].join(", ")}.` : "Same domain; no shared terms (weak support).",
      };
    }),
  };
}

async function modelDraft(store: MemoryStore, group: SourceRow[]): Promise<Draft | null> {
  const provider = store.settings.summaryProvider;
  if (!provider || !provider.apiKey) return null;
  const list = group.map((r) => `- [${r.id}] (${r.type}) ${r.content.slice(0, 600)}`).join("\n");
  const prompt = `You consolidate an AI agent's experiences into one reusable rule.\nOnly use what the experiences say. If they do not agree, say so in the pattern.\nReturn JSON only: {"title": str, "pattern": str, "when": str, "then": str, "steps": [str], "evidence": [{"memoryId": str, "note": str}]}\nEvery evidence memoryId must be one of the ids below, with a short note on what it shows.\n\nExperiences:\n${list}`;
  const text = await callSummaryProvider(provider, prompt);
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Model reply had no JSON object.");
  const raw = JSON.parse(m[0]) as Partial<Draft> & { evidence?: Array<{ memoryId?: string; note?: string }> };
  const ids = new Set(group.map((g) => g.id));
  return {
    title: String(raw.title ?? "Untitled pattern").slice(0, 120),
    pattern: String(raw.pattern ?? ""),
    when: String(raw.when ?? ""),
    then: String(raw.then ?? ""),
    steps: Array.isArray(raw.steps) ? raw.steps.map(String).slice(0, 8) : [],
    // drop citations to anything that is not one of the sources
    evidence: (raw.evidence ?? [])
      .filter((e) => e.memoryId && ids.has(e.memoryId))
      .map((e) => ({ memoryId: String(e.memoryId), note: String(e.note ?? ""), role: "supports" })),
  };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function linked(db: DbConnection, ids: string[], type: string): EvidenceNote[] {
  if (ids.length === 0) return [];
  const ph = ids.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT r.source_id, r.target_id FROM relationships r
       WHERE r.type = ? AND (r.source_id IN (${ph}) OR r.target_id IN (${ph}))`,
    )
    .all(type, ...ids, ...ids) as Array<{ source_id: string; target_id: string }>;
  const seen = new Set<string>();
  const out: EvidenceNote[] = [];
  const read = db.prepare("SELECT id, content FROM memories WHERE id = ? AND status = 'active'");
  for (const r of rows) {
    // exception_to points from the exception to the rule it qualifies, so the
    // exception is always the source. contradicts is symmetric: report the end
    // outside the group when there is one.
    const mid = type === "exception_to" ? r.source_id : ids.includes(r.source_id) && !ids.includes(r.target_id) ? r.target_id : r.source_id;
    const anchor = mid === r.source_id ? r.target_id : r.source_id;
    if (seen.has(mid)) continue;
    const m = read.get(mid) as { id: string; content: string } | undefined;
    if (!m) continue;
    seen.add(mid);
    out.push({ memoryId: mid, role: type === "contradicts" ? "counterexample" : "exception", note: `${firstSentence(m.content, 140)} (linked to ${anchor} by ${type})` });
  }
  return out;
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

export async function runConsolidation(store: MemoryStore, req: ConsolidationRequest = {}): Promise<{ run: ConsolidationRun; knowledge: Knowledge[] }> {
  const db = store.connection();
  const runId = generateUlid();
  const explicit = !!(req.ids && req.ids.length);
  const useModel = !!store.settings.summaryProvider?.apiKey;
  const method = useModel ? `model:${providerName(store.settings.summaryProvider!)}/${store.settings.summaryProvider!.model}` : "heuristic";
  db.prepare("INSERT INTO consolidation_runs (id, scope, status, method, summary, created_at) VALUES (?, ?, 'running', ?, '{}', ?)").run(
    runId,
    JSON.stringify({ ids: req.ids ?? null, domain: req.domain ?? null, projectId: store.projectId }),
    method,
    now(),
  );

  const created: Knowledge[] = [];
  const counts = { sources: 0, groups: 0, created: 0, versioned: 0, unchanged: 0, needsReview: 0 };
  try {
    const sources = selectSources(store, req);
    counts.sources = sources.length;
    const groups = groupSources(sources, explicit);
    counts.groups = groups.length;
    if (explicit && sources.length < 2) throw new MemoryStoreError("Select at least two active experiences in scope to consolidate.");

    const existing = listKnowledge(db).filter((k) => ["candidate", "active", "needs_review"].includes(k.status));
    for (const group of groups) {
      const ids = group.map((g) => g.id);
      const counterexamples = linked(db, ids, "contradicts");
      const exceptions = linked(db, ids, "exception_to");
      let draft = await modelDraft(store, group).catch(() => null);
      const drafted = draft ? method : "heuristic";
      if (!draft) draft = heuristicDraft(group, new Set([...counterexamples, ...exceptions].map((e) => e.memoryId)));
      const issues: string[] = [];
      if (group.length < MIN_SUPPORT) issues.push(`Only ${group.length} supporting experiences; ${MIN_SUPPORT} or more are needed before this counts as established.`);
      if (counterexamples.length) issues.push(`${counterexamples.length} contradicting experience${counterexamples.length > 1 ? "s" : ""} found.`);
      const weak = draft.evidence.filter((e) => /weak support/.test(e.note)).length;
      if (weak) issues.push(`${weak} source${weak > 1 ? "s" : ""} share the domain but not the pattern.`);
      if (drafted === "heuristic" && useModel) issues.push("Model synthesis failed; built from source text instead.");

      const scope = group.every((g) => g.project_id && g.project_id === store.projectId) ? "project" : "global";
      const domain = group[0].domain ?? null;
      const prior = existing
        .filter((k) => (k.domain ?? null) === domain && overlap(k.sourceIds, ids) >= 0.5)
        .sort((a, b) => b.version - a.version)[0];

      if (prior && sameSet(prior.sourceIds, ids) && prior.issues.join("|") === issues.join("|")) {
        counts.unchanged++;
        continue;
      }

      const id = generateUlid();
      const k: Knowledge = {
        id,
        code: prior ? prior.code.replace(/\.v\d+$/, "") : nextCode(db),
        lineage: prior?.lineage ?? id,
        version: prior ? prior.version + 1 : 1,
        status: "candidate",
        kind: "procedure",
        title: draft.title,
        pattern: draft.pattern,
        when: draft.when,
        then: draft.then,
        steps: draft.steps,
        scope,
        projectId: scope === "project" ? store.projectId : null,
        domain,
        sourceIds: ids,
        evidence: draft.evidence,
        counterexamples,
        exceptions,
        issues,
        memoryId: null,
        runId,
        supersedes: prior?.id ?? null,
        createdAt: now(),
        updatedAt: now(),
      };
      insertKnowledge(db, k);
      if (prior && prior.status === "candidate") {
        db.prepare("UPDATE knowledge SET status = 'superseded', updated_at = ? WHERE id = ?").run(now(), prior.id);
      }
      prior ? counts.versioned++ : counts.created++;
      if (issues.length) counts.needsReview++;
      created.push(k);
    }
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
  return { run: listRuns(db, 50).find((r) => r.id === runId)!, knowledge: created };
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

/** Edit a candidate's wording before promotion. Active knowledge is revised by re-running, not edited in place. */
export function reviseKnowledge(store: MemoryStore, id: string, patch: { title?: string; when?: string; then?: string; steps?: string[] }): Knowledge {
  const db = store.connection();
  const k = getKnowledge(db, id);
  if (!k) throw new MemoryStoreError(`Knowledge ${id} not found.`);
  if (k.status !== "candidate" && k.status !== "needs_review") throw new MemoryStoreError("Only candidates and rules held for review can be edited.");
  const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : undefined);
  db.prepare("UPDATE knowledge SET title = ?, when_text = ?, then_text = ?, steps = ?, updated_at = ? WHERE id = ?").run(
    clip(patch.title, 120) || k.title,
    clip(patch.when, 600) ?? k.when,
    clip(patch.then, 1200) ?? k.then,
    JSON.stringify(Array.isArray(patch.steps) ? patch.steps.map((s) => String(s).slice(0, 300)).slice(0, 12) : k.steps),
    now(),
    k.id,
  );
  return getKnowledge(db, k.id)!;
}

export function ruleText(k: Pick<Knowledge, "title" | "when" | "then" | "steps">): string {
  const steps = k.steps.length ? ` Steps: ${k.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}` : "";
  return `${k.title}. WHEN ${k.when} THEN ${k.then}${steps}`;
}

/**
 * Promote a candidate: write its retrievable task_pattern memory, link every
 * remaining source with derived_from, and retire the previous active version
 * of the same lineage.
 */
export async function promoteKnowledge(root: MemoryStore, id: string, reason: string): Promise<Knowledge> {
  const db = root.connection();
  const k = getKnowledge(db, id);
  if (!k) throw new MemoryStoreError(`Knowledge ${id} not found.`);
  // a project's rule is stored in that project, whichever view promotes it
  const store = k.scope === "project" && k.projectId && k.projectId !== root.projectId ? root.forProject(k.projectId) : root;
  if (k.status !== "candidate" && k.status !== "needs_review") throw new MemoryStoreError(`Knowledge ${k.code} is ${k.status}; only candidates can be promoted.`);
  const live = k.sourceIds.filter((sid) => {
    const r = db.prepare("SELECT status FROM memories WHERE id = ?").get(sid) as { status: string } | undefined;
    return r?.status === "active";
  });
  if (live.length < 2) throw new MemoryStoreError("Fewer than two of its sources are still active; re-run consolidation instead.");

  let memoryId = k.memoryId;
  if (memoryId) {
    db.prepare("UPDATE memories SET status = 'active', content = ?, updated_at = ? WHERE id = ?").run(ruleText(k), now(), memoryId);
  } else {
    const mem = await store.store({
      content: ruleText(k),
      type: "task_pattern",
      scope: k.scope === "project" ? "project" : "global",
      domain: k.domain ?? undefined,
      confidence: Math.min(0.95, 0.5 + 0.1 * live.length),
      tags: ["knowledge", k.code.toLowerCase()],
      metadata: { knowledgeId: k.id, lineage: k.lineage, version: k.version, synthesized: true, sourceEpisodeIds: live },
    });
    memoryId = mem.id;
    for (const sid of live) {
      try {
        await store.relate(sid, mem.id, "derived_from");
      } catch {
        /* already linked */
      }
    }
  }

  db.exec("BEGIN");
  try {
    for (const old of knowledgeVersions(db, k.lineage)) {
      if (old.id !== k.id && old.status === "active") {
        db.prepare("UPDATE knowledge SET status = 'superseded', updated_at = ? WHERE id = ?").run(now(), old.id);
        if (old.memoryId && old.memoryId !== memoryId) {
          db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(now(), old.memoryId);
          recordEvent(db, old.memoryId, "archive", `Superseded by ${k.code} v${k.version}`, { knowledgeId: old.id }, "system");
        }
      }
    }
    db.prepare("UPDATE knowledge SET status = 'active', memory_id = ?, updated_at = ? WHERE id = ?").run(memoryId, now(), k.id);
    recordEvent(db, memoryId!, "knowledge", reason?.trim() || `Promoted ${k.code} v${k.version}`, { knowledgeId: k.id, sources: live }, "ui");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return getKnowledge(db, k.id)!;
}

export function rejectKnowledge(store: MemoryStore, id: string, reason: string): Knowledge {
  const db = store.connection();
  const k = getKnowledge(db, id);
  if (!k) throw new MemoryStoreError(`Knowledge ${id} not found.`);
  const issues = [...k.issues, `Rejected: ${reason?.trim() || "no reason given"}`];
  db.prepare("UPDATE knowledge SET status = ?, issues = ?, updated_at = ? WHERE id = ?").run(k.status === "active" ? "retired" : "rejected", JSON.stringify(issues), now(), k.id);
  if (k.memoryId) db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(now(), k.memoryId);
  return getKnowledge(db, k.id)!;
}
