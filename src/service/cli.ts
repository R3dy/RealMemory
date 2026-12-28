import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { VERSION } from "../version";
import { paths } from "./paths";
import { loadSettings, storeConfigFrom } from "./settings";
import { serviceStatus, startService, stopService, restartService, readState } from "./control";
import { autostartStatus, enableAutostart, disableAutostart } from "./autostart";
import { binPath, localSnippets, remoteSnippets } from "./client-config";
import { runBridge, findProjectRoot } from "./bridge";
import { runService } from "./daemon";
import { MemoryStore } from "../store";
import { createAccessToken, listAccessTokens, revokeAccessToken } from "./auth";
import { getProject, listProjects } from "./projects";

/** Subcommands handled here; anything else falls through to the legacy flags in bin.ts. */
export const SUBCOMMANDS = new Set(["serve", "start", "stop", "restart", "status", "enable", "disable", "logs", "open", "mcp", "connect", "token", "projects", "help", "version"]);

const HELP = `RealMemory ${VERSION}: long-term memory for coding agents.

Service
  realmemory start            Start the service in the background
  realmemory stop             Stop it
  realmemory restart          Stop, then start
  realmemory status [--json]  Is it running, where, and is automatic start on
  realmemory enable           Start automatically when you log in
  realmemory disable          Turn automatic start off (does not stop it)
  realmemory logs [-n 50]     Show the service log
  realmemory open             Start if needed and open the app in your browser
  realmemory serve            Run in the foreground (what start, systemd and launchd run)

Agents
  realmemory mcp [--project ID] [--profile SLUG]
                              stdio MCP bridge for agents on this machine (starts the service if needed)
  realmemory mcp --remote URL [--token-env VAR]
                              stdio bridge to a brain on another machine
  realmemory connect [--client NAME] [--remote URL]
                              Print connection settings for the project in this folder
  realmemory projects         List projects in this brain
  realmemory token create --label NAME [--project ID] [--profile SLUG]
  realmemory token list | token revoke ID

The app runs at http://127.0.0.1:9333 while the service is up. Settings and logs: ${paths.settings().replace(/settings\.json$/, "")}
`;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i !== -1 && i + 1 < args.length) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : undefined;
}

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch {
    // no browser opener; the URL is printed anyway
  }
}

function tail(file: string, lines: number): string {
  if (!existsSync(file)) return "(no log yet)";
  const size = statSync(file).size;
  const len = Math.min(size, 256 * 1024);
  const fd = openSync(file, "r");
  const buf = Buffer.alloc(len);
  readSync(fd, buf, 0, len, size - len);
  closeSync(fd);
  return buf.toString("utf8").split(/\r?\n/).slice(-lines - 1).join("\n");
}

async function withStore<T>(fn: (store: MemoryStore) => Promise<T> | T): Promise<T> {
  const store = new MemoryStore({ ...storeConfigFrom(loadSettings()), embeddingModel: null });
  await store.init();
  try {
    return await fn(store);
  } finally {
    await store.close();
  }
}

/** Run a CLI subcommand. Returns the process exit code. */
export async function runCli(argv: string[]): Promise<number> {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "help":
      process.stdout.write(HELP);
      return 0;
    case "version":
      process.stdout.write(`${VERSION}\n`);
      return 0;
    case "serve": {
      const managedBy = process.env.INVOCATION_ID ? "systemd" : process.env.XPC_SERVICE_NAME === "io.realhax.realmemory" ? "launchd" : args.includes("--detached") ? "detached" : "foreground";
      const port = flag(args, "--port");
      await runService({ managedBy, port: port ? Number(port) : undefined });
      return -1; // keep running
    }
    case "start": {
      const r = await startService();
      console.log(r.message);
      if (r.started || r.already) console.log(`App: ${r.status.url}`);
      return r.started || r.already ? 0 : 1;
    }
    case "stop": {
      const r = await stopService();
      console.log(r.message);
      if (r.wasRunning) console.log(`Start it again with: realmemory start   (or: node ${binPath()} start)`);
      return r.stopped ? 0 : 1;
    }
    case "restart": {
      const r = await restartService();
      console.log(r.message);
      return r.started ? 0 : 1;
    }
    case "status": {
      const st = await serviceStatus();
      const auto = autostartStatus();
      if (args.includes("--json")) {
        console.log(JSON.stringify({ ...st, autostart: auto, settings: paths.settings(), log: paths.log() }, null, 2));
      } else {
        console.log(st.running ? `running   ${st.url}  pid ${st.pid}  version ${st.version}${st.managedBy ? `  (${st.managedBy})` : ""}` : `stopped${st.stale ? " (cleaned up a stale state file)" : ""}. Start with: realmemory start`);
        console.log(`autostart ${auto.enabled ? "on" : "off"} (${auto.method})`);
        console.log(`settings  ${paths.settings()}`);
        console.log(`log       ${paths.log()}`);
      }
      return st.running ? 0 : 3;
    }
    case "enable": {
      const s = enableAutostart(process.execPath, binPath());
      console.log(`Automatic start is ${s.enabled ? "on" : "still off"} (${s.method}${s.file ? `: ${s.file}` : ""}).`);
      console.log(s.note);
      return s.enabled ? 0 : 1;
    }
    case "disable": {
      const s = disableAutostart();
      console.log(`Automatic start is ${s.enabled ? "still on" : "off"} (${s.method}). The running service was not stopped.`);
      return s.enabled ? 1 : 0;
    }
    case "logs":
      console.log(tail(paths.log(), Number(flag(args, "-n") ?? 60)));
      return 0;
    case "open": {
      const r = await startService();
      if (!r.started && !r.already) {
        console.error(r.message);
        return 1;
      }
      console.log(`Opening ${r.status.url}`);
      openBrowser(r.status.url);
      return 0;
    }
    case "mcp":
      await runBridge({
        project: flag(args, "--project"),
        profile: flag(args, "--profile"),
        remote: flag(args, "--remote"),
        tokenEnv: flag(args, "--token-env"),
        autoStart: args.includes("--no-autostart") ? false : undefined,
      });
      return -1;
    case "connect": {
      const client = flag(args, "--client");
      const remote = flag(args, "--remote");
      const { marker } = findProjectRoot(process.cwd());
      const projectId = flag(args, "--project") ?? marker?.projectId;
      const profile = flag(args, "--profile") ?? marker?.defaultProfile;
      const snippets = remote && projectId ? remoteSnippets({ baseUrl: remote, projectId, profile }) : localSnippets({ projectId, profile });
      if (!projectId) console.log("No .realmemory/project.json here, so these settings let the agent pick a project with select_project. Onboard the folder in the app to pin it.\n");
      for (const s of snippets.filter((x) => !client || x.client === client)) {
        console.log(`## ${s.label}  (${s.where})\n${s.code}\n${s.instructions}\n`);
      }
      return 0;
    }
    case "projects":
      return withStore((store) => {
        const rows = listProjects(store.connection());
        if (!rows.length) console.log("No projects yet. Onboard one in the app.");
        for (const p of rows) console.log(`${p.id}  ${p.name}  (${p.kind}, ${p.memories} memories)  profiles: ${p.profiles.map((f) => f.slug).join(", ") || "-"}`);
        return 0;
      });
    case "token": {
      const sub = args[0];
      return withStore((store) => {
        const db = store.connection();
        if (sub === "create") {
          const projectId = flag(args, "--project") ?? null;
          if (projectId && !getProject(db, projectId)) {
            console.error(`Unknown project ${projectId}`);
            return 1;
          }
          const r = createAccessToken(db, { label: flag(args, "--label") ?? "CLI token", projectId: projectId ? getProject(db, projectId)!.id : null, profileSlug: flag(args, "--profile") ?? null });
          console.log(`${r.token}\n\nShown once. Token id ${r.info.id}. Revoke with: realmemory token revoke ${r.info.id}`);
          return 0;
        }
        if (sub === "revoke" && args[1]) {
          const ok = revokeAccessToken(db, args[1]);
          console.log(ok ? `Revoked ${args[1]}.` : `No active token ${args[1]}.`);
          return ok ? 0 : 1;
        }
        for (const t of listAccessTokens(db)) console.log(`${t.id}  ${t.label}  project ${t.projectId ?? "any"}  ${t.revokedAt ? "revoked" : `last used ${t.lastUsedAt ?? "never"}`}`);
        return 0;
      });
    }
    default:
      process.stdout.write(HELP);
      return 1;
  }
}

/** For tests: the state file contents, if the service is up. */
export function currentState(): unknown {
  const s = readState();
  return s ? JSON.parse(readFileSync(paths.state(), "utf8")) : null;
}
