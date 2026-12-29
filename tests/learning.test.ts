/**
 * What an agent learns must survive: corrections, lessons another project
 * already knows, and knowledge that stays in use. Each case here was a real
 * loss, reproduced through the agent tools before it was fixed.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { MemoryStore } from "../src/store";
import { addsNothing, containsStatement } from "../src/lexical";
import { createAgentTools } from "../src/service/agent-tools";
import { createProject } from "../src/service/projects";

/** An embedding that calls everything the same, the worst case for duplicate detection. */
vi.mock("../src/embeddings", () => ({
  createEmbeddingProvider: async () => ({ model: "same", dimensions: 2, embed: async () => new Float32Array([1, 0]) }),
}));

let dir: string;
let root: MemoryStore;
let a: string;
let b: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "realmemory-learning-"));
  root = new MemoryStore({ storagePath: join(dir, "m.db"), embeddingModel: "same", browseAllProjects: true });
  await root.init();
  a = createProject(root.connection(), { name: "A" }).id;
  b = createProject(root.connection(), { name: "B" }).id;
});
afterEach(async () => {
  await root.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (project: string, name: string, args: Record<string, unknown>) =>
  createAgentTools(root)
    .find((t) => t.name === name)!
    .handler(args, { id: "s1", via: "local", principal: { kind: "local" }, projectId: project, profileSlug: null, client: "test" });
const idIn = (text: string) => /\[([0-9A-Z]{26})\]/.exec(text)![1];
const status = (id: string) => (root.connection().prepare("SELECT status FROM memories WHERE id = ?").get(id) as { status: string }).status;

describe("corrections", () => {
  it.each([
    ["The staging API listens on port 3000.", "The staging API listens on port 4000."],
    ["Run migrations before the deploy.", "Run migrations after the deploy."],
    ["Store amounts as integer cents.", "Never store amounts as integer cents."],
    ["Install packages with npm.", "Install packages with pnpm."],
    ["Use tabs, not spaces.", "Use spaces, not tabs."],
  ])("keeps the new fact and marks the old one outdated: %s -> %s", async (wrong, right) => {
    const old = idIn(await call(a, "report", { kind: "lesson", content: wrong }));
    const reply = await call(a, "report", { kind: "correction", content: right, supersedes: old });
    const next = idIn(reply);
    expect(next).not.toBe(old);
    expect(reply).toContain("Recorded correction");
    const lines = (await call(a, "recall", { query: wrong })).split("\n");
    expect(lines[0]).toContain(right);
    expect(lines.find((l) => l.includes(`[${old}]`))).toContain(`OUTDATED: replaced by ${next}`);
  });

  it("says so when a correction changes nothing", async () => {
    const old = idIn(await call(a, "report", { kind: "lesson", content: "The API listens on port 3000." }));
    const reply = await call(a, "report", { kind: "correction", content: "the API listens on port 3000", supersedes: old });
    expect(reply).not.toContain("Recorded");
    expect(reply).toContain("Nothing was corrected");
  });

  it("drops a superseded preference from the rules in force and stops enforcing a superseded rule", async () => {
    const pref = idIn(await call(a, "report", { kind: "preference", content: "Write commit messages in German." }));
    await call(a, "report", { kind: "preference", content: "Write commit messages in English.", supersedes: pref });
    const ctx = await call(a, "get_context", {});
    const rules = ctx.slice(ctx.indexOf("## Rules"), ctx.indexOf("## Most important"));
    expect(rules).toContain("English");
    expect(rules).not.toContain("German");

    const rule = idIn(await call(a, "report", { kind: "lesson", content: "Never run make publish, it bills the account.", command: "make publish", severity: "cost" }));
    expect(await call(a, "check_action", { action: "publish", command: "make publish" })).toMatch(/^(BLOCK|WARN)/);
    await call(a, "report", { kind: "correction", content: "Running make publish is free since the plan change.", supersedes: rule });
    expect(await call(a, "check_action", { action: "publish", command: "make publish" })).toMatch(/^ALLOW/);
  });
});

describe("get_context", () => {
  it("puts corrections first whatever the task, lists nothing twice, and keeps them alive while the project is active", async () => {
    const rule = idIn(await call(a, "report", { kind: "correction", content: "Functions return { rows, n }, never a bare array." }));
    for (let i = 0; i < 12; i++) await call(a, "report", { kind: "checkpoint", content: `Built screen number ${i} of the admin app.` });
    const ctx = await call(a, "get_context", { task: "build screen 13 of the admin app" });
    expect(ctx.indexOf("## Corrections in force")).toBeGreaterThan(-1);
    expect(ctx.indexOf(rule)).toBeLessThan(ctx.indexOf("## Recent"));
    const ids = [...ctx.matchAll(/^- \[([0-9A-Z]{26})\]/gm)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);

    const row = () => root.connection().prepare("SELECT last_used_at, access_count FROM memories WHERE id = ?").get(rule) as { last_used_at: string | null; access_count: number };
    expect(row().last_used_at).not.toBeNull();
  });

  it("does not list a superseded correction", async () => {
    const old = idIn(await call(a, "report", { kind: "correction", content: "Money is in mills." }));
    await call(a, "report", { kind: "correction", content: "Money is in ten-thousandths of a dollar.", supersedes: old });
    const ctx = await call(a, "get_context", {});
    expect(ctx).toContain("ten-thousandths");
    expect(ctx).not.toContain("Money is in mills");
  });
});

describe("projects", () => {
  it("keeps a lesson in this project even when another project already knows it", async () => {
    const lesson = { kind: "lesson", content: "Tests need a running Redis." };
    const inA = idIn(await call(a, "report", lesson));
    const inB = idIn(await call(b, "report", lesson));
    expect(inB).not.toBe(inA);
    expect(await call(b, "recall", { query: "tests" })).toContain("Redis");
    expect(idIn(await call(b, "report", lesson))).toBe(inB);
  });
});

describe("time", () => {
  const age = (id: string, days: number) => {
    const shift = (c: string) => `${c} = strftime('%Y-%m-%dT%H:%M:%fZ', ${c}, '-${days} days')`;
    root.connection().prepare(`UPDATE memories SET ${shift("created_at")}, ${shift("last_used_at")} WHERE id = ?`).run(id);
  };

  it("keeps knowledge that stays in use for a year and archives what is never used", async () => {
    const used = idIn(await call(a, "report", { kind: "correction", content: "Deploys go through the canary region first." }));
    const idle = idIn(await call(b, "report", { kind: "correction", content: "The logo is an SVG." }));
    for (let month = 0; month < 12; month++) {
      age(used, 30);
      age(idle, 30);
      await root.decay();
      await call(a, "recall", { query: "deploys" });
    }
    expect(status(used)).toBe("active");
    expect(status(idle)).toBe("archived");
  });
});

describe("maintenance", () => {
  it("never merges a statement into its opposite, and keeps the fuller of two overlapping ones", async () => {
    const store = root.forProject(a);
    const yes = await store.store({ content: "store money amounts as integer cents in the ledger.", type: "lesson_learned" });
    const no = await store.store({ content: "Never store money amounts as integer cents in the ledger.", type: "lesson_learned" });
    expect(await root.dedupPass()).toBe(0);
    expect([status(yes.id), status(no.id)]).toEqual(["active", "active"]);

    const part = await store.store({ content: "Release from the main branch only.", type: "task_pattern", confidence: 0.9 });
    const full = await store.store({ content: "Release from the main branch only. Tag the commit with v and the version.", type: "task_pattern", confidence: 0.4 });
    expect(await root.dedupPass()).toBe(1);
    expect([status(part.id), status(full.id)]).toEqual(["archived", "active"]);
  });
});

describe("lexical checks", () => {
  it("treats filler, casing, punctuation and plurals as the same statement", () => {
    expect(addsNothing("The tests need Redis!", "Tests need a Redis")).toBe(true);
    expect(addsNothing("we should use the tabs", "Use tabs")).toBe(true);
  });
  it("treats dropped conditions, new words and swapped order as different", () => {
    expect(addsNothing("Deploy on Fridays", "Deploy except on Fridays")).toBe(false);
    expect(addsNothing("Retry up to 5 times", "Retry up to 3 times")).toBe(false);
    expect(addsNothing("Prefer spaces over tabs", "Prefer tabs over spaces")).toBe(false);
    expect(addsNothing("Don't squash merges", "Squash merges")).toBe(false);
  });
  it("only counts whole contained sentences", () => {
    expect(containsStatement("Never deploy on a Friday evening.", "deploy on a Friday evening.")).toBe(false);
    expect(containsStatement("Check CI. Deploy on a Friday evening. Log it.", "deploy on a friday evening.")).toBe(true);
  });
});
