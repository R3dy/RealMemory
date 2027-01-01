import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore } from "../src/store";
import { runMaintenance, scheduleFirstMaintenance } from "../src/service/maintenance";

/** An embedding API: one dimension per known word, and it can be down. */
const WORDS = ["deploy", "release", "ship", "cake", "oven", "bake"];
const MEANING: Record<string, number> = { deploy: 0, release: 0, ship: 0, cake: 1, oven: 1, bake: 1 };

describe("memories stored without an embedding", () => {
  let dir: string;
  let api: Server;
  let down: boolean;
  let refuse: string | null;
  let asked: number;
  const open = async (model = true): Promise<MemoryStore> => {
    const url = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    const store = new MemoryStore({ storagePath: join(dir, "data.db"), projectId: "p", ...(model ? { embeddingApiUrl: url, embeddingApiKey: "k" } : { embeddingModel: null }) });
    await store.init();
    return store;
  };
  const without = (s: MemoryStore) => Number((s.connection().prepare("SELECT COUNT(*) c FROM memories WHERE status = 'active' AND embedding IS NULL").get() as { c: number }).c);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "realmemory-embed-"));
    down = false;
    refuse = null;
    asked = 0;
    api = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        asked++;
        const text = (JSON.parse(body) as { input: string }).input.toLowerCase();
        if (down || (refuse && text.includes(refuse))) return void res.writeHead(503).end();
        const v = [0, 0, 0.01];
        for (const w of WORDS) if (text.includes(w)) v[MEANING[w]] += 1;
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ embedding: v }] }));
      });
    });
    await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
  });
  afterEach(async () => {
    await new Promise((r) => api.close(r));
    rmSync(dir, { recursive: true, force: true });
  });

  it("get one from the clean-up, and are then found by meaning", async () => {
    const keywordOnly = await open(false);
    await keywordOnly.store({ content: "Ship on Tuesdays only.", type: "lesson_learned" });
    await keywordOnly.close();

    const store = await open();
    try {
      expect(await store.recall({ query: "when do we deploy a release" })).toEqual([]);
      expect((await runMaintenance(store)).embedded).toBe(1);
      expect(without(store)).toBe(0);
      expect((await store.recall({ query: "when do we deploy a release" })).map((m) => m.memory.content)).toEqual(["Ship on Tuesdays only."]);
      expect((await runMaintenance(store)).embedded).toBe(0);
    } finally {
      await store.close();
    }
  });

  it("are repaired after an outage, and the clean-up says why while it lasts", async () => {
    const store = await open();
    try {
      down = true;
      for (const c of ["Bake the cake.", "Heat the oven.", "Ship it.", "Release notes first.", "Deploy from main."]) await store.store({ content: c, type: "codebase_fact" });
      expect(without(store)).toBe(5);
      asked = 0;
      const failed = await runMaintenance(store);
      expect(failed.embedded).toBe(0);
      expect(failed.errors.join()).toContain("503");
      expect(failed.decayed).toBe(true);
      expect(asked).toBe(3);
      down = false;
      expect((await runMaintenance(store)).embedded).toBe(5);
    } finally {
      await store.close();
    }
  });

  it("don't wait behind one the model refuses", async () => {
    const store = await open();
    try {
      down = true;
      for (const c of ["Bake the cake.", "Heat the oven.", "Ship it."]) await store.store({ content: c, type: "codebase_fact" });
      down = false;
      refuse = "cake";
      expect((await runMaintenance(store)).errors.join()).toContain("503");
      expect(without(store)).toBe(1);
    } finally {
      await store.close();
    }
  });

  it("get one on start even with the clean-up switched off, and none in keyword-only mode", async () => {
    const keywordOnly = await open(false);
    await keywordOnly.store({ content: "Ship on Tuesdays only.", type: "lesson_learned" });
    expect(await keywordOnly.embedMissing()).toBe(0);
    await keywordOnly.close();
    const store = await open();
    try {
      scheduleFirstMaintenance(store, () => false, { delayMs: 1 });
      await expect.poll(() => without(store)).toBe(0);
      expect(await store.getMeta("service:maintenance:last")).toBeNull();
    } finally {
      await store.close();
    }
  });
});
