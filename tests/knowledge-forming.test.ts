/**
 * Knowledge forms in the background from what several sessions went through.
 * What must hold: it connects different things and a memory says the cause, it
 * is found twice and survives being refuted, repeating something is never
 * enough, one session is never enough, two projects are never mixed, and the
 * processing model is only asked when someone allowed it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore } from "../src/store";
import { EXPLANATION, formRules, getKnowledge, listKnowledge, rejectKnowledge, runConsolidation, settleKnowledge, sessionsBehind, weigh } from "../src/knowledge";
import { purgeMemory, readAnyMemory, reinforceMemory, relateMemories, storeMemory } from "../src/lifecycle";
import { runMaintenance } from "../src/service/maintenance";
import { createProject } from "../src/service/projects";
import { connects, fakeModel, isCheck, MODEL, notesIn, YES } from "./helpers-knowledge";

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
let model: ReturnType<typeof fakeModel>;

async function open(withModel = true): Promise<void> {
  root = new MemoryStore({
    storagePath: join(dir, "t.db"),
    embeddingModel: "themes",
    browseAllProjects: true,
    ...(withModel ? { summaryProvider: MODEL } : {}),
  } as never);
  await root.init();
}
beforeEach(async () => {
  model = fakeModel();
  dir = mkdtempSync(join(tmpdir(), "realmemory-forming-"));
  await open();
  shop = createProject(root.connection(), { name: "shop" }).id;
  billing = createProject(root.connection(), { name: "billing" }).id;
});
afterEach(async () => {
  model.restore();
  await root.close();
  rmSync(dir, { recursive: true, force: true });
});

const learn = (project: string | null, session: string | null, content: string, type: "lesson_learned" | "codebase_fact" | "contextual_note" = "lesson_learned") =>
  storeMemory(root.forProject(project), { content, type, scope: project ? "project" : "global", ...(session ? { source: { session } } : {}) }, undefined, "agent:test");
const form = (useModel = true) => formRules(root, [shop, billing], { useModel });
const all = () => listKnowledge(root.connection(), { includeHistory: true });
const answer = (...args: Parameters<typeof fakeModel>) => {
  model.restore();
  model = fakeModel(...args);
};
/** Two things that went wrong in two sessions, and what was behind both. */
const trouble = async (project = shop) => [
  await learn(project, "s1", "The deploy of the api failed: the disk was full."),
  await learn(project, "s2", "The nightly backup fills the disk, so a deploy has no room.", "codebase_fact"),
  await learn(project, "s2", "The deploy log stopped halfway."),
];

/** A rule in the form they had before knowledge had to explain something. */
async function oldRule(ids: string[], status: "active" | "candidate" = "active"): Promise<string> {
  const db = root.connection();
  const k = (await runConsolidation(root.forProject(shop), { ids })).knowledge[0];
  const now = getKnowledge(db, k.id)!;
  db.prepare("UPDATE knowledge SET kind = 'procedure', when_text = 'Before a deploy', status = ? WHERE id = ?").run(status, k.id);
  await root.setMeta("knowledge:considered:explains", "[]"); // it was made by asking something else
  model.asked.length = 0;
  return now.id;
}

describe("working something out", () => {
  it("connects different things that happened, and tells agents what is behind them", async () => {
    const [failed, cause, log] = await trouble();
    await learn(shop, "s3", "Invoices are sent on Monday.");
    answer((_ids, p) => connects(p, undefined, { title: "The nightly backup leaves deploys no room.", cause: { id: cause.id, quote: "the nightly backup fills the disk" } }));
    const report = await runMaintenance(root, { useModel: true });
    expect(report).toMatchObject({ rulesFormed: 1, errors: [] });
    const [k] = all();
    expect(k).toMatchObject({ status: "active", kind: EXPLANATION, projectId: shop, scope: "project", when: "", title: "The nightly backup leaves deploys no room" });
    expect(k.evidence.filter((e) => e.role === "supports").map((e) => e.memoryId).sort()).toEqual([failed.id, cause.id, log.id].sort());
    expect(k.evidence.find((e) => e.role === "cause")).toMatchObject({ memoryId: cause.id, note: "the nightly backup fills the disk", shows: true });
    expect(weigh(root.connection(), k)).toMatchObject({ stand: "belief", sessions: 2 });
    // agents get the explanation itself, not a rule with a when and a then
    expect(readAnyMemory(root, k.memoryId!)?.content).toBe(k.then);
  });

  it("is made from mistakes the brain noticed itself too, and counts the sessions that made them", async () => {
    const noticed = (content: string, seenIn: string[]) => storeMemory(root, { content, type: "lesson_learned", scope: "global", category: "learned", metadata: { learnedBy: "brain", seenIn } }, undefined, "brain");
    const a = await noticed("`acme deploy` fails: \"old api\".", ["s1", "s2"]);
    await noticed("`acme rollback` after a deploy stops with \"unknown endpoint\".", ["s2", "s3"]);
    await learn(null, "s4", "This acme is too old to deploy: the old api is gone.", "codebase_fact");
    expect([...sessionsBehind(root.connection(), a.id)].sort()).toEqual(["s1", "s2"]);
    expect(await form()).toBe(1);
    expect(model.asked[0]).toContain("Went wrong in several sessions: `acme deploy` fails");
    expect(weigh(root.connection(), all()[0])).toMatchObject({ stand: "belief", sessions: 4 });
  });

  it("keeps a cause nobody wrote down, and one thing told twice, to nobody", async () => {
    const [failed] = await trouble();
    answer((_ids, p) => connects(p, undefined, { cause: { id: failed.id, quote: "the network was probably down" } }));
    expect(await form()).toBe(0);
    await root.setMeta("knowledge:considered:explains", "[]");
    answer((_ids, p) => connects(p, [failed.id]));
    expect(await form()).toBe(0);
    await root.setMeta("knowledge:considered:explains", "[]");
    answer((_ids, p) => connects(p, undefined, { explains: [{ id: failed.id, what: "x" }, { id: "made-up", what: "y" }] }));
    expect(await form()).toBe(0);
    expect(all()).toEqual([]);
  });

  it.each(["backed", "connects", "current", "lasting"])("drops what does not hold when it tries to refute it: %s", async (point) => {
    await trouble();
    answer(undefined, () => ({ ...YES, [point]: false }));
    expect(await form()).toBe(0);
    expect(all()).toEqual([]);
  });

  it("drops what it finds only once", async () => {
    await trouble();
    let looks = 0;
    answer((_ids, p) => (looks++ ? { knowledge: null } : connects(p)));
    expect(await form()).toBe(0);
    expect(model.asked.filter(isCheck)).toHaveLength(0);
    expect(looks).toBe(3);
    expect(all()).toEqual([]);
  });

  it.each([1, 2, 3])("keeps what one look and one check miss: number %i", async (miss) => {
    await trouble();
    let looks = 0;
    let checks = 0;
    answer(
      (_ids, p) => (++looks === miss ? { knowledge: null } : connects(p)),
      () => ({ ...YES, current: ++checks !== miss }),
    );
    expect(await form()).toBe(1);
    expect(all().map((k) => k.status)).toEqual(["active"]);
  });

  it("drops it when the looks each connect something else", async () => {
    await trouble();
    await learn(shop, "s3", "The deploy of the docs failed: the disk was full.");
    await learn(shop, "s3", "The deploy of the shop failed: the disk was full.");
    const ids = (root.connection().prepare("SELECT id FROM memories ORDER BY created_at, id").all() as Array<{ id: string }>).map((m) => m.id);
    let looks = 0;
    answer((_ids, p) => (looks++ % 3 === 0 ? connects(p, ids.slice(0, 2)) : looks % 3 === 2 ? connects(p, ids.slice(2, 4)) : { knowledge: null }));
    expect(await form()).toBe(0);
    expect(model.asked.filter(isCheck)).toHaveLength(0);
  });

  it("needs a second session, and never mixes two projects", async () => {
    await learn(shop, "s1", "The deploy failed: no room.");
    await learn(shop, "s1", "The backup fills the disk before a deploy.", "codebase_fact");
    await learn(billing, "s2", "The deploy failed here as well.");
    await learn(shop, null, "The deploy log stopped halfway.");
    expect(await form()).toBe(0);
    expect(model.asked).toEqual([]);
  });

  it("stays in the project when shared memories are part of it", async () => {
    await learn(null, "s1", "The backup fills the disk before a deploy.");
    await learn(shop, "s2", "The deploy failed: no room.");
    expect(await form()).toBe(1);
    expect(all()[0]).toMatchObject({ projectId: shop, scope: "project" });
  });

  it("stays away from what was corrected and from what someone called wrong", async () => {
    const [failed] = await trouble();
    expect(await form()).toBe(1);
    await rejectKnowledge(root, all()[0].id, "The disk is big enough");
    await learn(shop, "s3", "Another deploy failed: no room.");
    expect(await form()).toBe(0);

    await learn(shop, "s4", "The install hangs on the proxy.");
    const late = await learn(shop, "s5", "The install needs the proxy.", "codebase_fact");
    const fix = await learn(shop, "s6", "There is no proxy any more.");
    await relateMemories(root.forProject(shop), fix.id, late.id, "contradicts");
    model.asked.length = 0;
    expect(await form()).toBe(0);
    expect(model.asked.join()).not.toContain("needs the proxy");
    expect(all().map((k) => k.status)).toEqual(["rejected"]);
    expect(readAnyMemory(root, failed.id)?.status).toBe("active");
  });

  describe("when what is behind it was fixed", () => {
    /** Knowledge agents get, and then a memory that corrects `wrong` of the three behind it. */
    const fixed = async (wrong: number) => {
      const behind = await trouble();
      await form();
      const k = all()[0];
      const fix = await learn(shop, "s3", "The backup of a deploy goes to its own disk now.", "codebase_fact");
      for (const m of behind.slice(0, wrong)) await relateMemories(root.forProject(shop), fix.id, m.id, "contradicts");
      await settleKnowledge(root);
      expect(getKnowledge(root.connection(), k.id)?.status).toBe("needs_review");
      expect(readAnyMemory(root, k.memoryId!)?.status).toBe("archived");
      model.asked.length = 0;
      return { k, fix, behind };
    };

    it("goes when nothing of it holds any more, after one look that knows the correction", async () => {
      const { k, fix, behind } = await fixed(1);
      answer(() => ({ knowledge: null }));
      expect(await form()).toBe(0);
      expect(notesIn(model.asked[0]).map((n) => n.id).sort()).toEqual([fix.id, behind[1].id, behind[2].id].sort());
      expect(getKnowledge(root.connection(), k.id)).toMatchObject({ status: "retired", issues: [expect.stringContaining("no longer holds")] });
      for (const m of [...behind, fix]) expect(readAnyMemory(root, m.id)?.status).toBe("active");
      await form();
      expect(model.looks()).toBe(2);
    });

    it("is put in new words when something of it still holds", async () => {
      const { k } = await fixed(1);
      answer((_ids, p) => connects(p, undefined, { title: "Now it is the log" }));
      expect(await form()).toBe(1);
      expect(all().map((x) => [x.code, x.version, x.status, x.title])).toEqual(
        expect.arrayContaining([[k.code, 2, "active", "Now it is the log"], [k.code, 1, "superseded", k.title]]),
      );
    });

    it("goes without a question when too little is left of it", async () => {
      const { k } = await fixed(3);
      await form();
      expect(model.asked).toEqual([]);
      expect(getKnowledge(root.connection(), k.id)).toMatchObject({ status: "retired", issues: [expect.stringContaining("It is over")] });
    });
  });

  it("takes a deleted memory's words out of what was made from it", async () => {
    const [failed, cause] = await trouble();
    answer((_ids, p) => connects(p, undefined, { knowledge: cause.content, cause: { id: cause.id, quote: cause.content } }));
    await form();
    const [k] = all();
    purgeMemory(root, cause.id, cause.id);
    const after = getKnowledge(root.connection(), k.id)!;
    expect(after.status).toBe("needs_review");
    expect(JSON.stringify(after)).not.toContain("nightly");
    expect(readAnyMemory(root, k.memoryId!)?.content).not.toContain("nightly");
    expect(readAnyMemory(root, failed.id)?.status).toBe("active");
  });
});

describe("asking the model", () => {
  it("does not happen unless someone allowed it, and without it nothing is worked out", async () => {
    await trouble();
    await learn(shop, "s3", "The deploy of the api failed: the disk was full.", "contextual_note"); // the same thing said again is no knowledge
    await runMaintenance(root);
    expect(model.asked).toEqual([]);
    expect(all()).toEqual([]);
    await root.close();
    await open(false);
    expect(await form()).toBe(0);
    await expect(runConsolidation(root.forProject(shop), {})).rejects.toThrow(/processing model/);
    expect(listKnowledge(root.connection())).toEqual([]);
  });

  it("happens once per group, and again when the group grows", async () => {
    await trouble();
    expect(await form()).toBe(1);
    expect(model.asked).toHaveLength(5);
    expect(await form()).toBe(0);
    expect(model.asked).toHaveLength(5);
    await learn(shop, "s3", "The deploy worked after the backup was moved.");
    expect(await form()).toBe(1);
    expect(all().map((k) => [k.version, k.status])).toEqual(expect.arrayContaining([[2, "active"], [1, "superseded"]]));
  });

  it("keeps the wording a person confirmed", async () => {
    await trouble();
    await form();
    await reinforceMemory(root, all()[0].memoryId!, "Exactly right");
    await learn(shop, "s3", "The deploy worked after the backup was moved.");
    expect(await form()).toBe(0);
    expect(all()).toHaveLength(1);
  });

  it("remembers that there was nothing, tries again when the model did not answer, and keeps what else it found", async () => {
    await trouble();
    await learn(shop, "s1", "The install takes a while.");
    await learn(shop, "s2", "The install needs four cores.");
    answer((_ids, p) => {
      if (p.includes("install")) throw new Error("busy");
      return connects(p);
    });
    const report = await runMaintenance(root, { useModel: true });
    expect(report.errors.join()).toContain("forming rules");
    expect(all().map((k) => k.status)).toEqual(["active"]);
    answer(() => ({ knowledge: null }));
    await form();
    await form();
    expect(model.looks()).toBe(2);
    expect(all()).toHaveLength(1);
  });

  it("is about at most five groups in one pass", async () => {
    answer(() => ({ knowledge: null }));
    for (let i = 0; i < 7; i++) {
      const p = createProject(root.connection(), { name: `p${i}` }).id;
      await learn(p, "s1", `Deploy number ${i} uses four cores.`);
      await learn(p, "s2", `The log of deploy ${i} is in the bucket.`);
    }
    const every = (root.connection().prepare("SELECT id FROM projects").all() as Array<{ id: string }>).map((x) => x.id);
    await formRules(root, every, { useModel: true });
    expect(model.looks()).toBe(10);
    await formRules(root, every, { useModel: true });
    expect(model.looks()).toBe(14);
  });
});

describe("rules from before", () => {
  it("are put as an explanation when there is one, and agents get only that", async () => {
    const ids = (await trouble()).map((m) => m.id);
    const old = await oldRule(ids);
    const before = getKnowledge(root.connection(), old)!;
    expect(await form()).toBe(1);
    const now = listKnowledge(root.connection())[0];
    expect(now).toMatchObject({ kind: EXPLANATION, code: before.code, version: before.version + 1, status: "active" });
    expect(readAnyMemory(root, before.memoryId!)?.status).toBe(now.memoryId === before.memoryId ? "active" : "archived");
    expect(getKnowledge(root.connection(), old)?.status).toBe("superseded");
  });

  it("stay replaced when another group with the same memories teaches nothing in the same run", async () => {
    const ids = (await trouble()).map((m) => m.id);
    const old = await oldRule(ids);
    await learn(shop, "s3", "The deploy worked after the backup was moved.");
    answer((shown, p) => (shown.length === ids.length ? connects(p) : { knowledge: null }));
    expect(await form()).toBe(1);
    expect(new Set(model.asked.filter((p) => !isCheck(p)).map((p) => notesIn(p).length))).toEqual(new Set([3, 4]));
    expect(listKnowledge(root.connection()).map((k) => [k.kind, k.status])).toEqual([[EXPLANATION, "active"]]);
    expect(getKnowledge(root.connection(), old)?.status).toBe("superseded");
  });

  it("go when they explain nothing, and the memories behind them stay", async () => {
    const ids = (await trouble()).map((m) => m.id);
    const old = await oldRule(ids);
    answer(() => ({ knowledge: null }));
    expect(await form()).toBe(0);
    const after = getKnowledge(root.connection(), old)!;
    expect(after.status).toBe("retired");
    expect(after.issues.join()).toContain("explains nothing");
    expect(readAnyMemory(root, after.memoryId!)?.status).toBe("archived");
    for (const id of ids) expect(readAnyMemory(root, id)?.status).toBe("active");
    expect(notesIn(model.asked[0]).map((n) => n.id).sort()).toEqual([...ids].sort());
  });

  it("stay as they are while the model may not be asked", async () => {
    const old = await oldRule((await trouble()).map((m) => m.id));
    await runMaintenance(root);
    expect(getKnowledge(root.connection(), old)?.status).toBe("active");
  });
});
