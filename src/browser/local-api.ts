/**
 * Studio API for the local UI: extra read endpoints, and the one guarded
 * path that is allowed to change memory.
 *
 * Reads (GET) behave like the rest of the browser server: read-only.
 *
 * Commands are `POST /api/command/<name>` and are accepted only when ALL of
 * these hold, so a web page in another tab cannot drive them:
 *  - the Host header names this machine (localhost, 127.0.0.1) or one of
 *    `allowedHosts` in the config, which blocks DNS rebinding,
 *  - the Origin header is http(s) on exactly that host and port,
 *  - Sec-Fetch-Site, when the browser sends it, is same-origin,
 *  - Content-Type is application/json and the body is a JSON object under
 *    64 KB,
 *  - X-RealMemory-Token matches the per-process token. The token is only
 *    written into the served index.html, which is never sent with a CORS
 *    allow header, so other origins cannot read it.
 * Command responses never carry Access-Control-Allow-Origin.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  archiveMemory,
  deweightMemory,
  listEvents,
  purgeMemory,
  purgeReach,
  readAnyMemory,
  recentEvents,
  reinforceMemory,
  relateMemories,
  restoreMemory,
  storeMemory,
} from "../lifecycle";
import { readActivity } from "../activity";
import { getTrace, listTraces, runRecallTrace } from "../recall-trace";
import {
  getKnowledge,
  knowledgeVersions,
  listKnowledge,
  listRuns,
  rejectKnowledge,
  runConsolidation,
  settleKnowledge,
  weigh,
} from "../knowledge";
import {
  cancelEvaluation,
  createEvaluation,
  executeEvaluation,
  getEvaluation,
  listCases,
  listEvaluations,
  listTaskSets,
  loadTaskSet,
  modelProvider,
  recoverInterruptedRuns,
  taskSetDir,
  testProvider,
} from "../evaluation";
import { getProject } from "../service/projects";
import { providerName } from "../summarize";
import type { MemoryStore } from "../store";
import type { MemoryType, RelationshipType } from "../types";

export const STUDIO_TOKEN = randomBytes(24).toString("base64url");
const MAX_BODY = 64 * 1024;

/** How the UI groups the seven memory types into four systems (presentation only). */
export const MEMORY_SYSTEMS: Record<string, { label: string; types: MemoryType[]; description: string }> = {
  episodic: {
    label: "Episodic",
    types: ["session_summary", "contextual_note"],
    description: "What happened: session summaries and situational notes, each tied to when it was recorded.",
  },
  semantic: {
    label: "Semantic",
    types: ["codebase_fact", "user_preference", "self_model"],
    description: "What is true: facts about the codebase, the user's preferences, and the agent's model of itself.",
  },
  procedural: {
    label: "Procedural",
    types: ["task_pattern", "lesson_learned"],
    description: "How to act: task patterns, rules the brain believes and lessons learned from mistakes.",
  },
  working: {
    label: "Working",
    types: [],
    description: "What an agent was last given: its latest assembled turn or recall.",
  },
};

const RELATIONSHIP_TYPES = new Set(["reinforces", "contradicts", "extends", "exception_to", "derived_from"]);
const MEMORY_TYPES = new Set(["codebase_fact", "user_preference", "task_pattern", "lesson_learned", "session_summary", "contextual_note", "self_model"]);

let recovered = false;

export function injectToken(html: string): string {
  // The UI is built with relative asset paths (so the demo build works from any folder).
  // A <base> makes those paths resolve from the root on deep links such as /projects/<id>.
  return html
    .replace(/<head>/i, '<head><base href="/">')
    .replace("</head>", `<meta name="realmemory-token" content="${STUDIO_TOKEN}"></head>`);
}

/** Host names the UI always answers to. `allowedHosts` in the config adds to these. */
export const DEFAULT_ALLOWED_HOSTS: readonly string[] = ["localhost", "127.0.0.1"];

/** Lower-case host name without port or IPv6 brackets: "Box.ts.net:8333" → "box.ts.net". */
function hostName(host: string): string {
  const h = host.trim().toLowerCase();
  const v6 = h.match(/^\[([^\]]+)\]/);
  if (v6) return v6[1];
  return h.split(":").length === 2 ? h.split(":")[0] : h;
}

function isAllowedName(name: string, allowedHosts: readonly string[]): boolean {
  return name !== "" && [...DEFAULT_ALLOWED_HOSTS, ...allowedHosts].some((h) => hostName(h) === name);
}

/**
 * True when the request's Host header names this machine or one of
 * `allowedHosts` (any port, because a forward may use another one). Anything else gets no page and no commands (DNS-rebinding guard).
 */
export function hostAllowed(req: IncomingMessage, allowedHosts: readonly string[] = DEFAULT_ALLOWED_HOSTS): boolean {
  return isAllowedName(hostName(req.headers.host ?? ""), allowedHosts);
}

/**
 * True when the Origin header is http(s) on the same host and port the request
 * was sent to, so another server on an allowed host does not count. Call it
 * after `hostAllowed`, which decides whether that host is trusted at all.
 */
export function originAllowed(req: IncomingMessage): boolean {
  const { origin, host } = req.headers;
  if (!origin || !host) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return u.host === new URL(`${u.protocol}//${host}`).host;
  } catch {
    return false;
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store" });
  res.end(json);
}

// ---------------------------------------------------------------------------
// Reads

export async function handleStudioRead(pathname: string, url: URL, res: ServerResponse, store: MemoryStore): Promise<boolean> {
  const db = store.connection();
  if (!recovered) {
    recovered = true;
    recoverInterruptedRuns(db);
  }

  if (pathname === "/api/capabilities") {
    const sp = store.settings.summaryProvider;
    send(res, 200, {
      commands: true,
      projectId: store.projectId,
      summaryProvider: sp?.apiKey ? { provider: providerName(sp), model: sp.model } : null,
      recallMode: store.settings.embeddingModel === null ? "keyword" : "semantic-if-available",
      taskSetDir: taskSetDir(),
    });
    return true;
  }

  if (pathname === "/api/systems") {
    const pid = store.projectId;
    const rows = db
      .prepare(`SELECT type, status, COUNT(*) AS c FROM memories WHERE ${store.browsesAllProjects ? "1 = 1 OR ? IS NULL" : "(project_id IS ? OR project_id IS NULL)"} GROUP BY type, status`)
      .all(pid) as Array<{ type: string; status: string; c: number }>;
    const wm = db.prepare("SELECT payload, recorded_at FROM brain_events WHERE kind = 'wm.assembled' ORDER BY seq DESC LIMIT 1").get() as
      | { payload: string; recorded_at: string }
      | undefined;
    let working: { ids: string[]; at: string | null; from: "turn" | "recall" | null; query: string | null } = { ids: [], at: null, from: null, query: null };
    if (wm) {
      try {
        const p = JSON.parse(wm.payload) as Record<string, unknown>;
        const ids = new Set<string>();
        for (const k of ["delivered", "taskFrame", "queriedLessons", "freshLessons", "openPredictions", "identity"]) {
          for (const id of (p[k] as string[] | undefined) ?? []) ids.add(id);
        }
        working = { ids: [...ids], at: wm.recorded_at, from: "turn", query: null };
      } catch {
        /* unreadable payload: leave working empty */
      }
    }
    // Agents that connect over MCP assemble no turns: their latest recall says what they were given.
    const recall = db.prepare("SELECT query, selected, created_at FROM recall_traces WHERE origin <> 'ui' ORDER BY created_at DESC LIMIT 1").get() as
      | { query: string; selected: string; created_at: string }
      | undefined;
    if (recall && (!working.at || recall.created_at > working.at)) {
      try {
        working = { ids: (JSON.parse(recall.selected) as Array<{ id: string }>).map((e) => e.id), at: recall.created_at, from: "recall", query: recall.query };
      } catch {
        /* unreadable trace: keep what the tape said */
      }
    }
    const systems = Object.entries(MEMORY_SYSTEMS).map(([key, s]) => {
      if (key === "working") return { key, ...s, active: working.ids.length, archived: 0, ids: working.ids, at: working.at, from: working.from, query: working.query, available: working.at !== null };
      const active = rows.filter((r) => s.types.includes(r.type as MemoryType) && r.status === "active").reduce((n, r) => n + r.c, 0);
      const archived = rows.filter((r) => s.types.includes(r.type as MemoryType) && r.status !== "active").reduce((n, r) => n + r.c, 0);
      return { key, ...s, active, archived, available: true };
    });
    send(res, 200, { systems, projectId: pid });
    return true;
  }

  if (pathname === "/api/timeline") {
    const days = Math.min(365, Math.max(7, Number(url.searchParams.get("days") ?? 60)));
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    const pid = store.projectId;
    const recorded = db
      .prepare(`SELECT substr(created_at,1,10) AS d, type, COUNT(*) AS c FROM memories WHERE created_at >= ? AND ${store.browsesAllProjects ? "(1 = 1 OR ? IS NULL)" : "(project_id IS ? OR project_id IS NULL)"} GROUP BY d, type`)
      .all(since, pid) as Array<{ d: string; type: string; c: number }>;
    const events = db
      .prepare("SELECT substr(recorded_at,1,10) AS d, kind, COUNT(*) AS c FROM brain_events WHERE recorded_at >= ? GROUP BY d, kind")
      .all(since) as Array<{ d: string; kind: string; c: number }>;
    const lifecycle = db
      .prepare("SELECT substr(recorded_at,1,10) AS d, action, COUNT(*) AS c FROM memory_events WHERE recorded_at >= ? GROUP BY d, action")
      .all(since) as Array<{ d: string; action: string; c: number }>;
    const traces = db.prepare("SELECT substr(created_at,1,10) AS d, COUNT(*) AS c FROM recall_traces WHERE created_at >= ? GROUP BY d").all(since) as Array<{ d: string; c: number }>;
    const oldest = db.prepare("SELECT MIN(recorded_at) AS t FROM brain_events").get() as { t: string | null };
    send(res, 200, {
      since,
      days,
      recorded,
      events,
      lifecycle,
      traces,
      telemetrySince: oldest?.t ?? null,
      note: "Recorded counts come from rows still on record (purged rows are gone). Telemetry exists only for the retained brain-event window.",
    });
    return true;
  }

  const inspect = pathname.match(/^\/api\/inspect\/([A-Za-z0-9_-]+)$/);
  if (inspect) {
    const id = inspect[1];
    const memory = readAnyMemory(store, id);
    if (!memory) {
      send(res, 404, { error: `Memory not found: ${id}` });
      return true;
    }
    const rels = db
      .prepare(
        `SELECT r.id, r.type, r.source_id, r.target_id, r.created_at, m.content, m.type AS mtype, m.status, m.domain
         FROM relationships r JOIN memories m ON m.id = CASE WHEN r.source_id = ? THEN r.target_id ELSE r.source_id END
         WHERE r.source_id = ? OR r.target_id = ?`,
      )
      .all(id, id, id) as Array<Record<string, string>>;
    const knowledge = listKnowledge(db, { includeHistory: true })
      .filter((k) => k.sourceIds.includes(id) || k.memoryId === id)
      .map((k) => ({ id: k.id, code: k.code, title: k.title, status: k.status, version: k.version, role: k.memoryId === id ? "rule" : "source" }));
    const traces = db.prepare("SELECT id, query, created_at FROM recall_traces WHERE selected LIKE ? ORDER BY created_at DESC LIMIT 10").all(`%"${id}"%`);
    const { embedding: _e, ...rest } = memory as typeof memory & { embedding?: unknown };
    send(res, 200, {
      memory: rest,
      relationships: rels.map((r) => ({
        id: r.id,
        type: r.type,
        direction: r.source_id === id ? "outgoing" : "incoming",
        createdAt: r.created_at,
        other: { id: r.source_id === id ? r.target_id : r.source_id, content: r.content, type: r.mtype, status: r.status, domain: r.domain },
      })),
      events: listEvents(db, id, 50),
      knowledge,
      traces,
    });
    return true;
  }

  const reach = pathname.match(/^\/api\/purge-reach\/([A-Za-z0-9_-]+)$/);
  if (reach) {
    send(res, 200, purgeReach(store, reach[1]));
    return true;
  }

  if (pathname === "/api/archived") {
    const rows = db
      .prepare(`SELECT id, content, type, scope, domain, weight, confidence, updated_at FROM memories WHERE status = 'archived' AND ${store.browsesAllProjects ? "(1 = 1 OR ? IS NULL)" : "(project_id IS ? OR project_id IS NULL)"} ORDER BY updated_at DESC LIMIT 200`)
      .all(store.projectId);
    send(res, 200, { memories: rows });
    return true;
  }

  if (pathname === "/api/lifecycle") {
    send(res, 200, { events: recentEvents(db, 100) });
    return true;
  }

  if (pathname === "/api/activity") {
    const limit = Number(url.searchParams.get("limit") ?? 60);
    send(res, 200, readActivity(db, Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.trunc(limit))) : 60));
    return true;
  }

  if (pathname === "/api/traces") {
    send(res, 200, { traces: listTraces(db, 30) });
    return true;
  }
  const trace = pathname.match(/^\/api\/traces\/([A-Za-z0-9_-]+)$/);
  if (trace) {
    const t = getTrace(db, trace[1]);
    t ? send(res, 200, t) : send(res, 404, { error: "Trace not found" });
    return true;
  }

  if (pathname === "/api/knowledge") {
    const all = url.searchParams.get("history") === "1";
    send(res, 200, { knowledge: listKnowledge(db, { includeHistory: all }).map((k) => ({ ...k, standing: weigh(db, k) })), runs: listRuns(db, 10) });
    return true;
  }
  const know = pathname.match(/^\/api\/knowledge\/([A-Za-z0-9_.-]+)$/);
  if (know) {
    const k = getKnowledge(db, know[1]);
    if (!k) {
      send(res, 404, { error: "Knowledge not found" });
      return true;
    }
    const standing = weigh(db, k);
    const ids = [...new Set([...k.sourceIds, ...standing.against.map((c) => c.memoryId), ...k.counterexamples.map((c) => c.memoryId), ...k.exceptions.map((c) => c.memoryId)])];
    const sources = ids.map((id) => {
      const m = readAnyMemory(store, id);
      return m
        ? { id: m.id, content: m.content, type: m.type, scope: m.scope, domain: m.domain ?? null, status: m.status, createdAt: m.createdAt, weight: m.weight }
        : { id, missing: true };
    });
    send(res, 200, { knowledge: { ...k, standing }, versions: knowledgeVersions(db, k.lineage), sources });
    return true;
  }

  if (pathname === "/api/evals") {
    send(res, 200, { runs: listEvaluations(db, 20), taskSets: listTaskSets() });
    return true;
  }
  const ev = pathname.match(/^\/api\/evals\/([A-Za-z0-9_-]+)$/);
  if (ev) {
    const r = getEvaluation(db, ev[1]);
    r ? send(res, 200, { run: r, cases: listCases(db, r.id) }) : send(res, 404, { error: "Evaluation not found" });
    return true;
  }

  return false;
}

// ---------------------------------------------------------------------------
// Commands

function tokenOk(given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(STUDIO_TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Returns a reason string when the request must be refused. */
export function commandGuard(req: IncomingMessage, allowedHosts: readonly string[] = DEFAULT_ALLOWED_HOSTS): string | null {
  if (req.method !== "POST") return "Commands must be POST.";
  if (!hostAllowed(req, allowedHosts)) return "Host not allowed.";
  if (!originAllowed(req)) return "Origin not allowed.";
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return "Cross-site request refused.";
  if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return "Content-Type must be application/json.";
  if (!tokenOk(req.headers["x-realmemory-token"] as string | undefined)) return "Missing or wrong session token. Reload the page.";
  return null;
}

export function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("Body too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Body must be a JSON object.");
        resolve(v as Record<string, unknown>);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on("error", reject);
  });
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const id = (v: unknown) => {
  const s = str(v);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw new Error("A valid id is required.");
  return s;
};

/** Commands after which a rule may stand differently. */
const CHANGES_EVIDENCE = new Set(["store", "relate", "reinforce", "archive", "restore", "purge", "knowledge-reject"]);

export async function handleCommand(
  name: string,
  req: IncomingMessage,
  res: ServerResponse,
  store: MemoryStore,
  allowedHosts: readonly string[] = DEFAULT_ALLOWED_HOSTS,
): Promise<void> {
  const refused = commandGuard(req, allowedHosts);
  if (refused) {
    send(res, 403, { error: refused });
    return;
  }
  let body: Record<string, unknown>;
  try {
    body = await readBody(req);
  } catch (e) {
    send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    return;
  }
  try {
    const out = await runCommand(name, body, store);
    // What changed here can make the brain believe a rule or doubt one. The change itself is already stored.
    if (CHANGES_EVIDENCE.has(name)) await settleKnowledge(store).catch(() => undefined);
    if (out === undefined) send(res, 404, { error: `Unknown command: ${name}` });
    else send(res, 200, out);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    send(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
  }
}

/**
 * The store a command should look through. A page that shows every project
 * sends `projectId`, so the command sees what an agent in that project sees;
 * `null` means only the memories every project shares.
 */
function projectView(store: MemoryStore, projectId: unknown): MemoryStore {
  if (projectId === undefined) return store;
  if (projectId === null) return store.forProject(null);
  const pid = id(projectId);
  if (!getProject(store.connection(), pid)) throw new Error("Project not found.");
  return store.forProject(pid);
}

/** The one project these memories belong to. A rule never mixes two projects. */
function projectOfMemories(store: MemoryStore, ids: string[]): string | null {
  const stmt = store.connection().prepare("SELECT project_id FROM memories WHERE id = ?");
  const found = new Set(ids.map((x) => (stmt.get(x) as { project_id: string | null } | undefined)?.project_id).filter((p): p is string => !!p));
  if (found.size > 1) throw new Error("These memories belong to different projects. A rule can only be formed from one project and the memories every project shares.");
  return [...found][0] ?? null;
}

async function runCommand(name: string, b: Record<string, unknown>, store: MemoryStore): Promise<unknown> {
  switch (name) {
    case "trace":
      return runRecallTrace(projectView(store, b.projectId), {
        query: str(b.query),
        scope: (["project", "global", "all"].includes(str(b.scope)) ? str(b.scope) : "all") as "project" | "global" | "all",
        limit: Math.min(20, Math.max(1, Number(b.limit ?? 5))),
        domain: str(b.domain) || undefined,
        origin: "ui",
      });
    case "store": {
      const type = str(b.type);
      if (!MEMORY_TYPES.has(type)) throw new Error("Unknown memory type.");
      const content = str(b.content).trim();
      if (!content) throw new Error("Content is required.");
      return storeMemory(
        store,
        {
          content: content.slice(0, 8000),
          type: type as MemoryType,
          scope: str(b.scope) === "global" ? "global" : "project",
          domain: str(b.domain) || undefined,
          tags: Array.isArray(b.tags) ? b.tags.map(String).slice(0, 20) : [],
          confidence: typeof b.confidence === "number" ? b.confidence : undefined,
        },
        str(b.reason),
      );
    }
    case "relate": {
      const type = str(b.type);
      if (!RELATIONSHIP_TYPES.has(type)) throw new Error("Unknown relationship type.");
      return relateMemories(store, id(b.sourceId), id(b.targetId), type as RelationshipType, str(b.reason));
    }
    case "reinforce":
      return reinforceMemory(store, id(b.id), str(b.reason));
    case "deweight":
      return deweightMemory(store, id(b.id), str(b.reason));
    case "archive":
      return archiveMemory(store, id(b.id), str(b.reason));
    case "restore":
      return restoreMemory(store, id(b.id), str(b.reason));
    case "purge":
      return purgeMemory(store, id(b.id), str(b.confirm));
    case "consolidate": {
      const ids = Array.isArray(b.ids) ? b.ids.map((x) => id(x)).slice(0, 40) : undefined;
      const view = ids?.length && store.browsesAllProjects ? store.forProject(projectOfMemories(store, ids)) : projectView(store, b.projectId);
      return runConsolidation(view, { ids, domain: str(b.domain) || undefined });
    }
    case "knowledge-reject":
      return rejectKnowledge(store, id(b.id), str(b.reason).slice(0, 1000), str(b.instead).slice(0, 4000));
    case "eval-start": {
      const taskSet = loadTaskSet(str(b.taskSet));
      let provider = testProvider;
      if (str(b.provider) === "configured") {
        const sp = store.settings.summaryProvider;
        if (!sp?.apiKey) throw new Error("No summary provider with an API key is configured, so only the test provider can run.");
        provider = modelProvider(sp);
      } else if (str(b.provider) !== "test") {
        throw new Error("Choose provider 'configured' or 'test'.");
      }
      const opts = { taskSet, provider, limit: Math.min(10, Math.max(1, Number(b.limit ?? 5))) };
      const { runId, snapshotPath, tmp } = createEvaluation(store, opts);
      void executeEvaluation(store, runId, snapshotPath, tmp, opts).catch(() => undefined);
      return { runId };
    }
    case "eval-cancel":
      return { cancelled: cancelEvaluation(store.connection(), id(b.id)) };
    default:
      return undefined;
  }
}
