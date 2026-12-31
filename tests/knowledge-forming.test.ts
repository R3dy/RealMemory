/**
 * Rules form in the background from what several sessions went through. What
 * must hold: nobody has to ask, one session is never enough, two projects are
 * never mixed, a disagreement never becomes a belief, and the processing model
 * is only asked when someone allowed it, once per group of memories.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore } from "../src/store";
import { formRules, getKnowledge, listKnowledge, listRuns, rejectKnowledge, runConsolidation } from "../src/knowledge";
import { purgeMemory, readAnyMemory, reinforceMemory, relateMemories, storeMemory } from "../src/lifecycle";
import { runMaintenance } from "../src/service/maintenance";
import { createProject } from "../src/service/projects";

/** Memories that share a first theme word are close in meaning, all others are not. */
const THEMES = ["install", "deploy", "invoice"];
vi.mock("../src/embeddings", () => ({
  createEmbeddingProvider: async () => ({
    model: "themes",
    dimensions: 4,
    embed: async (t: string) => {
      const at = THEMES.findIndex((w) => t.toLowerCase().includes(w));
      return Float32Array.from([0, 1, 2, 3], (i) => (i === (at < 0 ? 3 : at) ? 1 : 0));
    },
  }),
}));

let dir: string;
let root: MemoryStore;
let shop: string;
let billing: string;
const realFetch = globalThis.fetch;

async function open(model = false): Promise<void> {
  root = new MemoryStore({
    storagePath: join(dir, "t.db"),
    embeddingModel: "themes",
    browseAllProjects: true,
    ...(model ? { summaryProvider: { provider: "openai", model: "m", apiKey: "k", apiUrl: "http://model.test/v1/chat/completions" } } : {}),
  } as never);
  await root.init();
}
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "realmemory-forming-"));
  await open();
  shop = createProject(root.connection(), { name: "shop" }).id;
  billing = createProject(root.connection(), { name: "billing" }).id;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  await root.close();
  rmSync(dir, { recursive: true, force: true });
});

const learn = (project: string | null, session: string | null, content: string, type: "lesson_learned" | "codebase_fact" | "contextual_note" = "lesson_learned") =>
  storeMemory(root.forProject(project), { content, type, scope: project ? "project" : "global", ...(session ? { source: { session } } : {}) }, undefined, "agent:test");
const form = (useModel = false) => formRules(root, [shop, billing], { useModel });
const rules = () => listKnowledge(root.connection(), { includeHistory: true });
const asked: string[] = [];
const model = (reply: (prompt: string) => unknown) => {
  asked.length = 0;
  globalThis.fetch = (async (_u: unknown, init: { body: string }) => {
    const prompt = JSON.parse(init.body).messages.at(-1).content as string;
    asked.push(prompt);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply(prompt)) } }] }), { status: 200 });
  }) as typeof fetch;
};

describe("without a model", () => {
  it("believes what two sessions said in nearly the same words, and tells which project it is for", async () => {
    const a = await learn(shop, "s1", "Install the packages with pnpm. The lock file is pnpm's.");
    const b = await learn(shop, "s2", "Install packages with pnpm!", "contextual_note");
    await learn(shop, "s3", "The install takes four minutes on the small runner.");
    const report = await runMaintenance(root);
    expect(report).toMatchObject({ rulesFormed: 1, errors: [] });
    const [k] = rules();
    expect(k).toMatchObject({ status: "active", projectId: shop, then: "Install the packages with pnpm." });
    expect(k.evidence.filter((e) => e.shows).map((e) => e.memoryId).sort()).toEqual([a.id, b.id].sort());
    expect(readAnyMemory(root, k.memoryId!)?.content).toBe("Install the packages with pnpm.");
    // looking again finds nothing new and leaves no trace of having looked
    const runs = listRuns(root.connection()).length;
    expect(await form()).toBe(0);
    expect(listRuns(root.connection())).toHaveLength(runs);
    expect(rules()).toHaveLength(1);
  });

  it("does not turn a disagreement into a belief, however alike the two look", async () => {
    await learn(shop, "s1", "Install packages with npm.");
    await learn(shop, "s2", "Install packages with pnpm.");
    await learn(shop, "s3", "Never install packages with npm.");
    expect(await form()).toBe(0);
    expect(rules()).toEqual([]);
  });

  it("needs a second session, and never mixes two projects", async () => {
    await learn(shop, "s1", "Install packages with pnpm.");
    await learn(shop, "s1", "Install packages with pnpm.", "contextual_note");
    await learn(billing, "s2", "Install packages with pnpm.");
    await learn(shop, null, "Install packages with pnpm.", "codebase_fact");
    expect(await form()).toBe(0);
    expect(rules()).toEqual([]);
  });

  it("keeps a rule in the project when shared memories say it too", async () => {
    await learn(null, "s1", "Install packages with pnpm.");
    await learn(shop, "s2", "Install packages with pnpm.", "contextual_note");
    expect(await form()).toBe(1);
    expect(rules()[0]).toMatchObject({ projectId: shop, scope: "project" });
  });

  it("stays away from what was corrected and from what someone called wrong", async () => {
    const a = await learn(shop, "s1", "Install packages with pnpm.");
    await learn(shop, "s2", "Install packages with pnpm.", "contextual_note");
    expect(await form()).toBe(1);
    await rejectKnowledge(root, rules()[0].id, "We moved to bun");
    await learn(shop, "s3", "Install packages with pnpm.", "codebase_fact");
    expect(await form()).toBe(0);

    await learn(shop, "s4", "Deploy from main.");
    const late = await learn(shop, "s5", "Deploy from main.", "contextual_note");
    const fix = await learn(shop, "s6", "The deploy runs from release.");
    await relateMemories(root.forProject(shop), fix.id, late.id, "contradicts");
    expect(await form()).toBe(0);
    expect(rules().map((k) => k.status)).toEqual(["rejected"]);
    expect(readAnyMemory(root, a.id)?.status).toBe("active");
  });

  it("takes a deleted memory's words out of the rule made from them", async () => {
    const a = await learn(shop, "s1", "Install packages with the internal mirror token.");
    await learn(shop, "s2", "Install packages with the internal mirror token.", "contextual_note");
    await form();
    const [k] = rules();
    purgeMemory(root, a.id, a.id);
    const after = getKnowledge(root.connection(), k.id)!;
    expect(after.status).toBe("needs_review");
    expect(JSON.stringify([after.title, after.pattern, after.then])).not.toContain("mirror");
    expect(readAnyMemory(root, k.memoryId!)?.content).not.toContain("mirror");
  });
});

describe("with the processing model", () => {
  beforeEach(async () => {
    await root.close();
    await open(true);
  });

  it("is not asked unless someone allowed it", async () => {
    model(() => ({ rule: null }));
    await learn(shop, "s1", "Deploy broke because the flag was off.");
    await learn(shop, "s2", "Forgot the flag, so the deploy failed.");
    await runMaintenance(root);
    expect(asked).toHaveLength(0);
    await runMaintenance(root, { useModel: true });
    expect(asked).toHaveLength(1);
  });

  it("finds a rule in different words, asks once per group, and asks again when the group grows", async () => {
    const a = await learn(shop, "s1", "Deploy broke because the flag was off.");
    const b = await learn(shop, "s2", "Forgot the flag, so the deploy failed.");
    model(() => ({ title: "Check the flag before a deploy", when: "Before a deploy", then: "Check that the flag is on.", pattern: "", steps: [], evidence: [{ memoryId: a.id, note: "broke" }, { memoryId: b.id, note: "failed" }] }));
    expect(await form(true)).toBe(1);
    expect(rules()[0]).toMatchObject({ status: "active", version: 1 });
    expect(await form(true)).toBe(0);
    expect(asked).toHaveLength(1);
    await learn(shop, "s3", "The deploy worked once the flag was on.");
    expect(await form(true)).toBe(1);
    expect(asked).toHaveLength(2);
    expect(rules().map((k) => [k.version, k.status])).toEqual(expect.arrayContaining([[2, "active"], [1, "superseded"]]));
  });

  it("keeps the wording a person confirmed", async () => {
    const a = await learn(shop, "s1", "Deploy broke because the flag was off.");
    const b = await learn(shop, "s2", "Forgot the flag, so the deploy failed.");
    model(() => ({ title: "Check the flag", when: "Before a deploy", then: "Check the flag.", evidence: [{ memoryId: a.id }, { memoryId: b.id }] }));
    await form(true);
    await reinforceMemory(root, rules()[0].memoryId!, "Exactly right");
    await learn(shop, "s3", "The deploy worked once the flag was on.");
    expect(await form(true)).toBe(0);
    expect(rules()).toHaveLength(1);
  });

  it("remembers that there was no rule, but tries again when the model did not answer", async () => {
    await learn(shop, "s1", "The deploy uses four cores.");
    await learn(shop, "s2", "The deploy log is in the bucket.");
    globalThis.fetch = (async () => new Response("busy", { status: 503 })) as typeof fetch;
    const report = await runMaintenance(root, { useModel: true });
    expect(report.errors.join()).toContain("forming rules");
    model(() => ({ rule: null }));
    await form(true);
    await form(true);
    expect(asked).toHaveLength(1);
    expect(rules()).toEqual([]);
  });

  it("looks again at a rule drafted before sources had to show it", async () => {
    const ids = [await learn(shop, null, "The deploy uses four cores."), await learn(shop, null, "Invoices are sent on Monday."), await learn(shop, null, "Install takes a while.")].map((m) => m.id);
    model((p) => ({ title: "Old", when: "x", then: "y", evidence: ids.filter((i) => p.includes(i)).map((memoryId) => ({ memoryId })) }));
    const old = (await runConsolidation(root.forProject(shop), { ids })).knowledge[0];
    root.connection().prepare("UPDATE knowledge SET evidence = ?").run(JSON.stringify(ids.map((memoryId) => ({ memoryId, role: "supports", note: "" }))));
    await root.setMeta("knowledge:considered", "[]");
    model(() => ({ rule: null }));
    await form(true);
    expect(getKnowledge(root.connection(), old.id)).toMatchObject({ status: "retired", issues: ["Its memories turned out not to share one rule."] });
  });

  it("asks at most five questions in one pass", async () => {
    model(() => ({ rule: null }));
    for (let i = 0; i < 7; i++) {
      const p = createProject(root.connection(), { name: `p${i}` }).id;
      await learn(p, "s1", `Deploy number ${i} uses four cores.`);
      await learn(p, "s2", `The log of deploy ${i} is in the bucket.`);
    }
    const all = (root.connection().prepare("SELECT id FROM projects").all() as Array<{ id: string }>).map((x) => x.id);
    await formRules(root, all, { useModel: true });
    expect(asked).toHaveLength(5);
    await formRules(root, all, { useModel: true });
    expect(asked).toHaveLength(7);
  });
});
