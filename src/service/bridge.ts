import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { localToken } from "./auth";
import { loadSettings } from "./settings";
import { ping, startService } from "./control";
import { readMarker, readGitRemote, normalizeGitRemote } from "./projects";

/** Options for the stdio bridge (`realmemory mcp`). */
export interface BridgeOptions {
  project?: string;
  profile?: string;
  /** Connect to a brain on another machine instead of the local service. */
  remote?: string;
  /** Environment variable holding the connection token for `remote`. */
  tokenEnv?: string;
  /** Start the local service if it is not running (default: settings.bridgeAutoStart). */
  autoStart?: boolean;
  cwd?: string;
}

const log = (msg: string) => process.stderr.write(`[realmemory mcp] ${msg}\n`);

/** Walk up from `start` looking for `.realmemory/project.json` or a `.git` folder. */
export function findProjectRoot(start: string): { root: string; marker: ReturnType<typeof readMarker> } {
  let cur = resolve(start);
  let gitRoot: string | null = null;
  for (let i = 0; i < 40; i++) {
    const marker = readMarker(cur);
    if (marker) return { root: cur, marker };
    if (!gitRoot && existsSync(join(cur, ".git"))) gitRoot = cur;
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return { root: gitRoot ?? resolve(start), marker: null };
}

/** Build the MCP URL the bridge connects to, with the project hints it found. */
export function bridgeUrl(base: string, opts: BridgeOptions, local: boolean): URL {
  const cwd = opts.cwd ?? process.cwd();
  const { root, marker } = findProjectRoot(cwd);
  const project = opts.project ?? process.env.REALMEMORY_PROJECT ?? marker?.projectId;
  const profile = opts.profile ?? process.env.REALMEMORY_PROFILE ?? marker?.defaultProfile;
  const url = new URL(`${base.replace(/\/+$/, "")}/mcp${project ? `/${encodeURIComponent(project)}` : ""}`);
  if (profile) url.searchParams.set("profile", profile);
  if (!project) {
    const remote = readGitRemote(root);
    const norm = remote ? normalizeGitRemote(remote) : null;
    if (norm) url.searchParams.set("remote", norm);
    if (local) url.searchParams.set("path", root);
  }
  return url;
}

/**
 * The stdio bridge. An agent launches `realmemory mcp` as an ordinary stdio
 * MCP server; the bridge relays every message to the RealMemory service over
 * HTTP. It starts the service when it is down, and when the service restarts
 * mid-session it opens a new session and replays the handshake, so the agent
 * keeps working without a restart of its own.
 */
export async function runBridge(opts: BridgeOptions = {}): Promise<void> {
  const settings = loadSettings();
  const local = !opts.remote;
  let base: string;
  let token: string;
  if (local) {
    base = `http://127.0.0.1:${settings.port}`;
    token = localToken();
    const autoStart = opts.autoStart ?? settings.bridgeAutoStart;
    if (!(await ping(settings.port))) {
      if (!autoStart) {
        log(`RealMemory is not running. Start it with: realmemory start`);
      } else {
        log("RealMemory is not running; starting it");
        const r = await startService();
        log(r.message);
      }
    }
  } else {
    base = opts.remote!;
    const envName = opts.tokenEnv ?? "REALMEMORY_TOKEN";
    token = process.env[envName] ?? "";
    if (!token) {
      log(`Set ${envName} to a connection token created in the RealMemory app (Connect).`);
      process.exit(2);
    }
  }
  const url = bridgeUrl(base, opts, local);
  // One bridge is one agent at work, however often it has to reconnect.
  url.searchParams.set("run", randomUUID());
  log(`relaying to ${url.origin}${url.pathname}`);

  const stdio = new StdioServerTransport();
  let http: StreamableHTTPClientTransport;
  let initMsg: JSONRPCMessage | null = null;
  let initialized: JSONRPCMessage | null = null;
  let replaying: Promise<void> | null = null;
  let seq = 0;

  const makeHttp = (onMsg: (m: JSONRPCMessage) => void) => {
    const t = new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    t.onmessage = onMsg;
    t.onerror = (e) => log(`connection error: ${e.message}`);
    return t;
  };
  const forward = (m: JSONRPCMessage) => void stdio.send(m).catch(() => undefined);
  http = makeHttp(forward);
  await http.start();

  // Open a fresh session and replay initialize + initialized, swallowing the replayed response.
  const reconnect = async (): Promise<void> => {
    if (!initMsg) return;
    try {
      await http.close();
    } catch {
      // ignore
    }
    if (local && !(await ping(settings.port))) {
      if (opts.autoStart ?? settings.bridgeAutoStart) await startService();
    }
    const replayId = `realmemory-reinit-${++seq}`;
    await new Promise<void>((done, fail) => {
      const t = makeHttp((m) => {
        if ("id" in m && m.id === replayId) {
          t.onmessage = forward;
          done();
          return;
        }
        forward(m);
      });
      http = t;
      t.start()
        .then(() => t.send({ ...(initMsg as object), id: replayId } as JSONRPCMessage))
        .catch(fail);
      setTimeout(() => fail(new Error("timed out re-initializing")), 30_000).unref();
    });
    if (initialized) await http.send(initialized);
    log("reconnected to RealMemory with a new session");
  };

  const send = async (m: JSONRPCMessage): Promise<void> => {
    if ("method" in m && m.method === "initialize") initMsg = m;
    if ("method" in m && m.method === "notifications/initialized") initialized = m;
    if (replaying) await replaying.catch(() => undefined);
    try {
      await http.send(m);
    } catch (e) {
      const code = (e as { code?: number }).code;
      const msg = e instanceof Error ? e.message : String(e);
      const lost = code === 404 || /ECONNREFUSED|fetch failed|Session not found|socket hang up/i.test(msg);
      if (lost && initMsg && !("method" in m && m.method === "initialize")) {
        replaying = reconnect();
        try {
          await replaying;
        } finally {
          replaying = null;
        }
        await http.send(m);
        return;
      }
      log(`request failed: ${msg}`);
      if ("id" in m && m.id !== undefined && "method" in m) {
        forward({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: `RealMemory is unreachable: ${msg}. Ask the user to run \`realmemory start\`.` } });
      }
    }
  };

  stdio.onmessage = (m) => void send(m);
  stdio.onclose = () => {
    void http.terminateSession().catch(() => undefined);
    void http.close().finally(() => process.exit(0));
  };
  await stdio.start();
  // When the agent exits, stdin closes: end the session and exit. The service keeps running.
  process.stdin.on("end", () => stdio.onclose?.());
}
