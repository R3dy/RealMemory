import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { paths } from "./paths";

/** How automatic start is (or would be) set up on this machine. */
export interface AutostartStatus {
  platform: NodeJS.Platform;
  method: "systemd-user" | "xdg-autostart" | "launchd" | "windows-task" | "none";
  enabled: boolean;
  file: string | null;
  note: string;
}

const UNIT = "realmemory.service";
const LABEL = "io.realhax.realmemory";
const TASK = "RealMemory";

function run(cmd: string, args: string[]): { ok: boolean; out: string } {
  try {
    const out = execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15000 }).toString();
    return { ok: true, out };
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer; message?: string };
    return { ok: false, out: `${err.stdout?.toString() ?? ""}${err.stderr?.toString() ?? ""}` || String(err.message) };
  }
}

/** True when a systemd user manager is reachable (`systemctl --user`). */
export function hasSystemdUser(): boolean {
  if (process.platform !== "linux") return false;
  return run("systemctl", ["--user", "show-environment"]).ok;
}

function systemdUnitPath(): string {
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user", UNIT);
}
function xdgDesktopPath(): string {
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "autostart", "realmemory.desktop");
}
function launchdPlistPath(): string {
  return join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The systemd user unit RealMemory installs. */
export function systemdUnit(node: string, bin: string): string {
  const env = process.env.REALMEMORY_HOME ? `Environment=REALMEMORY_HOME=${process.env.REALMEMORY_HOME}\n` : "";
  return `[Unit]
Description=RealMemory memory service
After=network.target

[Service]
Type=simple
ExecStart="${node}" "${bin}" serve
${env}Restart=on-failure
RestartSec=3
StandardOutput=append:${paths.log()}
StandardError=append:${paths.log()}

[Install]
WantedBy=default.target
`;
}

/** The macOS LaunchAgent RealMemory installs. */
export function launchdPlist(node: string, bin: string): string {
  const env = process.env.REALMEMORY_HOME
    ? `  <key>EnvironmentVariables</key>\n  <dict><key>REALMEMORY_HOME</key><string>${esc(process.env.REALMEMORY_HOME)}</string></dict>\n`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(node)}</string><string>${esc(bin)}</string><string>serve</string></array>
${env}  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>${esc(paths.log())}</string>
  <key>StandardErrorPath</key><string>${esc(paths.log())}</string>
</dict>
</plist>
`;
}

/** Is automatic start on, and how would it be done here? */
export function autostartStatus(): AutostartStatus {
  const platform = process.platform;
  if (platform === "linux") {
    if (hasSystemdUser()) {
      const enabled = run("systemctl", ["--user", "is-enabled", UNIT]).out.trim() === "enabled";
      return { platform, method: "systemd-user", enabled, file: systemdUnitPath(), note: "Starts when you log in. To start at boot without logging in, run: loginctl enable-linger $USER" };
    }
    const f = xdgDesktopPath();
    return { platform, method: "xdg-autostart", enabled: existsSync(f), file: f, note: "No systemd user manager here, so RealMemory starts with your desktop session (XDG autostart). Headless machines: use cron @reboot or your init system." };
  }
  if (platform === "darwin") {
    const f = launchdPlistPath();
    return { platform, method: "launchd", enabled: existsSync(f), file: f, note: "LaunchAgent: starts when you log in and restarts after a crash." };
  }
  if (platform === "win32") {
    const enabled = run("schtasks", ["/Query", "/TN", TASK]).ok;
    return { platform, method: "windows-task", enabled, file: null, note: "Scheduled task that runs `realmemory start` when you log on." };
  }
  return { platform, method: "none", enabled: false, file: null, note: "Automatic start is not supported on this platform." };
}

/** Turn automatic start on. Returns the new status. Throws with the tool's output on failure. */
export function enableAutostart(node: string, bin: string): AutostartStatus {
  const st = autostartStatus();
  switch (st.method) {
    case "systemd-user": {
      const f = systemdUnitPath();
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, systemdUnit(node, bin));
      const r1 = run("systemctl", ["--user", "daemon-reload"]);
      const r2 = run("systemctl", ["--user", "enable", UNIT]);
      if (!r1.ok || !r2.ok) throw new Error(`systemctl failed: ${r1.out}${r2.out}`.trim());
      break;
    }
    case "xdg-autostart": {
      const f = xdgDesktopPath();
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, `[Desktop Entry]\nType=Application\nName=RealMemory\nComment=RealMemory memory service\nExec="${node}" "${bin}" start\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`);
      break;
    }
    case "launchd": {
      const f = launchdPlistPath();
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, launchdPlist(node, bin));
      const uid = process.getuid?.() ?? 501;
      const r = run("launchctl", ["bootstrap", `gui/${uid}`, f]);
      if (!r.ok && !/already|5: Input\/output error/i.test(r.out)) throw new Error(`launchctl failed: ${r.out}`.trim());
      break;
    }
    case "windows-task": {
      const r = run("schtasks", ["/Create", "/TN", TASK, "/SC", "ONLOGON", "/RL", "LIMITED", "/F", "/TR", `"${node}" "${bin}" start`]);
      if (!r.ok) throw new Error(`schtasks failed: ${r.out}`.trim());
      break;
    }
    default:
      throw new Error(st.note);
  }
  return autostartStatus();
}

/** Turn automatic start off. Does not stop a running service. */
export function disableAutostart(): AutostartStatus {
  const st = autostartStatus();
  switch (st.method) {
    case "systemd-user":
      run("systemctl", ["--user", "disable", UNIT]);
      rmSync(systemdUnitPath(), { force: true });
      run("systemctl", ["--user", "daemon-reload"]);
      break;
    case "xdg-autostart":
      rmSync(xdgDesktopPath(), { force: true });
      break;
    case "launchd": {
      const uid = process.getuid?.() ?? 501;
      run("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
      rmSync(launchdPlistPath(), { force: true });
      break;
    }
    case "windows-task":
      run("schtasks", ["/Delete", "/TN", TASK, "/F"]);
      break;
    default:
      break;
  }
  return autostartStatus();
}

/** Start/stop through the service manager when it owns the process. */
export function managerCommand(action: "start" | "stop" | "restart"): boolean {
  if (process.platform === "linux" && hasSystemdUser() && run("systemctl", ["--user", "is-enabled", UNIT]).out.trim() === "enabled") {
    return run("systemctl", ["--user", action, UNIT]).ok;
  }
  return false;
}
