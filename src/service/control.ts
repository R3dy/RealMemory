import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync, rmSync, writeFileSync, closeSync } from "node:fs";
import { request } from "node:http";
import { ensureHome, paths } from "./paths";
import { loadSettings } from "./settings";
import { binPath } from "./client-config";
import { managerCommand } from "./autostart";

/** What the running service writes to `<home>/run/service.json`. */
export interface ServiceState {
  pid: number;
  port: number;
  url: string;
  version: string;
  startedAt: string;
  brainId: string;
  managedBy: "systemd" | "launchd" | "detached" | "foreground";
}

/** Read the state file, if any. */
export function readState(): ServiceState | null {
  try {
    return JSON.parse(readFileSync(paths.state(), "utf8")) as ServiceState;
  } catch {
    return null;
  }
}

/** Write the state file (service side). */
export function writeState(s: ServiceState): void {
  ensureHome();
  writeFileSync(paths.state(), JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
}

/** Remove the state file if it still belongs to `pid`. */
export function clearState(pid: number): void {
  const s = readState();
  if (s && s.pid === pid) rmSync(paths.state(), { force: true });
}

/** True when a process with this pid exists. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Ask the service on `port` who it is. Resolves null when nothing answers. */
export function ping(port: number, timeoutMs = 1500): Promise<{ ok: boolean; pid: number; version: string; brainId: string } | null> {
  return new Promise((resolve) => {
    const req = request({ host: "127.0.0.1", port, path: "/api/service/ping", method: "GET", timeout: timeoutMs, headers: { Host: `127.0.0.1:${port}` } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          const v = JSON.parse(data) as { ok: boolean; pid: number; version: string; brainId: string };
          resolve(v && v.ok ? v : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.on("error", () => resolve(null));
    req.end();
  });
}

/** Status as `realmemory status` reports it. */
export interface ServiceStatus {
  running: boolean;
  pid: number | null;
  port: number;
  url: string;
  version: string | null;
  startedAt: string | null;
  managedBy: ServiceState["managedBy"] | null;
  stale: boolean;
}

/** Work out whether the service is running (state file + a live ping). */
export async function serviceStatus(): Promise<ServiceStatus> {
  const settings = loadSettings();
  const st = readState();
  const port = st?.port ?? settings.port;
  const pong = await ping(port);
  if (pong) {
    return { running: true, pid: pong.pid, port, url: `http://127.0.0.1:${port}`, version: pong.version, startedAt: st?.pid === pong.pid ? st.startedAt : null, managedBy: st?.pid === pong.pid ? st.managedBy : null, stale: false };
  }
  return { running: false, pid: null, port, url: `http://127.0.0.1:${port}`, version: null, startedAt: null, managedBy: null, stale: !!st && !pidAlive(st.pid) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until the service answers (or the deadline passes). */
export async function waitUntilUp(port: number, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await ping(port, 800)) return true;
    await sleep(300);
  }
  return false;
}

/**
 * Start the service in the background. Uses the service manager when
 * automatic start is set up with systemd (so the two never fight over the
 * process), otherwise spawns a detached `realmemory serve` that outlives the
 * terminal, the browser and any agent. Output goes to `<home>/run/service.log`.
 */
export async function startService(opts: { timeoutMs?: number } = {}): Promise<{ started: boolean; already: boolean; status: ServiceStatus; message: string }> {
  const before = await serviceStatus();
  if (before.running) return { started: false, already: true, status: before, message: `RealMemory is already running at ${before.url} (pid ${before.pid}).` };
  if (before.stale) rmSync(paths.state(), { force: true });
  ensureHome();
  const settings = loadSettings();
  if (!managerCommand("start")) {
    const log = openSync(paths.log(), "a");
    const child = spawn(process.execPath, [binPath(), "serve", "--detached"], {
      detached: true,
      stdio: ["ignore", log, log],
      windowsHide: true,
      env: process.env,
    });
    child.unref();
    closeSync(log);
  }
  const up = await waitUntilUp(settings.port, opts.timeoutMs ?? 90_000);
  const status = await serviceStatus();
  return {
    started: up,
    already: false,
    status,
    message: up ? `RealMemory is running at ${status.url} (pid ${status.pid}).` : `RealMemory did not answer on port ${settings.port}. See the log: ${paths.log()}`,
  };
}

/** Stop the service. Waits for it to exit; force-kills after `timeoutMs`. */
export async function stopService(opts: { timeoutMs?: number } = {}): Promise<{ stopped: boolean; wasRunning: boolean; message: string }> {
  const st = await serviceStatus();
  if (!st.running || !st.pid) {
    if (st.stale) rmSync(paths.state(), { force: true });
    return { stopped: true, wasRunning: false, message: "RealMemory is not running." };
  }
  const pid = st.pid;
  if (!(st.managedBy === "systemd" && managerCommand("stop"))) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  const end = Date.now() + (opts.timeoutMs ?? 10_000);
  while (Date.now() < end && pidAlive(pid)) await sleep(150);
  if (pidAlive(pid)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // gone
    }
    await sleep(300);
  }
  if (existsSync(paths.state())) clearState(pid);
  return { stopped: !pidAlive(pid), wasRunning: true, message: pidAlive(pid) ? `Could not stop pid ${pid}.` : `Stopped RealMemory (pid ${pid}).` };
}

/** Stop, then start. */
export async function restartService(): Promise<{ started: boolean; message: string }> {
  const st = await serviceStatus();
  if (st.running && st.managedBy === "systemd" && managerCommand("restart")) {
    const up = await waitUntilUp(st.port, 90_000);
    return { started: up, message: up ? "Restarted RealMemory (systemd)." : "systemd restarted RealMemory but it is not answering yet." };
  }
  await stopService();
  const r = await startService();
  return { started: r.started, message: r.message };
}
