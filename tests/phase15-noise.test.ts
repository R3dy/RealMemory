/**
 * synthetic-purpose Phase 15 — "stop the flood".
 *
 * Ordinary work must leave (almost) nothing behind; a real failure must leave
 * one lesson; and that lesson must fade once the command works again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import realmemoryPlugin, { isErrorResult, type OpenCodePluginContext } from "../src/plugin";
import { MemoryStore } from "../src/store";
import { deriveProjectId } from "../src/project-id";
import { classifyNoise, type NoiseKind } from "../src/noise";
import { cleanNoise } from "../src/clean-noise";
import { classifyOutcome } from "../src/predict";
import {
  buildReflexCache,
  compileRule,
  matchCall,
  refreshRule,
  type ReflexCache,
  type ToolCall,
} from "../src/reflex";
import { loadConfig } from "../src/config";
import {
  commandFamily,
  DEFAULT_SUCCESS_RATE,
  emptyOutcomeStats,
  recordOutcome,
  successRate,
  syncOutcomeStats,
} from "../src/outcomes";
import type { Memory, MemoryType, StoreInput } from "../src/types";

let dir: string;
let dbPath: string;
const open: MemoryStore[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "phase15-"));
  dbPath = join(dir, "m.db");
});
afterEach(async () => {
  for (const s of open.splice(0)) await s.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
});

async function openStore(projectId = deriveProjectId(dir)): Promise<MemoryStore> {
  const store = new MemoryStore({ storagePath: dbPath, projectId, embeddingModel: null });
  await store.init();
  open.push(store);
  return store;
}

/** A plugin on this test's DB, plus helpers that act like the OpenCode host. */
async function host(config: Record<string, unknown> = {}) {
  mkdirSync(join(dir, ".realmemory"), { recursive: true });
  writeFileSync(
    join(dir, ".realmemory", "config.json"),
    JSON.stringify({ storagePath: dbPath, embeddingModel: null, autoStartBrowser: false, ...config }),
  );
  const ctx: OpenCodePluginContext = {
    project: {},
    client: { app: { log: vi.fn().mockResolvedValue(undefined) } },
    $: {},
    directory: dir,
    worktree: dir,
  };
  const hooks = (await realmemoryPlugin(ctx)) as Record<string, (...a: unknown[]) => unknown>;
  const settle = () => new Promise((r) => setTimeout(r, 40));
  return {
    hooks,
    settle,
    async run(tool: string, args: Record<string, unknown>, output: string, exit?: number) {
      hooks["tool.execute.before"]({ tool, sessionID: "s", callID: "c" }, { args });
      await hooks["tool.execute.after"](
        { tool, sessionID: "s", callID: "c", args },
        { title: "", output, metadata: exit === undefined ? {} : { exit } },
      );
      await settle();
    },
    async start() {
      await hooks.event({ event: { type: "session.created", properties: { info: { id: "s" } } } });
      await settle();
    },
    async say(text: string) {
      await hooks["chat.message"](
        { sessionID: "s" },
        { message: { role: "user", id: "m" }, parts: [{ type: "text", text }] },
      );
      await settle();
    },
    async idle() {
      await hooks.event({ event: { type: "session.idle", properties: { sessionID: "s" } } });
      await settle();
    },
  };
}

const NOISE: Array<[NoiseKind, StoreInput]> = [
  ["observed-success", { type: "lesson_learned", content: "Prediction error (bash): expected success, observed success — npm test", tags: ["prediction-error"], metadata: { source: "prediction-error", tool: "bash", command: "npm test" } }],
  ["observed-success", { type: "task_pattern", content: "Prediction error (grep): expected success, observed success", tags: ["prediction-error"] }],
  ["false-alarm", { type: "lesson_learned", content: "Prediction error (read): expected failure, observed error — src/a.ts", tags: ["prediction-error"] }],
  ["file-read", { type: "codebase_fact", content: "Read package.json", tags: ["auto-captured", "file-read"] }],
  ["tool-outcome", { type: "lesson_learned", content: "Tool outcome (bash): success — ls", tags: ["tool_outcome", "auto-brain-loop"] }],
  ["tool-mix", { type: "self_model", content: "I used bash successfully this session (ls).", tags: ["self", "tool-mix"] }],
  ["reflex-state", { type: "self_model", content: "I have 26 reflex rules cached (arousal 0.20).", tags: ["self", "reflex-state"] }],
];
const REAL: StoreInput[] = [
  { type: "lesson_learned", content: "Prediction error (bash): expected failure, observed error — npm run build", tags: ["prediction-error"] },
  { type: "lesson_learned", content: "Command failed: npm run build → Error: exit 1", tags: ["auto-captured", "bash-error"] },
  { type: "lesson_learned", content: "When you see 'expected success, observed success', check the retry loop.", tags: [] },
  { type: "codebase_fact", content: "Read replicas live in eu-west-1.", tags: [] },
  { type: "contextual_note", content: "Read package.json before upgrading.", tags: [] },
  { type: "self_model", content: "I expected success and got an error; surprise was high.", tags: ["self"] },
];

describe("classifyNoise", () => {
  it("recognizes every old template", () => {
    for (const [kind, m] of NOISE) {
      expect(classifyNoise({ content: m.content, type: m.type, tags: m.tags ?? [] })).toBe(kind);
    }
  });
  it("leaves real memories alone, including ones that quote a template", () => {
    for (const m of REAL) {
      expect(classifyNoise({ content: m.content, type: m.type, tags: m.tags ?? [] })).toBeNull();
    }
  });
});

describe("classifyOutcome", () => {
  const bash = (command: string, exit: number | null, output: string) =>
    classifyOutcome("bash", output, isErrorResult, { command, exit }).success;

  it("trusts the exit code over the text", () => {
    expect(bash("npm test", 0, "906 passed, 0 failed")).toBe(true);
    expect(bash("./deploy", 3, "all done")).toBe(false);
  });
  it("does not treat an empty search or a difference as a failure", () => {
    expect(bash("grep -c zzz src.ts", 1, "0\n")).toBe(true);
    expect(bash("cd app && git diff --exit-code", 1, "-a\n+b")).toBe(true);
    expect(bash("false", 1, "(no output)")).toBe(true);
    expect(bash("grep zzz missing.ts", 2, "No such file")).toBe(false);
    expect(bash("npm test", 1, "1 failed")).toBe(false);
  });
  it("falls back to the text when the host reports no exit code", () => {
    expect(bash("npm test", null, "Error: boom")).toBe(false);
    expect(bash("ls", null, "a b")).toBe(true);
  });
  it("does not flag a file for containing 'error:'", () => {
    expect(classifyOutcome("read", "1: // error: handled below", isErrorResult).success).toBe(true);
  });
});

describe("learned success rates", () => {
  it("groups commands into families", () => {
    expect(commandFamily("cd app && CI=1 npm test -- x")).toBe("npm test");
    expect(commandFamily("ls -la src")).toBe("ls");
    expect(commandFamily("git status")).toBe("git status");
    expect(commandFamily("./run.sh --fast")).toBe("./run.sh");
    expect(commandFamily("")).toBe("");
  });

  it("starts optimistic, then follows the evidence for that command only", () => {
    const stats = emptyOutcomeStats();
    const flaky = { tool: "bash", args: { command: "npm run e2e" } };
    const steady = { tool: "bash", args: { command: "git status" } };
    expect(successRate(stats, flaky)).toBe(DEFAULT_SUCCESS_RATE);
    for (let i = 0; i < 12; i++) recordOutcome(stats, flaky, false);
    for (let i = 0; i < 30; i++) recordOutcome(stats, steady, true);
    expect(successRate(stats, flaky)).toBeLessThan(0.3);
    expect(successRate(stats, steady)).toBeGreaterThan(0.9);
    // A command that is fixed recovers, because old counts fade.
    for (let i = 0; i < 60; i++) recordOutcome(stats, flaky, true);
    expect(successRate(stats, flaky)).toBeGreaterThan(0.85);
  });

  it("persists per project and merges two processes", async () => {
    const store = await openStore();
    const call = { tool: "bash", args: { command: "make" } };
    const a = emptyOutcomeStats();
    const b = emptyOutcomeStats();
    recordOutcome(a, call, false);
    recordOutcome(b, call, false);
    await syncOutcomeStats(store, a, "p1");
    await syncOutcomeStats(store, b, "p1");
    await syncOutcomeStats(store, a, "p1"); // nothing new: must not double count
    const fresh = emptyOutcomeStats();
    await syncOutcomeStats(store, fresh, "p1");
    expect(fresh.tallies.get("bash make")).toEqual({ ok: 0, failed: 2 });
    const other = emptyOutcomeStats();
    await syncOutcomeStats(store, other, "p2");
    expect(other.tallies.size).toBe(0);
    await store.setMeta("outcomes:v1:p2", "{broken");
    await expect(syncOutcomeStats(store, other, "p2")).resolves.toBeUndefined();
  });
});

describe("what a session leaves behind", () => {
  it("meets the Phase 15 eval: ordinary work stores at most 10 rows and no rule for npm test", async () => {
    const h = await host();
    await h.start();
    const files = ["package.json", "src/config.ts", "src/a.ts", "tsconfig.json"];
    for (let turn = 0; turn < 12; turn++) {
      await h.say(`please continue with part ${turn}`);
      await h.run("read", { filePath: `/r/${files[turn % 4]}` }, "// error: see below");
      await h.run("grep", { pattern: "x" }, "src/a.ts:1: x");
      await h.run("edit", { filePath: "/r/src/a.ts" }, "ok");
      await h.run("bash", { command: "npm test" }, "906 passed, 0 failed", 0);
      if (turn % 4 === 1) await h.run("bash", { command: "npm run build" }, "error TS2322", 2);
      await h.idle();
    }
    const store = await openStore();
    const { memories } = await store.list({ scope: "all", limit: 100 });
    expect(memories.length).toBeLessThanOrEqual(10);
    expect(memories.map((m) => m.content)).toEqual(["Command failed: npm run build → error TS2322"]);
    expect(memories[0].reinforcementCount).toBe(2); // failed three times
    const cache = await buildReflexCache(store);
    expect(matchCall(cache, { tool: "bash", args: { command: "npm test" } })).toBeNull();
    expect(matchCall(cache, { tool: "bash", args: { command: "npm run build" } })).not.toBeNull();
  }, 20_000);

  it("weakens a lesson when the command starts working, and stops warning", async () => {
    const h = await host();
    await h.start();
    const args = { command: "npm run build" };
    const lesson = async () => (await (await openStore()).list({ scope: "all", limit: 10 })).memories;

    await h.run("bash", args, "Error: missing dep", 1);
    const [before] = await lesson();
    const cache = async () =>
      buildReflexCache(await openStore());
    expect(matchCall(await cache(), { tool: "bash", args })).not.toBeNull();

    await h.run("bash", args, "built", 0);
    await h.run("bash", args, "built", 0);
    const after = await lesson();
    expect(after).toHaveLength(1);
    expect(after[0].confidence).toBeLessThan(before.confidence * 0.7);
    expect(after[0].weight).toBeLessThan(before.weight);
    expect(matchCall(await cache(), { tool: "bash", args })).toBeNull();
  });

  it("never weakens a lesson someone wrote on purpose", async () => {
    const seed = await openStore();
    const { id } = await seed.store({
      content: "rm -rf is dangerous",
      type: "lesson_learned",
      confidence: 0.9,
      metadata: { command: "rm -rf" },
    });
    const h = await host();
    await h.start();
    for (let i = 0; i < 3; i++) await h.run("bash", { command: "rm -rf build" }, "", 0);
    expect((await seed.get(id)).memory.confidence).toBe(0.9);
    expect(await seed.count()).toBe(1);
  });

  it("stores a user correction once, at full salience", async () => {
    const h = await host();
    await h.start();
    await h.run("bash", { command: "npm test" }, "1 failed", 1);
    await h.say("no, use pnpm not npm");
    await h.idle();
    const store = await openStore();
    await vi.waitFor(async () => {
      const { memories } = await store.list({ scope: "all", limit: 20 });
      const corrections = memories.filter((m) => m.type !== "self_model" && m.content.includes("use pnpm"));
      expect(corrections.map((m) => m.confidence)).toEqual([0.8]);
    }, 3000);
  });
});

describe("reflex rules", () => {
  const memory = (over: Partial<Memory>): Memory =>
    ({ id: "m", type: "lesson_learned", content: "x", tags: [], weight: 0.8, confidence: 0.8, metadata: {}, ...over }) as Memory;

  /** Whether a lesson with this metadata would warn about this call. */
  const matches = (metadata: Record<string, unknown>, call: ToolCall) => {
    const cache: ReflexCache = { rules: [], preferences: [], arousal: 0, builtAt: 0 };
    refreshRule(cache, memory({ metadata }));
    return matchCall(cache, call) !== null;
  };

  it("never come from a success", () => {
    for (const [, m] of NOISE) {
      const metadata = { command: "npm test", source: "prediction-error" };
      expect(compileRule(memory({ type: m.type as MemoryType, content: m.content, tags: m.tags, metadata }))).toBeNull();
    }
  });

  it("from an observed failure match that exact call; from a written lesson, any call containing it", () => {
    const hit = (source: string | undefined, command: string) =>
      matches({ command: "ls", tool: "bash", ...(source ? { source } : {}) }, { tool: "bash", args: { command } });
    expect(hit("prediction-error", "ls")).toBe(true);
    expect(hit("tool.execute.after", "ls /tmp && make tools")).toBe(false);
    expect(hit(undefined, "ls /tmp")).toBe(true);
  });

  it("belong to the tool that failed", () => {
    const lesson = { filePath: "/r/a.ts", tool: "edit", source: "prediction-error" };
    expect(matches(lesson, { tool: "edit", args: { filePath: "/r/a.ts" } })).toBe(true);
    expect(matches(lesson, { tool: "read", args: { filePath: "/r/a.ts" } })).toBe(false);
  });
});

describe("weights only move on evidence", () => {
  it("passive recall and automatic edges change nothing; deliberate recall counts", async () => {
    const store = await openStore();
    const a = await store.store({ content: "The deploy script needs the staging token set.", type: "lesson_learned" });
    const b = await store.store({ content: "The deploy script also needs the region variable set.", type: "lesson_learned" });
    const read = async (id: string) => {
      const { memories } = await store.list({ scope: "all", limit: 10 });
      const { accessCount, reinforcementCount, confidence } = memories.find((m) => m.id === id)!;
      return { accessCount, reinforcementCount, confidence };
    };
    const [a0, b0] = [await read(a.id), await read(b.id)];

    const query = { query: "deploy script needs set", threshold: 0 };
    expect((await store.recall({ ...query, passive: true })).length).toBeGreaterThan(0);
    expect(await store.maybeRelate(b.id, b.content, b.type)).toBeGreaterThan(0);
    expect(await read(a.id)).toEqual(a0);
    expect(await read(b.id)).toEqual(b0);

    await store.recall(query);
    expect((await read(a.id)).accessCount).toBe(a0.accessCount + 1);
  });

  it("a new failure is never merged into an old 'it worked' row", async () => {
    const store = await openStore();
    const old = await store.store(NOISE[0][1]);
    const fresh = await store.store({ ...NOISE[0][1] });
    expect(fresh.id).not.toBe(old.id);
  });
});

describe("--clean-noise", () => {
  async function seeded() {
    const store = await openStore();
    const noise = [];
    // Another project's noise is covered too: the command cleans the database.
    const other = await openStore("other-project");
    for (const [i, [, m]] of NOISE.entries()) noise.push(await (i % 2 ? other : store).store(m));
    const real = [];
    for (const m of REAL) real.push(await store.store(m));
    return { store, noise, real };
  }

  it("changes nothing without --apply", async () => {
    const { store } = await seeded();
    const lines: string[] = [];
    const result = await cleanNoise(store, { apply: false, write: (l) => lines.push(l) });
    expect(result).toEqual({ found: NOISE.length, archived: 0 });
    expect(await store.count()).toBe(NOISE.length + REAL.length);
    expect(lines.join("\n")).toContain("Dry run");
  });

  it("archives exactly the noise with --apply, reversibly", async () => {
    const { store, noise, real } = await seeded();
    const { db } = store as unknown as {
      db: {
        exec(sql: string): void;
        prepare(sql: string): { get(id: string): { status: string; metadata: string } | undefined };
      };
    };
    const lines: string[] = [];
    const result = await cleanNoise(store, { apply: true, dbPath, write: (l) => lines.push(l) });
    expect(result.archived).toBe(NOISE.length);
    for (const m of real) expect((await store.get(m.id)).memory.status).toBe("active");
    for (const m of noise) {
      const row = db.prepare("SELECT status, metadata FROM memories WHERE id = ?").get(m.id);
      expect(row?.status).toBe("archived"); // still there, not deleted
      expect(JSON.parse(row!.metadata)).toMatchObject({ ...m.metadata, archivedBy: "clean-noise" });
    }
    expect(await cleanNoise(store, { apply: true, write: () => {} })).toEqual({ found: 0, archived: 0 });

    // The printed undo statement really does undo it.
    const sql = /"(UPDATE .*)"$/m.exec(lines.join("\n"))![1];
    db.exec(sql);
    expect(await store.count()).toBe(NOISE.length + REAL.length);
  });
});

describe("loadConfig", () => {
  it("keeps settings from a file that contains a URL and comments", () => {
    mkdirSync(join(dir, ".realmemory"));
    writeFileSync(
      join(dir, ".realmemory", "config.json"),
      `{
        // a local model
        "summaryProvider": { "provider": "openai", "apiUrl": "http://127.0.0.1:8080/v1" }, // inline
        "note": "say \\"hi\\" // not a comment",
        "maxRecallResults": 9
      }`,
    );
    const config = loadConfig(dir) as unknown as Record<string, unknown>;
    expect(config.maxRecallResults).toBe(9);
    expect(config.summaryProvider).toEqual({ provider: "openai", apiUrl: "http://127.0.0.1:8080/v1" });
    expect(config.note).toBe('say "hi" // not a comment');
  });
});
