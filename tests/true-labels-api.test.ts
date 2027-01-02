/**
 * The server side of "words on screen must be true": the endpoints the app
 * reads say who did something, when, in which project, and out of how many.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { get, request as httpRequest, type Server } from "node:http";
import { MemoryStore } from "../src/store";
import { archiveMemory, listEvents, recordEvent, reinforceMemory, relateMemories, trueActor } from "../src/lifecycle";
import { readActivity } from "../src/activity";
import { runRecallTrace } from "../src/recall-trace";
import { getKnowledge, settleKnowledge } from "../src/knowledge";
import { fakeModel, MODEL } from "./helpers-knowledge";
import { providerName } from "../src/summarize";
import { createProject } from "../src/service/projects";
import { lastMaintenance, scheduleFirstMaintenance } from "../src/service/maintenance";
import { startBrowserServer } from "../src/browser/server";
import type { AddressInfo } from "node:net";

const CLAUDE = "agent:maintainer@claude-code 2.1.4";

let dir: string;
let root: MemoryStore;
let server: Server;
let port: number;
let shop: string;
let billing: string;
let model: ReturnType<typeof fakeModel>;

beforeEach(async () => {
  model = fakeModel();
  dir = mkdtempSync(join(tmpdir(), "realmemory-labels-"));
  root = new MemoryStore({ storagePath: join(dir, "t.db"), embeddingModel: null, browseAllProjects: true, autoStartBrowser: false, summaryProvider: MODEL } as never);
  await root.init();
  shop = createProject(root.connection(), { name: "storefront" }).id;
  billing = createProject(root.connection(), { name: "billing" }).id;
  server = startBrowserServer(root, { port: 0, ownLifecycle: false });
  await new Promise<void>((r) => server.once("listening", r));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  model.restore();
  server.closeAllConnections();
  server.close();
  await root.close();
  rmSync(dir, { recursive: true, force: true });
});

function call(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method: body === undefined ? "GET" : "POST", headers }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const read = async (path: string) => JSON.parse((await call(path)).text);
async function command(name: string, body: unknown) {
  const token = (await call("/")).text.match(/name="realmemory-token" content="([^"]+)"/)![1];
  const r = await call(`/api/command/${name}`, body, { "Content-Type": "application/json", Origin: `http://127.0.0.1:${port}`, "X-RealMemory-Token": token });
  return { status: r.status, text: r.text, json: JSON.parse(r.text) };
}

/** One memory in each project and one that every project shares. */
async function seed() {
  const a = await root.forProject(shop).store({ content: "Deploy the storefront with the release script", type: "codebase_fact", scope: "project" });
  const b = await root.forProject(billing).store({ content: "Deploy billing by hand on Fridays", type: "codebase_fact", scope: "project" });
  const shared = await root.forProject(null).store({ content: "Ask before you deploy anything", type: "user_preference", scope: "global" });
  return { a, b, shared };
}

describe("/api/graph", () => {
  it("says which project gets a memory, how many there are, and the store's own decay settings", async () => {
    const { a, shared } = await seed();
    const g = await read("/api/graph?limit=2&scope=all");
    expect(g.nodes).toHaveLength(2);
    expect(g.total).toBe(3);
    expect(g.decay).toEqual({ days: 90, archiveBelow: 0.05, ageless: [shared.id] });
    const all = (await read("/api/graph?limit=50&scope=all")).nodes as Array<{ id: string; projectId: string | null }>;
    expect(all.find((n) => n.id === a.id)?.projectId).toBe(shop);
    expect(all.find((n) => n.id === shared.id)?.projectId).toBeNull();
  });

  it("returns archived memories only when asked, after every active one", async () => {
    const { a } = await seed();
    archiveMemory(root, a.id, "No longer true");
    expect((await read("/api/graph?limit=50&scope=all")).total).toBe(2);
    const g = await read("/api/graph?limit=50&scope=all&status=all");
    expect(g.total).toBe(3);
    expect(g.nodes.at(-1)).toMatchObject({ id: a.id, status: "archived" });
  });
});

describe("test a recall", () => {
  it("searches what an agent in the picked project would, and nothing else", async () => {
    const { a, b, shared } = await seed();
    const got = async (body: object) => (await command("trace", { query: "deploy", limit: 6, ...body })).json;
    const ids = (t: { selected: Array<{ id: string }> }) => t.selected.map((e) => e.id).sort();
    const one = await got({ projectId: shop });
    expect(ids(one)).toEqual([a.id, shared.id].sort());
    expect(one).toMatchObject({ projectId: shop, origin: "ui", eligibleCount: 2 });
    expect(ids(await got({ projectId: billing }))).toEqual([b.id, shared.id].sort());
    expect(ids(await got({ projectId: null }))).toEqual([shared.id]);
  });

  it("refuses a project that does not exist", async () => {
    const r = await command("trace", { query: "deploy", projectId: "prj_ffffffffffff" });
    expect(r.status).toBe(404);
    expect(r.text).toContain("Project not found");
  });
});

describe("working out knowledge", () => {
  it("reads one project plus what every project shares, and stores what it found there", async () => {
    const at = root.forProject(shop);
    const lesson = (content: string) => at.store({ content, type: "lesson_learned", scope: "project", domain: "release" });
    const one = await lesson("Run the database migrations before you deploy the release");
    await lesson("A deploy failed because the database migrations did not run first");
    const other = await root.forProject(billing).store({ content: "Billing release: tell finance before a deploy", type: "lesson_learned", scope: "project", domain: "release" });

    // nobody knows which session wrote these, so nothing is worth asking about yet
    expect((await command("consolidate", { projectId: shop })).json).toMatchObject({ run: { summary: { sources: 2, groups: 0 } }, knowledge: [] });
    await reinforceMemory(root, one.id, "Held again", CLAUDE, { session: "s1" });
    await reinforceMemory(root, one.id, "Held again", CLAUDE, { session: "s2" });
    const { json } = await command("consolidate", { projectId: shop });
    expect(json.run).toMatchObject({ status: "completed", summary: { sources: 2, groups: 1 } });
    expect(json.knowledge[0]).toMatchObject({ projectId: shop, status: "active" });
    expect(json.knowledge[0].sourceIds).not.toContain(other.id);

    expect((await read("/api/knowledge")).knowledge[0].standing).toMatchObject({ stand: "belief", sessions: 2, needed: 2 });
    const rule = getKnowledge(root.connection(), json.knowledge[0].id)!;
    expect(rule.status).toBe("active");
    const row = root.connection().prepare("SELECT project_id FROM memories WHERE id = ?").get(rule.memoryId!) as { project_id: string };
    expect(row.project_id).toBe(shop);
  });

  it("reacts to what someone does in the app, and takes no approval", async () => {
    const at = root.forProject(shop);
    const said = (type: "lesson_learned" | "contextual_note", session: string) => at.store({ content: "Run the migrations before the deploy", type, scope: "project", domain: "release", source: { session } });
    const a = await said("lesson_learned", "s1");
    await said("contextual_note", "s2");
    const { json } = await command("consolidate", { projectId: shop });
    const rule = json.knowledge[0];
    expect(rule.status).toBe("active");
    const standing = async () => (await read(`/api/knowledge/${rule.id}`)).knowledge.standing;
    expect(await standing()).toMatchObject({ stand: "belief", why: "2 separate sessions are behind it, and nothing disputes it." });
    await command("archive", { id: a.id, reason: "Not true here" });
    expect(await standing()).toMatchObject({ stand: "doubt", why: "A memory it was built on was archived." });
    await command("restore", { id: a.id, reason: "It was true" });
    expect((await read(`/api/knowledge/${rule.id}`)).knowledge.status).toBe("active");

    expect((await command("knowledge-promote", { id: rule.id })).status).toBe(404);
    expect((await command("knowledge-reject", { id: rule.id, reason: "We deploy first now" })).json.status).toBe("rejected");
    expect((await read("/api/knowledge")).knowledge).toEqual([]);
  });

  it("finds the project of hand-picked memories, and never mixes two", async () => {
    const { a, b, shared } = await seed();
    const mixed = await command("consolidate", { ids: [a.id, b.id] });
    expect(mixed.status).toBe(400);
    expect(mixed.text).toContain("different projects");
    expect((await command("consolidate", { ids: [a.id, shared.id] })).json.run.scope.projectId).toBe(shop);
  });
});

describe("who did it", () => {
  it("is the agent when an agent did it, and you when you did", async () => {
    const { a, b, shared } = await seed();
    await reinforceMemory(root, a.id, "Still true", CLAUDE);
    await relateMemories(root, a.id, shared.id, "reinforces", "Same topic", CLAUDE);
    archiveMemory(root, b.id, "Not needed");
    expect(listEvents(root.connection(), a.id).filter((e) => e.action !== "store").every((e) => e.actor === CLAUDE)).toBe(true);
    expect(listEvents(root.connection(), b.id)[0]).toMatchObject({ action: "archive", actor: "ui" });
  });

  it("is read correctly from rows written before agents were logged by name", () => {
    expect(trueActor("ui", "reinforce", `confirmed by ${CLAUDE}`)).toBe(CLAUDE);
    expect(trueActor("ui", "relate", `correction by ${CLAUDE}`)).toBe(CLAUDE);
    expect(trueActor("ui", "archive", `Outdated (${CLAUDE})`)).toBe(CLAUDE);
    expect(trueActor("ui", "deweight", "superseded by 01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe("agent");
    // what a person typed stays theirs
    expect(trueActor("ui", "archive", "Outdated (see the wiki)")).toBe("ui");
    expect(trueActor("ui", "deweight", "superseded by the new process")).toBe("ui");
  });
});

describe("activity", () => {
  it("lists what any agent did, counts agents' recalls and leaves yours out of that count", async () => {
    const { a, shared } = await seed();
    const at = root.forProject(shop);
    await runRecallTrace(at, { query: "how do we deploy", scope: "all", limit: 6, origin: CLAUDE });
    await runRecallTrace(at, { query: "deploy test", scope: "all", limit: 6, origin: "ui" });
    recordEvent(root.connection(), a.id, "store", null, {}, CLAUDE);
    // linking while saving is one step: the save is listed, the link is not
    await relateMemories(root, a.id, shared.id, "reinforces", undefined, CLAUDE);

    const act = await read("/api/activity");
    expect(act.week).toMatchObject({ recalls: 1, added: 3 });
    const recalls = act.items.filter((i: { kind: string }) => i.kind === "recall");
    expect(recalls.map((i: { actor: string }) => i.actor).sort()).toEqual([CLAUDE, "ui"].sort());
    expect(recalls[0]).toMatchObject({ projectId: shop, count: 2 });
    expect(act.items.filter((i: { kind: string }) => i.kind === "relate")).toEqual([]);

    // a week later nothing is left in the seven-day totals
    expect(readActivity(root.connection(), 60, Date.now() + 8 * 86_400_000).week).toEqual({ recalls: 0, added: 0, confirmed: 0, sessions: 0 });
  });

  it("shows the latest recall as what an agent was last given, not your own test", async () => {
    const working = async () => (await read("/api/systems")).systems.find((s: { key: string }) => s.key === "working");
    expect(await working()).toMatchObject({ available: false, ids: [] });
    const { a, shared } = await seed();
    await runRecallTrace(root.forProject(shop), { query: "how do we deploy", scope: "all", limit: 6, origin: CLAUDE });
    await runRecallTrace(root.forProject(billing), { query: "my own test", scope: "all", limit: 6, origin: "ui" });
    const w = await working();
    expect(w).toMatchObject({ available: true, from: "recall", query: "how do we deploy" });
    expect([...w.ids].sort()).toEqual([a.id, shared.id].sort());
  });

  it("streams old events with the time they happened", async () => {
    const then = "2026-01-02T03:04:05.000Z";
    root.connection().prepare("INSERT INTO brain_events (session_id, kind, payload, recorded_at) VALUES ('s', 'recall.fired', '{\"query\":\"x\"}', ?)").run(then);
    const data = await new Promise<string>((resolve, reject) => {
      const req = get({ host: "127.0.0.1", port, path: "/api/stream?after=0" }, (res) => {
        let text = "";
        res.on("data", (c) => {
          text += c;
          const line = text.match(/^data: (\{.*"query".*\})$/m);
          if (line) {
            resolve(line[1]);
            req.destroy();
          }
        });
      });
      req.on("error", (e) => reject(e));
    });
    expect(JSON.parse(data)).toEqual({ query: "x", recordedAt: then });
  });
});

describe("where text goes", () => {
  it("names the service behind the address, not the protocol it speaks", () => {
    expect(providerName({ provider: "openai", apiUrl: "https://openrouter.ai/api/v1/chat/completions" })).toBe("openrouter");
    expect(providerName({ provider: "openai", apiUrl: "http://models.example:8080/v1" })).toBe("models.example");
    expect(providerName({ provider: "anthropic" })).toBe("anthropic");
    expect(providerName({ provider: "openai", apiUrl: "not a url" })).toBe("openai");
  });
});

describe("the clean-up switch", () => {
  it("stops the pass after start too, even when it is switched off while that pass is waiting", async () => {
    let on = true;
    scheduleFirstMaintenance(root, () => on, { delayMs: 30 });
    on = false;
    await new Promise((r) => setTimeout(r, 120));
    expect(await lastMaintenance(root)).toBeNull();
    scheduleFirstMaintenance(root, () => true, { delayMs: 1 });
    await expect.poll(() => lastMaintenance(root)).toMatchObject({ decayed: true });
  });
});
