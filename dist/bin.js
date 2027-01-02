#!/usr/bin/env node
import {
  DEFAULT_ALLOWED_HOSTS,
  EXPLANATION,
  VERSION,
  beliefs,
  commandGuard,
  formRules,
  getKnowledge,
  hostAllowed,
  readBody,
  runRecallTrace,
  settleKnowledge,
  startBrowserServer,
  startMcpServer
} from "./chunk-MBOIFD34.js";
import {
  buildReflexCache,
  decideAction,
  matchCall,
  printDoctorTable
} from "./chunk-Q5I4S4XH.js";
import {
  resetAffect
} from "./chunk-RZ67X5IQ.js";
import {
  MemoryStore,
  callSummaryProvider,
  generateUlid,
  parseSummarizationResponse,
  scrubSecrets
} from "./chunk-ADFBZBBI.js";
import "./chunk-B5S5KXU7.js";
import "./chunk-KPO2CCMU.js";
import {
  TRAITS_META_KEY,
  parseResetScope,
  resetTraits
} from "./chunk-R26D43TY.js";
import {
  loadConfig
} from "./chunk-BSXQL6LY.js";
import {
  addAlias,
  attachLegacyMemories,
  createProject,
  defaultProjectName,
  detectFolder,
  getProfile,
  getProject,
  listProfiles,
  listProjects,
  normalizeGitRemote,
  readGitRemote,
  readMarker,
  updateProject,
  upsertProfile,
  writeMarker
} from "./chunk-5KH546W7.js";
import {
  archiveMemory,
  deweightMemory,
  readAnyMemory,
  recordEvent,
  reinforceMemory,
  relateMemories,
  restoreMemory,
  ruleText,
  storeMemory
} from "./chunk-CYDTDCJ4.js";

// src/service/cli.ts
import { spawn as spawn3 } from "child_process";
import { existsSync as existsSync11, readFileSync as readFileSync7, statSync as statSync3, openSync as openSync2, readSync, closeSync as closeSync2 } from "fs";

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
    maintenance: { enabled: true, intervalHours: legacy.compactingIntervalHours ?? 4, useModel: false },
    learning: { readSessionLogs: false },
    unpluggedAgents: [],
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
      learning: { ...base.learning, ...raw.learning ?? {} },
      unpluggedAgents: Array.isArray(raw.unpluggedAgents) ? raw.unpluggedAgents.map(String) : [],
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
    if (typeof m.useModel === "boolean") next.maintenance.useModel = m.useModel;
    if (m.intervalHours !== void 0) {
      const h = Number(m.intervalHours);
      if (!(h > 0 && h <= 168)) throw new Error("Maintenance interval must be between 0 and 168 hours.");
      next.maintenance.intervalHours = h;
    }
  }
  if (patch.learning && typeof patch.learning === "object") {
    const l = patch.learning;
    if (typeof l.readSessionLogs === "boolean") next.learning.readSessionLogs = l.readSessionLogs;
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
import { randomUUID } from "crypto";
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
  url.searchParams.set("run", randomUUID());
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
import { readFileSync as readFileSync6, readdirSync as readdirSync3, statSync as statSync2, existsSync as existsSync10 } from "fs";
import { homedir as homedir5, hostname as hostname2, networkInterfaces, platform } from "os";
import { join as join10, resolve as resolve3, dirname as dirname5 } from "path";
import { spawn as spawn2 } from "child_process";

// src/service/mcp-http.ts
import { randomUUID as randomUUID2 } from "crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";

// src/service/agent-tools.ts
import { z } from "zod";

// src/service/deliveries.ts
var DELIVERING_TOOLS = /* @__PURE__ */ new Set(["get_context", "recall", "check_action", "search", "get_memory"]);
var Delivery = class {
  /** Memory ids by part, in the order the agent read them. */
  memories = {};
  /** The saved recall behind the answer, with the question and the scores. */
  traceId = null;
  /** Note memories whose text is in the answer. */
  show(part, ids) {
    for (const id of ids) (this.memories[part] ??= []).push(id);
  }
};
function recordDelivery(db, tool, session, callId, given) {
  db.prepare(
    `INSERT INTO deliveries (id, tool, session_id, run, call_id, project_id, profile_slug, client, trace_id, memories, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateUlid(),
    tool,
    session.id,
    session.run ?? null,
    callId,
    session.projectId,
    session.profileSlug,
    session.client,
    given.traceId,
    JSON.stringify(given.memories),
    (/* @__PURE__ */ new Date()).toISOString()
  );
}

// src/service/agent-tools.ts
var SERVER_INSTRUCTIONS = `RealMemory is the long-term memory for this project, shared by every agent that works on it.
Workflow:
1. At the start of each task call get_context with a one-line description of the task. It returns the project, your role, the rules in force and the memories relevant to the task.
2. Call recall before you rely on an assumption about this project (how to build, deploy, test, who decided what).
3. Call check_action before risky or irreversible commands (deploys, deletes, migrations, force pushes).
4. Call report as things happen: kind=discovery (a fact about the project), correction (you or the user fixed a wrong belief; pass supersedes with the id of the old memory, or of every one that says the old thing), decision, preference (how the user wants things done), lesson (what worked or failed), procedure (how to do a recurring task). Call report with kind=checkpoint before you finish or hand off.
Write each report as a self-contained sentence someone else could act on. Never include secrets, tokens or passwords.
In a folder that is not a project here you get only the memories that apply everywhere. If the work belongs to a project in list_projects, call select_project.`;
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
var COPIES_SHOWN = 5;
var COPY_CHARS = 1e3;
var MAX_BELIEFS = 6;
var MAX_LEARNED = 8;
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
  supersedes: z.union([z.string(), z.array(z.string()).max(20)]).optional().describe("Id of the memory this corrects or replaces, or a list of ids when several say the old thing. Each is weakened and linked as contradicted."),
  command: z.string().optional().describe("For lessons/corrections about a shell command: the command substring check_action should match."),
  filePath: z.string().optional().describe("For lessons/corrections about a file: the path substring check_action should match."),
  severity: z.enum(["info", "safety", "cost"]).optional().default("info").describe("safety or cost lets check_action block the matching command."),
  scope: z.enum(["project", "global"]).optional().default("project").describe("global only for things true in every project (user preferences)."),
  explains: z.object({
    question: z.string().describe("The id from the question, such as q3."),
    oneOff: z.boolean().optional().describe("true when it was a slip or a bug in a throwaway script."),
    command: z.string().optional().describe("The shortest command that goes wrong."),
    has: z.array(z.string()).optional().describe("Text that must also be in it for this to happen, as it was typed."),
    without: z.array(z.string()).optional().describe("Options, text or an earlier command that prevent it."),
    here: z.union([z.boolean(), z.string()]).optional().describe("true if it only happens in this folder, or the folder above that it happens in."),
    fix: z.string().optional().describe("What to do instead, in one sentence."),
    example: z.string().optional().describe("A command that works.")
  }).optional().describe("Only to answer a question from RealMemory's brain. content is then the why, in one sentence.")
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
function ruleCodes(db, ids) {
  if (!ids.length) return /* @__PURE__ */ new Map();
  const rows = db.prepare(`SELECT memory_id, code, kind FROM knowledge WHERE status = 'active' AND memory_id IN (${ids.map(() => "?").join(", ")})`).all(...ids);
  return new Map(rows.map((x) => [x.memory_id, `${x.kind === EXPLANATION ? "knowledge" : "rule"} ${x.code}`]));
}
function recalled(db, entries, showScore = false) {
  const old = supersededBy(db, entries.map((e) => e.id));
  const rules = ruleCodes(db, entries.map((e) => e.id));
  return [...entries.filter((e) => !old.has(e.id)), ...entries.filter((e) => old.has(e.id))].map(
    (e) => short(
      { id: e.id, type: e.type, content: e.content, weight: e.weight, scope: e.scope },
      `${rules.has(e.id) ? `, ${rules.get(e.id)}` : ""}${showScore && e.score !== void 0 ? `, score ${e.score}` : ""}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}`
    )
  );
}
function linked(db, entries) {
  const old = supersededBy(db, entries.map((e) => e.id));
  return entries.map((e) => `  - linked (${e.relationship ?? "related"}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
}
function profileBlock(profile) {
  if (!profile) return ["No agent profile is set for this project. Work as a careful general-purpose engineer."];
  const lines = [`Profile: ${profile.name} (\`${profile.slug}\`)`];
  if (profile.role) lines.push(`Role: ${profile.role}`);
  if (profile.principles.length) lines.push("Principles:", ...profile.principles.map((p) => `- ${p}`));
  if (profile.preferences.length) lines.push("Working preferences:", ...profile.preferences.map((p) => `- ${p}`));
  return lines;
}
var outside = (s) => `${s.folder ? "This folder is not a project in RealMemory yet" : "No project is selected"}, so you get only what applies everywhere. To give a folder its own memory, the user can add it in the RealMemory app (Projects > Add a project). If the work belongs to a project in list_projects, call select_project.`;
function createAgentTools(root, opts = {}) {
  const db = () => root.connection();
  const requireProject = (s) => {
    if (!s.projectId) {
      throw new Error("Saving needs a project, and none is selected. Ask the user to add this folder in the RealMemory app (Projects > Add a project). If the work belongs to a project in list_projects, call select_project.");
    }
    const project = getProject(db(), s.projectId);
    if (!project) throw new Error(`Project ${s.projectId} is not known to this brain. Call list_projects.`);
    return { project, store: root.forProject(project.id), profile: getProfile(db(), project.id, s.profileSlug) };
  };
  const reading = (s) => {
    const limited = s.principal.kind === "token" && s.principal.projectId !== null;
    return s.projectId || limited ? requireProject(s) : { project: null, store: root.forNoProject(), profile: null };
  };
  const visible = (s, ref) => {
    const id = /^K-\d+$/i.test(ref) && getKnowledge(db(), ref.toUpperCase())?.memoryId || ref;
    const m = readAnyMemory(root, id);
    const row = db().prepare("SELECT project_id FROM memories WHERE id = ?").get(id);
    const mayRead = s.projectId ? row?.project_id === null || row?.project_id === s.projectId : m?.scope === "global";
    if (!m || !mayRead) throw new Error(`Memory ${id} not found ${s.projectId ? "in this project" : "among the memories that apply everywhere"}.`);
    return m;
  };
  const witnessOf = async (s, callId) => {
    const conversation = callId ? await opts.learning?.conversationOf(s) : null;
    return { session: s.run ?? s.id, ...callId ? { call: callId } : {}, ...conversation ? { conversation } : {} };
  };
  const actor = (s) => `agent:${s.profileSlug ?? "agent"}${s.client ? `@${s.client}` : ""}`;
  const settled = async (s, by) => {
    try {
      if (by?.call && !by.conversation && opts.learning?.places(s)) return [];
      const { believed } = await settleKnowledge(root);
      return believed.length ? [`Enough separate sessions are now behind ${believed.join(", ")}, so agents get it as knowledge.`] : [];
    } catch {
      return [];
    }
  };
  return [
    {
      name: "get_context",
      description: "Start here. Returns this project's summary, your role and working preferences, the rules in force, recent decisions and checkpoints, and the memories relevant to your task.",
      inputSchema: zodToInputSchema(getContextSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = getContextSchema.parse(args);
        const { project, store, profile } = reading(s);
        const out = project ? [`# ${project.name} (\`${project.id}\`)`] : ["# No project", outside(s)];
        if (project?.purpose) out.push(project.purpose);
        if (project) out.push("", "## You", ...profileBlock(profile));
        const listed = /* @__PURE__ */ new Set();
        const list = (part, m, extra = "", max) => {
          listed.add(m.id);
          given.show(part, [m.id]);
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
          out.push("", "## Corrections in force", "Earlier work was rejected or had to be fixed because of these. They apply to new work too, also where the code at hand does not show them yet. The user's own instructions win if they conflict.");
          for (const m of corrections) list("corrections", m);
        }
        const everywhere = db().prepare("SELECT 1 FROM memories WHERE id = ? AND scope = 'global'");
        const rules = beliefs(db(), project?.id ?? null).filter((k) => project || everywhere.get(k.memoryId)).slice(0, MAX_BELIEFS);
        const reachable = project ? db().prepare("SELECT id FROM memories WHERE status = 'active' AND (project_id IS NULL OR project_id = ?)").all(project.id) : db().prepare("SELECT id FROM memories WHERE status = 'active' AND scope = 'global'").all();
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
              list("preferences", m, "", PREFERENCES_ROOM);
            }
          }
          if (left) out.push(`- ${left} more did not fit here. Read them with search, types ["user_preference"].`);
        }
        const found = (await store.search({ types: ["task_pattern"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_PATTERNS + 50 })).memories;
        const isRule = ruleCodes(db(), found.map((m) => m.id));
        const patterns = withoutOutdated(found.filter((m) => !isRule.has(m.id))).slice(0, MAX_PATTERNS);
        const say = (k, what) => {
          listed.add(k.memoryId);
          given.show("rules", [k.memoryId]);
          const seen = k.standing.sessions >= k.standing.needed ? `from ${k.standing.sessions} sessions` : "confirmed by the user";
          out.push(short({ id: k.memoryId, type: "task_pattern", content: ruleText(k), weight: 1, scope: k.projectId ? "project" : "global" }, `, ${what} ${k.code}, ${seen}`, 900));
        };
        const known = rules.filter((k) => k.kind === EXPLANATION);
        if (known.length) {
          out.push("", "## Knowledge", "Worked out by putting several sessions together: why things go the way they do here. If you find that one no longer holds, report a correction that supersedes it.");
          for (const k of known) say(k, "knowledge");
        }
        const older = rules.filter((k) => k.kind !== EXPLANATION);
        if (older.length || patterns.length) {
          out.push("", "## Rules and ways of working");
          for (const k of older) say(k, "rule");
          for (const m of patterns) list("ways", m);
        }
        const learned = withoutOutdated((await store.search({ category: "learned", scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_LEARNED })).memories);
        if (learned.length) {
          out.push("", "## Mistakes earlier sessions kept making", "The brain noticed these by itself. check_action knows more of them.");
          for (const m of learned) out.push(short(m, "", 320));
          given.show("mistakes", learned.map((m) => m.id));
        }
        store.markUsed([...listed]);
        const recent = await store.search({ types: ["session_summary", "codebase_fact"], scope: "project", sortBy: "created", sortOrder: "desc", limit: 12 });
        const notable = withoutOutdated(recent.memories).filter((m) => m.type === "session_summary" || m.category === "decision" || m.category === "correction").slice(0, 5);
        if (notable.length) {
          out.push("", "## Recent decisions and checkpoints");
          for (const m of notable) list("recent", m, `, ${m.createdAt.slice(0, 10)}`);
        }
        if (p.task && p.task.trim()) {
          const trace = await runRecallTrace(store, { query: p.task, scope: "all", limit: p.limit + listed.size, origin: actor(s) });
          const fresh = trace.selected.filter((e) => !listed.has(e.id)).slice(0, p.limit);
          const near = trace.related.filter((x) => !listed.has(x.id)).slice(0, 4);
          given.traceId = trace.id;
          given.show("relevant", fresh.map((e) => e.id));
          given.show("linked", near.map((e) => e.id));
          out.push("", `## Relevant to: ${p.task.trim()}`);
          if (fresh.length === 0) out.push(listed.size ? "Nothing beyond the memories above." : "Nothing stored matches this task yet.");
          out.push(...recalled(db(), fresh));
          out.push(...linked(db(), near));
        } else {
          const top = await store.search({ scope: project ? "project" : "all", sortBy: "weight", sortOrder: "desc", limit: p.limit });
          if (top.memories.length) {
            out.push("", project ? "## Most important project memories" : "## Most important memories");
            const rest = withoutOutdated(top.memories).filter((x) => !listed.has(x.id));
            for (const m of rest) out.push(short(m));
            given.show("important", rest.map((m) => m.id));
          }
        }
        if (project) {
          const total = db().prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id).c;
          out.push("", `${total} active memories in this project. Use recall for anything specific, and report what you learn.`);
        } else out.push("", `${reachable.length} active memories apply everywhere. Use recall for anything specific.`);
        return out.join("\n");
      }
    },
    {
      name: "recall",
      description: "Search this project's memory (and global memories) for anything relevant to a question. Semantic plus keyword, follows links between memories.",
      inputSchema: zodToInputSchema(recallSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = recallSchema.parse(args);
        const { project, store } = reading(s);
        const trace = await runRecallTrace(store, { query: p.query, scope: p.scope, limit: p.limit, types: p.types, origin: actor(s) });
        given.traceId = trace.id;
        if (!trace.selected.length) return `No memories match "${p.query}". ${project ? "If you find the answer, report it." : outside(s)}`;
        const near = trace.related.slice(0, 5);
        given.show("relevant", trace.selected.map((e) => e.id));
        given.show("linked", near.map((e) => e.id));
        const out = recalled(db(), trace.selected, true);
        out.push(...linked(db(), near));
        if (!project) out.push("", outside(s));
        return out.join("\n");
      }
    },
    {
      name: "report",
      description: "Record what you learned so future agents know it: discovery, decision, correction (pass supersedes), preference, lesson, procedure, or checkpoint (a short summary of where the work stands before you stop). Duplicates reinforce the existing memory.",
      inputSchema: zodToInputSchema(reportSchema),
      handler: async (args, s, given = new Delivery(), callId) => {
        const p = reportSchema.parse(args);
        if (p.explains) {
          const { question, ...explanation } = p.explains;
          return opts.learning ? opts.learning.answer(s, question, { ...explanation, why: p.content }) : "Learning from sessions is off, so there is no open question.";
        }
        const { project, store } = requireProject(s);
        const kind = REPORT_KINDS[p.kind];
        const category = p.severity !== "info" && kind.type === "lesson_learned" ? p.severity : kind.category;
        const metadata = { reportKind: p.kind, reportedBy: s.profileSlug, client: s.client, via: s.via };
        if (p.command) metadata.command = p.command;
        if (p.filePath) metadata.filePath = p.filePath;
        const ids = [p.supersedes ?? []].flat().flatMap((x) => x.match(/[\w-]+/g) ?? []);
        const superseded = [...new Map(ids.map((id) => visible(s, id)).map((m2) => [m2.id, m2])).values()];
        const refType = p.ref ? /^https?:/.test(p.ref) ? "url" : /^#?\d+$/.test(p.ref) ? "pr" : /^[0-9a-f]{7,40}$/.test(p.ref) ? "commit" : "file" : void 0;
        const by = await witnessOf(s, callId);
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
            source: { project: project.id, ...by, ...p.ref ? { ref: p.ref, refType } : {} },
            metadata
          },
          `report:${p.kind}`,
          actor(s)
        );
        const lines = [`${before.has(m.id) ? "Already known, so reinforced instead of adding" : "Recorded"} ${p.kind} as [${m.id}] (${m.type}) in ${project.name}.`];
        const old = superseded.filter((x) => x.id !== m.id);
        const askedBefore = db().prepare("SELECT 1 FROM relationships WHERE source_id = ? AND type = 'contradicts'").get(m.id) !== void 0;
        for (const x of old) {
          if (x.status !== "active") {
            lines.push(`The superseded memory [${x.id}] was already out of use.`);
            continue;
          }
          await deweightMemory(store, x.id, `superseded by ${m.id}`, actor(s));
          try {
            await relateMemories(store, m.id, x.id, "contradicts", `correction by ${actor(s)}`, actor(s));
          } catch {
          }
          lines.push(`Weakened the superseded memory [${x.id}] and linked it as contradicted.`);
        }
        if (old.length < superseded.length) {
          lines.push(
            old.length ? `[${m.id}] itself was left as it is: the new text states the same thing.` : "Nothing was corrected: the new text states the same thing as the memory it should replace. Report again and say what is different."
          );
        }
        lines.push(...await settled(s, by));
        const near = old.length && !askedBefore ? store.nearest(old.map((x) => x.id), COPIES_SHOWN, [m.id]) : [];
        if (near.length) {
          given.show("nearest", near.map((x) => x.id));
          const rules = ruleCodes(db(), near.map((x) => x.id));
          lines.push(
            "",
            "Does any of these still say the old thing? Correct it too.",
            ...near.map((x) => short(x, rules.has(x.id) ? `, ${rules.get(x.id)}` : "", COPY_CHARS)),
            "If so, call report again with the same content and its id in supersedes; several ids are fine. If one is only partly wrong, correct it on its own and repeat what is still true in it. Leave the rest as they are."
          );
        }
        if (p.command || p.filePath) lines.push("check_action will now surface this when a matching action comes up.");
        return lines.join("\n");
      }
    },
    {
      name: "check_action",
      description: "Before a risky or irreversible action, ask whether stored lessons, corrections or preferences say anything about it. Returns allow, warn or block with the memories behind it.",
      inputSchema: zodToInputSchema(checkActionSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = checkActionSchema.parse(args);
        const { project, store } = reading(s);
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
          given.show("warned", [rule.memoryId]);
          if (decision === "block") out.push("Do not run this as written. Tell the user what memory blocked it; they can override.");
        }
        const noticed = await opts.learning?.check(s, { tool: p.tool, command: p.command, filePath: p.filePath }) ?? [];
        for (const w of noticed) out.push(`WARN, learned from earlier failures: ${w.text}`);
        given.show("warned", noticed.flatMap((w) => w.memoryId ?? []));
        const query = [p.action, p.command, p.filePath].filter(Boolean).join(" ");
        const related = await store.recall({ query, scope: "all", limit: 2, types: ["lesson_learned", "user_preference", "task_pattern"], withoutCategory: "learned", rankBy: "relevance", traverse: false });
        const oldRelated = supersededBy(db(), related.map((x) => x.memory.id));
        const extra = related.filter((r) => r.memory.id !== rule?.memoryId && !oldRelated.has(r.memory.id));
        if (extra.length) {
          out.push(rule || noticed.length ? "Also consider:" : "No hard rule matched. Related lessons and preferences:");
          for (const r of extra) out.push(short(r.memory));
          given.show("considered", extra.map((r) => r.memory.id));
        }
        if (!out.length) return `ALLOW: nothing stored about this action. ${project ? "If it teaches you something, report it." : outside(s)}`;
        if ((!rule || decision === "none") && !noticed.length) out.unshift("ALLOW (with notes):");
        if (!project) out.push("", outside(s));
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
        if (!rows.length) return "No projects yet. The user can add one in the RealMemory app (Projects > Add a project).";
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
      handler: async (args, s, given = new Delivery()) => {
        const p = searchSchema.parse(args);
        const { store } = reading(s);
        const r = await store.search({ ...p, types: p.types, sortOrder: "desc" });
        if (!r.memories.length) return "No memories match.";
        given.show("listed", r.memories.map((m) => m.id));
        return [`${r.total} match; showing ${r.memories.length} from ${r.offset}.`, ...r.memories.map((m) => short(m, `, w ${m.weight.toFixed(2)}`))].join("\n");
      }
    },
    {
      name: "get_memory",
      description: "Read one memory in full by id, with its links.",
      inputSchema: zodToInputSchema(idSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = idSchema.parse(args);
        reading(s);
        const full = await root.get(visible(s, p.id).id, true);
        given.show("opened", [full.memory.id]);
        return JSON.stringify(full, (key, value) => key === "embedding" ? void 0 : value, 2);
      }
    },
    {
      name: "relate",
      description: "Link two memories: reinforces, contradicts, extends, exception_to, derived_from.",
      inputSchema: zodToInputSchema(relateSchema),
      handler: async (args, s) => {
        const p = relateSchema.parse(args);
        const { store } = requireProject(s);
        const source = visible(s, p.sourceId).id;
        const target = visible(s, p.targetId).id;
        await relateMemories(store, source, target, p.type, p.reason ?? `linked by ${actor(s)}`, actor(s));
        return [`Linked [${source}] ${p.type} [${target}].`, ...await settled(s)].join("\n");
      }
    },
    {
      name: "reinforce",
      description: "Confirm a memory proved right again (raises its weight). Use instead of reporting the same thing twice.",
      inputSchema: zodToInputSchema(reinforceSchema),
      handler: async (args, s, _given, callId) => {
        const p = reinforceSchema.parse(args);
        const { store } = requireProject(s);
        const by = await witnessOf(s, callId);
        const m = await reinforceMemory(store, visible(s, p.id).id, p.reason ?? `confirmed by ${actor(s)}`, actor(s), by);
        return [`Reinforced [${m.id}]; weight is now ${m.weight.toFixed(2)}.`, ...await settled(s, by)].join("\n");
      }
    },
    {
      name: "archive",
      description: "Stop a memory from surfacing because it is wrong or obsolete (reversible in the app). Prefer report kind=correction with supersedes when there is a replacement.",
      inputSchema: zodToInputSchema(archiveSchema),
      handler: async (args, s) => {
        const p = archiveSchema.parse(args);
        const { store } = requireProject(s);
        const { id } = visible(s, p.id);
        archiveMemory(store, id, p.reason, actor(s));
        return [`Archived [${id}]. It can be restored in the RealMemory app.`, ...await settled(s)].join("\n");
      }
    }
  ];
}

// src/service/agents.ts
var UNNAMED = "unnamed";
function agentKey(client) {
  return (client ?? "").replace(/\s+v?\d[\w.-]*$/, "").trim().toLowerCase() || UNNAMED;
}
function listAgents(db, open2, unplugged) {
  const by = /* @__PURE__ */ new Map();
  const of = (key) => {
    let a = by.get(key);
    if (!a) by.set(key, a = { key, open: open2.get(key) ?? 0, sessions: 0, starts: [], calls: 0, firstSeen: null, lastSeen: null, lastTool: null, projectIds: [], remote: false, unplugged: unplugged.includes(key) });
    return a;
  };
  const rows = db.prepare("SELECT client, project_id, via, started_at, last_seen_at, calls, last_tool FROM agent_sessions ORDER BY last_seen_at DESC").all();
  for (const r of rows) {
    const a = of(agentKey(r.client));
    a.sessions++;
    a.starts.push(Math.floor(Date.parse(r.started_at) / 1e3));
    a.calls += r.calls;
    a.lastSeen ??= r.last_seen_at;
    a.lastTool ??= r.last_tool;
    if (!a.firstSeen || r.started_at < a.firstSeen) a.firstSeen = r.started_at;
    if (r.project_id && !a.projectIds.includes(r.project_id)) a.projectIds.push(r.project_id);
    if (r.via === "remote") a.remote = true;
  }
  for (const key of unplugged) of(key);
  return [...by.values()];
}
var UNPLUGGED_ANSWER = "RealMemory is unplugged for this agent: the user disconnected it in the RealMemory app. Nothing was read and nothing was saved. Carry on without memory. Try again when the next task starts, or when the user says it is plugged back in.";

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
    this.opts = opts;
    this.tools = createAgentTools(root, opts);
  }
  root;
  opts;
  sessions = /* @__PURE__ */ new Map();
  tools;
  /** Number of open MCP sessions. */
  get openSessions() {
    return this.sessions.size;
  }
  /** How many sessions each agent has open now, by `agentKey`. */
  openByAgent() {
    const out = /* @__PURE__ */ new Map();
    for (const { session } of this.sessions.values()) {
      const key = agentKey(session.client);
      out.set(key, (out.get(key) ?? 0) + 1);
    }
    return out;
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
    const path = via === "local" ? url.searchParams.get("path") : null;
    if (!wanted) {
      const remote = url.searchParams.get("remote");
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
    const run2 = url.searchParams.get("run");
    const session = {
      id: "",
      run: run2 && /^[\w-]{8,64}$/.test(run2) ? run2 : null,
      via,
      principal,
      projectId,
      profileSlug: profile?.slug ?? null,
      client: null,
      folder: path
    };
    const server = this.buildServer(session);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID2(),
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
      if (this.opts.unplugged?.().includes(agentKey(session.client))) return { content: [{ type: "text", text: UNPLUGGED_ANSWER }], isError: true };
      try {
        const input = request2.params.arguments ?? {};
        const callId = callIdOf(request2.params._meta);
        const given = new Delivery();
        const answer = await tool.handler(input, session, given, callId);
        if (DELIVERING_TOOLS.has(tool.name) || Object.keys(given.memories).length > 0) {
          try {
            recordDelivery(this.root.connection(), tool.name, session, callId, given);
          } catch {
          }
        }
        const question = await this.opts.learning?.question(session, tool.name, callId).catch(() => null);
        const text = question ? `${answer}

${question}` : answer;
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
function callIdOf(meta) {
  const id = meta?.["claudecode/toolUseId"];
  return typeof id === "string" ? id : null;
}
function samePrincipal(a, b) {
  if (a.kind !== b.kind) return false;
  return a.kind === "local" || b.kind === "token" && a.tokenId === b.tokenId;
}

// src/service/learning.ts
import { existsSync as existsSync8 } from "fs";
import { dirname as dirname4, join as join8 } from "path";

// src/learning/errors.ts
var SHELL = /^(?:\(eval\)|\/?(?:[\w./-]*\/)?(?:zsh|bash|sh|dash)|zsh)(?::\s*(?:line )?\d+)?:\s*(?:\d+:\s*)?(?:line \d+:\s*)?(.+)$/;
var BUILTIN = /^(source|\.|cd|export|read|eval|trap|unset|declare): /;
var EXCEPTION = /^(?:\w+\.)*(\w*(?:Error|Exception|Interrupt|Warning|Exit|NotFound|Timeout))(?: \[(\w+)\])?: (.+)$/;
var FATAL = /^(?:\[?(?:error|fatal|err!?|failed|failure|panic)\]?:|npm (?:ERR!|error)|error(?:\[[\w-]+\]| TS\d+)?:|E: |GraphQL: |HTTP \d{3}\b|✘ \[ERROR\]|X )\s*(.+)$/i;
var SHOUTED = /^(?:ERROR|FATAL)[: ]\s*(.{6,})$/;
var ASSERTION = /^(?:AssertionError|expect\w*\b|FAIL\b|✖|×)/;
var SAYS_SO = /^(?:unknown (?:json field|flag|option|command|argument|subcommand|shorthand flag)|unrecognized (?:argument|option)|invalid (?:argument|option|value|flag|choice)|no such (?:file|command|option|tool|container|service)|command not found|could not |cannot |can't |unable to |failed to |permission denied|access denied|file does not exist|string to replace not found|file has not been read|not a git repository|you must |missing (?:required|script)|expected an? \w+ but got|required (?:flag|option|argument)|connection (?:refused|timed out)|[\w.]{3,40}: (?:timeout \d+|net::err_)|enoent\b|eacces\b|eaddrinuse\b|(?:output|input) does not match|the following (?:arguments|required))/i;
var JSON_ERROR = /^\{.{0,120}"(?:error|errors|_tag|code|status)".*?"message"\s*:\s*"((?:[^"\\]|\\.){6,300})"/;
var COMPLAINT = /no such|not found|cannot|can't|could not|couldn't|unable|invalid|unknown|unrecognized|illegal|denied|not permitted|refused|failed|failure|error|usage|used in|must |missing|required|unexpected|syntax|not a |not in |does ?n[o']t|did not|is not|already|too (?:many|few|long|large)|out of|timed? ?out|unsupported|expected|bad |fatal|attempt to|is a directory|no \w+ found|\(HTTP [45]\d\d\)|no matches|ambiguous|conflict|exceed/i;
var CHECKERS = /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|lint|typecheck|type-check|check|build|verify|ci:)|(?:npx |bunx |pnpm exec )?(?:vitest|jest|mocha|playwright test|tsc|eslint|biome|prettier|pytest|ruff|mypy|vite build|next (?:build|lint))\b|node --test|cargo (?:test|check|clippy|build)|go (?:test|vet|build)|make\b|pytest|terraform (?:plan|validate))/;
var SETUP = /cannot find (?:module|package)|no module named|err_module_not_found|command not found|not found: |unknown (?:option|flag|argument|command)|no such file|enoent|eacces|permission denied|eaddrinuse|address already in use|not installed|missing script|invalid name|could not determine executable|no test files|dubious ownership|out of memory|enospc|no space left/i;
var LOOKERS = new Set("ls cat head tail wc grep egrep rg sed awk stat file du find diff cmp less more jq tree readlink realpath md5sum sha256sum nl".split(" "));
var NOT_THERE = /no such file|cannot (?:access|open|find)|does not exist|not found|enoent|no module named|unknown revision|not a valid/i;
var CODE_BUG = /^(?:Key|Type|Attribute|Index|Name|Value|Reference|Syntax|Range|ZeroDivision|UnboundLocal|Indentation|JSONDecode|Unicode\w*|Assertion)Error\b/;
var isNotThere = (cause) => NOT_THERE.test(cause);
function kindOf(text, program) {
  if (program && LOOKERS.has(program) && NOT_THERE.test(text)) return "look";
  return CODE_BUG.test(text) ? "code" : "tool";
}
var KILLED = /* @__PURE__ */ new Set([124, 129, 130, 137, 143, 144]);
function maskCause(line, command) {
  let subject = null;
  const keep = (s2) => {
    const t = s2.trim().replace(/[:,]+$/, "");
    if (!subject && t && t.length <= 60 && !/^[\d\s.:]+$/.test(t)) subject = t;
  };
  let s = line.replace(/\u001b\[[0-9;]*m/g, "").replace(/^([\w.+@-]{2,40}): ((?:command )?not found)$/i, "command not found: $1").replace(/https?:\/\/[^\s"')]+/g, "<url>").replace(/\[(?:secret|id|ip|email|query)\]/g, "<x>").replace(/'([^']{1,200})'|"([^"]{1,200})"|`([^`]{1,200})`|\u201c([^\u201d]{1,200})\u201d|\u2018([^\u2019]{1,200})\u2019/g, (_m, a, b, c, d, e) => {
    keep(a ?? b ?? c ?? d ?? e);
    return "<x>";
  }).replace(/(?:~|\.{1,2})?(?:\/[\w.@~+\-[\]()%:]+)+\/?/g, (m) => {
    if (m.length > 1) keep(m.replace(/:\d+(?::\d+)?$/, ""));
    return "<path>";
  }).replace(/\b[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|json|py|sh|md|sql|ya?ml|toml|css|html|log|txt|png|jsonl|lock)\b(?::\d+)*/g, (m) => {
    keep(m);
    return "<file>";
  }).replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, "<hash>").replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const tail2 = /^(.*?(?:not found|no such file or directory|unknown \w+(?: \w+)?|no matches found|unrecognized \w+|invalid \w+))(?::| -*)\s*([^<].{0,80})$/i.exec(s);
  if (tail2 && command.includes(tail2[2].replace(/[.,]$/, "").split(" ")[0])) {
    keep(tail2[2]);
    s = `${tail2[1]}: <${tail2[2].trim().includes(" ") ? "words" : "word"}>`;
  }
  return { cause: s.slice(0, 160), subject };
}
var isCode = (line) => /[,;{([]$/.test(line);
var plain = (line) => line.replace(/^<tool_use_error>/, "").replace(/<\/tool_use_error>$/, "").replace(/^Error: (?=<|\w+Error\b)/, "");
var isProgram = (name, programs) => programs.has(name) || programs.has(name.replace(/(?:-\w*\d[\w.]*|[\d.]+)$/, ""));
var NAMED = /^([\w.+-]{2,30}): (?:error: |fatal: )?(.+)$/;
function mayComplain(line) {
  const text = plain(line.replace(/\u001b\[[0-9;]*m/g, "").trim());
  if (text.length < 6 || text.length > 600 || isCode(text)) return false;
  const shell = SHELL.exec(text);
  if (shell && COMPLAINT.test(shell[1])) return true;
  if (EXCEPTION.test(text) || FATAL.test(text) || SHOUTED.test(text) || SAYS_SO.test(text) || JSON_ERROR.test(text)) return true;
  const named = NAMED.exec(text);
  return Boolean(named && COMPLAINT.test(named[2]));
}
function mayAdvise(line) {
  return line.length <= 300 && ADVICE.test(line.trim());
}
function errorLines(output, command, programs, failedTool = false) {
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  const all = output.split("\n").map((l) => l.replace(/\u001b\[[0-9;]*m/g, "").trim());
  let at = 0;
  const add = (text, program) => {
    const { cause, subject } = maskCause(text, command);
    if (cause.length < 6 || seen.has(cause) || found.length >= 8) return;
    seen.add(cause);
    found.push({ text: text.slice(0, 240), cause, program, subject, advice: findAdvice(all, at, command), kind: kindOf(text, program) });
  };
  for (at = 0; at < all.length; at++) {
    const line = all[at];
    if (line.length < 6 || line.length > 600 || isCode(line)) continue;
    const text = plain(line);
    const shell = SHELL.exec(text);
    if (shell && COMPLAINT.test(shell[1])) {
      const own = BUILTIN.exec(shell[1])?.[1].replace(/^\.$/, "source");
      add(shell[1], own && programs.has(own) ? own : "shell");
      continue;
    }
    const exception = EXCEPTION.exec(text);
    if (exception && !/Warning$/.test(exception[1])) {
      add(`${exception[1]}: ${exception[3]}`, null);
      continue;
    }
    const named = NAMED.exec(text);
    if (named && isProgram(named[1], programs) && COMPLAINT.test(named[2])) {
      add(`${named[1]}: ${named[2]}`, named[1]);
      continue;
    }
    const fatal = FATAL.exec(text);
    if (fatal && fatal[1].length > 5 || SHOUTED.test(text)) {
      add(text, null);
      continue;
    }
    const json = JSON_ERROR.exec(text);
    if (json) add(json[1], null);
    else if (SAYS_SO.test(text)) add(text, null);
  }
  if (!found.length && failedTool) {
    at = all.findIndex((l) => l.length >= 6);
    if (at >= 0) add(plain(all[at]).slice(0, 300), null);
  }
  return found;
}
var ADVICE = /^(?:to (?:add|fix|allow|resolve|use|install|run)\b.{5,}|(?:please )?(?:use|try|run|install|add|set|pass|specify) (?![-(=]).{8,}|did you mean\b.{4,}|(?:hint|next step): .{8,}|.*\bis not available\b.{0,30}[\u2014-].{8,}|.*\b(?:try|run|use|replaced by) [`'"].{4,})/i;
function findAdvice(lines, from, command) {
  for (let i = from; i < Math.min(lines.length, from + 5); i++) {
    const l = lines[i].replace(/^<tool_use_error>|<\/tool_use_error>$/g, "").replace(/^Error: /, "");
    if (l.length > 300 || !ADVICE.test(l) || command.includes(l)) continue;
    const next = l.endsWith(":") ? lines.slice(i + 1, i + 3).find((x) => x.length > 0) : void 0;
    if (l.endsWith(":") && (!next || mayComplain(next))) continue;
    const text = (next ? `${l} ${next}` : l).replace(/(?:~|\.{1,2})?(?:\/[\w.@~+-]+){2,}\/?/g, "<path>").replace(/https?:\/\/\S+/g, "<url>");
    return text.slice(0, 220);
  }
  return null;
}
function checkerRan(steps) {
  return steps.some((s) => CHECKERS.test([s.program, ...s.args.filter((a) => !a.startsWith("-")).slice(0, 2)].join(" ")) || s.program === "node" && s.args.includes("--test"));
}
function judge(action, steps, lines) {
  if (action.report === "blocked" || action.report === "declined") return "refused";
  const crashed = /^Traceback \(most recent call last\)/m.test(action.output) && steps.some((s) => /^python/.test(s.program) && !s.args.includes("pytest"));
  const found = lines.length > 0 && (lines.every((l) => ASSERTION.test(l.text)) || checkerRan(steps) && !crashed && !lines.some((l) => SETUP.test(l.text)));
  if (action.report === "ok") {
    if (action.hiddenFailure) return lines.length ? "mistake" : "unsure";
    return lines.every((l) => l.kind === "look") ? "worked" : found ? "finding" : "unsure";
  }
  if (action.benign) return "noise";
  if (action.exitCode && KILLED.has(action.exitCode)) return "noise";
  if (action.command === void 0) return "mistake";
  if (lines.every((l) => l.kind === "look")) return checkerRan(steps) ? "finding" : "noise";
  if (found) return "finding";
  return "mistake";
}

// src/learning/experience.ts
var DAY = 864e5;
var Experience = class {
  /** How fast old experience counts for less. */
  constructor(halfLifeDays = 7) {
    this.halfLifeDays = halfLifeDays;
  }
  halfLifeDays;
  actions = [];
  names = [];
  ids = /* @__PURE__ */ new Map();
  stepAction = [];
  stepFacts = [];
  /** The same without free words, which only matter when an error names one. */
  stepTraits = [];
  stepText = [];
  byFact = [];
  byCause = /* @__PURE__ */ new Map();
  bySession = /* @__PURE__ */ new Map();
  byThread = /* @__PURE__ */ new Map();
  /** Steps of actions that worked, by conversation and kind of step. */
  worked = /* @__PURE__ */ new Map();
  rates = /* @__PURE__ */ new Map();
  all = { n: 0, bad: 0 };
  factId(name) {
    return this.ids.get(name);
  }
  factName(id) {
    return this.names[id];
  }
  /** The id of a fact, also when no step has had it yet. */
  intern(name) {
    let id = this.ids.get(name);
    if (id === void 0) {
      id = this.names.length;
      this.ids.set(name, id);
      this.names.push(name);
      this.byFact.push([]);
    }
    return id;
  }
  /** Remember an action. Returns its index. */
  add(action, steps) {
    const index = this.actions.length;
    const firstStep = this.stepAction.length;
    for (const s of steps) {
      const facts = new Int32Array(s.facts.size);
      let k = 0;
      for (const f of s.facts) facts[k++] = this.intern(f);
      facts.sort();
      const step = this.stepAction.length;
      this.stepAction.push(index);
      this.stepFacts.push(facts);
      this.stepText.push(s.text);
      this.stepTraits.push(facts.filter((f) => !this.names[f].startsWith("word:")));
      for (const f of facts) this.byFact[f].push(step);
      const bad = action.verdict === "mistake" ? 1 : 0;
      this.all.n++;
      this.all.bad += bad;
      for (const run2 of s.runs) {
        const r = this.rates.get(run2) ?? { n: 0, bad: 0 };
        r.n++;
        r.bad += bad;
        this.rates.set(run2, r);
      }
    }
    this.actions.push({ ...action, firstStep, lastStep: this.stepAction.length });
    if (action.verdict !== "mistake" && action.verdict !== "refused" && action.causes.length === 0) {
      const own = this.worked.get(action.thread) ?? this.worked.set(action.thread, /* @__PURE__ */ new Map()).get(action.thread);
      for (let i = 0; i < steps.length; i++) {
        for (const run2 of steps[i].runs) {
          const id = this.ids.get(run2);
          (own.get(id) ?? own.set(id, []).get(id)).push(firstStep + i);
        }
      }
    }
    for (const c of action.causes) this.causeList(c).push(index);
    (this.bySession.get(action.session) ?? this.bySession.set(action.session, []).get(action.session)).push(index);
    (this.byThread.get(action.thread) ?? this.byThread.set(action.thread, []).get(action.thread)).push(index);
    return index;
  }
  causeList(cause) {
    return this.byCause.get(cause) ?? this.byCause.set(cause, []).get(cause);
  }
  withCause(cause) {
    return this.byCause.get(cause) ?? [];
  }
  inSession(session) {
    return this.bySession.get(session) ?? [];
  }
  inThread(thread) {
    return this.byThread.get(thread) ?? [];
  }
  /** What the same conversation did after an action. */
  after(action) {
    const all = this.inThread(this.actions[action].thread);
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (all[mid] <= action) lo = mid + 1;
      else hi = mid;
    }
    return all.slice(lo, lo + 60);
  }
  /** Steps of this kind that worked in a conversation. */
  workedIn(thread, run2) {
    return this.worked.get(thread)?.get(run2) ?? [];
  }
  stepsWith(fact) {
    return this.byFact[fact] ?? [];
  }
  /** Share of recent actions with a step like this. */
  actionShare(fact) {
    const seen = /* @__PURE__ */ new Set();
    const steps = this.stepsWith(fact);
    const from = Math.max(0, this.actions.length - 8e3);
    for (let i = steps.length - 1; i >= 0 && this.stepAction[steps[i]] >= from; i--) seen.add(this.stepAction[steps[i]]);
    return seen.size / Math.max(1, this.actions.length - from);
  }
  /** Share of sessions that ever did this. */
  sessionShare(fact) {
    const seen = /* @__PURE__ */ new Set();
    for (const s of this.stepsWith(fact)) seen.add(this.actions[this.stepAction[s]].session);
    return seen.size / Math.max(1, this.bySession.size);
  }
  actionOf(step) {
    return this.stepAction[step];
  }
  factsOf(step) {
    return this.stepFacts[step];
  }
  /** What a step was given, masked by the sense and cut short. */
  textOf(step) {
    return this.stepText[step];
  }
  /** Facts of a step other than its free words. */
  traitsOf(step) {
    return this.stepTraits[step];
  }
  /** Its errors were thrown away, so nobody can say whether it worked. */
  isMuted(step) {
    const muted = this.factId("shape:hidden error output");
    return muted !== void 0 && this.has(step, muted);
  }
  has(step, fact) {
    const f = this.stepFacts[step];
    let lo = 0;
    let hi = f.length - 1;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      if (f[mid] === fact) return true;
      if (f[mid] < fact) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }
  /** How much an action still counts at `now`. */
  weight(action, now) {
    return 0.5 ** (Math.max(0, now - this.actions[action].at) / DAY / this.halfLifeDays);
  }
  /**
   * How likely this action is to fail, from how often its kinds of step really
   * did. A new kind of step starts from the average of everything seen.
   */
  expectedFailure(steps) {
    const base = (this.all.bad + 0.2) / (this.all.n + 10);
    let worst = steps.length ? 0 : base;
    for (const s of steps) {
      let rate = base;
      for (const run2 of s.runs) {
        const r = this.rates.get(run2);
        if (r) rate = (r.bad + rate * 10) / (r.n + 10);
      }
      worst = Math.max(worst, rate);
    }
    return worst;
  }
  /** 0 when the outcome was fully expected, near 1 when nobody saw it coming. */
  surprise(steps, verdict) {
    const p = this.expectedFailure(steps);
    return verdict === "mistake" ? 1 - p : p;
  }
};

// src/learning/shell.ts
var WRAPPERS = {
  sudo: 0,
  env: 0,
  nohup: 0,
  time: 0,
  command: 0,
  exec: 0,
  xargs: 0,
  nice: 0,
  stdbuf: 0,
  builtin: 0,
  setsid: 0,
  timeout: 1
};
var KEYWORDS = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "esac", "in"]);
var MAX_STEPS = 60;
function tokenize(src) {
  const tokens = [];
  let nested = [];
  const pending = [];
  let i = 0;
  let cur = "";
  let started = false;
  let quoted2 = false;
  let glob = false;
  const push = () => {
    if (started) tokens.push({ text: cur, kind: "word", quoted: quoted2, glob, ...nested.length ? { nested } : {} });
    nested = [];
    cur = "";
    started = quoted2 = glob = false;
  };
  const substitution = (from) => {
    let depth = 1;
    let j = from;
    let q2 = "";
    for (; j < src.length && depth > 0; j++) {
      const c = src[j];
      if (q2) {
        if (c === "\\" && q2 === '"') j++;
        else if (c === q2) q2 = "";
      } else if (c === "'" || c === '"') q2 = c;
      else if (c === "\\") j++;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    nested.push(src.slice(from, j - 1));
    return j;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") {
      push();
      i++;
      for (const h of pending.splice(0)) {
        const rest = src.slice(i);
        const end = new RegExp(`^[\\t ]*${h.delimiter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\t ]*$`, "m").exec(rest);
        h.token.heredoc = end ? rest.slice(0, end.index) : rest;
        i += end ? end.index + end[0].length : rest.length;
        if (src[i] === "\n") i++;
      }
      tokens.push({ text: ";", kind: "op", quoted: false, glob: false });
      continue;
    }
    if (c === " " || c === "	" || c === "\r") {
      push();
      i++;
      continue;
    }
    if (c === "#" && !started) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\\") {
      if (src[i + 1] === "\n") i += 2;
      else {
        cur += src[i + 1] ?? "";
        started = true;
        i += 2;
      }
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end === -1 ? src.length : end;
      cur += src.slice(i + 1, stop);
      started = quoted2 = true;
      i = stop + 1;
      continue;
    }
    if (c === '"') {
      started = quoted2 = true;
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length) {
          cur += src[i + 1];
          i += 2;
        } else if (src[i] === "$" && src[i + 1] === "(" && src[i + 2] !== "(") {
          i = substitution(i + 2);
          cur += "$()";
        } else cur += src[i++];
      }
      i++;
      continue;
    }
    if (c === "$" && src[i + 1] === "(") {
      if (src[i + 2] === "(") {
        const end = src.indexOf("))", i);
        i = end === -1 ? src.length : end + 2;
        cur += "0";
      } else {
        i = substitution(i + 2);
        cur += "$()";
      }
      started = true;
      continue;
    }
    if (c === "`") {
      const end = src.indexOf("`", i + 1);
      const stop = end === -1 ? src.length : end;
      nested.push(src.slice(i + 1, stop));
      cur += "$()";
      started = true;
      i = stop + 1;
      continue;
    }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      push();
      const m = /^<<-?\s*(?:'([^']+)'|"([^"]+)"|\\?([\w.-]+))/.exec(src.slice(i));
      if (m) {
        const token = [...tokens].reverse().find((t) => t.kind === "word") ?? tokens[tokens.length - 1];
        if (token) pending.push({ delimiter: m[1] ?? m[2] ?? m[3], token });
        i += m[0].length;
        continue;
      }
    }
    if (c === ">" || c === "<") {
      if (/^\d$/.test(cur) && !quoted2) {
        cur = "";
        started = false;
      }
      push();
      const last = tokens[tokens.length - 1];
      if (last?.kind === "word" && /^(?:>>?\s*\/dev\/null|>&-)/.test(src.slice(i)) && (src[i - 1] === "2" || src[i - 1] === "&" || /^>\s*\/dev\/null\s+2>&1/.test(src.slice(i)))) last.silenced = true;
      const m = /^(?:<<<|[<>]&\d|[<>]&-|[<>]+[|&]?)\s*/.exec(src.slice(i));
      i += m[0].length;
      if (!/&(\d|-)\s*$/.test(m[0])) {
        const t = /^(?:"(?:\\.|[^"])*"|'[^']*'|[^\s;|&()<>])+/.exec(src.slice(i));
        if (t) {
          i += t[0].length;
          if (last?.kind === "word" && m[0].startsWith(">")) last.target ??= t[0].replace(/^["']|["']$/g, "");
        }
      }
      continue;
    }
    if (c === "&" && src[i + 1] === ">") {
      push();
      i += 1;
      continue;
    }
    if (c === ";" || c === "|" || c === "&" || c === "(" || c === ")") {
      push();
      const two = src.slice(i, i + 2);
      const op = two === "&&" || two === "||" || two === ";;" || two === "|&" ? two : c;
      tokens.push({ text: op, kind: "op", quoted: false, glob: false });
      i += op.length;
      continue;
    }
    if (c === "*" || c === "?" || c === "[" && started) glob = true;
    cur += c;
    started = true;
    i++;
  }
  push();
  return tokens;
}
function joinPath(base, path, home = null) {
  let p = path;
  if (p === "~" || p.startsWith("~/")) p = (home ?? "~") + p.slice(1);
  if (!p.startsWith("/") && !p.startsWith("~")) {
    if (!base) return null;
    p = `${base}/${p}`;
  }
  const out = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && out.length) out.pop();
    else out.push(part);
  }
  return (p.startsWith("~") ? "" : "/") + out.join("/");
}
function expand(text, vars, folder) {
  let ok = true;
  const out = text.replace(/\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)|\$\(\)/g, (m, a, fallback, b) => {
    const name = a ?? b;
    if (name === "PWD" && folder) return folder;
    if (name === "HOME") return "~";
    const v = name ? vars.get(name) ?? fallback : void 0;
    if (v === void 0 || v.includes("$")) {
      ok = false;
      return m;
    }
    return v;
  });
  return ok ? out : null;
}
function braces(t) {
  const m = t.quoted ? null : /^([^{}]*)\{([^{}$]*,[^{}$]*)\}([^{}]*)$/.exec(t.text);
  return m ? m[2].split(",").slice(0, 12).map((x) => ({ ...t, text: m[1] + x + m[3] })) : [t];
}
function shellSteps(command, folder, home = null) {
  const steps = [];
  const shorthand = new Set([...command.matchAll(/\$\{?(\w+)/g)].map((m) => m[1]));
  const written = /* @__PURE__ */ new Map();
  const inner = (s) => ({ vars: new Map(s.vars), exported: [...s.exported], functions: new Map(s.functions) });
  const walk2 = (tokens, start, scope, depth) => {
    if (depth > 4) return start;
    const { vars, exported, functions } = scope;
    let at = start;
    const saved = [];
    let words = [];
    const flush = () => {
      const w = words;
      words = [];
      if (steps.length >= MAX_STEPS) return;
      for (const t of w) for (const n of t.nested ?? []) walk2(tokenize(n), at, inner(scope), depth + 1);
      const heredoc = w.map((t) => t.heredoc ?? "").join("");
      const target = w.find((t) => t.target)?.target;
      const goesTo = target ? joinPath(at, expand(target, vars, at) ?? "$", home) : null;
      if (heredoc && goesTo && !goesTo.includes("$")) written.set(goesTo, heredoc);
      let k = 0;
      const env = [];
      while (k < w.length && !w[k].quoted && KEYWORDS.has(w[k].text)) k++;
      if (/^(?:for|case|select|function)$/.test(w[k]?.text ?? "")) return;
      const readAssignments = (into) => {
        for (; k < w.length; k++) {
          const m = /^([A-Za-z_]\w*)\+?=([\s\S]*)$/.exec(w[k].text);
          if (!m) break;
          into.push(/^[A-Za-z][A-Za-z.-]{1,40}$/.test(m[2]) ? `${m[1]}=${m[2]}` : m[1]);
          vars.set(m[1], expand(m[2], vars, at) ?? m[2]);
        }
      };
      readAssignments(env);
      if (k >= w.length) return;
      if (/^(?:export|declare|local)$/.test(w[k].text)) {
        k++;
        while (k < w.length) {
          const before = k;
          readAssignments(exported);
          if (k === before) k++;
        }
        return;
      }
      const wrappers = [];
      for (; ; ) {
        const name = w[k]?.text.replace(/^.*\//, "");
        if (name === void 0 || !Object.hasOwn(WRAPPERS, name) || k + 1 >= w.length) break;
        wrappers.push(name);
        k++;
        while (k < w.length && w[k].text.startsWith("-")) k += /^-[InPLsS]$/.test(w[k].text) ? 2 : 1;
        for (let n = WRAPPERS[name]; n > 0 && k < w.length; n--) k++;
        readAssignments(env);
      }
      if (k >= w.length) return;
      let head = w[k].text.replace(/^\$\{\w+:-([\w.-]+)\}$/, "$1");
      let rest = w.slice(k + 1);
      const body = functions.get(head);
      if (body) {
        const own = inner(scope);
        own.functions.delete(head);
        own.exported.push(...env);
        const filled = body.flatMap((t) => /^\$[@*]$/.test(t.text) ? rest : [{ ...t, text: t.text.replace(/\$(\d)/g, (m, n) => rest[Number(n) - 1]?.text ?? m) }]);
        at = walk2(filled, at, own, depth + 1);
        return;
      }
      let fromVariable = false;
      const ref = !w[k].glob && /^\$\{?(\w+)\}?$/.exec(head);
      if (ref) {
        const value = vars.get(ref[1]);
        if (value) {
          const parts = value.trim().split(/\s+/);
          fromVariable = parts.length > 1 && !w[k].quoted;
          head = parts[0];
          rest = [...parts.slice(1).map((text) => ({ text, kind: "word", quoted: true, glob: false })), ...rest];
        }
      }
      const program = head === "." ? "source" : head.replace(/^.*\//, "");
      if (!program || KEYWORDS.has(program)) return;
      if (program === "cd" || program === "pushd") {
        const to = rest.find((t) => !t.text.startsWith("-"));
        const path = to ? expand(to.text, vars, at) : "~";
        at = path === null ? null : joinPath(at, path, home);
      }
      let here = at;
      let argsFromVariable = false;
      rest = rest.flatMap((t) => {
        const name = t.quoted ? null : /^\$\{?(\w+)\}?$/.exec(t.text);
        const parts = name && vars.get(name[1])?.trim().split(/\s+/) || [];
        if (parts.length < 2) return braces(t);
        argsFromVariable = true;
        return parts.map((text) => ({ ...t, text, quoted: true }));
      });
      const args = rest.map((t) => expand(t.text, vars, at) ?? t.text);
      const dir = program === "git" ? args.indexOf("-C") : -1;
      if (dir >= 0 && args[dir + 1]) here = args[dir + 1].includes("$") ? null : joinPath(at, args[dir + 1], home);
      const code = /^(?:python[\d.]*|node|bash|sh|zsh|ruby|perl|deno|bun)$/.test(program) ? args.findIndex((a) => /^-(?:[a-z]*c|e|p|-eval)$/.test(a)) : -1;
      const file = args.map((a) => a.startsWith("-") ? null : joinPath(at, a, home)).find((p) => p && written.has(p));
      steps.push({
        program,
        args,
        globs: rest.some((t) => t.glob && !t.quoted),
        fromVariable,
        argsFromVariable,
        env: [.../* @__PURE__ */ new Set([...exported, ...env])].filter((e) => !shorthand.has(e.split("=")[0])),
        folder: here,
        wrappers,
        programFolder: head.includes("/") ? head.slice(0, head.lastIndexOf("/")) || "/" : null,
        silenced: w.some((t) => t.silenced),
        script: heredoc || (code >= 0 ? args[code + 1] ?? "" : file ? written.get(file) : "")
      });
      if (/^(?:bash|sh|zsh)$/.test(program) && code >= 0 && args[code + 1]) {
        const own = inner(scope);
        own.exported.push(...env);
        walk2(tokenize(args[code + 1]), at, own, depth + 1);
      }
    };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.kind === "word") {
        words.push(t);
        continue;
      }
      if (t.text === "(" && words.length === 1 && tokens[i + 1]?.text === ")") {
        let open2 = i + 2;
        while (tokens[open2]?.kind === "op" && tokens[open2].text === ";") open2++;
        if (tokens[open2]?.text === "{") {
          let depthOf = 1;
          let end = open2 + 1;
          for (; end < tokens.length && depthOf > 0; end++) {
            if (tokens[end].quoted || tokens[end].kind !== "word") continue;
            if (tokens[end].text === "{") depthOf++;
            else if (tokens[end].text === "}") depthOf--;
          }
          functions.set(words[0].text, tokens.slice(open2 + 1, end - 1));
          words = [];
          i = end - 1;
          continue;
        }
      }
      flush();
      if (t.text === "(") saved.push(at);
      if (t.text === ")" && saved.length) at = saved.pop();
    }
    flush();
    return at;
  };
  walk2(tokenize(command), folder, { vars: /* @__PURE__ */ new Map(), exported: [], functions: /* @__PURE__ */ new Map() }, 0);
  return steps;
}

// src/learning/features.ts
var MAX_TEXT = 800;
var flat = (text) => text.replace(/\s+/g, " ").trim();
var EVERYDAY = new Set(
  "ls cat head tail grep egrep rg sed awk find echo printf cd pwd wc sort uniq cut tr which type test [ : source sleep true false date ps env export set unset read jq tee xargs dirname basename stat file du df mkdir cp mv rm ln touch chmod chown umask mktemp wait kill pkill pgrep diff cmp tar gzip zstd readlink realpath seq nproc uptime free id whoami uname break continue exit shift trap eval alias local return done for while printf column tac nl paste comm md5sum sha256sum base64 xxd ss command .".split(" ")
);
var LOADS = /* @__PURE__ */ new Set(["source", "alias"]);
var MAX_EARLIER = 8;
var WORD = /^[a-z][a-z0-9:_-]{1,24}$/;
var NO_SUBCOMMAND = new Set(
  "source ls cat head tail grep egrep rg sed awk find python python3 node bash sh zsh echo printf cp mv rm mkdir ln wc sort uniq cut tr diff cmp test which chmod chown touch stat du df sleep kill pkill pgrep jq tee xargs curl wget tar basename dirname date".split(" ")
);
var INLINE = /* @__PURE__ */ new Set(["python", "python3", "node", "bash", "sh", "zsh", "ruby", "perl"]);
var OWN_SHORTHAND = /^(?:\w{1,2}|(?!(?:https?|no|all)_proxy|npm_config)[a-z]\w*|PATH|HOME|PWD|TMPDIR|LANG|LC_\w+)(?:=|$)/;
var EXTENSION = /\.([a-z][a-z0-9]{0,5})$/i;
function describe(step, earlier) {
  const facts = /* @__PURE__ */ new Set();
  const plain3 = step.args.filter((a) => a && !a.startsWith("-"));
  const runs = [`run:${step.program}`];
  if (!NO_SUBCOMMAND.has(step.program)) {
    const subs = [];
    let valued = false;
    for (const a of step.args) {
      if (subs.length === 2) break;
      if (a.startsWith("-")) {
        valued = subs.length === 0 && /^-[A-Za-z]$/.test(a);
        continue;
      }
      if (valued) {
        valued = false;
        continue;
      }
      if (!WORD.test(a)) break;
      subs.push(a);
    }
    if (subs[0]) runs.push(`run:${step.program} ${subs[0]}`);
    if (subs[1]) runs.push(`run:${step.program} ${subs[0]} ${subs[1]}`);
  }
  for (const r of runs) facts.add(r);
  for (let i = 0; i < step.args.length; i++) {
    const a = step.args[i];
    if (!a.startsWith("-") || a === "-" || a === "--") continue;
    if (/^-\d+$/.test(a)) {
      facts.add("option:-#");
      continue;
    }
    if (INLINE.has(step.program) && /^-[ce]$/.test(a)) continue;
    const name = a.startsWith("--") ? a.split("=")[0] : a.slice(0, 12);
    facts.add(`option:${name}`);
    const setting = /^([A-Za-z][\w.-]{2,40})=/.exec(step.args[i + 1] ?? "");
    if (setting && a.length === 2) facts.add(`option:${name} ${setting[1]}`);
  }
  for (const e of step.env.slice(-12)) if (!OWN_SHORTHAND.test(e)) facts.add(`env:${e}`);
  for (const w of step.wrappers) facts.add(`through:${w}`);
  if (step.fromVariable) facts.add("shape:command kept in a variable");
  if (step.argsFromVariable) facts.add("shape:several arguments kept in one variable");
  if (step.globs) facts.add("shape:unquoted wildcard");
  if (step.globs || plain3.filter((a) => !/^\d+$/.test(a)).length > 1) facts.add("shape:several arguments");
  if (NO_SUBCOMMAND.has(step.program) && plain3[0] && /^\w[\w.-]*$/.test(plain3[0]) && /[a-z]/i.test(plain3[0])) facts.add("shape:file named without a folder");
  if (step.script) facts.add("shape:inline script");
  if (step.silenced) facts.add("shape:hidden error output");
  if (step.programFolder) facts.add(`from:${step.programFolder}`);
  if (step.folder && plain3.some((a) => a.startsWith("/") && !a.startsWith(`${step.folder}/`) && EXTENSION.test(a))) facts.add("shape:file from another folder");
  for (const a of plain3.slice(0, 12)) {
    const ext = EXTENSION.exec(a);
    if (ext) facts.add(`file:.${ext[1].toLowerCase()}`);
  }
  for (const e of earlier) if (!runs.includes(`run:${e}`)) facts.add(`after:${e}`);
  if (step.folder) addFolders(facts, step.folder);
  const words = /* @__PURE__ */ new Set();
  for (const w of `${step.args.join(" ")} ${step.script}`.match(/[A-Za-z_@][\w.@/-]{1,60}/g) ?? []) {
    if (words.size >= 120) break;
    words.add(w.replace(/[./-]+$/, ""));
  }
  for (const w of words) facts.add(`word:${w}`);
  return { runs, facts, text: flat(`${step.args.join(" ")} ${step.script}`).slice(0, MAX_TEXT) };
}
var EVERYWHERE = /^\/(?:home|Users|root|tmp|var|private|mnt|(?:home|Users)\/[^/]+)$/;
function addFolders(facts, folder) {
  let at = "";
  for (const part of folder.split("/").filter(Boolean).slice(0, 7)) {
    at += `/${part}`;
    if (!EVERYWHERE.test(at)) facts.add(`in:${at}`);
  }
}
function describeAction(action) {
  if (action.command !== void 0) {
    const steps = shellSteps(action.command, action.folder);
    const earlier = /* @__PURE__ */ new Set();
    const described = steps.map((step) => {
      const d = describe(step, earlier);
      if (earlier.size < MAX_EARLIER && (LOADS.has(step.program) || !EVERYDAY.has(step.program))) earlier.add(d.runs[Math.min(1, d.runs.length - 1)].slice(4));
      return d;
    });
    return { steps, described };
  }
  const facts = /* @__PURE__ */ new Set([`run:${action.tool}`]);
  if (action.folder) addFolders(facts, action.folder);
  if (action.filePath) {
    const ext = EXTENSION.exec(action.filePath);
    if (ext) facts.add(`file:.${ext[1].toLowerCase()}`);
    facts.add(`word:${action.filePath}`);
  }
  return { steps: [], described: [{ runs: [`run:${action.tool}`], facts, text: action.filePath ?? "" }] };
}

// src/learning/redact.ts
var RULES = [
  [/-----BEGIN[\s\S]*?-----END[^-]*-----/g, "[secret]"],
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, "[secret]"],
  // Known token prefixes.
  [/\b(?:sk|pk|rk|whsec|ghp|gho|ghs|ghu|ghr|github_pat|glpat|xox[abeprs]|rmt|re|npm|vcp|hf|shpat|dop_v1|sbp|sntrys)[_-][A-Za-z0-9_-]{12,}/g, "[secret]"],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g, "[secret]"],
  [/\bAIza[\w-]{20,}/g, "[secret]"],
  // user:password@host
  [/:\/\/[^/\s:@]+:[^/\s@]+@/g, "://[secret]@"],
  // Query strings carry signatures and tokens.
  [/(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>]+/g, "$1?[query]"],
  [/\b(authorization|proxy-authorization)(["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s"',;]+/gi, "$1$2[secret]"],
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [secret]"],
  // Anything assigned to a name that sounds secret. Shell references ($X) stay.
  [
    /((?:[A-Za-z0-9]+[_-])*(?:passw(?:or)?d|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key|credentials?)(?:[_-][A-Za-z0-9]+)*)(["']?\s*[:=]\s*["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/gi,
    "$1$2[secret]"
  ],
  // Settings such as SHOP_ANON_KEY=, whatever their value looks like.
  [/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|PASS|PWD|DSN|SALT|PIN))(["']?\s*[:=]\s*["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/g, "$1$2[secret]"],
  [/(--(?:password|passwd|token|secret|api-key|apikey|key)[ =]["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/gi, "$1[secret]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  [/\b(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]"],
  [/\b(?:cus|acct|pi|ch|sub|in|price|prod|evt|txn|cs|seti|pm)_[A-Za-z0-9]{8,}/g, "[id]"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]"]
];
function entropy(s) {
  const n = /* @__PURE__ */ new Map();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= k / s.length * Math.log2(k / s.length);
  return h;
}
function looksRandom(s) {
  if (/^[0-9a-f]+$/i.test(s)) return s.length >= 32;
  const digits = (s.match(/\d/g) ?? []).length;
  if (digits < 2 || !/[a-z]/i.test(s)) return false;
  const words = s.split(/[-_.+=]/).filter((w) => w.length > 0);
  if (words.every((w) => /^[A-Za-z]+$|^\d{1,8}$|^v?\d+[a-z]?$/.test(w) || w.length <= 6)) return false;
  return s.length >= 20 && entropy(s) > 3.4;
}
function redactLog(text) {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to);
  out = out.split(/([\w-]+["']?\s*[:=]\s*["']?\[secret\])/).map((part, i) => i % 2 ? part : scrubSecrets(part).replaceAll("[REDACTED]", "[secret]")).join("");
  return out.replace(/[A-Za-z0-9+=_-]{20,}/g, (s) => looksRandom(s) ? "[secret]" : s);
}

// src/learning/triggers.ts
var MAX_STEPS_PER_RUN = 5e3;
var MAX_PRESENT = 2;
var MAX_ABSENT = 3;
var PRIOR_RIGHT = 1;
var PRIOR_WRONG = 1;
var MIN_SPARED = 2;
var MIN_CLEARER = 0.03;
var NEVER_A_CAUSE = /^(?:after:|env:|shape:hidden error output)/;
var ADDABLE = /^(?:option|env|through|from|after):/;
var BELONGS_TO = [
  [/^GIT_/, /^(?:git|gh|glab)$/],
  [/^(?:PYTHON|PIP_|UV_|VIRTUAL_ENV)/, /^(?:python|pip|uv|pytest|poetry)/],
  [/^(?:NODE|NPM)_/i, /^(?:node|npm|npx|pnpm|yarn|bun|tsx?|tsc|vitest|jest|next|vite)$/],
  [/^(?:GH|GITHUB)_/, /^gh$/],
  [/^DOCKER_/, /^docker/],
  [/^KUBE/, /^(?:kubectl|helm)$/],
  [/^(?:CARGO|RUST)/, /^(?:cargo|rustc)$/]
];
var madeFor = (setting, program) => BELONGS_TO.some(([name, tool]) => name.test(setting) && tool.test(program));
var concerns = (setting, program) => BELONGS_TO.every(([name, tool]) => !name.test(setting) || tool.test(program));
function usable(name, o) {
  if (name.startsWith("word:")) return o.subjects.has(name.slice(5));
  if (o.beforeStart && name.startsWith("option:")) return false;
  if (name === "option:-#" && !o.aboutOptions) return false;
  if (name.startsWith("env:") && !concerns(name.slice(4), o.program)) return false;
  return !name.startsWith("run:");
}
function matches(exp, step, t) {
  return exp.has(step, t.run) && t.present.every((f) => exp.has(step, f)) && !t.absent.some((f) => exp.has(step, f)) && fitsText(exp.textOf(step), t);
}
var fitsText = (text, t) => !(t.has?.some((x) => !text.includes(x)) || t.lacks?.some((x) => text.includes(x)));
function wouldMatch(exp, step, t) {
  const has = (f) => step.facts.has(exp.factName(f));
  return has(t.run) && t.present.every(has) && !t.absent.some(has) && fitsText(step.text, t);
}
function findTrigger(exp, o) {
  const failures = o.failures.filter(o.inScope);
  const failed = new Set(failures);
  const sessionsOf = (actions) => new Set([...actions].map((a) => exp.actions[a].session)).size;
  if (sessionsOf(failures) < o.minSessions) return null;
  const runs = /* @__PURE__ */ new Map();
  for (const a of failures) {
    const { firstStep, lastStep } = exp.actions[a];
    for (let s = firstStep; s < lastStep; s++) {
      for (const f of exp.traitsOf(s)) if (exp.factName(f).startsWith("run:")) (runs.get(f) ?? runs.set(f, /* @__PURE__ */ new Set()).get(f)).add(a);
    }
  }
  const programOf2 = (run2) => exp.factName(run2).slice(4).split(" ")[0];
  const blame = /* @__PURE__ */ new Map();
  for (const [run2, actions] of runs) {
    const name = exp.factName(run2).slice(4);
    if (name.includes(" ") || o.skip.has(name)) continue;
    if (o.namedProgram ? name !== o.namedProgram : EVERYDAY.has(name)) continue;
    const share = actions.size / failures.length;
    const usual = exp.actionShare(run2);
    const lift = share / Math.max(usual, 2e-3);
    if (sessionsOf(actions) >= o.minSessions && (lift >= 1.5 || o.namedProgram)) blame.set(name, share * Math.log(lift + 1));
  }
  const suspects = new Set([...blame.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n));
  const doing = [...runs.keys()].filter((run2) => exp.factName(run2).split(" ")[1] === o.verb);
  const candidates = [...runs.entries()].filter(([run2]) => !doing.length || doing.includes(run2)).filter(([run2]) => suspects.has(programOf2(run2))).map(([run2, actions]) => ({ run: run2, sessions: sessionsOf(actions), blame: blame.get(programOf2(run2)) })).filter((c) => c.sessions >= o.minSessions).sort((a, b) => b.sessions - a.sessions).slice(0, 10);
  const mostBlamed = Math.max(0, ...blame.values());
  let best = null;
  let bestScore = 0;
  for (const c of candidates) {
    const t = refine(exp, c.run, failed, o);
    if (!t || t.sessions < o.minSessions) continue;
    const general = 1 - 0.07 * (exp.factName(c.run).split(" ").length - 1) - 0.05 * (t.present.length + t.absent.length);
    const score = t.precision * Math.sqrt(t.sessions) * (c.blame / mostBlamed) * general;
    if (score > bestScore + 1e-9) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}
function attempts(groups) {
  const failedBefore = /* @__PURE__ */ new Map();
  const knows = /* @__PURE__ */ new Set();
  const out = [];
  for (const g of groups) {
    if (knows.has(g.thread)) continue;
    const before = failedBefore.get(g.thread) ?? failedBefore.set(g.thread, []).get(g.thread);
    const a = { ...g, first: before.length === 0, share: g.weight };
    out.push(a);
    if (g.failed) {
      before.push(a);
      for (const b of before) b.share = b.weight / before.length;
    } else {
      if (before.length) a.share = g.weight / 2;
      knows.add(g.thread);
    }
  }
  return out;
}
var sharesOf = (gs) => {
  let right = 0;
  let wrong = 0;
  for (const g of gs) if (g.failed) right += g.share;
  else wrong += g.share;
  return { right, wrong };
};
var belief = (t) => (t.right + PRIOR_RIGHT) / (t.right + t.wrong + PRIOR_RIGHT + PRIOR_WRONG);
var failingSessions = (gs) => new Set(gs.filter((g) => g.failed).map((g) => g.session)).size;
function gather(exp, run2, failed, o) {
  const steps = exp.stepsWith(run2);
  const groups = /* @__PURE__ */ new Map();
  let taken = 0;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    const a = exp.actionOf(step);
    const isFailed = failed.has(a);
    if (!isFailed && taken > MAX_STEPS_PER_RUN) continue;
    if (!o.inScope(a)) continue;
    if (!isFailed && exp.isMuted(step)) continue;
    const info = exp.actions[a];
    if (!isFailed && (info.verdict === "refused" || info.verdict === "mistake")) continue;
    taken++;
    const g = groups.get(a);
    if (g) g.steps.push(step);
    else groups.set(a, { action: a, failed: isFailed, weight: exp.weight(a, o.now), session: info.session, thread: info.thread, steps: [step] });
  }
  return [...groups.values()].sort((a, b) => a.action - b.action);
}
function measure(exp, c, failures, o) {
  const groups = gather(exp, c.run, new Set(failures), o).map((g) => ({ ...g, steps: g.steps.filter((s) => matches(exp, s, c)) }));
  return scored(exp, c, attempts(groups.filter((g) => g.steps.length > 0)));
}
function refine(exp, run2, failed, o) {
  const everything = gather(exp, run2, failed, o);
  let all = everything;
  let live = attempts(all);
  const words = [...o.subjects].map((w) => exp.factId(`word:${w}`)).filter((f) => f !== void 0);
  const present = [];
  const absent = [];
  const scope = { ...o, program: exp.factName(run2).slice(4).split(" ")[0] };
  const enough = Math.min(o.minSessions, failingSessions(live));
  for (const w of words) {
    const kept = all.map((g) => ({ ...g, steps: g.steps.filter((s) => exp.has(s, w)) })).filter((g) => g.steps.length > 0);
    const named = attempts(kept);
    if (failingSessions(named) < Math.max(enough, failingSessions(live) * 0.6)) continue;
    present.push(w);
    all = kept;
    live = named;
  }
  let now = sharesOf(live);
  while (now.wrong > 0.25) {
    const withFact = /* @__PURE__ */ new Map();
    const without = /* @__PURE__ */ new Map();
    for (const g of live) {
      const some = /* @__PURE__ */ new Set();
      const every = /* @__PURE__ */ new Map();
      const count = (f) => {
        some.add(f);
        every.set(f, (every.get(f) ?? 0) + 1);
      };
      for (const s of g.steps) {
        for (const f of exp.traitsOf(s)) count(f);
        for (const f of words) if (exp.has(s, f)) count(f);
      }
      const side = g.failed ? "right" : "wrong";
      for (const f of some) {
        const w = withFact.get(f) ?? withFact.set(f, { right: 0, wrong: 0, worked: 0 }).get(f);
        w[side] += g.share;
        if (!g.failed) w.worked++;
        if (every.get(f) === g.steps.length || exp.factName(f).startsWith("after:")) {
          const u = without.get(f) ?? without.set(f, { right: 0, wrong: 0, worked: 0 }).get(f);
          u[side] += g.share;
          if (!g.failed) u.worked++;
        }
      }
    }
    const gain = (after) => after.right * (Math.log(belief(after)) - Math.log(belief(now)));
    const wrongs = live.filter((g) => !g.failed).length;
    const picks = [];
    const offer = (fact, keep, after) => {
      if (belief(after) - belief(now) < MIN_CLEARER) return;
      picks.push({ fact, keep, gain: gain(after) + Math.min(exp.factName(fact).length, 60) / 1e3 });
    };
    for (const [f, w] of withFact) {
      const name = exp.factName(f);
      if (!usable(name, scope)) continue;
      if (present.length < MAX_PRESENT && w.right >= now.right * (name.startsWith("option:") ? 0.8 : 0.6) && !NEVER_A_CAUSE.test(name) && wrongs - w.worked >= MIN_SPARED) {
        offer(f, true, w);
      }
      const u = without.get(f);
      if (u && absent.length < MAX_ABSENT && ADDABLE.test(name) && !name.startsWith("after:") && u.worked >= MIN_SPARED) {
        const after = { right: now.right - u.right, wrong: now.wrong - u.wrong };
        if (after.right >= now.right * 0.85) offer(f, false, after);
      }
    }
    const next = picks.filter((p) => p.gain > 0.35).sort((a, b) => b.gain - a.gain).slice(0, 6).map((p) => {
      const kept = all.map((g) => ({ ...g, steps: g.steps.filter((s) => exp.has(s, p.fact) === p.keep) })).filter((g) => g.steps.length > 0);
      return { ...p, kept, live: attempts(kept) };
    }).find((p) => failingSessions(p.live) >= enough);
    if (!next) break;
    (next.keep ? present : absent).push(next.fact);
    all = next.kept;
    live = next.live;
    now = sharesOf(live);
  }
  const fit = (p, n) => attempts(everything.map((g) => ({ ...g, steps: g.steps.filter((s) => p.every((f) => exp.has(s, f)) && !n.some((f) => exp.has(s, f))) })).filter((g) => g.steps.length > 0));
  for (const list of [absent, present]) {
    for (const f of [...list]) {
      if (present.length + absent.length < 2) break;
      if (words.includes(f)) continue;
      const rest = fit(present.filter((x) => x !== f), absent.filter((x) => x !== f));
      const then = sharesOf(rest);
      if (belief(then) < belief(now) - 0.01) continue;
      list.splice(list.indexOf(f), 1);
      live = rest;
      now = then;
    }
  }
  return scored(exp, { run: run2, present, absent }, live);
}
function scored(exp, c, live) {
  const first = live.filter((g) => g.first);
  const score = { right: 0, wrong: 0 };
  const byProject = /* @__PURE__ */ new Map();
  for (const g of first) {
    const project = exp.actions[g.action].project;
    const p = byProject.get(project) ?? byProject.set(project, { right: 0, wrong: 0 }).get(project);
    p[g.failed ? "right" : "wrong"] += g.weight;
    score[g.failed ? "right" : "wrong"] += g.weight;
  }
  return {
    run: c.run,
    present: c.present,
    absent: c.absent,
    has: c.has,
    lacks: c.lacks,
    byProject,
    precision: belief(score),
    right: first.filter((g) => g.failed).length,
    wrong: first.filter((g) => !g.failed).length,
    sessions: failingSessions(live)
  };
}

// src/learning/explain.ts
var MAX_TEXT2 = 220;
var MAX_CONDITIONS = 4;
var LOOK_AHEAD = 15;
var LOOK_AHEAD_MS = 45 * 6e4;
var WORDS = /[A-Za-z_@][\w.@/-]{1,60}/g;
var clean = (text) => redactLog((text ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()).slice(0, MAX_TEXT2).trim();
var plain2 = (command) => command.replace(/<[\w -]+>/g, "X").replace(/(?<=\s)\[[\w -]+\](?=\s|$)/g, "X");
var wordsOf = (text) => (text.match(WORDS) ?? []).map((w) => w.replace(/[./-]+$/, ""));
var EXACT = /^(?:option|env|through|from|after|file):/;
var quoted = (token) => flat(redactLog(token)).replace(/^(['"`])(.*)\1$/, "$2").slice(0, 80);
var factNamed = (token, names2) => names2.find((n) => EXACT.test(n) && n.slice(n.indexOf(":") + 1) === token.replace(/=$/, ""));
function conditionOf(exp, action, e) {
  const said = describeAction({ tool: "bash", command: plain2(e.command ?? ""), folder: null }).described;
  const step = said.filter((s) => !EVERYDAY.has(s.runs[0].slice(4))).pop() ?? said.pop();
  if (!step) return "Say which command goes wrong.";
  const { firstStep, lastStep } = exp.actions[action];
  const failing = [];
  let run2 = "";
  for (const r of [...step.runs].reverse()) {
    if (failing.length) break;
    run2 = r;
    for (let s = firstStep; s < lastStep; s++) if (exp.has(s, exp.intern(r))) failing.push(s);
  }
  if (!failing.length) return `The command that failed did not run \`${run2.slice(4)}\`.`;
  const options = [...step.facts].filter((f) => f.startsWith("option:") && !f.includes(" ")).map((f) => f.slice(7));
  const wanted = [.../* @__PURE__ */ new Set([...options, ...(e.has ?? []).map(quoted)])].filter(Boolean).slice(0, MAX_CONDITIONS);
  const unwanted = (e.without ?? []).map(quoted).filter(Boolean).slice(0, MAX_CONDITIONS);
  let problem = "";
  for (const s of failing) {
    problem = "";
    const names2 = [...exp.factsOf(s)].map((f) => exp.factName(f));
    const c = { run: exp.intern(run2), present: [], absent: [], has: [], lacks: [] };
    for (const token of wanted) {
      const fact = factNamed(token, names2);
      if (fact) c.present.push(exp.intern(fact));
      else if (exp.textOf(s).includes(token)) c.has.push(token);
      else problem = `The command that failed did not contain \`${token}\`.`;
    }
    for (const token of unwanted) {
      if (factNamed(token, names2) || exp.textOf(s).includes(token)) problem = `The command that failed already had \`${token}\`.`;
      else if (/^--?[\w-]+=?$/.test(token)) c.absent.push(exp.intern(`option:${token.replace(/=$/, "")}`));
      else {
        c.lacks.push(token);
        if (/^[A-Z][A-Z0-9_]+=?$/.test(token)) c.absent.push(exp.intern(`env:${token.replace(/=$/, "")}`));
        else if (/^[a-z][\w.-]*(?: |$)/.test(token)) c.absent.push(exp.intern(`after:${token.split(" ")[0]}`));
      }
    }
    if (e.here && !problem) {
      const folders = names2.filter((n) => n.startsWith("in:")).sort((a, b) => b.length - a.length);
      const folder = typeof e.here === "string" ? folders.find((f) => f === `in:${quoted(String(e.here)).replace(/\/+$/, "")}`) : folders[0];
      if (folder) c.present.push(exp.intern(folder));
      else problem = folders.length && typeof e.here === "string" ? `It ran in \`${folders[0].slice(3)}\`, not below \`${quoted(e.here)}\`.` : "It is not known in which folder it ran.";
    }
    if (!problem) return c;
  }
  return problem;
}
function remedyOf(exp, condition, example) {
  if (!example) return null;
  const steps = describeAction({ tool: "bash", command: plain2(example), folder: null }).described;
  const program = exp.factName(condition.run).slice(4).split(" ")[0];
  const same = steps.filter((s) => s.runs[0] === `run:${program}`).pop();
  const step = same ?? steps.filter((s) => !EVERYDAY.has(s.runs[0].slice(4))).pop();
  if (!step) return null;
  const present = [...step.facts].filter((f) => f.startsWith("option:")).map((f) => exp.intern(f));
  return { run: exp.intern(step.runs[step.runs.length - 1]), present, absent: [] };
}
function proofOf(exp, told, failures, causes) {
  const worked = /* @__PURE__ */ new Set();
  const failed = /* @__PURE__ */ new Set();
  const { remedy } = told;
  if (!remedy) return { worked: 0, failed: 0 };
  const follows = (s) => matches(exp, s, remedy) && !matches(exp, s, told);
  for (const a of failures) {
    const info = exp.actions[a];
    if (worked.has(info.thread)) continue;
    let looked = 0;
    for (const b of exp.after(a)) {
      const next = exp.actions[b];
      if (++looked > LOOK_AHEAD || next.at - info.at > LOOK_AHEAD_MS) break;
      let has = false;
      for (let s = next.firstStep; s < next.lastStep && !has; s++) has = follows(s) && !exp.isMuted(s);
      if (!has) continue;
      if (next.causes.some((c) => causes.has(c))) failed.add(info.thread);
      else if (next.verdict === "worked" || next.verdict === "noise") {
        worked.add(info.thread);
        break;
      }
    }
  }
  return { worked: worked.size, failed: failed.size };
}
function isPrivate(exp, told) {
  const names2 = [...[...told.present, ...told.absent].map((f) => exp.factName(f)).map((n) => n.slice(n.indexOf(":") + 1)), ...told.has ?? [], ...told.lacks ?? []];
  for (const w of new Set([told.why, told.fix, told.example, ...names2].flatMap(wordsOf))) {
    const fact = exp.factId(`word:${w}`);
    const steps = fact === void 0 ? [] : exp.stepsWith(fact);
    if (!steps.length) {
      if (/[/@_\d]|\w\.\w|[a-z][A-Z]/.test(w) && !told.example.includes(w)) return true;
      continue;
    }
    const first = exp.actions[exp.actionOf(steps[0])].project;
    if (first === told.project && steps.every((s) => exp.actions[exp.actionOf(s)].project === first)) return true;
  }
  return false;
}

// src/learning/fixes.ts
var UNKNOWN_FIX = { kind: "unknown", facts: [], sessions: 0 };
var LOOKS = /^run:\S+(?: \S+)? (?:view|list|ls|status|show|get|diff|log|info|describe|search|check|checks|rev-parse|version|help)$/;
var LOOK_AHEAD2 = 15;
var LOOK_AHEAD_MS2 = 45 * 6e4;
var DROPPABLE = /^(?:option|env|through|from|shape):(?!hidden error output)/;
var SHAPES_THAT_FAIL = /* @__PURE__ */ new Set(["shape:command kept in a variable", "shape:several arguments kept in one variable", "shape:file from another folder", "shape:unquoted wildcard", "shape:file named without a folder", "shape:several arguments"]);
function recoveries(exp, failures, trigger, causes) {
  const found = [];
  const after = /* @__PURE__ */ new Map();
  const seen = /* @__PURE__ */ new Set();
  for (const a of failures) {
    const info = exp.actions[a];
    if (seen.has(info.session)) continue;
    const later = [];
    for (const b of exp.inSession(info.session)) {
      if (b <= a) continue;
      if (later.length >= LOOK_AHEAD2 || exp.actions[b].at - info.at > LOOK_AHEAD_MS2) break;
      later.push(b);
    }
    after.set(info.session, [...after.get(info.session) ?? [], ...later]);
    for (const b of later) {
      const next = exp.actions[b];
      if (next.verdict !== "worked" && next.verdict !== "noise") continue;
      if (next.causes.some((c) => causes.has(c))) continue;
      let step = -1;
      for (let s = next.firstStep; s < next.lastStep; s++) if (exp.has(s, trigger.run)) step = s;
      if (step < 0) continue;
      found.push({ session: info.session, failed: a, worked: b, step });
      seen.add(info.session);
      break;
    }
  }
  return { found, after };
}
function findFix(exp, failures, trigger, causes, advice, said = { rejected: null, isMissing: false }) {
  const { found, after } = recoveries(exp, failures, trigger, causes);
  const added = /* @__PURE__ */ new Map();
  const dropped = /* @__PURE__ */ new Map();
  const unchanged = [];
  for (const r of found) {
    const before = /* @__PURE__ */ new Set();
    const info = exp.actions[r.failed];
    for (let s = info.firstStep; s < info.lastStep; s++) {
      if (matches(exp, s, trigger)) for (const f of exp.factsOf(s)) before.add(f);
    }
    let changed = false;
    const now = exp.factsOf(r.step);
    for (const f of now) {
      const name = exp.factName(f);
      if (before.has(f) || !ADDABLE.test(name)) continue;
      changed = true;
      (added.get(name) ?? added.set(name, /* @__PURE__ */ new Set()).get(name)).add(r.session);
    }
    for (const f of before) {
      const name = exp.factName(f);
      if (!DROPPABLE.test(name) || exp.has(r.step, f)) continue;
      (dropped.get(name) ?? dropped.set(name, /* @__PURE__ */ new Set()).get(name)).add(r.session);
    }
    if (!changed) unchanged.push(r);
  }
  const rejected = trigger.present.map((f) => exp.factName(f)).find((n) => said.rejected !== null && (n === `word:${said.rejected}` || n === `option:${said.rejected}`));
  if (rejected) return { kind: "without", facts: [rejected], sessions: dropped.get(rejected)?.size ?? 0 };
  const instead = () => findInstead(exp, failures, trigger, causes, after);
  if (said.isMissing) {
    const other = instead();
    if (other) return other;
  }
  const program = exp.factName(trigger.run).slice(4).split(" ")[0];
  const meant = (n) => n.startsWith("option:") || n.startsWith("env:") && madeFor(n.slice(4), program);
  const contrast = trigger.absent.map((f) => exp.factName(f)).filter((n) => (added.get(n)?.size ?? 0) >= 2 || meant(n) && howOftenFails(exp, trigger, n, causes).agents >= 3);
  const enough = Math.max(2, Math.ceil(found.length * 0.3));
  const strong = [...added.entries()].map(([name, s]) => ({ name, sessions: s.size, fails: howOftenFails(exp, trigger, name, causes) })).filter((x) => x.sessions >= enough && x.fails.failed <= x.fails.total * 0.1).sort((a, b) => b.sessions - a.sessions || b.name.length - a.name.length).slice(0, 1).map((x) => x.name);
  const withFacts = (names2) => ({ kind: "with", facts: names2, sessions: Math.max(0, ...names2.map((n) => added.get(n)?.size ?? 0)) });
  if (contrast.length) {
    const fix = withFacts([.../* @__PURE__ */ new Set([...contrast, ...strong])]);
    if (fix.sessions > 0) return fix;
  }
  const culprits = trigger.present.map((f) => exp.factName(f)).filter((n) => DROPPABLE.test(n) && ((dropped.get(n)?.size ?? 0) >= 2 || SHAPES_THAT_FAIL.has(n)));
  if (culprits.length) return { kind: "without", facts: culprits.slice(0, 1), sessions: dropped.get(culprits[0])?.size ?? 0 };
  if (strong.length) return withFacts(strong);
  const usual = usuallyFollows(exp, trigger, causes);
  if (unchanged.length >= 2) {
    const between = /* @__PURE__ */ new Map();
    for (const r of unchanged) {
      for (const a of exp.inSession(r.session)) {
        if (a <= r.failed || a > r.worked) continue;
        for (let s = exp.actions[a].firstStep; s < (a === r.worked ? r.step : exp.actions[a].lastStep); s++) addRun(exp, s, between, r.session);
      }
    }
    if (isCommand(exp.factName(trigger.run))) {
      for (const name of between.keys()) if (!isCommand(name)) between.delete(name);
    }
    const step = standsOut(exp, between, unchanged.length, trigger, usual);
    if (step) return { kind: "first", facts: [step.name], sessions: step.sessions };
  }
  if (advice) return { kind: "advice", facts: [advice], sessions: 0 };
  return instead() ?? UNKNOWN_FIX;
}
function findInstead(exp, failures, trigger, causes, after) {
  const program = exp.factName(trigger.run).split(" ")[0];
  const words = (step) => [...exp.factsOf(step)].filter((f) => exp.factName(f).startsWith("word:"));
  const workedOn = /* @__PURE__ */ new Map();
  for (const a of failures) {
    const { session, firstStep, lastStep } = exp.actions[a];
    const own = workedOn.get(session) ?? workedOn.set(session, /* @__PURE__ */ new Set()).get(session);
    for (let s = firstStep; s < lastStep; s++) if (matches(exp, s, trigger)) for (const f of words(s)) own.add(f);
  }
  const switched = /* @__PURE__ */ new Map();
  for (const [session, actions] of after) {
    for (const a of actions.slice(0, 6)) {
      if (exp.actions[a].verdict !== "worked") continue;
      for (let s = exp.actions[a].firstStep; s < exp.actions[a].lastStep; s++) {
        const same = exp.has(s, exp.factId(program)) || words(s).filter((f) => workedOn.get(session)?.has(f)).length >= 2;
        if (same) addRun(exp, s, switched, session);
      }
    }
  }
  const other = standsOut(exp, switched, after.size, trigger, usuallyFollows(exp, trigger, causes));
  return other && { kind: "instead", facts: [other.name], sessions: other.sessions };
}
var isCommand = (run2) => !/^run:(?:[A-Z]|mcp__)/.test(run2);
function addRun(exp, step, into, session) {
  const runs = [...exp.factsOf(step)].map((f) => exp.factName(f)).filter((n) => n.startsWith("run:"));
  if (!runs.length) return;
  const program = runs.reduce((a, b) => a.length < b.length ? a : b).slice(4);
  if (EVERYDAY.has(program)) return;
  for (const r of runs) (into.get(r) ?? into.set(r, /* @__PURE__ */ new Set()).get(r)).add(session);
}
function usuallyFollows(exp, trigger, causes) {
  const seen = /* @__PURE__ */ new Map();
  const threads = /* @__PURE__ */ new Set();
  const steps = exp.stepsWith(trigger.run);
  for (let i = steps.length - 1; i >= 0 && threads.size < 60; i--) {
    const a = exp.actionOf(steps[i]);
    const { thread, verdict, causes: own } = exp.actions[a];
    if (threads.has(thread) || verdict !== "worked" || own.some((c) => causes.has(c))) continue;
    threads.add(thread);
    const all = exp.inThread(thread);
    const from = all.indexOf(a);
    for (const b of all.slice(from, from + 7)) for (let s = exp.actions[b].firstStep; s < exp.actions[b].lastStep; s++) addRun(exp, s, seen, thread);
  }
  if (threads.size < 8) return (name) => Math.max(exp.sessionShare(exp.factId(name)), 0.01);
  return (name) => ((seen.get(name)?.size ?? 0) + 0.5) / (threads.size + 1);
}
function standsOut(exp, seen, sessions, trigger, usual) {
  const own = exp.factName(trigger.run);
  const changes = !LOOKS.test(own);
  let best = null;
  for (const [name, s] of seen) {
    if (s.size < 3 || s.size < sessions * 0.5 || `${own} `.startsWith(`${name} `) || `${name} `.startsWith(`${own} `)) continue;
    if (s.size / sessions < 2 * usual(name)) continue;
    if (changes && LOOKS.test(name)) continue;
    if (!best || s.size > best.sessions || s.size === best.sessions && name.length > best.name.length) best = { name, sessions: s.size };
  }
  return best;
}
function howOftenFails(exp, trigger, name, causes) {
  const id = exp.factId(name);
  const agents = /* @__PURE__ */ new Set();
  let failed = 0;
  let total = 0;
  const run2 = id === void 0 ? [] : exp.stepsWith(trigger.run);
  for (let i = run2.length - 1; i >= 0 && total < 400; i--) {
    if (!exp.has(run2[i], id)) continue;
    total++;
    const a = exp.actions[exp.actionOf(run2[i])];
    if (a.causes.some((c) => causes.has(c))) failed++;
    else agents.add(a.thread);
  }
  return { failed, total, agents: agents.size };
}

// src/learning/places.ts
var RUNNERS = new Set("python python3 node bash sh zsh source".split(" "));
var PATTERN_FIRST = new Set("grep egrep rg sed awk jq".split(" "));
var MAKERS = new Set("mkdir touch cp mv tee ln".split(" "));
var PASSING = /^\/(?:tmp|var\/tmp|dev|proc|run)(?:\/|$)/;
var PLAIN_PATH = /^[\w.@~+/-]{2,200}$/;
var DAY2 = 864e5;
var FORGET_AFTER = 30 * DAY2;
var SEARCH_LENGTH = 8;
var lastName = (path) => path.split("/").filter(Boolean).pop() ?? path;
function inFull(path, folder) {
  if (path.startsWith("~")) return path;
  if (!path.startsWith("/") && !folder) return null;
  const parts = [];
  for (const p of (path.startsWith("/") ? path : `${folder}/${path}`).split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return `/${parts.join("/")}`;
}
function locate(typed, folder, action) {
  const home = /^\/(?:home|Users)\/[^/]+|^\/root/.exec(action.folder ?? "")?.[0];
  const full = inFull(home ? typed.replace(/^~(?=\/)/, home) : typed, folder);
  if (!full || full === "/" || PASSING.test(full)) return null;
  const root = action.folder;
  if (root && full === root) return null;
  const own = root && full.startsWith(`${root}/`) ? `./${full.slice(root.length + 1)}` : null;
  const path = own ?? full.replace(/^\/(?:home|Users)\/[^/]+(?=\/)/, "~");
  return { key: own ? `${action.project} ${own}` : path, path, names: [typed.replace(/\/$/, ""), full] };
}
function looksOf(action, steps) {
  const out = /* @__PURE__ */ new Map();
  const add = (typed, folder, muted) => {
    const l = PLAIN_PATH.test(typed) && !/^\d+$/.test(typed) ? locate(typed, folder, action) : null;
    if (l && !out.has(l.key)) out.set(l.key, { ...l, muted });
  };
  if (action.command === void 0) {
    if (action.filePath && /^(?:read|view)/i.test(action.tool)) add(action.filePath, action.folder, false);
    return [...out.values()];
  }
  const made = madeBy(action, steps);
  for (const s of steps) {
    const looks = LOOKERS.has(s.program) || s.program === "cd";
    if (!looks && !RUNNERS.has(s.program)) continue;
    let args = s.program === "find" ? s.args.slice(0, Math.max(0, s.args.findIndex((a) => a.startsWith("-")))) : s.args.filter((a) => a && !a.startsWith("-"));
    if (RUNNERS.has(s.program)) args = s.script && !args[0]?.includes("/") ? [] : args.slice(0, 1);
    else if (PATTERN_FIRST.has(s.program)) args = args.slice(1).filter((a) => /\/|\.\w{1,8}$/.test(a));
    for (const a of args.slice(0, 20)) add(a, s.program === "cd" ? action.folder ?? null : s.folder, s.silenced);
  }
  for (const key of made) out.delete(key);
  return [...out.values()];
}
function madeBy(action, steps) {
  const out = [];
  const add = (typed, folder) => {
    const l = PLAIN_PATH.test(typed) ? locate(typed, folder, action) : null;
    if (l) out.push(l.key);
  };
  if (action.command === void 0) {
    if (action.filePath && !/^(?:read|view)/i.test(action.tool)) add(action.filePath, action.folder);
    return out;
  }
  for (const s of steps) if (MAKERS.has(s.program)) {
    for (const a of s.args) if (!a.startsWith("-")) add(a, s.folder);
  }
  for (const m of action.command.matchAll(/>\s*["']?([\w.@~+/-]{2,200})/g)) add(m[1], action.folder);
  return out;
}
var Places = class {
  places = /* @__PURE__ */ new Map();
  byId = /* @__PURE__ */ new Map();
  /** What each conversation was just looking for. */
  searching = /* @__PURE__ */ new Map();
  serial = 0;
  /** The place behind a lesson id, if it is still missing. */
  get(id) {
    return this.places.get(this.byId.get(id) ?? "");
  }
  all() {
    return [...this.places.values()];
  }
  /** What an action is about to look for in vain, as far as anyone knows. */
  missing(looks, project, now) {
    const out = [];
    for (const l of looks) {
      const p = this.places.get(l.key);
      if (l.muted || !p || !isKnown(p) || now - p.misses[p.misses.length - 1].at > FORGET_AFTER) continue;
      const projects = new Set(p.misses.map((m) => m.project));
      if (projects.size > 1 || projects.has(project)) out.push(p);
    }
    return out;
  }
  /** Learn from how an action's looks turned out. Returns the places it missed. */
  observe(action, steps, thread) {
    if (action.report === "blocked" || action.report === "declined") return [];
    const looks = looksOf(action, steps);
    const complaints = action.output.split("\n").filter((l) => l.length < 600 && isNotThere(l));
    const missed = [];
    let unclear = false;
    const isMissing = (l) => complaints.some((c) => l.names.some((n) => names(c, n))) || action.command === void 0 && action.report === "failed" && complaints.length > 0;
    const gone = looks.filter(isMissing);
    if (complaints.length && !gone.length) unclear = true;
    const search = this.searching.get(thread) ?? [];
    for (const l of gone) {
      const p = this.places.get(l.key) ?? this.start(l);
      p.misses.push({ action: action.id, session: action.session, project: action.project, at: action.endedAt });
      if (p.misses.length > 200) p.misses.splice(1, 1);
      missed.push(p);
      search.push({ key: l.key, left: SEARCH_LENGTH });
    }
    if (action.report === "ok" && !unclear) {
      for (const l of looks) if (!l.muted && !gone.includes(l)) this.found(l, search, action.session);
    }
    if (action.report === "ok") for (const key of madeBy(action, steps)) this.forget(key);
    this.searching.set(thread, search.filter((s) => s.left-- > 0));
    return missed;
  }
  start(l) {
    const p = { id: `p${this.serial++}`, path: l.path, misses: [], foundAt: /* @__PURE__ */ new Map(), right: 0 };
    this.places.set(l.key, p);
    this.byId.set(p.id, l.key);
    return p;
  }
  found(l, search, session) {
    for (const s of search) {
      const p = this.places.get(s.key);
      if (p && s.key !== l.key && lastName(p.path) === lastName(l.path)) (p.foundAt.get(l.path) ?? p.foundAt.set(l.path, /* @__PURE__ */ new Set()).get(l.path)).add(session);
    }
    this.forget(l.key);
  }
  forget(key) {
    const p = this.places.get(key);
    if (!p) return;
    this.places.delete(key);
    this.byId.delete(p.id);
  }
};
var isKnown = (p) => p.misses.some((m) => m.session !== p.misses[0].session);
function names(complaint, path) {
  const at = complaint.lastIndexOf(path);
  if (at < 0) return false;
  return !/[\w/.-]/.test(complaint[at - 1] ?? " ") && !/[\w/-]/.test(complaint[at + path.length] ?? " ");
}
var bestFind = (p) => [...p.foundAt].filter(([path, sessions]) => sessions.size > 1 || /\w\.\w+$/.test(path)).sort((a, b) => b[1].size - a[1].size)[0];
function sayPlace(p) {
  const best = bestFind(p);
  const where = best ? `Agents then found it at \`${best[0]}\`${best[1].size > 1 ? ` (in ${best[1].size} sessions)` : ""}.` : "Nobody has found it since: leave it out, or search for it by name first.";
  return `\`${p.path}\` is not there. ${where} Looked for ${p.misses.length} times in ${new Set(p.misses.map((m) => m.session)).size} sessions.`;
}

// src/learning/questions.ts
var MOVED_ON_AFTER = 5;
var FORGOTTEN_MS = 60 * 6e4;
var BETWEEN_MS = 20 * 6e4;
var Questions = class {
  constructor(experience) {
    this.experience = experience;
  }
  experience;
  waiting = /* @__PURE__ */ new Map();
  open = /* @__PURE__ */ new Map();
  lastAsked = /* @__PURE__ */ new Map();
  /** Sessions a cause must have hit before it is worth asking about again. */
  notBefore = /* @__PURE__ */ new Map();
  serial = 0;
  wonder(p) {
    const { thread } = this.experience.actions[p.action];
    const isNew = (w) => !w.causes.some((c) => p.causes.some((d) => d.cause === c.cause));
    const list = (this.waiting.get(thread) ?? []).filter((w) => isNew(w) && p.at - w.at < FORGOTTEN_MS);
    this.waiting.set(thread, [...list, p]);
  }
  /** The most useful question for this conversation now, if there is one. */
  next(thread, now, worth) {
    const list = this.waiting.get(thread);
    if (!list || now - (this.lastAsked.get(thread) ?? -Infinity) < BETWEEN_MS) return null;
    let best = null;
    for (const puzzle2 of list) {
      if (now - puzzle2.at >= FORGOTTEN_MS || !this.hasMovedOn(puzzle2) || this.isAsked(puzzle2, now)) continue;
      const w = worth(puzzle2);
      if (w && w.sessions >= (this.notBefore.get(w.cause) ?? 0) && w.sessions > (best?.sessions ?? 0)) best = { puzzle: puzzle2, ...w };
    }
    if (!best) return null;
    const { puzzle, cause, sessions } = best;
    this.waiting.set(thread, list.filter((p) => p !== puzzle && now - p.at < FORGOTTEN_MS));
    this.lastAsked.set(thread, now);
    this.notBefore.set(cause, sessions + 1);
    const error = (puzzle.causes.find((c) => c.cause === cause) ?? puzzle.causes[0]).error;
    const q2 = { ...puzzle, cause, error, id: `q${++this.serial}`, askedAt: now, misfits: 0, guess: null };
    this.open.set(q2.id, q2);
    return q2;
  }
  /** A question that was answered before a restart. */
  reopen(puzzle, cause, error, guess, now) {
    const q2 = { ...puzzle, cause, error, id: `q${++this.serial}`, askedAt: now, misfits: 0, guess };
    this.open.set(q2.id, q2);
    return q2;
  }
  isAsked(p, now) {
    for (const q2 of this.open.values()) if (p.causes.some((c) => c.cause === q2.cause) && now - q2.askedAt < FORGOTTEN_MS) return true;
    return false;
  }
  /** Whether the conversation got past the failure: the same thing worked, or it went on with other things. */
  hasMovedOn(p) {
    const exp = this.experience;
    const { thread, firstStep, lastStep } = exp.actions[p.action];
    if (exp.after(p.action).length >= MOVED_ON_AFTER) return true;
    for (let s = firstStep; s < lastStep; s++) {
      for (const f of exp.traitsOf(s)) {
        const name = exp.factName(f);
        if (name.startsWith("run:") && !EVERYDAY.has(name.slice(4)) && exp.workedIn(thread, f).some((w) => w >= lastStep)) return true;
      }
    }
    return false;
  }
  get(id) {
    return this.open.get(id);
  }
  /** Done with it. `enough` means: do not ask anyone until twice as many sessions hit it. */
  close(q2, sessions, enough) {
    this.open.delete(q2.id);
    if (enough) for (const c of q2.causes) this.notBefore.set(c.cause, Math.max(4, sessions * 2));
  }
};
function sayQuestion(q2, seen, guess, explained) {
  return [
    `You ran into something that ${seen.sessions - 1} earlier session${seen.sessions === 2 ? "" : "s"} ran into as well, and it is not clear yet what sets it off.`,
    `Command: ${q2.command}`,
    `Error: ${q2.error}`,
    ...guess ? [`Best guess so far: ${guess}`, "If that has the right moment, leave out command, has, without and here."] : [],
    ...explained.map((e) => `Explained before, but it does not cover this: ${e}`),
    "If you know by now, explain it for the next agent:",
    "- command: the shortest command that goes wrong, such as `acme ship --fast`",
    "- has: text that must also be in it for this to happen, as it was typed",
    "- without: options, text or an earlier command that prevent it",
    "- here: true if it only happens in this folder, or the path of the folder above that it happens in",
    "- why: one sentence",
    "- fix: what to do instead, one sentence",
    "- example: a command that works",
    "If it was a slip or a bug in a throwaway script, answer oneOff. Leave out names, paths and values that only mean something in this project."
  ].join("\n");
}

// src/learning/wording.ts
function writeLesson(l, exp) {
  let what = l.subject ? l.causes[0].replace(/<(?:x|word|words)>/, l.subject) : l.causes[0];
  const saysHow = l.fix.kind === "advice" && sameWords(what, l.fix.facts[0]);
  if (saysHow) what = l.fix.facts[0];
  if (!l.trigger) return `Failed with "${what}". Not yet clear when it happens.`;
  const run2 = `\`${exp.factName(l.trigger.run).slice(4)}\``;
  const text = (t) => `with \`${t}\` in it`;
  const when = [...l.trigger.present.map((f) => sayFact(exp.factName(f), true)), ...(l.trigger.has ?? []).map(text)];
  const lacks = l.trigger.lacks ?? [];
  const said = (f) => lacks.some((t) => t.split(/[ =]/)[0] === f.slice(f.indexOf(":") + 1));
  const unless = [...l.trigger.absent.map((f) => exp.factName(f)).filter((f) => !said(f)).map((f) => sayFact(f, true)), ...lacks.map(text)];
  const cond = `${when.length ? ` ${when.join(" and ")}` : ""}${unless.length ? `, unless it runs ${unless.join(" or ")}` : ""}`;
  const seen = `Seen ${l.evidence.length} times in ${l.sessions} sessions.`;
  return [`${run2}${cond} fails: "${bare(what)}".`, l.why && sentence(l.why), !saysHow && sayFix(l, exp), seen].filter(Boolean).join(" ");
}
var bare = (text) => text.replace(/\.$/, "");
function sameWords(a, b) {
  const words = (s) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const [x, y] = [words(a), words(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both >= 4 && both >= Math.min(x.size, y.size) * 0.8;
}
var sentence = (text) => /[.!?]$/.test(text) ? text : `${text}.`;
function sayFix(l, exp) {
  const { fix } = l;
  const worked = fix.sessions > 1 ? ` (worked in ${fix.sessions} sessions)` : "";
  const run2 = l.trigger ? exp.factName(l.trigger.run).slice(4) : "";
  switch (fix.kind) {
    case "with": {
      const first = fix.facts.filter((f) => f.startsWith("after:")).map((f) => `\`${f.slice(6)}\``);
      const with_ = fix.facts.filter((f) => !f.startsWith("after:")).map((f) => sayFact(f, true));
      return `What works: ${[...with_.length ? [`run it ${with_.join(" or ")}`] : [], ...first.length ? [`run ${first.join(" or ")} first`] : []].join(", or ")}${worked}.`;
    }
    case "without":
      return `What works: ${WITHOUT[fix.facts[0]] ?? `run it without ${sayFact(fix.facts[0], false)}`}${worked}.`;
    case "first":
      return `What works: run \`${fix.facts[0].slice(4)}\` first, then repeat it${worked}.`;
    case "instead":
      return `Agents then used \`${fix.facts[0].slice(4)}\` instead of \`${run2}\`${worked}.`;
    case "told": {
      const [what, example] = fix.facts;
      const how = `${sentence(what)}${example ? ` Example: \`${example}\`.` : ""}`;
      return fix.sessions ? `What works: ${how} Seen to work in ${fix.sessions} session${fix.sessions > 1 ? "s" : ""}.` : `An agent's advice, not proven yet: ${how}`;
    }
    case "advice":
      return `The tool itself says: "${bare(fix.facts[0])}".`;
    default:
      return "The fix is not known yet.";
  }
}
var WITHOUT = {
  "shape:command kept in a variable": "write the command out, or use a function instead of a variable",
  "shape:several arguments kept in one variable": "write the arguments out where they are used",
  "shape:file from another folder": "keep the file inside the project folder and run it from there",
  "shape:unquoted wildcard": "put quotes around the wildcard",
  "shape:several arguments": "run it once per argument",
  "shape:file named without a folder": "say which folder the file is in, such as `./name`",
  "shape:inline script": "put the script in a file and run that"
};
function sayFact(fact, preposition) {
  const at = fact.indexOf(":");
  const kind = fact.slice(0, at);
  const value = fact.slice(at + 1);
  const p = preposition ? "with " : "";
  switch (kind) {
    case "option":
      return value === "-#" ? `${p}a number as option (like \`-1\`)` : `${p}\`${value}\``;
    case "after":
      return `after \`${value}\``;
    case "env":
      return `${p}\`${value}\` set`;
    case "from":
      return `${preposition ? "from " : ""}\`${value}\``;
    case "through":
      return `${preposition ? "through " : ""}\`${value}\``;
    case "shape":
      return value.startsWith("command kept") ? preposition ? "from a variable that holds several words" : value : `${p}${/^[aeiou]/.test(value) ? "an " : /^(?:several|hidden)/.test(value) ? "" : "a "}${value}`;
    case "in":
      return `${preposition ? "in " : ""}\`${value}\``;
    case "file":
      return `${p}a \`${value}\` file`;
    case "word":
      return `${p}\`${value}\``;
    default:
      return `${p}${value}`;
  }
}

// src/learning/learner.ts
var VIEWERS = new Set("cat head tail grep egrep rg sed awk less more jq echo printf wc sort uniq cut tr find ls cd".split(" "));
var MAX_TRIGGERS = 5;
var MAX_MISSED = 3;
var HOPELESS = 0.75;
var Learner = class {
  experience = new Experience();
  places = new Places();
  questions = new Questions(this.experience);
  causes = [];
  bySpecific = /* @__PURE__ */ new Map();
  byForm = /* @__PURE__ */ new Map();
  rules = /* @__PURE__ */ new Map();
  states = /* @__PURE__ */ new Map();
  byRun = /* @__PURE__ */ new Map();
  spoken = /* @__PURE__ */ new Map();
  /** Places each action looked for in vain. */
  missedBy = /* @__PURE__ */ new Map();
  /** What each conversation has been told already: cause and when. */
  told = /* @__PURE__ */ new Map();
  speakAt;
  maxWarnings;
  remindAfterMs;
  constructor(options = {}) {
    this.speakAt = options.speakAt ?? 0.5;
    this.maxWarnings = options.maxWarnings ?? 2;
    this.remindAfterMs = (options.remindAfterMinutes ?? 60) * 6e4;
  }
  /** All lessons, strongest first. Two wordings of one mistake show once. */
  lessons() {
    const out = [];
    const order = [...this.rules.values()].map((r) => r.lesson).sort((a, b) => rank(b) - rank(a));
    for (const l of order) if (l.stage !== "confirmed" || !out.some((o) => o.stage === "confirmed" && sameFailures(o, l))) out.push(l);
    return [...out, ...this.places.all().map(asLesson).sort((a, b) => rank(b) - rank(a))];
  }
  lesson(id) {
    const place = this.places.get(id);
    return place ? asLesson(place) : this.rules.get(id)?.lesson;
  }
  /** What past sessions have to say about an action that is about to run. */
  advise(action) {
    const { shown, said, missing } = this.match(action);
    if (shown.length || missing.length) {
      const thread = action.thread ?? action.session;
      this.spoken.set(action.id, [...shown.map((h) => h.rule.lesson.id), ...missing.map((p) => p.id)]);
      const told = this.told.get(thread) ?? this.told.set(thread, /* @__PURE__ */ new Map()).get(thread);
      for (const c of [...said, ...missing.map((p) => p.id)]) told.set(c, action.startedAt);
    }
    return asWarnings(shown, missing);
  }
  /** The same, for somebody who only asks. It is not remembered as said, nor judged by what happens next. */
  check(action) {
    const { shown, missing } = this.match(action);
    return asWarnings(shown, missing);
  }
  match(action) {
    const { steps, described } = describeAction(action);
    const thread = action.thread ?? action.session;
    const hits = [];
    const seen = /* @__PURE__ */ new Set();
    for (const step of described) {
      for (const run2 of step.runs) {
        for (const rule of this.byRun.get(run2) ?? []) {
          if (seen.has(rule) || !rule.lesson.trigger || !wouldMatch(this.experience, step, rule.lesson.trigger)) continue;
          if (!this.speaks(rule, action.project, thread, action.startedAt)) continue;
          seen.add(rule);
          hits.push({ rule, confidence: rule.lesson.trigger.precision });
        }
      }
    }
    hits.sort((a, b) => rank(b.rule.lesson) - rank(a.rule.lesson));
    const shown = [];
    const said = [];
    for (const h of hits) {
      const repeats = shown.some((s) => sameFailures(s.rule.lesson, h.rule.lesson));
      if (!repeats && shown.length < this.maxWarnings) shown.push(h);
      if (repeats || shown.includes(h)) said.push(h.rule.cause);
    }
    const missing = this.places.missing(looksOf(action, steps), action.project, action.startedAt).filter((p) => !this.wasTold(thread, p.id, action.startedAt)).slice(0, this.maxWarnings - shown.length);
    return { shown, said, missing };
  }
  /** Whether the agent has this in its conversation now, until that grows long. */
  wasTold(thread, what, now) {
    const at = this.told.get(thread)?.get(what);
    return at !== void 0 && now - at < this.remindAfterMs;
  }
  speaks(rule, project, thread, now) {
    const { lesson } = rule;
    if (lesson.stage !== "confirmed" || !lesson.trigger) return false;
    if (lesson.project !== null && lesson.project !== project) return false;
    if (this.wasTold(thread, rule.cause, now)) return false;
    const here = lesson.trigger.byProject.get(project);
    if (here && here.wrong >= 1.5 && here.right < here.wrong) return false;
    return !this.workedFor(thread, lesson.trigger);
  }
  workedFor(thread, trigger) {
    return this.experience.workedIn(thread, trigger.run).some((s) => !this.experience.isMuted(s) && matches(this.experience, s, trigger));
  }
  /** Whether an action threw away the errors of every step a lesson is about. */
  isUnknown(action, trigger) {
    const { firstStep, lastStep } = this.experience.actions[action];
    let some = false;
    for (let s = firstStep; s < lastStep; s++) {
      if (!matches(this.experience, s, trigger)) continue;
      if (!this.experience.isMuted(s)) return false;
      some = true;
    }
    return some;
  }
  triggerMatches(action, trigger) {
    const { firstStep, lastStep } = this.experience.actions[action];
    for (let s = firstStep; s < lastStep; s++) if (matches(this.experience, s, trigger)) return true;
    return false;
  }
  /** Learn from a finished action. */
  observe(action) {
    const { steps, described } = describeAction(action);
    const programs = new Set(steps.map((s) => s.program));
    const lines = action.report === "blocked" || action.report === "declined" ? [] : errorLines(action.output, action.command ?? "", programs, action.report === "failed" && action.command === void 0);
    const verdict = judge(action, steps, lines);
    const surprise = this.experience.surprise(described, verdict);
    const causes = /* @__PURE__ */ new Set();
    const printed = /* @__PURE__ */ new Map();
    if (verdict === "mistake" || verdict === "unsure") {
      for (const l of lines) if (l.kind === "tool") for (const c of this.causesOf(l).map((id) => this.causes[id].joined)) {
        causes.add(c);
        if (!printed.has(c)) printed.set(c, l.text);
        const advice = this.causes[c].advice;
        if (l.advice) advice.set(l.advice, (advice.get(l.advice) ?? 0) + 1);
      }
      const names2 = programs.size ? programs : /* @__PURE__ */ new Set([action.tool]);
      if (verdict === "mistake") {
        for (const c of causes) {
          const cause = this.causes[c];
          cause.failures++;
          for (const p of names2) cause.programs.set(p, (cause.programs.get(p) ?? 0) + 1);
        }
      } else {
        for (const c of [...causes]) if (!this.couldBeFrom(this.causes[c], names2)) causes.delete(c);
      }
    }
    const repeat = verdict === "mistake" && this.isRepeat(causes, action.session);
    const index = this.experience.add(
      { id: action.id, session: action.session, thread: action.thread ?? action.session, project: action.project, at: action.endedAt, verdict, causes: [...causes] },
      described
    );
    const spoken = this.spoken.get(action.id) ?? [];
    this.settleWarnings(action, causes, index);
    const missed = this.places.observe(action, steps, action.thread ?? action.session);
    if (missed.length) this.missedBy.set(action.id, missed.map((p) => p.id));
    for (const p of missed) if (spoken.includes(p.id)) p.right++;
    const learned = missed.filter(isKnown).map((p) => p.id);
    for (const c of causes) {
      if (this.causes[c].joined === c && this.causes[c].failures > 0 && this.saysMore(c, index)) learned.push(...this.learn(c, action.endedAt));
    }
    if (verdict === "mistake" && printed.size) {
      this.questions.wonder({ action: index, causes: [...printed].map(([cause, error]) => ({ cause, error: error.slice(0, 240) })), command: flat(action.command ?? action.tool).slice(0, 300), at: action.endedAt });
    }
    return { verdict, hidden: verdict === "unsure" && [...causes].some((c) => this.causes[c].failures > 0), surprise, causedBy: [...this.lessonsFor(this.experience.actions[index].causes), ...missed.map((p) => p.id)], learned, repeat: repeat || missed.some((p) => p.misses[0].session !== action.session) };
  }
  /** Whether another session failed this way before. "Not found: X" repeats only when it was X again. */
  isRepeat(causes, session) {
    for (const id of causes) {
      const cause = this.causes[id];
      if (cause.subject === null && [...cause.special].some((c) => causes.has(this.causes[c].joined))) continue;
      if (this.failuresOf(cause).some((a) => this.experience.actions[a].session !== session)) return true;
    }
    return false;
  }
  /**
   * What to ask the agent in this conversation, if anything. Only about its own
   * failure, only when others had it too, and only while the brain cannot
   * explain it.
   */
  ask(thread, now) {
    const q2 = this.questions.next(thread, now, (p) => this.worthAsking(p));
    if (!q2) return null;
    const cause = this.causes[this.causes[q2.cause].joined];
    const seen = this.failuresOf(cause);
    const guess = [...this.rules.values()].find((r) => r.cause === cause.id && r.lesson.stage === "confirmed" && this.triggerMatches(q2.action, r.lesson.trigger));
    if (guess) q2.guess = { run: guess.lesson.trigger.run, present: guess.lesson.trigger.present, absent: guess.lesson.trigger.absent };
    const explained = [...this.rules.values()].filter((r) => r.cause === cause.id && r !== guess && r.lesson.why !== null && r.lesson.stage === "confirmed" && [null, this.experience.actions[q2.action].project].includes(r.lesson.project)).map((r) => r.lesson.text);
    return { id: q2.id, thread, action: this.experience.actions[q2.action].id, error: q2.error, cause: cause.id, text: sayQuestion(q2, { times: seen.length, sessions: this.sessionsOf(seen) }, guess?.lesson.text ?? null, explained) };
  }
  /** Which cause of a failure to ask about and how many sessions it has cost, if anything is unclear. */
  worthAsking(p) {
    const own = new Set(p.causes.map((c) => this.causes[c.cause].joined));
    for (const r of this.rules.values()) {
      const { stage, trigger, fix, why } = r.lesson;
      if (own.has(r.cause) && stage === "confirmed" && trigger && (why !== null || isSolved(fix)) && this.triggerMatches(p.action, trigger)) return null;
    }
    let best = null;
    for (const id of own) {
      const cause = this.causes[id];
      const sessions = this.sessionsOf(this.failuresOf(cause));
      const isGeneral = cause.subject === null && [...cause.special].some((c) => own.has(this.causes[c].joined));
      if (sessions < (isGeneral ? 3 : 2)) continue;
      const order = isGeneral ? 0 : sessions;
      if (!best || order > best.order) best = { cause: id, sessions, order };
    }
    return best;
  }
  /**
   * Take an agent's answer. It becomes a lesson only when its condition fits
   * the failure and not what usually works; the fix stays "advice" until a
   * session shows it working.
   */
  explain(questionId, e, now) {
    const q2 = this.questions.get(questionId);
    if (!q2) return { accepted: false, reason: "That question is closed." };
    const cause = this.causes[this.causes[q2.cause].joined];
    const all = this.failuresOf(cause);
    if (e.oneOff) {
      this.questions.close(q2, this.sessionsOf(all), true);
      return { accepted: true };
    }
    const misfit = (reason) => {
      const again = ++q2.misfits < 2;
      if (!again) this.questions.close(q2, this.sessionsOf(all), true);
      return { accepted: false, reason, again };
    };
    const [why, fix, example] = [clean(e.why), clean(e.fix), clean(e.example)];
    if (!why && !fix) return misfit("Say why it goes wrong or what to do instead.");
    const condition = !e.command && q2.guess ? q2.guess : conditionOf(this.experience, q2.action, e);
    if (typeof condition === "string") return misfit(condition);
    const { project } = this.experience.actions[q2.action];
    const told = { ...condition, id: `a${q2.id.slice(1)}`, project, why, fix, example, remedy: remedyOf(this.experience, condition, example) };
    const { trigger } = this.scope(told, all, now);
    if (trigger.precision < this.speakAt) {
      return misfit(`That also fits what ${trigger.wrong} other${trigger.wrong === 1 ? " agent" : " agents"} ran without this error. Add what is different about the one that failed.`);
    }
    this.questions.close(q2, this.sessionsOf(all), false);
    cause.told.push(told);
    this.learn(cause.id, now);
    return { accepted: true, lessonId: told.id };
  }
  /** What to keep of an answer to a question that is still open. */
  keep(questionId, explanation) {
    const q2 = this.questions.get(questionId);
    if (!q2) return null;
    const name = (f) => this.experience.factName(f);
    const guess = q2.guess && { run: name(q2.guess.run), present: q2.guess.present.map(name), absent: q2.guess.absent.map(name) };
    return { action: this.experience.actions[q2.action].id, error: q2.error, explanation, guess };
  }
  /** Learn a kept answer again. False when the failure it is about is no longer known. */
  relearn(kept, now) {
    const action = this.experience.actions.findIndex((a) => a.id === kept.action);
    if (action < 0) return false;
    const { causes } = this.experience.actions[action];
    const own = causes.map((c) => this.causes[this.causes[c].joined]);
    const cause = own.find((c) => c.subject !== null && kept.error.includes(c.subject)) ?? own[0];
    if (!cause) return false;
    const fact = (n) => this.experience.intern(n);
    const guess = kept.guess && { run: fact(kept.guess.run), present: kept.guess.present.map(fact), absent: kept.guess.absent.map(fact) };
    const q2 = this.questions.reopen({ action, causes: [{ cause: cause.id, error: kept.error }], command: "", at: now }, cause.id, kept.error, guess, now);
    return this.explain(q2.id, kept.explanation, now).accepted;
  }
  failuresOf(cause) {
    return [...new Set(cause.members.flatMap((m) => this.experience.withCause(m)))].sort((a, b) => a - b);
  }
  sessionsOf(actions) {
    return new Set(actions.map((a) => this.experience.actions[a].session)).size;
  }
  /** Which failures an explanation covers, in which project it holds, and how well. */
  scope(told, failures, now) {
    const exp = this.experience;
    const fits = failures.filter((a) => this.triggerMatches(a, told));
    const from = new Set(fits.map((a) => exp.actions[a].project));
    const project = from.size === 1 ? [...from][0] : isPrivate(exp, told) ? told.project : null;
    const inScope = (a) => project === null || exp.actions[a].project === project;
    const covered = fits.filter(inScope);
    return { covered, project, trigger: measure(exp, told, covered, { inScope, now }) };
  }
  /**
   * Whether one more failure can change a lesson. An agent that fails the same
   * way for the tenth time tells nothing new; another agent does.
   */
  saysMore(causeId, action) {
    const cause = this.causes[causeId];
    const { thread } = this.experience.actions[action];
    const isNew = !cause.threads.has(thread);
    cause.threads.add(thread);
    cause.hits++;
    return isNew || cause.hits <= 8 || cause.hits % 25 === 0;
  }
  /** Lessons about any of these causes. */
  lessonsFor(causes) {
    const set = new Set(causes.map((c) => this.causes[c].joined));
    return [...this.rules.values()].filter((r) => set.has(r.cause)).map((r) => r.lesson.id);
  }
  /**
   * A success that shows a known error is a hidden failure, unless the command
   * only printed a file or log that contains it.
   */
  couldBeFrom(cause, programs) {
    if (cause.failures === 0) return ![...programs].every((p) => VIEWERS.has(p));
    return [...programs].some((p) => !VIEWERS.has(p) && (cause.programs.get(p) ?? 0) >= cause.failures * 0.4);
  }
  /** The general cause of a line and, when it names something, the specific one. */
  causesOf(line) {
    const out = [this.generalCause(line)];
    const { about } = this.causes[out[0]];
    if (line.subject && about.size < 50) about.add(line.subject);
    if (line.subject && /^[^\s/]{2,}$/.test(line.subject)) {
      const key = `${line.cause}\0${line.subject}`;
      let id = this.bySpecific.get(key);
      if (id === void 0) {
        id = this.newCause(line, line.subject);
        this.bySpecific.set(key, id);
      } else this.count(id, line.cause);
      this.causes[out[0]].special.add(id);
      out.push(id);
    }
    return out;
  }
  generalCause(line) {
    const known = this.byForm.get(line.cause);
    if (known !== void 0) {
      this.count(known, line.cause);
      return known;
    }
    const tokens = causeTokens(line.cause);
    let best = -1;
    let bestScore = 0.75;
    for (const c of this.causes) {
      if (c.subject !== null) continue;
      const score = similarity(tokens, c.tokens);
      if (score > bestScore) best = c.id, bestScore = score;
    }
    const id = best >= 0 ? best : this.newCause(line, null);
    this.byForm.set(line.cause, id);
    if (best >= 0) this.count(id, line.cause);
    return id;
  }
  newCause(line, subject) {
    const id = this.causes.length;
    this.causes.push({
      id,
      forms: /* @__PURE__ */ new Map([[line.cause, 1]]),
      tokens: causeTokens(line.cause),
      subject,
      programs: /* @__PURE__ */ new Map(),
      failures: 0,
      advice: /* @__PURE__ */ new Map(),
      named: line.program,
      about: /* @__PURE__ */ new Set(),
      threads: /* @__PURE__ */ new Set(),
      hits: 0,
      special: /* @__PURE__ */ new Set(),
      members: [id],
      joined: id,
      told: []
    });
    return id;
  }
  count(id, form) {
    const f = this.causes[this.causes[id].joined].forms;
    f.set(form, (f.get(form) ?? 0) + 1);
  }
  /** Warnings meet reality: being wrong weakens a lesson, being right restores it. */
  settleWarnings(action, causes, index) {
    const spoken = new Set(this.spoken.get(action.id));
    this.spoken.delete(action.id);
    for (const id of spoken) {
      const rule = this.rules.get(id);
      if (!rule) continue;
      const { state } = rule;
      if (causes.has(rule.cause)) {
        rule.lesson.right = ++state.right;
        state.missed = 0;
      } else if (rule.lesson.trigger && this.isUnknown(index, rule.lesson.trigger)) {
        continue;
      } else {
        rule.lesson.wrong = ++state.wrong;
        state.missed++;
        this.learn(rule.cause, action.endedAt);
      }
    }
    for (const rule of this.rules.values()) {
      if (rule.state.missed >= MAX_MISSED && !spoken.has(rule.lesson.id) && causes.has(rule.cause) && rule.lesson.trigger && this.triggerMatches(index, rule.lesson.trigger)) rule.state.missed = MAX_MISSED - 1;
    }
  }
  /** Rebuild the lessons about one cause from everything seen so far. */
  learn(causeId, now) {
    const cause = this.causes[causeId];
    const exp = this.experience;
    const same = new Set(cause.members);
    const all = this.failuresOf(cause);
    const sessions = new Set(all.map((a) => exp.actions[a].session));
    const projects = new Set(all.map((a) => exp.actions[a].project));
    const project = projects.size === 1 ? [...projects][0] : null;
    const advice = mostCommon(cause.advice, 2);
    const base = {
      project,
      causes: [...cause.forms.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 4),
      subject: cause.subject,
      why: null
    };
    const isMissing = /command not found: <word>/.test(base.causes[0]);
    const rejected = /\b(?:unknown|unrecognized|invalid|illegal|unsupported|unexpected)\b/i.test(base.causes[0]) ? cause.subject : null;
    const changed = [];
    const had = new Set([...this.rules.values()].filter((r) => r.cause === causeId && r.lesson.why === null).map((r) => r.lesson.id));
    const seed = `c${causeId}`;
    const noteOnly = () => {
      for (const id of had) if (id !== seed) this.drop(id);
      this.put(seed, causeId, { ...base, stage: "tentative", trigger: null, fix: UNKNOWN_FIX, evidence: all, sessions: sessions.size });
      return [seed];
    };
    if (sessions.size < 2) return noteOnly();
    let left = all;
    for (const t of cause.members.flatMap((m) => this.causes[m].told)) {
      const { covered, project: home, trigger } = this.scope(t, all, now);
      const known = this.states.get(t.id);
      const seen = this.sessionsOf(covered);
      const speaks = seen >= 2 && trigger.precision >= this.speakAt && (known?.missed ?? 0) < MAX_MISSED;
      const proof = proofOf(exp, t, covered, same);
      const refuted = !t.fix || proof.failed >= 2 && proof.failed >= proof.worked;
      this.put(t.id, causeId, {
        ...base,
        project: home,
        why: t.why,
        stage: speaks ? "confirmed" : known?.confirmed ? "quiet" : "tentative",
        trigger,
        fix: refuted ? UNKNOWN_FIX : { kind: "told", facts: [t.fix, t.example], sessions: proof.worked },
        evidence: covered,
        sessions: seen
      });
      if (!speaks) continue;
      changed.push(t.id);
      const gone = new Set(covered);
      left = left.filter((a) => !gone.has(a));
    }
    const explained = changed.length;
    if (explained && this.sessionsOf(left) < 3) {
      for (const id of had) this.drop(id);
      return changed;
    }
    const about = new Set([...cause.about].map((s) => s.replace(/^.*\//, "")));
    const varied = cause.subject === null && about.size >= 2 && isNotThere(base.causes[0]);
    if (cause.subject === null && isNotThere(base.causes[0]) && !base.causes[0].includes("<words>") && cause.about.size >= 3 && cause.about.size >= Math.min(all.length, 50) * 0.3) return noteOnly();
    if ([...cause.special].some((c) => exp.withCause(c).length >= all.length * (varied ? 0.5 : 0.8))) {
      for (const id of had) this.drop(id);
      return changed;
    }
    const skip = /* @__PURE__ */ new Set();
    const subjects = new Set(cause.subject ? [cause.subject] : about.size === 1 ? about : []);
    const verb = /(?:failed|unable) to (\w+)|(?:could not|cannot|can't) (\w+)/i.exec([...cause.forms.keys()][0])?.slice(1).find(Boolean) ?? null;
    for (let n = 0; n < MAX_TRIGGERS; n++) {
      const trigger = findTrigger(exp, {
        failures: left,
        inScope: (a) => project === null || exp.actions[a].project === project,
        now,
        subjects,
        // What is left over after the main pattern needs more to go on.
        minSessions: n + explained === 0 ? 2 : 3,
        namedProgram: cause.named === "shell" ? null : cause.named,
        beforeStart: cause.named === "shell",
        verb,
        aboutOptions: /\b(?:option|argument|usage|flag)/i.test(base.causes[0]),
        skip
      });
      if (!trigger) {
        if (!changed.length) return noteOnly();
        break;
      }
      const program = exp.factName(trigger.run).slice(4).split(" ")[0];
      let id = `${seed}:${program}`;
      for (let k = 2; changed.includes(id); k++) id = `${seed}:${program}.${k}`;
      const covered = left.filter((a) => this.triggerMatches(a, trigger));
      const known = this.states.get(id);
      const before = known?.confirmed;
      const vague = varied && !trigger.present.length && !trigger.absent.length;
      const fix = findFix(exp, covered, trigger, same, advice, { rejected, isMissing });
      const hopeless = trigger.precision >= HOPELESS && trigger.sessions >= 3;
      const empty = !hopeless && fix.kind === "unknown" && !isMissing && exp.factName(trigger.run) === `run:${program}` && !trigger.present.length && !trigger.absent.length;
      const speaks = !vague && !empty && trigger.precision >= this.speakAt && (known?.missed ?? 0) < MAX_MISSED;
      if (!speaks) skip.add(program);
      if (!speaks && !before && changed.length) continue;
      const from = new Set(covered.map((a) => exp.actions[a].project));
      this.put(id, causeId, {
        ...base,
        project: from.size === 1 ? [...from][0] : null,
        stage: speaks ? "confirmed" : before ? "quiet" : "tentative",
        trigger,
        fix: speaks || before ? fix : UNKNOWN_FIX,
        evidence: covered,
        sessions: trigger.sessions
      });
      changed.push(id);
      const gone = new Set(covered);
      left = left.filter((a) => !gone.has(a));
    }
    for (const id of had) if (!changed.includes(id)) this.drop(id);
    const twin = this.twinOf(causeId);
    return twin === null ? changed : this.join(Math.min(causeId, twin), Math.max(causeId, twin), now);
  }
  /** Another cause that strikes under exactly the same condition. */
  twinOf(causeId) {
    const own = [...this.rules.values()].filter((r) => r.cause === causeId && r.lesson.why === null);
    const mine = new Set(own.map((r) => this.condition(r)).filter((c) => c !== null));
    if (!mine.size || this.causes[causeId].subject !== null) return null;
    for (const r of this.rules.values()) {
      if (r.cause === causeId || r.lesson.why !== null || this.causes[r.cause].subject !== null || this.causes[r.cause].named !== this.causes[causeId].named) continue;
      const theirs = this.condition(r);
      if (theirs !== null && mine.has(theirs)) return r.cause;
    }
    return null;
  }
  /** What sets a lesson off, apart from where: program and telling facts. */
  condition(rule) {
    const t = rule.lesson.trigger;
    const telling = (t?.present ?? []).map((f) => this.experience.factName(f)).filter((n) => !n.startsWith("in:"));
    return telling.length ? `${this.experience.factName(t.run).split(" ")[0]} ${telling.sort().join(" ")}` : null;
  }
  /** Two wordings of one mistake become one cause, with all the evidence. */
  join(into, from, now) {
    const a = this.causes[into];
    const b = this.causes[from];
    for (const m of b.members) this.causes[m].joined = into;
    a.members.push(...b.members);
    a.failures += b.failures;
    for (const key of ["forms", "programs", "advice"]) for (const [k, n] of b[key]) a[key].set(k, (a[key].get(k) ?? 0) + n);
    for (const r of [...this.rules.values()]) if (r.cause === from) this.drop(r.lesson.id);
    return this.learn(into, now);
  }
  put(id, cause, l) {
    const state = this.states.get(id) ?? this.states.set(id, { right: 0, wrong: 0, missed: 0, confirmed: false }).get(id);
    if (l.stage === "confirmed") state.confirmed = true;
    this.unindex(id);
    const lesson = {
      ...l,
      id,
      evidence: l.evidence.map((a) => this.experience.actions[a].id),
      text: "",
      right: state.right,
      wrong: state.wrong
    };
    lesson.text = writeLesson(lesson, this.experience);
    const rule = { lesson, cause, state };
    this.rules.set(id, rule);
    if (lesson.trigger && lesson.stage === "confirmed") {
      const run2 = this.experience.factName(lesson.trigger.run);
      (this.byRun.get(run2) ?? this.byRun.set(run2, []).get(run2)).push(rule);
    }
  }
  drop(id) {
    this.unindex(id);
    this.rules.delete(id);
  }
  unindex(id) {
    const old = this.rules.get(id);
    if (!old?.lesson.trigger) return;
    const run2 = this.experience.factName(old.lesson.trigger.run);
    const list = this.byRun.get(run2);
    if (list) this.byRun.set(run2, list.filter((r) => r !== old));
  }
  /** Whether an action's output showed the cause a lesson is about. */
  showsCause(actionId, lessonId) {
    if (this.missedBy.get(actionId)?.includes(lessonId)) return true;
    const rule = this.rules.get(lessonId);
    const a = this.experience.actions.find((x) => x.id === actionId);
    return Boolean(rule && a?.causes.some((c) => this.causes[c].joined === rule.cause));
  }
};
var asWarnings = (shown, missing) => [
  ...shown.map((h) => ({ lessonId: h.rule.lesson.id, text: h.rule.lesson.text, confidence: h.confidence })),
  ...missing.map((p) => ({ lessonId: p.id, text: sayPlace(p), confidence: placeBelief(p) }))
];
var placeBelief = (p) => (p.misses.length + 1) / (p.misses.length + 2);
function asLesson(p) {
  const projects = new Set(p.misses.map((m) => m.project));
  const found = bestFind(p);
  return {
    id: p.id,
    stage: isKnown(p) ? "confirmed" : "tentative",
    project: projects.size === 1 ? [...projects][0] : null,
    causes: ["it is not there"],
    subject: p.path,
    trigger: null,
    why: null,
    fix: found ? { kind: "instead", facts: [found[0]], sessions: found[1].size } : UNKNOWN_FIX,
    text: sayPlace(p),
    evidence: p.misses.map((m) => m.action),
    sessions: new Set(p.misses.map((m) => m.session)).size,
    right: p.right,
    wrong: 0
  };
}
var isSolved = (fix) => (fix.kind === "with" || fix.kind === "without") && fix.sessions >= 3;
function rank(l) {
  return (l.stage === "confirmed" ? 1e3 : 0) + (l.why !== null ? 500 : 0) + l.sessions + (l.trigger?.precision ?? 0) + (l.subject ? 0.1 : 0);
}
function sameFailures(a, b) {
  const small = a.evidence.length < b.evidence.length ? a : b;
  const large = new Set((small === a ? b : a).evidence);
  return small.evidence.filter((id) => large.has(id)).length >= small.evidence.length * 0.6;
}
function causeTokens(cause) {
  return new Set(cause.toLowerCase().match(/[a-z]{2,}/g) ?? []);
}
function similarity(a, b) {
  let both = 0;
  for (const t of a) if (b.has(t)) both++;
  const small = Math.min(a.size, b.size);
  const jaccard = both / (a.size + b.size - both || 1);
  return small >= 5 && both === small ? 0.95 : jaccard;
}
function mostCommon(counts, min) {
  let best = null;
  let n = min - 1;
  for (const [k, v] of counts) if (v > n) best = k, n = v;
  return best;
}

// src/learning/readers/shared.ts
function keepOutput(output, failed) {
  if (failed) {
    return redactLog(output.length < 6e3 ? output : `${output.slice(0, 3e3)}
${output.slice(-3e3)}`);
  }
  const lines = [];
  let last = -10;
  output.split("\n").forEach((l, i) => {
    if (mayComplain(l)) {
      lines.push(l.trim().slice(0, 300));
      last = i;
    } else if (i - last <= 4 && (mayAdvise(l) || lines[lines.length - 1]?.endsWith(":"))) lines.push(l.trim().slice(0, 300));
  });
  const kept = lines.length > 16 ? [...lines.slice(0, 8), ...lines.slice(-8)] : lines;
  return kept.length ? redactLog(kept.join("\n")) : "";
}
function keepReason(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return redactLog(lines.slice(0, 3).map((l) => l.slice(0, 300)).join("\n"));
}
function keepCommand(command) {
  return redactLog(command.length < 8e3 ? command : command.slice(0, 8e3));
}
function asText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c) => c && typeof c === "object" && typeof c.text === "string" ? c.text : "").join(" ");
}

// src/learning/readers/claude-code.ts
var CALLERS = 2e3;
var ClaudeCodeReader = class {
  constructor(projectOf) {
    this.projectOf = projectOf;
  }
  projectOf;
  open = /* @__PURE__ */ new Map();
  done = /* @__PURE__ */ new Set();
  /** Who made the latest calls to connected tools, by the id of the call. */
  callers = /* @__PURE__ */ new Map();
  /** Feed one line. Returns the actions it completed. */
  push(line) {
    if (!line.includes('"tool_')) return [];
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      return [];
    }
    const content = d.message?.content;
    if (!Array.isArray(content)) return [];
    const at = Date.parse(d.timestamp ?? "");
    const out = [];
    for (const b of content) {
      if (!b || typeof b !== "object") continue;
      if (b.type === "tool_use" && b.id && !this.done.has(b.id) && !this.open.has(b.id)) {
        const input = b.input ?? {};
        const folder = typeof d.cwd === "string" ? d.cwd : null;
        this.open.set(b.id, {
          id: b.id,
          agent: "claude-code",
          session: String(d.sessionId ?? ""),
          thread: String(d.agentId ?? d.sessionId ?? ""),
          project: folder ? this.projectOf(folder) : "",
          folder,
          tool: b.name === "Bash" ? "bash" : String(b.name),
          command: b.name === "Bash" ? keepCommand(String(input.command ?? "")) : void 0,
          filePath: typeof input.file_path === "string" ? input.file_path : void 0,
          startedAt: at
        });
        if (String(b.name).startsWith("mcp__")) {
          this.callers.set(b.id, { conversation: String(d.sessionId ?? ""), thread: String(d.agentId ?? d.sessionId ?? "") });
          if (this.callers.size > CALLERS) this.callers.delete(this.callers.keys().next().value);
        }
      } else if (b.type === "tool_result" && this.open.has(b.tool_use_id)) {
        const call = this.open.get(b.tool_use_id);
        this.open.delete(b.tool_use_id);
        this.done.add(b.tool_use_id);
        const text = asText(b.content);
        const extra = d.toolUseResult && typeof d.toolUseResult === "object" ? d.toolUseResult : {};
        const report = b.is_error ? whyRefused(text) : "ok";
        const code = /^Exit code (\d+)/.exec(text);
        const isPrivate2 = call.tool.startsWith("mcp__");
        out.push({
          ...call,
          endedAt: Number.isFinite(at) ? at : call.startedAt,
          report,
          exitCode: code ? Number(code[1]) : report === "ok" ? 0 : null,
          benign: Boolean(extra.returnCodeInterpretation),
          hiddenFailure: extra.hiddenRunFailure === "other",
          output: isPrivate2 ? report === "failed" ? keepReason(text) : "" : keepOutput(text.replace(/^Exit code \d+\n?/, ""), report === "failed")
        });
      }
    }
    return out;
  }
  /**
   * Who made this call to a connected tool. Claude Code writes a call to its log
   * only when it is over, so this is not known while the call runs.
   */
  caller(callId) {
    return this.callers.get(callId) ?? null;
  }
};
function whyRefused(text) {
  const head = text.slice(0, 300);
  if (/PreToolUse|denied by a built-in|safety check denied|denied by the .{0,40}classifier|hook (?:blocked|error)/i.test(head)) return "blocked";
  if (/doesn't want|user rejected|rejected by the user|interrupted/i.test(head)) return "declined";
  return "failed";
}

// src/service/journal.ts
import { appendFileSync, chmodSync as chmodSync3, createReadStream, existsSync as existsSync7, mkdirSync as mkdirSync3, readdirSync, readFileSync as readFileSync4, renameSync as renameSync2, rmSync as rmSync3, writeFileSync as writeFileSync5 } from "fs";
import { join as join6 } from "path";
import { createInterface } from "readline";
var Journal = class {
  constructor(dir) {
    this.dir = dir;
  }
  dir;
  file(at) {
    return join6(this.dir, `${new Date(at).toISOString().slice(0, 7)}.jsonl`);
  }
  months() {
    return existsSync7(this.dir) ? readdirSync(this.dir).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort() : [];
  }
  append(entries) {
    if (!entries.length) return;
    mkdirSync3(this.dir, { recursive: true, mode: 448 });
    const byFile = /* @__PURE__ */ new Map();
    for (const e of entries) {
      const f = this.file(e.at);
      (byFile.get(f) ?? byFile.set(f, []).get(f)).push(JSON.stringify(e));
    }
    for (const [f, lines] of byFile) appendFileSync(f, `${lines.join("\n")}
`, { mode: 384 });
  }
  /** Everything still kept, oldest first. A damaged line is skipped. */
  async *entries() {
    for (const f of this.months()) {
      for await (const line of createInterface({ input: createReadStream(join6(this.dir, f)), crlfDelay: Infinity })) {
        if (!line) continue;
        try {
          yield JSON.parse(line);
        } catch {
        }
      }
    }
  }
  state() {
    try {
      const s = JSON.parse(readFileSync4(join6(this.dir, "state.json"), "utf8"));
      return { offsets: s.offsets ?? {}, liveSince: s.liveSince ?? null };
    } catch {
      return { offsets: {}, liveSince: null };
    }
  }
  saveState(s) {
    mkdirSync3(this.dir, { recursive: true, mode: 448 });
    const f = join6(this.dir, "state.json");
    writeFileSync5(`${f}.tmp`, JSON.stringify(s), { mode: 384 });
    renameSync2(`${f}.tmp`, f);
    chmodSync3(f, 384);
  }
  /** Drop whole months that ended before this moment. */
  trim(before) {
    const oldest = new Date(before).toISOString().slice(0, 7);
    for (const f of this.months()) if (f.slice(0, 7) < oldest) rmSync3(join6(this.dir, f));
  }
  erase() {
    for (const f of [...this.months(), "state.json"]) rmSync3(join6(this.dir, f), { force: true });
  }
};

// src/service/session-logs.ts
import { open, readdir, stat } from "fs/promises";
import { homedir as homedir4 } from "os";
import { join as join7 } from "path";
var CHUNK = 1024 * 1024;
function claudeLogsDir() {
  return join7(process.env.CLAUDE_CONFIG_DIR || join7(homedir4(), ".claude"), "projects");
}
var SessionLogs = class {
  constructor(dir, offsets = {}) {
    this.dir = dir;
    this.offsets = offsets;
  }
  dir;
  offsets;
  /** Every log file, oldest change first. */
  async files() {
    const out = [];
    const walk2 = async (dir) => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      await Promise.all(
        entries.map(async (e) => {
          const path = join7(dir, e.name);
          if (e.isDirectory()) return walk2(path);
          if (!e.isFile() || !e.name.endsWith(".jsonl")) return;
          const s = await stat(path).catch(() => null);
          if (s) out.push({ path, size: s.size, changedAt: s.mtimeMs });
        })
      );
    };
    await walk2(this.dir);
    return out.sort((a, b) => a.changedAt - b.changedAt);
  }
  /**
   * Read what was added since last time. A line without its end stays for the
   * next round. Files last changed before `since` are marked as read, unopened.
   */
  async read(onLine, since = 0, onFile) {
    const files = await this.files();
    const here = new Set(files.map((f) => f.path));
    let changed = false;
    for (const path of Object.keys(this.offsets)) {
      if (!here.has(path)) {
        delete this.offsets[path];
        changed = true;
      }
    }
    let done = 0;
    for (const f of files) {
      const from = this.offsets[f.path] ?? 0;
      if (f.changedAt < since && this.offsets[f.path] === void 0) this.offsets[f.path] = f.size;
      else if (f.size !== from) this.offsets[f.path] = await this.readFile(f.path, f.size < from ? 0 : from, onLine).catch(() => from);
      changed ||= this.offsets[f.path] !== from;
      onFile?.(++done, files.length);
    }
    return changed;
  }
  async readFile(path, from, onLine) {
    const file = await open(path, "r");
    try {
      let at = from;
      let rest = [];
      let restSize = 0;
      for (; ; ) {
        const { buffer, bytesRead } = await file.read(Buffer.allocUnsafe(CHUNK), 0, CHUNK, at + restSize);
        if (!bytesRead) return at;
        let chunk = buffer.subarray(0, bytesRead);
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10)) {
          const line = rest.length ? Buffer.concat([...rest, chunk.subarray(0, end)]) : chunk.subarray(0, end);
          at += line.length + 1;
          rest = [];
          restSize = 0;
          onLine(line.toString("utf8"));
          chunk = chunk.subarray(end + 1);
        }
        if (chunk.length) {
          rest.push(chunk);
          restSize += chunk.length;
        }
      }
    } finally {
      await file.close();
    }
  }
};

// src/service/learning.ts
var EVERY_MS = 5e3;
var SLICE_MS = 20;
var DAY3 = 864e5;
var KEEP_DAYS = 90;
var TOGETHER_MS = 5 * 6e4;
var ACTOR = "brain";
var WITNESSING = /^mcp__.*__(report|reinforce)$/;
var SLACK_MS = 50;
var COUNTS = / (?:Seen|Looked for) \d+ times in \d+ sessions\.$/;
var LearningService = class {
  constructor(root, options = {}) {
    this.root = root;
    this.now = options.now ?? Date.now;
    this.journal = new Journal(options.journalDir ?? join8(realmemoryHome(), "experience"));
    this.logs = new SessionLogs(options.logsDir ?? claudeLogsDir());
  }
  root;
  learner = new Learner();
  reader = this.newReader();
  logs;
  journal;
  now;
  state = "off";
  progress = null;
  error = null;
  timer = null;
  /** Counts starts and stops, so work from before a stop ends quietly. */
  round = 0;
  queue = Promise.resolve();
  liveSince = null;
  live = { actions: 0, mistakes: 0, repeats: 0, caught: 0, right: 0, wrong: 0, told: 0 };
  known = /* @__PURE__ */ new Set();
  sessions = /* @__PURE__ */ new Set();
  /** Project keys seen, each with a name for the app. */
  projects = /* @__PURE__ */ new Map();
  folders = /* @__PURE__ */ new Map();
  traces = /* @__PURE__ */ new Map();
  confirmedAt = /* @__PURE__ */ new Map();
  links = /* @__PURE__ */ new Map();
  forgotten = [];
  reported = [];
  questions = /* @__PURE__ */ new Map();
  /** The conversation behind each connection, and the calls its log has not shown yet. */
  connections = /* @__PURE__ */ new Map();
  /** When each conversation, and each subagent in it, last did something. */
  active = /* @__PURE__ */ new Map();
  /** Reports and confirmations in the logs, by the id of the call. */
  witnessed = /* @__PURE__ */ new Map();
  /** Calls by agents whose session it reads, and how many it could place in their conversation. */
  calls = { all: 0, placed: 0 };
  answered = 0;
  newReader() {
    return new ClaudeCodeReader((folder) => folder);
  }
  // ------------------------------------------------------------- on and off
  /** Start to learn. Returns at once; status tells how far it is. */
  start() {
    if (this.state !== "off") return;
    const round = ++this.round;
    this.state = "starting";
    this.error = null;
    void this.inTurn(async () => {
      try {
        await this.wakeUp(round);
        if (round !== this.round) return;
        this.state = "watching";
        this.progress = null;
        this.timer = setInterval(() => void this.poll(), EVERY_MS);
        this.timer.unref();
      } catch (e) {
        if (round !== this.round) return;
        this.error = e instanceof Error ? e.message : String(e);
        this.state = "off";
        console.error(`[realmemory] learning stopped: ${this.error}`);
      }
    });
  }
  /** Stop reading. What it learned stays. */
  async stop() {
    this.round++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.state = "off";
    this.progress = null;
    await this.queue;
    this.reset();
  }
  /** Delete everything the brain kept of what agents did. Its lessons stay as memories. */
  async erase() {
    const wasOn = this.state !== "off";
    await this.stop();
    this.journal.erase();
    if (wasOn) {
      const logs = new SessionLogs(this.logs.dir);
      for (const f of await logs.files()) logs.offsets[f.path] = f.size;
      this.journal.saveState({ offsets: logs.offsets, liveSince: this.now() });
      this.start();
    }
  }
  reset() {
    this.learner = new Learner();
    this.reader = this.newReader();
    this.logs = new SessionLogs(this.logs.dir);
    Object.assign(this.live, { actions: 0, mistakes: 0, repeats: 0, caught: 0, right: 0, wrong: 0, told: 0 });
    for (const c of [this.known, this.sessions, this.projects, this.folders, this.traces, this.confirmedAt, this.links, this.questions, this.connections, this.active, this.witnessed]) c.clear();
    this.forgotten.length = 0;
    this.reported.length = 0;
    this.answered = 0;
    this.liveSince = null;
  }
  /** One thing at a time. */
  inTurn(work) {
    const next = this.queue.then(work);
    this.queue = next.catch(() => void 0);
    return next;
  }
  // ---------------------------------------------------------------- waking up
  async wakeUp(round) {
    this.journal.trim(this.now() - KEEP_DAYS * DAY3);
    const breathe = pacer();
    const state = this.journal.state();
    this.liveSince = state.liveSince;
    const isFirst = state.liveSince === null;
    let done = 0;
    if (!isFirst) {
      this.progress = { step: "Remembering", done: 0, of: 0 };
      for await (const e of this.journal.entries()) {
        this.relive(e);
        this.progress.done = ++done;
        await breathe();
        if (round !== this.round) return;
      }
      this.logs = new SessionLogs(this.logs.dir, state.offsets);
    } else {
      this.journal.erase();
      await this.readHistory(round, breathe);
      if (round !== this.round) return;
    }
    this.findLinks();
    this.retire();
    await this.save();
    await this.placeEvidence();
    if (isFirst) {
      this.liveSince = this.now();
      this.journal.saveState({ offsets: this.logs.offsets, liveSince: this.liveSince });
    }
  }
  /** The first time, learn from the sessions already on this machine, in the order they happened. */
  async readHistory(round, breathe) {
    const actions = [];
    this.progress = { step: "Reading earlier sessions", done: 0, of: 0 };
    await this.logs.read(
      (line) => {
        for (const a of this.reader.push(line)) if (Number.isFinite(a.startedAt)) actions.push(a);
      },
      this.now() - KEEP_DAYS * DAY3,
      (n, of) => this.progress = { step: "Reading earlier sessions", done: n, of }
    );
    const key = keysFor([...new Set(actions.map((a) => a.project))], (f) => this.keyOf(f));
    actions.sort((a, b) => a.endedAt - b.endedAt);
    this.progress = { step: "Learning from them", done: 0, of: actions.length };
    let batch = [];
    for (const a of actions) {
      if (round !== this.round) return;
      this.progress.done++;
      if (this.known.has(a.id)) continue;
      const action = { ...a, project: key.get(a.project) };
      this.goThrough(action);
      batch.push({ t: "action", at: a.endedAt, action });
      if (batch.length >= 500) {
        this.journal.append(batch);
        batch = [];
      }
      await breathe();
    }
    this.journal.append(batch);
  }
  /** Go through something again that was already kept. */
  relive(e) {
    if (e.t === "action") {
      if (this.known.has(e.action.id)) return;
      this.goThrough(e.action);
      if (e.live) this.count(e.live);
    } else if (e.t === "answer") {
      if (this.learner.relearn(e.answer, e.at) && !e.answer.explanation.oneOff) this.noteConfirmed(e.at);
      this.answered++;
    } else if (e.t === "forget") this.forgotten.push(new Set(e.evidence));
    else this.reported.push(e);
  }
  // ------------------------------------------------------------------ living
  /** Expect, see what happened, learn. */
  goThrough(a) {
    this.known.add(a.id);
    this.sessions.add(a.session);
    if (WITNESSING.test(a.tool)) this.witnessed.set(a.id, { session: a.session, startedAt: a.startedAt, endedAt: a.endedAt });
    if (!this.projects.has(a.project)) this.projects.set(a.project, nameOf(a.project));
    const ready = this.learner.advise(a).filter((w) => !this.isForgotten(w.lessonId) && (this.confirmedAt.get(w.lessonId) ?? Infinity) < a.startedAt);
    const seen = this.learner.observe(a);
    const right = ready.filter((w) => this.learner.showsCause(a.id, w.lessonId)).length;
    if (seen.verdict === "mistake" || seen.causedBy.length) {
      this.traces.set(a.id, { at: a.endedAt, session: a.session, project: a.project, command: oneLine(a.command ?? `${a.tool} ${a.filePath ?? ""}`, 240), error: firstError(a.output) });
    }
    if (seen.learned.length) this.noteConfirmed(a.endedAt, seen.learned);
    return {
      result: { mistake: seen.verdict === "mistake", repeat: seen.repeat, warned: ready.length, right, wrong: seen.verdict === "worked" ? ready.length - right : 0 },
      surprise: seen.surprise,
      learned: seen.learned
    };
  }
  noteConfirmed(at, ids = this.learner.lessons().map((l) => l.id)) {
    for (const id of ids) if (this.learner.lesson(id)?.stage === "confirmed" && !this.confirmedAt.has(id)) this.confirmedAt.set(id, at);
  }
  count(r) {
    this.live.actions++;
    if (r.mistake) this.live.mistakes++;
    if (r.repeat) this.live.repeats++;
    if (r.repeat && r.right) this.live.caught++;
    this.live.right += r.right;
    this.live.wrong += r.wrong;
  }
  /** Look for new things in the logs. */
  poll() {
    return this.inTurn(async () => {
      if (this.state !== "watching") return;
      try {
        await this.look();
        this.error = null;
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        console.error(`[realmemory] learning: ${this.error}`);
      }
    });
  }
  async look() {
    const found = [];
    const moved = await this.logs.read((line) => {
      for (const a of this.reader.push(line)) if (Number.isFinite(a.startedAt) && !this.known.has(a.id)) found.push(a);
    });
    const entries = [];
    const events = [];
    for (const a of found.sort((x, y) => x.endedAt - y.endedAt)) {
      const action = { ...a, project: this.keyOf(a.project) };
      const { result, surprise } = this.goThrough(action);
      this.count(result);
      this.noteActive(a);
      entries.push({ t: "action", at: a.endedAt, action, live: result });
      if (result.mistake) {
        const payload = { tool: programOf(action), willSucceed: true, actualSuccess: false, surprise, bin: surprise >= 0.7 ? "high" : surprise >= 0.4 ? "medium" : "low", repeat: result.repeat, foreseen: result.right > 0 };
        events.push({ kind: "predict.resolved", payload, emittedAt: new Date(a.endedAt).toISOString(), sessionId: a.session });
      }
    }
    this.journal.append(entries);
    if (moved) this.journal.saveState({ offsets: this.logs.offsets, liveSince: this.liveSince });
    await this.root.insertBrainEvents(events);
    if (found.length) await this.save();
    else this.letGo();
    if (found.some((a) => WITNESSING.test(a.tool))) await this.placeEvidence();
  }
  // ------------------------------------------------- whose word a memory is
  /**
   * Note with each report and confirmation which conversation it came from. An
   * agent that reconnects looks like another session to us, and two of those
   * must not pass for two witnesses. New ones are found by the id of the call.
   * Ones from before that was kept are placed by time, when exactly one
   * conversation was reporting at that moment.
   */
  async placeEvidence() {
    const db = this.root.connection();
    const rows = db.prepare(
      `SELECT 'memory' AS kind, id AS key, created_at AS at, json_extract(source, '$.call') AS call, json_extract(source, '$.conversation') AS conversation,
                CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.client') END AS client
           FROM memories WHERE CASE WHEN json_valid(source) THEN json_extract(source, '$.session') END IS NOT NULL
         UNION ALL
         SELECT 'event', seq, recorded_at, json_extract(detail, '$.call'), json_extract(detail, '$.conversation'), substr(actor, instr(actor, '@') + 1)
           FROM memory_events WHERE action = 'reinforce' AND json_extract(detail, '$.session') IS NOT NULL`
    ).all();
    const write = {
      memory: db.prepare("UPDATE memories SET source = json_set(source, '$.conversation', ?) WHERE id = ?"),
      event: db.prepare("UPDATE memory_events SET detail = json_set(detail, '$.conversation', ?) WHERE seq = ?")
    };
    let placed = 0;
    for (const r of rows) {
      const conversation = r.call ? this.witnessed.get(r.call)?.session : !r.conversation && /^claude/i.test(r.client ?? "") ? this.reportingAt(Date.parse(r.at)) : null;
      if (!conversation || conversation === r.conversation) continue;
      write[r.kind].run(conversation, r.key);
      placed++;
    }
    if (placed) await settleKnowledge(this.root);
  }
  /** The conversation that was reporting at this moment. Null when none was, or more than one. */
  reportingAt(at) {
    const then = /* @__PURE__ */ new Set();
    for (const w of this.witnessed.values()) if (w.startedAt - SLACK_MS <= at && at <= w.endedAt + SLACK_MS) then.add(w.session);
    return then.size === 1 ? [...then][0] : null;
  }
  /** Whether the log of this agent is read here, so what it reports can be placed in its conversation. */
  places(session) {
    return this.state === "watching" && session.via === "local" && /^claude/i.test(session.client ?? "");
  }
  /** The conversation behind a connection, from its earlier calls: a log shows a call only when it is over. */
  async conversationOf(session) {
    if (!this.places(session)) return null;
    await this.poll();
    return this.behind(session.id).conversation;
  }
  // ---------------------------------------------------------------- projects
  /**
   * The project a folder belongs to: its git remote, so every checkout and
   * worktree is one project, else a folder this brain knows, else its own root.
   */
  keyOf(folder) {
    const known = this.folders.get(folder);
    if (known) return known;
    let key = null;
    if (folder.startsWith("/") || /^[A-Za-z]:/.test(folder)) {
      const url = existsSync8(folder) ? readGitRemote(folder) : null;
      const remote = url ? normalizeGitRemote(url) : null;
      if (remote) key = `git:${remote}`;
      for (let d = folder; !key && dirname4(d) !== d; d = dirname4(d)) {
        if (getProject(this.root.connection(), `path:${d}`)) key = `path:${d}`;
        else if (existsSync8(join8(d, ".git"))) key = `folder:${d}`;
      }
    }
    key ??= `folder:${folder || "unknown"}`;
    this.folders.set(folder, key);
    return key;
  }
  projectOf(key) {
    const p = key.startsWith("folder:") ? null : getProject(this.root.connection(), key);
    return p ? { id: p.id, name: p.name } : null;
  }
  // ------------------------------------------------------ lessons as memories
  isForgotten(lessonId) {
    const l = this.learner.lesson(lessonId);
    return !!l && this.forgotten.some((f) => overlap(l.evidence, f) >= 0.5);
  }
  /** After a start: which memory says which lesson. Lessons get new ids, what they came from stays. */
  findLinks() {
    const memories = this.lessonMemories();
    for (const l of this.learner.lessons()) this.findLink(l, memories);
  }
  /** Every memory that says what the brain learned, also archived ones, active ones first. */
  lessonMemories() {
    const rows = this.root.connection().prepare(`SELECT id, metadata FROM memories WHERE metadata LIKE '%"learnedBy":"brain"%' ORDER BY status, updated_at DESC`).all();
    return [...rows.map((r) => ({ memoryId: r.id, isReported: false, evidence: evidenceIn(r.metadata) })), ...this.reported.map((r) => ({ ...r, isReported: true }))];
  }
  findLink(l, memories) {
    const taken = new Set([...this.links.values()].map((x) => x.memoryId));
    const best = memories.filter((m) => !taken.has(m.memoryId)).map((m) => ({ m, share: overlap(m.evidence, new Set(l.evidence)) })).sort((a, b) => b.share - a.share)[0];
    if (!best || best.share < 0.5) return void 0;
    const link = { memoryId: best.m.memoryId, isReported: best.m.isReported, saved: "" };
    this.links.set(l.id, link);
    return link;
  }
  /**
   * After a start: archive memories the brain made and would not make again. It
   * goes through what happened anew each time, so a better reading of the same
   * failures can leave a memory without a lesson. One whose failures are too
   * old to still be kept stays, and so does one somebody stood up for.
   */
  retire() {
    const db = this.root.connection();
    const linked2 = new Set([...this.links.values()].map((x) => x.memoryId));
    const rows = db.prepare(`SELECT id, metadata FROM memories WHERE status = 'active' AND metadata LIKE '%"learnedBy":"brain"%'`).all();
    for (const r of rows) {
      const evidence = evidenceIn(r.metadata);
      if (linked2.has(r.id) || !evidence.length || !evidence.every((id) => this.known.has(id))) continue;
      this.withdraw(r.id, "Going through the same failures again, the brain no longer draws this lesson from them.");
    }
  }
  /** Archive a memory the brain made and no longer stands behind, unless somebody else does. */
  withdraw(memoryId, reason) {
    if (readAnyMemory(this.root, memoryId)?.status !== "active") return;
    const others = this.root.connection().prepare("SELECT 1 FROM memory_events WHERE memory_id = ? AND action IN ('restore', 'reinforce', 'update') AND actor NOT IN (?, 'system') LIMIT 1");
    if (!others.get(memoryId, ACTOR)) archiveMemory(this.root, memoryId, reason, ACTOR);
  }
  /** Let go of lessons somebody archived, deleted or corrected, and of those that are gone. Returns the memories those had. */
  letGo() {
    const left = [];
    for (const [id, link] of this.links) {
      const lesson = this.learner.lesson(id);
      if (this.wasRejected(link.memoryId)) {
        this.links.delete(id);
        if (lesson) this.neverAgain(lesson);
      } else if (!lesson) {
        this.links.delete(id);
        if (!link.isReported) left.push(link.memoryId);
      }
    }
    return left;
  }
  neverAgain(lesson) {
    this.forgotten.push(new Set(lesson.evidence));
    this.journal.append([{ t: "forget", at: this.now(), evidence: lesson.evidence }]);
  }
  /**
   * Somebody does not want this lesson. The brain never comes back with it, and
   * the memory it made is archived. Ids change when the service restarts, so
   * the text has to match too.
   */
  forget(lessonId, text) {
    return this.inTurn(async () => {
      const lesson = this.learner.lesson(lessonId);
      if (!lesson || lesson.text.replace(COUNTS, "") !== text || this.isForgotten(lessonId)) return false;
      const link = this.links.get(lessonId);
      this.links.delete(lessonId);
      this.neverAgain(lesson);
      if (link && !link.isReported && readAnyMemory(this.root, link.memoryId)?.status === "active") archiveMemory(this.root, link.memoryId, "You told the brain to forget this lesson.");
      return true;
    });
  }
  /** Bring the memories in line with what the brain believes now. */
  async save() {
    const db = this.root.connection();
    const left = this.letGo();
    let memories;
    const lessons = this.learner.lessons();
    const ids = new Set(lessons.map((l) => l.id));
    for (const l of lessons) {
      if (this.isForgotten(l.id)) continue;
      if (l.stage === "tentative") {
        const unsure = this.links.get(l.id);
        if (unsure && !unsure.isReported) this.withdraw(unsure.memoryId, "The brain is no longer sure when this happens. It comes back when that is clear.");
        continue;
      }
      const link = this.links.get(l.id) ?? this.inherit(l, ids) ?? this.findLink(l, memories ??= this.lessonMemories());
      if (link && !link.saved && this.wasRejected(link.memoryId)) {
        this.links.delete(l.id);
        this.neverAgain(l);
        continue;
      }
      const text = l.text.replace(COUNTS, "");
      const isBare = l.trigger === null && l.subject !== null && l.fix.kind === "unknown" && l.why === null;
      const saved = `${isBare ? "bare" : l.stage} ${l.project} ${l.evidence.length} ${l.right} ${l.wrong} ${text}`;
      if (link?.saved === saved) continue;
      if (link) {
        const before2 = readAnyMemory(this.root, link.memoryId);
        link.saved = saved;
        if (link.isReported) continue;
        const isGlobal = l.project === null;
        if (isGlobal === (before2.scope === "global")) {
          if (!isBare) await this.update(l, text, before2);
          else if (before2.status === "active" && this.lastSwitch(before2.id)?.action !== "restore") archiveMemory(this.root, before2.id, "It says what is missing but not where to find it. check_action still warns about it.", ACTOR);
          continue;
        }
        archiveMemory(this.root, before2.id, isGlobal ? "It turned out to hold in other projects too." : "It turned out to hold in one project only.", ACTOR);
        this.links.delete(l.id);
      }
      if (l.stage !== "confirmed" || isBare) continue;
      const home = l.project === null ? null : this.projectOf(l.project);
      if (l.project !== null && !home) continue;
      const before = db.prepare("SELECT MAX(rowid) AS n FROM memories").get().n ?? 0;
      const m = await storeMemory(
        home ? this.root.forProject(home.id) : this.root,
        {
          content: text,
          type: "lesson_learned",
          scope: home ? "project" : "global",
          category: "learned",
          tags: ["learned", programIn(text)].filter(Boolean),
          confidence: belief2(l),
          source: home ? { project: home.id } : {},
          metadata: this.numbers(l)
        },
        `noticed in ${l.sessions} sessions`,
        ACTOR
      );
      const isNew = db.prepare("SELECT rowid AS n FROM memories WHERE id = ?").get(m.id).n > before;
      const isOwn = isNew || m.metadata.learnedBy === ACTOR;
      if ([...this.links.values()].some((x) => x.memoryId === m.id)) continue;
      this.links.set(l.id, { memoryId: m.id, isReported: !isOwn, saved });
      if (!isOwn) this.journal.append([{ t: "known", at: this.now(), evidence: l.evidence, memoryId: m.id }]);
      if (isNew) await this.root.insertBrainEvents([{ kind: "encode.stored", payload: { memoryId: m.id, type: "lesson_learned", tool: programIn(text) }, emittedAt: new Date(this.now()).toISOString() }]);
    }
    const linked2 = new Set([...this.links.values()].map((x) => x.memoryId));
    for (const id of left) if (!linked2.has(id)) this.withdraw(id, "It no longer holds, by what happened since.");
  }
  /** The same mistake got a better wording: the memory goes with it. */
  inherit(l, current) {
    for (const [id, link] of this.links) {
      if (current.has(id) || overlap(this.learner.lesson(id).evidence, new Set(l.evidence)) < 0.6) continue;
      this.links.delete(id);
      this.links.set(l.id, link);
      return link;
    }
    return void 0;
  }
  async update(l, text, before) {
    if (l.stage === "quiet") {
      if (before.status === "active") archiveMemory(this.root, before.id, `Its warnings were wrong ${l.wrong} times. It comes back when it proves right again.`, ACTOR);
      return;
    }
    const hadLess = evidenceCount(before.metadata) < l.evidence.length;
    if (before.status !== "active") {
      if (!hadLess && this.lastSwitch(before.id)?.actor !== ACTOR) return;
      restoreMemory(this.root, before.id, hadLess ? "It happened again." : "It proved right again.", ACTOR);
    }
    if (!hadLess && before.metadata.seenIn && before.content === text && before.metadata.right === l.right && before.metadata.wrong === l.wrong) return;
    const m = await this.root.update(before.id, { content: text, metadata: this.numbers(l), confidence: belief2(l), reinforce: hadLess });
    if (hadLess || before.content !== text) {
      recordEvent(this.root.connection(), m.id, before.content === text ? "reinforce" : "update", `happened ${l.evidence.length} times in ${l.sessions} sessions`, before.content === text ? {} : { before: before.content, after: m.content }, ACTOR);
      await this.root.insertBrainEvents([{ kind: "encode.reinforced", payload: { memoryId: m.id }, emittedAt: new Date(this.now()).toISOString() }]);
    }
  }
  /** What a lesson rests on, kept with its memory. `seenIn` are the sessions that made the mistake, so knowledge made from it knows its witnesses. */
  numbers(l) {
    const seenIn = [...new Set(l.evidence.flatMap((id) => this.traces.get(id)?.session ?? []))].slice(-40);
    return { learnedBy: ACTOR, learnedFrom: l.evidence.slice(-40), seenIn, times: l.evidence.length, sessions: l.sessions, right: l.right, wrong: l.wrong };
  }
  /** Whether somebody archived, deleted or corrected this memory. Fading or merging is not somebody. */
  wasRejected(memoryId) {
    const db = this.root.connection();
    const row = db.prepare("SELECT status FROM memories WHERE id = ?").get(memoryId);
    if (!row) return true;
    if (row.status !== "active") {
      const last = this.lastSwitch(memoryId);
      return last?.action === "archive" && last.actor !== ACTOR && last.actor !== "system";
    }
    return !!db.prepare("SELECT 1 FROM relationships r JOIN memories m ON m.id = r.source_id AND m.status = 'active' WHERE r.type = 'contradicts' AND r.target_id = ? LIMIT 1").get(memoryId);
  }
  lastSwitch(memoryId) {
    return this.root.connection().prepare("SELECT action, actor FROM memory_events WHERE memory_id = ? AND action IN ('archive', 'restore') ORDER BY seq DESC LIMIT 1").get(memoryId);
  }
  // ------------------------------------------------------- talking to agents
  /** What experience says about an action an agent asks about, and the memory that holds each lesson. */
  async check(session, action) {
    if (this.state !== "watching") return [];
    const key = session.folder ? this.keyOf(session.folder) : session.projectId && this.keyFor(session.projectId);
    const warnings = this.learner.check({ id: "check", tool: action.tool, command: action.command, filePath: action.filePath, folder: session.folder ?? null, session: `check:${session.id}`, project: key || "unknown", startedAt: this.now() }).filter((w) => !this.isForgotten(w.lessonId));
    if (!warnings.length) return [];
    this.live.told += warnings.length;
    await this.root.insertBrainEvents(
      warnings.map((w) => ({ kind: "reflex.fire", payload: { memoryId: this.links.get(w.lessonId)?.memoryId, tool: programOf(action), note: w.text, action: "warn" }, emittedAt: new Date(this.now()).toISOString(), sessionId: session.id }))
    );
    return warnings.map((w) => ({ text: w.text, memoryId: this.links.get(w.lessonId)?.memoryId }));
  }
  keyFor(projectId) {
    for (const key of this.projects.keys()) if (this.projectOf(key)?.id === projectId) return key;
    return null;
  }
  /**
   * A question for the agent that is calling a tool right now, about a failure
   * in its own conversation. Null when there is none or it is not clear which
   * conversation is calling.
   *
   * `callId` is the id Claude Code gives the call. Its log shows that id only
   * after the call, so a connection is placed by its earlier calls. Someone who
   * asks for the context is just starting, so has nothing to explain.
   */
  async question(session, tool, callId) {
    if (!this.places(session)) return null;
    await this.poll();
    const thread = this.whoCalls(session.id, callId);
    this.calls.all++;
    if (thread) this.calls.placed++;
    const q2 = thread && tool !== "get_context" && this.learner.ask(thread, this.now());
    if (!q2) return null;
    this.questions.set(q2.id, session.id);
    await this.root.insertBrainEvents([{ kind: "learn.asked", payload: { note: oneLine(q2.error, 160) }, emittedAt: new Date(this.now()).toISOString(), sessionId: session.id }]);
    return [
      "---",
      "A question from RealMemory's brain. Answer it only if you know; it takes one call and helps the next agent.",
      q2.text,
      `To answer, call report with kind "lesson", content = the why in one sentence, and explains = { question: "${q2.id}", command, has, without, here, fix, example } or { question: "${q2.id}", oneOff: true }.`
    ].join("\n");
  }
  /** The one that acts behind a connection. Null while more than one does: a subagent shares the connection. */
  whoCalls(connection, callId) {
    const known = this.behind(connection);
    if (callId) known.waiting = [...known.waiting, callId].slice(-20);
    const [last, other] = [...this.active.get(known.conversation ?? "") ?? []].sort(([, a], [, b]) => b - a);
    return last && !(other && last[1] - other[1] < TOGETHER_MS) ? last[0] : null;
  }
  /** What is known of a connection, with the calls its log shows by now. */
  behind(connection) {
    const known = this.connections.get(connection) ?? { conversation: null, waiting: [] };
    this.connections.set(connection, known);
    if (this.connections.size > 200) this.connections.delete(this.connections.keys().next().value);
    known.waiting = known.waiting.filter((id) => {
      const caller = this.reader.caller(id);
      if (caller) known.conversation = caller.conversation;
      return !caller;
    });
    return known;
  }
  noteActive(a) {
    const threads = this.active.get(a.session) ?? /* @__PURE__ */ new Map();
    this.active.delete(a.session);
    this.active.set(a.session, threads.set(a.thread ?? a.session, a.endedAt));
    if (this.active.size > 200) this.active.delete(this.active.keys().next().value);
  }
  /** An agent's answer. Returns what to tell it. */
  answer(session, questionId, explanation) {
    return this.inTurn(async () => {
      if (this.questions.get(questionId) !== session.id) return "That question is closed. Nothing was saved. If it is worth knowing, report it as a lesson.";
      const kept = this.learner.keep(questionId, masked(explanation));
      const reply = this.learner.explain(questionId, masked(explanation), this.now());
      if (!reply.accepted) return `Not taken: ${reply.reason}${reply.again ? " Try once more if you can." : ""}`;
      this.questions.delete(questionId);
      this.answered++;
      if (kept) this.journal.append([{ t: "answer", at: this.now(), answer: kept }]);
      if (!reply.lessonId) return "Thanks. It will not ask about this again soon.";
      this.noteConfirmed(this.now(), [reply.lessonId]);
      await this.save();
      const l = this.learner.lesson(reply.lessonId);
      const memory = this.links.get(reply.lessonId)?.memoryId;
      return `Thanks. The next agent gets this warning${memory ? ` [${memory}]` : ""}: ${l?.text ?? ""}`;
    });
  }
  // --------------------------------------------------------------- the app
  status() {
    const iso = (t) => t === null ? null : new Date(t).toISOString();
    const lessons = this.learner.lessons().filter((l) => l.stage !== "tentative" && !this.isForgotten(l.id)).map((l) => {
      const seen = l.evidence.map((id) => this.traces.get(id)).filter((t) => !!t);
      return {
        id: l.id,
        stage: l.stage,
        text: l.text.replace(COUNTS, ""),
        project: l.project === null ? null : this.projectOf(l.project) ?? { id: null, name: this.projects.get(l.project) ?? "" },
        times: l.evidence.length,
        sessions: l.sessions,
        right: l.right,
        wrong: l.wrong,
        explained: l.why !== null,
        memoryId: this.links.get(l.id)?.memoryId ?? null,
        lastSeen: iso(seen.length ? Math.max(...seen.map((t) => t.at)) : null),
        evidence: seen.slice(-5).reverse().map((t) => ({ at: iso(t.at), project: this.projectOf(t.project)?.name ?? this.projects.get(t.project) ?? "", command: t.command, error: t.error }))
      };
    });
    return {
      state: this.state,
      progress: this.progress,
      error: this.error,
      source: this.logs.dir,
      actionsKept: this.known.size,
      sessions: this.sessions.size,
      live: { since: iso(this.liveSince), ...this.live },
      questions: { asked: this.questions.size + this.answered, answered: this.answered },
      calls: { ...this.calls },
      lessons
    };
  }
};
function pacer() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise((r) => setImmediate(r));
    since = performance.now();
  };
}
function keysFor(folders, keyOf) {
  const out = new Map(folders.map((f) => [f, keyOf(f)]));
  const near = /* @__PURE__ */ new Map();
  for (const [f, key] of out) if (key.startsWith("git:")) (near.get(dirname4(f)) ?? near.set(dirname4(f), /* @__PURE__ */ new Set()).get(dirname4(f))).add(key);
  for (const f of folders) {
    if (out.get(f).startsWith("git:") || existsSync8(f)) continue;
    for (let d = f; dirname4(d) !== d && !existsSync8(d); d = dirname4(d)) {
      const keys = near.get(dirname4(d));
      if (keys?.size === 1) out.set(f, [...keys][0]);
    }
  }
  return out;
}
var oneLine = (s, max) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}\u2026` : t;
};
var firstError = (output) => oneLine(output.split("\n").find((l) => /error|fail|not found|no such|denied|invalid|unknown|cannot|can't/i.test(l)) ?? output, 240);
var nameOf = (key) => key.split(/[:/\\]/).filter(Boolean).pop() ?? key;
var programOf = (a) => a.command ? /^(?:\w+=\S*\s+)*([\w./-]+)/.exec(a.command.trim())?.[1]?.split("/").pop() ?? a.tool : a.tool;
var programIn = (text) => /^`([\w.-]+)/.exec(text)?.[1] ?? "";
var overlap = (a, b) => a.filter((x) => b.has(x)).length / Math.max(1, Math.min(a.length, b.size));
var evidenceCount = (metadata) => Number(metadata.times ?? 0);
function evidenceIn(metadata) {
  try {
    const m = JSON.parse(metadata);
    return Array.isArray(m.learnedFrom) ? m.learnedFrom.map(String) : [];
  } catch {
    return [];
  }
}
var belief2 = (l) => Number((Math.min(0.9, 0.5 + 0.05 * l.sessions) * ((l.right + 2) / (l.right + l.wrong + 2))).toFixed(2));
function masked(e) {
  const { oneOff, command, has, without, here, why, fix, example } = e;
  const mask = (v) => v === void 0 ? void 0 : redactLog(v.slice(0, 1e3));
  return { oneOff, command: mask(command), has: has?.map((v) => mask(v)), without: without?.map((v) => mask(v)), here: typeof here === "string" ? mask(here) : here, why: mask(why), fix: mask(fix), example: mask(example) };
}

// src/service/maintenance.ts
var MAINTENANCE_META_KEY = "service:maintenance:last";
async function runMaintenance(root, opts = {}) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const errors = [];
  let embedded = 0;
  let decayed = false;
  let duplicatesMerged = 0;
  let rulesFormed = 0;
  let telemetryTrimmed = 0;
  try {
    embedded = await root.embedMissing();
  } catch (e) {
    errors.push(`embeddings: ${e instanceof Error ? e.message : String(e)}`);
  }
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
    try {
      rulesFormed = await formRules(root, projects.map((p) => p.id), { useModel: opts.useModel === true });
    } catch (e) {
      errors.push(`forming rules: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    await settleKnowledge(root);
  } catch (e) {
    errors.push(`rules: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    telemetryTrimmed = await root.capBrainEvents(root.settings.brain?.eventRetention ?? 5e4);
  } catch (e) {
    errors.push(`telemetry: ${e instanceof Error ? e.message : String(e)}`);
  }
  const report = {
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    embedded,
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
function scheduleFirstMaintenance(root, enabled, { useModel = () => false, delayMs = 3e4 } = {}) {
  const timer = setTimeout(() => {
    void (enabled() ? runMaintenance(root, { useModel: useModel() }) : root.embedMissing()).catch(() => void 0);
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
import { existsSync as existsSync9, readFileSync as readFileSync5, readdirSync as readdirSync2, statSync, writeFileSync as writeFileSync6, mkdirSync as mkdirSync4, copyFileSync } from "fs";
import { basename, extname, join as join9, relative, resolve as resolve2 } from "path";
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
      entries = readdirSync2(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (files.length >= MAX_WALK) {
        truncated = true;
        break;
      }
      const full = join9(dir, e.name);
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
    const buf = readFileSync5(path);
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
  const manifests = MANIFESTS.filter((m) => existsSync9(join9(root, m)));
  const readme = files.find((f) => /^readme(\.(md|mdx|markdown|txt|rst))?$/i.test(f)) ?? null;
  const docs = files.filter((f) => DOC_EXT.has(extname(f).toLowerCase()) && f !== readme && !INSTRUCTION_FILES.includes(f) && !/^(changelog|license|code_of_conduct)/i.test(basename(f))).slice(0, 400);
  const instructionFiles = [...INSTRUCTION_FILES, ...files.filter((f) => f.startsWith(".cursor/rules/"))].filter((f, i, a) => a.indexOf(f) === i && existsSync9(join9(root, f))).map((f) => {
    const text = readText(join9(root, f)) ?? "";
    return { path: f, bytes: Buffer.byteLength(text), hasManagedBlock: text.includes(BLOCK_BEGIN) };
  });
  const mdCount = files.filter((f) => DOC_EXT.has(extname(f).toLowerCase())).length;
  const suggestedKind = manifests.length > 0 || existsSync9(join9(root, ".git")) ? mdCount > files.length * 0.7 && manifests.length === 0 ? "knowledge-base" : "codebase" : mdCount > files.length * 0.5 ? "knowledge-base" : "directory";
  let suggestedPurpose = "";
  try {
    const pkg = JSON.parse(readFileSync5(join9(root, "package.json"), "utf8"));
    if (pkg.description) suggestedPurpose = pkg.description;
  } catch {
  }
  if (!suggestedPurpose && readme) suggestedPurpose = firstParagraph(readText(join9(root, readme)) ?? "");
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
  const pkgText = readText(join9(root, "package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText);
      const pm = existsSync9(join9(root, "pnpm-lock.yaml")) ? "pnpm" : existsSync9(join9(root, "yarn.lock")) ? "yarn" : existsSync9(join9(root, "bun.lockb")) || existsSync9(join9(root, "bun.lock")) ? "bun" : "npm";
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
  const py = readText(join9(root, "pyproject.toml"));
  if (py) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(py)?.[1];
    const tools = ["pytest", "ruff", "black", "mypy", "poetry", "hatch", "uv", "django", "fastapi", "flask"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(py));
    out.push({ type: "codebase_fact", category: "stack", content: `Python project${name ? ` "${name}"` : ""} (pyproject.toml)${tools.length ? ` using ${tools.join(", ")}` : ""}.`, ref: "pyproject.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  }
  const cargo = readText(join9(root, "Cargo.toml"));
  if (cargo) out.push({ type: "codebase_fact", category: "stack", content: `Rust crate "${/^name\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? basename(root)}" (Cargo.toml). Build with \`cargo build\`, test with \`cargo test\`.`, ref: "Cargo.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  const gomod = readText(join9(root, "go.mod"));
  if (gomod) out.push({ type: "codebase_fact", category: "stack", content: `Go module ${/^module\s+(\S+)/m.exec(gomod)?.[1] ?? ""} (go.mod). Test with \`go test ./...\`.`, ref: "go.mod", tags: ["stack", "onboarding"], confidence: 0.7 });
  const make = readText(join9(root, "Makefile"));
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
    const text = readText(join9(root, f.path));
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
    const text = readText(join9(root, scan.readme)) ?? "";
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
      const text = readText(join9(root, d));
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
${(readText(join9(root, scan.readme)) ?? "").slice(0, 7e3)}`);
  const pkg = readText(join9(root, "package.json"));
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
  const { getProfile: getProfile2 } = await import("./projects-Q4JNVFFR.js");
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
    const path = join9(dir, name);
    const current = existsSync9(path) ? readFileSync5(path, "utf8") : null;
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
    const path = join9(dir, f.name);
    if (existsSync9(path)) {
      const old = readFileSync5(path, "utf8");
      if (old === f.content) continue;
      const bdir = join9(realmemoryHome(), "backups", project.id);
      mkdirSync4(bdir, { recursive: true });
      const b = join9(bdir, `${f.name}.${stamp}`);
      copyFileSync(path, b);
      backups.push(b);
    }
    writeFileSync6(path, f.content);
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
  const learning = new LearningService(root);
  const mcp = new McpHttpService(root, { inhibition, learning, unplugged: () => settings.unpluggedAgents });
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
      srv = settings.remote.tlsCert && settings.remote.tlsKey ? createHttpsServer({ cert: readFileSync6(settings.remote.tlsCert), key: readFileSync6(settings.remote.tlsKey) }, handler) : createHttpServer(handler);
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
    maintenanceTimer = setInterval(() => void runMaintenance(root, { useModel: settings.maintenance.useModel }).catch(() => void 0), settings.maintenance.intervalHours * 36e5);
    maintenanceTimer.unref();
  };
  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.error("[realmemory] service stopping");
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    await Promise.race([learning.stop(), new Promise((r) => setTimeout(r, 2e3))]).catch(() => void 0);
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
        files: { home: dirname5(paths.settings()), settings: paths.settings(), log: paths.log(), bin: binPath() },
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
    if (pathname === "/api/service/learning") {
      sendJson2(res, 200, { enabled: settings.learning.readSessionLogs, ...learning.status() });
      return true;
    }
    if (pathname === "/api/service/sessions") {
      sendJson2(res, 200, { sessions: db.prepare("SELECT * FROM agent_sessions ORDER BY last_seen_at DESC LIMIT 50").all(), open: mcp.openSessions });
      return true;
    }
    if (pathname === "/api/service/agents") {
      sendJson2(res, 200, { agents: listAgents(db, mcp.openByAgent(), settings.unpluggedAgents) });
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
      const p = resolve3(url.searchParams.get("path") || homedir5());
      try {
        const entries = readdirSync3(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name).sort((a, b) => a.localeCompare(b)).slice(0, 500);
        const markers = { git: existsSync10(join10(p, ".git")), realmemory: existsSync10(join10(p, ".realmemory", "project.json")) };
        sendJson2(res, 200, { path: p, parent: dirname5(p) === p ? null : dirname5(p), entries, markers });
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
        if (!await learning.forget(str(b.id), str(b.text))) throw new Error("This lesson changed or is gone. Look at the list again.");
        return { forgotten: true };
      case "service-maintenance-run":
        return runMaintenance(root, { useModel: settings.maintenance.useModel });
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
  scheduleFirstMaintenance(root, () => settings.maintenance.enabled, { useModel: () => settings.maintenance.useModel });
  if (settings.learning.readSessionLogs) learning.start();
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
  if (!existsSync11(file)) return "(no log yet)";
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
