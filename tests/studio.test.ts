/**
 * RealMemory Studio: lifecycle, recall traces, Knowledge Forge, paired
 * evaluation, and the guarded command path. These test the data transitions
 * a user would notice, against a real SQLite store.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { MemoryStore } from "../src/store";
import { recallScore } from "../src/weighting";
import { generateUlid } from "../src/db/ulid";
import {
  archiveMemory,
  deweightMemory,
  listEvents,
  purgeMemory,
  readAnyMemory,
  reinforceMemory,
  relateMemories,
  restoreMemory,
  storeMemory,
} from "../src/lifecycle";
import { getTrace, runRecallTrace } from "../src/recall-trace";
import { getKnowledge, listKnowledge, rejectKnowledge, runConsolidation, sessionsBehind, settleKnowledge, weigh } from "../src/knowledge";
import { createEvaluation, executeEvaluation, getEvaluation, listCases, recoverInterruptedRuns, summarize, testProvider, type TaskSet } from "../src/evaluation";
import { startBrowserServer } from "../src/browser/server";

let dir: string;
let dbPath: string;

async function open(projectId = "proj-a", path = dbPath): Promise<MemoryStore> {
  const s = new MemoryStore({ storagePath: path, projectId, embeddingModel: null });
  await s.init();
  return s;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "realmemory-studio-"));
  dbPath = join(dir, `t-${generateUlid()}.db`);
});
afterEach(() => {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
});

const ids = (rs: Array<{ memory: { id: string } }>) => rs.map((r) => r.memory.id);

describe("lifecycle", () => {
  it("archive hides a memory from recall but keeps its links, and restore brings it back after a reload", async () => {
    let s = await open();
    const a = await s.store({ content: "Run migrations before deploying the api", type: "lesson_learned", domain: "release" });
    const b = await s.store({ content: "Deploy failed when migrations were skipped", type: "contextual_note", domain: "release" });
    await s.relate(a.id, b.id, "reinforces");

    archiveMemory(s, a.id, "Outdated after the new pipeline");
    expect(ids(await s.recall({ query: "migrations deploying", scope: "all" }))).not.toContain(a.id);
    const rels = s.connection().prepare("SELECT COUNT(*) AS c FROM relationships WHERE source_id = ?").get(a.id) as { c: number };
    expect(rels.c).toBe(1);
    await s.close();

    s = await open();
    expect(readAnyMemory(s, a.id)?.status).toBe("archived");
    restoreMemory(s, a.id, "Pipeline rolled back");
    expect(ids(await s.recall({ query: "migrations deploying", scope: "all" }))).toContain(a.id);
    expect(listEvents(s.connection(), a.id).map((e) => e.action)).toEqual(["restore", "archive"]);
    await s.close();
  });

  it("deweight lowers weight through confidence and records before/after; reinforce needs a reason", async () => {
    const s = await open();
    const m = await s.store({ content: "Prefer pnpm over npm", type: "user_preference", confidence: 0.8 });
    const after = await deweightMemory(s, m.id, "User switched back to npm");
    expect(after.weight).toBeLessThan(m.weight);
    const ev = listEvents(s.connection(), m.id)[0];
    expect(ev.action).toBe("deweight");
    expect((ev.detail.before as { confidence: number }).confidence).toBeCloseTo(0.8);
    await expect(reinforceMemory(s, m.id, "  ")).rejects.toThrow(/reason/);
    const r = await reinforceMemory(s, m.id, "Confirmed again in review");
    expect(r.reinforcementCount).toBe(m.reinforcementCount + 1);
    await s.close();
  });

  it("purge needs the id as confirmation, removes the row and its links, redacts traces, and puts the rule built on it in doubt", async () => {
    const s = await open();
    const make = (c: string) => s.store({ content: c, type: "lesson_learned", domain: "db" });
    const m1 = await make("Back up the database before a schema migration runs");
    const m2 = await make("A schema migration without a backup lost a table");
    const m3 = await make("Schema migration rollback needs the backup restored first");
    await reinforceMemory(s, m1.id, "Again", "agent:test", { session: "s1" });
    await reinforceMemory(s, m1.id, "Again", "agent:test", { session: "s2" });
    const k = (await runConsolidation(s, { ids: [m1.id, m2.id, m3.id] })).knowledge[0];
    expect(k.status).toBe("active");
    await runRecallTrace(s, { query: "schema migration backup" });

    expect(() => purgeMemory(s, m1.id, "yes")).toThrow(/confirmation/);
    const res = purgeMemory(s, m1.id, m1.id);
    expect(res.relationships).toBeGreaterThan(0);
    expect(res.knowledgeFlagged).toBe(1);

    const db = s.connection();
    expect(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE id = ?").get(m1.id)).toEqual({ c: 0 });
    expect(db.prepare("SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?").get(m1.id, m1.id)).toEqual({ c: 0 });
    expect(db.prepare("SELECT COUNT(*) AS c FROM memories_fts WHERE content LIKE '%before a schema%'").get()).toEqual({ c: 0 });
    const traces = db.prepare("SELECT selected, context FROM recall_traces").all() as Array<{ selected: string; context: string }>;
    expect(traces.every((t) => !t.selected.includes("before a schema") && !t.context.includes("before a schema"))).toBe(true);

    const after = getKnowledge(db, k.id)!;
    expect(after.status).toBe("needs_review");
    expect(after.sourceIds).not.toContain(m1.id);
    expect(readAnyMemory(s, k.memoryId!)?.status).toBe("archived"); // the rule stops shaping recall
    await settleKnowledge(s);
    expect(getKnowledge(db, k.id)!.status).toBe("needs_review");
    await s.close();
  });
});

describe("recall traces", () => {
  it("records candidates with their ranking components, the delivered context, and stays inside the project scope", async () => {
    const other = await open("proj-b");
    const foreign = await other.store({ content: "Rotate the signing key monthly", type: "codebase_fact", scope: "project" });
    await other.close();

    const s = await open("proj-a");
    const mine = await s.store({ content: "The signing key lives in the vault", type: "codebase_fact" });
    const t = await runRecallTrace(s, { query: "signing key", scope: "all" });
    expect(t.mode).toBe("keyword");
    expect(t.selected.map((x) => x.id)).toEqual([mine.id]);
    expect(t.candidates.map((c) => c.id)).not.toContain(foreign.id);
    expect(t.candidates[0].score).toBeCloseTo(recallScore(t.candidates[0].relevance ?? 0, t.candidates[0].weight), 2);
    expect(t.context).toContain("The signing key lives in the vault");
    expect(getTrace(s.connection(), t.id)?.query).toBe("signing key");
    await s.close();
  });
});

describe("knowledge forge", () => {
  it("keeps provenance, does not duplicate on re-run, and versions when sources change", async () => {
    const s = await open();
    const mk = (c: string, type: "lesson_learned" | "contextual_note" = "lesson_learned") => s.store({ content: c, type, domain: "deploy" });
    const a = await mk("Check the feature flag before deploying the api");
    const b = await mk("Deploying the api with the flag off broke checkout");
    const wrong = await mk("The api deploy ignores the feature flag");
    const fix = await mk("The api deploy does read the feature flag", "contextual_note");
    await s.relate(fix.id, wrong.id, "contradicts");

    const k1 = (await runConsolidation(s, { ids: [a.id, b.id, wrong.id] })).knowledge[0];
    expect(k1.status).toBe("candidate");
    expect(k1.sourceIds.sort()).toEqual([a.id, b.id].sort()); // what was corrected is not experience to learn from
    expect(k1.evidence.map((e) => e.memoryId).sort()).toEqual([a.id, b.id].sort());

    const again = await runConsolidation(s, { ids: [a.id, b.id] });
    expect(again.knowledge).toHaveLength(0);
    expect(again.run!.summary.unchanged).toBe(1);

    const c = await mk("Flag check before api deploys caught a broken config");
    const v2 = (await runConsolidation(s, { ids: [a.id, b.id, c.id] })).knowledge[0];
    expect(v2.lineage).toBe(k1.lineage);
    expect(v2.version).toBe(2);
    expect(getKnowledge(s.connection(), k1.id)?.status).toBe("superseded");
    expect(listKnowledge(s.connection()).filter((k) => k.lineage === k1.lineage)).toHaveLength(1);
    expect(readAnyMemory(s, a.id)?.content).toBe("Check the feature flag before deploying the api"); // sources untouched
    await s.close();
  });
});

describe("what the brain believes", () => {
  const FLAG = "Check the feature flag before deploying the api";
  let s: MemoryStore;
  beforeEach(async () => {
    s = await open();
  });
  afterEach(() => s.close());

  const heard = (content: string, type: "lesson_learned" | "contextual_note", session?: string) =>
    storeMemory(s, { content, type, domain: "deploy", ...(session ? { source: { session } } : {}) }, undefined, "agent:test");
  /** The same thing written down twice, by the given sessions. */
  const twice = async (one?: string, two?: string) => {
    const a = await heard(FLAG, "lesson_learned", one);
    const b = await heard(FLAG, "contextual_note", two);
    const k = (await runConsolidation(s, { ids: [a.id, b.id] })).knowledge[0];
    return { a, b, k };
  };
  const now = (id: string) => getKnowledge(s.connection(), id)!;
  const recallsRule = async () => ids(await s.recall({ query: "feature flag deploying", scope: "all", types: ["task_pattern"] }));

  it("believes a rule that two sessions show, without asking, and hands it to recall", async () => {
    const { a, b, k } = await twice("s1", "s2");
    expect(k.status).toBe("active");
    expect(weigh(s.connection(), k)).toMatchObject({ stand: "belief", sessions: 2, vouched: false, against: [] });
    const rule = readAnyMemory(s, k.memoryId!)!;
    expect(rule).toMatchObject({ type: "task_pattern", status: "active" });
    expect(rule.metadata.knowledgeId).toBe(k.id);
    const from = s.connection().prepare("SELECT source_id AS id FROM relationships WHERE target_id = ? AND type = 'derived_from'").all(rule.id) as Array<{ id: string }>;
    expect(from.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect(await recallsRule()).toContain(rule.id);
    expect(listEvents(s.connection(), rule.id)[0]).toMatchObject({ action: "knowledge", actor: "brain" });
  });

  it("keeps a rule to itself as a hunch while one session, or none it knows of, shows it", async () => {
    const { k } = await twice("s1", "s1");
    expect(k).toMatchObject({ status: "candidate", memoryId: null });
    expect(weigh(s.connection(), k)).toMatchObject({ stand: "hunch", sessions: 1 });
    expect(await recallsRule()).toEqual([]);
  });

  it("starts to believe a hunch the moment another session confirms what it rests on", async () => {
    const { a, k } = await twice("s1");
    await reinforceMemory(s, a.id, "Saw it again", "agent:test", { session: "s1" });
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("candidate"); // the same session again is not more evidence
    await reinforceMemory(s, a.id, "Saw it again", "agent:test", { session: "s2" });
    expect(await settleKnowledge(s)).toEqual({ believed: [k.code], doubted: [] });
    expect(now(k.id).status).toBe("active");
  });

  it("does not count sessions behind memories that are only about the same subject", async () => {
    const a = await heard(FLAG, "lesson_learned", "s1");
    const b = await heard("The api deploy takes nine minutes on the small runner", "contextual_note", "s2");
    const k = (await runConsolidation(s, { ids: [a.id, b.id] })).knowledge[0];
    expect(k.evidence.filter((e) => e.shows).map((e) => e.memoryId)).toEqual([a.id]);
    expect(weigh(s.connection(), k)).toMatchObject({ stand: "hunch", sessions: 1 });
    await reinforceMemory(s, b.id, "Still nine", "agent:test", { session: "s3" });
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("candidate");
    // and losing such a memory says nothing about the rule
    archiveMemory(s, b.id, "Faster now");
    expect(now(k.id).status).toBe("candidate");
  });

  it("doubts a rule at once when a memory behind it is corrected, and believes it again when the correction is taken back", async () => {
    const { a, k } = await twice("s1", "s2");
    const fix = await heard("The api deploy checks the flag by itself now", "lesson_learned", "s3");
    await relateMemories(s, fix.id, a.id, "contradicts");
    // no settling yet: the correction alone takes it away from agents
    expect(now(k.id).status).toBe("needs_review");
    expect(readAnyMemory(s, k.memoryId!)?.status).toBe("archived");
    expect(await recallsRule()).toEqual([]);
    expect(weigh(s.connection(), now(k.id))).toMatchObject({ stand: "doubt", against: [{ memoryId: fix.id }] });
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("needs_review");

    archiveMemory(s, fix.id, "That was wrong");
    await settleKnowledge(s);
    expect(now(k.id)).toMatchObject({ status: "active", memoryId: k.memoryId });
    expect(await recallsRule()).toEqual([k.memoryId]);
  });

  it("doubts a rule whose source is archived on purpose, but not one whose source faded", async () => {
    const { a, b, k } = await twice("s1", "s2");
    s.connection().prepare("UPDATE memories SET created_at = ?, last_used_at = NULL WHERE id = ?").run(new Date(Date.now() - 400 * 86_400_000).toISOString(), b.id);
    await s.decay();
    expect(readAnyMemory(s, b.id)?.status).toBe("archived");
    expect(listEvents(s.connection(), b.id)[0]).toMatchObject({ action: "fade", actor: "system", reason: "Not used for 400 days" });
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("active");
    expect(weigh(s.connection(), now(k.id))).toMatchObject({ stand: "belief", sessions: 2 });
    archiveMemory(s, a.id, "Not how it works");
    expect(now(k.id).status).toBe("needs_review");
    restoreMemory(s, a.id, "It is after all");
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("active");
  });

  it("keeps a rule in doubt when its correction fades: only taking a correction back makes the rule true again", async () => {
    const { a, b, k } = await twice("s1", "s2");
    const fix = await heard("The api deploy checks the flag by itself now", "lesson_learned", "s3");
    await relateMemories(s, fix.id, a.id, "contradicts");
    s.connection().prepare("UPDATE memories SET created_at = ?, last_used_at = NULL WHERE id = ?").run(new Date(Date.now() - 400 * 86_400_000).toISOString(), fix.id);
    await s.decay();
    expect(readAnyMemory(s, fix.id)?.status).toBe("archived");
    expect(readAnyMemory(s, b.id)?.status).toBe("active");
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("needs_review");
    expect(weigh(s.connection(), now(k.id))).toMatchObject({ stand: "doubt", against: [{ memoryId: fix.id }] });
    expect(await recallsRule()).toEqual([]);

    restoreMemory(s, fix.id, "Still so");
    archiveMemory(s, fix.id, "That was wrong");
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("active");
  });

  it("counts a conversation once, however often its agent reconnects", async () => {
    const say = (content: string, type: "lesson_learned" | "contextual_note", session: string, conversation: string) =>
      storeMemory(s, { content, type, domain: "deploy", source: { session, call: `call-${session}`, conversation } }, undefined, "agent:test");
    const a = await say(FLAG, "lesson_learned", "connection-1", "talk-1");
    const b = await say(FLAG, "contextual_note", "connection-2", "talk-1");
    const k = (await runConsolidation(s, { ids: [a.id, b.id] })).knowledge[0];
    expect(weigh(s.connection(), k)).toMatchObject({ stand: "hunch", sessions: 1 });
    await reinforceMemory(s, a.id, "Again", "agent:test", { session: "connection-3", conversation: "talk-1" });
    expect(await settleKnowledge(s)).toEqual({ believed: [], doubted: [] });
    await reinforceMemory(s, a.id, "Again", "agent:test", { session: "connection-4", conversation: "talk-2" });
    expect(await settleKnowledge(s)).toEqual({ believed: [k.code], doubted: [] });
    // A merge moves the conversation along too.
    s.connection().prepare("UPDATE memories SET type = 'lesson_learned' WHERE id = ?").run(b.id);
    expect(await s.dedupPass()).toBe(1);
    const left = readAnyMemory(s, a.id)?.status === "active" ? a.id : b.id;
    expect([...sessionsBehind(s.connection(), left)]).not.toContain("connection-1");
  });

  it("keeps a rule in doubt when the rule itself is corrected, also through a later version", async () => {
    const { a, b, k } = await twice("s1", "s2");
    const fix = await heard("Deploy the api at any time, whatever the state of the flag", "lesson_learned", "s3");
    await relateMemories(s, fix.id, k.memoryId!, "contradicts");
    await settleKnowledge(s);
    expect(weigh(s.connection(), now(k.id))).toMatchObject({ stand: "doubt", why: "A newer memory corrects it." });
    const c = await heard("Before deploying the api, check the feature flag", "contextual_note", "s4");
    const v2 = (await runConsolidation(s, { ids: [a.id, b.id, c.id] })).knowledge[0];
    expect(v2).toMatchObject({ version: 2, status: "needs_review", memoryId: null });
  });

  it("drops a rule someone calls wrong, keeps what is right, and never forms it again from the same memories", async () => {
    const { k } = await twice("s1", "s2");
    const out = await rejectKnowledge(s, k.id, "The flag is gone", "Deploy the api with the release script");
    expect(out.status).toBe("rejected");
    expect(await recallsRule()).toEqual([]);
    const kept = await s.search({ category: "correction", scope: "all" });
    expect(kept.memories.map((m) => m.content)).toEqual(["Deploy the api with the release script"]);
    const again = await runConsolidation(s, { domain: "deploy" });
    expect(again.knowledge).toEqual([]);
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("rejected");
  });

  it("keeps believing what a person confirmed, with fewer sessions than it needs by itself", async () => {
    const { k } = await twice("s1", "s2");
    await reinforceMemory(s, k.memoryId!, "Yes, that is how we work");
    s.connection().prepare("UPDATE memories SET source = '{}'").run();
    s.connection().prepare("UPDATE memory_events SET detail = json_remove(detail, '$.session')").run();
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("active");
    expect(weigh(s.connection(), now(k.id))).toMatchObject({ stand: "belief", vouched: true, sessions: 0 });
  });

  it("lets a rule nobody used wear off, and writes a rule down once however many settle at the same time", async () => {
    const { a, k } = await twice("s1");
    await reinforceMemory(s, a.id, "Saw it again", "agent:test", { session: "s2" });
    await Promise.all([settleKnowledge(s), settleKnowledge(s), settleKnowledge(s)]);
    const written = s.connection().prepare("SELECT COUNT(*) AS c FROM memories WHERE type = 'task_pattern'").get() as { c: number };
    expect(written.c).toBe(1);
    s.connection().prepare("UPDATE memories SET status = 'archived' WHERE id = ?").run(now(k.id).memoryId);
    await settleKnowledge(s);
    expect(now(k.id).status).toBe("retired");
  });

  it("keeps the session behind a duplicate when the two are merged", async () => {
    const { a, b } = await twice("s1", "s2");
    s.connection().prepare("UPDATE memories SET type = 'lesson_learned' WHERE id = ?").run(b.id);
    expect(await s.dedupPass()).toBe(1);
    const left = readAnyMemory(s, a.id)?.status === "active" ? a.id : b.id;
    expect([...sessionsBehind(s.connection(), left)].sort()).toEqual(["s1", "s2"]);
  });
});

describe("rules from the processing model", () => {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
  });
  const answers = (reply: (prompt: string) => unknown) => {
    globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
      const prompt = JSON.parse(init.body).messages.at(-1).content as string;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply(prompt)) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
  };
  const withModel = async () => {
    const s = new MemoryStore({ storagePath: dbPath, projectId: "proj-a", embeddingModel: null, summaryProvider: { provider: "openai", model: "m", apiKey: "k", apiUrl: "http://model.test/v1/chat/completions" } } as never);
    await s.init();
    return s;
  };

  it("counts only the memories the model says show the rule, and drops an old draft when it finds none", async () => {
    const s = await withModel();
    const mk = (c: string, session: string) => storeMemory(s, { content: c, type: "lesson_learned", domain: "deploy", source: { session } });
    const a = await mk("A deploy without the flag check broke checkout", "s1");
    const b = await mk("Forgot the flag again and the deploy failed", "s2");
    const c = await mk("The runner has four cores", "s3");
    answers(() => ({ title: "Check the flag before a deploy", when: "Before a deploy", then: "Check the flag.", pattern: "It broke twice.", steps: [], evidence: [{ memoryId: a.id, note: "broke" }, { memoryId: b.id, note: "failed" }, { memoryId: "made-up", note: "x" }] }));
    const k = (await runConsolidation(s, { ids: [a.id, b.id, c.id] })).knowledge[0];
    expect(k.evidence.map((e) => e.memoryId)).toEqual([a.id, b.id]);
    expect(k.status).toBe("active");
    expect(weigh(s.connection(), k).sessions).toBe(2);

    // an old draft, from before sources said whether they show the rule
    s.connection().prepare("UPDATE knowledge SET status = 'candidate', evidence = ?").run(JSON.stringify([a, b, c].map((m) => ({ memoryId: m.id, role: "supports", note: "" }))));
    answers(() => ({ rule: null }));
    const second = await runConsolidation(s, { ids: [a.id, b.id, c.id] });
    expect(second.run!.summary).toMatchObject({ noRule: 1, created: 0, versioned: 0 });
    expect(getKnowledge(s.connection(), k.id)?.status).toBe("retired");
    await s.close();
  });
});

describe("paired evaluation", () => {
  const taskSet: TaskSet = {
    name: "unit",
    version: "1",
    cases: [
      { id: "C1", family: "Release", prompt: "deploy migrations order", rubric: { mustInclude: ["migrations before"], knownFailure: "default assumptions" } },
      { id: "C2", family: "Release", prompt: "unrelated question about fonts", rubric: { mustInclude: ["bricolage"] } },
      { id: "C3", family: "Prefs", prompt: "package manager preference", rubric: { mustNotInclude: ["yarn"] } },
    ],
  };

  it("runs every case with memory off and on against a frozen snapshot and computes the dashboard from stored cases", async () => {
    const s = await open();
    const m = await s.store({ content: "Run migrations before deploying", type: "lesson_learned" });
    const pm = await s.store({ content: "User prefers yarn as package manager", type: "user_preference" });
    const accessBefore = readAnyMemory(s, m.id)!.accessCount;

    const opts = { taskSet, provider: testProvider };
    const { runId, snapshotPath, tmp } = createEvaluation(s, opts);
    await s.store({ content: "Run migrations before deploying, written after the snapshot", type: "lesson_learned" });
    const run = await executeEvaluation(s, runId, snapshotPath, tmp, opts);

    expect(run.status).toBe("completed");
    expect(run.config.provider).toBe("test");
    const cases = listCases(s.connection(), runId);
    expect(cases).toHaveLength(6);
    const on1 = cases.find((c) => c.caseId === "C1" && c.condition === "on")!;
    expect(on1.passed).toBe(true);
    expect(on1.grade.validEvidence).toEqual([m.id]);
    expect(on1.retrieved.every((r) => r.createdAt <= String(run.snapshot.takenAt))).toBe(true);
    const off1 = cases.find((c) => c.caseId === "C1" && c.condition === "off")!;
    expect(off1.grade.repeatedKnownFailure).toBe(true);

    const sum = run.summary!;
    expect(sum).toEqual(summarize(cases, taskSet));
    expect(sum.cases).toBe(3);
    expect(sum.taskSuccess).toEqual({ off: 1, on: 1 }); // C3 passes off; C1 passes on; C3 regresses with the yarn memory
    expect(sum.paired).toEqual({ passBoth: 0, improve: 1, regress: 1, failBoth: 1 });
    expect(sum.regressions.map((r) => r.caseId)).toEqual(["C3"]);
    expect(sum.repeatedKnownFailures).toMatchObject({ off: 1, on: 0, applicable: 1 });
    expect(sum.supportedDecisions).toEqual({ off: 0, on: 1 });

    // recall inside the run never touched the live store
    expect(readAnyMemory(s, m.id)!.accessCount).toBe(accessBefore);
    expect(readAnyMemory(s, pm.id)!.accessCount).toBe(0);
    expect(existsSync(tmp)).toBe(false);
    await s.close();
  });

  it("has no summary while it runs or after it was cut off, and knows how many cases are coming", async () => {
    const s = await open();
    const { runId, tmp } = createEvaluation(s, { taskSet, provider: testProvider });
    expect(getEvaluation(s.connection(), runId)).toMatchObject({ status: "queued", summary: null, config: { cases: 3 } });
    recoverInterruptedRuns(s.connection());
    expect(getEvaluation(s.connection(), runId)).toMatchObject({ status: "failed", summary: null });
    rmSync(tmp, { recursive: true, force: true });
    await s.close();
  });

  it("counts a project's memory as evidence in a run on the whole brain, and not in another project's run", async () => {
    const root = new MemoryStore({ storagePath: join(dir, "whole-brain.db"), embeddingModel: null, browseAllProjects: true } as never);
    await root.init();
    const m = await root.forProject("prj_aaaaaaaaaaaa").store({ content: "Run migrations before deploying", type: "lesson_learned" });
    const evidence = async (s: MemoryStore) => {
      const opts = { taskSet: { ...taskSet, cases: [taskSet.cases[0]] }, provider: { ...testProvider, answer: async () => `Migrations before the deploy. [mem:${m.id}]` } };
      const { runId, snapshotPath, tmp } = createEvaluation(s, opts);
      await executeEvaluation(s, runId, snapshotPath, tmp, opts);
      return listCases(s.connection(), runId).find((c) => c.condition === "on")!.grade;
    };
    expect(await evidence(root)).toMatchObject({ validEvidence: [m.id], invalidEvidence: [] });
    expect((await evidence(root.forProject("prj_bbbbbbbbbbbb"))).validEvidence).toEqual([]);
    await root.close();
  });
});

describe("guarded command path", () => {
  let server: Server;
  let port: number;
  let store: MemoryStore;

  beforeEach(async () => {
    store = await open();
    server = startBrowserServer(store, { port: 0, ownLifecycle: false });
    await new Promise<void>((r) => server.once("listening", r));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    server.close();
    await store.close();
  });

  function call(path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
    return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, path, method: o.method ?? "GET", headers: o.headers }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
      });
      req.on("error", reject);
      req.end(o.body);
    });
  }
  const tokenFrom = (html: string) => html.match(/name="realmemory-token" content="([^"]+)"/)?.[1] ?? "";

  it("serves the token only in the same-origin page and accepts commands only with origin, JSON and token", async () => {
    const page = await call("/");
    expect(page.headers["access-control-allow-origin"]).toBeUndefined();
    const token = tokenFrom(page.body);
    expect(token.length).toBeGreaterThan(20);
    const m = await store.store({ content: "A note to archive", type: "contextual_note" });
    const body = JSON.stringify({ id: m.id, reason: "test" });
    const origin = `http://127.0.0.1:${port}`;
    const good = { "Content-Type": "application/json", Origin: origin, "X-RealMemory-Token": token };

    expect((await call("/api/command/archive", { method: "POST", headers: { ...good, Origin: "https://evil.example" }, body })).status).toBe(403);
    expect((await call("/api/command/archive", { method: "POST", headers: { ...good, "X-RealMemory-Token": "nope" }, body })).status).toBe(403);
    expect((await call("/api/command/archive", { method: "POST", headers: { ...good, "Content-Type": "text/plain" }, body })).status).toBe(403);
    expect((await call("/api/command/archive", { method: "GET", headers: good })).status).toBe(403);
    expect(readAnyMemory(store, m.id)?.status).toBe("active");

    const ok = await call("/api/command/archive", { method: "POST", headers: good, body });
    expect(ok.status).toBe(200);
    expect(ok.headers["access-control-allow-origin"]).toBeUndefined();
    expect(readAnyMemory(store, m.id)?.status).toBe("archived");

    const pre = await call("/api/command/archive", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    expect(pre.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("serves the page and accepts commands under a host added to allowedHosts", async () => {
    const allowedHosts = ["box.tail1234.ts.net"];
    const s2 = startBrowserServer(store, { port: 0, ownLifecycle: false, allowedHosts });
    await new Promise<void>((r) => s2.once("listening", r));
    const p2 = (s2.address() as AddressInfo).port;
    const at = (p: number, path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = httpRequest({ host: "127.0.0.1", port: p, path, method: o.method ?? "GET", headers: o.headers }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on("error", reject);
        req.end(o.body);
      });
    try {
      // `tailscale serve` forwarding https://box.tail1234.ts.net:8333 to this port
      const host = "box.tail1234.ts.net:8333";
      expect((await at(port, "/", { headers: { Host: host } })).status).toBe(421); // default list
      const page = await at(p2, "/", { headers: { Host: host } });
      expect(page.status).toBe(200);
      expect((await at(p2, "/", { headers: { Host: `other.tail1234.ts.net:${p2}` } })).status).toBe(421);
      expect((await at(p2, "/", { headers: { Host: `127.0.0.1:${p2}` } })).status).toBe(200);

      const token = tokenFrom(page.body);
      const m = await store.store({ content: "A forwarded note to archive", type: "contextual_note" });
      const body = JSON.stringify({ id: m.id, reason: "test" });
      const headers = { "Content-Type": "application/json", Host: host, Origin: "https://box.tail1234.ts.net:8333", "X-RealMemory-Token": token };
      const post = (p: number, h: Record<string, string>) => at(p, "/api/command/archive", { method: "POST", headers: h, body });
      expect((await post(p2, { ...headers, Origin: "https://box.tail1234.ts.net.evil.example" })).status).toBe(403);
      expect((await post(p2, { ...headers, Origin: "https://box.tail1234.ts.net:9999" })).status).toBe(403); // another server there
      expect((await post(p2, { ...headers, Host: `localhost:${p2}`, Origin: "http://localhost:3000" })).status).toBe(403);
      expect((await post(port, headers)).status).toBe(403);
      expect(readAnyMemory(store, m.id)?.status).toBe("active");
      expect((await post(p2, headers)).status).toBe(200);
      expect(readAnyMemory(store, m.id)?.status).toBe("archived");
    } finally {
      s2.close();
    }
  });

  it("refuses to serve the page under a foreign Host name (DNS rebinding)", async () => {
    const res = await call("/", { headers: { Host: `evil.example:${port}` } });
    expect(res.status).toBe(421);
    expect(res.body).not.toContain("realmemory-token");
  });

  it("keeps read endpoints read-only and lists task sets only from the evals folder", async () => {
    const before = (await store.getStats()).total;
    for (const p of ["/api/systems", "/api/timeline", "/api/knowledge", "/api/evals", "/api/traces", "/api/capabilities"]) {
      const r = await call(p);
      expect(r.status, p).toBe(200);
    }
    expect((await store.getStats()).total).toBe(before);
    const evalsDir = join(dir, "evals");
    mkdirSync(evalsDir);
    writeFileSync(join(dir, "outside.json"), "{}");
    const token = tokenFrom((await call("/")).body);
    const r = await call("/api/command/eval-start", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: `http://127.0.0.1:${port}`, "X-RealMemory-Token": token },
      body: JSON.stringify({ taskSet: join(dir, "outside.json"), provider: "test" }),
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatch(/evals folder/);
  });
});
