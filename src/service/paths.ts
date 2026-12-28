import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync } from "node:fs";

/**
 * Where RealMemory keeps its own files: settings, the local access token, the
 * service state file and log. `REALMEMORY_HOME` overrides it (tests, a second
 * brain on one machine). Defaults: `%APPDATA%\realmemory` on Windows,
 * `$XDG_CONFIG_HOME/realmemory` or `~/.config/realmemory` elsewhere.
 */
export function realmemoryHome(): string {
  if (process.env.REALMEMORY_HOME) return process.env.REALMEMORY_HOME;
  if (process.platform === "win32" && process.env.APPDATA) return join(process.env.APPDATA, "realmemory");
  const xdg = process.env.XDG_CONFIG_HOME;
  return join(xdg && xdg.length > 0 ? xdg : join(homedir(), ".config"), "realmemory");
}

/** Create the RealMemory home (mode 0700) and return it. */
export function ensureHome(): string {
  const dir = realmemoryHome();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "run"), { recursive: true, mode: 0o700 });
  return dir;
}

/** Path helpers for the files under the RealMemory home. */
export const paths = {
  settings: () => join(realmemoryHome(), "settings.json"),
  localToken: () => join(realmemoryHome(), "local-token"),
  state: () => join(realmemoryHome(), "run", "service.json"),
  log: () => join(realmemoryHome(), "run", "service.log"),
};

/** Expand a leading `~` to the home directory. */
export function expandHome(p: string): string {
  return p.startsWith("~") ? join(homedir(), p.slice(1)) : p;
}
