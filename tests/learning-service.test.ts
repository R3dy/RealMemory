/**
 * The brain inside the service: it follows session logs, keeps what it learned
 * as memories, warns through check_action, asks the agent that was there, and
 * lets go of what a person archives. All logs here are invented.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { archiveMemory, listEvents, readAnyMemory, restoreMemory, storeMemory } from "../src/lifecycle";
import { getKnowledge, runConsolidation, sessionsBehind } from "../src/knowledge";
import { fakeModel, MODEL } from "./helpers-knowledge";
import { localToken } from "../src/service/auth";
import { LearningService } from "../src/service/learning";
import { McpHttpService } from "../src/service/mcp-http";
import { createProject } from "../src/service/projects";
import { applySettingsPatch, defaultSettings } from "../src/service/settings";
import { SessionLogs } from "../src/service/session-logs";
import { MemoryStore } from "../src/store";

const NO_FIELD = 'Unknown JSON field: "shipDate"\nAvailable fields:\n  id\n  shippedAt';
const NO_HOST = "ssh: connect to host depot.test port 22: Connection refused";

let dir: string;
let shop: string;
let root: MemoryStore;
let brain: LearningService;
let clock: number;
let shopId: string;
let before: string | undefined;

beforeEach(async () => {
  before = process.env.REALMEMORY_HOME;
  dir = mkdtempSync(join(tmpdir(), "realmemory-learning-"));
  process.env.REALMEMORY_HOME = join(dir, "home");
  shop = join(dir, "shop");
  mkdirSync(join(shop, ".git"), { recursive: true });
  writeFileSync(join(shop, ".git", "config"), '[remote "origin"]\n\turl = https://example.test/acme/shop.git\n');
  root = new MemoryStore({ storagePath: join(dir, "data.db"), embeddingModel: null, browseAllProjects: true, autoStartBrowser: false, summaryProvider: MODEL } as never);
  await root.init();
  shopId = createProject(root.connection(), { name: "shop", rootPath: shop, gitRemote: "example.test/acme/shop" }).id;
  clock = Date.parse("2026-03-02T09:00:00Z");
  mkdirSync(join(dir, "logs", "shop"), { recursive: true });
});
afterEach(async () => {
  await brain?.stop();
  await root.close();
  rmSync(dir, { recursive: true, force: true });
  if (before === undefined) delete process.env.REALMEMORY_HOME;
  else process.env.REALMEMORY_HOME = before;
});

const logOf = (session: string) => join(dir, "logs", "shop", `${session}.jsonl`);
let serial = 0;
const at = () => new Date((clock += 1000)).toISOString();
/** A subagent writes the session id of the conversation it works for, and its own beside it. */
const line = (session: string, block: object, folder = shop, agentId?: string) => `${JSON.stringify({ sessionId: session, agentId, cwd: folder, timestamp: at(), message: { content: [block] } })}\n`;
const ran = (session: string, command: string, error = "", folder = shop, agentId?: string) => {
  const id = `t${++serial}`;
  appendFileSync(logOf(session), line(session, { type: "tool_use", id, name: "Bash", input: { command } }, folder, agentId));
  appendFileSync(logOf(session), line(session, { type: "tool_result", tool_use_id: id, content: error ? `Exit code 1\n${error}` : "done", is_error: !!error }, folder, agentId));
};
const everyday = (session: string) => {
  for (const c of ["acme order view 1 --json id", "acme order list", "git status", "node build.js", "npm test"]) ran(session, c);
};
const wake = async () => {
  brain = new LearningService(root, { logsDir: join(dir, "logs"), journalDir: join(dir, "experience"), now: () => clock });
  brain.start();
  await brain.poll();
  return brain;
};
const learned = () => root.connection().prepare("SELECT id, content, status, project_id AS project FROM memories WHERE category = 'learned'").all() as { id: string; content: string; status: string; project: string | null }[];

describe("following session logs", () => {
  it("reads only what is new, waits for the end of a line and notices a replaced file", async () => {
    const file = logOf("a");
    const seen: string[] = [];
    const logs = new SessionLogs(join(dir, "logs"));
    writeFileSync(file, "one\ntwo\nthr");
    await logs.read((l) => seen.push(l));
    expect(seen).toEqual(["one", "two"]);
    appendFileSync(file, "ee ✓\n");
    const again = new SessionLogs(join(dir, "logs"), JSON.parse(JSON.stringify(logs.offsets)));
    await again.read((l) => seen.push(l));
    expect(seen).toEqual(["one", "two", "three ✓"]);
    writeFileSync(file, "new\n");
    await again.read((l) => seen.push(l));
    expect(seen.pop()).toBe("new");
    expect(await again.read(() => undefined)).toBe(false);
  });

  it("is off until the user turns it on", () => {
    expect(defaultSettings().learning.readSessionLogs).toBe(false);
    expect(applySettingsPatch(defaultSettings(), { learning: { readSessionLogs: true } }).learning.readSessionLogs).toBe(true);
  });
});

describe("the brain in the service", () => {
  it("turns failures nobody reported into a memory of that project", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
      ran(s, "acme order view 1 --json shippedAt");
    }
    await wake();
    const [m] = learned();
    expect(m.content).toContain("shipDate");
    expect(m.content).not.toMatch(/Seen \d+ times/);
    expect(m.project).toBe(shopId);
    const [l] = brain.status().lessons;
    expect(l).toMatchObject({ memoryId: m.id, sessions: 2, times: 2, project: { id: shopId, name: "shop" } });
    expect(l.evidence[0]).toMatchObject({ command: "acme order view 1 --json shipDate", project: "shop" });

    // knowledge made from it knows who made the mistake
    expect([...sessionsBehind(root.connection(), m.id)].sort()).toEqual(["a", "b"]);
    // also when the lesson was stored by a version that did not keep that
    await brain.stop();
    root.connection().prepare("UPDATE memories SET metadata = json_remove(metadata, '$.seenIn') WHERE id = ?").run(m.id);
    await wake();
    expect([...sessionsBehind(root.connection(), m.id)].sort()).toEqual(["a", "b"]);
  });

  it("learns from a session that is still running and counts how it does from then on", async () => {
    everyday("a");
    ran("a", "acme order view 1 --json shipDate", NO_FIELD);
    await wake();
    expect(learned()).toEqual([]);
    everyday("b");
    ran("b", "acme order view 1 --json shipDate", NO_FIELD);
    await brain.poll();
    expect(learned()).toHaveLength(1);
    expect(brain.status().live).toMatchObject({ mistakes: 1, repeats: 1, caught: 0 });
    ran("c", "acme order view 2 --json shipDate", NO_FIELD);
    await brain.poll();
    expect(brain.status().live).toMatchObject({ mistakes: 2, repeats: 2, caught: 1, right: 1, wrong: 0 });
    const kinds = (await root.getBrainEvents(0, 50)).map((e) => e.kind);
    expect(kinds).toContain("predict.resolved");
    expect(kinds).toContain("encode.stored");
  });

  it("knows the same after a restart, without storing anything twice", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
    }
    await wake();
    ran("c", "acme order view 3 --json shipDate", NO_FIELD);
    await brain.poll();
    const was = brain.status();
    const memories = learned();
    await brain.stop();
    ran("d", "acme order view 4 --json shipDate", NO_FIELD);
    await wake();
    expect(learned().map((m) => m.id)).toEqual(memories.map((m) => m.id));
    expect(brain.status().actionsKept).toBe(was.actionsKept + 1);
    expect(brain.status().live).toMatchObject({ repeats: 2, caught: 2 });
  });

  it("does not come back with a lesson somebody archived", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
    }
    await wake();
    archiveMemory(root, learned()[0].id, "We renamed the field");
    ran("c", "acme order view 1 --json shipDate", NO_FIELD);
    await brain.poll();
    await brain.stop();
    ran("d", "acme order view 1 --json shipDate", NO_FIELD);
    await wake();
    expect(learned().map((m) => m.status)).toEqual(["archived"]);
    expect(brain.status().lessons).toEqual([]);
  });

  it("archives a memory it would not make again, unless its failures are too old to check or somebody restored it", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
    }
    await wake();
    await brain.stop();
    // What an earlier version of the brain made of the same actions.
    const make = (content: string, learnedFrom: string[]) =>
      storeMemory(root.forProject(shopId), { content, type: "lesson_learned", scope: "project", category: "learned", metadata: { learnedBy: "brain", learnedFrom } }, "noticed in 2 sessions", "brain");
    const kept = readFileSync(join(dir, "experience", "2026-03.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.t === "action" && e.action.command === "npm test").map((e) => e.action.id as string);
    expect(kept).toHaveLength(2);
    const wrong = await make("`npm test` fails in the warehouse. What works: set WAREHOUSE.", kept);
    const old = await make("`depot sync` fails without a badge number.", ["gone1", "gone2"]);
    const wanted = await make("`git status` is slow on the shared drive.", kept);
    archiveMemory(root, wanted.id, "Not sure");
    restoreMemory(root, wanted.id, "It is true");
    await wake();
    const status = Object.fromEntries(learned().map((m) => [m.id, m.status]));
    expect(status).toMatchObject({ [wrong.id]: "archived", [old.id]: "active", [wanted.id]: "active" });
    expect(learned().find((m) => m.content.includes("shipDate"))?.status).toBe("active");
    expect(listEvents(root.connection(), wrong.id)[0]).toMatchObject({ action: "archive", actor: "brain" });
  });

  it("withdraws a memory while it is not sure of it, and brings it back when it is", async () => {
    everyday("a");
    ran("a", "acme order view 1 --json shipDate", NO_FIELD);
    await wake();
    await brain.stop();
    const id = readFileSync(join(dir, "experience", "2026-03.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.action?.command.includes("shipDate")).action.id;
    const early = await storeMemory(root.forProject(shopId), { content: "`acme order view` fails. What works: set WAREHOUSE.", type: "lesson_learned", scope: "project", category: "learned", metadata: { learnedBy: "brain", learnedFrom: [id] } }, "noticed in 2 sessions", "brain");
    await wake();
    expect(learned()).toMatchObject([{ id: early.id, status: "archived" }]);
    everyday("b");
    ran("b", "acme order view 1 --json shipDate", NO_FIELD);
    await brain.poll();
    expect(learned()).toMatchObject([{ id: early.id, status: "active", content: expect.stringContaining("shipDate") }]);
    expect(learned()[0].content).not.toContain("WAREHOUSE");
  });

  it("forgets a lesson when told to, also one that has no memory", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
      ran(s, "cat /home/sam/handbook/plan.md", "cat: /home/sam/handbook/plan.md: No such file or directory");
    }
    await wake();
    const [field, file] = ["shipDate", "plan.md"].map((x) => brain.status().lessons.find((l) => l.text.includes(x))!);
    expect(file.memoryId).toBeNull();
    // After a restart the same id can be another lesson.
    expect(await brain.forget(field.id, file.text)).toBe(false);
    expect(await brain.forget(field.id, field.text)).toBe(true);
    expect(await brain.forget(file.id, file.text)).toBe(true);
    expect(learned().map((m) => m.status)).toEqual(["archived"]);
    ran("c", "acme order view 1 --json shipDate", NO_FIELD);
    await brain.poll();
    await brain.stop();
    await wake();
    expect(brain.status().lessons).toEqual([]);
    expect(learned().map((m) => m.status)).toEqual(["archived"]);
  });

  it("keeps secrets out of everything it stores, in files only the owner can read", async () => {
    const SECRET = "hunter2hunter2";
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, `SHOP_TOKEN=${SECRET} acme order view 1 --json shipDate`, `${NO_FIELD}\npassword=${SECRET}`);
    }
    await wake();
    expect(learned()).toHaveLength(1);
    const kept = readdirSync(join(dir, "experience")).map((f) => join(dir, "experience", f));
    for (const f of kept) {
      expect(readFileSync(f, "utf8")).not.toContain(SECRET);
      if (process.platform !== "win32") expect(statSync(f).mode & 0o077).toBe(0);
    }
    expect(JSON.stringify([learned(), brain.status()])).not.toContain(SECRET);
  });

  it("deletes what it kept when asked and does not read it again", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
    }
    await wake();
    await brain.erase();
    await brain.poll();
    expect(brain.status()).toMatchObject({ state: "watching", actionsKept: 0, lessons: [] });
    expect(readdirSync(join(dir, "experience"))).toEqual(["state.json"]);
    expect(learned().map((m) => m.status)).toEqual(["active"]);
  });

  it("keeps no memory that only says something is missing, until somebody finds it", async () => {
    const GONE = "cat: /home/sam/handbook/plan.md: No such file or directory";
    for (const s of ["a", "b"]) ran(s, "cat /home/sam/handbook/plan.md", GONE);
    await wake();
    expect(brain.status().lessons[0].text).toContain("is not there");
    expect(learned()).toEqual([]);
    ran("c", "cat /home/sam/handbook/plan.md", GONE);
    ran("c", "cat /home/sam/handbook/archive/plan.md");
    await brain.poll();
    expect(learned().map((m) => m.content)).toEqual([expect.stringContaining("found it at `~/handbook/archive/plan.md`")]);
  });

  it("keeps a lesson about an unknown folder out of the memories", async () => {
    const drop = join(dir, "drop");
    mkdirSync(drop);
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD, drop);
    }
    await wake();
    expect(learned()).toEqual([]);
    expect(brain.status().lessons[0]).toMatchObject({ memoryId: null, project: { id: null, name: "drop" } });
  });
});

describe("the brain and connected agents", () => {
  let server: Server;
  let url: string;
  const text = (r: unknown) => (r as { content: { text: string }[] }).content.map((x) => x.text).join("\n");
  const connect = async (name = "claude-code", where = `/${shopId}?path=${encodeURIComponent(shop)}`) => {
    const c = new Client({ name, version: "1.0.0" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp${where}`), { requestInit: { headers: { Authorization: `Bearer ${localToken()}` } } }));
    return c;
  };
  const serve = async () => {
    const svc = new McpHttpService(root, { learning: await wake() });
    server = createServer((req, res) => void svc.handle(req, res, "local"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  /** An agent calls one of our tools. Claude Code logs the call only when it is over. */
  const use = async (c: Client, session: string, name: string, input: Record<string, unknown>) => {
    const id = `t${++serial}`;
    const out = text(await c.callTool({ name, arguments: input, _meta: { "claudecode/toolUseId": id } }));
    appendFileSync(logOf(session), line(session, { type: "tool_use", id, name: `mcp__realmemory__${name}`, input }));
    appendFileSync(logOf(session), line(session, { type: "tool_result", tool_use_id: id, content: "ok" }));
    return out;
  };
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  it("warns through check_action and lists the mistake in get_context", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
    }
    await serve();
    const c = await connect("codex");
    const input = { action: "look up when an order shipped", command: "acme order view 9 --json shipDate" };
    expect(text(await c.callTool({ name: "check_action", arguments: input }))).toMatch(/^WARN, learned from earlier failures: .*shipDate/);
    expect(text(await c.callTool({ name: "check_action", arguments: { action: "list orders", command: "acme order list" } }))).not.toContain("WARN");
    expect(text(await c.callTool({ name: "get_context", arguments: {} }))).toContain("## Mistakes earlier sessions kept making");
    expect(brain.status().live.told).toBe(1);
    await c.close();
  });

  it("warns outside a project of what goes wrong everywhere, not of what only goes wrong in another project", async () => {
    const depot = join(dir, "depot");
    mkdirSync(join(depot, ".git"), { recursive: true });
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
      ran(s, "tidy --fast src", "tidy: unknown option --fast", s === "a" ? shop : depot);
      ran(s, "tidy src", "", s === "a" ? shop : depot);
    }
    await serve();
    expect(learned().map((m) => m.project).sort()).toEqual([shopId, null].sort());
    const drop = join(dir, "drop");
    mkdirSync(drop);
    const c = await connect("codex", `?path=${encodeURIComponent(drop)}`);
    expect(text(await c.callTool({ name: "check_action", arguments: { action: "tidy up", command: "tidy --fast lib" } }))).toMatch(/^WARN, learned from earlier failures: .*`fast`/);
    const shops = text(await c.callTool({ name: "check_action", arguments: { action: "look up when an order shipped", command: "acme order view 9 --json shipDate" } }));
    expect(shops).toMatch(/^ALLOW/);
    expect(shops).not.toContain("shipDate");
    const context = text(await c.callTool({ name: "get_context", arguments: {} }));
    expect(context).toContain("`fast`");
    expect(context).not.toContain("shipDate");
    await c.close();
  });

  it("asks the agent that was there, and nobody else, and tells the next one", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "ssh depot.test uptime", NO_HOST);
    }
    await serve();
    // Learned from b, but c is the one talking now.
    const other = await connect();
    everyday("c");
    expect(await use(other, "c", "recall", { query: "orders" })).not.toContain("question from RealMemory");
    const c = await connect();
    everyday("d");
    // Its first call tells whose connection this is, once the log shows it.
    expect(await use(c, "d", "get_context", {})).not.toContain("question from RealMemory");
    ran("d", "ssh depot.test df", NO_HOST);
    everyday("d");
    // A subagent shares the connection and was not there.
    ran("d", "acme order list", "", shop, "helper");
    expect(await use(c, "d", "recall", { query: "depot" })).not.toContain("question from RealMemory");
    clock += 6 * 60_000;
    everyday("d");
    const asked = await use(c, "d", "recall", { query: "depot" });
    expect(brain.status().calls).toEqual({ all: 4, placed: 1 });
    expect(asked).toContain("Connection refused");
    const question = /question: "(q\d+)"/.exec(asked)![1];
    const explains = { question, command: "ssh", has: ["depot.test"], fix: "Name the port", example: "ssh -p 2222 depot.test" };
    // Only the agent that was asked may answer.
    expect(await use(other, "c", "report", { kind: "lesson", content: "It listens on 2222", explains })).toContain("closed");
    expect(await use(c, "d", "report", { kind: "lesson", content: "The depot only listens on port 2222", explains })).toContain("Thanks");
    expect(learned().some((m) => m.content.includes("port 2222"))).toBe(true);
    const check = { action: "see the depot", command: "ssh depot.test uptime" };
    expect(text(await other.callTool({ name: "check_action", arguments: check }))).toContain("port 2222");
    await brain.stop();
    await wake();
    expect(brain.status().lessons.find((l) => l.explained)?.text).toContain("port 2222");
    await c.close();
    await other.close();
  });

  it("knows one conversation behind two connections, and does not take it for two witnesses", async () => {
    await serve();
    const FLAG = "Check the feature flag before you deploy the shop.";
    const first = await connect();
    await use(first, "d", "get_context", {});
    await use(first, "d", "report", { kind: "lesson", content: FLAG });
    await first.close();
    // Its bridge was restarted: a new connection, the same conversation. Its very first call here is the report.
    const second = await connect();
    await use(second, "d", "report", { kind: "procedure", content: FLAG });
    const ids = (root.connection().prepare("SELECT id FROM memories WHERE content = ?").all(FLAG) as { id: string }[]).map((m) => m.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids.flatMap((id) => [...sessionsBehind(root.connection(), id)])).size).toBe(2);
    const model = fakeModel();
    const k = (await runConsolidation(root.forProject(shopId), { ids }).finally(model.restore)).knowledge[0];
    // Its log shows the call now, so it is placed, and the rule is settled again.
    await brain.poll();
    expect(ids.flatMap((id) => [...sessionsBehind(root.connection(), id)])).toEqual(["d", "d"]);
    expect(getKnowledge(root.connection(), k.id)?.status).toBe("candidate");
    // The rule is withdrawn. What the agent reported itself is not.
    for (const id of ids) expect(readAnyMemory(root, id)?.status).toBe("active");

    // A subagent of it says so too. Still one conversation.
    const confirm = { id: ids[0], reason: "Held again" };
    ran("d", "acme order list", "", shop, "helper");
    await use(second, "d", "reinforce", confirm);
    await brain.poll();
    expect(getKnowledge(root.connection(), k.id)?.status).toBe("candidate");

    const other = await connect();
    await use(other, "e", "get_context", {});
    expect(await use(other, "e", "reinforce", confirm)).toContain("Enough separate sessions are now behind");
    expect([...sessionsBehind(root.connection(), ids[0])].sort()).toEqual(["d", "e"]);
    expect(getKnowledge(root.connection(), k.id)?.status).toBe("active");
    await second.close();
    await other.close();
  });

  it("keeps today's count for an agent whose log it does not read", async () => {
    await serve();
    const note = "The depot closes at noon on Fridays.";
    for (const kind of ["lesson", "procedure"]) {
      const c = await connect("codex");
      await c.callTool({ name: "report", arguments: { kind, content: note } });
      await c.close();
    }
    const ids = (root.connection().prepare("SELECT id FROM memories WHERE content = ?").all(note) as { id: string }[]).map((m) => m.id);
    expect(new Set(ids.flatMap((id) => [...sessionsBehind(root.connection(), id)])).size).toBe(2);
  });

  it("places what was stored before calls were kept by time, and only when one conversation was reporting then", async () => {
    const report = (session: string, from: number, to: number) => {
      const id = `t${++serial}`;
      const stamp = (n: number) => new Date(clock + n).toISOString();
      const put = (block: object, n: number) => appendFileSync(logOf(session), `${JSON.stringify({ sessionId: session, cwd: shop, timestamp: stamp(n), message: { content: [block] } })}\n`);
      put({ type: "tool_use", id, name: "mcp__realmemory__report", input: {} }, from);
      put({ type: "tool_result", tool_use_id: id, content: "ok" }, to);
    };
    report("a", 0, 100);
    report("b", 10_000, 10_100);
    report("c", 10_050, 10_150);
    const old = async (content: string, n: number, client: string | null) => {
      const m = await root.forProject(shopId).store({ content, type: "codebase_fact", source: { session: `connection-${n}-${client}` }, metadata: client ? { client } : {} });
      root.connection().prepare("UPDATE memories SET created_at = ? WHERE id = ?").run(new Date(clock + n).toISOString(), m.id);
      return m.id;
    };
    const alone = await old("The shop has two doors.", 60, "claude-code 2.1");
    const both = await old("The depot has a red gate.", 10_070, "claude-code 2.1");
    const none = await old("Orders ship on Mondays.", 5_000, "claude-code 2.1");
    const codex = await old("Invoices go out weekly.", 60, "codex-mcp-client");
    const imported = await old("The first store opened in spring.", 60, null);
    root.connection().prepare("INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at) VALUES (?, 'reinforce', 'Held', 'agent:maintainer@claude-code 2.1', '{\"session\":\"connection-x\"}', ?)").run(none, new Date(clock + 90).toISOString());
    const text = (id: string) => root.connection().prepare("SELECT content, updated_at FROM memories WHERE id = ?").get(id);
    const before = text(alone);
    await serve();
    const who = (id: string) => [...sessionsBehind(root.connection(), id)].sort();
    expect(who(alone)).toEqual(["a"]);
    expect(who(both)).toEqual(["connection-10070-claude-code 2.1"]);
    expect(who(none)).toEqual(["a", "connection-5000-claude-code 2.1"]);
    expect(who(codex)).toEqual(["connection-60-codex-mcp-client"]);
    expect(who(imported)).toEqual(["connection-60-null"]);
    expect(text(alone)).toEqual(before);
  });

  it("weakens nothing else: a correction by an agent replaces the brain's lesson", async () => {
    for (const s of ["a", "b"]) {
      everyday(s);
      ran(s, "acme order view 1 --json shipDate", NO_FIELD);
    }
    await serve();
    const [m] = learned();
    const c = await connect("codex");
    await c.callTool({ name: "report", arguments: { kind: "correction", content: "Orders have shipDate again since version 3.", supersedes: m.id } });
    await brain.poll();
    expect(brain.status().lessons).toEqual([]);
    expect(readAnyMemory(root, m.id)?.status).toBe("active");
    await c.close();
  });
});
