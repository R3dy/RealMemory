import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join, normalize, extname } from "node:path";
import { readFileSync, existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { MemoryStore } from "../store";
import { DEFAULT_DECAY_DAYS } from "../config";
import { DEFAULT_ALLOWED_HOSTS, handleCommand, handleStudioRead, hostAllowed, injectToken } from "./local-api";
import type { Memory, Relationship, MemoryType } from "../types";
import { VERSION } from "../version";

/**
 * A directed edge in the graph payload, with `source`/`target` naming that
 * matches what the graph visualization consumes.
 */
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  createdAt: string;
}

export interface BrowserServerOptions {
  port: number;
  /**
   * When true (default), the browser server owns its process lifecycle: it
   * installs SIGINT/SIGTERM handlers that close the HTTP server and the store,
   * then call process.exit(0) for deterministic termination. Use this for the
   * standalone --ui mode (bin.ts --ui branch).
   *
   * When false, the caller owns the lifecycle and the shared store: no signal
   * handlers are registered, store.close() is NOT called on shutdown, and
   * process.exit() is NOT called. Use this for the side-channel mode inside
   * startMcpServer, where the MCP server closes both the stdio server and the
   * browser HTTP server and closes the store exactly once.
   */
  ownLifecycle?: boolean;
  /**
   * Extra routes checked before everything else (the service's MCP endpoint,
   * service API and service commands). Return true when the request was
   * handled. `port` is the port the server actually listens on.
   */
  extraHandler?: (req: IncomingMessage, res: ServerResponse, url: URL, port: number) => Promise<boolean>;
  /** Called with listen errors instead of only logging them (the service exits on EADDRINUSE). */
  onError?: (err: NodeJS.ErrnoException) => void;
  /** Called once the server is listening. */
  onListening?: (port: number) => void;
  /**
   * Host names the UI answers to besides localhost and 127.0.0.1 (any port),
   * e.g. a Tailscale MagicDNS name when `tailscale serve` forwards to this
   * port. The server still listens on 127.0.0.1 only.
   */
  allowedHosts?: readonly string[];
}

const DEFAULT_GRAPH_LIMIT = 500;
const MAX_GRAPH_LIMIT = 2000;

const MEMORY_TYPES: ReadonlySet<MemoryType> = new Set<MemoryType>([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
  "self_model",
]);

/**
 * Resolve the built UI directory. Works in both `src/` (dev, run via
 * tsx) and `dist/` (built) layouts by looking relative to this module's
 * location. The UI is a React/Three.js app built by vite (see `ui/`),
 * vendored as browser-side static assets under `src/browser/static/ui/`
 * (per ADR-006 #4 — same vendored-asset pattern as the former vis-network).
 */
function getUiDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Built package: dist/browser/static/ui/ (server bundled into dist/bin.js).
    join(here, "browser", "static", "ui"),
    // Dev: src/browser/server.ts -> src/browser/static/ui/.
    join(here, "static", "ui"),
    // Dev fallback: relative to cwd.
    join(process.cwd(), "src", "browser", "static", "ui"),
  ];
  for (const p of candidates) {
    if (existsSync(join(p, "index.html"))) return p;
  }
  throw new Error(
    "realmemory: built UI not found. Run `npm run build:ui` (or `npm run build`) to build the React UI into src/browser/static/ui/.",
  );
}

/**
 * Set permissive CORS headers on every response. The browser server is
 * read-only, GET-only, and bound to 127.0.0.1 (INV-013), so allowing any
 * origin to READ is safe. This fixes the localhost-vs-127.0.0.1 origin
 * mismatch: a page visited via http://localhost:9333 that fetches
 * http://127.0.0.1:9333/api/graph is cross-origin to the browser and would
 * otherwise be blocked by the CORS preflight (the server returned 405 on
 * OPTIONS, silently forcing the UI into demo/mock-data fallback).
 */
function setCorsHeaders(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("Access-Control-Max-Age", "86400");
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".map": "application/json; charset=utf-8",
};

function mimeFor(filename: string): string {
  return MIME_TYPES[extname(filename).toLowerCase()] ?? "application/octet-stream";
}

/**
 * Start the localhost-only HTTP browser server. Binds to 127.0.0.1
 * exclusively (never 0.0.0.0). Every GET endpoint is read-only. The only
 * write path is `POST /api/command/*`, guarded by Host, Origin, content type
 * and a per-process token (see local-api.ts); every other non-GET method
 * returns `405`. Returns the underlying `http.Server` (useful for tests).
 *
 * stdout is reserved for the MCP JSON-RPC stdio transport when this server is
 * run as a side channel inside the MCP server process, so all diagnostics go
 * to stderr (console.error) unconditionally. `ownLifecycle` (default `true`)
 * controls whether the server installs SIGINT/SIGTERM handlers that close the
 * HTTP server and the store, then call process.exit(0). Pass
 * `ownLifecycle: false` when the caller owns the lifecycle and the shared
 * store.
 */
export function startBrowserServer(
  store: MemoryStore,
  opts: BrowserServerOptions,
): Server {
  const uiDir = getUiDir();
  const ownLifecycle = opts.ownLifecycle ?? true;

  const server = createServer((req, res) => {
    const actualPort = (server.address() as AddressInfo | null)?.port ?? opts.port;
    const run = async (): Promise<void> => {
      if (opts.extraHandler) {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (await opts.extraHandler(req, res, url, actualPort)) return;
      }
      await handleRequest(req, res, store, uiDir, actualPort, opts.allowedHosts ?? DEFAULT_ALLOWED_HOSTS);
    };
    run().catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    });
  });

  // Best-effort port collision (ADR-007): a UI-side concern must never crash
  // the host process. Node delivers listen failures on the Server's "error"
  // event (not the listen callback), so this handler swallows EADDRINUSE with
  // a single stderr line and the server simply never listens. The caller
  // continues without the browser.
  server.on("error", (err: NodeJS.ErrnoException) => {
    if (opts.onError) {
      opts.onError(err);
      return;
    }
    if (err?.code === "EADDRINUSE") {
      // eslint-disable-next-line no-console
      console.error(
        `[realmemory] browser port ${opts.port} in use; skipping auto-start (use --no-browser to silence)`,
      );
      return;
    }
    // eslint-disable-next-line no-console
    console.error(`[realmemory] browser server error on port ${opts.port}:`, err);
  });

  server.listen(opts.port, "127.0.0.1", () => {
    // eslint-disable-next-line no-console
    console.error(`[realmemory] UI server listening on http://127.0.0.1:${opts.port}`);
    opts.onListening?.((server.address() as AddressInfo | null)?.port ?? opts.port);
  });

  if (ownLifecycle) {
    const shutdown = (): void => {
      server.close();
      void store.close();
      // eslint-disable-next-line no-console
      console.error("[realmemory] UI server stopped");
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }

  return server;
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: MemoryStore,
  uiDir: string,
  port: number,
  allowedHosts: readonly string[],
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;

  // The one write path: guarded local commands (see local-api.ts). No CORS
  // headers are ever set on these responses, and preflights get none either,
  // so a page on another origin cannot call them.
  if (pathname.startsWith("/api/command/")) {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Content-Length": 0 });
      res.end();
      return;
    }
    await handleCommand(pathname.slice("/api/command/".length), req, res, store, allowedHosts);
    return;
  }

  // CORS headers on every read response (read-only data — safe to allow any origin).
  // The HTML shell is the exception: it carries the session token.
  setCorsHeaders(res);

  // Handle CORS preflight before the GET-only guard: the browser sends OPTIONS
  // before a cross-origin GET, and would otherwise receive 405 and block the
  // actual request (the localhost/127.0.0.1 mismatch that forced demo fallback).
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Content-Length": 0 });
    res.end();
    return;
  }

  // Only GET is allowed — read-only server.
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }

  // --- API routes (must be checked BEFORE SPA fallback) ---

  if (pathname === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === "/version") {
    // Served from src/version.ts — the single source of truth (imported, no
    // literal here: version.ts imports nothing, so no circular dep exists).
    sendJson(res, 200, { version: VERSION });
    return;
  }

  if (pathname === "/api/stats") {
    const stats = await store.getStats();
    sendJson(res, 200, stats);
    return;
  }

  if (pathname === "/api/domains") {
    await handleDomains(res, store);
    return;
  }

  if (pathname === "/api/graph") {
    await handleGraph(url, res, store);
    return;
  }

  if (pathname === "/api/metrics") {
    const name = url.searchParams.get("name") ?? undefined;
    const since = url.searchParams.get("since") ?? undefined;
    const summary = await store.getMetricSummary(name, since);
    sendJson(res, 200, summary);
    return;
  }

  // Synthetic-self Phase 8: brain event spine.
  // GET /api/brain/state — snapshot for page load (no shared RAM required;
  // reconstructed from the brain_events tape). See §4 Phase 8 / §5.1.
  if (pathname === "/api/brain/state") {
    const snapshot = await store.getBrainStateSnapshot();
    sendJson(res, 200, snapshot);
    return;
  }

  // GET /api/stream?after=<seq> — Server-Sent Events tail of brain_events.
  // Long-lived: polls every 250ms for new rows, pushes each as a named event,
  // sends a 15s heartbeat comment, closes on client disconnect. Localhost-only,
  // read-only (INV-013). SSE needs nothing beyond node:http (INV-014).
  if (pathname === "/api/stream") {
    handleBrainStream(url, req, res, store);
    return;
  }

  if (await handleStudioRead(pathname, url, res, store)) return;

  const memoryMatch = pathname.match(/^\/api\/memory\/(.+)$/);
  if (memoryMatch) {
    await handleMemory(memoryMatch[1], res, store);
    return;
  }

  // Unknown /api/ paths return JSON 404 (never HTML — SPA fallback must not catch these).
  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "Not Found" });
    return;
  }

  // --- Static UI assets ---

  // Path traversal guard — reject any path containing ".." after normalization.
  const normalizedPath = normalize(pathname);
  if (normalizedPath.includes("..")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  // Serve specific known static files from the UI root.
  const uiRootFiles = ["/favicon.ico"];
  if (uiRootFiles.includes(normalizedPath)) {
    const filePath = join(
      uiDir,
      normalizedPath === "/favicon.ico" ? "brand/realhax-app-icon.svg" : normalizedPath.slice(1),
    );
    if (existsSync(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }

  // Serve the built bundle (/assets/*), the bundled fonts (/fonts/*) and the
  // RealHax brand marks (/brand/*). The UI loads nothing from the network.
  if (["/assets/", "/fonts/", "/brand/", "/studio/"].some((prefix) => normalizedPath.startsWith(prefix))) {
    const filePath = join(uiDir, normalizedPath.slice(1));
    if (existsSync(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }

  // Root and every client-side route → the SPA shell (index.html), with the
  // per-process command token written in. Never cross-origin readable, and
  // only served under the allowed Host names (DNS-rebinding guard).
  serveShell(req, res, join(uiDir, "index.html"), port, allowedHosts);
}

function serveShell(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  port: number,
  allowedHosts: readonly string[],
): void {
  res.removeHeader("Access-Control-Allow-Origin");
  res.removeHeader("Access-Control-Allow-Methods");
  res.removeHeader("Access-Control-Allow-Headers");
  res.removeHeader("Access-Control-Max-Age");
  if (!hostAllowed(req, allowedHosts)) {
    sendJson(res, 421, { error: "Open RealMemory at http://127.0.0.1:" + port });
    return;
  }
  try {
    const html = injectToken(readFileSync(filePath, "utf8"));
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Length": Buffer.byteLength(html),
    });
    res.end(html);
  } catch {
    sendJson(res, 404, { error: "File not found" });
  }
}

async function handleGraph(
  url: URL,
  res: ServerResponse,
  store: MemoryStore,
): Promise<void> {
  const params = url.searchParams;

  // Limit with a hard cap.
  let limit = DEFAULT_GRAPH_LIMIT;
  const limitParam = params.get("limit");
  if (limitParam !== null) {
    const parsed = Number.parseInt(limitParam, 10);
    if (Number.isNaN(parsed) || parsed < 0) {
      sendJson(res, 400, { error: "limit must be a non-negative integer" });
      return;
    }
    if (parsed > MAX_GRAPH_LIMIT) {
      sendJson(res, 400, { error: `limit must be <= ${MAX_GRAPH_LIMIT}` });
      return;
    }
    limit = parsed;
  }

  // Scope filter.
  const scopeRaw = params.get("scope") ?? "all";
  if (scopeRaw !== "all" && scopeRaw !== "project" && scopeRaw !== "global") {
    sendJson(res, 400, { error: "scope must be all | project | global" });
    return;
  }
  const scope = scopeRaw as "all" | "project" | "global";

  // Type filter (comma-separated).
  const typesRaw = params.get("type");
  const types: MemoryType[] | undefined = typesRaw
    ? (typesRaw.split(",").filter((t) => MEMORY_TYPES.has(t as MemoryType)) as MemoryType[])
    : undefined;
  if (typesRaw && types && types.length === 0) {
    // All requested types invalid — return empty.
    sendJson(res, 200, { nodes: [], edges: [], total: 0 });
    return;
  }

  // Tags filter (comma-separated).
  const tagsRaw = params.get("tags");
  const tags = tagsRaw ? tagsRaw.split(",").filter((t) => t.length > 0) : undefined;

  // Domain filter.
  const domain = params.get("domain") ?? undefined;

  // Category filter.
  const category = params.get("category") ?? undefined;

  // minWeight filter.
  let minWeight: number | undefined;
  const minWeightRaw = params.get("minWeight");
  if (minWeightRaw !== null) {
    minWeight = Number.parseFloat(minWeightRaw);
    if (Number.isNaN(minWeight)) {
      sendJson(res, 400, { error: "minWeight must be a number" });
      return;
    }
  }

  // Date range filters.
  const createdAfter = params.get("createdAfter") ?? undefined;
  const createdBefore = params.get("createdBefore") ?? undefined;

  // Text search.
  const q = params.get("q");

  // Fetch nodes.
  let nodes: Memory[];
  let total: number;
  if (q && q.trim().length > 0) {
    // Text search path — read-only FTS5, no access_count bump.
    nodes = await store.searchText(q, limit);
    // Apply additional structured filters on top (scope/types/tags/dates) by
    // post-filtering, since searchText only does FTS5.
    nodes = applyStructuralFilters(nodes, { scope, types, tags, minWeight, createdAfter, createdBefore, domain, category });
    if (nodes.length > limit) nodes = nodes.slice(0, limit);
    total = nodes.length;
  } else {
    const result = await store.search({
      scope,
      types,
      tags,
      domain,
      category,
      minWeight,
      createdAfter,
      createdBefore,
      limit,
      offset: 0,
      sortBy: "weight",
      sortOrder: "desc",
      // `status=all`: the app shows archived memories too, so they can be found and restored
      includeArchived: params.get("status") === "all",
    });
    nodes = result.memories;
    total = result.total;
  }

  // Fetch edges between the returned nodes. Query the store for relationships
  // touching any visible node, then keep only edges whose BOTH endpoints are in
  // the visible set (so the canvas never shows dangling edges to off-screen nodes).
  const nodeIds = nodes.map((n) => n.id);
  const nodeIdSet = new Set(nodeIds);
  const relationships = await store.getRelationshipsForNodes(nodeIds);
  const edges: GraphEdge[] = relationships
    .filter((r: Relationship) => nodeIdSet.has(r.sourceId) && nodeIdSet.has(r.targetId))
    .map((r: Relationship) => ({
      id: r.id,
      source: r.sourceId,
      target: r.targetId,
      type: r.type,
      createdAt: r.createdAt,
    }));

  // The vectors are over 90% of the payload and no reader of this endpoint uses
  // them: without them a phone loads a brain of 500 memories in 0.3 MB, not 4 MB.
  // `projectId` says who can recall a memory: null means agents in every project.
  // `total` counts every match, so a reader can tell when `limit` cut the list.
  // `decay` is the store's own rule, for forecasts that match what it will do;
  // `ageless` lists the memories it never archives for age.
  const projectIds = new Map(
    (store.connection().prepare("SELECT id, project_id FROM memories").all() as Array<{ id: string; project_id: string | null }>).map((r) => [r.id, r.project_id]),
  );
  const slim = nodes.map((n) => ({ ...n, embedding: undefined, projectId: projectIds.get(n.id) ?? null }));
  const decay = { days: store.settings.decayHalfLifeDays ?? DEFAULT_DECAY_DAYS, archiveBelow: store.settings.archiveThreshold ?? 0.05, ageless: [...store.askedFor()] };
  sendJson(res, 200, { nodes: slim, edges, total, decay });
}

interface StructuralFilter {
  scope: "all" | "project" | "global";
  types?: MemoryType[];
  tags?: string[];
  domain?: string;
  category?: string;
  minWeight?: number;
  createdAfter?: string;
  createdBefore?: string;
}

function applyStructuralFilters(nodes: Memory[], f: StructuralFilter): Memory[] {
  return nodes.filter((n) => {
    if (f.scope === "global" && n.scope !== "global") return false;
    if (f.scope === "project" && n.scope !== "project") return false;
    if (f.types && f.types.length > 0 && !f.types.includes(n.type)) return false;
    if (f.tags && f.tags.length > 0) {
      if (!f.tags.some((t) => n.tags.includes(t))) return false;
    }
    if (f.domain && n.domain !== f.domain) return false;
    if (f.category && n.category !== f.category) return false;
    if (f.minWeight !== undefined && n.weight < f.minWeight) return false;
    if (f.createdAfter && n.createdAt < f.createdAfter) return false;
    if (f.createdBefore && n.createdAt > f.createdBefore) return false;
    return true;
  });
}

/**
 * Return domain breakdown stats for the sidebar: count of memories per
 * domain, with type breakdown within each domain.
 */
async function handleDomains(
  res: ServerResponse,
  store: MemoryStore,
): Promise<void> {
  const result = await store.search({
    scope: "all",
    limit: 2000,
    offset: 0,
    sortBy: "weight",
    sortOrder: "desc",
  });
  const domainMap = new Map<string, { count: number; types: Record<string, number>; categories: Record<string, number> }>();
  for (const m of result.memories) {
    const d = m.domain ?? "uncategorized";
    if (!domainMap.has(d)) domainMap.set(d, { count: 0, types: {}, categories: {} });
    const entry = domainMap.get(d)!;
    entry.count++;
    entry.types[m.type] = (entry.types[m.type] ?? 0) + 1;
    const cat = m.category ?? "uncategorized";
    entry.categories[cat] = (entry.categories[cat] ?? 0) + 1;
  }
  const domains = Array.from(domainMap.entries())
    .map(([name, stats]) => ({ name, ...stats }))
    .sort((a, b) => b.count - a.count);
  sendJson(res, 200, { domains, total: result.memories.length });
}

async function handleMemory(
  id: string,
  res: ServerResponse,
  store: MemoryStore,
): Promise<void> {
  try {
    const result = await store.get(id, true);
    sendJson(res, 200, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("not found") || message.includes("MemoryNotFoundError")) {
      sendJson(res, 404, { error: `Memory not found: ${id}` });
      return;
    }
    sendJson(res, 500, { error: message });
  }
}

/**
 * SSE handler for `GET /api/stream?after=<seq>` (synthetic-self Phase 8).
 *
 * Tails the `brain_events` table: polls `store.getBrainEvents(after, 100)` on
 * a 250ms interval, pushes each row as a named SSE event (`event: <kind>\n
 * data: <payload-json>\n\n`), advances `after` to the last seq seen, sends a
 * `:heartbeat` comment every 15s, and stops cleanly on `req.close`.
 *
 * Localhost-only + read-only (INV-013). No framework — raw `node:http`
 * response writes (INV-014). Bounded: at most one poll per 250ms, at most 100
 * rows per poll, so a runaway event producer cannot stall the server.
 *
 * (Synthetic-self Phase 8 — see `docs/architecture/synthetic-self.md` §5.1.)
 */
function handleBrainStream(
  url: URL,
  req: IncomingMessage,
  res: ServerResponse,
  store: MemoryStore,
): void {
  const afterParam = url.searchParams.get("after");
  let after = 0;
  if (afterParam !== null) {
    const parsed = Number.parseInt(afterParam, 10);
    if (!Number.isNaN(parsed) && parsed >= 0) after = parsed;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    // Disable Nagle for lower latency on localhost.
    "X-Accel-Buffering": "no",
  });
  // Flush headers immediately so the client sees the stream open.
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  let closed = false;
  let heartbeatTimer: NodeJS.Timeout;
  let pollTimer: NodeJS.Timeout;

  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    clearInterval(pollTimer);
    clearInterval(heartbeatTimer);
    try {
      res.end();
    } catch {
      // already closed
    }
  };

  req.on("close", cleanup);
  req.on("error", cleanup);

  // Heartbeat: a comment line every 15s keeps proxies from dropping the
  // connection and proves the stream is alive without sending data.
  heartbeatTimer = setInterval(() => {
    if (closed) return;
    try {
      res.write(":heartbeat\n\n");
    } catch {
      cleanup();
    }
  }, 15_000);

  // Poll brain_events for rows with seq > after, push as named events.
  pollTimer = setInterval(() => {
    if (closed) return;
    void (async () => {
      try {
        const rows = await store.getBrainEvents(after, 100);
        if (rows.length === 0) return;
        for (const row of rows) {
          if (closed) return;
          // Named event: event: <kind>\ndata: <payload-json>\n\n
          // The row's own time goes along, because opening the page replays the
          // tape and an old event must not look like it happened just now.
          const data = withRecordedAt(row.payload, row.recorded_at);
          const chunk = `event: ${row.kind}\ndata: ${data}\nid: ${row.seq}\n\n`;
          try {
            res.write(chunk);
          } catch {
            cleanup();
            return;
          }
          after = row.seq;
        }
      } catch {
        // A poll error must never kill the stream — try again next tick.
      }
    })();
  }, 250);
}

function withRecordedAt(payload: string, recordedAt: string): string {
  try {
    return JSON.stringify({ ...(JSON.parse(payload || "{}") as Record<string, unknown>), recordedAt });
  } catch {
    return payload;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
  });
  res.end(json);
}

function serveStaticFile(res: ServerResponse, filePath: string): void {
  try {
    const content = readFileSync(filePath);
    res.writeHead(200, {
      "Content-Type": mimeFor(filePath),
      "Cache-Control": "public, max-age=86400",
      "Content-Length": content.length,
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "File not found" });
  }
}
