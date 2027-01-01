import { createServer as createHttpServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { homedir, hostname, networkInterfaces, platform } from "node:os";
import { join, resolve, dirname } from "node:path";
import { spawn } from "node:child_process";
import { MemoryStore } from "../store";
import { VERSION } from "../version";
import { startBrowserServer } from "../browser/server";
import { commandGuard, readBody, hostAllowed, DEFAULT_ALLOWED_HOSTS } from "../browser/local-api";
import { callSummaryProvider } from "../summarize";
import { McpHttpService } from "./mcp-http";
import { loadOrInitSettings, saveSettings, storeConfigFrom, publicSettings, applySettingsPatch, processingProvider, type ServiceSettings } from "./settings";
import { writeState, clearState, readState, pidAlive, ping } from "./control";
import { LearningService } from "./learning";
import { listAgents } from "./agents";
import { runMaintenance, lastMaintenance, scheduleFirstMaintenance } from "./maintenance";
import { autostartStatus, enableAutostart, disableAutostart } from "./autostart";
import { createAccessToken, listAccessTokens, revokeAccessToken, localToken } from "./auth";
import { listProjects, getProject, listProfiles, upsertProfile, updateProject, type ProjectKind } from "./projects";
import { scanSource, startOnboarding, getIngestJob, previewInstructionFiles, writeInstructionFiles, defaultProfile, DEFAULT_INGEST, PROJECT_KINDS, type IngestOptions } from "./onboarding";
import { localSnippets, remoteSnippets, binPath } from "./client-config";
import { paths } from "./paths";
import type { InhibitionLevel } from "../reflex";

/** Options for {@link runService}. */
export interface RunServiceOptions {
  /** How the process was started (shown in status). */
  managedBy?: "systemd" | "launchd" | "detached" | "foreground";
  /** Override the UI/MCP port (default: settings.port). */
  port?: number;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store" });
  res.end(json);
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strList = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) out.push(a.address);
  }
  return out;
}

/**
 * Run the RealMemory service in this process: open the brain once, serve
 * the app and MCP on 127.0.0.1, optionally serve MCP to other machines on
 * the remote listener, and run background maintenance. Resolves when the
 * service is listening; the process then stays up until SIGINT/SIGTERM or
 * a Stop from the app.
 */
export async function runService(opts: RunServiceOptions = {}): Promise<void> {
  let settings: ServiceSettings = loadOrInitSettings();
  const port = opts.port ?? settings.port;

  // One service per home: refuse to start a second one.
  const prev = readState();
  if (prev && prev.pid !== process.pid && pidAlive(prev.pid) && (await ping(prev.port))) {
    throw new Error(`RealMemory is already running (pid ${prev.pid}) at http://127.0.0.1:${prev.port}.`);
  }

  const root = new MemoryStore(storeConfigFrom(settings));
  await root.init();
  // Host names the app answers to (`allowedHosts` in realmemory.json), e.g. a `tailscale serve` name.
  const allowedHosts = root.settings.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;
  localToken(); // make sure the bridge and CLI have a token to read

  const inhibition = (): InhibitionLevel => (root.settings.brain?.inhibition as InhibitionLevel | undefined) ?? "block";
  const learning = new LearningService(root);
  const mcp = new McpHttpService(root, { inhibition, learning, unplugged: () => settings.unpluggedAgents });
  const startedAt = new Date().toISOString();
  let restartRequired: string[] = [];
  let remoteServer: Server | null = null;
  let remoteState: { listening: boolean; error: string | null; url: string | null } = { listening: false, error: null, url: null };
  let maintenanceTimer: NodeJS.Timeout | null = null;

  const brain = () => ({ brainId: settings.brainId, brainName: settings.brainName });
  const remoteBase = (): string | null => {
    if (!settings.remote.enabled) return null;
    if (settings.remote.publicUrl) return settings.remote.publicUrl;
    const proto = settings.remote.tlsCert && settings.remote.tlsKey ? "https" : "http";
    const host = settings.remote.host === "0.0.0.0" || settings.remote.host === "::" ? (lanAddresses()[0] ?? "127.0.0.1") : settings.remote.host;
    return `${proto}://${host}:${settings.remote.port}`;
  };

  // ---------------------------------------------------------------- remote
  const startRemote = async (): Promise<void> => {
    if (remoteServer) {
      await new Promise<void>((r) => remoteServer!.close(() => r()));
      remoteServer = null;
    }
    remoteState = { listening: false, error: null, url: null };
    if (!settings.remote.enabled) return;
    const handler = (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? "/", "http://remote");
      if (url.pathname === "/healthz") return sendJson(res, 200, { ok: true, service: "realmemory" });
      if (McpHttpService.matches(url.pathname)) {
        mcp.handle(req, res, "remote").catch((e) => sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) }));
        return;
      }
      sendJson(res, 404, { error: "Only /mcp is served on the remote listener. The app is available on the machine running RealMemory." });
    };
    let srv: Server;
    try {
      srv =
        settings.remote.tlsCert && settings.remote.tlsKey
          ? createHttpsServer({ cert: readFileSync(settings.remote.tlsCert), key: readFileSync(settings.remote.tlsKey) }, handler)
          : createHttpServer(handler);
    } catch (e) {
      remoteState.error = `TLS files could not be read: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    await new Promise<void>((resolveListen) => {
      srv.once("error", (err: NodeJS.ErrnoException) => {
        remoteState.error = err.code === "EADDRINUSE" ? `Port ${settings.remote.port} is in use.` : err.message;
        resolveListen();
      });
      srv.listen(settings.remote.port, settings.remote.host, () => {
        remoteServer = srv;
        remoteState = { listening: true, error: null, url: remoteBase() };
        console.error(`[realmemory] remote MCP listening on ${settings.remote.host}:${settings.remote.port}${settings.remote.tlsCert ? " (TLS)" : " (plain HTTP: use a VPN, SSH tunnel or TLS)"}`);
        resolveListen();
      });
    });
  };

  // ------------------------------------------------------------ maintenance
  const scheduleMaintenance = () => {
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    maintenanceTimer = null;
    if (!settings.maintenance.enabled) return;
    maintenanceTimer = setInterval(() => void runMaintenance(root, { useModel: settings.maintenance.useModel }).catch(() => undefined), settings.maintenance.intervalHours * 3600_000);
    maintenanceTimer.unref();
  };

  // --------------------------------------------------------------- shutdown
  let stopping = false;
  const shutdown = async (code = 0): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.error("[realmemory] service stopping");
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    await Promise.race([learning.stop(), new Promise((r) => setTimeout(r, 2000))]).catch(() => undefined);
    try {
      await mcp.closeAll();
    } catch {
      // ignore
    }
    try {
      remoteServer?.close();
      http.close();
    } catch {
      // ignore
    }
    clearState(process.pid);
    try {
      await root.close();
    } catch {
      // ignore
    }
    process.exit(code);
  };

  // ------------------------------------------------------------- local API
  const serviceRead = async (pathname: string, url: URL, res: ServerResponse): Promise<boolean> => {
    const db = root.connection();
    if (pathname === "/api/service/status") {
      const memories = (db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'").get() as { c: number }).c;
      sendJson(res, 200, {
        running: true,
        pid: process.pid,
        version: VERSION,
        startedAt,
        uptimeSeconds: Math.round(process.uptime()),
        port,
        url: `http://127.0.0.1:${port}`,
        managedBy: opts.managedBy ?? "foreground",
        brain: brain(),
        storagePath: settings.storagePath,
        memories,
        projects: listProjects(db).length,
        openSessions: mcp.openSessions,
        remote: { ...settings.remote, tlsKey: settings.remote.tlsKey ? "set" : undefined, ...remoteState, base: remoteBase(), lan: lanAddresses() },
        autostart: autostartStatus(),
        maintenance: { ...settings.maintenance, last: await lastMaintenance(root) },
        restartRequired,
        files: { home: dirname(paths.settings()), settings: paths.settings(), log: paths.log(), bin: binPath() },
        host: hostname(),
        platform: platform(),
        node: process.version,
        commands: { start: `node ${binPath()} start`, stop: `node ${binPath()} stop`, status: `node ${binPath()} status` },
      });
      return true;
    }
    if (pathname === "/api/service/settings") {
      sendJson(res, 200, { settings: publicSettings(settings), restartRequired });
      return true;
    }
    if (pathname === "/api/service/projects") {
      sendJson(res, 200, { projects: listProjects(db), kinds: PROJECT_KINDS, defaultIngest: DEFAULT_INGEST });
      return true;
    }
    const pm = pathname.match(/^\/api\/service\/projects\/([A-Za-z0-9_-]+)$/);
    if (pm) {
      const project = getProject(db, pm[1]);
      if (!project) return sendJson(res, 404, { error: "Project not found." }), true;
      const sessions = db.prepare("SELECT * FROM agent_sessions WHERE project_id = ? ORDER BY last_seen_at DESC LIMIT 20").all(project.id);
      const jobs = db.prepare("SELECT id, status, progress, error, created_at, finished_at FROM ingest_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 5").all(project.id);
      const memories = (db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id) as { c: number }).c;
      const recent = db
        .prepare("SELECT id, content, type, created_at, metadata FROM memories WHERE status = 'active' AND project_id = ? ORDER BY created_at DESC LIMIT 12")
        .all(project.id)
        .map((r) => {
          let meta: Record<string, unknown> = {};
          try {
            meta = JSON.parse(String(r.metadata ?? "{}"));
          } catch {
            // ignore
          }
          return { id: r.id, content: r.content, type: r.type, createdAt: r.created_at, reportKind: meta.reportKind ?? null, client: meta.client ?? null };
        });
      sendJson(res, 200, { project, profiles: listProfiles(db, project.id), memories, sessions, jobs, recent, defaultProfile: defaultProfile(project.kind, project.name) });
      return true;
    }
    const jm = pathname.match(/^\/api\/service\/ingest\/([A-Za-z0-9_-]+)$/);
    if (jm) {
      const job = getIngestJob(root, jm[1]);
      sendJson(res, job ? 200 : 404, job ?? { error: "Job not found." });
      return true;
    }
    if (pathname === "/api/service/tokens") {
      sendJson(res, 200, { tokens: listAccessTokens(db) });
      return true;
    }
    if (pathname === "/api/service/learning") {
      sendJson(res, 200, { enabled: settings.learning.readSessionLogs, ...learning.status() });
      return true;
    }
    if (pathname === "/api/service/sessions") {
      sendJson(res, 200, { sessions: db.prepare("SELECT * FROM agent_sessions ORDER BY last_seen_at DESC LIMIT 50").all(), open: mcp.openSessions });
      return true;
    }
    if (pathname === "/api/service/agents") {
      sendJson(res, 200, { agents: listAgents(db, mcp.openByAgent(), settings.unpluggedAgents) });
      return true;
    }
    if (pathname === "/api/service/connect") {
      const projectId = url.searchParams.get("project") ?? "";
      const project = projectId ? getProject(db, projectId) : null;
      const profile = url.searchParams.get("profile") || null;
      const pin = url.searchParams.get("pin") === "1";
      const base = remoteBase();
      sendJson(res, 200, {
        local: localSnippets({ projectId: project?.id, profile: profile ?? undefined, pin }),
        remote: base && project ? remoteSnippets({ baseUrl: base, projectId: project.id, profile }) : null,
        remoteEnabled: settings.remote.enabled,
        remoteBase: base,
        remoteListening: remoteState.listening,
        remoteError: remoteState.error,
      });
      return true;
    }
    if (pathname === "/api/service/fs") {
      // Folder picker for onboarding: lists sub-folders only, on this machine only.
      const p = resolve(url.searchParams.get("path") || homedir());
      try {
        const entries = readdirSync(p, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
          .map((e) => e.name)
          .sort((a, b) => a.localeCompare(b))
          .slice(0, 500);
        const markers = { git: existsSync(join(p, ".git")), realmemory: existsSync(join(p, ".realmemory", "project.json")) };
        sendJson(res, 200, { path: p, parent: dirname(p) === p ? null : dirname(p), entries, markers });
      } catch (e) {
        sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) });
      }
      return true;
    }
    return false;
  };

  const serviceCommand = async (name: string, b: Record<string, unknown>): Promise<unknown> => {
    const db = root.connection();
    switch (name) {
      case "service-scan":
        return scanSource(root, str(b.path).trim() || ".");
      case "service-onboard": {
        const kind = (PROJECT_KINDS.includes(str(b.kind) as ProjectKind) ? str(b.kind) : "codebase") as ProjectKind;
        const prof = (b.profile ?? {}) as Record<string, unknown>;
        const ingest = { ...DEFAULT_INGEST, ...((b.ingest ?? {}) as Partial<IngestOptions>) };
        ingest.maxDocs = Math.min(200, Math.max(0, Number(ingest.maxDocs) || 0));
        const name = str(b.name).trim();
        const defaults = defaultProfile(kind, name || "this project");
        const r = startOnboarding(
          root,
          {
            path: str(b.path),
            name,
            kind,
            purpose: str(b.purpose),
            ingest,
            projectId: str(b.projectId) || null,
            profile: {
              slug: str(prof.slug) || defaults.slug,
              name: str(prof.name) || defaults.name,
              role: str(prof.role) || defaults.role,
              principles: Array.isArray(prof.principles) ? strList(prof.principles) : defaults.principles,
              preferences: Array.isArray(prof.preferences) ? strList(prof.preferences) : defaults.preferences,
            },
          },
          processingProvider(settings),
        );
        return r;
      }
      case "service-preview-files":
        return previewInstructionFiles(root, str(b.projectId), str(b.profile) || null, brain());
      case "service-write-files": {
        const files = Array.isArray(b.files) ? (b.files as Array<Record<string, unknown>>).map((f) => ({ name: str(f.name), content: str(f.content) })) : [];
        return writeInstructionFiles(root, str(b.projectId), files, brain(), str(b.profile) || null);
      }
      case "service-project-update":
        return updateProject(db, str(b.projectId), { name: str(b.name) || undefined, purpose: typeof b.purpose === "string" ? b.purpose : undefined, kind: (PROJECT_KINDS.includes(str(b.kind) as ProjectKind) ? str(b.kind) : undefined) as ProjectKind | undefined });
      case "service-profile-save":
        if (!getProject(db, str(b.projectId))) throw new Error("Project not found.");
        return upsertProfile(db, str(b.projectId), { slug: str(b.slug) || undefined, name: str(b.name), role: str(b.role), principles: strList(b.principles), preferences: strList(b.preferences) });
      case "service-settings": {
        const next = applySettingsPatch(settings, (b.patch ?? {}) as Record<string, unknown>);
        const embedChanged = JSON.stringify(next.embedding) !== JSON.stringify(settings.embedding);
        const remoteChanged = JSON.stringify(next.remote) !== JSON.stringify(settings.remote);
        saveSettings(next);
        settings = next;
        root.patchConfig({ summaryProvider: processingProvider(settings) });
        if (embedChanged && !restartRequired.includes("embedding")) restartRequired = [...restartRequired, "embedding"];
        if (remoteChanged) await startRemote();
        scheduleMaintenance();
        if (settings.learning.readSessionLogs) learning.start();
        else await learning.stop();
        return { settings: publicSettings(settings), restartRequired, remote: remoteState };
      }
      case "service-test-model": {
        const provider = processingProvider(settings);
        if (!provider) throw new Error("No processing model is configured (choose a provider, model and key first).");
        const t0 = Date.now();
        const text = await callSummaryProvider(provider, 'Reply with exactly this JSON and nothing else: {"ok": true}');
        return { ok: true, ms: Date.now() - t0, sample: text.slice(0, 200), model: provider.model };
      }
      case "service-agent-plug": {
        const key = str(b.agent).trim().toLowerCase();
        if (!key || key.length > 80) throw new Error("Name the agent.");
        const others = settings.unpluggedAgents.filter((k) => k !== key);
        settings = { ...settings, unpluggedAgents: b.plugged === false ? [...others, key] : others };
        saveSettings(settings);
        return { agent: key, plugged: b.plugged !== false };
      }
      case "service-token-create": {
        const projectId = str(b.projectId) || null;
        if (projectId && !getProject(db, projectId)) throw new Error("Project not found.");
        const r = createAccessToken(db, { label: str(b.label), projectId, profileSlug: str(b.profile) || null });
        const base = remoteBase();
        return { ...r, remote: base && projectId ? remoteSnippets({ baseUrl: base, projectId, profile: str(b.profile) || null }) : null, remoteBase: base };
      }
      case "service-token-revoke":
        return { revoked: revokeAccessToken(db, str(b.id)) };
      case "service-learning-erase":
        await learning.erase();
        return { erased: true };
      case "service-learning-forget":
        if (!(await learning.forget(str(b.id), str(b.text)))) throw new Error("This lesson changed or is gone. Look at the list again.");
        return { forgotten: true };
      case "service-maintenance-run":
        return runMaintenance(root, { useModel: settings.maintenance.useModel });
      case "service-autostart":
        return b.enabled === true ? enableAutostart(process.execPath, binPath()) : disableAutostart();
      case "service-restart": {
        // A detached helper runs `realmemory restart`, which stops this process and starts a new one.
        const child = spawn(process.execPath, [binPath(), "restart"], { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
        child.unref();
        return { restarting: true };
      }
      case "service-stop":
        setTimeout(() => void shutdown(0), 250);
        return { stopping: true, startCommand: `node ${binPath()} start` };
      default:
        return undefined;
    }
  };

  const extraHandler = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    const pathname = url.pathname;
    if (McpHttpService.matches(pathname)) {
      await mcp.handle(req, res, "local");
      return true;
    }
    if (pathname === "/api/service/ping") {
      if (!hostAllowed(req, allowedHosts)) return sendJson(res, 421, { error: "Host not allowed." }), true;
      sendJson(res, 200, { ok: true, pid: process.pid, version: VERSION, brainId: settings.brainId });
      return true;
    }
    if (pathname.startsWith("/api/service/")) {
      // Never cross-origin readable (no CORS headers) and allowed Host names only.
      if (!hostAllowed(req, allowedHosts)) return sendJson(res, 421, { error: "Host not allowed." }), true;
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method Not Allowed" }), true;
      const site = req.headers["sec-fetch-site"];
      if (site && site !== "same-origin" && site !== "none") return sendJson(res, 403, { error: "Cross-site request refused." }), true;
      try {
        if (await serviceRead(pathname, url, res)) return true;
      } catch (e) {
        sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) });
        return true;
      }
      sendJson(res, 404, { error: "Not Found" });
      return true;
    }
    if (pathname.startsWith("/api/command/service-")) {
      const refused = commandGuard(req, allowedHosts);
      if (refused) return sendJson(res, 403, { error: refused }), true;
      let body: Record<string, unknown>;
      try {
        body = await readBody(req);
      } catch (e) {
        return sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) }), true;
      }
      try {
        const out = await serviceCommand(pathname.slice("/api/command/".length), body);
        if (out === undefined) sendJson(res, 404, { error: "Unknown command." });
        else sendJson(res, 200, out);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        sendJson(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
      }
      return true;
    }
    return false;
  };

  const http: Server = await new Promise<Server>((resolveListen, reject) => {
    const srv = startBrowserServer(root, {
      port,
      ownLifecycle: false,
      allowedHosts,
      extraHandler,
      onError: (err) => reject(err.code === "EADDRINUSE" ? new Error(`Port ${port} is in use. Is another RealMemory (or an agent's old built-in UI) running? Stop it, or change "port" in ${paths.settings()}.`) : err),
      onListening: () => resolveListen(srv),
    });
  }).catch(async (e: unknown) => {
    await root.close();
    throw e;
  });

  writeState({ pid: process.pid, port, url: `http://127.0.0.1:${port}`, version: VERSION, startedAt, brainId: settings.brainId, managedBy: opts.managedBy ?? "foreground" });
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));
  if (process.platform !== "win32") process.on("SIGHUP", () => void shutdown(0));

  await startRemote();
  scheduleMaintenance();
  scheduleFirstMaintenance(root, () => settings.maintenance.enabled, { useModel: () => settings.maintenance.useModel });
  if (settings.learning.readSessionLogs) learning.start();
  console.error(`[realmemory] service ${VERSION} ready: app and MCP at http://127.0.0.1:${port} (brain ${settings.brainName}, store ${settings.storagePath})`);
}

/** True if a file path exists and is a directory. */
export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
