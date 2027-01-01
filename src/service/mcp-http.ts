import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { MemoryStore } from "../store";
import { VERSION } from "../version";
import { verifyBearer, type Principal } from "./auth";
import { createAgentTools, SERVER_INSTRUCTIONS, type AgentSession, type AgentTool } from "./agent-tools";
import { DELIVERING_TOOLS, Delivery, recordDelivery } from "./deliveries";
import { getProfile, getProject } from "./projects";
import type { InhibitionLevel } from "../reflex";
import type { LearningService } from "./learning";
import { agentKey, UNPLUGGED_ANSWER } from "./agents";

const MAX_MCP_BODY = 1024 * 1024;

interface LiveSession {
  session: AgentSession;
  transport: StreamableHTTPServerTransport;
  server: Server;
}

function sendJson(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store", ...extra });
  res.end(json);
}

function rpcError(res: ServerResponse, status: number, message: string): void {
  sendJson(res, status, { jsonrpc: "2.0", error: { code: -32000, message }, id: null }, status === 401 ? { "WWW-Authenticate": 'Bearer realm="realmemory"' } : {});
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_MCP_BODY) {
        reject(new Error("Body too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : undefined);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on("error", reject);
  });
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/**
 * MCP over Streamable HTTP for the RealMemory service.
 *
 * URL: `/mcp` or `/mcp/<project>` with optional `?profile=<slug>`; the
 * project can also come from a project-limited token, or be chosen later
 * with the `select_project` tool. Every request needs
 * `Authorization: Bearer <token>`: the local token (this machine only) or a
 * connection token created in the app. Tokens are re-checked on every
 * request, so revoking one cuts its open sessions off.
 */
export class McpHttpService {
  private sessions = new Map<string, LiveSession>();
  private tools: AgentTool[];

  constructor(
    private root: MemoryStore,
    private opts: { inhibition?: () => InhibitionLevel; learning?: LearningService; /** Agents the user unplugged, by `agentKey`. */ unplugged?: () => readonly string[] } = {},
  ) {
    this.tools = createAgentTools(root, opts);
  }

  /** Number of open MCP sessions. */
  get openSessions(): number {
    return this.sessions.size;
  }

  /** How many sessions each agent has open now, by `agentKey`. */
  openByAgent(): Map<string, number> {
    const out = new Map<string, number>();
    for (const { session } of this.sessions.values()) {
      const key = agentKey(session.client);
      out.set(key, (out.get(key) ?? 0) + 1);
    }
    return out;
  }

  /** True when the path is one this service answers. */
  static matches(pathname: string): boolean {
    return pathname === "/mcp" || pathname.startsWith("/mcp/");
  }

  /**
   * Handle an MCP request. `via` says which listener it came in on: on the
   * local listener only loopback Host names are accepted and the local token
   * works; on the remote listener only connection tokens work.
   */
  async handle(req: IncomingMessage, res: ServerResponse, via: "local" | "remote"): Promise<void> {
    const url = new URL(req.url ?? "/mcp", "http://127.0.0.1");
    if (via === "local") {
      if (!LOOPBACK_HOST.test(req.headers.host ?? "")) return rpcError(res, 421, "Host not allowed on the local listener.");
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return rpcError(res, 403, "Browser origins may not use MCP.");
    } else if (req.headers.origin) {
      return rpcError(res, 403, "Browser origins may not use MCP.");
    }

    const db = this.root.connection();
    const principal = verifyBearer(db, req.headers.authorization as string | undefined, via === "local");
    if (!principal) return rpcError(res, 401, "Missing, wrong or revoked token. Create a connection in the RealMemory app (Connect).");

    let body: unknown;
    if (req.method === "POST") {
      try {
        body = await readJson(req);
      } catch (e) {
        return rpcError(res, 400, e instanceof Error ? e.message : "Bad JSON.");
      }
    }

    const sid = req.headers["mcp-session-id"];
    if (typeof sid === "string" && sid) {
      const live = this.sessions.get(sid);
      if (!live) return rpcError(res, 404, "Session not found. Reconnect.");
      if (!samePrincipal(live.session.principal, principal)) return rpcError(res, 403, "This session belongs to another token.");
      db.prepare("UPDATE agent_sessions SET last_seen_at = ? WHERE id = ?").run(new Date().toISOString(), sid);
      await live.transport.handleRequest(req, res, body);
      return;
    }

    if (req.method !== "POST" || !isInitializeRequest(body)) {
      return rpcError(res, 400, "No session. Start with an initialize request.");
    }

    // Bind the new session to a project and profile.
    const pathProject = decodeURIComponent(url.pathname.slice("/mcp".length).replace(/^\/+/, "").split("/")[0] ?? "");
    const wanted = pathProject || url.searchParams.get("project") || (principal.kind === "token" ? principal.projectId : null) || null;
    let projectId: string | null = null;
    // The stdio bridge passes what it found in the agent's folder: the
    // normalized git remote and (local only) the folder path.
    const path = via === "local" ? url.searchParams.get("path") : null;
    if (!wanted) {
      const remote = url.searchParams.get("remote");
      const hit = (remote && getProject(db, `git:${remote}`)) || (path && getProject(db, `path:${path}`)) || null;
      if (hit) projectId = hit.id;
    }
    if (wanted) {
      const project = getProject(db, wanted);
      if (!project) return rpcError(res, 404, `Unknown project "${wanted}".`);
      projectId = project.id;
    }
    if (principal.kind === "token" && principal.projectId && projectId && projectId !== principal.projectId) {
      return rpcError(res, 403, "This connection token is limited to another project.");
    }
    const profileWanted = url.searchParams.get("profile") || (principal.kind === "token" ? principal.profileSlug : null);
    const profile = projectId ? getProfile(db, projectId, profileWanted) : null;
    if (projectId && profileWanted && !profile) return rpcError(res, 404, `Unknown agent profile "${profileWanted}".`);

    // The bridge names its own process, so reconnecting does not look like another agent.
    const run = url.searchParams.get("run");
    const session: AgentSession = {
      id: "",
      run: run && /^[\w-]{8,64}$/.test(run) ? run : null,
      via,
      principal,
      projectId,
      profileSlug: profile?.slug ?? null,
      client: null,
      folder: path,
    };
    const server = this.buildServer(session);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        session.id = id;
        this.sessions.set(id, { session, transport, server });
        const t = new Date().toISOString();
        db.prepare(
          "INSERT OR REPLACE INTO agent_sessions (id, project_id, profile_slug, client, token_id, via, started_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ).run(id, session.projectId, session.profileSlug, null, principal.kind === "token" ? principal.tokenId : null, via, t, t);
      },
    });
    transport.onclose = () => {
      if (session.id && this.sessions.delete(session.id)) {
        db.prepare("UPDATE agent_sessions SET ended_at = ? WHERE id = ?").run(new Date().toISOString(), session.id);
      }
    };
    server.oninitialized = () => {
      const info = server.getClientVersion();
      session.client = info ? `${info.name}${info.version ? ` ${info.version}` : ""}`.slice(0, 80) : null;
      if (session.id) db.prepare("UPDATE agent_sessions SET client = ? WHERE id = ?").run(session.client, session.id);
    };
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  private buildServer(session: AgentSession): Server {
    const server = new Server({ name: "realmemory", version: VERSION }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const tool = this.tools.find((t) => t.name === request.params.name);
      if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }], isError: true };
      // Asked on every call, so pulling or pushing the plug counts at once, also for open sessions.
      if (this.opts.unplugged?.().includes(agentKey(session.client))) return { content: [{ type: "text", text: UNPLUGGED_ANSWER }], isError: true };
      try {
        const input = (request.params.arguments ?? {}) as Record<string, unknown>;
        const callId = callIdOf(request.params._meta);
        const given = new Delivery();
        const answer = await tool.handler(input, session, given, callId);
        if (DELIVERING_TOOLS.has(tool.name) || Object.keys(given.memories).length > 0) {
          try {
            recordDelivery(this.root.connection(), tool.name, session, callId, given);
          } catch {
            // The agent's answer matters more than the record of it.
          }
        }
        // The brain may have a question about something this agent just went through.
        const question = await this.opts.learning?.question(session, tool.name, callId).catch(() => null);
        const text = question ? `${answer}\n\n${question}` : answer;
        if (session.id) {
          const now = new Date().toISOString();
          this.root
            .connection()
            .prepare(
              "UPDATE agent_sessions SET calls = calls + 1, last_seen_at = ?, first_call_at = COALESCE(first_call_at, ?), last_tool = ?, project_id = ?, profile_slug = ? WHERE id = ?",
            )
            .run(now, now, tool.name, session.projectId, session.profileSlug, session.id);
        }
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
    return server;
  }

  /** Close every open session (service shutdown). */
  async closeAll(): Promise<void> {
    for (const live of [...this.sessions.values()]) {
      try {
        await live.transport.close();
      } catch {
        // ignore
      }
    }
    this.sessions.clear();
  }
}

/** The id Claude Code gives a tool call. Its session log carries the same one. */
function callIdOf(meta: Record<string, unknown> | undefined): string | null {
  const id = meta?.["claudecode/toolUseId"];
  return typeof id === "string" ? id : null;
}

function samePrincipal(a: Principal, b: Principal): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === "local" || (b.kind === "token" && a.tokenId === b.tokenId);
}
