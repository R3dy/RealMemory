/**
 * RealMemory as a service: settings, stable project identities, connection
 * tokens, onboarding output, and the MCP-over-HTTP workflow agents use
 * (get_context, report, recall, check_action) with its auth and scoping.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MemoryStore } from "../src/store";
import { agentKey, listAgents } from "../src/service/agents";
import { applySettingsPatch, defaultSettings, publicSettings } from "../src/service/settings";
import { createAccessToken, localToken, revokeAccessToken, verifyBearer } from "../src/service/auth";
import {
  attachLegacyMemories,
  createProject,
  detectFolder,
  getProject,
  legacyPathIds,
  normalizeGitRemote,
  upsertProfile,
  writeMarker,
} from "../src/service/projects";
import { BLOCK_BEGIN, BLOCK_END, mergeManagedBlock, writeInstructionFiles } from "../src/service/onboarding";
import { McpHttpService } from "../src/service/mcp-http";
import { createAgentTools, type AgentSession } from "../src/service/agent-tools";
import { getKnowledge, runConsolidation } from "../src/knowledge";
import { connects, fakeModel, MODEL } from "./helpers-knowledge";

let dir: string;
let prevHome: string | undefined;

beforeAll(() => {
  prevHome = process.env.REALMEMORY_HOME;
});
afterAll(() => {
  if (prevHome === undefined) delete process.env.REALMEMORY_HOME;
  else process.env.REALMEMORY_HOME = prevHome;
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "realmemory-service-"));
  process.env.REALMEMORY_HOME = join(dir, "home");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function openRoot(): Promise<MemoryStore> {
  const s = new MemoryStore({ storagePath: join(dir, "data.db"), embeddingModel: null, browseAllProjects: true, autoStartBrowser: false, summaryProvider: MODEL } as never);
  await s.init();
  return s;
}

function gitCheckout(path: string, remote: string): string {
  mkdirSync(join(path, ".git"), { recursive: true });
  writeFileSync(join(path, ".git", "config"), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);
  return path;
}

describe("settings", () => {
  it("never sends API keys to the browser and keeps a stored key when the field is left empty", () => {
    let s = applySettingsPatch(defaultSettings(), { processing: { provider: "anthropic", model: "claude-haiku-4-5", apiKey: "sk-secret-123456" } });
    const pub = JSON.stringify(publicSettings(s));
    expect(pub).not.toContain("sk-secret-123456");
    expect(pub).toContain("apiKeySet");
    s = applySettingsPatch(s, { processing: { model: "claude-sonnet-4-5", apiKey: "" } });
    expect(s.processing.apiKey).toBe("sk-secret-123456");
    s = applySettingsPatch(s, { processing: { clearApiKey: true } });
    expect(s.processing.apiKey).toBeFalsy();
  });

  it("rejects an invalid remote port", () => {
    expect(() => applySettingsPatch(defaultSettings(), { remote: { port: 70000 } })).toThrow();
  });
});

describe("project identity", () => {
  it("treats ssh, https and already-normalized remotes as the same repository", () => {
    const a = normalizeGitRemote("git@github.com:R3dy/RealMemory.git");
    expect(a).toBe("github.com/r3dy/realmemory");
    expect(normalizeGitRemote("https://github.com/R3dy/RealMemory")).toBe(a);
    expect(normalizeGitRemote(a!)).toBe(a);
    expect(normalizeGitRemote("file:///tmp/repo")).toBeNull();
  });

  it("finds the same project from a second checkout at another path through its git remote", async () => {
    const root = await openRoot();
    const db = root.connection();
    const first = gitCheckout(join(dir, "a", "app"), "https://github.com/Acme/App.git");
    const p = createProject(db, { name: "app", rootPath: first, gitRemote: detectFolder(db, first).gitRemote });
    const second = gitCheckout(join(dir, "elsewhere", "checkout"), "git@github.com:acme/app.git");
    const found = detectFolder(db, second);
    expect(found.project?.id).toBe(p.id);
    expect(found.matchedBy).toBe("git-remote");
    root.close();
  });

  it("prefers the committed marker over everything else", async () => {
    const root = await openRoot();
    const db = root.connection();
    const p = createProject(db, { name: "notes" });
    const folder = join(dir, "notes");
    mkdirSync(folder, { recursive: true });
    writeMarker(folder, { projectId: p.id, name: "notes", brainId: "brn_x", brainName: "x" });
    expect(detectFolder(db, folder).matchedBy).toBe("marker");
    root.close();
  });

  it("attaches memories the old plugin stored under a path hash, and later writes under that id land in the project", async () => {
    const folder = join(dir, "legacy");
    mkdirSync(folder, { recursive: true });
    const legacyId = legacyPathIds(folder)[0]!;
    const old = new MemoryStore({ storagePath: join(dir, "data.db"), projectId: legacyId, embeddingModel: null, autoStartBrowser: false });
    await old.init();
    const m = await old.store({ type: "codebase_fact", content: "The API uses port 8080 in development.", scope: "project" });
    old.close();

    const root = await openRoot();
    const db = root.connection();
    const det = detectFolder(db, folder);
    expect(det.legacyMemoryCount).toBe(1);
    const p = createProject(db, { name: "legacy", rootPath: folder });
    expect(attachLegacyMemories(db, det.legacyIds, p.id)).toBe(1);
    const row = db.prepare("SELECT project_id FROM memories WHERE id = ?").get(m.id) as { project_id: string };
    expect(row.project_id).toBe(p.id);
    root.close();

    const plugin = new MemoryStore({ storagePath: join(dir, "data.db"), projectId: legacyId, embeddingModel: null, autoStartBrowser: false });
    await plugin.init();
    const later = await plugin.store({ type: "lesson_learned", content: "Run migrations before seeding.", scope: "project" });
    plugin.close();
    const root2 = await openRoot();
    expect((root2.connection().prepare("SELECT project_id FROM memories WHERE id = ?").get(later.id) as { project_id: string }).project_id).toBe(p.id);
    root2.close();
  });
});

describe("connection tokens", () => {
  it("stores only a hash, limits to a project, and stops working once revoked", async () => {
    const root = await openRoot();
    const db = root.connection();
    const p = createProject(db, { name: "app" });
    const { token, info } = createAccessToken(db, { label: "laptop", projectId: p.id });
    expect(JSON.stringify(db.prepare("SELECT * FROM access_tokens").all())).not.toContain(token);
    const principal = verifyBearer(db, `Bearer ${token}`, false);
    expect(principal).toMatchObject({ kind: "token", projectId: p.id });
    expect(verifyBearer(db, `Bearer ${localToken()}`, false)).toBeNull();
    expect(verifyBearer(db, `Bearer ${localToken()}`, true)).toMatchObject({ kind: "local" });
    revokeAccessToken(db, info.id);
    expect(verifyBearer(db, `Bearer ${token}`, false)).toBeNull();
    root.close();
  });
});

describe("instruction files", () => {
  it("replaces only the managed block and keeps the rest of an existing file byte for byte", () => {
    const existing = "# House rules\n\nUse tabs.\n";
    const once = mergeManagedBlock(existing, "Brain: one");
    expect(once.startsWith(existing)).toBe(true);
    expect(once).toContain(`${BLOCK_BEGIN}\nBrain: one\n${BLOCK_END}`);
    const twice = mergeManagedBlock(once + "\nTrailing note.\n", "Brain: two");
    expect(twice.startsWith(existing)).toBe(true);
    expect(twice).toContain("Brain: two");
    expect(twice).not.toContain("Brain: one");
    expect(twice).toContain("Trailing note.");
  });

  it("writes the files, backs up the old one, and refuses other file names", async () => {
    const root = await openRoot();
    const folder = join(dir, "proj");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "AGENTS.md"), "# Mine\n");
    const p = createProject(root.connection(), { name: "proj", rootPath: folder });
    const brain = { brainId: "brn_test", brainName: "test brain" };
    const r = writeInstructionFiles(root, p.id, [{ name: "AGENTS.md", content: mergeManagedBlock("# Mine\n", "x") }], brain, null);
    expect(r.backups).toHaveLength(1);
    expect(readFileSync(join(folder, "AGENTS.md"), "utf8").startsWith("# Mine\n")).toBe(true);
    expect(JSON.parse(readFileSync(join(folder, ".realmemory", "project.json"), "utf8")).projectId).toBe(p.id);
    expect(() => writeInstructionFiles(root, p.id, [{ name: "../evil.sh", content: "x" }], brain, null)).toThrow();
    root.close();
  });
});

describe("MCP over HTTP", () => {
  let root: MemoryStore;
  let local: Server;
  let remote: Server;
  let localUrl: string;
  let remoteUrl: string;
  let appId: string;
  let otherId: string;

  async function listen(via: "local" | "remote", svc: McpHttpService): Promise<[Server, string]> {
    const server = createServer((req, res) => void svc.handle(req, res, via));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    return [server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`];
  }

  async function connect(url: string, token: string, name = "test-client"): Promise<Client> {
    const c = new Client({ name, version: "1.0.0" });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    return c;
  }

  const text = (r: unknown) => (r as { content: Array<{ text: string }> }).content.map((x) => x.text).join("\n");

  beforeEach(async () => {
    root = await openRoot();
    const db = root.connection();
    appId = createProject(db, { name: "app" }).id;
    otherId = createProject(db, { name: "other" }).id;
    upsertProfile(db, appId, { slug: "maintainer", name: "Maintainer", role: "You maintain app.", principles: [], preferences: ["Lead with the result."] });
    const svc = new McpHttpService(root);
    [local, localUrl] = await listen("local", svc);
    [remote, remoteUrl] = await listen("remote", svc);
  });
  afterEach(async () => {
    for (const srv of [local, remote]) {
      srv.closeAllConnections();
      await new Promise((r) => srv.close(r));
    }
    root.close();
  });

  it("lets one agent report a lesson that a fresh agent elsewhere retrieves, scoped to the project", async () => {
    const a = await connect(`${localUrl}/mcp/${appId}?profile=maintainer`, localToken(), "claude-code");
    expect(a.getInstructions()).toContain("get_context");
    const rep = text(await a.callTool({ name: "report", arguments: { kind: "lesson", content: "Stop the dev server before running the browser tests; they need port 9333.", command: "npm test" } }));
    expect(rep).toMatch(/Recorded lesson/);
    const warn = text(await a.callTool({ name: "check_action", arguments: { action: "run the test suite", command: "npm test" } }));
    expect(warn).toMatch(/WARN|warn/);
    await a.close();

    const { token } = createAccessToken(root.connection(), { label: "machine B", projectId: appId });
    const b = await connect(`${remoteUrl}/mcp/${appId}?profile=maintainer`, token, "codex");
    const ctx = text(await b.callTool({ name: "get_context", arguments: { task: "run the browser tests" } }));
    expect(ctx).toContain("port 9333");
    expect(ctx).toContain("Lead with the result.");
    await b.callTool({ name: "report", arguments: { kind: "decision", content: "Browser tests run on port 9444 in CI." } });
    await b.close();

    const o = await connect(`${localUrl}/mcp/${otherId}`, localToken());
    const other = text(await o.callTool({ name: "recall", arguments: { query: "browser tests port" } }));
    expect(other).not.toContain("9333");
    await o.close();
  });

  it("gives an unplugged agent nothing and saves nothing from it, in open and new sessions, until it is plugged in again", async () => {
    let unplugged: string[] = [];
    const svc = new McpHttpService(root, { unplugged: () => unplugged });
    const [server, url] = await listen("local", svc);
    const a = await connect(`${url}/mcp/${appId}`, localToken(), "claude-code");
    const other = await connect(`${url}/mcp/${appId}`, localToken(), "codex");
    const report = (c: Client, content: string) => c.callTool({ name: "report", arguments: { kind: "discovery", content } });
    await report(a, "The release branch is called stable.");
    const count = () => (root.connection().prepare("SELECT COUNT(*) AS c FROM memories").get() as { c: number }).c;
    const before = count();

    unplugged = [agentKey("claude-code 1.0.0")];
    const again = await connect(`${url}/mcp/${appId}`, localToken(), "claude-code");
    for (const c of [a, again]) {
      const got = await c.callTool({ name: "recall", arguments: { query: "release branch" } });
      expect(got.isError).toBe(true);
      expect(text(got)).toContain("unplugged");
      expect(text(got)).not.toContain("stable");
      await report(c, "The nightly build runs at two in the morning.");
    }
    expect(count()).toBe(before);
    expect(text(await other.callTool({ name: "recall", arguments: { query: "release branch" } }))).toContain("stable");
    expect(listAgents(root.connection(), svc.openByAgent(), unplugged).map((x) => [x.key, x.open, x.calls, x.unplugged]).sort()).toEqual([
      ["claude-code", 2, 1, true],
      ["codex", 1, 1, false],
    ]);

    unplugged = [];
    expect(text(await a.callTool({ name: "recall", arguments: { query: "release branch" } }))).toContain("stable");
    for (const c of [a, again, other]) await c.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  it("counts every session of an agent, whatever its version, and knows when each began", () => {
    const db = root.connection();
    const add = db.prepare("INSERT INTO agent_sessions (id, client, project_id, via, started_at, last_seen_at, calls) VALUES (?, ?, NULL, 'local', ?, ?, 1)");
    const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 3_600_000).toISOString();
    for (let n = 0; n < 120; n++) add.run(`many-${n}`, `many-agent ${n % 3}.${n}.0`, at(n), at(n));
    const many = listAgents(db, new Map(), []).filter((x) => x.key.startsWith("many-agent"));
    expect(many).toHaveLength(1);
    expect(many[0]).toMatchObject({ sessions: 120, calls: 120, firstSeen: at(0), lastSeen: at(119) });
    expect(new Set(many[0].starts)).toEqual(new Set(Array.from({ length: 120 }, (_, n) => Date.parse(at(n)) / 1000)));
    db.prepare("DELETE FROM agent_sessions WHERE id LIKE 'many-%'").run();
  });

  it("refuses the local token remotely, a token for another project, and browser origins", async () => {
    const { token } = createAccessToken(root.connection(), { label: "B", projectId: appId });
    await expect(connect(`${remoteUrl}/mcp/${appId}`, localToken())).rejects.toThrow();
    await expect(connect(`${remoteUrl}/mcp/${otherId}`, token)).rejects.toThrow();
    const res = await fetch(`${localUrl}/mcp/${appId}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${localToken()}`, Origin: "https://evil.example", "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "0" } } }),
    });
    expect(res.status).toBe(403);
  });

  describe("in a folder that is not a project", () => {
    const ids = (out: string) => [...out.matchAll(/\[([0-9A-Z]{26})\]/g)].map((m) => m[1]);
    const HOW = "Projects > Add a project";

    it("answers from the memories that apply everywhere, and only those", async () => {
      const add = (store: MemoryStore, content: string, type: "user_preference" | "lesson_learned" | "task_pattern", scope: "project" | "global") => store.store({ content, type, scope });
      const wish = await add(root, "Ask before a deploy on a Friday.", "user_preference", "global");
      const lesson = await add(root, "A deploy without a backup cost a day.", "lesson_learned", "global");
      const way = await add(root, "To deploy: back up, deploy, look at the page.", "task_pattern", "global");
      const app = await add(root.forProject(appId), "The app deploys from the release branch.", "lesson_learned", "project");
      // Marked as a project's, but nobody knows which. That is not "everywhere".
      const stray = await add(root.forProject(null), "Deploy the shop from the old server.", "lesson_learned", "project");
      const strayWish = await add(root.forProject(null), "Never deploy the shop before noon.", "user_preference", "project");
      for (const m of [app, stray]) await root.relate(m.id, lesson.id, "extends");

      const c = await connect(`${localUrl}/mcp?path=${encodeURIComponent(join(dir, "not-added"))}`, localToken());
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean };
        return { error: r.isError === true, out: text(r) };
      };
      for (const [name, args] of [
        ["get_context", { task: "deploy the shop" }],
        ["get_context", {}],
        ["recall", { query: "deploy the shop" }],
        ["check_action", { action: "deploy the shop", command: "deploy shop" }],
        ["search", {}],
      ] as const) {
        const { error, out } = await call(name, args);
        expect(error, name).toBe(false);
        expect(ids(out).length, name).toBeGreaterThan(0);
        for (const id of ids(out)) expect([wish.id, lesson.id, way.id], name).toContain(id);
        if (name !== "search") expect(out, name).toContain(HOW);
      }
      expect((await call("get_context", { task: "deploy the shop" })).out).toContain("3 active memories apply everywhere");
      expect((await call("get_memory", { id: lesson.id })).out).toContain("cost a day");
      for (const m of [app, stray, strayWish]) expect((await call("get_memory", { id: m.id })).error).toBe(true);
      // A session row and a delivery are kept for these too.
      expect(root.connection().prepare("SELECT COUNT(*) AS c FROM deliveries WHERE project_id IS NULL").get()).toEqual({ c: 7 });
      await c.close();

      // Nothing changes for a project: it still gets its own and the unplaced ones.
      const inApp = await connect(`${localUrl}/mcp/${appId}`, localToken());
      const there = ids(text(await inApp.callTool({ name: "search", arguments: {} })));
      expect(there.sort()).toEqual([wish.id, lesson.id, way.id, app.id, stray.id, strayWish.id].sort());
      await inApp.close();
    });

    it("says how to get a memory of its own when there is nothing yet, and when an agent tries to save", async () => {
      const c = await connect(`${localUrl}/mcp?path=${encodeURIComponent(join(dir, "not-added"))}`, localToken());
      for (const [name, args] of [["get_context", { task: "x y" }], ["recall", { query: "anything" }], ["check_action", { action: "anything" }]] as const) {
        const r = (await c.callTool({ name, arguments: args })) as { isError?: boolean };
        expect(r.isError, name).toBeUndefined();
        expect(text(r)).toContain(HOW);
        expect(text(r)).not.toContain("report it");
      }
      const saved = (await c.callTool({ name: "report", arguments: { kind: "lesson", content: "The shop needs a restart after a deploy." } })) as { isError?: boolean };
      expect(saved.isError).toBe(true);
      expect(text(saved)).toContain(HOW);
      expect(root.connection().prepare("SELECT COUNT(*) AS c FROM memories").get()).toEqual({ c: 0 });
      await c.callTool({ name: "select_project", arguments: { project: "app" } });
      expect(text(await c.callTool({ name: "report", arguments: { kind: "lesson", content: "The shop needs a restart after a deploy." } }))).toContain("Recorded");
      await c.close();
    });

    it("gives a token limited to one project nothing outside it", async () => {
      await root.store({ content: "Ask before a deploy on a Friday.", type: "user_preference", scope: "global" });
      const tools = createAgentTools(root);
      const session = { id: "s", via: "remote", principal: { kind: "token", tokenId: "t", label: "B", projectId: appId, profileSlug: null }, projectId: null, profileSlug: null, client: "x" } as unknown as AgentSession;
      for (const name of ["get_context", "recall", "check_action", "search"]) {
        await expect(tools.find((t) => t.name === name)!.handler({ query: "deploy", action: "deploy" }, session), name).rejects.toThrow(/project/);
      }
    });
  });

  it("puts the note that fits first in check_action, however often others were used", async () => {
    const store = root.forProject(appId);
    const add = (content: string, category?: string) => store.store({ content, type: "lesson_learned", scope: "project", category });
    const fits = await add("Restart the search worker after a schema change, or search answers with old rows.");
    const used = [await add("The nightly export needs the worker machine awake."), await add("Ask before a change to the invoice layout."), await add("Search the archive folder first.")];
    const own = await add("`worker restart` after a schema change fails.", "learned");
    const weigh = root.connection().prepare("UPDATE memories SET weight = ? WHERE id = ?");
    for (const m of used) weigh.run(1, m.id);
    weigh.run(0.1, fits.id);
    const a = await connect(`${localUrl}/mcp/${appId}`, localToken());
    const out = text(await a.callTool({ name: "check_action", arguments: { action: "restart the search worker after the schema change", command: "worker restart search" } }));
    const ids = [...out.matchAll(/\[([0-9A-Z]{26})\]/g)].map((m) => m[1]);
    expect(ids[0]).toBe(fits.id);
    expect(ids.length).toBeLessThanOrEqual(2);
    // The brain matches its own lessons exactly; they are no hint.
    expect(ids).not.toContain(own.id);
    await a.close();
  });

  it("reads a memory without its embedding", async () => {
    const m = await root.forProject(appId).store({ type: "codebase_fact", content: "The API listens on port 8080.", scope: "project" });
    root.connection().prepare("UPDATE memories SET embedding = ? WHERE id = ?").run(Buffer.from(new Float32Array([0.5, 0.25]).buffer), m.id);
    const c = await connect(`${localUrl}/mcp/${appId}`, localToken());
    const out = text(await c.callTool({ name: "get_memory", arguments: { id: m.id } }));
    expect(out).toContain("port 8080");
    expect(out).not.toContain("embedding");
    await c.close();
  });

  it("records corrections as superseding the old memory", async () => {
    const c = await connect(`${localUrl}/mcp/${appId}`, localToken());
    const first = text(await c.callTool({ name: "report", arguments: { kind: "discovery", content: "The app deploys from the release branch." } }));
    const oldId = /\[([0-9A-Z]{26})\]/.exec(first)![1];
    await c.callTool({ name: "report", arguments: { kind: "correction", content: "The app deploys from main, not the release branch.", supersedes: oldId } });
    const links = root.connection().prepare("SELECT type FROM relationships WHERE target_id = ?").all(oldId) as Array<{ type: string }>;
    expect(links.map((l) => l.type)).toContain("contradicts");
    await c.close();
    expect(getProject(root.connection(), appId)).not.toBeNull();
  });

  describe("which session was shown what", () => {
    type Row = { tool: string; session_id: string; run: string | null; call_id: string | null; project_id: string; profile_slug: string | null; client: string; trace_id: string | null; memories: string };
    const rows = () => root.connection().prepare("SELECT * FROM deliveries ORDER BY rowid").all() as Row[];
    const given = (r: Row) => Object.values(JSON.parse(r.memories) as Record<string, string[]>).flat();
    /** The ids an agent reads as the head of a memory, not ones quoted inside a text. */
    const printed = (answer: string) => [...answer.matchAll(/^(?:- |\s+- linked \([^)]*\): |(?:WARN|BLOCK): )\[(\w{26})\]/gm)].map((m) => m[1]);

    it("records exactly the memories each answer held, for the session and call that got them", async () => {
      const a = await connect(`${localUrl}/mcp/${appId}?profile=maintainer&run=run-aaaaaaaa`, localToken(), "claude-code");
      let n = 0;
      const ask = async (name: string, args: Record<string, unknown>) => text(await a.callTool({ name, arguments: args, _meta: { "claudecode/toolUseId": `toolu_${++n}` } }));
      const said = async (kind: string, content: string, more = {}) => /\[(\w{26})\]/.exec(await ask("report", { kind, content, ...more }))![1];

      const wish = await said("preference", "Keep answers about parcels short.");
      const wrong = await said("discovery", "Parcels are weighed in pounds.");
      const fix = await said("correction", "Parcels are weighed in grams.", { supersedes: wrong });
      const way = await said("procedure", "To release parcels, tag the commit and run the release script.");
      const stop = await said("lesson", "Never drop the parcels table by hand.", { command: "drop table", severity: "safety" });
      for (let i = 0; i < 12; i++) await said("discovery", `Parcel depot number ${i} opens at ${i + 6} in the morning.`);
      const state = await said("checkpoint", "Parcel import works; labels are next.");
      // A report shows memories only when it asks about the ones close to what it corrected.
      expect(rows().map((r) => [r.tool, r.call_id, JSON.parse(r.memories)])).toEqual([["report", "toolu_3", { nearest: [wish] }]]);
      root.connection().exec("DELETE FROM deliveries");

      const answers = [
        ["get_context", await ask("get_context", { task: "parcel depot opening", limit: 3 })],
        ["get_context", await ask("get_context", {})],
        ["recall", await ask("recall", { query: "how are parcels weighed" })],
        ["check_action", await ask("check_action", { action: "clean up parcels", command: "drop table parcels" })],
        ["search", await ask("search", { types: ["codebase_fact"], limit: 4 })],
      ] as const;
      const got = rows();
      expect(got.map((r) => r.tool)).toEqual(answers.map(([tool]) => tool));
      answers.forEach(([, answer], i) => {
        expect(printed(answer).length).toBeGreaterThan(0);
        expect([...given(got[i])].sort()).toEqual(printed(answer).sort());
      });

      const context = JSON.parse(got[0].memories);
      expect(context).toMatchObject({ preferences: [wish], ways: [way], recent: expect.arrayContaining([state]), corrections: expect.arrayContaining([fix, stop]) });
      expect(context.relevant).toHaveLength(3);
      // the saved recall behind it ranked more than the agent was shown
      const trace = root.connection().prepare("SELECT selected FROM recall_traces WHERE id = ?").get(got[0].trace_id) as { selected: string };
      expect(JSON.parse(trace.selected).length).toBeGreaterThan(3);
      expect(JSON.parse(got[3].memories).warned).toEqual([stop]);

      await ask("get_memory", { id: state });
      const last = rows().at(-1)!;
      expect(JSON.parse(last.memories)).toEqual({ opened: [state] });
      const session = root.connection().prepare("SELECT id FROM agent_sessions").get() as { id: string };
      expect(last).toMatchObject({ session_id: session.id, run: "run-aaaaaaaa", call_id: `toolu_${n}`, project_id: appId, profile_slug: "maintainer", client: "claude-code 1.0.0", trace_id: null });
      await a.close();
    });

    it("records an answer that held nothing, and no row for a call that failed", async () => {
      const c = await connect(`${localUrl}/mcp/${otherId}`, localToken());
      await c.callTool({ name: "recall", arguments: { query: "anything at all" } });
      await c.callTool({ name: "get_memory", arguments: { id: "01AAAAAAAAAAAAAAAAAAAAAAAA" } });
      expect(rows().map((r) => [r.tool, r.memories, r.call_id])).toEqual([["recall", "{}", null]]);
      await c.close();
    });

    it("still answers the agent when the record can't be written", async () => {
      const c = await connect(`${localUrl}/mcp/${appId}`, localToken());
      await c.callTool({ name: "report", arguments: { kind: "discovery", content: "Parcels are weighed in grams." } });
      root.connection().exec("DROP TABLE deliveries");
      const r = await c.callTool({ name: "recall", arguments: { query: "parcels weighed" } });
      expect(r.isError).toBeFalsy();
      expect(text(r)).toContain("grams");
      await c.close();
    });
  });

  describe("knowledge", () => {
    const SAID = "Rebuild the search index after every import.";
    const open: Client[] = [];
    const agent = async (run?: string) => {
      const c = await connect(`${localUrl}/mcp/${appId}${run ? `?run=${run}` : ""}`, localToken());
      open.push(c);
      return async (name: string, args: Record<string, unknown>) => text(await c.callTool({ name, arguments: args }));
    };
    afterEach(async () => {
      for (const c of open.splice(0)) await c.close();
    });
    const KNOWN = "An import leaves the search index as it was. That is why new products cannot be found, and sold ones can. Rebuilding the index after the import ends both.";
    /** Worked out from one session only, so it is still a hunch. */
    const hunch = async (run: string) => {
      const say = await agent(run);
      await say("report", { kind: "lesson", content: SAID });
      await say("report", { kind: "discovery", content: SAID });
      const ids = (root.connection().prepare("SELECT id FROM memories").all() as Array<{ id: string }>).map((x) => x.id);
      const model = fakeModel((_ids, p) => connects(p, undefined, { knowledge: KNOWN }));
      return (await runConsolidation(root.forProject(appId), { ids }).finally(model.restore)).knowledge[0];
    };

    it("gives agents what it knows once, as soon as a second session is behind it, and lets them use it by its code", async () => {
      const k = await hunch("run-aaaaaaaa");
      expect(k.status).toBe("candidate");
      const other = await agent("run-bbbbbbbb");
      expect(await other("get_context", {})).not.toContain("knowledge K-");
      expect(await other("report", { kind: "lesson", content: SAID })).toContain(`Enough separate sessions are now behind ${k.code}`);

      const context = await other("get_context", { task: "import a catalogue and rebuild the search index" });
      expect(context).toContain("## Knowledge");
      expect(context.split(KNOWN).length - 1).toBe(1);
      expect(context.split(`knowledge ${k.code}`).length - 1).toBe(1);
      expect(context.split(k.memoryId ?? getKnowledge(root.connection(), k.id)!.memoryId!).length - 1).toBe(1);
      expect(context).toContain(`, knowledge ${k.code}, from 2 sessions)`);
      expect(await other("recall", { query: "rebuild search index", types: ["task_pattern"] })).toContain(`knowledge ${k.code}`);
      expect(JSON.parse(await other("get_memory", { id: k.code })).memory.type).toBe("task_pattern");

      // correcting the rule by its code takes it away from the next agent
      expect(await other("report", { kind: "correction", content: "The import rebuilds the search index by itself.", supersedes: k.code })).toContain("linked it as contradicted");
      expect(await (await agent("run-cccccccc"))("get_context", {})).not.toContain("knowledge K-");
      expect(getKnowledge(root.connection(), k.id)?.status).toBe("needs_review");
    });

    it("counts an agent that had to reconnect as one session", async () => {
      const k = await hunch("run-aaaaaaaa");
      const back = await agent("run-aaaaaaaa");
      await back("report", { kind: "lesson", content: SAID });
      await back("reinforce", { id: k.evidence.find((e) => e.shows)!.memoryId });
      expect(getKnowledge(root.connection(), k.id)?.status).toBe("candidate");
    });
  });
});
