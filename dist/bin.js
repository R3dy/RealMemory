#!/usr/bin/env node
import {
  consolidatePass
} from "./chunk-YL3I7AVZ.js";
import {
  DEFAULT_ALLOWED_HOSTS,
  VERSION,
  commandGuard,
  hostAllowed,
  listKnowledge,
  readBody,
  ruleText,
  runRecallTrace,
  startBrowserServer,
  startMcpServer
} from "./chunk-5HQKMM4D.js";
import {
  buildReflexCache,
  decideAction,
  matchCall,
  printDoctorTable
} from "./chunk-UAQL3MWT.js";
import {
  resetAffect
} from "./chunk-UJBYGW3C.js";
import {
  MemoryStore,
  callSummaryProvider,
  generateUlid,
  loadConfig,
  parseSummarizationResponse
} from "./chunk-TPCMJFWZ.js";
import "./chunk-B5S5KXU7.js";
import "./chunk-KBPDWWWR.js";
import {
  TRAITS_META_KEY,
  parseResetScope,
  resetTraits
} from "./chunk-5H4UUIRU.js";
import {
  addAlias,
  archiveMemory,
  attachLegacyMemories,
  createProject,
  defaultProjectName,
  detectFolder,
  deweightMemory,
  getProfile,
  getProject,
  listProfiles,
  listProjects,
  normalizeGitRemote,
  readAnyMemory,
  readGitRemote,
  readMarker,
  reinforceMemory,
  relateMemories,
  storeMemory,
  updateProject,
  upsertProfile,
  writeMarker
} from "./chunk-JMMSHKMQ.js";
import "./chunk-X2BYRLBS.js";

// src/service/cli.ts
import { spawn as spawn3 } from "child_process";
import { existsSync as existsSync9, readFileSync as readFileSync6, statSync as statSync3, openSync as openSync2, readSync, closeSync as closeSync2 } from "fs";

// src/service/paths.ts
import { homedir } from "os";
import { join } from "path";
import { mkdirSync } from "fs";
function realmemoryHome() {
  if (process.env.REALMEMORY_HOME) return process.env.REALMEMORY_HOME;
  if (process.platform === "win32" && process.env.APPDATA) return join(process.env.APPDATA, "realmemory");
  const xdg = process.env.XDG_CONFIG_HOME;
  return join(xdg && xdg.length > 0 ? xdg : join(homedir(), ".config"), "realmemory");
}
function ensureHome() {
  const dir = realmemoryHome();
  mkdirSync(dir, { recursive: true, mode: 448 });
  mkdirSync(join(dir, "run"), { recursive: true, mode: 448 });
  return dir;
}
var paths = {
  settings: () => join(realmemoryHome(), "settings.json"),
  localToken: () => join(realmemoryHome(), "local-token"),
  state: () => join(realmemoryHome(), "run", "service.json"),
  log: () => join(realmemoryHome(), "run", "service.log")
};

// src/service/settings.ts
import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from "fs";
import { join as join2 } from "path";
import { homedir as homedir2, hostname } from "os";
import { randomBytes } from "crypto";
var DEFAULT_PORT = 9333;
var DEFAULT_REMOTE_PORT = 9334;
var PROVIDER_URLS = {
  anthropic: "https://api.anthropic.com/v1/messages",
  openai: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions"
};
function legacyGlobalPath() {
  return join2(homedir2(), ".config", "opencode", "realmemory.json");
}
function defaultSettings() {
  const legacy = loadConfig(join2(homedir2(), ".realmemory-none"));
  const imported = existsSync(legacyGlobalPath());
  const sp = legacy.summaryProvider;
  const provider = !sp ? "none" : sp.provider === "anthropic" ? "anthropic" : sp.provider === "openrouter" ? "openrouter" : sp.apiUrl ? "openai-compatible" : "openai";
  const embedModel = legacy.embeddingModel;
  return {
    version: 1,
    brainId: `brn_${randomBytes(6).toString("hex")}`,
    brainName: `${hostname().split(".")[0] || "local"} brain`,
    storagePath: legacy.storagePath ?? "~/.opencode/realmemory/data.db",
    port: DEFAULT_PORT,
    remote: { enabled: false, host: "0.0.0.0", port: DEFAULT_REMOTE_PORT },
    embedding: embedModel === null || embedModel === "" ? { mode: "off", model: "Xenova/all-MiniLM-L6-v2" } : legacy.embeddingApiUrl && legacy.embeddingApiKey ? { mode: "remote", model: embedModel ?? "text-embedding-3-small", apiUrl: legacy.embeddingApiUrl, apiKey: legacy.embeddingApiKey } : { mode: "local", model: embedModel ?? "Xenova/all-MiniLM-L6-v2" },
    processing: sp ? { provider, model: sp.model, apiUrl: sp.apiUrl, apiKey: sp.apiKey } : { provider: "none", model: "" },
    maintenance: { enabled: true, intervalHours: legacy.compactingIntervalHours ?? 4 },
    bridgeAutoStart: true,
    importedFrom: imported ? legacyGlobalPath() : void 0
  };
}
function loadSettings() {
  const p = paths.settings();
  const base = defaultSettings();
  if (!existsSync(p)) return base;
  try {
    const raw = JSON.parse(readFileSync(p, "utf8"));
    return {
      ...base,
      ...raw,
      remote: { ...base.remote, ...raw.remote ?? {} },
      embedding: { ...base.embedding, ...raw.embedding ?? {} },
      processing: { ...base.processing, ...raw.processing ?? {} },
      maintenance: { ...base.maintenance, ...raw.maintenance ?? {} },
      version: 1
    };
  } catch {
    return base;
  }
}
function saveSettings(s) {
  ensureHome();
  const p = paths.settings();
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n", { mode: 384 });
  renameSync(tmp, p);
  try {
    chmodSync(p, 384);
  } catch {
  }
}
function loadOrInitSettings() {
  const s = loadSettings();
  saveSettings(s);
  return s;
}
function processingProvider(s) {
  const p = s.processing;
  if (p.provider === "none" || !p.model) return void 0;
  if (p.provider === "openai-compatible") {
    if (!p.apiUrl) return void 0;
    return { provider: "openai", model: p.model, apiUrl: p.apiUrl, apiKey: p.apiKey };
  }
  if (!p.apiKey) return void 0;
  return { provider: p.provider === "anthropic" ? "anthropic" : "openai", model: p.model, apiUrl: p.apiUrl || PROVIDER_URLS[p.provider], apiKey: p.apiKey };
}
function storeConfigFrom(s) {
  const legacy = loadConfig(join2(homedir2(), ".realmemory-none"));
  const cfg = {
    ...legacy,
    storagePath: s.storagePath,
    autoStartBrowser: false,
    browseAllProjects: true,
    summaryProvider: processingProvider(s)
  };
  if (s.embedding.mode === "off") {
    cfg.embeddingModel = null;
    cfg.embeddingApiUrl = void 0;
    cfg.embeddingApiKey = void 0;
  } else if (s.embedding.mode === "remote") {
    cfg.embeddingModel = s.embedding.model;
    cfg.embeddingApiUrl = s.embedding.apiUrl;
    cfg.embeddingApiKey = s.embedding.apiKey;
  } else {
    cfg.embeddingModel = s.embedding.model || "Xenova/all-MiniLM-L6-v2";
    cfg.embeddingApiUrl = void 0;
    cfg.embeddingApiKey = void 0;
  }
  return cfg;
}
function hint(key) {
  if (!key) return null;
  return key.length <= 8 ? "set" : `\u2026${key.slice(-4)}`;
}
function publicSettings(s) {
  const { apiKey: pk, ...processing } = s.processing;
  const { apiKey: ek, ...embedding } = s.embedding;
  return {
    ...s,
    processing: { ...processing, apiKeySet: !!pk, apiKeyHint: hint(pk) },
    embedding: { ...embedding, apiKeySet: !!ek, apiKeyHint: hint(ek) }
  };
}
var PROVIDERS = /* @__PURE__ */ new Set(["none", "anthropic", "openai", "openrouter", "openai-compatible"]);
function cleanUrl(v, field) {
  if (v === void 0 || v === null || v === "") return void 0;
  const s = String(v).trim();
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error(`${field} must be a full URL (https://\u2026).`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${field} must use http or https.`);
  return s;
}
function applySettingsPatch(cur, patch) {
  const next = JSON.parse(JSON.stringify(cur));
  if (typeof patch.brainName === "string" && patch.brainName.trim()) next.brainName = patch.brainName.trim().slice(0, 80);
  if (patch.processing && typeof patch.processing === "object") {
    const p = patch.processing;
    if (p.provider !== void 0) {
      if (!PROVIDERS.has(p.provider)) throw new Error("Unknown provider.");
      next.processing.provider = p.provider;
    }
    if (typeof p.model === "string") next.processing.model = p.model.trim().slice(0, 200);
    if (p.apiUrl !== void 0) next.processing.apiUrl = cleanUrl(p.apiUrl, "API URL");
    if (typeof p.apiKey === "string" && p.apiKey.trim()) next.processing.apiKey = p.apiKey.trim();
    if (p.clearApiKey === true) delete next.processing.apiKey;
    if (next.processing.provider === "openai-compatible" && !next.processing.apiUrl) throw new Error("An OpenAI-compatible provider needs its API URL.");
  }
  if (patch.embedding && typeof patch.embedding === "object") {
    const e = patch.embedding;
    if (e.mode !== void 0) {
      if (!["local", "remote", "off"].includes(String(e.mode))) throw new Error("Embedding mode must be local, remote or off.");
      next.embedding.mode = e.mode;
    }
    if (typeof e.model === "string" && e.model.trim()) next.embedding.model = e.model.trim().slice(0, 200);
    if (e.apiUrl !== void 0) next.embedding.apiUrl = cleanUrl(e.apiUrl, "Embedding API URL");
    if (typeof e.apiKey === "string" && e.apiKey.trim()) next.embedding.apiKey = e.apiKey.trim();
    if (e.clearApiKey === true) delete next.embedding.apiKey;
    if (next.embedding.mode === "remote" && (!next.embedding.apiUrl || !next.embedding.apiKey)) throw new Error("Remote embeddings need an API URL and key.");
  }
  if (patch.remote && typeof patch.remote === "object") {
    const r = patch.remote;
    if (typeof r.enabled === "boolean") next.remote.enabled = r.enabled;
    if (typeof r.host === "string" && r.host.trim()) next.remote.host = r.host.trim();
    if (r.port !== void 0) {
      const port2 = Number(r.port);
      if (!Number.isInteger(port2) || port2 < 1 || port2 > 65535) throw new Error("Remote port must be 1-65535.");
      next.remote.port = port2;
    }
    if (r.publicUrl !== void 0) next.remote.publicUrl = cleanUrl(r.publicUrl, "Public URL");
    if (r.tlsCert !== void 0) next.remote.tlsCert = String(r.tlsCert || "").trim() || void 0;
    if (r.tlsKey !== void 0) next.remote.tlsKey = String(r.tlsKey || "").trim() || void 0;
  }
  if (patch.maintenance && typeof patch.maintenance === "object") {
    const m = patch.maintenance;
    if (typeof m.enabled === "boolean") next.maintenance.enabled = m.enabled;
    if (m.intervalHours !== void 0) {
      const h = Number(m.intervalHours);
      if (!(h > 0 && h <= 168)) throw new Error("Maintenance interval must be between 0 and 168 hours.");
      next.maintenance.intervalHours = h;
    }
  }
  if (typeof patch.bridgeAutoStart === "boolean") next.bridgeAutoStart = patch.bridgeAutoStart;
  return next;
}

// src/service/control.ts
import { spawn } from "child_process";
import { existsSync as existsSync4, openSync, readFileSync as readFileSync2, rmSync as rmSync2, writeFileSync as writeFileSync3, closeSync } from "fs";
import { request } from "http";

// src/service/client-config.ts
import { fileURLToPath } from "url";
import { dirname, join as join3 } from "path";
import { existsSync as existsSync2 } from "fs";
function binPath() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join3(here, "bin.js"), join3(here, "..", "bin.js"), join3(here, "..", "..", "dist", "bin.js")]) {
    if (existsSync2(p)) return p;
  }
  return join3(here, "bin.js");
}
var INSTRUCTIONS = {
  "claude-code": "Claude Code reads CLAUDE.md, not AGENTS.md. Onboarding adds `@AGENTS.md` and `@SOUL.md` imports to CLAUDE.md. Claude Code also shows the server's workflow instructions to the model.",
  codex: "Codex reads AGENTS.md from the repository on its own. AGENTS.md points to SOUL.md, and get_context returns the same profile, so nothing else is needed.",
  opencode: 'OpenCode reads AGENTS.md on its own. To load SOUL.md as well, add "instructions": ["SOUL.md"] to opencode.json.',
  cursor: "Cursor reads AGENTS.md in the project root. SOUL.md is referenced from it and returned by get_context.",
  other: "Point the client at AGENTS.md if it does not read it on its own. The workflow is also sent as MCP server instructions."
};
function q(s) {
  return /^[A-Za-z0-9_./:@=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}
function localSnippets(opts) {
  const bin = binPath();
  const args = [bin, "mcp", ...opts.pin && opts.projectId ? ["--project", opts.projectId] : [], ...opts.pin && opts.profile ? ["--profile", opts.profile] : []];
  const scope = opts.pin ? "local" : "user";
  return [
    {
      client: "claude-code",
      label: "Claude Code",
      where: opts.pin ? "Run in the project folder (saved for this folder only)" : "Run once (works in every onboarded project)",
      code: `claude mcp add --scope ${scope} realmemory -- node ${args.map(q).join(" ")}`,
      language: "bash",
      instructions: INSTRUCTIONS["claude-code"]
    },
    {
      client: "codex",
      label: "Codex",
      where: "~/.codex/config.toml",
      code: `[mcp_servers.realmemory]
command = "node"
args = [${args.map((a) => JSON.stringify(a)).join(", ")}]`,
      language: "toml",
      instructions: INSTRUCTIONS.codex
    },
    {
      client: "opencode",
      label: "OpenCode",
      where: "opencode.json (project) or ~/.config/opencode/opencode.json",
      code: JSON.stringify({ $schema: "https://opencode.ai/config.json", mcp: { realmemory: { type: "local", command: ["node", ...args], enabled: true } }, instructions: ["SOUL.md"] }, null, 2),
      language: "json",
      instructions: `${INSTRUCTIONS.opencode} Recent OpenCode docs nest servers under "mcp.servers"; if yours does, move the realmemory entry there.`
    },
    {
      client: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json or .cursor/mcp.json",
      code: JSON.stringify({ mcpServers: { realmemory: { command: "node", args } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.cursor
    },
    {
      client: "other",
      label: "Any MCP client",
      where: "The client's MCP settings (stdio)",
      code: JSON.stringify({ mcpServers: { realmemory: { command: "node", args } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.other
    }
  ];
}
function remoteSnippets(opts) {
  const url = `${opts.baseUrl.replace(/\/+$/, "")}/mcp/${opts.projectId}${opts.profile ? `?profile=${encodeURIComponent(opts.profile)}` : ""}`;
  return [
    {
      client: "claude-code",
      label: "Claude Code",
      where: "Run in the project folder after `export REALMEMORY_TOKEN=...`",
      code: `claude mcp add --transport http realmemory ${q(url)} --header "Authorization: Bearer $REALMEMORY_TOKEN"`,
      language: "bash",
      instructions: INSTRUCTIONS["claude-code"]
    },
    {
      client: "codex",
      label: "Codex",
      where: "~/.codex/config.toml (set REALMEMORY_TOKEN in the environment Codex starts from)",
      code: `[mcp_servers.realmemory]
url = ${JSON.stringify(url)}
bearer_token_env_var = "REALMEMORY_TOKEN"`,
      language: "toml",
      instructions: INSTRUCTIONS.codex
    },
    {
      client: "opencode",
      label: "OpenCode",
      where: "opencode.json (set REALMEMORY_TOKEN in the environment)",
      code: JSON.stringify(
        { $schema: "https://opencode.ai/config.json", mcp: { realmemory: { type: "remote", url, oauth: false, headers: { Authorization: "Bearer {env:REALMEMORY_TOKEN}" } } }, instructions: ["SOUL.md"] },
        null,
        2
      ),
      language: "json",
      instructions: `${INSTRUCTIONS.opencode} Recent OpenCode docs nest servers under "mcp.servers"; if yours does, move the realmemory entry there.`
    },
    {
      client: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json (set REALMEMORY_TOKEN in the environment)",
      code: JSON.stringify({ mcpServers: { realmemory: { url, headers: { Authorization: "Bearer ${env:REALMEMORY_TOKEN}" } } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.cursor
    },
    {
      client: "other",
      label: "Any MCP client",
      where: "Streamable HTTP endpoint",
      code: `URL:    ${url}
Header: Authorization: Bearer <your connection token>`,
      language: "bash",
      instructions: INSTRUCTIONS.other
    }
  ];
}

// src/service/autostart.ts
import { execFileSync } from "child_process";
import { existsSync as existsSync3, mkdirSync as mkdirSync2, rmSync, writeFileSync as writeFileSync2 } from "fs";
import { homedir as homedir3 } from "os";
import { join as join4, dirname as dirname2 } from "path";
var UNIT = "realmemory.service";
var LABEL = "io.realhax.realmemory";
var TASK = "RealMemory";
function run(cmd, args) {
  try {
    const out = execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15e3 }).toString();
    return { ok: true, out };
  } catch (e) {
    const err = e;
    return { ok: false, out: `${err.stdout?.toString() ?? ""}${err.stderr?.toString() ?? ""}` || String(err.message) };
  }
}
function hasSystemdUser() {
  if (process.platform !== "linux") return false;
  return run("systemctl", ["--user", "show-environment"]).ok;
}
function systemdUnitPath() {
  return join4(process.env.XDG_CONFIG_HOME || join4(homedir3(), ".config"), "systemd", "user", UNIT);
}
function xdgDesktopPath() {
  return join4(process.env.XDG_CONFIG_HOME || join4(homedir3(), ".config"), "autostart", "realmemory.desktop");
}
function launchdPlistPath() {
  return join4(homedir3(), "Library", "LaunchAgents", `${LABEL}.plist`);
}
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function systemdUnit(node, bin) {
  const env = process.env.REALMEMORY_HOME ? `Environment=REALMEMORY_HOME=${process.env.REALMEMORY_HOME}
` : "";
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
function launchdPlist(node, bin) {
  const env = process.env.REALMEMORY_HOME ? `  <key>EnvironmentVariables</key>
  <dict><key>REALMEMORY_HOME</key><string>${esc(process.env.REALMEMORY_HOME)}</string></dict>
` : "";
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
function autostartStatus() {
  const platform2 = process.platform;
  if (platform2 === "linux") {
    if (hasSystemdUser()) {
      const enabled = run("systemctl", ["--user", "is-enabled", UNIT]).out.trim() === "enabled";
      return { platform: platform2, method: "systemd-user", enabled, file: systemdUnitPath(), note: "Starts when you log in. To start at boot without logging in, run: loginctl enable-linger $USER" };
    }
    const f = xdgDesktopPath();
    return { platform: platform2, method: "xdg-autostart", enabled: existsSync3(f), file: f, note: "No systemd user manager here, so RealMemory starts with your desktop session (XDG autostart). Headless machines: use cron @reboot or your init system." };
  }
  if (platform2 === "darwin") {
    const f = launchdPlistPath();
    return { platform: platform2, method: "launchd", enabled: existsSync3(f), file: f, note: "LaunchAgent: starts when you log in and restarts after a crash." };
  }
  if (platform2 === "win32") {
    const enabled = run("schtasks", ["/Query", "/TN", TASK]).ok;
    return { platform: platform2, method: "windows-task", enabled, file: null, note: "Scheduled task that runs `realmemory start` when you log on." };
  }
  return { platform: platform2, method: "none", enabled: false, file: null, note: "Automatic start is not supported on this platform." };
}
function enableAutostart(node, bin) {
  const st = autostartStatus();
  switch (st.method) {
    case "systemd-user": {
      const f = systemdUnitPath();
      mkdirSync2(dirname2(f), { recursive: true });
      writeFileSync2(f, systemdUnit(node, bin));
      const r1 = run("systemctl", ["--user", "daemon-reload"]);
      const r2 = run("systemctl", ["--user", "enable", UNIT]);
      if (!r1.ok || !r2.ok) throw new Error(`systemctl failed: ${r1.out}${r2.out}`.trim());
      break;
    }
    case "xdg-autostart": {
      const f = xdgDesktopPath();
      mkdirSync2(dirname2(f), { recursive: true });
      writeFileSync2(f, `[Desktop Entry]
Type=Application
Name=RealMemory
Comment=RealMemory memory service
Exec="${node}" "${bin}" start
Terminal=false
X-GNOME-Autostart-enabled=true
`);
      break;
    }
    case "launchd": {
      const f = launchdPlistPath();
      mkdirSync2(dirname2(f), { recursive: true });
      writeFileSync2(f, launchdPlist(node, bin));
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
function disableAutostart() {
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
function managerCommand(action) {
  if (process.platform === "linux" && hasSystemdUser() && run("systemctl", ["--user", "is-enabled", UNIT]).out.trim() === "enabled") {
    return run("systemctl", ["--user", action, UNIT]).ok;
  }
  return false;
}

// src/service/control.ts
function readState() {
  try {
    return JSON.parse(readFileSync2(paths.state(), "utf8"));
  } catch {
    return null;
  }
}
function writeState(s) {
  ensureHome();
  writeFileSync3(paths.state(), JSON.stringify(s, null, 2) + "\n", { mode: 384 });
}
function clearState(pid) {
  const s = readState();
  if (s && s.pid === pid) rmSync2(paths.state(), { force: true });
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
function ping(port2, timeoutMs = 1500) {
  return new Promise((resolve4) => {
    const req = request({ host: "127.0.0.1", port: port2, path: "/api/service/ping", method: "GET", timeout: timeoutMs, headers: { Host: `127.0.0.1:${port2}` } }, (res) => {
      let data = "";
      res.on("data", (c) => data += c);
      res.on("end", () => {
        try {
          const v = JSON.parse(data);
          resolve4(v && v.ok ? v : null);
        } catch {
          resolve4(null);
        }
      });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve4(null);
    });
    req.on("error", () => resolve4(null));
    req.end();
  });
}
async function serviceStatus() {
  const settings = loadSettings();
  const st = readState();
  const port2 = st?.port ?? settings.port;
  const pong = await ping(port2);
  if (pong) {
    return { running: true, pid: pong.pid, port: port2, url: `http://127.0.0.1:${port2}`, version: pong.version, startedAt: st?.pid === pong.pid ? st.startedAt : null, managedBy: st?.pid === pong.pid ? st.managedBy : null, stale: false };
  }
  return { running: false, pid: null, port: port2, url: `http://127.0.0.1:${port2}`, version: null, startedAt: null, managedBy: null, stale: !!st && !pidAlive(st.pid) };
}
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntilUp(port2, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await ping(port2, 800)) return true;
    await sleep(300);
  }
  return false;
}
async function startService(opts = {}) {
  const before = await serviceStatus();
  if (before.running) return { started: false, already: true, status: before, message: `RealMemory is already running at ${before.url} (pid ${before.pid}).` };
  if (before.stale) rmSync2(paths.state(), { force: true });
  ensureHome();
  const settings = loadSettings();
  if (!managerCommand("start")) {
    const log2 = openSync(paths.log(), "a");
    const child = spawn(process.execPath, [binPath(), "serve", "--detached"], {
      detached: true,
      stdio: ["ignore", log2, log2],
      windowsHide: true,
      env: process.env
    });
    child.unref();
    closeSync(log2);
  }
  const up = await waitUntilUp(settings.port, opts.timeoutMs ?? 9e4);
  const status = await serviceStatus();
  return {
    started: up,
    already: false,
    status,
    message: up ? `RealMemory is running at ${status.url} (pid ${status.pid}).` : `RealMemory did not answer on port ${settings.port}. See the log: ${paths.log()}`
  };
}
async function stopService(opts = {}) {
  const st = await serviceStatus();
  if (!st.running || !st.pid) {
    if (st.stale) rmSync2(paths.state(), { force: true });
    return { stopped: true, wasRunning: false, message: "RealMemory is not running." };
  }
  const pid = st.pid;
  if (!(st.managedBy === "systemd" && managerCommand("stop"))) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
    }
  }
  const end = Date.now() + (opts.timeoutMs ?? 1e4);
  while (Date.now() < end && pidAlive(pid)) await sleep(150);
  if (pidAlive(pid)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
    }
    await sleep(300);
  }
  if (existsSync4(paths.state())) clearState(pid);
  return { stopped: !pidAlive(pid), wasRunning: true, message: pidAlive(pid) ? `Could not stop pid ${pid}.` : `Stopped RealMemory (pid ${pid}).` };
}
async function restartService() {
  const st = await serviceStatus();
  if (st.running && st.managedBy === "systemd" && managerCommand("restart")) {
    const up = await waitUntilUp(st.port, 9e4);
    return { started: up, message: up ? "Restarted RealMemory (systemd)." : "systemd restarted RealMemory but it is not answering yet." };
  }
  await stopService();
  const r = await startService();
  return { started: r.started, message: r.message };
}

// src/service/bridge.ts
import { existsSync as existsSync6 } from "fs";
import { dirname as dirname3, join as join5, resolve } from "path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// src/service/auth.ts
import { createHash, randomBytes as randomBytes2, timingSafeEqual } from "crypto";
import { existsSync as existsSync5, readFileSync as readFileSync3, writeFileSync as writeFileSync4, chmodSync as chmodSync2 } from "fs";
function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}
function localToken() {
  const p = paths.localToken();
  if (existsSync5(p)) {
    const t2 = readFileSync3(p, "utf8").trim();
    if (t2.length >= 32) return t2;
  }
  ensureHome();
  const t = `rml_${randomBytes2(32).toString("base64url")}`;
  writeFileSync4(p, t + "\n", { mode: 384 });
  try {
    chmodSync2(p, 384);
  } catch {
  }
  return t;
}
function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function createAccessToken(db, opts) {
  const token = `rmt_${randomBytes2(32).toString("base64url")}`;
  const id = `tok_${generateUlid().toLowerCase()}`;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const label = opts.label.trim().slice(0, 80) || "Agent connection";
  db.prepare(
    "INSERT INTO access_tokens (id, label, token_hash, project_id, profile_slug, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id, label, sha256(token), opts.projectId ?? null, opts.profileSlug ?? null, now);
  return {
    token,
    info: { id, label, projectId: opts.projectId ?? null, profileSlug: opts.profileSlug ?? null, createdAt: now, lastUsedAt: null, revokedAt: null }
  };
}
function listAccessTokens(db) {
  const rows = db.prepare("SELECT id, label, project_id, profile_slug, created_at, last_used_at, revoked_at FROM access_tokens ORDER BY created_at DESC").all();
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    projectId: r.project_id,
    profileSlug: r.profile_slug,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at
  }));
}
function revokeAccessToken(db, id) {
  const r = db.prepare("UPDATE access_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run((/* @__PURE__ */ new Date()).toISOString(), id);
  return r.changes > 0;
}
function verifyBearer(db, header, allowLocal) {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!m) return null;
  const token = m[1];
  if (allowLocal && token.startsWith("rml_") && safeEqual(token, localToken())) return { kind: "local" };
  if (!token.startsWith("rmt_")) return null;
  const row = db.prepare("SELECT id, label, project_id, profile_slug, revoked_at FROM access_tokens WHERE token_hash = ?").get(sha256(token));
  if (!row || row.revoked_at) return null;
  db.prepare("UPDATE access_tokens SET last_used_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), row.id);
  return { kind: "token", tokenId: row.id, label: row.label, projectId: row.project_id, profileSlug: row.profile_slug };
}

// src/service/bridge.ts
var log = (msg) => process.stderr.write(`[realmemory mcp] ${msg}
`);
function findProjectRoot(start) {
  let cur = resolve(start);
  let gitRoot = null;
  for (let i = 0; i < 40; i++) {
    const marker = readMarker(cur);
    if (marker) return { root: cur, marker };
    if (!gitRoot && existsSync6(join5(cur, ".git"))) gitRoot = cur;
    const up = dirname3(cur);
    if (up === cur) break;
    cur = up;
  }
  return { root: gitRoot ?? resolve(start), marker: null };
}
function bridgeUrl(base, opts, local) {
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
async function runBridge(opts = {}) {
  const settings = loadSettings();
  const local = !opts.remote;
  let base;
  let token;
  if (local) {
    base = `http://127.0.0.1:${settings.port}`;
    token = localToken();
    const autoStart = opts.autoStart ?? settings.bridgeAutoStart;
    if (!await ping(settings.port)) {
      if (!autoStart) {
        log(`RealMemory is not running. Start it with: realmemory start`);
      } else {
        log("RealMemory is not running; starting it");
        const r = await startService();
        log(r.message);
      }
    }
  } else {
    base = opts.remote;
    const envName = opts.tokenEnv ?? "REALMEMORY_TOKEN";
    token = process.env[envName] ?? "";
    if (!token) {
      log(`Set ${envName} to a connection token created in the RealMemory app (Connect).`);
      process.exit(2);
    }
  }
  const url = bridgeUrl(base, opts, local);
  log(`relaying to ${url.origin}${url.pathname}`);
  const stdio = new StdioServerTransport();
  let http;
  let initMsg = null;
  let initialized = null;
  let replaying = null;
  let seq = 0;
  const makeHttp = (onMsg) => {
    const t = new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    t.onmessage = onMsg;
    t.onerror = (e) => log(`connection error: ${e.message}`);
    return t;
  };
  const forward = (m) => void stdio.send(m).catch(() => void 0);
  http = makeHttp(forward);
  await http.start();
  const reconnect = async () => {
    if (!initMsg) return;
    try {
      await http.close();
    } catch {
    }
    if (local && !await ping(settings.port)) {
      if (opts.autoStart ?? settings.bridgeAutoStart) await startService();
    }
    const replayId = `realmemory-reinit-${++seq}`;
    await new Promise((done, fail) => {
      const t = makeHttp((m) => {
        if ("id" in m && m.id === replayId) {
          t.onmessage = forward;
          done();
          return;
        }
        forward(m);
      });
      http = t;
      t.start().then(() => t.send({ ...initMsg, id: replayId })).catch(fail);
      setTimeout(() => fail(new Error("timed out re-initializing")), 3e4).unref();
    });
    if (initialized) await http.send(initialized);
    log("reconnected to RealMemory with a new session");
  };
  const send = async (m) => {
    if ("method" in m && m.method === "initialize") initMsg = m;
    if ("method" in m && m.method === "notifications/initialized") initialized = m;
    if (replaying) await replaying.catch(() => void 0);
    try {
      await http.send(m);
    } catch (e) {
      const code = e.code;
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
      if ("id" in m && m.id !== void 0 && "method" in m) {
        forward({ jsonrpc: "2.0", id: m.id, error: { code: -32e3, message: `RealMemory is unreachable: ${msg}. Ask the user to run \`realmemory start\`.` } });
      }
    }
  };
  stdio.onmessage = (m) => void send(m);
  stdio.onclose = () => {
    void http.terminateSession().catch(() => void 0);
    void http.close().finally(() => process.exit(0));
  };
  await stdio.start();
  process.stdin.on("end", () => stdio.onclose?.());
}

// src/service/daemon.ts
import { createServer as createHttpServer } from "http";
import { createServer as createHttpsServer } from "https";
import { readFileSync as readFileSync5, readdirSync as readdirSync2, statSync as statSync2, existsSync as existsSync8 } from "fs";
import { homedir as homedir4, hostname as hostname2, networkInterfaces, platform } from "os";
import { join as join7, resolve as resolve3, dirname as dirname4 } from "path";
import { spawn as spawn2 } from "child_process";

// src/service/mcp-http.ts
import { randomUUID } from "crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";

// src/service/agent-tools.ts
import { z } from "zod";
var SERVER_INSTRUCTIONS = `RealMemory is the long-term memory for this project, shared by every agent that works on it.
Workflow:
1. At the start of each task call get_context with a one-line description of the task. It returns the project, your role, the rules in force and the memories relevant to the task.
2. Call recall before you rely on an assumption about this project (how to build, deploy, test, who decided what).
3. Call check_action before risky or irreversible commands (deploys, deletes, migrations, force pushes).
4. Call report as things happen: kind=discovery (a fact about the project), correction (you or the user fixed a wrong belief; pass supersedes with the old memory id), decision, preference (how the user wants things done), lesson (what worked or failed), procedure (how to do a recurring task). Call report with kind=checkpoint before you finish or hand off.
Write each report as a self-contained sentence someone else could act on. Never include secrets, tokens or passwords.
If no project is selected, call list_projects and then select_project.`;
function zodToInputSchema(schema) {
  const json = z.toJSONSchema(schema, { io: "input" });
  delete json.$schema;
  if (json.type !== "object") return { type: "object", properties: {} };
  return json;
}
var memoryTypes = [
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
];
var REPORT_KINDS = {
  discovery: { type: "codebase_fact", category: "discovery", confidence: 0.6 },
  decision: { type: "codebase_fact", category: "decision", confidence: 0.75 },
  correction: { type: "lesson_learned", category: "correction", confidence: 0.8 },
  preference: { type: "user_preference", category: "preference", confidence: 0.8 },
  lesson: { type: "lesson_learned", category: "lesson", confidence: 0.65 },
  procedure: { type: "task_pattern", category: "procedure", confidence: 0.65 },
  checkpoint: { type: "session_summary", category: "checkpoint", confidence: 0.55 }
};
var STANDING = /* @__PURE__ */ new Set(["correction", "safety", "cost"]);
var MAX_CORRECTIONS = 15;
var PREFERENCES_ROOM = 12e3;
var MAX_PATTERNS = 5;
var getContextSchema = z.object({
  task: z.string().optional().describe("One line: what you are about to work on. Used to pull the relevant memories."),
  limit: z.number().int().min(1).max(20).optional().default(8)
});
var recallSchema = z.object({
  query: z.string().describe("What you want to know, in plain words."),
  limit: z.number().int().min(1).max(20).optional().default(6),
  types: z.array(z.enum(memoryTypes)).optional(),
  scope: z.enum(["project", "global", "all"]).optional().default("all")
});
var reportSchema = z.object({
  kind: z.enum(["discovery", "decision", "correction", "preference", "lesson", "procedure", "checkpoint"]),
  content: z.string().min(3).describe("A self-contained statement someone else could act on. If it applies beyond this one file, state the general rule first, then the example."),
  tags: z.array(z.string()).optional().default([]),
  ref: z.string().optional().describe("Where it came from: a file path, PR, issue, commit or URL."),
  supersedes: z.string().optional().describe("Id of a memory this corrects or replaces. It is weakened and linked as contradicted."),
  command: z.string().optional().describe("For lessons/corrections about a shell command: the command substring check_action should match."),
  filePath: z.string().optional().describe("For lessons/corrections about a file: the path substring check_action should match."),
  severity: z.enum(["info", "safety", "cost"]).optional().default("info").describe("safety or cost lets check_action block the matching command."),
  scope: z.enum(["project", "global"]).optional().default("project").describe("global only for things true in every project (user preferences).")
});
var checkActionSchema = z.object({
  action: z.string().describe("What you are about to do, in plain words."),
  tool: z.string().optional().default("bash").describe("bash, read, edit, write, deploy, ..."),
  command: z.string().optional().describe("The exact shell command, if any."),
  filePath: z.string().optional()
});
var selectProjectSchema = z.object({
  project: z.string().describe("Project id (prj_...), slug, or name from list_projects."),
  profile: z.string().optional().describe("Agent profile slug. Defaults to the project's first profile.")
});
var searchSchema = z.object({
  types: z.array(z.enum(memoryTypes)).optional(),
  tags: z.array(z.string()).optional(),
  category: z.string().optional(),
  scope: z.enum(["project", "global", "all"]).optional().default("all"),
  sortBy: z.enum(["weight", "created", "updated", "confidence"]).optional().default("weight"),
  limit: z.number().int().min(1).max(50).optional().default(20),
  offset: z.number().int().min(0).optional().default(0)
});
var idSchema = z.object({ id: z.string() });
var relateSchema = z.object({
  sourceId: z.string(),
  targetId: z.string(),
  type: z.enum(["reinforces", "contradicts", "extends", "exception_to", "derived_from"]),
  reason: z.string().optional()
});
var reinforceSchema = z.object({ id: z.string(), reason: z.string().optional() });
var archiveSchema = z.object({ id: z.string(), reason: z.string().describe("Why it should stop surfacing.") });
function short(m, extra = "", max = 500) {
  const text = m.content.length > max ? `${m.content.slice(0, max - 3)}...` : m.content;
  return `- [${m.id}] (${m.type}${m.scope === "global" ? ", global" : ""}${extra}) ${text.replace(/\s+/g, " ")}`;
}
function supersededBy(db, ids) {
  if (!ids.length) return /* @__PURE__ */ new Map();
  const rows = db.prepare(
    `SELECT r.target_id AS old, r.source_id AS new FROM relationships r
       JOIN memories m ON m.id = r.source_id AND m.status = 'active'
       WHERE r.type = 'contradicts' AND r.target_id IN (${ids.map(() => "?").join(", ")})
       ORDER BY r.created_at ASC`
  ).all(...ids);
  return new Map(rows.map((x) => [x.old, x.new]));
}
function recalled(db, entries, showScore = false) {
  const old = supersededBy(db, entries.map((e) => e.id));
  return [...entries.filter((e) => !old.has(e.id)), ...entries.filter((e) => old.has(e.id))].map(
    (e) => short(
      { id: e.id, type: e.type, content: e.content, weight: e.weight, scope: e.scope },
      `${showScore && e.score !== void 0 ? `, score ${e.score}` : ""}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}`
    )
  );
}
function profileBlock(profile) {
  if (!profile) return ["No agent profile is set for this project. Work as a careful general-purpose engineer."];
  const lines = [`Profile: ${profile.name} (\`${profile.slug}\`)`];
  if (profile.role) lines.push(`Role: ${profile.role}`);
  if (profile.principles.length) lines.push("Principles:", ...profile.principles.map((p) => `- ${p}`));
  if (profile.preferences.length) lines.push("Working preferences:", ...profile.preferences.map((p) => `- ${p}`));
  return lines;
}
function createAgentTools(root, opts = {}) {
  const db = () => root.connection();
  const requireProject = (s) => {
    if (!s.projectId) {
      throw new Error("No project is selected for this connection. Call list_projects, then select_project.");
    }
    const project = getProject(db(), s.projectId);
    if (!project) throw new Error(`Project ${s.projectId} is not known to this brain. Call list_projects.`);
    return { project, store: root.forProject(project.id), profile: getProfile(db(), project.id, s.profileSlug) };
  };
  const visible = (s, id) => {
    const m = readAnyMemory(root, id);
    const row = db().prepare("SELECT project_id FROM memories WHERE id = ?").get(id);
    if (!m || !row || row.project_id !== null && row.project_id !== s.projectId) throw new Error(`Memory ${id} not found in this project.`);
    return m;
  };
  const actor = (s) => `agent:${s.profileSlug ?? "agent"}${s.client ? `@${s.client}` : ""}`;
  return [
    {
      name: "get_context",
      description: "Start here. Returns this project's summary, your role and working preferences, the rules in force, recent decisions and checkpoints, and the memories relevant to your task.",
      inputSchema: zodToInputSchema(getContextSchema),
      handler: async (args, s) => {
        const p = getContextSchema.parse(args);
        const { project, store, profile } = requireProject(s);
        const out = [`# ${project.name} (\`${project.id}\`)`];
        if (project.purpose) out.push(project.purpose);
        out.push("", "## You", ...profileBlock(profile));
        const listed = /* @__PURE__ */ new Set();
        const list = (m, extra = "", max) => {
          listed.add(m.id);
          out.push(short(m, extra, max));
        };
        const withoutOutdated = (ms) => {
          const old = supersededBy(db(), ms.map((m) => m.id));
          return ms.filter((m) => !old.has(m.id));
        };
        const asked = store.askedFor();
        const lessons = await store.search({ types: ["lesson_learned"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: 200 });
        const corrections = withoutOutdated(lessons.memories.filter((m) => STANDING.has(m.category ?? "") && !asked.has(m.id))).slice(0, MAX_CORRECTIONS);
        if (corrections.length) {
          out.push("", "## Corrections in force", "Earlier work here was rejected or had to be fixed because of these. They apply to new work too, also where the code at hand does not show them yet. The user's own instructions win if they conflict.");
          for (const m of corrections) list(m);
        }
        const rules = listKnowledge(db(), { status: "active" }).filter((k) => k.projectId === project.id || k.scope === "global");
        const reachable = db().prepare("SELECT id FROM memories WHERE status = 'active' AND (project_id IS NULL OR project_id = ?)").all(project.id);
        const wishes = await Promise.all(reachable.filter((r) => asked.has(r.id)).map(async (r) => (await store.get(r.id, false)).memory));
        const prefs = withoutOutdated(wishes).sort((a, b) => b.weight - a.weight);
        if (prefs.length) {
          out.push("", "## What the user asked for", "In force until the user changes it. Before you ask the user something, see whether this or the project's purpose already answers it.");
          let room = PREFERENCES_ROOM;
          let left = 0;
          for (const m of prefs) {
            if (m.content.length > room) left++;
            else {
              room -= m.content.length;
              list(m, "", PREFERENCES_ROOM);
            }
          }
          if (left) out.push(`- ${left} more did not fit here. Read them with search, types ["user_preference"].`);
        }
        const patterns = withoutOutdated((await store.search({ types: ["task_pattern"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_PATTERNS })).memories);
        if (rules.length || patterns.length) {
          out.push("", "## Rules and ways of working");
          for (const k of rules.slice(0, 6)) out.push(`- [${k.code}] ${ruleText(k).replace(/\s+/g, " ")}`);
          for (const m of patterns) list(m);
        }
        store.markUsed([...listed]);
        const recent = await store.search({ types: ["session_summary", "codebase_fact"], scope: "project", sortBy: "created", sortOrder: "desc", limit: 12 });
        const notable = withoutOutdated(recent.memories).filter((m) => m.type === "session_summary" || m.category === "decision" || m.category === "correction").slice(0, 5);
        if (notable.length) {
          out.push("", "## Recent decisions and checkpoints");
          for (const m of notable) list(m, `, ${m.createdAt.slice(0, 10)}`);
        }
        if (p.task && p.task.trim()) {
          const trace = await runRecallTrace(store, { query: p.task, scope: "all", limit: p.limit + listed.size, origin: actor(s) });
          const fresh = trace.selected.filter((e) => !listed.has(e.id)).slice(0, p.limit);
          out.push("", `## Relevant to: ${p.task.trim()}`);
          if (fresh.length === 0) out.push(listed.size ? "Nothing beyond the memories above." : "Nothing stored matches this task yet.");
          out.push(...recalled(db(), fresh));
          for (const e of trace.related.filter((x) => !listed.has(x.id)).slice(0, 4)) out.push(`  - linked (${e.relationship ?? "related"}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
        } else {
          const top = await store.search({ scope: "project", sortBy: "weight", sortOrder: "desc", limit: p.limit });
          if (top.memories.length) {
            out.push("", "## Most important project memories");
            for (const m of withoutOutdated(top.memories).filter((x) => !listed.has(x.id))) out.push(short(m));
          }
        }
        const total = db().prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id).c;
        out.push("", `${total} active memories in this project. Use recall for anything specific, and report what you learn.`);
        return out.join("\n");
      }
    },
    {
      name: "recall",
      description: "Search this project's memory (and global memories) for anything relevant to a question. Semantic plus keyword, follows links between memories.",
      inputSchema: zodToInputSchema(recallSchema),
      handler: async (args, s) => {
        const p = recallSchema.parse(args);
        const { store } = requireProject(s);
        const trace = await runRecallTrace(store, { query: p.query, scope: p.scope, limit: p.limit, types: p.types, origin: actor(s) });
        if (!trace.selected.length) return `No memories match "${p.query}". If you find the answer, report it.`;
        const out = recalled(db(), trace.selected, true);
        for (const e of trace.related.slice(0, 5)) out.push(`  - linked (${e.relationship ?? "related"}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
        return out.join("\n");
      }
    },
    {
      name: "report",
      description: "Record what you learned so future agents know it: discovery, decision, correction (pass supersedes), preference, lesson, procedure, or checkpoint (a short summary of where the work stands before you stop). Duplicates reinforce the existing memory.",
      inputSchema: zodToInputSchema(reportSchema),
      handler: async (args, s) => {
        const p = reportSchema.parse(args);
        const { project, store } = requireProject(s);
        const kind = REPORT_KINDS[p.kind];
        const category = p.severity !== "info" && kind.type === "lesson_learned" ? p.severity : kind.category;
        const metadata = { reportKind: p.kind, reportedBy: s.profileSlug, client: s.client, via: s.via };
        if (p.command) metadata.command = p.command;
        if (p.filePath) metadata.filePath = p.filePath;
        let superseded = null;
        if (p.supersedes) superseded = visible(s, p.supersedes);
        const refType = p.ref ? /^https?:/.test(p.ref) ? "url" : /^#?\d+$/.test(p.ref) ? "pr" : /^[0-9a-f]{7,40}$/.test(p.ref) ? "commit" : "file" : void 0;
        const before = new Set(db().prepare("SELECT id FROM memories").all().map((x) => x.id));
        const m = await storeMemory(
          store,
          {
            content: p.content.trim().slice(0, 4e3),
            type: kind.type,
            scope: p.scope,
            category,
            tags: [.../* @__PURE__ */ new Set([...p.tags.map(String), `report:${p.kind}`])].slice(0, 20),
            confidence: kind.confidence,
            source: { project: project.id, session: s.id, ...p.ref ? { ref: p.ref, refType } : {} },
            metadata
          },
          `report:${p.kind}`,
          actor(s)
        );
        const lines = [`${before.has(m.id) ? "Already known, so reinforced instead of adding" : "Recorded"} ${p.kind} as [${m.id}] (${m.type}) in ${project.name}.`];
        if (superseded && superseded.id !== m.id) {
          try {
            await relateMemories(store, m.id, superseded.id, "contradicts", `correction by ${actor(s)}`, actor(s));
          } catch {
          }
          await deweightMemory(store, superseded.id, `superseded by ${m.id}`, actor(s));
          lines.push(`Weakened the superseded memory [${superseded.id}] and linked it as contradicted.`);
        }
        if (superseded && superseded.id === m.id) {
          lines.push("Nothing was corrected: the new text states the same thing as the memory it should replace. Report again and say what is different.");
        }
        if (p.command || p.filePath) lines.push("check_action will now surface this when a matching action comes up.");
        return lines.join("\n");
      }
    },
    {
      name: "check_action",
      description: "Before a risky or irreversible action, ask whether stored lessons, corrections or preferences say anything about it. Returns allow, warn or block with the memories behind it.",
      inputSchema: zodToInputSchema(checkActionSchema),
      handler: async (args, s) => {
        const p = checkActionSchema.parse(args);
        const { store } = requireProject(s);
        const cache = await buildReflexCache(store);
        const oldRules = supersededBy(db(), cache.rules.map((x) => x.memoryId));
        cache.rules = cache.rules.filter((x) => !oldRules.has(x.memoryId));
        const callArgs = {};
        if (p.command) callArgs.command = p.command;
        if (p.filePath) callArgs.filePath = p.filePath;
        const tool = p.tool === "edit" || p.tool === "write" ? "read" : p.tool;
        const rule = matchCall(cache, { tool, args: callArgs });
        const decision = decideAction(rule, opts.inhibition?.() ?? "block");
        const out = [];
        if (rule && decision !== "none") {
          out.push(`${decision === "block" ? "BLOCK" : "WARN"}: [${rule.memoryId}] ${rule.note}`);
          if (decision === "block") out.push("Do not run this as written. Tell the user what memory blocked it; they can override.");
        }
        const query = [p.action, p.command, p.filePath].filter(Boolean).join(" ");
        const related = await store.recall({ query, scope: "all", limit: 4, types: ["lesson_learned", "user_preference", "task_pattern"], traverse: false });
        const oldRelated = supersededBy(db(), related.map((x) => x.memory.id));
        const extra = related.filter((r) => r.memory.id !== rule?.memoryId && !oldRelated.has(r.memory.id));
        if (extra.length) {
          out.push(rule ? "Also consider:" : "No hard rule matched. Related lessons and preferences:");
          for (const r of extra) out.push(short(r.memory));
        }
        if (!out.length) return "ALLOW: nothing stored about this action. If it teaches you something, report it.";
        if (!rule || decision === "none") out.unshift("ALLOW (with notes):");
        return out.join("\n");
      }
    },
    {
      name: "list_projects",
      description: "List the projects in this brain with their agent profiles. Use with select_project when no project is selected.",
      inputSchema: zodToInputSchema(z.object({})),
      handler: async (_args, s) => {
        const limit = s.principal.kind === "token" ? s.principal.projectId : null;
        const rows = listProjects(db()).filter((p) => !limit || p.id === limit);
        if (!rows.length) return "No projects yet. Onboard one in the RealMemory app (Projects > Onboard a project).";
        return rows.map((p) => `- ${p.name} \`${p.id}\` (${p.kind}, ${p.memories} memories)${p.id === s.projectId ? " <- selected" : ""}
  profiles: ${p.profiles.map((f) => f.slug).join(", ") || "none"}${p.purpose ? `
  ${p.purpose.slice(0, 200)}` : ""}`).join("\n");
      }
    },
    {
      name: "select_project",
      description: "Bind this connection to a project and agent profile (needed when the connection URL did not name one).",
      inputSchema: zodToInputSchema(selectProjectSchema),
      handler: async (args, s) => {
        const p = selectProjectSchema.parse(args);
        let project = getProject(db(), p.project);
        if (!project) project = listProjects(db()).find((x) => x.name.toLowerCase() === p.project.toLowerCase()) ?? null;
        if (!project) throw new Error(`No project matches "${p.project}". Call list_projects.`);
        if (s.principal.kind === "token" && s.principal.projectId && s.principal.projectId !== project.id) {
          throw new Error("This connection token is limited to another project.");
        }
        const profile = getProfile(db(), project.id, p.profile ?? null);
        if (p.profile && !profile) throw new Error(`Project ${project.name} has no profile "${p.profile}".`);
        s.projectId = project.id;
        s.profileSlug = profile?.slug ?? null;
        return `Selected ${project.name} (\`${project.id}\`)${profile ? ` as ${profile.name} (\`${profile.slug}\`)` : ""}. Call get_context next.`;
      }
    },
    {
      name: "search",
      description: "Filtered listing of memories (by type, tags, category, date order) when you need a deterministic list rather than relevance.",
      inputSchema: zodToInputSchema(searchSchema),
      handler: async (args, s) => {
        const p = searchSchema.parse(args);
        const { store } = requireProject(s);
        const r = await store.search({ ...p, types: p.types, sortOrder: "desc" });
        if (!r.memories.length) return "No memories match.";
        return [`${r.total} match; showing ${r.memories.length} from ${r.offset}.`, ...r.memories.map((m) => short(m, `, w ${m.weight.toFixed(2)}`))].join("\n");
      }
    },
    {
      name: "get_memory",
      description: "Read one memory in full by id, with its links.",
      inputSchema: zodToInputSchema(idSchema),
      handler: async (args, s) => {
        const p = idSchema.parse(args);
        requireProject(s);
        visible(s, p.id);
        const full = await root.get(p.id, true);
        const { embedding: _e, ...rest } = full;
        return JSON.stringify(rest, null, 2);
      }
    },
    {
      name: "relate",
      description: "Link two memories: reinforces, contradicts, extends, exception_to, derived_from.",
      inputSchema: zodToInputSchema(relateSchema),
      handler: async (args, s) => {
        const p = relateSchema.parse(args);
        const { store } = requireProject(s);
        visible(s, p.sourceId);
        visible(s, p.targetId);
        await relateMemories(store, p.sourceId, p.targetId, p.type, p.reason ?? `linked by ${actor(s)}`, actor(s));
        return `Linked [${p.sourceId}] ${p.type} [${p.targetId}].`;
      }
    },
    {
      name: "reinforce",
      description: "Confirm a memory proved right again (raises its weight). Use instead of reporting the same thing twice.",
      inputSchema: zodToInputSchema(reinforceSchema),
      handler: async (args, s) => {
        const p = reinforceSchema.parse(args);
        const { store } = requireProject(s);
        visible(s, p.id);
        const m = await reinforceMemory(store, p.id, p.reason ?? `confirmed by ${actor(s)}`, actor(s));
        return `Reinforced [${m.id}]; weight is now ${m.weight.toFixed(2)}.`;
      }
    },
    {
      name: "archive",
      description: "Stop a memory from surfacing because it is wrong or obsolete (reversible in the app). Prefer report kind=correction with supersedes when there is a replacement.",
      inputSchema: zodToInputSchema(archiveSchema),
      handler: async (args, s) => {
        const p = archiveSchema.parse(args);
        const { store } = requireProject(s);
        visible(s, p.id);
        archiveMemory(store, p.id, p.reason, actor(s));
        return `Archived [${p.id}]. It can be restored in the RealMemory app.`;
      }
    }
  ];
}

// src/service/mcp-http.ts
var MAX_MCP_BODY = 1024 * 1024;
function sendJson(res, status, body, extra = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store", ...extra });
  res.end(json);
}
function rpcError(res, status, message) {
  sendJson(res, status, { jsonrpc: "2.0", error: { code: -32e3, message }, id: null }, status === 401 ? { "WWW-Authenticate": 'Bearer realm="realmemory"' } : {});
}
function readJson(req) {
  return new Promise((resolve4, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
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
        resolve4(text ? JSON.parse(text) : void 0);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on("error", reject);
  });
}
var LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
var McpHttpService = class {
  constructor(root, opts = {}) {
    this.root = root;
    this.tools = createAgentTools(root, opts);
  }
  root;
  sessions = /* @__PURE__ */ new Map();
  tools;
  /** Number of open MCP sessions. */
  get openSessions() {
    return this.sessions.size;
  }
  /** True when the path is one this service answers. */
  static matches(pathname) {
    return pathname === "/mcp" || pathname.startsWith("/mcp/");
  }
  /**
   * Handle an MCP request. `via` says which listener it came in on: on the
   * local listener only loopback Host names are accepted and the local token
   * works; on the remote listener only connection tokens work.
   */
  async handle(req, res, via) {
    const url = new URL(req.url ?? "/mcp", "http://127.0.0.1");
    if (via === "local") {
      if (!LOOPBACK_HOST.test(req.headers.host ?? "")) return rpcError(res, 421, "Host not allowed on the local listener.");
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return rpcError(res, 403, "Browser origins may not use MCP.");
    } else if (req.headers.origin) {
      return rpcError(res, 403, "Browser origins may not use MCP.");
    }
    const db = this.root.connection();
    const principal = verifyBearer(db, req.headers.authorization, via === "local");
    if (!principal) return rpcError(res, 401, "Missing, wrong or revoked token. Create a connection in the RealMemory app (Connect).");
    let body;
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
      db.prepare("UPDATE agent_sessions SET last_seen_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), sid);
      await live.transport.handleRequest(req, res, body);
      return;
    }
    if (req.method !== "POST" || !isInitializeRequest(body)) {
      return rpcError(res, 400, "No session. Start with an initialize request.");
    }
    const pathProject = decodeURIComponent(url.pathname.slice("/mcp".length).replace(/^\/+/, "").split("/")[0] ?? "");
    const wanted = pathProject || url.searchParams.get("project") || (principal.kind === "token" ? principal.projectId : null) || null;
    let projectId = null;
    if (!wanted) {
      const remote = url.searchParams.get("remote");
      const path = via === "local" ? url.searchParams.get("path") : null;
      const hit = remote && getProject(db, `git:${remote}`) || path && getProject(db, `path:${path}`) || null;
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
    const session = {
      id: "",
      via,
      principal,
      projectId,
      profileSlug: profile?.slug ?? null,
      client: null
    };
    const server = this.buildServer(session);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        session.id = id;
        this.sessions.set(id, { session, transport, server });
        const t = (/* @__PURE__ */ new Date()).toISOString();
        db.prepare(
          "INSERT OR REPLACE INTO agent_sessions (id, project_id, profile_slug, client, token_id, via, started_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(id, session.projectId, session.profileSlug, null, principal.kind === "token" ? principal.tokenId : null, via, t, t);
      }
    });
    transport.onclose = () => {
      if (session.id && this.sessions.delete(session.id)) {
        db.prepare("UPDATE agent_sessions SET ended_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), session.id);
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
  buildServer(session) {
    const server = new Server({ name: "realmemory", version: VERSION }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request2) => {
      const tool = this.tools.find((t) => t.name === request2.params.name);
      if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${request2.params.name}` }], isError: true };
      try {
        const text = await tool.handler(request2.params.arguments ?? {}, session);
        if (session.id) {
          const now = (/* @__PURE__ */ new Date()).toISOString();
          this.root.connection().prepare(
            "UPDATE agent_sessions SET calls = calls + 1, last_seen_at = ?, first_call_at = COALESCE(first_call_at, ?), last_tool = ?, project_id = ?, profile_slug = ? WHERE id = ?"
          ).run(now, now, tool.name, session.projectId, session.profileSlug, session.id);
        }
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
    return server;
  }
  /** Close every open session (service shutdown). */
  async closeAll() {
    for (const live of [...this.sessions.values()]) {
      try {
        await live.transport.close();
      } catch {
      }
    }
    this.sessions.clear();
  }
};
function samePrincipal(a, b) {
  if (a.kind !== b.kind) return false;
  return a.kind === "local" || b.kind === "token" && a.tokenId === b.tokenId;
}

// src/service/maintenance.ts
var MAINTENANCE_META_KEY = "service:maintenance:last";
async function runMaintenance(root) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const errors = [];
  let decayed = false;
  let duplicatesMerged = 0;
  let rulesFormed = 0;
  let telemetryTrimmed = 0;
  try {
    await root.decay();
    decayed = true;
  } catch (e) {
    errors.push(`decay: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    duplicatesMerged = await root.dedupPass();
  } catch (e) {
    errors.push(`dedup: ${e instanceof Error ? e.message : String(e)}`);
  }
  const projects = listProjects(root.connection());
  if (root.settings.brain?.schemaFormation !== false) {
    for (const p of projects) {
      try {
        rulesFormed += await consolidatePass(root.forProject(p.id), root.settings);
      } catch (e) {
        errors.push(`consolidate ${p.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  try {
    telemetryTrimmed = await root.capBrainEvents(root.settings.brain?.eventRetention ?? 5e4);
  } catch (e) {
    errors.push(`telemetry: ${e instanceof Error ? e.message : String(e)}`);
  }
  const report = {
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    decayed,
    duplicatesMerged,
    rulesFormed,
    telemetryTrimmed,
    projects: projects.length,
    errors
  };
  try {
    await root.setMeta(MAINTENANCE_META_KEY, JSON.stringify(report));
  } catch {
  }
  return report;
}
function scheduleFirstMaintenance(root, enabled, delayMs = 3e4) {
  const timer = setTimeout(() => {
    if (enabled()) void runMaintenance(root).catch(() => void 0);
  }, delayMs);
  timer.unref();
  return timer;
}
async function lastMaintenance(root) {
  const raw = await root.getMeta(MAINTENANCE_META_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// src/service/onboarding.ts
import { existsSync as existsSync7, readFileSync as readFileSync4, readdirSync, statSync, writeFileSync as writeFileSync5, mkdirSync as mkdirSync3, copyFileSync } from "fs";
import { basename, extname, join as join6, relative, resolve as resolve2 } from "path";
import { randomBytes as randomBytes3 } from "crypto";
var SKIP_DIRS = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".nuxt",
  "coverage",
  ".cache",
  ".realmemory",
  ".turbo",
  ".idea",
  ".vscode",
  ".gradle",
  "bin",
  "obj",
  ".terraform",
  ".pytest_cache"
]);
var MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod", "pom.xml", "build.gradle", "build.gradle.kts", "Gemfile", "composer.json", "Makefile", "deno.json", "mix.exs"];
var INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md", "SOUL.md", "GEMINI.md", ".cursorrules", ".windsurfrules", ".github/copilot-instructions.md"];
var DOC_EXT = /* @__PURE__ */ new Set([".md", ".mdx", ".markdown", ".txt", ".rst", ".adoc"]);
var LANG_BY_EXT = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".py": "Python",
  ".rs": "Rust",
  ".go": "Go",
  ".java": "Java",
  ".kt": "Kotlin",
  ".rb": "Ruby",
  ".php": "PHP",
  ".cs": "C#",
  ".cpp": "C++",
  ".c": "C",
  ".h": "C",
  ".swift": "Swift",
  ".scala": "Scala",
  ".ex": "Elixir",
  ".tf": "Terraform",
  ".sh": "Shell",
  ".sql": "SQL",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".md": "Markdown",
  ".mdx": "Markdown"
};
var MAX_WALK = 6e3;
var MAX_FILE_BYTES = 256 * 1024;
function walk(root) {
  const files = [];
  let truncated = false;
  const stack = [{ dir: root, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (files.length >= MAX_WALK) {
        truncated = true;
        break;
      }
      const full = join6(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith(".") && e.name !== ".github" && e.name !== ".cursor") continue;
        if (depth < 8) stack.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile()) {
        files.push(relative(root, full));
      }
    }
  }
  return { files: files.sort(), truncated };
}
function readText(path) {
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
    const buf = readFileSync4(path);
    if (buf.includes(0)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}
function firstParagraph(md) {
  const lines = stripManaged(md).split(/\r?\n/).map((l) => l.trim());
  const out = [];
  for (const l of lines) {
    if (!l) {
      if (out.length) break;
      continue;
    }
    if (/^(#|!\[|\[!\[|<|```|\||---|===)/.test(l)) {
      if (out.length) break;
      continue;
    }
    out.push(l.replace(/\*\*|__|`/g, ""));
  }
  return out.join(" ").slice(0, 600);
}
function scanSource(store, path) {
  const detection = detectFolder(store.connection(), path);
  if (!detection.exists || !detection.isDirectory) {
    throw new Error(detection.exists ? "That path is a file. Choose a folder." : "That folder does not exist on the machine running RealMemory.");
  }
  const root = detection.path;
  const { files, truncated } = walk(root);
  const langs = /* @__PURE__ */ new Map();
  const top = /* @__PURE__ */ new Map();
  for (const f of files) {
    const lang = LANG_BY_EXT[extname(f).toLowerCase()];
    if (lang) langs.set(lang, (langs.get(lang) ?? 0) + 1);
    const seg = f.split(/[\\/]/);
    const key = seg[0];
    const t = top.get(key) ?? { files: 0, dir: seg.length > 1 };
    t.files++;
    top.set(key, t);
  }
  const manifests = MANIFESTS.filter((m) => existsSync7(join6(root, m)));
  const readme = files.find((f) => /^readme(\.(md|mdx|markdown|txt|rst))?$/i.test(f)) ?? null;
  const docs = files.filter((f) => DOC_EXT.has(extname(f).toLowerCase()) && f !== readme && !INSTRUCTION_FILES.includes(f) && !/^(changelog|license|code_of_conduct)/i.test(basename(f))).slice(0, 400);
  const instructionFiles = [...INSTRUCTION_FILES, ...files.filter((f) => f.startsWith(".cursor/rules/"))].filter((f, i, a) => a.indexOf(f) === i && existsSync7(join6(root, f))).map((f) => {
    const text = readText(join6(root, f)) ?? "";
    return { path: f, bytes: Buffer.byteLength(text), hasManagedBlock: text.includes(BLOCK_BEGIN) };
  });
  const mdCount = files.filter((f) => DOC_EXT.has(extname(f).toLowerCase())).length;
  const suggestedKind = manifests.length > 0 || existsSync7(join6(root, ".git")) ? mdCount > files.length * 0.7 && manifests.length === 0 ? "knowledge-base" : "codebase" : mdCount > files.length * 0.5 ? "knowledge-base" : "directory";
  let suggestedPurpose = "";
  try {
    const pkg = JSON.parse(readFileSync4(join6(root, "package.json"), "utf8"));
    if (pkg.description) suggestedPurpose = pkg.description;
  } catch {
  }
  if (!suggestedPurpose && readme) suggestedPurpose = firstParagraph(readText(join6(root, readme)) ?? "");
  return {
    detection,
    suggestedName: detection.project?.name ?? detection.marker?.name ?? defaultProjectName(root),
    suggestedPurpose: detection.project?.purpose || suggestedPurpose,
    suggestedKind: detection.project?.kind ?? suggestedKind,
    fileCount: files.length,
    truncated,
    languages: [...langs.entries()].map(([name, n]) => ({ name, files: n })).sort((a, b) => b.files - a.files).slice(0, 8),
    topLevel: [...top.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.files - a.files).slice(0, 20),
    manifests,
    readme,
    docs,
    instructionFiles
  };
}
var DEFAULT_INGEST = {
  readme: true,
  docs: true,
  instructions: true,
  manifests: true,
  layout: true,
  attachLegacy: true,
  useModel: false,
  maxDocs: 40
};
function clip(s, n) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}\u2026` : t;
}
function markdownSections(md) {
  const out = [];
  let cur = { heading: "", body: [] };
  let fence = false;
  for (const raw of stripManaged(md).split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) {
      fence = !fence;
      cur.body.push(raw);
      continue;
    }
    const h = !fence && /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(raw);
    if (h) {
      if (cur.heading || cur.body.join("").trim()) out.push({ heading: cur.heading, body: cur.body.join("\n").trim() });
      cur = { heading: h[2].replace(/[`*_]/g, ""), body: [] };
    } else if (!/^\s*(\[!\[|!\[|<img|<\/?div|<p align)/i.test(raw)) {
      cur.body.push(raw);
    }
  }
  if (cur.heading || cur.body.join("").trim()) out.push({ heading: cur.heading, body: cur.body.join("\n").trim() });
  return out.filter((s) => s.body.replace(/\s/g, "").length > 20);
}
function manifestFacts(root) {
  const out = [];
  const pkgText = readText(join6(root, "package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText);
      const pm = existsSync7(join6(root, "pnpm-lock.yaml")) ? "pnpm" : existsSync7(join6(root, "yarn.lock")) ? "yarn" : existsSync7(join6(root, "bun.lockb")) || existsSync7(join6(root, "bun.lock")) ? "bun" : "npm";
      const run2 = (s) => pm === "npm" ? s === "test" || s === "start" ? `npm ${s}` : `npm run ${s}` : `${pm} ${s}`;
      const scripts = Object.entries(pkg.scripts ?? {}).filter(([k]) => /^(test|build|lint|typecheck|dev|start|check|format)(:|$)/.test(k)).slice(0, 10);
      if (scripts.length) {
        out.push({
          type: "task_pattern",
          category: "procedure",
          content: `Project commands (${pm}, from package.json): ${scripts.map(([k, v]) => `\`${run2(k)}\` runs ${clip(v, 80)}`).join("; ")}.`,
          ref: "package.json",
          tags: ["commands", "onboarding"],
          confidence: 0.75
        });
      }
      const deps = { ...pkg.dependencies ?? {}, ...pkg.devDependencies ?? {} };
      const notable = ["next", "react", "vue", "svelte", "express", "fastify", "vite", "vitest", "jest", "typescript", "tailwindcss", "prisma", "@supabase/supabase-js", "electron", "playwright", "@playwright/test", "better-sqlite3", "@modelcontextprotocol/sdk", "zod"].filter((d) => d in deps);
      if (notable.length || pkg.engines?.node) {
        out.push({
          type: "codebase_fact",
          category: "stack",
          content: `Stack (package.json): ${notable.map((d) => `${d}${deps[d] ? ` ${deps[d]}` : ""}`).join(", ")}${pkg.engines?.node ? `; Node ${pkg.engines.node}` : ""}.`,
          ref: "package.json",
          tags: ["stack", "onboarding"],
          confidence: 0.7
        });
      }
    } catch {
    }
  }
  const py = readText(join6(root, "pyproject.toml"));
  if (py) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(py)?.[1];
    const tools = ["pytest", "ruff", "black", "mypy", "poetry", "hatch", "uv", "django", "fastapi", "flask"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(py));
    out.push({ type: "codebase_fact", category: "stack", content: `Python project${name ? ` "${name}"` : ""} (pyproject.toml)${tools.length ? ` using ${tools.join(", ")}` : ""}.`, ref: "pyproject.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  }
  const cargo = readText(join6(root, "Cargo.toml"));
  if (cargo) out.push({ type: "codebase_fact", category: "stack", content: `Rust crate "${/^name\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? basename(root)}" (Cargo.toml). Build with \`cargo build\`, test with \`cargo test\`.`, ref: "Cargo.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  const gomod = readText(join6(root, "go.mod"));
  if (gomod) out.push({ type: "codebase_fact", category: "stack", content: `Go module ${/^module\s+(\S+)/m.exec(gomod)?.[1] ?? ""} (go.mod). Test with \`go test ./...\`.`, ref: "go.mod", tags: ["stack", "onboarding"], confidence: 0.7 });
  const make = readText(join6(root, "Makefile"));
  if (make) {
    const targets = [...make.matchAll(/^([A-Za-z0-9_.-]+):(?!=)/gm)].map((m) => m[1]).filter((t) => !t.startsWith(".")).slice(0, 12);
    if (targets.length) out.push({ type: "task_pattern", category: "procedure", content: `Makefile targets: ${targets.map((t) => `\`make ${t}\``).join(", ")}.`, ref: "Makefile", tags: ["commands", "onboarding"], confidence: 0.65 });
  }
  return out;
}
var RULE_LINE = /\b(always|never|must|don't|do not|prefer|avoid|only|required?)\b/i;
function instructionFacts(root, scan) {
  const out = [];
  for (const f of scan.instructionFiles) {
    const text = readText(join6(root, f.path));
    if (!text) continue;
    let rules = 0;
    for (const sec of markdownSections(text)) {
      for (const line of sec.body.split(/\r?\n/)) {
        const m = /^\s*(?:[-*+]|\d+\.)\s+(.+)$/.exec(line);
        if (!m || !RULE_LINE.test(m[1]) || m[1].length < 15 || rules >= 25) continue;
        out.push({
          type: "task_pattern",
          category: "instruction",
          content: clip(`${sec.heading ? `${sec.heading}: ` : ""}${m[1].replace(/\*\*|__/g, "")}`, 400),
          ref: f.path,
          tags: ["instructions", "onboarding"],
          confidence: 0.7
        });
        rules++;
      }
    }
    if (rules === 0) {
      const p = firstParagraph(text);
      if (p) out.push({ type: "codebase_fact", category: "instruction", content: clip(`${f.path}: ${p}`, 500), ref: f.path, tags: ["instructions", "onboarding"], confidence: 0.6 });
    }
  }
  return out;
}
function docFacts(root, scan, opts, kind) {
  const out = [];
  if (opts.readme && scan.readme) {
    const text = readText(join6(root, scan.readme)) ?? "";
    const sections = markdownSections(text).filter((s) => !/^(license|contributing|credits|acknowledg)/i.test(s.heading)).slice(0, 10);
    for (const s of sections) {
      out.push({
        type: "codebase_fact",
        category: "readme",
        content: clip(`README${s.heading ? ` \u2014 ${s.heading}` : ""}: ${s.body.replace(/```[\s\S]*?```/g, (m) => m.replace(/\n/g, " "))}`, 700),
        ref: scan.readme,
        tags: ["readme", "onboarding"],
        confidence: 0.6
      });
    }
  }
  if (opts.docs) {
    const perDoc = kind === "knowledge-base" ? 4 : 1;
    for (const d of scan.docs.slice(0, Math.max(0, opts.maxDocs))) {
      const text = readText(join6(root, d));
      if (!text) continue;
      const sections = markdownSections(text);
      if (!sections.length) continue;
      const title = sections[0].heading || basename(d, extname(d));
      for (const s of sections.slice(0, perDoc)) {
        out.push({
          type: kind === "knowledge-base" ? "codebase_fact" : "contextual_note",
          category: "doc",
          content: clip(`${d} \u2014 ${s.heading && s.heading !== title ? `${title} / ${s.heading}` : title}: ${s.body}`, 600),
          ref: d,
          tags: ["docs", "onboarding"],
          confidence: 0.5
        });
      }
    }
  }
  return out;
}
function layoutFact(scan) {
  if (!scan.topLevel.length) return [];
  const parts = scan.topLevel.filter((t) => t.dir).slice(0, 12).map((t) => `${t.name}/ (${t.files} files)`);
  const langs = scan.languages.filter((l) => l.name !== "Markdown").slice(0, 5).map((l) => `${l.name} ${l.files}`);
  return [
    {
      type: "codebase_fact",
      category: "layout",
      content: `Layout: ${parts.join(", ") || "flat folder"}${langs.length ? `. Files by language: ${langs.join(", ")}` : ""}${scan.truncated ? " (large tree, sampled)" : ""}.`,
      tags: ["layout", "onboarding"],
      confidence: 0.6
    }
  ];
}
async function modelFacts(root, scan, provider, purpose) {
  const pieces = [`Project purpose: ${purpose}`];
  if (scan.readme) pieces.push(`README:
${(readText(join6(root, scan.readme)) ?? "").slice(0, 7e3)}`);
  const pkg = readText(join6(root, "package.json"));
  if (pkg) pieces.push(`package.json:
${pkg.slice(0, 2500)}`);
  pieces.push(`Docs: ${scan.docs.slice(0, 60).join(", ")}`);
  pieces.push(`Top-level: ${scan.topLevel.map((t) => t.name).join(", ")}`);
  const prompt = [
    "You are onboarding a coding agent to a project. From the material below, extract at most 12 durable, specific facts an agent needs:",
    "how to build/test/run, architecture, conventions, gotchas, who/what it is for. Skip generic advice.",
    'Return ONLY a JSON array of objects {"content": string, "type": one of "codebase_fact"|"task_pattern"|"lesson_learned"|"user_preference", "confidence": 0..1, "tags": string[]}.',
    "Each content must be one self-contained sentence. Never include secrets.",
    "",
    pieces.join("\n\n").slice(0, 14e3)
  ].join("\n");
  const text = await callSummaryProvider(provider, prompt);
  return parseSummarizationResponse(text).filter((m) => m.type !== "session_summary").slice(0, 12).map((m) => ({ type: m.type, category: "model-summary", content: clip(m.content, 500), confidence: Math.min(0.7, m.confidence), tags: [...m.tags.slice(0, 5), "onboarding", "model"] }));
}
function getIngestJob(store, id) {
  const r = store.connection().prepare("SELECT * FROM ingest_jobs WHERE id = ?").get(id);
  if (!r) return null;
  return {
    id: r.id,
    projectId: r.project_id,
    status: r.status,
    progress: JSON.parse(r.progress ?? "{}"),
    result: JSON.parse(r.result ?? "{}"),
    error: r.error,
    createdAt: r.created_at,
    finishedAt: r.finished_at
  };
}
function defaultProfile(kind, name) {
  const principles = [
    "Verify before you say something works: run the tests or check the real system, and say so when you could not.",
    "Prefer small, reversible changes. Ask before anything destructive or irreversible.",
    "Keep the project's memory current: report discoveries, corrections and decisions as they happen."
  ];
  if (kind === "knowledge-base") {
    return { slug: "librarian", name: "Librarian", role: `You help maintain ${name} and answer questions from it. You cite the document you used and flag gaps or contradictions.`, principles, preferences: ["Cite the source file for every answer.", "Lead with the answer; keep it short."] };
  }
  if (kind === "directory") {
    return { slug: "assistant", name: "Assistant", role: `You help with the files in ${name}. You explain what you change and keep the folder tidy.`, principles, preferences: ["Lead with the result; keep updates short."] };
  }
  return {
    slug: "maintainer",
    name: "Maintainer",
    role: `You are a senior engineer working on ${name}. You make focused, verified changes and keep the project's memory current for the next agent.`,
    principles,
    preferences: ["Lead with the result; keep updates short.", "Run the test suite before you commit.", "One concern per commit or pull request."]
  };
}
function startOnboarding(root, req, provider) {
  const db = root.connection();
  const scan = scanSource(root, req.path);
  const abs = scan.detection.path;
  let project = req.projectId ? getProject(db, req.projectId) : scan.detection.project;
  if (req.projectId && !project) throw new Error("That project no longer exists.");
  if (project) {
    project = updateProject(db, project.id, { name: req.name, kind: req.kind, purpose: req.purpose, rootPath: abs, gitRemote: scan.detection.gitRemote ?? project.gitRemote });
  } else {
    project = createProject(db, { name: req.name || scan.suggestedName, kind: req.kind, purpose: req.purpose, rootPath: abs, gitRemote: scan.detection.gitRemote });
  }
  addAlias(db, `path:${abs}`, project.id, "path");
  const profile = upsertProfile(db, project.id, req.profile);
  const jobId = `ing_${randomBytes3(6).toString("hex")}`;
  const progress = { step: "Starting", done: 0, total: 0, stored: 0, reinforced: 0, attached: 0, warnings: [] };
  db.prepare("INSERT INTO ingest_jobs (id, project_id, status, options, progress, created_at) VALUES (?, ?, 'running', ?, ?, ?)").run(
    jobId,
    project.id,
    JSON.stringify({ ...req.ingest, path: abs }),
    JSON.stringify(progress),
    (/* @__PURE__ */ new Date()).toISOString()
  );
  const save = () => db.prepare("UPDATE ingest_jobs SET progress = ? WHERE id = ?").run(JSON.stringify(progress), jobId);
  const p = project;
  void (async () => {
    const store = root.forProject(p.id);
    try {
      if (req.ingest.attachLegacy && scan.detection.legacyMemoryCount > 0) {
        progress.step = "Attaching existing memories from this folder";
        save();
        progress.attached = attachLegacyMemories(db, scan.detection.legacyIds, p.id);
      }
      progress.step = "Reading the source";
      save();
      const drafts = [];
      if (req.purpose.trim()) drafts.push({ type: "codebase_fact", category: "purpose", content: clip(`${p.name} purpose: ${req.purpose}`, 800), tags: ["purpose", "onboarding"], confidence: 0.8 });
      for (const pref of req.profile.preferences) {
        if (pref.trim()) drafts.push({ type: "user_preference", category: "preference", content: clip(pref, 400), tags: [`profile:${profile.slug}`, "onboarding"], confidence: 0.75 });
      }
      if (req.ingest.manifests) drafts.push(...manifestFacts(abs));
      if (req.ingest.layout) drafts.push(...layoutFact(scan));
      if (req.ingest.instructions) drafts.push(...instructionFacts(abs, scan));
      drafts.push(...docFacts(abs, scan, req.ingest, req.kind));
      if (req.ingest.useModel) {
        if (!provider) progress.warnings.push("No processing model is configured, so the model summary was skipped. Add one in Settings.");
        else {
          progress.step = "Asking the processing model for a summary";
          save();
          try {
            drafts.push(...await modelFacts(abs, scan, provider, req.purpose));
          } catch (e) {
            progress.warnings.push(`Model summary failed: ${e instanceof Error ? e.message : String(e)}. The rest was ingested.`);
          }
        }
      }
      progress.total = drafts.length;
      progress.step = "Storing memories";
      save();
      for (const d of drafts) {
        try {
          const before = db.prepare("SELECT COUNT(*) AS c FROM memories").get().c;
          const { ref, ...input } = d;
          await storeMemory(
            store,
            { ...input, scope: "project", source: { project: p.id, ...ref ? { ref, refType: "file" } : {} }, metadata: { onboarding: jobId } },
            "onboarding",
            "onboarding"
          );
          const after = db.prepare("SELECT COUNT(*) AS c FROM memories").get().c;
          if (after > before) progress.stored++;
          else progress.reinforced++;
        } catch (e) {
          progress.warnings.push(`Skipped one item from ${d.ref ?? d.category}: ${e instanceof Error ? e.message : String(e)}`);
        }
        progress.done++;
        if (progress.done % 5 === 0) save();
      }
      progress.step = "Done";
      db.prepare("UPDATE ingest_jobs SET status = 'completed', progress = ?, result = ?, finished_at = ? WHERE id = ?").run(
        JSON.stringify(progress),
        JSON.stringify({ projectId: p.id, stored: progress.stored, reinforced: progress.reinforced, attached: progress.attached }),
        (/* @__PURE__ */ new Date()).toISOString(),
        jobId
      );
    } catch (e) {
      progress.step = "Failed";
      db.prepare("UPDATE ingest_jobs SET status = 'failed', progress = ?, error = ?, finished_at = ? WHERE id = ?").run(
        JSON.stringify(progress),
        e instanceof Error ? e.message : String(e),
        (/* @__PURE__ */ new Date()).toISOString(),
        jobId
      );
    }
  })();
  return { project, profile, jobId };
}
var BLOCK_BEGIN = "<!-- realmemory:begin -->";
var BLOCK_END = "<!-- realmemory:end -->";
function stripManaged(text) {
  const a = text.indexOf(BLOCK_BEGIN);
  const b = text.indexOf(BLOCK_END);
  if (a === -1 || b === -1 || b < a) return text;
  return text.slice(0, a) + text.slice(b + BLOCK_END.length);
}
function mergeManagedBlock(existing, block, header = "") {
  const wrapped = `${BLOCK_BEGIN}
${block.trim()}
${BLOCK_END}`;
  if (existing === null || existing.trim() === "") return `${header ? `${header.trim()}

` : ""}${wrapped}
`;
  const a = existing.indexOf(BLOCK_BEGIN);
  const b = existing.indexOf(BLOCK_END);
  if (a !== -1 && b !== -1 && b > a) return existing.slice(0, a) + wrapped + existing.slice(b + BLOCK_END.length);
  return `${existing.replace(/\s*$/, "")}

${wrapped}
`;
}
async function keyFacts(store) {
  const r = await store.search({ scope: "project", types: ["task_pattern", "codebase_fact"], category: void 0, sortBy: "weight", sortOrder: "desc", limit: 40 });
  const pick = (cat) => r.memories.find((m) => m.category === cat)?.content;
  return [pick("stack"), pick("procedure")].filter((x) => !!x).map((s) => clip(s, 300));
}
async function previewInstructionFiles(root, projectId, profileSlug, brain) {
  const db = root.connection();
  const project = getProject(db, projectId);
  if (!project) throw new Error("Project not found.");
  if (!project.rootHint) throw new Error("This project has no folder on this machine.");
  const { getProfile: getProfile2 } = await import("./projects-X5TNR2GT.js");
  const profile = getProfile2(db, project.id, profileSlug);
  const facts = await keyFacts(root.forProject(project.id));
  const dir = project.rootHint;
  const purpose = project.purpose.trim() ? clip(project.purpose, 600) : `A ${project.kind.replace("-", " ")}.`;
  const agentsBlock = [
    `## ${project.name}`,
    "",
    purpose,
    ...facts.length ? ["", ...facts.map((f) => `- ${f}`)] : [],
    "",
    "## Memory: RealMemory",
    "",
    "What agents learn about this project lives in RealMemory, not in this file.",
    "",
    `- Brain: ${brain.brainName} (\`${brain.brainId}\`)`,
    `- Project: \`${project.id}\` (also in \`.realmemory/project.json\`)`,
    `- Agent profile: \`${profile?.slug ?? "maintainer"}\`. Your role and working style are in SOUL.md.`,
    "- MCP server: `realmemory`. To connect an agent, open the RealMemory app > Connect, or run `realmemory connect` here.",
    "",
    "Workflow:",
    "1. Start each task with `get_context`, passing a one-line description of the task.",
    "2. Call `recall` before you rely on an assumption about this project.",
    "3. Call `check_action` before risky or irreversible commands.",
    "4. Call `report` as you learn: `discovery`, `decision`, `correction` (with `supersedes`), `preference`, `lesson`, `procedure`. Before you stop, report a `checkpoint`.",
    "5. Keep this file short. New knowledge goes to RealMemory.",
    "",
    "If the `realmemory` tools are missing, tell the user. RealMemory may be stopped (`realmemory start`) or this agent is not connected yet."
  ].join("\n");
  const soulBlock = [
    `## Who you are on ${project.name}`,
    "",
    profile?.role || "A careful engineer who keeps the project's memory current.",
    ...profile?.principles.length ? ["", "## Principles", "", ...profile.principles.map((p) => `- ${p}`)] : [],
    ...profile?.preferences.length ? ["", "## Working preferences", "", ...profile.preferences.map((p) => `- ${p}`)] : [],
    "",
    "## Memory",
    "",
    `You remember this project through RealMemory (project \`${project.id}\`, profile \`${profile?.slug ?? "maintainer"}\`). Treat what \`get_context\` and \`recall\` return as experience from earlier sessions. When it is wrong, correct it with \`report\` kind \`correction\` instead of working around it. Write every report for the next agent: specific, self-contained, no secrets.`
  ].join("\n");
  const claudeBlock = ["Claude Code reads CLAUDE.md, not AGENTS.md. These imports load the shared project instructions:", "", "@AGENTS.md", "@SOUL.md"].join("\n");
  const files = [];
  const add = (name, block, header) => {
    const path = join6(dir, name);
    const current = existsSync7(path) ? readFileSync4(path, "utf8") : null;
    files.push({ name, path, exists: current !== null, current, block, proposed: mergeManagedBlock(current, block, header) });
  };
  add("AGENTS.md", agentsBlock, "# AGENTS.md");
  add("SOUL.md", soulBlock, "# SOUL.md");
  add("CLAUDE.md", claudeBlock, "# CLAUDE.md");
  return { root: dir, files };
}
function writeInstructionFiles(root, projectId, files, brain, defaultProfile2) {
  const project = getProject(root.connection(), projectId);
  if (!project?.rootHint) throw new Error("This project has no folder on this machine.");
  const dir = resolve2(project.rootHint);
  const allowed = /* @__PURE__ */ new Set(["AGENTS.md", "SOUL.md", "CLAUDE.md"]);
  const written = [];
  const backups = [];
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  for (const f of files) {
    if (!allowed.has(f.name)) throw new Error(`Refusing to write ${f.name}.`);
    if (typeof f.content !== "string" || f.content.length > 2e5) throw new Error(`${f.name} is empty or too large.`);
    const path = join6(dir, f.name);
    if (existsSync7(path)) {
      const old = readFileSync4(path, "utf8");
      if (old === f.content) continue;
      const bdir = join6(realmemoryHome(), "backups", project.id);
      mkdirSync3(bdir, { recursive: true });
      const b = join6(bdir, `${f.name}.${stamp}`);
      copyFileSync(path, b);
      backups.push(b);
    }
    writeFileSync5(path, f.content);
    written.push(path);
  }
  const existing = readMarker(dir);
  const marker = writeMarker(dir, { projectId: project.id, name: project.name, brainId: brain.brainId, brainName: brain.brainName, defaultProfile: defaultProfile2 ?? existing?.defaultProfile });
  return { written, backups, marker };
}
var PROJECT_KINDS = ["codebase", "knowledge-base", "directory"];

// src/service/daemon.ts
function sendJson2(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store" });
  res.end(json);
}
var str = (v) => typeof v === "string" ? v : "";
var strList = (v) => Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : [];
function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) out.push(a.address);
  }
  return out;
}
async function runService(opts = {}) {
  let settings = loadOrInitSettings();
  const port2 = opts.port ?? settings.port;
  const prev = readState();
  if (prev && prev.pid !== process.pid && pidAlive(prev.pid) && await ping(prev.port)) {
    throw new Error(`RealMemory is already running (pid ${prev.pid}) at http://127.0.0.1:${prev.port}.`);
  }
  const root = new MemoryStore(storeConfigFrom(settings));
  await root.init();
  const allowedHosts = root.settings.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;
  localToken();
  const inhibition = () => root.settings.brain?.inhibition ?? "block";
  const mcp = new McpHttpService(root, { inhibition });
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  let restartRequired = [];
  let remoteServer = null;
  let remoteState = { listening: false, error: null, url: null };
  let maintenanceTimer = null;
  const brain = () => ({ brainId: settings.brainId, brainName: settings.brainName });
  const remoteBase = () => {
    if (!settings.remote.enabled) return null;
    if (settings.remote.publicUrl) return settings.remote.publicUrl;
    const proto = settings.remote.tlsCert && settings.remote.tlsKey ? "https" : "http";
    const host = settings.remote.host === "0.0.0.0" || settings.remote.host === "::" ? lanAddresses()[0] ?? "127.0.0.1" : settings.remote.host;
    return `${proto}://${host}:${settings.remote.port}`;
  };
  const startRemote = async () => {
    if (remoteServer) {
      await new Promise((r) => remoteServer.close(() => r()));
      remoteServer = null;
    }
    remoteState = { listening: false, error: null, url: null };
    if (!settings.remote.enabled) return;
    const handler = (req, res) => {
      const url = new URL(req.url ?? "/", "http://remote");
      if (url.pathname === "/healthz") return sendJson2(res, 200, { ok: true, service: "realmemory" });
      if (McpHttpService.matches(url.pathname)) {
        mcp.handle(req, res, "remote").catch((e) => sendJson2(res, 500, { error: e instanceof Error ? e.message : String(e) }));
        return;
      }
      sendJson2(res, 404, { error: "Only /mcp is served on the remote listener. The app is available on the machine running RealMemory." });
    };
    let srv;
    try {
      srv = settings.remote.tlsCert && settings.remote.tlsKey ? createHttpsServer({ cert: readFileSync5(settings.remote.tlsCert), key: readFileSync5(settings.remote.tlsKey) }, handler) : createHttpServer(handler);
    } catch (e) {
      remoteState.error = `TLS files could not be read: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    await new Promise((resolveListen) => {
      srv.once("error", (err) => {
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
  const scheduleMaintenance = () => {
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    maintenanceTimer = null;
    if (!settings.maintenance.enabled) return;
    maintenanceTimer = setInterval(() => void runMaintenance(root).catch(() => void 0), settings.maintenance.intervalHours * 36e5);
    maintenanceTimer.unref();
  };
  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.error("[realmemory] service stopping");
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    try {
      await mcp.closeAll();
    } catch {
    }
    try {
      remoteServer?.close();
      http.close();
    } catch {
    }
    clearState(process.pid);
    try {
      await root.close();
    } catch {
    }
    process.exit(code);
  };
  const serviceRead = async (pathname, url, res) => {
    const db = root.connection();
    if (pathname === "/api/service/status") {
      const memories = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'").get().c;
      sendJson2(res, 200, {
        running: true,
        pid: process.pid,
        version: VERSION,
        startedAt,
        uptimeSeconds: Math.round(process.uptime()),
        port: port2,
        url: `http://127.0.0.1:${port2}`,
        managedBy: opts.managedBy ?? "foreground",
        brain: brain(),
        storagePath: settings.storagePath,
        memories,
        projects: listProjects(db).length,
        openSessions: mcp.openSessions,
        remote: { ...settings.remote, tlsKey: settings.remote.tlsKey ? "set" : void 0, ...remoteState, base: remoteBase(), lan: lanAddresses() },
        autostart: autostartStatus(),
        maintenance: { ...settings.maintenance, last: await lastMaintenance(root) },
        restartRequired,
        files: { home: dirname4(paths.settings()), settings: paths.settings(), log: paths.log(), bin: binPath() },
        host: hostname2(),
        platform: platform(),
        node: process.version,
        commands: { start: `node ${binPath()} start`, stop: `node ${binPath()} stop`, status: `node ${binPath()} status` }
      });
      return true;
    }
    if (pathname === "/api/service/settings") {
      sendJson2(res, 200, { settings: publicSettings(settings), restartRequired });
      return true;
    }
    if (pathname === "/api/service/projects") {
      sendJson2(res, 200, { projects: listProjects(db), kinds: PROJECT_KINDS, defaultIngest: DEFAULT_INGEST });
      return true;
    }
    const pm = pathname.match(/^\/api\/service\/projects\/([A-Za-z0-9_-]+)$/);
    if (pm) {
      const project = getProject(db, pm[1]);
      if (!project) return sendJson2(res, 404, { error: "Project not found." }), true;
      const sessions = db.prepare("SELECT * FROM agent_sessions WHERE project_id = ? ORDER BY last_seen_at DESC LIMIT 20").all(project.id);
      const jobs = db.prepare("SELECT id, status, progress, error, created_at, finished_at FROM ingest_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 5").all(project.id);
      const memories = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id).c;
      const recent = db.prepare("SELECT id, content, type, created_at, metadata FROM memories WHERE status = 'active' AND project_id = ? ORDER BY created_at DESC LIMIT 12").all(project.id).map((r) => {
        let meta = {};
        try {
          meta = JSON.parse(String(r.metadata ?? "{}"));
        } catch {
        }
        return { id: r.id, content: r.content, type: r.type, createdAt: r.created_at, reportKind: meta.reportKind ?? null, client: meta.client ?? null };
      });
      sendJson2(res, 200, { project, profiles: listProfiles(db, project.id), memories, sessions, jobs, recent, defaultProfile: defaultProfile(project.kind, project.name) });
      return true;
    }
    const jm = pathname.match(/^\/api\/service\/ingest\/([A-Za-z0-9_-]+)$/);
    if (jm) {
      const job = getIngestJob(root, jm[1]);
      sendJson2(res, job ? 200 : 404, job ?? { error: "Job not found." });
      return true;
    }
    if (pathname === "/api/service/tokens") {
      sendJson2(res, 200, { tokens: listAccessTokens(db) });
      return true;
    }
    if (pathname === "/api/service/sessions") {
      sendJson2(res, 200, { sessions: db.prepare("SELECT * FROM agent_sessions ORDER BY last_seen_at DESC LIMIT 50").all(), open: mcp.openSessions });
      return true;
    }
    if (pathname === "/api/service/connect") {
      const projectId = url.searchParams.get("project") ?? "";
      const project = projectId ? getProject(db, projectId) : null;
      const profile = url.searchParams.get("profile") || null;
      const pin = url.searchParams.get("pin") === "1";
      const base = remoteBase();
      sendJson2(res, 200, {
        local: localSnippets({ projectId: project?.id, profile: profile ?? void 0, pin }),
        remote: base && project ? remoteSnippets({ baseUrl: base, projectId: project.id, profile }) : null,
        remoteEnabled: settings.remote.enabled,
        remoteBase: base,
        remoteListening: remoteState.listening,
        remoteError: remoteState.error
      });
      return true;
    }
    if (pathname === "/api/service/fs") {
      const p = resolve3(url.searchParams.get("path") || homedir4());
      try {
        const entries = readdirSync2(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name).sort((a, b) => a.localeCompare(b)).slice(0, 500);
        const markers = { git: existsSync8(join7(p, ".git")), realmemory: existsSync8(join7(p, ".realmemory", "project.json")) };
        sendJson2(res, 200, { path: p, parent: dirname4(p) === p ? null : dirname4(p), entries, markers });
      } catch (e) {
        sendJson2(res, 400, { error: e instanceof Error ? e.message : String(e) });
      }
      return true;
    }
    return false;
  };
  const serviceCommand = async (name, b) => {
    const db = root.connection();
    switch (name) {
      case "service-scan":
        return scanSource(root, str(b.path).trim() || ".");
      case "service-onboard": {
        const kind = PROJECT_KINDS.includes(str(b.kind)) ? str(b.kind) : "codebase";
        const prof = b.profile ?? {};
        const ingest = { ...DEFAULT_INGEST, ...b.ingest ?? {} };
        ingest.maxDocs = Math.min(200, Math.max(0, Number(ingest.maxDocs) || 0));
        const name2 = str(b.name).trim();
        const defaults = defaultProfile(kind, name2 || "this project");
        const r = startOnboarding(
          root,
          {
            path: str(b.path),
            name: name2,
            kind,
            purpose: str(b.purpose),
            ingest,
            projectId: str(b.projectId) || null,
            profile: {
              slug: str(prof.slug) || defaults.slug,
              name: str(prof.name) || defaults.name,
              role: str(prof.role) || defaults.role,
              principles: Array.isArray(prof.principles) ? strList(prof.principles) : defaults.principles,
              preferences: Array.isArray(prof.preferences) ? strList(prof.preferences) : defaults.preferences
            }
          },
          processingProvider(settings)
        );
        return r;
      }
      case "service-preview-files":
        return previewInstructionFiles(root, str(b.projectId), str(b.profile) || null, brain());
      case "service-write-files": {
        const files = Array.isArray(b.files) ? b.files.map((f) => ({ name: str(f.name), content: str(f.content) })) : [];
        return writeInstructionFiles(root, str(b.projectId), files, brain(), str(b.profile) || null);
      }
      case "service-project-update":
        return updateProject(db, str(b.projectId), { name: str(b.name) || void 0, purpose: typeof b.purpose === "string" ? b.purpose : void 0, kind: PROJECT_KINDS.includes(str(b.kind)) ? str(b.kind) : void 0 });
      case "service-profile-save":
        if (!getProject(db, str(b.projectId))) throw new Error("Project not found.");
        return upsertProfile(db, str(b.projectId), { slug: str(b.slug) || void 0, name: str(b.name), role: str(b.role), principles: strList(b.principles), preferences: strList(b.preferences) });
      case "service-settings": {
        const next = applySettingsPatch(settings, b.patch ?? {});
        const embedChanged = JSON.stringify(next.embedding) !== JSON.stringify(settings.embedding);
        const remoteChanged = JSON.stringify(next.remote) !== JSON.stringify(settings.remote);
        saveSettings(next);
        settings = next;
        root.patchConfig({ summaryProvider: processingProvider(settings) });
        if (embedChanged && !restartRequired.includes("embedding")) restartRequired = [...restartRequired, "embedding"];
        if (remoteChanged) await startRemote();
        scheduleMaintenance();
        return { settings: publicSettings(settings), restartRequired, remote: remoteState };
      }
      case "service-test-model": {
        const provider = processingProvider(settings);
        if (!provider) throw new Error("No processing model is configured (choose a provider, model and key first).");
        const t0 = Date.now();
        const text = await callSummaryProvider(provider, 'Reply with exactly this JSON and nothing else: {"ok": true}');
        return { ok: true, ms: Date.now() - t0, sample: text.slice(0, 200), model: provider.model };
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
      case "service-maintenance-run":
        return runMaintenance(root);
      case "service-autostart":
        return b.enabled === true ? enableAutostart(process.execPath, binPath()) : disableAutostart();
      case "service-restart": {
        const child = spawn2(process.execPath, [binPath(), "restart"], { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
        child.unref();
        return { restarting: true };
      }
      case "service-stop":
        setTimeout(() => void shutdown(0), 250);
        return { stopping: true, startCommand: `node ${binPath()} start` };
      default:
        return void 0;
    }
  };
  const extraHandler = async (req, res, url) => {
    const pathname = url.pathname;
    if (McpHttpService.matches(pathname)) {
      await mcp.handle(req, res, "local");
      return true;
    }
    if (pathname === "/api/service/ping") {
      if (!hostAllowed(req, allowedHosts)) return sendJson2(res, 421, { error: "Host not allowed." }), true;
      sendJson2(res, 200, { ok: true, pid: process.pid, version: VERSION, brainId: settings.brainId });
      return true;
    }
    if (pathname.startsWith("/api/service/")) {
      if (!hostAllowed(req, allowedHosts)) return sendJson2(res, 421, { error: "Host not allowed." }), true;
      if (req.method !== "GET") return sendJson2(res, 405, { error: "Method Not Allowed" }), true;
      const site = req.headers["sec-fetch-site"];
      if (site && site !== "same-origin" && site !== "none") return sendJson2(res, 403, { error: "Cross-site request refused." }), true;
      try {
        if (await serviceRead(pathname, url, res)) return true;
      } catch (e) {
        sendJson2(res, 400, { error: e instanceof Error ? e.message : String(e) });
        return true;
      }
      sendJson2(res, 404, { error: "Not Found" });
      return true;
    }
    if (pathname.startsWith("/api/command/service-")) {
      const refused = commandGuard(req, allowedHosts);
      if (refused) return sendJson2(res, 403, { error: refused }), true;
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        return sendJson2(res, 400, { error: e instanceof Error ? e.message : String(e) }), true;
      }
      try {
        const out = await serviceCommand(pathname.slice("/api/command/".length), body);
        if (out === void 0) sendJson2(res, 404, { error: "Unknown command." });
        else sendJson2(res, 200, out);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        sendJson2(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
      }
      return true;
    }
    return false;
  };
  const http = await new Promise((resolveListen, reject) => {
    const srv = startBrowserServer(root, {
      port: port2,
      ownLifecycle: false,
      allowedHosts,
      extraHandler,
      onError: (err) => reject(err.code === "EADDRINUSE" ? new Error(`Port ${port2} is in use. Is another RealMemory (or an agent's old built-in UI) running? Stop it, or change "port" in ${paths.settings()}.`) : err),
      onListening: () => resolveListen(srv)
    });
  }).catch(async (e) => {
    await root.close();
    throw e;
  });
  writeState({ pid: process.pid, port: port2, url: `http://127.0.0.1:${port2}`, version: VERSION, startedAt, brainId: settings.brainId, managedBy: opts.managedBy ?? "foreground" });
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));
  if (process.platform !== "win32") process.on("SIGHUP", () => void shutdown(0));
  await startRemote();
  scheduleMaintenance();
  scheduleFirstMaintenance(root, () => settings.maintenance.enabled);
  console.error(`[realmemory] service ${VERSION} ready: app and MCP at http://127.0.0.1:${port2} (brain ${settings.brainName}, store ${settings.storagePath})`);
}

// src/service/cli.ts
var SUBCOMMANDS = /* @__PURE__ */ new Set(["serve", "start", "stop", "restart", "status", "enable", "disable", "logs", "open", "mcp", "connect", "token", "projects", "help", "version"]);
var HELP = `RealMemory ${VERSION}: long-term memory for coding agents.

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
function flag(args, name) {
  const i = args.indexOf(name);
  if (i !== -1 && i + 1 < args.length) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : void 0;
}
function openBrowser(url) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn3(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch {
  }
}
function tail(file, lines) {
  if (!existsSync9(file)) return "(no log yet)";
  const size = statSync3(file).size;
  const len = Math.min(size, 256 * 1024);
  const fd = openSync2(file, "r");
  const buf = Buffer.alloc(len);
  readSync(fd, buf, 0, len, size - len);
  closeSync2(fd);
  return buf.toString("utf8").split(/\r?\n/).slice(-lines - 1).join("\n");
}
async function withStore(fn) {
  const store = new MemoryStore({ ...storeConfigFrom(loadSettings()), embeddingModel: null });
  await store.init();
  try {
    return await fn(store);
  } finally {
    await store.close();
  }
}
async function runCli(argv) {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "help":
      process.stdout.write(HELP);
      return 0;
    case "version":
      process.stdout.write(`${VERSION}
`);
      return 0;
    case "serve": {
      const managedBy = process.env.INVOCATION_ID ? "systemd" : process.env.XPC_SERVICE_NAME === "io.realhax.realmemory" ? "launchd" : args.includes("--detached") ? "detached" : "foreground";
      const port2 = flag(args, "--port");
      await runService({ managedBy, port: port2 ? Number(port2) : void 0 });
      return -1;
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
        autoStart: args.includes("--no-autostart") ? false : void 0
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
        console.log(`## ${s.label}  (${s.where})
${s.code}
${s.instructions}
`);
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
      const sub2 = args[0];
      return withStore((store) => {
        const db = store.connection();
        if (sub2 === "create") {
          const projectId = flag(args, "--project") ?? null;
          if (projectId && !getProject(db, projectId)) {
            console.error(`Unknown project ${projectId}`);
            return 1;
          }
          const r = createAccessToken(db, { label: flag(args, "--label") ?? "CLI token", projectId: projectId ? getProject(db, projectId).id : null, profileSlug: flag(args, "--profile") ?? null });
          console.log(`${r.token}

Shown once. Token id ${r.info.id}. Revoke with: realmemory token revoke ${r.info.id}`);
          return 0;
        }
        if (sub2 === "revoke" && args[1]) {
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

// src/bin.ts
function parseArgs(argv) {
  let ui2 = false;
  let port2 = 9333;
  let noBrowser2 = false;
  let doctor2 = false;
  let resetSelf2 = null;
  for (const a of argv.slice(2)) {
    if (a === "--ui") {
      ui2 = true;
    } else if (a.startsWith("--ui=")) {
      ui2 = true;
      const p = Number.parseInt(a.slice(5), 10);
      if (!Number.isNaN(p)) port2 = p;
    } else if (a.startsWith("--port=")) {
      const p = Number.parseInt(a.slice(7), 10);
      if (!Number.isNaN(p)) port2 = p;
    } else if (a === "--no-browser") {
      noBrowser2 = true;
    } else if (a === "--doctor") {
      doctor2 = true;
    }
  }
  resetSelf2 = parseResetScope(argv);
  return { ui: ui2, port: port2, noBrowser: noBrowser2, doctor: doctor2, resetSelf: resetSelf2 };
}
var sub = process.argv[2];
var isSubcommand = !!sub && SUBCOMMANDS.has(sub);
var { ui, port, noBrowser, doctor, resetSelf } = isSubcommand ? { ui: false, port: 9333, noBrowser: false, doctor: false, resetSelf: null } : parseArgs(process.argv);
if (isSubcommand) {
  runCli(process.argv.slice(2)).then((code) => {
    if (code >= 0) process.exit(code);
  }).catch((err) => {
    console.error(`realmemory ${sub}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
} else if (resetSelf) {
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(async () => {
    const scope = resetSelf;
    let report = [];
    if (scope === "traits" || scope === "all") {
      const before = await store.getMeta(TRAITS_META_KEY);
      const after = await resetTraits(store);
      report.push(
        `traits: reset to baseline ${JSON.stringify(after)}` + (before ? ` (was ${before})` : " (was baseline \u2014 no-op)")
      );
      try {
        await store.store({
          content: `I reset my trait vector to baseline (${scope}). ${before ? "Previous traits were drifted." : "No prior drift existed."}`,
          type: "self_model",
          scope: "project",
          confidence: 0.7,
          tags: ["self-episode", "reset-self", scope],
          metadata: {
            category: "commitment",
            scope,
            before: before ?? null,
            after,
            source: "reset-self"
          }
        });
      } catch {
      }
    }
    if (scope === "affect" || scope === "all") {
      try {
        const before = await store.getMeta("affect:v1");
        await resetAffect(store);
        report.push(
          `affect: reset to empty${before ? ` (was ${before.length} bytes)` : " (was empty \u2014 no-op)"}`
        );
      } catch {
        report.push("affect: reset attempted (non-fatal)");
      }
    }
    if (scope === "identity" || scope === "all") {
      try {
        const archived = await store.archiveByType("self_model");
        report.push(
          `identity: archived ${archived} self_model memories`
        );
      } catch {
        report.push("identity: reset attempted (store method missing \u2014 non-fatal)");
      }
    }
    for (const line of report) {
      console.log(`[realmemory reset-self] ${line}`);
    }
    return store.close();
  }).then(() => {
    process.exit(0);
  }).catch((err) => {
    console.error(
      `realmemory reset-self: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (doctor) {
  let exitCode = 0;
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(() => printDoctorTable(store)).then((code) => {
    exitCode = code;
    return store.close();
  }).then(() => {
    process.exit(exitCode);
  }).catch((err) => {
    console.error(
      `realmemory doctor: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (ui) {
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(() => startBrowserServer(store, { port, allowedHosts: config.allowedHosts })).catch((err) => {
    console.error("[realmemory] UI server failed to start:", err);
    process.exit(1);
  });
} else if (noBrowser) {
  startMcpServer(
    { ...loadConfig(), autoStartBrowser: false },
    { ownLifecycle: true }
  ).catch((err) => {
    console.error("[realmemory] MCP server failed to start:", err);
    process.exit(1);
  });
} else {
  startMcpServer(void 0, { ownLifecycle: true }).catch((err) => {
    console.error("[realmemory] MCP server failed to start:", err);
    process.exit(1);
  });
}
export {
  parseArgs
};
