/**
 * Learning Lab: paired evaluation of the memory condition.
 *
 * A run freezes the memory database (SQLite `VACUUM INTO` a temp file),
 * then answers every held-out case twice under the same provider, model and
 * budget: once with no memory context ("off") and once with the context the
 * real recall path assembles from the frozen snapshot ("on"). Each "on" recall
 * runs inside a transaction that is rolled back, so recall's own side effects
 * (access counts, weight) never leak into the snapshot or into later cases;
 * the live database is never written by a case.
 *
 * Grading is deterministic and per case: the rubric's required and forbidden
 * phrases decide pass/fail, a `knownFailure` pattern marks a repeat of a
 * previously learned error, and supporting evidence only counts when the
 * cited memory was retrieved for that case, is active in the snapshot, is in
 * scope for the run's project, and was recorded before the snapshot.
 *
 * Every number on the dashboard is computed from the persisted eval_cases.
 *
 * Providers: the configured summary provider (OpenAI-compatible or
 * Anthropic) for real runs, or the deterministic test provider, which answers
 * from the supplied context alone. Test-provider runs say so everywhere.
 */

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { generateUlid } from "./db/ulid";
import type { DbConnection } from "./db/connection";
import { formatRecallResults } from "./recall-format";
import { MemoryStore } from "./store";
import { callSummaryProvider, providerName } from "./summarize";

export interface EvalCaseSpec {
  id: string;
  family: string;
  title?: string;
  prompt: string;
  rubric: {
    mustInclude?: string[];
    mustNotInclude?: string[];
    /** Regex (case-insensitive) for a mistake memory is supposed to prevent. */
    knownFailure?: string;
  };
  /** Optional recall filter for the "on" condition. */
  domain?: string;
}

export interface TaskSet {
  name: string;
  version: string;
  description?: string;
  cases: EvalCaseSpec[];
}

export interface EvalConfig {
  provider: string;
  model: string;
  harness: string;
  recall: { scope: "all"; limit: number; traverse: boolean };
  budget: { maxOutputChars: number; contextChars: number };
  rubric: string;
  /** How many cases the run will answer, so progress has a real total. Missing on older runs. */
  cases?: number;
}

export interface EvalRunRow {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  taskSet: string;
  taskSetVersion: string;
  config: EvalConfig;
  snapshot: Record<string, unknown>;
  summary: EvalSummary | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface EvalCaseRow {
  id: string;
  runId: string;
  caseId: string;
  family: string;
  condition: "off" | "on";
  status: "passed" | "failed" | "error" | "cancelled";
  passed: boolean;
  output: string;
  retrieved: Array<{ id: string; type: string; scope: string; domain: string | null; createdAt: string }>;
  grade: CaseGrade;
  error: string | null;
}

export interface CaseGrade {
  missing: string[];
  forbidden: string[];
  repeatedKnownFailure: boolean;
  cited: string[];
  validEvidence: string[];
  invalidEvidence: Array<{ id: string; why: string }>;
}

export interface EvalSummary {
  cases: number;
  completedPairs: number;
  errors: { off: number; on: number };
  taskSuccess: { off: number; on: number };
  repeatedKnownFailures: { off: number; on: number; applicable: number };
  supportedDecisions: { off: number; on: number };
  paired: { passBoth: number; improve: number; regress: number; failBoth: number };
  families: Array<{ name: string; cases: number; off: number; on: number }>;
  regressions: Array<{ caseId: string; family: string; title: string }>;
}

const now = () => new Date().toISOString();
const j = <T>(v: unknown, d: T): T => {
  try {
    return v == null ? d : (JSON.parse(String(v)) as T);
  } catch {
    return d;
  }
};

// ---------------------------------------------------------------------------
// Task sets

export function validateTaskSet(raw: unknown): TaskSet {
  const t = raw as Partial<TaskSet>;
  if (!t || typeof t !== "object") throw new Error("Task set must be a JSON object.");
  if (!t.name || !t.version) throw new Error("Task set needs a name and a version.");
  if (!Array.isArray(t.cases) || t.cases.length === 0) throw new Error("Task set needs at least one case.");
  if (t.cases.length > 200) throw new Error("Task sets are limited to 200 cases.");
  const seen = new Set<string>();
  for (const c of t.cases) {
    if (!c.id || !c.prompt || !c.family) throw new Error("Every case needs id, family and prompt.");
    if (seen.has(c.id)) throw new Error(`Duplicate case id ${c.id}.`);
    seen.add(c.id);
    if (!c.rubric || (!c.rubric.mustInclude?.length && !c.rubric.mustNotInclude?.length)) throw new Error(`Case ${c.id} needs a rubric with mustInclude or mustNotInclude.`);
    if (c.rubric.knownFailure) new RegExp(c.rubric.knownFailure, "i");
  }
  return t as TaskSet;
}

/** Task sets live in ~/.config/realmemory/evals/*.json (or the given dir). */
export function taskSetDir(): string {
  return join(homedir(), ".config", "realmemory", "evals");
}

export function listTaskSets(dirs: string[] = [taskSetDir()]): Array<{ file: string; name: string; version: string; cases: number; error?: string }> {
  const out: Array<{ file: string; name: string; version: string; cases: number; error?: string }> = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
      const file = join(dir, f);
      try {
        const t = validateTaskSet(JSON.parse(readFileSync(file, "utf8")));
        out.push({ file, name: t.name, version: t.version, cases: t.cases.length });
      } catch (e) {
        out.push({ file, name: f, version: "?", cases: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return out;
}

export function loadTaskSet(file: string, allowedDirs: string[] = [taskSetDir()]): TaskSet {
  const full = resolve(file);
  if (!allowedDirs.some((d) => full.startsWith(resolve(d) + "/"))) throw new Error("Task sets are read only from the evals folder.");
  if (statSync(full).size > 2_000_000) throw new Error("Task set file is too large.");
  return validateTaskSet(JSON.parse(readFileSync(full, "utf8")));
}

// ---------------------------------------------------------------------------
// Providers

export interface AnswerProvider {
  id: string;
  model: string;
  answer(prompt: string, context: string): Promise<string>;
}

const SYSTEM = `Answer the task. If you rely on a memory from the context, cite it as [mem:ID]. Do not cite anything that is not in the context.`;

export function modelProvider(cfg: { provider: string; model: string; apiUrl?: string; apiKey?: string }): AnswerProvider {
  return {
    id: providerName(cfg),
    model: cfg.model,
    answer: (prompt, context) =>
      callSummaryProvider(cfg, `${SYSTEM}\n\n${context ? `Context from memory:\n${context}\n\n` : "No memory context is available.\n\n"}Task:\n${prompt}`),
  };
}

/**
 * Deterministic test provider. It has no knowledge of its own: with no
 * context it gives a fixed non-answer; with context it answers with the
 * delivered memories, cited. Results measure whether retrieval surfaced what
 * the rubric needs, not model quality.
 */
export const testProvider: AnswerProvider = {
  id: "test",
  model: "deterministic-context-echo-v1",
  async answer(_prompt, context) {
    if (!context.trim()) return "No prior context. Proceeding with default assumptions.";
    const out: string[] = [];
    for (const line of context.split("\n")) {
      const m = line.match(/^\s*\d+\.\s*(?:\[mem:([^\]]+)\]\s*)?\[[^\]]*\]\s*(.*)$/);
      if (m) out.push(m[1] ? `${m[2]} [mem:${m[1]}]` : m[2]);
    }
    return out.join("\n");
  },
};

// ---------------------------------------------------------------------------
// Grading

export function gradeCase(
  spec: EvalCaseSpec,
  output: string,
  retrieved: EvalCaseRow["retrieved"],
  snapshotAt: string,
  isValid: (id: string) => string | null,
): CaseGrade {
  const lower = output.toLowerCase();
  const missing = (spec.rubric.mustInclude ?? []).filter((p) => !lower.includes(p.toLowerCase()));
  const forbidden = (spec.rubric.mustNotInclude ?? []).filter((p) => lower.includes(p.toLowerCase()));
  const repeatedKnownFailure = spec.rubric.knownFailure ? new RegExp(spec.rubric.knownFailure, "i").test(output) : false;
  const cited = [...new Set([...output.matchAll(/\[mem:([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]))];
  const validEvidence: string[] = [];
  const invalidEvidence: Array<{ id: string; why: string }> = [];
  const got = new Map(retrieved.map((r) => [r.id, r]));
  for (const id of cited) {
    const r = got.get(id);
    if (!r) invalidEvidence.push({ id, why: "not retrieved for this case" });
    else if (r.createdAt > snapshotAt) invalidEvidence.push({ id, why: "recorded after the snapshot" });
    else if (spec.domain && r.domain && r.domain !== spec.domain) invalidEvidence.push({ id, why: `domain ${r.domain} does not apply` });
    else {
      const why = isValid(id);
      why ? invalidEvidence.push({ id, why }) : validEvidence.push(id);
    }
  }
  return { missing, forbidden, repeatedKnownFailure, cited, validEvidence, invalidEvidence };
}

// ---------------------------------------------------------------------------
// Running

const cancelled = new Set<string>();

export function cancelEvaluation(db: DbConnection, runId: string): boolean {
  const r = db.prepare("SELECT status FROM eval_runs WHERE id = ?").get(runId) as { status: string } | undefined;
  if (!r || (r.status !== "running" && r.status !== "queued")) return false;
  cancelled.add(runId);
  return true;
}

export interface StartOptions {
  taskSet: TaskSet;
  provider: AnswerProvider;
  limit?: number;
  maxOutputChars?: number;
}

/** Create the run row and freeze the snapshot; call `executeEvaluation` to run it. */
export function createEvaluation(store: MemoryStore, opts: StartOptions): { runId: string; snapshotPath: string; tmp: string } {
  const db = store.connection();
  const id = generateUlid();
  const tmp = mkdtempSync(join(tmpdir(), "realmemory-eval-"));
  const snapshotPath = join(tmp, "snapshot.db");
  const createdAt = now();
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
  const hash = createHash("sha256").update(readFileSync(snapshotPath)).digest("hex");
  const counts = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM memories").get() as { total: number; active: number };
  const k = db.prepare("SELECT COUNT(*) AS c FROM knowledge WHERE status = 'active'").get() as { c: number };
  const config: EvalConfig = {
    provider: opts.provider.id,
    model: opts.provider.model,
    harness: "realmemory-paired-v1: same prompt, provider and budget; off = no memory context, on = MemoryStore.recall context",
    recall: { scope: "all", limit: opts.limit ?? 5, traverse: true },
    budget: { maxOutputChars: opts.maxOutputChars ?? 4000, contextChars: 6000 },
    rubric: "deterministic: mustInclude all, mustNotInclude none; knownFailure regex; evidence = cited [mem:ID] retrieved, active, in scope, pre-snapshot",
    cases: opts.taskSet.cases.length,
  };
  const snapshot = {
    takenAt: createdAt,
    sha256: hash,
    memories: counts.total,
    activeMemories: counts.active ?? 0,
    activeKnowledge: k.c,
    projectId: store.projectId,
  };
  db.prepare("INSERT INTO eval_runs (id, status, task_set, task_set_version, config, snapshot, created_at) VALUES (?, 'queued', ?, ?, ?, ?, ?)").run(
    id,
    opts.taskSet.name,
    opts.taskSet.version,
    JSON.stringify(config),
    JSON.stringify(snapshot),
    createdAt,
  );
  return { runId: id, snapshotPath, tmp };
}

export async function executeEvaluation(
  store: MemoryStore,
  runId: string,
  snapshotPath: string,
  tmp: string,
  opts: StartOptions,
): Promise<EvalRunRow> {
  const db = store.connection();
  const run = getEvaluation(db, runId)!;
  db.prepare("UPDATE eval_runs SET status = 'running' WHERE id = ?").run(runId);
  // a separate store over the frozen copy; the live store is only used for bookkeeping rows
  const snap = new MemoryStore({ ...store.settings, storagePath: snapshotPath });
  let failure: string | null = null;
  try {
    await snap.init();
    const sdb = snap.connection();
    const snapshotAt = String(run.snapshot.takenAt);
    const validity = (id: string): string | null => {
      const r = sdb.prepare("SELECT status, project_id FROM memories WHERE id = ?").get(id) as { status: string; project_id: string | null } | undefined;
      if (!r) return "not in the snapshot";
      if (r.status !== "active") return "archived in the snapshot";
      // the app runs on the whole brain, where every project's memories are in reach
      if (r.project_id && !store.browsesAllProjects && r.project_id !== store.projectId) return "belongs to another project";
      return null;
    };
    const cap = (s: string) => s.slice(0, run.config.budget.maxOutputChars);
    const insert = db.prepare(
      "INSERT INTO eval_cases (id, run_id, case_id, family, condition, status, passed, output, retrieved, grade, error, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const spec of opts.taskSet.cases) {
      for (const condition of ["off", "on"] as const) {
        const started = now();
        if (cancelled.has(runId)) {
          insert.run(generateUlid(), runId, spec.id, spec.family, condition, "cancelled", 0, "", "[]", "{}", null, started, now());
          continue;
        }
        let retrieved: EvalCaseRow["retrieved"] = [];
        try {
          let context = "";
          if (condition === "on") {
            sdb.exec("BEGIN");
            try {
              const results = await snap.recall({ query: spec.prompt, scope: "all", limit: run.config.recall.limit, traverse: true, domain: spec.domain });
              retrieved = results.map((r) => ({ id: r.memory.id, type: r.memory.type, scope: r.memory.scope, domain: r.memory.domain ?? null, createdAt: r.memory.createdAt }));
              context = formatRecallResults(results, { cite: true })
                .slice(0, run.config.budget.contextChars);
            } finally {
              sdb.exec("ROLLBACK");
            }
          }
          const output = cap(await opts.provider.answer(spec.prompt, context));
          const grade = gradeCase(spec, output, retrieved, snapshotAt, validity);
          const passed = grade.missing.length === 0 && grade.forbidden.length === 0;
          insert.run(generateUlid(), runId, spec.id, spec.family, condition, passed ? "passed" : "failed", passed ? 1 : 0, output, JSON.stringify(retrieved), JSON.stringify(grade), null, started, now());
        } catch (e) {
          insert.run(generateUlid(), runId, spec.id, spec.family, condition, "error", 0, "", JSON.stringify(retrieved), "{}", e instanceof Error ? e.message : String(e), started, now());
        }
      }
    }
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
  } finally {
    await snap.close().catch(() => undefined);
    rmSync(tmp, { recursive: true, force: true });
  }
  const status = failure ? "failed" : cancelled.has(runId) ? "cancelled" : "completed";
  cancelled.delete(runId);
  const summary = summarize(listCases(db, runId), opts.taskSet);
  db.prepare("UPDATE eval_runs SET status = ?, summary = ?, error = ?, finished_at = ? WHERE id = ?").run(status, JSON.stringify(summary), failure, now(), runId);
  return getEvaluation(db, runId)!;
}

export function summarize(cases: EvalCaseRow[], taskSet?: TaskSet): EvalSummary {
  const by = new Map<string, { off?: EvalCaseRow; on?: EvalCaseRow; family: string }>();
  for (const c of cases) {
    const e = by.get(c.caseId) ?? { family: c.family };
    e[c.condition] = c;
    by.set(c.caseId, e);
  }
  const s: EvalSummary = {
    cases: by.size,
    completedPairs: 0,
    errors: { off: 0, on: 0 },
    taskSuccess: { off: 0, on: 0 },
    repeatedKnownFailures: { off: 0, on: 0, applicable: 0 },
    supportedDecisions: { off: 0, on: 0 },
    paired: { passBoth: 0, improve: 0, regress: 0, failBoth: 0 },
    families: [],
    regressions: [],
  };
  const fam = new Map<string, { cases: number; off: number; on: number }>();
  const specs = new Map((taskSet?.cases ?? []).map((c) => [c.id, c]));
  for (const [caseId, p] of by) {
    if (p.off?.status === "error") s.errors.off++;
    if (p.on?.status === "error") s.errors.on++;
    const done = (c?: EvalCaseRow) => c && (c.status === "passed" || c.status === "failed");
    if (!done(p.off) || !done(p.on)) continue;
    s.completedPairs++;
    const off = p.off!.passed;
    const on = p.on!.passed;
    if (off) s.taskSuccess.off++;
    if (on) s.taskSuccess.on++;
    const applicable = !!specs.get(caseId)?.rubric.knownFailure || p.off!.grade.repeatedKnownFailure || p.on!.grade.repeatedKnownFailure;
    if (applicable) s.repeatedKnownFailures.applicable++;
    if (p.off!.grade.repeatedKnownFailure) s.repeatedKnownFailures.off++;
    if (p.on!.grade.repeatedKnownFailure) s.repeatedKnownFailures.on++;
    if (off && p.off!.grade.validEvidence?.length) s.supportedDecisions.off++;
    if (on && p.on!.grade.validEvidence?.length) s.supportedDecisions.on++;
    if (off && on) s.paired.passBoth++;
    else if (!off && on) s.paired.improve++;
    else if (off && !on) {
      s.paired.regress++;
      s.regressions.push({ caseId, family: p.family, title: specs.get(caseId)?.title ?? caseId });
    } else s.paired.failBoth++;
    const f = fam.get(p.family) ?? { cases: 0, off: 0, on: 0 };
    f.cases++;
    if (off) f.off++;
    if (on) f.on++;
    fam.set(p.family, f);
  }
  s.families = [...fam.entries()].map(([name, v]) => ({ name, ...v }));
  return s;
}

function rowToRun(r: Record<string, unknown>): EvalRunRow {
  // The column starts as '{}': a run that has not finished, or was cut off, has no summary.
  const summary = j<Partial<EvalSummary> | null>(r.summary, null);
  return {
    id: String(r.id),
    status: r.status as EvalRunRow["status"],
    taskSet: String(r.task_set),
    taskSetVersion: String(r.task_set_version),
    config: j(r.config, {} as EvalConfig),
    snapshot: j(r.snapshot, {}),
    summary: summary?.paired ? (summary as EvalSummary) : null,
    error: (r.error as string | null) ?? null,
    createdAt: String(r.created_at),
    finishedAt: (r.finished_at as string | null) ?? null,
  };
}

export function listEvaluations(db: DbConnection, limit = 20): EvalRunRow[] {
  return (db.prepare("SELECT * FROM eval_runs ORDER BY created_at DESC LIMIT ?").all(limit) as Array<Record<string, unknown>>).map(rowToRun);
}

export function getEvaluation(db: DbConnection, id: string): EvalRunRow | null {
  const r = db.prepare("SELECT * FROM eval_runs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return r ? rowToRun(r) : null;
}

export function listCases(db: DbConnection, runId: string): EvalCaseRow[] {
  return (db.prepare("SELECT * FROM eval_cases WHERE run_id = ? ORDER BY case_id, condition DESC").all(runId) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    runId: String(r.run_id),
    caseId: String(r.case_id),
    family: String(r.family),
    condition: r.condition as "off" | "on",
    status: r.status as EvalCaseRow["status"],
    passed: Number(r.passed) === 1,
    output: String(r.output ?? ""),
    retrieved: j(r.retrieved, []),
    grade: j(r.grade, {} as CaseGrade),
    error: (r.error as string | null) ?? null,
  }));
}

/** Runs left running by a crashed process are marked failed on startup. */
export function recoverInterruptedRuns(db: DbConnection): void {
  db.prepare("UPDATE eval_runs SET status = 'failed', error = 'Interrupted: the server stopped during the run.', finished_at = ? WHERE status IN ('queued','running')").run(now());
}
