import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { homedir, hostname } from "node:os";
import { randomBytes } from "node:crypto";
import { ensureHome, paths } from "./paths";
import { loadConfig } from "../config";
import type { MemoryStoreConfig, SummaryProviderConfig } from "../types";

/** A model provider RealMemory can call for ingestion and memory processing. */
export type ProviderKind = "none" | "anthropic" | "openai" | "openrouter" | "openai-compatible";

/** The processing model: used for onboarding summaries, consolidation help and evaluations. */
export interface ProcessingSettings {
  provider: ProviderKind;
  model: string;
  apiUrl?: string;
  apiKey?: string;
}

/** How memories are embedded for semantic recall. */
export interface EmbeddingSettings {
  /** local = bundled ONNX model, remote = OpenAI-compatible /embeddings, off = keyword only. */
  mode: "local" | "remote" | "off";
  model: string;
  apiUrl?: string;
  apiKey?: string;
}

/** The second listener that lets agents on other machines reach this brain. */
export interface RemoteSettings {
  enabled: boolean;
  host: string;
  port: number;
  /** The address other machines use, e.g. http://my-box.tailnet:9334 (shown in connection settings). */
  publicUrl?: string;
  tlsCert?: string;
  tlsKey?: string;
}

/** Everything the RealMemory service owns, saved to `settings.json` (mode 0600). */
export interface ServiceSettings {
  version: 1;
  brainId: string;
  brainName: string;
  storagePath: string;
  port: number;
  remote: RemoteSettings;
  embedding: EmbeddingSettings;
  processing: ProcessingSettings;
  /** `useModel`: background work may ask the processing model, which sends it memory text and can cost money. Off until someone switches it on. */
  maintenance: { enabled: boolean; intervalHours: number; useModel: boolean };
  /** Learn from the session logs agent tools keep on this machine. Off until the user turns it on. */
  learning: { readSessionLogs: boolean };
  /** Agent programs the user unplugged (see `agentKey`). They stay connected but get no memories and save none. */
  unpluggedAgents: string[];
  /** When true, `realmemory mcp` (the stdio bridge) starts the service if it is not running. */
  bridgeAutoStart: boolean;
  /** Where the settings were first imported from, if anywhere. */
  importedFrom?: string;
}

const DEFAULT_PORT = 9333;
const DEFAULT_REMOTE_PORT = 9334;

/** Default endpoints for the hosted providers. */
export const PROVIDER_URLS: Record<Exclude<ProviderKind, "none" | "openai-compatible">, string> = {
  anthropic: "https://api.anthropic.com/v1/messages",
  openai: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

function legacyGlobalPath(): string {
  return join(homedir(), ".config", "opencode", "realmemory.json");
}

/**
 * Build first-run settings. Values already set for the OpenCode plugin
 * (`~/.config/opencode/realmemory.json`) are imported so the service opens the
 * same store with the same models, and existing memories stay where they are.
 */
export function defaultSettings(): ServiceSettings {
  const legacy = loadConfig(join(homedir(), ".realmemory-none"));
  const imported = existsSync(legacyGlobalPath());
  const sp = legacy.summaryProvider;
  const provider: ProviderKind = !sp
    ? "none"
    : sp.provider === "anthropic"
      ? "anthropic"
      : sp.provider === "openrouter"
        ? "openrouter"
        : sp.apiUrl
          ? "openai-compatible"
          : "openai";
  const embedModel = legacy.embeddingModel;
  return {
    version: 1,
    brainId: `brn_${randomBytes(6).toString("hex")}`,
    brainName: `${hostname().split(".")[0] || "local"} brain`,
    storagePath: legacy.storagePath ?? "~/.opencode/realmemory/data.db",
    port: DEFAULT_PORT,
    remote: { enabled: false, host: "0.0.0.0", port: DEFAULT_REMOTE_PORT },
    embedding:
      embedModel === null || embedModel === ""
        ? { mode: "off", model: "Xenova/all-MiniLM-L6-v2" }
        : legacy.embeddingApiUrl && legacy.embeddingApiKey
          ? { mode: "remote", model: embedModel ?? "text-embedding-3-small", apiUrl: legacy.embeddingApiUrl, apiKey: legacy.embeddingApiKey }
          : { mode: "local", model: embedModel ?? "Xenova/all-MiniLM-L6-v2" },
    processing: sp ? { provider, model: sp.model, apiUrl: sp.apiUrl, apiKey: sp.apiKey } : { provider: "none", model: "" },
    maintenance: { enabled: true, intervalHours: legacy.compactingIntervalHours ?? 4, useModel: false },
    learning: { readSessionLogs: false },
    unpluggedAgents: [],
    bridgeAutoStart: true,
    importedFrom: imported ? legacyGlobalPath() : undefined,
  };
}

/** Read settings from disk, or build (but do not write) first-run defaults. */
export function loadSettings(): ServiceSettings {
  const p = paths.settings();
  const base = defaultSettings();
  if (!existsSync(p)) return base;
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<ServiceSettings>;
    return {
      ...base,
      ...raw,
      remote: { ...base.remote, ...(raw.remote ?? {}) },
      embedding: { ...base.embedding, ...(raw.embedding ?? {}) },
      processing: { ...base.processing, ...(raw.processing ?? {}) },
      maintenance: { ...base.maintenance, ...(raw.maintenance ?? {}) },
      learning: { ...base.learning, ...(raw.learning ?? {}) },
      unpluggedAgents: Array.isArray(raw.unpluggedAgents) ? raw.unpluggedAgents.map(String) : [],
      version: 1,
    };
  } catch {
    return base;
  }
}

/** Write settings atomically with mode 0600 (they can hold API keys). */
export function saveSettings(s: ServiceSettings): void {
  ensureHome();
  const p = paths.settings();
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, p);
  try {
    chmodSync(p, 0o600);
  } catch {
    // Windows ignores POSIX modes.
  }
}

/** Load settings and write them on first run so the import is visible and stable. */
export function loadOrInitSettings(): ServiceSettings {
  const s = loadSettings();
  // Always write back: fills in any field a hand-edited file left out (the
  // brain id must not change between runs).
  saveSettings(s);
  return s;
}

/** The processing model as the summarizer/evaluator config shape, or undefined when none is usable. */
export function processingProvider(s: ServiceSettings): SummaryProviderConfig | undefined {
  const p = s.processing;
  if (p.provider === "none" || !p.model) return undefined;
  if (p.provider === "openai-compatible") {
    if (!p.apiUrl) return undefined;
    return { provider: "openai", model: p.model, apiUrl: p.apiUrl, apiKey: p.apiKey };
  }
  if (!p.apiKey) return undefined;
  return { provider: p.provider === "anthropic" ? "anthropic" : "openai", model: p.model, apiUrl: p.apiUrl || PROVIDER_URLS[p.provider], apiKey: p.apiKey };
}

/**
 * The MemoryStore config the service runs with: the legacy global file for
 * the brain tuning knobs, then RealMemory's own settings for storage and
 * models. The UI side channel is off because the service serves the UI.
 */
export function storeConfigFrom(s: ServiceSettings): MemoryStoreConfig {
  const legacy = loadConfig(join(homedir(), ".realmemory-none"));
  const cfg: MemoryStoreConfig = {
    ...legacy,
    storagePath: s.storagePath,
    autoStartBrowser: false,
    browseAllProjects: true,
    summaryProvider: processingProvider(s),
  };
  if (s.embedding.mode === "off") {
    cfg.embeddingModel = null;
    cfg.embeddingApiUrl = undefined;
    cfg.embeddingApiKey = undefined;
  } else if (s.embedding.mode === "remote") {
    cfg.embeddingModel = s.embedding.model;
    cfg.embeddingApiUrl = s.embedding.apiUrl;
    cfg.embeddingApiKey = s.embedding.apiKey;
  } else {
    cfg.embeddingModel = s.embedding.model || "Xenova/all-MiniLM-L6-v2";
    cfg.embeddingApiUrl = undefined;
    cfg.embeddingApiKey = undefined;
  }
  return cfg;
}

function hint(key?: string): string | null {
  if (!key) return null;
  return key.length <= 8 ? "set" : `…${key.slice(-4)}`;
}

/** Settings safe to send to the browser: API keys replaced by "is set" hints. */
export function publicSettings(s: ServiceSettings): Record<string, unknown> {
  const { apiKey: pk, ...processing } = s.processing;
  const { apiKey: ek, ...embedding } = s.embedding;
  return {
    ...s,
    processing: { ...processing, apiKeySet: !!pk, apiKeyHint: hint(pk) },
    embedding: { ...embedding, apiKeySet: !!ek, apiKeyHint: hint(ek) },
  };
}

const PROVIDERS = new Set<ProviderKind>(["none", "anthropic", "openai", "openrouter", "openai-compatible"]);

function cleanUrl(v: unknown, field: string): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const s = String(v).trim();
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error(`${field} must be a full URL (https://…).`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${field} must use http or https.`);
  return s;
}

/**
 * Apply a settings change from the app. An empty or missing `apiKey` keeps
 * the stored key; `clearApiKey: true` removes it. Returns the new settings.
 */
export function applySettingsPatch(cur: ServiceSettings, patch: Record<string, unknown>): ServiceSettings {
  const next: ServiceSettings = JSON.parse(JSON.stringify(cur)) as ServiceSettings;
  if (typeof patch.brainName === "string" && patch.brainName.trim()) next.brainName = patch.brainName.trim().slice(0, 80);
  if (patch.processing && typeof patch.processing === "object") {
    const p = patch.processing as Record<string, unknown>;
    if (p.provider !== undefined) {
      if (!PROVIDERS.has(p.provider as ProviderKind)) throw new Error("Unknown provider.");
      next.processing.provider = p.provider as ProviderKind;
    }
    if (typeof p.model === "string") next.processing.model = p.model.trim().slice(0, 200);
    if (p.apiUrl !== undefined) next.processing.apiUrl = cleanUrl(p.apiUrl, "API URL");
    if (typeof p.apiKey === "string" && p.apiKey.trim()) next.processing.apiKey = p.apiKey.trim();
    if (p.clearApiKey === true) delete next.processing.apiKey;
    if (next.processing.provider === "openai-compatible" && !next.processing.apiUrl) throw new Error("An OpenAI-compatible provider needs its API URL.");
  }
  if (patch.embedding && typeof patch.embedding === "object") {
    const e = patch.embedding as Record<string, unknown>;
    if (e.mode !== undefined) {
      if (!["local", "remote", "off"].includes(String(e.mode))) throw new Error("Embedding mode must be local, remote or off.");
      next.embedding.mode = e.mode as EmbeddingSettings["mode"];
    }
    if (typeof e.model === "string" && e.model.trim()) next.embedding.model = e.model.trim().slice(0, 200);
    if (e.apiUrl !== undefined) next.embedding.apiUrl = cleanUrl(e.apiUrl, "Embedding API URL");
    if (typeof e.apiKey === "string" && e.apiKey.trim()) next.embedding.apiKey = e.apiKey.trim();
    if (e.clearApiKey === true) delete next.embedding.apiKey;
    if (next.embedding.mode === "remote" && (!next.embedding.apiUrl || !next.embedding.apiKey)) throw new Error("Remote embeddings need an API URL and key.");
  }
  if (patch.remote && typeof patch.remote === "object") {
    const r = patch.remote as Record<string, unknown>;
    if (typeof r.enabled === "boolean") next.remote.enabled = r.enabled;
    if (typeof r.host === "string" && r.host.trim()) next.remote.host = r.host.trim();
    if (r.port !== undefined) {
      const port = Number(r.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Remote port must be 1-65535.");
      next.remote.port = port;
    }
    if (r.publicUrl !== undefined) next.remote.publicUrl = cleanUrl(r.publicUrl, "Public URL");
    if (r.tlsCert !== undefined) next.remote.tlsCert = String(r.tlsCert || "").trim() || undefined;
    if (r.tlsKey !== undefined) next.remote.tlsKey = String(r.tlsKey || "").trim() || undefined;
  }
  if (patch.maintenance && typeof patch.maintenance === "object") {
    const m = patch.maintenance as Record<string, unknown>;
    if (typeof m.enabled === "boolean") next.maintenance.enabled = m.enabled;
    if (typeof m.useModel === "boolean") next.maintenance.useModel = m.useModel;
    if (m.intervalHours !== undefined) {
      const h = Number(m.intervalHours);
      if (!(h > 0 && h <= 168)) throw new Error("Maintenance interval must be between 0 and 168 hours.");
      next.maintenance.intervalHours = h;
    }
  }
  if (patch.learning && typeof patch.learning === "object") {
    const l = patch.learning as Record<string, unknown>;
    if (typeof l.readSessionLogs === "boolean") next.learning.readSessionLogs = l.readSessionLogs;
  }
  if (typeof patch.bridgeAutoStart === "boolean") next.bridgeAutoStart = patch.bridgeAutoStart;
  return next;
}
