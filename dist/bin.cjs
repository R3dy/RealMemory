#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/bin.ts
var bin_exports = {};
__export(bin_exports, {
  parseArgs: () => parseArgs
});
module.exports = __toCommonJS(bin_exports);

// src/mcp-server.ts
var import_server = require("@modelcontextprotocol/sdk/server/index.js");
var import_stdio = require("@modelcontextprotocol/sdk/server/stdio.js");
var import_types = require("@modelcontextprotocol/sdk/types.js");
var import_zod = require("zod");

// src/store.ts
var import_node_fs2 = require("fs");
var import_node_path2 = require("path");
var import_node_os2 = require("os");

// src/errors.ts
var MemoryStoreError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "MemoryStoreError";
  }
};
var MemoryNotFoundError = class extends MemoryStoreError {
  constructor(id) {
    super(`Memory not found: ${id}`);
    this.name = "MemoryNotFoundError";
  }
};
var InvalidTypeError = class extends MemoryStoreError {
  constructor(type) {
    super(`Invalid memory type: ${type}`);
    this.name = "InvalidTypeError";
  }
};
var InvalidConfidenceError = class extends MemoryStoreError {
  constructor(value) {
    super(`Invalid confidence value: ${value}. Must be in [0, 1]`);
    this.name = "InvalidConfidenceError";
  }
};
var DuplicateRelationshipError = class extends MemoryStoreError {
  constructor(sourceId, targetId, type) {
    super(
      `Duplicate relationship: ${sourceId} -> ${targetId} (${type}) already exists`
    );
    this.name = "DuplicateRelationshipError";
  }
};
var SelfRelationshipError = class extends MemoryStoreError {
  constructor(id) {
    super(`Cannot create relationship from a memory to itself: ${id}`);
    this.name = "SelfRelationshipError";
  }
};

// src/db/dialect.ts
async function openDatabase(path) {
  if (typeof Bun !== "undefined") {
    const { Database } = await import("bun:sqlite");
    const db2 = new Database(path);
    return wrapBunDb(db2);
  }
  const BetterSqlite3 = (await import("better-sqlite3")).default;
  const db = new BetterSqlite3(path);
  return wrapBetterSqlite3(db);
}
function wrapBunStatement(stmt) {
  return {
    all(...params) {
      return stmt.all(...params);
    },
    get(...params) {
      return stmt.get(...params);
    },
    run(...params) {
      return stmt.run(...params);
    }
  };
}
function wrapBunDb(db) {
  return {
    prepare(sql) {
      return wrapBunStatement(db.prepare(sql));
    },
    exec(sql) {
      db.exec(sql);
    },
    close() {
      db.close();
    }
  };
}
function wrapBetterSqlite3(db) {
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        all(...params) {
          return stmt.all(...params);
        },
        get(...params) {
          return stmt.get(...params);
        },
        run(...params) {
          const res = stmt.run(...params);
          return {
            changes: res.changes,
            lastInsertRowid: typeof res.lastInsertRowid === "bigint" ? Number(res.lastInsertRowid) : res.lastInsertRowid
          };
        }
      };
    },
    exec(sql) {
      db.exec(sql);
    },
    close() {
      db.close();
    }
  };
}

// src/db/schema.ts
var SCHEMA_V1 = `
-- Schema version tracking
CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Memories table
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  type TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'project',
  tags TEXT NOT NULL DEFAULT '[]',
  weight REAL NOT NULL DEFAULT 0.5,
  confidence REAL NOT NULL DEFAULT 0.5,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  access_count INTEGER NOT NULL DEFAULT 0,
  reinforcement_count INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}',
  embedding BLOB,
  status TEXT NOT NULL DEFAULT 'active',
  project_id TEXT
);

-- Relationships table
CREATE TABLE IF NOT EXISTS relationships (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (source_id) REFERENCES memories(id),
  FOREIGN KEY (target_id) REFERENCES memories(id),
  UNIQUE(source_id, target_id, type)
);

-- FTS5 full-text search on memory content and tags
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content,
  tags,
  content='memories',
  content_rowid='rowid'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES('delete', old.rowid, old.content, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES('delete', old.rowid, old.content, old.tags);
  INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
END;

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(type);
CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope);
CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status);
CREATE INDEX IF NOT EXISTS idx_memories_project ON memories(project_id);
CREATE INDEX IF NOT EXISTS idx_memories_weight ON memories(weight);
CREATE INDEX IF NOT EXISTS idx_relationships_source ON relationships(source_id);
CREATE INDEX IF NOT EXISTS idx_relationships_target ON relationships(target_id);
`;
var SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;
var SCHEMA_V3 = `
-- Domain: primary technology/topic (e.g. "aws", "testing", "opencode")
ALTER TABLE memories ADD COLUMN domain TEXT;

-- Source: JSON { project, session, ref, refType } tracking origin
ALTER TABLE memories ADD COLUMN source TEXT NOT NULL DEFAULT '{}';

-- Category: sub-classification within type (e.g. "gotcha", "cost", "safety")
ALTER TABLE memories ADD COLUMN category TEXT;

-- Indexes for the new columns
CREATE INDEX IF NOT EXISTS idx_memories_domain ON memories(domain);
CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
`;
var SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS metrics (
  id TEXT PRIMARY KEY,
  metric_name TEXT NOT NULL,
  metric_value REAL NOT NULL,
  session_id TEXT,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_metrics_name ON metrics(metric_name);
CREATE INDEX IF NOT EXISTS idx_metrics_recorded ON metrics(recorded_at);
`;
var SCHEMA_V5 = `
CREATE TABLE IF NOT EXISTS brain_events (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT,
  kind        TEXT NOT NULL,
  payload     TEXT NOT NULL DEFAULT '{}',
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brain_events_seq  ON brain_events(seq);
CREATE INDEX IF NOT EXISTS idx_brain_events_kind ON brain_events(kind);
`;
var MIGRATIONS = {
  1: SCHEMA_V1,
  2: SCHEMA_V2,
  3: SCHEMA_V3,
  4: SCHEMA_V4,
  5: SCHEMA_V5
};
function runMigrations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  const applied = /* @__PURE__ */ new Set();
  const rows = db.prepare("SELECT version FROM schema_version").all();
  for (const row of rows) {
    applied.add(row.version);
  }
  const versions = Object.keys(MIGRATIONS).map((v) => Number(v)).sort((a, b) => a - b);
  for (const v of versions) {
    if (!applied.has(v)) {
      db.exec(MIGRATIONS[v]);
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(v);
    }
  }
}

// src/db/ulid.ts
var ENCODE = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
var TIME_LEN = 10;
var RAND_LEN = 16;
var lastTime = 0;
var lastRand = [];
function generateUlid() {
  const now = Date.now();
  let rand;
  if (now === lastTime) {
    rand = lastRand.slice();
    for (let i = RAND_LEN - 1; i >= 0; i--) {
      if (rand[i] === 31) {
        rand[i] = 0;
      } else {
        rand[i]++;
        break;
      }
    }
  } else {
    rand = new Array(RAND_LEN);
    for (let i = 0; i < RAND_LEN; i++) {
      rand[i] = Math.floor(Math.random() * 32);
    }
  }
  lastTime = now;
  lastRand = rand;
  let id = "";
  let ts = now;
  for (let i = TIME_LEN - 1; i >= 0; i--) {
    const mod = ts % 32;
    id = ENCODE[mod] + id;
    ts = Math.floor(ts / 32);
  }
  for (let i = 0; i < RAND_LEN; i++) {
    id += ENCODE[rand[i]];
  }
  return id;
}

// src/scrub.ts
var SECRET_PATTERNS = [
  // AWS access keys.
  /AKIA[0-9A-Z]{16}/g,
  // AWS secret keys (40-char base64 after an aws_secret_access_key assignment).
  /aws_secret_access_key["\s:=]+["']?[A-Za-z0-9/+=]{40}/gi,
  // GitHub personal access tokens.
  /ghp_[a-zA-Z0-9]{36}/g,
  // GitHub OAuth tokens.
  /gho_[a-zA-Z0-9]{36}/g,
  // GitHub app tokens.
  /ghs_[a-zA-Z0-9]{36}/g,
  // GitHub refresh tokens.
  /ghr_[a-zA-Z0-9]{76}/g,
  // OpenAI API keys.
  /sk-[a-zA-Z0-9]{48}/g,
  // Slack tokens (bot, user, app, oauth, legacy).
  /xox[bpoa]-[a-zA-Z0-9-]+/g,
  // Bearer tokens.
  /Bearer\s+[a-zA-Z0-9_\-.=]+/g,
  // Private keys (PEM format, any key type).
  /-----BEGIN\s+[A-Z\s]+PRIVATE\s+KEY-----[\s\S]*?-----END\s+[A-Z\s]+PRIVATE\s+KEY-----/g,
  // Generic password assignments (quoted or bare value, >= 4 chars).
  /(password|passwd|pwd)["\s:=]+["']?[^\s"']{4,}/gi,
  // Generic API key / token / secret assignments (quoted or bare value >= 20 chars).
  /(api_key|apikey|api-key|access_token|access-token|secret_key|secret-key)["\s:=]+["']?[a-zA-Z0-9_\-]{20,}/gi
];
function scrubSecrets(content) {
  let scrubbed = content;
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    scrubbed = scrubbed.replace(pattern, "[REDACTED]");
  }
  return scrubbed;
}

// src/weighting.ts
function computeWeight(memory, relevanceScore, config) {
  const recencyFactor = computeRecencyFactor(memory.createdAt, config.decayHalfLifeDays);
  const relevanceFactor = clamp01(relevanceScore);
  const frequencyFactor = computeFrequencyFactor(memory.accessCount, memory.reinforcementCount);
  const confidenceFactor = clamp01(memory.confidence);
  return clamp01(recencyFactor * relevanceFactor * frequencyFactor * confidenceFactor);
}
function computeRecencyFactor(createdAt, halfLifeDays, now = /* @__PURE__ */ new Date()) {
  const ageMs = now.getTime() - new Date(createdAt).getTime();
  const ageDays = ageMs / (1e3 * 60 * 60 * 24);
  return Math.exp(-ageDays / halfLifeDays);
}
function computeFrequencyFactor(accessCount, reinforcementCount) {
  const maxExpected = 100;
  const ratio = Math.log(1 + accessCount + reinforcementCount) / Math.log(1 + maxExpected);
  return clamp01(0.5 + 0.5 * ratio);
}
function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

// src/config.ts
var import_node_fs = require("fs");
var import_node_path = require("path");
var import_node_os = require("os");
var DEFAULTS = {
  storagePath: "~/.opencode/realmemory/data.db",
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  decayHalfLifeDays: 30,
  decayIntervalHours: 24,
  recallThreshold: 0.3,
  duplicateSimilarityThreshold: 0.92,
  crossProjectPromotionThreshold: 2,
  maxRecallResults: 5,
  autoCapture: true,
  autoSummarize: false,
  archiveThreshold: 0.05,
  maxRelatedPerMemory: 3,
  autoStartBrowser: true,
  concisenessCap: 280,
  autoRelate: true,
  brainLoop: true,
  compactingIntervalHours: 4
};
function loadConfig(projectDir) {
  let config = {};
  const globalPath = (0, import_node_path.join)((0, import_node_os.homedir)(), ".config", "opencode", "realmemory.json");
  if ((0, import_node_fs.existsSync)(globalPath)) {
    try {
      config = { ...config, ...readJsonFile(globalPath) };
    } catch {
    }
  }
  const projectPath = (0, import_node_path.join)(
    projectDir || process.cwd(),
    ".realmemory",
    "config.json"
  );
  if ((0, import_node_fs.existsSync)(projectPath)) {
    try {
      config = { ...config, ...readJsonFile(projectPath) };
    } catch {
    }
  }
  return { ...DEFAULTS, ...config };
}
function validateConfig(config) {
  if (config.decayHalfLifeDays !== void 0 && config.decayHalfLifeDays <= 0) {
    throw new Error("decayHalfLifeDays must be > 0");
  }
  if (config.decayIntervalHours !== void 0 && (config.decayIntervalHours <= 0 || Number.isNaN(config.decayIntervalHours))) {
    throw new Error("decayIntervalHours must be > 0");
  }
  if (config.recallThreshold !== void 0 && (config.recallThreshold < 0 || config.recallThreshold > 1)) {
    throw new Error("recallThreshold must be in [0, 1]");
  }
  if (config.duplicateSimilarityThreshold !== void 0 && (config.duplicateSimilarityThreshold < 0 || config.duplicateSimilarityThreshold > 1)) {
    throw new Error("duplicateSimilarityThreshold must be in [0, 1]");
  }
  if (config.crossProjectPromotionThreshold !== void 0 && (!Number.isInteger(config.crossProjectPromotionThreshold) || config.crossProjectPromotionThreshold < 1)) {
    throw new Error("crossProjectPromotionThreshold must be a positive integer");
  }
  if (config.archiveThreshold !== void 0 && (config.archiveThreshold < 0 || config.archiveThreshold > 1)) {
    throw new Error("archiveThreshold must be in [0, 1]");
  }
  if (config.maxRecallResults !== void 0 && config.maxRecallResults < 0) {
    throw new Error("maxRecallResults must be >= 0");
  }
  if (config.autoStartBrowser !== void 0 && typeof config.autoStartBrowser !== "boolean") {
    throw new Error("autoStartBrowser must be a boolean");
  }
  if (config.concisenessCap !== void 0 && (config.concisenessCap <= 0 || !Number.isFinite(config.concisenessCap))) {
    throw new Error("concisenessCap must be > 0");
  }
  if (config.compactingIntervalHours !== void 0 && (config.compactingIntervalHours <= 0 || Number.isNaN(config.compactingIntervalHours))) {
    throw new Error("compactingIntervalHours must be > 0");
  }
  if (config.autoRelate !== void 0 && typeof config.autoRelate !== "boolean") {
    throw new Error("autoRelate must be a boolean");
  }
  if (config.brainLoop !== void 0 && typeof config.brainLoop !== "boolean") {
    throw new Error("brainLoop must be a boolean");
  }
  if (config.brain?.predictionError !== void 0 && typeof config.brain.predictionError !== "boolean") {
    throw new Error("brain.predictionError must be a boolean");
  }
  if (config.brain?.inhibition !== void 0) {
    const valid = ["off", "warn", "rewrite", "block"];
    if (!valid.includes(config.brain.inhibition)) {
      throw new Error(`brain.inhibition must be one of: ${valid.join(", ")}`);
    }
  }
  if (config.brain?.arousalModulation !== void 0 && typeof config.brain.arousalModulation !== "boolean") {
    throw new Error("brain.arousalModulation must be a boolean");
  }
  if (config.brain?.toolDefinitionNotes !== void 0 && typeof config.brain.toolDefinitionNotes !== "boolean") {
    throw new Error("brain.toolDefinitionNotes must be a boolean");
  }
  if (config.brain?.schemaFormation !== void 0 && typeof config.brain.schemaFormation !== "boolean") {
    throw new Error("brain.schemaFormation must be a boolean");
  }
  if (config.brain?.schemaFormationThreshold !== void 0 && (typeof config.brain.schemaFormationThreshold !== "number" || config.brain.schemaFormationThreshold < 0.5 || config.brain.schemaFormationThreshold > 1)) {
    throw new Error("brain.schemaFormationThreshold must be a number in [0.5, 1]");
  }
  if (config.brain?.schemaFormationMinCluster !== void 0 && (!Number.isInteger(config.brain.schemaFormationMinCluster) || config.brain.schemaFormationMinCluster < 2)) {
    throw new Error("brain.schemaFormationMinCluster must be an integer >= 2");
  }
  if (config.brain?.workingMemory !== void 0 && typeof config.brain.workingMemory !== "boolean") {
    throw new Error("brain.workingMemory must be a boolean");
  }
  if (config.brain?.workingMemoryTokens !== void 0) {
    if (typeof config.brain.workingMemoryTokens !== "number" || config.brain.workingMemoryTokens < 200 || config.brain.workingMemoryTokens > 4e3) {
      throw new Error("brain.workingMemoryTokens must be a number in [200, 4000]");
    }
  }
  if (config.brain?.events !== void 0 && typeof config.brain.events !== "boolean") {
    throw new Error("brain.events must be a boolean");
  }
  if (config.brain?.eventRetention !== void 0) {
    if (!Number.isInteger(config.brain.eventRetention) || config.brain.eventRetention < 1e3) {
      throw new Error("brain.eventRetention must be an integer >= 1000");
    }
  }
  if (config.brain?.selfModel !== void 0 && typeof config.brain.selfModel !== "boolean") {
    throw new Error("brain.selfModel must be a boolean");
  }
  if (config.brain?.identityTokens !== void 0) {
    if (typeof config.brain.identityTokens !== "number" || config.brain.identityTokens < 100 || config.brain.identityTokens > 1e3) {
      throw new Error("brain.identityTokens must be a number in [100, 1000]");
    }
  }
  if (config.brain?.traits !== void 0 && typeof config.brain.traits !== "boolean") {
    throw new Error("brain.traits must be a boolean");
  }
  if (config.brain?.traitLearningRate !== void 0) {
    if (typeof config.brain.traitLearningRate !== "number" || config.brain.traitLearningRate < 0 || config.brain.traitLearningRate > 0.05) {
      throw new Error(
        "brain.traitLearningRate must be a number in [0, 0.05]"
      );
    }
  }
  if (config.brain?.affect !== void 0 && typeof config.brain.affect !== "boolean") {
    throw new Error("brain.affect must be a boolean");
  }
}
function readJsonFile(path) {
  const content = (0, import_node_fs.readFileSync)(path, "utf-8");
  const stripped = content.replace(
    /"(?:[^"\\]|\\.)*"|\/\/.*$/gm,
    (m) => m.startsWith('"') ? m : ""
  );
  return JSON.parse(stripped);
}

// src/embeddings.ts
async function createEmbeddingProvider(config) {
  if (config.embeddingApiUrl && config.embeddingApiKey) {
    return createRemoteProvider(config);
  }
  if (!config.embeddingModel) {
    return null;
  }
  try {
    return await createLocalProvider(config);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(
      `[realmemory] Failed to load local embedding model "${config.embeddingModel}": ${msg}. Falling back to keyword-only recall.`
    );
    return null;
  }
}
var MINILM_DIMENSIONS = 384;
async function createLocalProvider(config) {
  const { pipeline, env } = await import("@huggingface/transformers");
  if (config.storagePath) {
    const { dirname: dirname3, join: join4 } = await import("path");
    const { resolve: resolve2 } = await import("path");
    const { homedir: homedir3 } = await import("os");
    const raw = config.storagePath.startsWith("~") ? join4(homedir3(), config.storagePath.slice(1)) : resolve2(config.storagePath);
    env.cacheDir = dirname3(raw);
  }
  const model = config.embeddingModel || "Xenova/all-MiniLM-L6-v2";
  const extractor = await pipeline("feature-extraction", model);
  return {
    model,
    dimensions: MINILM_DIMENSIONS,
    async embed(text) {
      const output = await extractor(text, { pooling: "mean", normalize: true });
      const data = output.data;
      return new Float32Array(data);
    }
  };
}
function createRemoteProvider(config) {
  const apiUrl = config.embeddingApiUrl;
  const apiKey = config.embeddingApiKey;
  const model = config.embeddingModel || "text-embedding-3-small";
  let cachedDims = 0;
  const embed = async (text) => {
    const url = apiUrl.endsWith("/") ? `${apiUrl}embeddings` : `${apiUrl}/embeddings`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model, input: text })
    });
    if (!response.ok) {
      throw new Error(
        `Embedding API error: ${response.status} ${response.statusText}`
      );
    }
    const data = await response.json();
    const vec = data.data[0]?.embedding;
    if (!vec || vec.length === 0) {
      throw new Error("Embedding API returned empty vector");
    }
    if (cachedDims === 0) cachedDims = vec.length;
    return new Float32Array(vec);
  };
  return {
    model,
    get dimensions() {
      return cachedDims;
    },
    embed
  };
}

// src/similarity.ts
function cosineSimilarity(a, b) {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
function embeddingFromBuffer(buf) {
  if (!buf || buf.byteLength === 0) return null;
  if (buf.byteLength % 4 !== 0) return null;
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}
function embeddingToBuffer(vec) {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

// src/noise.ts
var NOISE_LABELS = {
  "observed-success": '"it worked" lessons',
  "false-alarm": 'false alarms (file text contained "error:")',
  "file-read": '"Read <file>" facts',
  "tool-outcome": '"Tool outcome" rows',
  "tool-mix": '"I used <tool>" rows',
  "reflex-state": '"I have N reflex rules" rows'
};
var LESSON_TYPES = /* @__PURE__ */ new Set(["lesson_learned", "task_pattern"]);
function classifyNoise(memory) {
  const { content, type, tags } = memory;
  if (LESSON_TYPES.has(type)) {
    if (/^Prediction error \([^)]*\): expected success, observed success(?: — |$)/.test(content)) {
      return "observed-success";
    }
    if (/^Prediction error \((?:read|grep|glob)\): expected failure, observed error(?: — |$)/.test(content)) {
      return "false-alarm";
    }
    if (/^Tool outcome(?: \([^)]*\): (?:error|success) — |: \(no capture\)$)/.test(content)) {
      return "tool-outcome";
    }
    return null;
  }
  if (type === "codebase_fact") {
    return tags.includes("file-read") && tags.includes("auto-captured") && /^Read \S/.test(content) ? "file-read" : null;
  }
  if (type === "self_model") {
    if (tags.includes("tool-mix") && /^I used \S+ (?:successfully|with errors) this session/.test(content)) {
      return "tool-mix";
    }
    if (tags.includes("reflex-state") && /^I have \d+ reflex rules cached \(arousal /.test(content)) {
      return "reflex-state";
    }
  }
  return null;
}
var OBSERVED_FAILURE_SOURCES = ["prediction-error", "tool.execute.after"];

// src/store.ts
var DEFAULT_STORAGE_PATH = (0, import_node_path2.resolve)(
  (0, import_node_os2.homedir)(),
  ".opencode",
  "realmemory",
  "data.db"
);
var VALID_TYPES = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
  "self_model"
]);
var PROMOTABLE_TYPES = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern"
]);
var DEFAULT_LIMIT = 50;
var DUPLICATE_KEYWORD_RELEVANCE = 0.9;
var DUPLICATE_TOKEN_OVERLAP = 0.95;
function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 0);
}
function tokenOverlap(a, b) {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const setB = new Set(tb);
  let shared = 0;
  for (const t of ta) {
    if (setB.has(t)) shared++;
  }
  return shared / Math.max(ta.length, tb.length);
}
function buildFtsQuery(text) {
  const tokens = text.split(/\s+/).map((t) => t.replace(/["*:()\-]/g, "")).filter((t) => t.length > 0);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"`).join(" OR ");
}
function parseMetadataJson(metadataJson) {
  try {
    const parsed = JSON.parse(metadataJson);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
  }
  return {};
}
function parseSourceJson(sourceJson) {
  try {
    const parsed = JSON.parse(sourceJson);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
  }
  return {};
}
function rowToMemory(row) {
  let tags;
  try {
    tags = JSON.parse(row.tags);
    if (!Array.isArray(tags)) tags = [];
  } catch {
    tags = [];
  }
  const metadata = parseMetadataJson(row.metadata);
  const source = parseSourceJson(row.source);
  let embedding;
  if (row.embedding) {
    const vec = embeddingFromBuffer(row.embedding);
    if (vec) {
      embedding = Array.from(vec);
    }
  }
  return {
    id: row.id,
    content: row.content,
    type: row.type,
    scope: row.scope,
    domain: row.domain ?? void 0,
    category: row.category ?? void 0,
    source,
    tags,
    weight: row.weight,
    confidence: row.confidence,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    accessCount: row.access_count,
    reinforcementCount: row.reinforcement_count,
    metadata,
    embedding,
    status: row.status
  };
}
function joinRowToEdge(row, memoryId) {
  const direction = row.rel_source === memoryId ? "outgoing" : "incoming";
  return {
    type: row.rel_type,
    direction,
    memory: rowToMemory(row)
  };
}
var MemoryStore = class {
  config;
  db = null;
  embeddingProvider = null;
  constructor(config) {
    const loaded = config ?? loadConfig();
    validateConfig(loaded);
    this.config = {
      decayHalfLifeDays: 30,
      archiveThreshold: 0.05,
      ...loaded
    };
  }
  get decayHalfLifeDays() {
    return this.config.decayHalfLifeDays ?? 30;
  }
  get archiveThreshold() {
    return this.config.archiveThreshold ?? 0.05;
  }
  get crossProjectPromotionThreshold() {
    return this.config.crossProjectPromotionThreshold ?? 2;
  }
  /**
   * Open the database, run migrations, and initialize the embedding provider.
   * Must be called exactly once before any other method. A failure to load a
   * local ONNX model degrades gracefully to keyword-only recall rather than
   * throwing.
   */
  async init() {
    const rawPath = this.config.storagePath ?? DEFAULT_STORAGE_PATH;
    const storagePath = rawPath.startsWith("~") ? (0, import_node_path2.join)((0, import_node_os2.homedir)(), rawPath.slice(1)) : (0, import_node_path2.resolve)(rawPath);
    const dir = (0, import_node_path2.dirname)(storagePath);
    (0, import_node_fs2.mkdirSync)(dir, { recursive: true });
    const db = await openDatabase(storagePath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    runMigrations(db);
    this.db = db;
    this.embeddingProvider = await createEmbeddingProvider(this.config);
  }
  /**
   * Store a new memory. Validates type and confidence and scrubs secrets from
   * content, then checks for a near-duplicate active memory in the same scope
   * and type (cosine-similarity in embedding mode, exact/near-exact text in
   * keyword mode). If a near-duplicate active memory exists, reinforces it —
   * bumping `reinforcementCount` and boosting confidence with diminishing
   * returns — and returns the reinforced memory instead of inserting a new
   * row. When the near-duplicate belongs to a DIFFERENT project (a
   * cross-project reinforcement), the reinforcing project is recorded in the
   * memory's `metadata.crossProjectReinforcements`; once enough distinct
   * projects have reinforced a `user_preference`/`task_pattern` memory (see
   * `crossProjectPromotionThreshold`, default 2), it is promoted to global
   * scope so every project can see it. This is a contract change: `store()`
   * no longer guarantees a fresh row per call. Otherwise it computes the
   * initial composite weight, inserts the row, computes and persists its
   * embedding (best-effort, never blocks on failure), and creates any supplied
   * relationships. Returns the canonical Memory record.
   */
  async store(input) {
    const db = this.requireDb();
    if (!VALID_TYPES.has(input.type)) {
      throw new InvalidTypeError(input.type);
    }
    const confidence = input.confidence ?? 0.5;
    if (typeof confidence !== "number" || Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
      throw new InvalidConfidenceError(confidence);
    }
    const scope = input.scope ?? "project";
    let content = scrubSecrets(input.content);
    const concisenessCap = this.config.concisenessCap ?? 280;
    if (input.concise && content.length > concisenessCap) {
      content = content.slice(0, concisenessCap) + "...";
    }
    const duplicate = await this.findDuplicate(content, input.type, scope);
    if (duplicate) {
      if (duplicate.project_id !== null && duplicate.project_id !== this.config.projectId) {
        const existingMetadata = parseMetadataJson(duplicate.metadata);
        const existing = Array.isArray(existingMetadata.crossProjectReinforcements) ? existingMetadata.crossProjectReinforcements.filter(
          (p) => typeof p === "string"
        ) : [];
        const reinforcingProjects = this.config.projectId ? Array.from(/* @__PURE__ */ new Set([...existing, this.config.projectId])) : [...existing];
        if (this.shouldPromoteToGlobal(duplicate, reinforcingProjects)) {
          this.promoteToGlobal(duplicate.id);
        }
        return this.update(duplicate.id, {
          reinforce: true,
          metadata: { crossProjectReinforcements: reinforcingProjects }
        });
      }
      return this.update(duplicate.id, { reinforce: true });
    }
    const id = generateUlid();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const projectId = scope === "global" ? null : this.config.projectId ?? null;
    const tagsJson = JSON.stringify(input.tags ?? []);
    const metadataJson = JSON.stringify(input.metadata ?? {});
    const sourceJson = JSON.stringify(input.source ?? {});
    const weight = computeWeight(
      { createdAt: now, accessCount: 0, reinforcementCount: 0, confidence },
      1,
      { decayHalfLifeDays: this.decayHalfLifeDays }
    );
    db.prepare(
      `INSERT INTO memories
        (id, content, type, scope, tags, weight, confidence, created_at, updated_at, access_count, reinforcement_count, metadata, status, project_id, domain, source, category)
       VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    ).run(
      id,
      content,
      input.type,
      scope,
      tagsJson,
      weight,
      confidence,
      now,
      now,
      0,
      0,
      metadataJson,
      projectId,
      input.domain ?? null,
      sourceJson,
      input.category ?? null
    );
    if (this.embeddingProvider) {
      try {
        const vec = await this.embeddingProvider.embed(content);
        db.prepare("UPDATE memories SET embedding = ? WHERE id = ?").run(
          embeddingToBuffer(vec),
          id
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Embedding computation failed for ${id}: ${msg}`);
      }
    }
    if (input.relationships && input.relationships.length > 0) {
      for (const rel of input.relationships) {
        const target = db.prepare("SELECT id FROM memories WHERE id = ?").get(rel.targetId);
        if (!target) {
          throw new MemoryStoreError(
            `RELATIONSHIP_NOT_FOUND: target memory ${rel.targetId} does not exist`
          );
        }
        const relId = generateUlid();
        db.prepare(
          `INSERT INTO relationships (id, source_id, target_id, type, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(relId, id, rel.targetId, rel.type, now);
      }
    }
    const stored = db.prepare("SELECT * FROM memories WHERE id = ?").get(id);
    if (!stored) {
      throw new MemoryStoreError(`Failed to read back stored memory: ${id}`);
    }
    return rowToMemory(stored);
  }
  /**
   * Find an existing active memory that holds a near-duplicate of the given
   * content and type. Returns the matching row, or null when no duplicate
   * exists. Used by {@link store} to reinforce an existing memory instead of
   * inserting a second row.
   *
   * Scope handling differs from recall on purpose: for a project-scoped
   * `store()`, near-duplicate candidates include memories owned by ANY project
   * (plus global memories) — not just the current project's own rows. This is
   * what lets a cross-project reinforcement be detected: when project B stores
   * content that project A already holds, the matching row belongs to A, and
   * {@link store} promotes the memory to global scope once enough distinct
   * projects have reinforced it. A global-scoped `store()` still only matches
   * global memories, preserving the project/global boundary. The matching
   * RULES (thresholds below) are unchanged.
   *
   * Two modes mirror the recall engine:
   * - Embedding mode (an embedding provider is configured): embed the content
   *   and score every candidate memory by cosine similarity. A score at or
   *   above `duplicateSimilarityThreshold` (default 0.92) marks a duplicate.
   *   Memories without a stored embedding are skipped. If the embedding
   *   computation itself fails, we fall back to the keyword gate below — the
   *   same best-effort posture the insert path uses.
   * - Keyword mode (no embedding provider): reuse the FTS5 index for
   *   candidates, then require both a high normalized bm25 relevance
   *   (`DUPLICATE_KEYWORD_RELEVANCE`) and a near-exact token-set overlap
   *   (`DUPLICATE_TOKEN_OVERLAP`). This catches exact/near-exact text but not
   *   semantic paraphrases — it guards against accidental re-stores of the
   *   same content when vectors are unavailable.
   */
  async findDuplicate(content, type, scope) {
    const db = this.requireDb();
    const where = ["status = 'active'", "type = ?"];
    const params = [type];
    const joinWhere = ["m.status = 'active'", "m.type = ?"];
    const joinParams = [type];
    if (scope === "global") {
      where.push("project_id IS NULL");
      joinWhere.push("m.project_id IS NULL");
    }
    const whereSql = where.join(" AND ");
    const joinWhereSql = joinWhere.join(" AND ");
    if (this.embeddingProvider) {
      try {
        const vec = await this.embeddingProvider.embed(content);
        const rows = db.prepare(`SELECT * FROM memories WHERE ${whereSql}`).all(...params);
        const threshold = this.config.duplicateSimilarityThreshold ?? 0.92;
        let best = null;
        let bestSim = -1;
        for (const row of rows) {
          const embedding = embeddingFromBuffer(row.embedding);
          if (!embedding) continue;
          const sim = cosineSimilarity(vec, embedding);
          if (sim > bestSim) {
            if (sim >= threshold && classifyNoise(rowToMemory(row)) !== null) continue;
            bestSim = sim;
            best = row;
          }
        }
        if (best && bestSim >= threshold) return best;
        return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Duplicate check (embedding) failed: ${msg}`);
      }
    }
    const ftsQuery = buildFtsQuery(content);
    if (ftsQuery === "") return null;
    const candidates = db.prepare(
      `SELECT m.*, bm25(memories_fts) AS fts_score
         FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${joinWhereSql}
         ORDER BY bm25(memories_fts) ASC
         LIMIT 20`
    ).all(ftsQuery, ...joinParams);
    if (candidates.length === 0) return null;
    const rawScores = candidates.map((r) => -r.fts_score);
    const maxRaw = Math.max(...rawScores, 1e-9);
    for (let i = 0; i < candidates.length; i++) {
      const relevance = rawScores[i] / maxRaw;
      if (relevance < DUPLICATE_KEYWORD_RELEVANCE) continue;
      if (tokenOverlap(content, candidates[i].content) < DUPLICATE_TOKEN_OVERLAP) continue;
      if (classifyNoise(rowToMemory(candidates[i])) !== null) continue;
      return candidates[i];
    }
    return null;
  }
  /**
   * Whether a near-duplicate memory should be promoted to global scope after a
   * cross-project reinforcement. Requires a promotable type
   * (`user_preference`/`task_pattern`), a project scope (never re-promotes an
   * already-global memory), and at least `crossProjectPromotionThreshold`
   * distinct projects contributing to the memory — the origin project plus
   * every project recorded in `reinforcingProjects`.
   */
  shouldPromoteToGlobal(duplicate, reinforcingProjects) {
    if (duplicate.scope === "global") return false;
    if (!PROMOTABLE_TYPES.has(duplicate.type)) return false;
    const distinctProjects = (/* @__PURE__ */ new Set([duplicate.project_id, ...reinforcingProjects])).size;
    return distinctProjects >= this.crossProjectPromotionThreshold;
  }
  /**
   * Promote a project-scoped memory to global scope. Used by the `store()`
   * dedup path once a `user_preference`/`task_pattern` memory has been
   * reinforced by enough distinct projects. A direct SQL UPDATE because
   * {@link UpdatePatch} intentionally cannot change `scope`/`project_id`.
   */
  promoteToGlobal(id) {
    const db = this.requireDb();
    db.prepare(
      "UPDATE memories SET scope = 'global', project_id = NULL, updated_at = ? WHERE id = ?"
    ).run((/* @__PURE__ */ new Date()).toISOString(), id);
    console.log(
      `[realmemory] Promoted memory ${id} to global scope after cross-project reinforcement`
    );
  }
  /**
   * Fetch a single active memory by ID. When `includeRelationships` is true
   * (default), the returned object carries one-hop outgoing and incoming
   * relationship edges. Throws {@link MemoryNotFoundError} if the ID does not
   * exist or has been archived.
   */
  async get(id, includeRelationships = true) {
    const db = this.requireDb();
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'").get(id);
    if (!row) {
      throw new MemoryNotFoundError(id);
    }
    const memory = rowToMemory(row);
    const relationships = [];
    if (includeRelationships) {
      const outRows = db.prepare(
        `SELECT
             r.id AS rel_id, r.source_id AS rel_source, r.target_id AS rel_target,
             r.type AS rel_type, r.created_at AS rel_created,
             m.id, m.content, m.type, m.scope, m.tags, m.weight, m.confidence,
             m.created_at, m.updated_at, m.access_count, m.reinforcement_count,
             m.metadata, m.embedding, m.status, m.project_id
           FROM relationships r
           JOIN memories m ON m.id = r.target_id
           WHERE r.source_id = ?`
      ).all(id);
      for (const r of outRows) {
        relationships.push(joinRowToEdge(r, id));
      }
      const inRows = db.prepare(
        `SELECT
             r.id AS rel_id, r.source_id AS rel_source, r.target_id AS rel_target,
             r.type AS rel_type, r.created_at AS rel_created,
             m.id, m.content, m.type, m.scope, m.tags, m.weight, m.confidence,
             m.created_at, m.updated_at, m.access_count, m.reinforcement_count,
             m.metadata, m.embedding, m.status, m.project_id
           FROM relationships r
           JOIN memories m ON m.id = r.source_id
           WHERE r.target_id = ?`
      ).all(id);
      for (const r of inRows) {
        relationships.push(joinRowToEdge(r, id));
      }
    }
    return { memory, relationships };
  }
  /**
   * Browse active memories with simple filters and pagination. Returns a page
   * with the total count, ordered by weight descending.
   */
  async list(query) {
    const db = this.requireDb();
    const where = ["status = 'active'"];
    const params = [];
    const scope = query.scope ?? "all";
    if (scope === "project") {
      const pid = this.config.projectId ?? null;
      where.push("project_id IS ?");
      params.push(pid);
    } else if (scope === "global") {
      where.push("project_id IS NULL");
    } else {
      const pid = this.config.projectId ?? null;
      where.push("(project_id IS ? OR project_id IS NULL)");
      params.push(pid);
    }
    if (query.type) {
      where.push("type = ?");
      params.push(query.type);
    }
    if (query.tag) {
      where.push("tags LIKE ?");
      params.push(`%"${query.tag.replace(/[%_]/g, (c) => "\\" + c)}"%`);
    }
    if (query.domain) {
      where.push("domain = ?");
      params.push(query.domain);
    }
    if (query.category) {
      where.push("category = ?");
      params.push(query.category);
    }
    if (typeof query.minWeight === "number") {
      where.push("weight >= ?");
      params.push(query.minWeight);
    }
    const whereSql = where.join(" AND ");
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? 0;
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    const total = countRow?.c ?? 0;
    const rows = db.prepare(
      `SELECT * FROM memories WHERE ${whereSql} ORDER BY weight DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, offset);
    const memories = rows.map(rowToMemory);
    return { memories, total, offset, limit };
  }
  /**
   * Forget a memory. Soft-archive (default) sets `status = 'archived'` and
   * cascades the relationship deletion; a no-op if already archived. Hard
   * delete (`hard = true`) removes the row entirely. Returns the count of
   * relationships removed. Throws {@link MemoryNotFoundError} if the ID does
   * not exist.
   */
  async forget(id, hard = false) {
    const db = this.requireDb();
    const row = db.prepare("SELECT id, status FROM memories WHERE id = ?").get(id);
    if (!row) {
      throw new MemoryNotFoundError(id);
    }
    const countRow = db.prepare(
      "SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?"
    ).get(id, id);
    const relationshipsRemoved = countRow?.c ?? 0;
    if (row.status === "archived" && !hard) {
      return { id, archived: true, relationshipsRemoved: 0 };
    }
    if (hard) {
      db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id, id);
      db.prepare("DELETE FROM memories WHERE id = ?").run(id);
      return { id, archived: false, relationshipsRemoved };
    }
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(
      (/* @__PURE__ */ new Date()).toISOString(),
      id
    );
    db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id, id);
    return { id, archived: true, relationshipsRemoved };
  }
  /**
   * Archive (soft-delete) every active memory of a given type. Used by
   * `--reset-self --identity` (Phase 10 Gate 1) to forget all self_model
   * dispositions without touching the rest of the store. Returns the count of
   * rows archived. Idempotent — already-archived rows are skipped. Does not
   * cascade relationships (self_model rows rarely have any); a follow-up pass
   * could, but the reset semantics are "forget the self," not "orphan-clean."
   */
  async archiveByType(type) {
    const db = this.requireDb();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const info = db.prepare(
      "UPDATE memories SET status = 'archived', updated_at = ? WHERE type = ? AND status = 'active'"
    ).run(now, type);
    return info.changes ?? 0;
  }
  /**
   * Active lessons the plugin recorded when this exact call failed before, in
   * this project. Exact match on the command (or, for file tools, the path) and
   * the tool. Similarity can't do this job: "npm test failed" and "npm test
   * worked" score 0.97 against each other.
   */
  async findFailureLessons(call) {
    const db = this.requireDb();
    const [path, value] = call.command ? ["$.command", call.command] : ["$.filePath", call.filePath];
    if (!value) return [];
    const sources = OBSERVED_FAILURE_SOURCES.map(() => "?").join(", ");
    const rows = db.prepare(
      `SELECT * FROM memories
         WHERE status = 'active' AND type = 'lesson_learned' AND project_id IS ?
           AND json_valid(metadata)
           AND json_extract(metadata, '$.source') IN (${sources})
           AND json_extract(metadata, '$.tool') = ?
           AND json_extract(metadata, ?) = ?
         ORDER BY weight DESC`
    ).all(
      this.config.projectId ?? null,
      ...OBSERVED_FAILURE_SOURCES,
      call.tool,
      path,
      value
    );
    return rows.map(rowToMemory).filter((m) => classifyNoise(m) === null);
  }
  /**
   * Every active noise row in the database, across all projects, highest weight
   * first. See `noise.ts` for what counts. Read-only.
   */
  async findNoise() {
    const db = this.requireDb();
    const rows = db.prepare("SELECT * FROM memories WHERE status = 'active' ORDER BY weight DESC").all();
    const found = [];
    for (const row of rows) {
      const memory = rowToMemory(row);
      const kind = classifyNoise(memory);
      if (kind) found.push({ memory, kind });
    }
    return found;
  }
  /**
   * Archive the given memories in one transaction, recording `archivedBy` in
   * each row's metadata so the batch can be found and restored. Never deletes,
   * and leaves relationships in place. Returns the number of rows archived.
   */
  async archiveMany(ids, archivedBy) {
    const db = this.requireDb();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const stmt = db.prepare(
      `UPDATE memories
       SET status = 'archived', updated_at = ?,
           metadata = json_set(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END, '$.archivedBy', ?)
       WHERE id = ? AND status = 'active'`
    );
    let archived = 0;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const id of ids) archived += stmt.run(now, archivedBy, id).changes ?? 0;
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return archived;
  }
  /**
   * Recall memories relevant to a natural-language query. Uses semantic
   * (cosine-similarity) recall when an embedding provider is available, and
   * falls back to FTS5 keyword (bm25) recall otherwise. Results are ranked by
   * `relevance × storedWeight`, their `accessCount` is bumped and weight
   * recomputed (skipped when `passive` is set), and one-hop related memories are attached when `traverse` is
   * true (default). Applies scope/type/tag filters and a relevance threshold.
   */
  async recall(query) {
    const db = this.requireDb();
    const limit = query.limit ?? this.config.maxRecallResults ?? 5;
    const threshold = query.threshold ?? this.config.recallThreshold ?? 0.3;
    const maxRelated = this.config.maxRelatedPerMemory ?? 3;
    const traverse = query.traverse ?? true;
    const { whereSql, params } = this.buildRecallFilter(query);
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    if ((countRow?.c ?? 0) === 0) return [];
    if (this.embeddingProvider) {
      return await this.recallSemantic(query, whereSql, params, limit, threshold, maxRelated, traverse);
    }
    return await this.recallKeyword(query, whereSql, params, limit, threshold, maxRelated, traverse);
  }
  /**
   * Build the WHERE clause + params for the structured filters shared by
   * recall paths: status, scope, types, tags. Does NOT include the FTS MATCH.
   * `prefix` is applied to column names (e.g. "m.") to avoid ambiguity when
   * joining memories_fts and memories.
   */
  buildRecallFilter(query, prefix = "") {
    const where = [`${prefix}status = 'active'`];
    const params = [];
    const scope = query.scope ?? "all";
    if (scope === "project") {
      const pid = this.config.projectId ?? null;
      where.push(`${prefix}project_id IS ?`);
      params.push(pid);
    } else if (scope === "global") {
      where.push(`${prefix}project_id IS NULL`);
    } else {
      const pid = this.config.projectId ?? null;
      where.push(`(${prefix}project_id IS ? OR ${prefix}project_id IS NULL)`);
      params.push(pid);
    }
    if (query.types && query.types.length > 0) {
      const placeholders = query.types.map(() => "?").join(", ");
      where.push(`${prefix}type IN (${placeholders})`);
      params.push(...query.types);
    }
    if (query.tags && query.tags.length > 0) {
      const tagClauses = query.tags.map(() => `${prefix}tags LIKE ?`);
      where.push(`(${tagClauses.join(" OR ")})`);
      for (const tag of query.tags) {
        params.push(`%"${tag.replace(/[%_\\]/g, (c) => "\\" + c)}"%`);
      }
    }
    if (query.domain) {
      where.push(`${prefix}domain = ?`);
      params.push(query.domain);
    }
    return { whereSql: where.join(" AND "), params };
  }
  /**
   * Semantic recall: embed the query, score every matching memory by cosine
   * similarity, fall back to FTS5 keyword matching for memories without an
   * stored embedding.
   */
  async recallSemantic(query, whereSql, params, limit, threshold, maxRelated, traverse) {
    const db = this.requireDb();
    const provider = this.embeddingProvider;
    const queryEmbedding = await provider.embed(query.query);
    const rows = db.prepare(`SELECT * FROM memories WHERE ${whereSql}`).all(...params);
    const keywordIds = await this.ftsMatchIds(query.query, whereSql, params);
    const scored = [];
    for (const row of rows) {
      const embedding = embeddingFromBuffer(row.embedding);
      if (embedding) {
        const sim = cosineSimilarity(queryEmbedding, embedding);
        if (sim < threshold) continue;
        scored.push({ row, relevance: sim, matchedBy: "semantic" });
      } else if (keywordIds.has(row.id)) {
        const rel = 0.3;
        if (rel < threshold) continue;
        scored.push({ row, relevance: rel, matchedBy: "keyword" });
      }
    }
    scored.sort((a, b) => {
      const fa = a.relevance * a.row.weight;
      const fb = b.relevance * b.row.weight;
      return fb - fa;
    });
    const top = scored.slice(0, limit);
    if (top.length === 0) return [];
    return this.finalizeRecallResults(top, query, traverse, maxRelated);
  }
  /**
   * Keyword-only recall: FTS5 bm25 scoring with weight-weighted ranking.
   * Used when no embedding provider is configured (or failed to load).
   */
  async recallKeyword(query, _whereSql, _params, limit, threshold, maxRelated, traverse) {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(query.query);
    if (ftsQuery === "") return [];
    const { whereSql: mWhereSql, params: mParams } = this.buildRecallFilter(query, "m.");
    const rows = db.prepare(
      `SELECT m.*, bm25(memories_fts) AS fts_score
         FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${mWhereSql}
         ORDER BY fts_score ASC
         LIMIT 100`
    ).all(ftsQuery, ...mParams);
    if (rows.length === 0) return [];
    const rawScores = rows.map((r) => -r.fts_score);
    const maxRaw = Math.max(...rawScores, 1e-9);
    const scored = [];
    for (let i = 0; i < rows.length; i++) {
      const relevance = rawScores[i] / maxRaw;
      if (relevance < threshold) continue;
      scored.push({ row: rows[i], relevance, matchedBy: "keyword" });
    }
    scored.sort((a, b) => {
      const fa = a.relevance * a.row.weight;
      const fb = b.relevance * b.row.weight;
      return fb - fa;
    });
    const top = scored.slice(0, limit);
    if (top.length === 0) return [];
    return this.finalizeRecallResults(top, query, traverse, maxRelated);
  }
  /**
   * Shared post-processing: build RecallResult objects, bump access_count +
   * recompute weight (unless the recall was passive), and optionally traverse
   * one-hop relationships.
   */
  async finalizeRecallResults(scored, query, traverse, maxRelated) {
    const db = this.requireDb();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const bumpStmt = db.prepare(
      "UPDATE memories SET access_count = access_count + 1, weight = ?, updated_at = ? WHERE id = ?"
    );
    const results = [];
    const resultIds = /* @__PURE__ */ new Set();
    for (const { row, relevance, matchedBy } of scored) {
      if (query.passive) {
        resultIds.add(row.id);
        results.push({ memory: rowToMemory(row), score: relevance * row.weight, matchedBy, related: [] });
        continue;
      }
      const newWeight = computeWeight(
        {
          createdAt: row.created_at,
          accessCount: row.access_count + 1,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      bumpStmt.run(newWeight, now, row.id);
      const memory = rowToMemory({ ...row, access_count: row.access_count + 1, weight: newWeight });
      resultIds.add(memory.id);
      results.push({
        memory,
        score: relevance * row.weight,
        matchedBy,
        related: []
      });
    }
    if (traverse && results.length > 0) {
      for (const result of results) {
        const related = this.fetchRelatedMemories(result.memory.id, maxRelated, resultIds);
        result.related = related;
        for (const r of related) resultIds.add(r.id);
      }
    }
    return results;
  }
  /**
   * Fetch one-hop related memories (both outgoing + incoming edges) for a
   * given memory, excluding IDs already in the `exclude` set, capped at
   * `maxRelated`.
   */
  fetchRelatedMemories(memoryId, maxRelated, exclude) {
    const db = this.requireDb();
    const outRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.target_id AND m.status = 'active'
         WHERE r.source_id = ?`
    ).all(memoryId);
    const inRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.source_id AND m.status = 'active'
         WHERE r.target_id = ?`
    ).all(memoryId);
    const seen = /* @__PURE__ */ new Set();
    const related = [];
    for (const row of [...outRows, ...inRows]) {
      if (exclude.has(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      related.push(rowToMemory(row));
      if (related.length >= maxRelated) break;
    }
    return related;
  }
  /**
   * Run an FTS5 MATCH against the query text and return the set of memory IDs
   * that match. Used as the keyword fallback signal in semantic recall.
   */
  async ftsMatchIds(queryText, whereSql, params) {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(queryText);
    if (ftsQuery === "") return /* @__PURE__ */ new Set();
    const rows = db.prepare(
      `SELECT m.id FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${whereSql}`
    ).all(ftsQuery, ...params);
    return new Set(rows.map((r) => r.id));
  }
  /**
   * Structured search with filters (scope, types, tags, minWeight, date
   * range), sorting (weight/created/updated/confidence), and pagination.
   * Unlike {@link recall}, search does not embed the query or traverse
   * relationships — it is a deterministic filtered query.
   */
  async search(query) {
    const db = this.requireDb();
    const where = ["status = 'active'"];
    const params = [];
    const scope = query.scope ?? "all";
    if (scope === "project") {
      const pid = this.config.projectId ?? null;
      where.push("project_id IS ?");
      params.push(pid);
    } else if (scope === "global") {
      where.push("project_id IS NULL");
    } else {
      const pid = this.config.projectId ?? null;
      where.push("(project_id IS ? OR project_id IS NULL)");
      params.push(pid);
    }
    if (query.types && query.types.length > 0) {
      const placeholders = query.types.map(() => "?").join(", ");
      where.push(`type IN (${placeholders})`);
      params.push(...query.types);
    }
    if (query.tags && query.tags.length > 0) {
      const tagClauses = query.tags.map(() => "tags LIKE ?");
      where.push(`(${tagClauses.join(" OR ")})`);
      for (const tag of query.tags) {
        params.push(`%"${tag.replace(/[%_\\]/g, (c) => "\\" + c)}"%`);
      }
    }
    if (query.domain) {
      where.push("domain = ?");
      params.push(query.domain);
    }
    if (query.category) {
      where.push("category = ?");
      params.push(query.category);
    }
    if (typeof query.minWeight === "number") {
      where.push("weight >= ?");
      params.push(query.minWeight);
    }
    if (query.createdAfter) {
      where.push("created_at >= ?");
      params.push(query.createdAfter);
    }
    if (query.createdBefore) {
      where.push("created_at <= ?");
      params.push(query.createdBefore);
    }
    const whereSql = where.join(" AND ");
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? 0;
    const sortBy = query.sortBy ?? "weight";
    const sortOrder = query.sortOrder ?? "desc";
    const sortColumn = sortBy === "created" ? "created_at" : sortBy === "updated" ? "updated_at" : sortBy === "confidence" ? "confidence" : "weight";
    const sortDir = sortOrder === "asc" ? "ASC" : "DESC";
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    const total = countRow?.c ?? 0;
    const rows = db.prepare(
      `SELECT * FROM memories WHERE ${whereSql} ORDER BY ${sortColumn} ${sortDir} LIMIT ? OFFSET ?`
    ).all(...params, limit, offset);
    const memories = rows.map(rowToMemory);
    return { memories, total, offset, limit };
  }
  /**
   * Create a typed, directed relationship between two active memories.
   * Rejects self-relationships and duplicate (source, target, type) triples.
   * `reinforces` boosts the source's confidence (diminishing returns) and
   * bumps its `reinforcementCount`; `contradicts` decays the target's
   * confidence by 10% of its current value. Both recompute the affected
   * memory's weight. The other types are structural only.
   */
  async relate(sourceId, targetId, type, opts = {}) {
    const db = this.requireDb();
    const sourceRow = db.prepare("SELECT id FROM memories WHERE id = ? AND status = 'active'").get(sourceId);
    if (!sourceRow) {
      throw new MemoryNotFoundError(sourceId);
    }
    const targetRow = db.prepare("SELECT id FROM memories WHERE id = ? AND status = 'active'").get(targetId);
    if (!targetRow) {
      throw new MemoryNotFoundError(targetId);
    }
    if (sourceId === targetId) {
      throw new SelfRelationshipError(sourceId);
    }
    const existing = db.prepare(
      "SELECT id FROM relationships WHERE source_id = ? AND target_id = ? AND type = ?"
    ).get(sourceId, targetId, type);
    if (existing) {
      throw new DuplicateRelationshipError(sourceId, targetId, type);
    }
    const relId = generateUlid();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(
      `INSERT INTO relationships (id, source_id, target_id, type, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(relId, sourceId, targetId, type, now);
    if (type === "reinforces" && !opts.automatic) {
      const src = db.prepare(
        "SELECT created_at, access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(sourceId);
      const newConfidence = src.confidence + 0.1 * (1 - src.confidence);
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newReinforcementCount = src.reinforcement_count + 1;
      const newWeight = computeWeight(
        {
          createdAt: src.created_at,
          accessCount: src.access_count,
          reinforcementCount: newReinforcementCount,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET reinforcement_count = ?, confidence = ?, weight = ?, updated_at = ? WHERE id = ?"
      ).run(newReinforcementCount, clampedConfidence, newWeight, now, sourceId);
    } else if (type === "contradicts") {
      const tgt = db.prepare(
        "SELECT created_at, access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(targetId);
      const newConfidence = tgt.confidence - 0.1 * tgt.confidence;
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newWeight = computeWeight(
        {
          createdAt: tgt.created_at,
          accessCount: tgt.access_count,
          reinforcementCount: tgt.reinforcement_count,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET confidence = ?, weight = ?, updated_at = ? WHERE id = ?"
      ).run(clampedConfidence, newWeight, now, targetId);
    }
    return {
      id: relId,
      sourceId,
      targetId,
      type,
      createdAt: now
    };
  }
  /**
   * Automatically create relationship edges from a memory to its semantically
   * similar peers. Capped at maxRelatedPerMemory per call. Idempotent (catches
   * DuplicateRelationshipError). Excludes the source memory (INV-007).
   * Returns the number of edges created.
   */
  async maybeRelate(memoryId, content, type) {
    const maxEdges = this.config.maxRelatedPerMemory ?? 3;
    let edgesCreated = 0;
    try {
      const results = await this.recall({
        query: content,
        scope: "all",
        limit: maxEdges + 1,
        // +1 in case the source is in results (we exclude it)
        threshold: this.config.recallThreshold ?? 0.3,
        traverse: false,
        passive: true
        // looking for neighbors is not a use of them
      });
      for (const result of results) {
        if (edgesCreated >= maxEdges) break;
        const candidate = result.memory;
        if (candidate.id === memoryId) continue;
        if (candidate.status === "archived") continue;
        let edgeType = "extends";
        if (type === "lesson_learned" && (candidate.type === "user_preference" || candidate.type === "task_pattern")) {
          edgeType = "derived_from";
        } else if (type === candidate.type) {
          edgeType = "reinforces";
        }
        try {
          await this.relate(memoryId, candidate.id, edgeType, { automatic: true });
          edgesCreated++;
        } catch (error) {
          if (error instanceof DuplicateRelationshipError || error instanceof MemoryNotFoundError) {
            continue;
          }
          throw error;
        }
      }
    } catch {
    }
    return edgesCreated;
  }
  /**
   * Scan active memories for near-duplicate pairs and merge them (reinforce the
   * higher-weight one, archive the lower-weight one). Bounded scan: at most
   * 1000 most-recently-touched active memories. Returns the count of merges.
   * Fire-safe — errors are caught and logged, never thrown (INV-017).
   */
  async dedupPass() {
    if (!this.db) return 0;
    let merges = 0;
    try {
      const rows = this.db.prepare(
        "SELECT id, content, type, weight, tags FROM memories WHERE status = 'active' ORDER BY updated_at DESC LIMIT 1000"
      ).all();
      const real = rows.filter((r) => {
        try {
          return classifyNoise({ ...r, tags: JSON.parse(r.tags) }) === null;
        } catch {
          return true;
        }
      });
      const byType = /* @__PURE__ */ new Map();
      for (const row of real) {
        if (!byType.has(row.type)) byType.set(row.type, []);
        byType.get(row.type).push({ id: row.id, content: row.content, weight: row.weight });
      }
      const merged = /* @__PURE__ */ new Set();
      for (const [, group] of byType) {
        for (let i = 0; i < group.length; i++) {
          if (merged.has(group[i].id)) continue;
          for (let j = i + 1; j < group.length; j++) {
            if (merged.has(group[j].id)) continue;
            const a = group[i].content.trim().toLowerCase().slice(0, 500);
            const b = group[j].content.trim().toLowerCase().slice(0, 500);
            if (a === b || a.length > 20 && b.length > 20 && (a.includes(b) || b.includes(a))) {
              const higher = group[i].weight >= group[j].weight ? group[i] : group[j];
              const lower = group[i].weight >= group[j].weight ? group[j] : group[i];
              try {
                this.db.prepare("UPDATE memories SET reinforcement_count = reinforcement_count + 1, updated_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), higher.id);
                this.db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), lower.id);
                merged.add(lower.id);
                merges++;
              } catch {
              }
              break;
            }
          }
        }
      }
    } catch {
    }
    return merges;
  }
  /**
   * Synthetic-brain Phase 6: return active episodic memories (types
   * `lesson_learned`, `contextual_note`) with their embeddings, for the
   * consolidation pass (`consolidate.ts`). Bounded scan: at most 1000
   * most-recently-touched. Memories with an existing `derived_from` edge
   * to a `task_pattern` are excluded (idempotency — they've already been
   * consolidated). Noise rows from older versions are excluded too, or they
   * would be promoted to permanent rules. Fire-safe — returns empty array on
   * error.
   */
  async getConsolidationCandidates() {
    if (!this.db) return [];
    try {
      const rows = this.db.prepare(
        "SELECT id, content, type, scope, weight, confidence, tags, domain, embedding, updated_at FROM memories WHERE status = 'active' AND type IN ('lesson_learned', 'contextual_note') ORDER BY updated_at DESC LIMIT 1000"
      ).all();
      const consolidated = /* @__PURE__ */ new Set();
      const consolidateStmt = this.db.prepare(
        "SELECT r.source_id FROM relationships r JOIN memories m ON m.id = r.target_id WHERE r.type = 'derived_from' AND m.type = 'task_pattern' AND m.status = 'active' AND r.source_id = ? LIMIT 1"
      );
      for (const row of rows) {
        const existing = consolidateStmt.get(row.id);
        if (existing) consolidated.add(row.id);
      }
      return rows.filter((r) => !consolidated.has(r.id)).map((r) => ({
        id: r.id,
        content: r.content,
        type: r.type,
        scope: r.scope,
        weight: r.weight,
        confidence: r.confidence,
        tags: JSON.parse(r.tags),
        domain: r.domain,
        embedding: embeddingFromBuffer(r.embedding)
      })).filter((c) => classifyNoise(c) === null);
    } catch {
      return [];
    }
  }
  /**
   * Patch an existing active memory. Content is scrubbed; tags are replaced
   * (not merged); metadata is merged with existing. `reinforce: true` bumps
   * `reinforcementCount` and boosts confidence (diminishing returns). Any
   * confidence change recomputes the composite weight. Throws
   * {@link MemoryNotFoundError} / {@link InvalidConfidenceError} as appropriate.
   */
  async update(id, patch) {
    const db = this.requireDb();
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'").get(id);
    if (!row) {
      throw new MemoryNotFoundError(id);
    }
    if (typeof patch.confidence === "number" && (Number.isNaN(patch.confidence) || patch.confidence < 0 || patch.confidence > 1)) {
      throw new InvalidConfidenceError(patch.confidence);
    }
    const sets = [];
    const params = [];
    if (typeof patch.content === "string") {
      const content = scrubSecrets(patch.content);
      sets.push("content = ?");
      params.push(content);
    }
    let newConfidence;
    if (typeof patch.confidence === "number") {
      newConfidence = patch.confidence;
    }
    if (Array.isArray(patch.tags)) {
      sets.push("tags = ?");
      params.push(JSON.stringify(patch.tags));
    }
    if (patch.metadata && typeof patch.metadata === "object") {
      let existingMetadata = {};
      try {
        const parsed = JSON.parse(row.metadata);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          existingMetadata = parsed;
        }
      } catch {
        existingMetadata = {};
      }
      const mergedMetadata = {
        ...existingMetadata,
        ...patch.metadata
      };
      sets.push("metadata = ?");
      params.push(JSON.stringify(mergedMetadata));
    }
    if (typeof patch.domain === "string") {
      sets.push("domain = ?");
      params.push(patch.domain);
    }
    if (typeof patch.category === "string") {
      sets.push("category = ?");
      params.push(patch.category);
    }
    if (patch.source && typeof patch.source === "object") {
      const existingSource = parseSourceJson(row.source);
      const mergedSource = { ...existingSource, ...patch.source };
      sets.push("source = ?");
      params.push(JSON.stringify(mergedSource));
    }
    let reinforcementIncrement = 0;
    if (patch.reinforce === true) {
      reinforcementIncrement = 1;
      const base = typeof newConfidence === "number" ? newConfidence : row.confidence;
      newConfidence = base + 0.1 * (1 - base);
      if (newConfidence > 1) newConfidence = 1;
      if (newConfidence < 0) newConfidence = 0;
    }
    if (typeof newConfidence === "number") {
      sets.push("confidence = ?");
      params.push(newConfidence);
    }
    if (reinforcementIncrement > 0) {
      sets.push("reinforcement_count = reinforcement_count + ?");
      params.push(reinforcementIncrement);
    }
    if (patch.reinforce === true || typeof newConfidence === "number") {
      const projectedMemory = {
        createdAt: row.created_at,
        accessCount: row.access_count,
        reinforcementCount: row.reinforcement_count + reinforcementIncrement,
        confidence: typeof newConfidence === "number" ? newConfidence : row.confidence
      };
      const newWeight = computeWeight(projectedMemory, 1, {
        decayHalfLifeDays: this.decayHalfLifeDays
      });
      sets.push("weight = ?");
      params.push(newWeight);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    sets.push("updated_at = ?");
    params.push(now);
    params.push(id);
    db.prepare(`UPDATE memories SET ${sets.join(", ")} WHERE id = ?`).run(...params);
    const updated = db.prepare("SELECT * FROM memories WHERE id = ?").get(id);
    if (!updated) {
      throw new MemoryStoreError(`Failed to read back updated memory: ${id}`);
    }
    return rowToMemory(updated);
  }
  /**
   * Read a key from the durable `meta` key-value table. Returns `null` when
   * the key has never been set. Used for rate-limiting and persisted settings
   * that must survive process restarts (e.g. `decay:lastRun`).
   */
  async getMeta(key) {
    const db = this.requireDb();
    const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
    return row ? row.value : null;
  }
  /**
   * Write a key to the durable `meta` key-value table, replacing any existing
   * value for the same key.
   */
  async setMeta(key, value) {
    const db = this.requireDb();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)"
    ).run(key, value);
  }
  /**
   * Recompute every active memory's composite weight and archive any whose
   * weight has dropped below the configured `archiveThreshold`. Call this on a
   * timer in a long-lived app to keep the store from accumulating stale,
   * low-weight memories.
   */
  async decay() {
    const db = this.requireDb();
    const rows = db.prepare(
      `SELECT id, created_at, access_count, reinforcement_count, confidence
         FROM memories WHERE status = 'active'`
    ).all();
    const archiveThreshold = this.archiveThreshold;
    const halfLifeDays = this.decayHalfLifeDays;
    const archiveStmt = db.prepare(
      `UPDATE memories SET status = 'archived', weight = ? WHERE id = ?`
    );
    const updateStmt = db.prepare(`UPDATE memories SET weight = ? WHERE id = ?`);
    for (const row of rows) {
      const weight = computeWeight(
        {
          createdAt: row.created_at,
          accessCount: row.access_count,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: halfLifeDays }
      );
      if (weight < archiveThreshold) {
        archiveStmt.run(weight, row.id);
      } else {
        updateStmt.run(weight, row.id);
      }
    }
  }
  /**
   * Rate-limited decay scheduling. If `intervalHours` have elapsed since the
   * timestamp stored under `lastRunKey` (in the durable `meta` table), runs
   * {@link decay} and records the current time back to `lastRunKey`, returning
   * `true`. Otherwise skips and returns `false`. The timestamp lives in SQLite
   * so the rate-limit persists across process restarts that reopen the same DB
   * file — a fresh MemoryStore reads the same row and won't re-trigger decay
   * within the interval. A missing row is treated as "due", so the first call
   * always runs decay.
   */
  async maybeDecay(lastRunKey, intervalHours) {
    const now = Date.now();
    const lastRunRaw = await this.getMeta(lastRunKey);
    if (lastRunRaw !== null) {
      const lastRun = new Date(lastRunRaw).getTime();
      if (!Number.isNaN(lastRun) && now - lastRun < intervalHours * 60 * 60 * 1e3) {
        return false;
      }
    }
    await this.decay();
    await this.setMeta(lastRunKey, new Date(now).toISOString());
    return true;
  }
  /**
   * Record a metric observation (brain-loop observability).
   * Stores a single row in the metrics table with a ULID and ISO timestamp.
   * Fire-safe: errors are caught and logged to the store's error log, never
   * thrown (metrics must not break the caller — INV-017).
   */
  async recordMetric(name, value, sessionId) {
    if (!this.db) return;
    try {
      const id = generateUlid();
      const recordedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.db.prepare(
        "INSERT INTO metrics (id, metric_name, metric_value, session_id, recorded_at) VALUES (?, ?, ?, ?, ?)"
      ).run(id, name, value, sessionId ?? null, recordedAt);
    } catch {
    }
  }
  /**
   * Aggregate summary of recorded metrics. Returns per-metric_name aggregates:
   * count, sum, avg, latest, latest_at. Optionally filtered by name and/or
   * since (ISO timestamp).
   */
  async getMetricSummary(name, since) {
    if (!this.db) return [];
    let sql = "SELECT metric_name, COUNT(*) as count, SUM(metric_value) as sum, AVG(metric_value) as avg, MAX(metric_value) as latest FROM metrics";
    const conditions = [];
    const params = [];
    if (name) {
      conditions.push("metric_name = ?");
      params.push(name);
    }
    if (since) {
      conditions.push("recorded_at >= ?");
      params.push(since);
    }
    if (conditions.length > 0) {
      sql += " WHERE " + conditions.join(" AND ");
    }
    sql += " GROUP BY metric_name";
    const rows = this.db.prepare(sql).all(...params);
    return rows.map((row) => {
      const latestRow = this.db.prepare(
        "SELECT recorded_at FROM metrics WHERE metric_name = ? ORDER BY recorded_at DESC LIMIT 1"
      ).get(row.metric_name);
      return {
        metric_name: row.metric_name,
        count: row.count,
        sum: row.sum,
        avg: row.avg,
        latest: row.latest,
        latest_at: latestRow?.recorded_at ?? ""
      };
    });
  }
  /**
   * Return the single most-recent metrics row (by recorded_at) whose
   * metric_name matches the given prefix (LIKE 'prefix%'). Returns null if no
   * row matches. Additive: no schema change, no existing method signature
   * change. Used by --doctor to read the latest hook_lands outcome value and
   * the latest session_id (both unreachable via getMetricSummary, whose
   * `latest` field is MAX(metric_value) and returns no session_id).
   *
   * (Synthetic-brain Phase 0 — resolves plan comments 2-C1 + 2-C4.)
   */
  async getLatestMetricRow(prefix) {
    if (!this.db) return null;
    const row = this.db.prepare(
      "SELECT metric_name, metric_value, session_id, recorded_at FROM metrics WHERE metric_name LIKE ? ORDER BY recorded_at DESC LIMIT 1"
    ).get(`${prefix}%`);
    return row ?? null;
  }
  /**
   * Count active memories in the store. Additive — used by the doctor report
   * to determine if sessions have run (memories present = sessions happened).
   * (Synthetic-brain Phase 0.)
   */
  async count() {
    if (!this.db) return 0;
    const row = this.db.prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'").get();
    return row.c;
  }
  /**
   * Return recent metrics rows whose metric_name matches the given prefix
   * (LIKE 'prefix%'), ordered by recorded_at desc, limited to `limit` rows.
   * Used by the memory_why MCP tool to surface recent reflex actions.
   * (Synthetic-brain Phase 7.)
   */
  async getRecentMetricsByPrefix(prefix, limit = 20) {
    if (!this.db) return [];
    const rows = this.db.prepare(
      "SELECT metric_name, metric_value, session_id, recorded_at FROM metrics WHERE metric_name LIKE ? ORDER BY recorded_at DESC LIMIT ?"
    ).all(`${prefix}%`, limit);
    return rows;
  }
  /**
   * Insert a batch of brain events into the `brain_events` table (schema v5).
   * Each event carries its own `emittedAt` timestamp (from the ring buffer)
   * plus an optional `sessionId`. `payload` is JSON-stringified. Returns the
   * number of rows inserted.
   *
   * This is the write side of the synthetic-self Phase 8 event spine. The
   * plugin process emits into an in-RAM ring (zero I/O), then `flush()` calls
   * this in a single batched INSERT from the deliberative path. The UI server
   * process reads the same table concurrently (WAL mode) over SSE.
   *
   * (Synthetic-self Phase 8.)
   */
  async insertBrainEvents(events) {
    if (!this.db || events.length === 0) return 0;
    try {
      const stmt = this.db.prepare(
        "INSERT INTO brain_events (session_id, kind, payload, recorded_at) VALUES (?, ?, ?, ?)"
      );
      let inserted = 0;
      for (const e of events) {
        stmt.run(
          e.sessionId ?? null,
          e.kind,
          JSON.stringify(e.payload),
          e.emittedAt
        );
        inserted++;
      }
      return inserted;
    } catch {
      return 0;
    }
  }
  /**
   * Cap the `brain_events` table: delete rows below `max(seq) - retention`.
   * Called by `flush()` after each batched INSERT. Telemetry tape, not
   * memory — bounded by design.
   *
   * (Synthetic-self Phase 8.)
   */
  async capBrainEvents(retention) {
    if (!this.db || retention <= 0) return 0;
    try {
      const maxRow = this.db.prepare("SELECT MAX(seq) as m FROM brain_events").get();
      const maxSeq = maxRow?.m ?? 0;
      if (maxSeq <= retention) return 0;
      const cutoff = maxSeq - retention;
      const info = this.db.prepare("DELETE FROM brain_events WHERE seq < ?").run(cutoff);
      return info.changes ?? 0;
    } catch {
      return 0;
    }
  }
  /**
   * Read brain events with `seq > afterSeq`, ascending, limited. Used by the
   * UI server's `GET /api/stream` SSE endpoint to tail the event tape.
   *
   * (Synthetic-self Phase 8.)
   */
  async getBrainEvents(afterSeq, limit = 100) {
    if (!this.db) return [];
    const rows = this.db.prepare(
      "SELECT seq, session_id, kind, payload, recorded_at FROM brain_events WHERE seq > ? ORDER BY seq ASC LIMIT ?"
    ).all(afterSeq, limit);
    return rows;
  }
  /**
   * Reconstruct a brain-state snapshot from the event tape for the UI's
   * `GET /api/brain/state` page-load endpoint. No shared RAM required —
   * everything here is derived from `brain_events` + `memories`:
   *   - `lastEventAt`: recorded_at of the most recent brain_event (or null)
   *   - `liveVsStale`: "live" if last event < 30s ago, "stale" if > 5min, else "idle"
   *   - `reflexRuleCount`: count of active `lesson_learned` memories above the
   *     reflex weight floor (0.3) — the rules the reflex cache would load
   *   - `lastArousal`: payload.arousal of the most recent `arousal.change` (or null)
   *   - `lastWmAssembled`: payload of the most recent `wm.assembled` (or null)
   *   - `eventCount`: total rows in `brain_events`
   *
   * (Synthetic-self Phase 8.)
   */
  async getBrainStateSnapshot() {
    if (!this.db) {
      return {
        lastEventAt: null,
        liveVsStale: "empty",
        reflexRuleCount: 0,
        lastArousal: null,
        lastWmAssembled: null,
        eventCount: 0
      };
    }
    const lastRow = this.db.prepare(
      "SELECT recorded_at FROM brain_events ORDER BY seq DESC LIMIT 1"
    ).get();
    const countRow = this.db.prepare("SELECT COUNT(*) as c FROM brain_events").get();
    const eventCount = countRow?.c ?? 0;
    let liveVsStale = "empty";
    let lastEventAt = null;
    if (lastRow?.recorded_at) {
      lastEventAt = lastRow.recorded_at;
      const ms = Date.now() - Date.parse(lastRow.recorded_at);
      if (!Number.isNaN(ms)) {
        if (ms < 3e4) liveVsStale = "live";
        else if (ms > 5 * 6e4) liveVsStale = "stale";
        else liveVsStale = "idle";
      }
    }
    const ruleRow = this.db.prepare(
      "SELECT COUNT(*) as c FROM memories WHERE status = 'active' AND type = 'lesson_learned' AND weight >= 0.3"
    ).get();
    let lastArousal = null;
    const arousalRow = this.db.prepare(
      "SELECT payload FROM brain_events WHERE kind = 'arousal.change' ORDER BY seq DESC LIMIT 1"
    ).get();
    if (arousalRow?.payload) {
      try {
        const p = JSON.parse(arousalRow.payload);
        if (typeof p.arousal === "number") lastArousal = p.arousal;
      } catch {
      }
    }
    let lastWmAssembled = null;
    const wmRow = this.db.prepare(
      "SELECT payload FROM brain_events WHERE kind = 'wm.assembled' ORDER BY seq DESC LIMIT 1"
    ).get();
    if (wmRow?.payload) {
      try {
        lastWmAssembled = JSON.parse(wmRow.payload);
      } catch {
      }
    }
    return {
      lastEventAt,
      liveVsStale,
      reflexRuleCount: ruleRow?.c ?? 0,
      lastArousal,
      lastWmAssembled,
      eventCount
    };
  }
  /**
   * Bloat ratio: fraction of active memories with weight below
   * archiveThreshold. 0.0 on an empty store.
   */
  async getBloatRatio() {
    if (!this.db) return 0;
    const threshold = this.config.archiveThreshold ?? 0.05;
    const total = this.db.prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'").get();
    if (total.c === 0) return 0;
    const bloat = this.db.prepare(
      "SELECT COUNT(*) as c FROM memories WHERE status = 'active' AND weight < ?"
    ).get(threshold);
    return bloat.c / total.c;
  }
  /**
   * Read-only aggregate statistics for the graph browser's sidebar readout:
   * total active memories, counts per type, counts per scope, and total
   * relationships. Does not mutate any row.
   */
  async getStats() {
    const db = this.requireDb();
    const totalMemories = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'").get().c;
    const typeRows = db.prepare(
      "SELECT type, COUNT(*) AS c FROM memories WHERE status = 'active' GROUP BY type"
    ).all();
    const byType = {};
    for (const r of typeRows) byType[r.type] = r.c;
    const projectCount = db.prepare(
      "SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id IS NOT NULL"
    ).get().c;
    const globalCount = db.prepare(
      "SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id IS NULL"
    ).get().c;
    const totalRelationships = db.prepare("SELECT COUNT(*) AS c FROM relationships").get().c;
    return {
      totalMemories,
      byType,
      byScope: { project: projectCount, global: globalCount },
      totalRelationships
    };
  }
  /**
   * Read-only full-text search returning memories ranked by bm25 relevance,
   * WITHOUT bumping `access_count` or recomputing weight (the key difference
   * from {@link recall}, which mutates). Used by the graph browser's text
   * filter so browsing does not distort the decay/recency signals. Returns an
   * empty array for a query with no usable tokens.
   */
  async searchText(query, limit) {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(query);
    if (ftsQuery === "") return [];
    const cap = limit ?? 100;
    const rows = db.prepare(
      `SELECT m.* FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND m.status = 'active'
         ORDER BY bm25(memories_fts) ASC
         LIMIT ?`
    ).all(ftsQuery, cap);
    return rows.map(rowToMemory);
  }
  /**
   * Read-only bulk fetch of all relationships whose `source_id` OR `target_id`
   * is in the supplied `nodeIds` set. Used by the graph browser to draw edges
   * between the currently-visible nodes without N per-node `get()` calls. Does
   * not mutate any row. Returns an empty array for an empty input set.
   */
  async getRelationshipsForNodes(nodeIds) {
    const db = this.requireDb();
    if (nodeIds.length === 0) return [];
    const placeholders = nodeIds.map(() => "?").join(",");
    const rows = db.prepare(
      `SELECT id, source_id, target_id, type, created_at FROM relationships
         WHERE source_id IN (${placeholders}) OR target_id IN (${placeholders})`
    ).all(...nodeIds, ...nodeIds);
    return rows.map((r) => ({
      id: r.id,
      sourceId: r.source_id,
      targetId: r.target_id,
      type: r.type,
      createdAt: r.created_at
    }));
  }
  /** Close the database handle. Safe to call multiple times; no-op if already closed. */
  async close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
  requireDb() {
    if (!this.db) {
      throw new MemoryStoreError("MemoryStore is not initialized. Call init() first.");
    }
    return this.db;
  }
};

// src/version.ts
var VERSION = "0.21.0";

// src/browser/server.ts
var import_node_http = require("http");
var import_node_url = require("url");
var import_node_path3 = require("path");
var import_node_fs3 = require("fs");
var import_meta = {};
var DEFAULT_GRAPH_LIMIT = 500;
var MAX_GRAPH_LIMIT = 2e3;
var MEMORY_TYPES = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
  "self_model"
]);
function getUiDir() {
  const here = (0, import_node_path3.dirname)((0, import_node_url.fileURLToPath)(import_meta.url));
  const candidates = [
    // Built package: dist/browser/static/ui/ (server bundled into dist/bin.js).
    (0, import_node_path3.join)(here, "browser", "static", "ui"),
    // Dev: src/browser/server.ts -> src/browser/static/ui/.
    (0, import_node_path3.join)(here, "static", "ui"),
    // Dev fallback: relative to cwd.
    (0, import_node_path3.join)(process.cwd(), "src", "browser", "static", "ui")
  ];
  for (const p of candidates) {
    if ((0, import_node_fs3.existsSync)((0, import_node_path3.join)(p, "index.html"))) return p;
  }
  throw new Error(
    "realmemory: built UI not found. Run `npm run build:ui` (or `npm run build`) to build the React UI into src/browser/static/ui/."
  );
}
function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("Access-Control-Max-Age", "86400");
}
var MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".map": "application/json; charset=utf-8"
};
function mimeFor(filename) {
  return MIME_TYPES[(0, import_node_path3.extname)(filename).toLowerCase()] ?? "application/octet-stream";
}
function startBrowserServer(store, opts) {
  const uiDir = getUiDir();
  const ownLifecycle = opts.ownLifecycle ?? true;
  const server = (0, import_node_http.createServer)((req, res) => {
    handleRequest(req, res, store, uiDir).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    });
  });
  server.on("error", (err) => {
    if (err?.code === "EADDRINUSE") {
      console.error(
        `[realmemory] browser port ${opts.port} in use; skipping auto-start (use --no-browser to silence)`
      );
      return;
    }
    console.error(`[realmemory] browser server error on port ${opts.port}:`, err);
  });
  server.listen(opts.port, "127.0.0.1", () => {
    console.error(`[realmemory] UI server listening on http://127.0.0.1:${opts.port}`);
  });
  if (ownLifecycle) {
    const shutdown = () => {
      server.close();
      void store.close();
      console.error("[realmemory] UI server stopped");
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
  return server;
}
async function handleRequest(req, res, store, uiDir) {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Content-Length": 0 });
    res.end();
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;
  if (pathname === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (pathname === "/version") {
    sendJson(res, 200, { version: VERSION });
    return;
  }
  if (pathname === "/api/stats") {
    const stats = await store.getStats();
    sendJson(res, 200, stats);
    return;
  }
  if (pathname === "/api/domains") {
    await handleDomains(res, store);
    return;
  }
  if (pathname === "/api/graph") {
    await handleGraph(url, res, store);
    return;
  }
  if (pathname === "/api/metrics") {
    const name = url.searchParams.get("name") ?? void 0;
    const since = url.searchParams.get("since") ?? void 0;
    const summary = await store.getMetricSummary(name, since);
    sendJson(res, 200, summary);
    return;
  }
  if (pathname === "/api/brain/state") {
    const snapshot = await store.getBrainStateSnapshot();
    sendJson(res, 200, snapshot);
    return;
  }
  if (pathname === "/api/stream") {
    handleBrainStream(url, req, res, store);
    return;
  }
  const memoryMatch = pathname.match(/^\/api\/memory\/(.+)$/);
  if (memoryMatch) {
    await handleMemory(memoryMatch[1], res, store);
    return;
  }
  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "Not Found" });
    return;
  }
  const normalizedPath = (0, import_node_path3.normalize)(pathname);
  if (normalizedPath.includes("..")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  const uiRootFiles = [
    "/logo.svg",
    "/boot-reactor.svg",
    "/grid-hex.svg",
    "/nebula-bg.png",
    "/favicon.ico"
  ];
  if (uiRootFiles.includes(normalizedPath)) {
    const filePath = (0, import_node_path3.join)(uiDir, normalizedPath === "/favicon.ico" ? "logo.svg" : normalizedPath.slice(1));
    if ((0, import_node_fs3.existsSync)(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  if (normalizedPath.startsWith("/assets/")) {
    const filePath = (0, import_node_path3.join)(uiDir, normalizedPath.slice(1));
    if ((0, import_node_fs3.existsSync)(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  if (normalizedPath === "/") {
    serveStaticFile(res, (0, import_node_path3.join)(uiDir, "index.html"));
    return;
  }
  serveStaticFile(res, (0, import_node_path3.join)(uiDir, "index.html"));
}
async function handleGraph(url, res, store) {
  const params = url.searchParams;
  let limit = DEFAULT_GRAPH_LIMIT;
  const limitParam = params.get("limit");
  if (limitParam !== null) {
    const parsed = Number.parseInt(limitParam, 10);
    if (Number.isNaN(parsed) || parsed < 0) {
      sendJson(res, 400, { error: "limit must be a non-negative integer" });
      return;
    }
    if (parsed > MAX_GRAPH_LIMIT) {
      sendJson(res, 400, { error: `limit must be <= ${MAX_GRAPH_LIMIT}` });
      return;
    }
    limit = parsed;
  }
  const scopeRaw = params.get("scope") ?? "all";
  if (scopeRaw !== "all" && scopeRaw !== "project" && scopeRaw !== "global") {
    sendJson(res, 400, { error: "scope must be all | project | global" });
    return;
  }
  const scope = scopeRaw;
  const typesRaw = params.get("type");
  const types = typesRaw ? typesRaw.split(",").filter((t) => MEMORY_TYPES.has(t)) : void 0;
  if (typesRaw && types && types.length === 0) {
    sendJson(res, 200, { nodes: [], edges: [] });
    return;
  }
  const tagsRaw = params.get("tags");
  const tags = tagsRaw ? tagsRaw.split(",").filter((t) => t.length > 0) : void 0;
  const domain = params.get("domain") ?? void 0;
  const category = params.get("category") ?? void 0;
  let minWeight;
  const minWeightRaw = params.get("minWeight");
  if (minWeightRaw !== null) {
    minWeight = Number.parseFloat(minWeightRaw);
    if (Number.isNaN(minWeight)) {
      sendJson(res, 400, { error: "minWeight must be a number" });
      return;
    }
  }
  const createdAfter = params.get("createdAfter") ?? void 0;
  const createdBefore = params.get("createdBefore") ?? void 0;
  const q = params.get("q");
  let nodes;
  if (q && q.trim().length > 0) {
    nodes = await store.searchText(q, limit);
    nodes = applyStructuralFilters(nodes, { scope, types, tags, minWeight, createdAfter, createdBefore, domain, category });
    if (nodes.length > limit) nodes = nodes.slice(0, limit);
  } else {
    const result = await store.search({
      scope,
      types,
      tags,
      domain,
      category,
      minWeight,
      createdAfter,
      createdBefore,
      limit,
      offset: 0,
      sortBy: "weight",
      sortOrder: "desc"
    });
    nodes = result.memories;
  }
  const nodeIds = nodes.map((n) => n.id);
  const nodeIdSet = new Set(nodeIds);
  const relationships = await store.getRelationshipsForNodes(nodeIds);
  const edges = relationships.filter((r) => nodeIdSet.has(r.sourceId) && nodeIdSet.has(r.targetId)).map((r) => ({
    id: r.id,
    source: r.sourceId,
    target: r.targetId,
    type: r.type,
    createdAt: r.createdAt
  }));
  sendJson(res, 200, { nodes, edges });
}
function applyStructuralFilters(nodes, f) {
  return nodes.filter((n) => {
    if (f.scope === "global" && n.scope !== "global") return false;
    if (f.scope === "project" && n.scope !== "project") return false;
    if (f.types && f.types.length > 0 && !f.types.includes(n.type)) return false;
    if (f.tags && f.tags.length > 0) {
      if (!f.tags.some((t) => n.tags.includes(t))) return false;
    }
    if (f.domain && n.domain !== f.domain) return false;
    if (f.category && n.category !== f.category) return false;
    if (f.minWeight !== void 0 && n.weight < f.minWeight) return false;
    if (f.createdAfter && n.createdAt < f.createdAfter) return false;
    if (f.createdBefore && n.createdAt > f.createdBefore) return false;
    return true;
  });
}
async function handleDomains(res, store) {
  const result = await store.search({
    scope: "all",
    limit: 2e3,
    offset: 0,
    sortBy: "weight",
    sortOrder: "desc"
  });
  const domainMap = /* @__PURE__ */ new Map();
  for (const m of result.memories) {
    const d = m.domain ?? "uncategorized";
    if (!domainMap.has(d)) domainMap.set(d, { count: 0, types: {}, categories: {} });
    const entry = domainMap.get(d);
    entry.count++;
    entry.types[m.type] = (entry.types[m.type] ?? 0) + 1;
    const cat = m.category ?? "uncategorized";
    entry.categories[cat] = (entry.categories[cat] ?? 0) + 1;
  }
  const domains = Array.from(domainMap.entries()).map(([name, stats]) => ({ name, ...stats })).sort((a, b) => b.count - a.count);
  sendJson(res, 200, { domains, total: result.memories.length });
}
async function handleMemory(id, res, store) {
  try {
    const result = await store.get(id, true);
    sendJson(res, 200, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("not found") || message.includes("MemoryNotFoundError")) {
      sendJson(res, 404, { error: `Memory not found: ${id}` });
      return;
    }
    sendJson(res, 500, { error: message });
  }
}
function handleBrainStream(url, req, res, store) {
  const afterParam = url.searchParams.get("after");
  let after = 0;
  if (afterParam !== null) {
    const parsed = Number.parseInt(afterParam, 10);
    if (!Number.isNaN(parsed) && parsed >= 0) after = parsed;
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    // Disable Nagle for lower latency on localhost.
    "X-Accel-Buffering": "no"
  });
  if (typeof res.flushHeaders === "function") res.flushHeaders();
  let closed = false;
  let heartbeatTimer;
  let pollTimer;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(pollTimer);
    clearInterval(heartbeatTimer);
    try {
      res.end();
    } catch {
    }
  };
  req.on("close", cleanup);
  req.on("error", cleanup);
  heartbeatTimer = setInterval(() => {
    if (closed) return;
    try {
      res.write(":heartbeat\n\n");
    } catch {
      cleanup();
    }
  }, 15e3);
  pollTimer = setInterval(() => {
    if (closed) return;
    void (async () => {
      try {
        const rows = await store.getBrainEvents(after, 100);
        if (rows.length === 0) return;
        for (const row of rows) {
          if (closed) return;
          const data = row.payload || "{}";
          const chunk = `event: ${row.kind}
data: ${data}
id: ${row.seq}

`;
          try {
            res.write(chunk);
          } catch {
            cleanup();
            return;
          }
          after = row.seq;
        }
      } catch {
      }
    })();
  }, 250);
}
function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json)
  });
  res.end(json);
}
function serveStaticFile(res, filePath) {
  try {
    const content = (0, import_node_fs3.readFileSync)(filePath);
    res.writeHead(200, {
      "Content-Type": mimeFor(filePath),
      "Cache-Control": "public, max-age=86400",
      "Content-Length": content.length
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "File not found" });
  }
}

// src/mcp-server.ts
function zodToInputSchema(schema) {
  const json = import_zod.z.toJSONSchema(schema, { io: "input" });
  if (json.type !== "object" || !json.properties) {
    return {
      type: "object",
      properties: {},
      required: []
    };
  }
  delete json.$schema;
  return json;
}
var memoryTypeSchema = import_zod.z.enum([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
]);
var relationshipTypeSchema = import_zod.z.enum([
  "reinforces",
  "contradicts",
  "extends",
  "exception_to",
  "derived_from"
]);
var storeMemorySchema = import_zod.z.object({
  content: import_zod.z.string().describe("The memory content"),
  type: memoryTypeSchema,
  tags: import_zod.z.array(import_zod.z.string()).optional().default([]),
  scope: import_zod.z.enum(["project", "global"]).optional().default("project"),
  domain: import_zod.z.string().optional().describe("Primary technology/topic domain (e.g. 'aws', 'testing', 'opencode')"),
  category: import_zod.z.string().optional().describe("Sub-classification within type (e.g. 'gotcha', 'cost', 'safety', 'process', 'tooling')"),
  source: import_zod.z.object({
    project: import_zod.z.string().optional(),
    session: import_zod.z.string().optional(),
    ref: import_zod.z.string().optional(),
    refType: import_zod.z.enum(["issue", "pr", "adr", "file", "commit", "url"]).optional()
  }).optional().describe("Origin tracking \u2014 where this memory came from"),
  confidence: import_zod.z.number().min(0).max(1).optional().default(0.5),
  relationships: import_zod.z.array(
    import_zod.z.object({
      targetId: import_zod.z.string(),
      type: relationshipTypeSchema
    })
  ).optional().default([]),
  metadata: import_zod.z.record(import_zod.z.string(), import_zod.z.unknown()).optional().default({})
});
var recallSchema = import_zod.z.object({
  query: import_zod.z.string().describe("Natural-language query \u2014 what you want to recall"),
  scope: import_zod.z.enum(["project", "global", "all"]).optional().default("all"),
  limit: import_zod.z.number().optional().default(5),
  threshold: import_zod.z.number().min(0).max(1).optional().default(0.3),
  types: import_zod.z.array(memoryTypeSchema).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional(),
  domain: import_zod.z.string().optional().describe("Filter by domain (e.g. 'aws', 'testing')"),
  traverse: import_zod.z.boolean().optional().default(true)
});
var searchSchema = import_zod.z.object({
  scope: import_zod.z.enum(["project", "global", "all"]).optional().default("all"),
  types: import_zod.z.array(memoryTypeSchema).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional(),
  domain: import_zod.z.string().optional().describe("Filter by domain"),
  category: import_zod.z.string().optional().describe("Filter by category"),
  minWeight: import_zod.z.number().optional(),
  createdAfter: import_zod.z.string().optional(),
  createdBefore: import_zod.z.string().optional(),
  limit: import_zod.z.number().optional().default(20),
  offset: import_zod.z.number().optional().default(0),
  sortBy: import_zod.z.enum(["weight", "created", "updated", "confidence"]).optional().default("weight"),
  sortOrder: import_zod.z.enum(["asc", "desc"]).optional().default("desc")
});
var relateSchema = import_zod.z.object({
  sourceId: import_zod.z.string(),
  targetId: import_zod.z.string(),
  type: relationshipTypeSchema
});
var updateMemorySchema = import_zod.z.object({
  id: import_zod.z.string(),
  content: import_zod.z.string().optional(),
  confidence: import_zod.z.number().min(0).max(1).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional(),
  domain: import_zod.z.string().optional().describe("Update the domain classification"),
  category: import_zod.z.string().optional().describe("Update the category"),
  source: import_zod.z.object({
    project: import_zod.z.string().optional(),
    session: import_zod.z.string().optional(),
    ref: import_zod.z.string().optional(),
    refType: import_zod.z.enum(["issue", "pr", "adr", "file", "commit", "url"]).optional()
  }).optional().describe("Update the source"),
  metadata: import_zod.z.record(import_zod.z.string(), import_zod.z.unknown()).optional(),
  reinforce: import_zod.z.boolean().optional().default(false)
});
var forgetSchema = import_zod.z.object({
  id: import_zod.z.string(),
  hard: import_zod.z.boolean().optional().default(false),
  cascadeRelationships: import_zod.z.boolean().optional().default(true)
});
var listMemoriesSchema = import_zod.z.object({
  scope: import_zod.z.enum(["project", "global", "all"]).optional().default("all"),
  type: memoryTypeSchema.optional(),
  tag: import_zod.z.string().optional(),
  domain: import_zod.z.string().optional().describe("Filter by domain"),
  category: import_zod.z.string().optional().describe("Filter by category"),
  minWeight: import_zod.z.number().optional(),
  limit: import_zod.z.number().optional().default(50),
  offset: import_zod.z.number().optional().default(0)
});
var getMemorySchema = import_zod.z.object({
  id: import_zod.z.string(),
  includeRelationships: import_zod.z.boolean().optional().default(true)
});
var getMetricsSchema = import_zod.z.object({
  name: import_zod.z.string().optional().describe("Filter by metric name (e.g. 'recall_hit'). If omitted, returns all metrics."),
  since: import_zod.z.string().optional().describe("Only include metrics recorded at or after this ISO timestamp.")
});
var memoryWhySchema = import_zod.z.object({
  limit: import_zod.z.number().optional().default(10).describe("Max number of recent reflex actions to return (default 10).")
});
var memoryRecallSchema = import_zod.z.object({
  query: import_zod.z.string().describe("What you want to recall \u2014 natural-language query."),
  limit: import_zod.z.number().optional().default(5),
  threshold: import_zod.z.number().min(0).max(1).optional().default(0.3)
});
var memoryNoteSchema = import_zod.z.object({
  content: import_zod.z.string().describe("The memory content \u2014 what to remember."),
  type: memoryTypeSchema.optional().default("lesson_learned"),
  tags: import_zod.z.array(import_zod.z.string()).optional().default([]),
  confidence: import_zod.z.number().min(0).max(1).optional().default(0.6)
});
function createMcpTools(store) {
  return [
    {
      name: "store_memory",
      description: "Store a new memory. Use when you learn a preference, fact, decision, or lesson worth recalling in future sessions.",
      inputSchema: zodToInputSchema(storeMemorySchema),
      handler: async (args) => store.store(storeMemorySchema.parse(args))
    },
    {
      name: "recall",
      description: "Semantic search for relevant memories. Use at the start of a task to surface prior context, or when you suspect past work is relevant.",
      inputSchema: zodToInputSchema(recallSchema),
      handler: async (args) => store.recall(recallSchema.parse(args))
    },
    {
      name: "search",
      description: "Structured search with filters (scope/type/tags/weight/date). Use when you need a deterministic filtered query, not semantic relevance.",
      inputSchema: zodToInputSchema(searchSchema),
      handler: async (args) => store.search(searchSchema.parse(args))
    },
    {
      name: "relate",
      description: "Create a typed relationship between two memories (reinforces/contradicts/extends/etc). Use when two memories are structurally connected.",
      inputSchema: zodToInputSchema(relateSchema),
      handler: async (args) => {
        const p = relateSchema.parse(args);
        return store.relate(p.sourceId, p.targetId, p.type);
      }
    },
    {
      name: "update_memory",
      description: "Update an existing memory (content, tags, confidence, metadata, reinforce). Use reinforce:true instead of re-storing when you see a near-duplicate.",
      inputSchema: zodToInputSchema(updateMemorySchema),
      handler: async (args) => {
        const p = updateMemorySchema.parse(args);
        return store.update(p.id, p);
      }
    },
    {
      name: "forget",
      description: "Archive or hard-delete a memory. Use when a memory is wrong, stale, or should no longer surface.",
      inputSchema: zodToInputSchema(forgetSchema),
      handler: async (args) => {
        const p = forgetSchema.parse(args);
        return store.forget(p.id, p.hard);
      }
    },
    {
      name: "list_memories",
      description: "Browse memories with pagination and filters. Use for a broad overview, not relevance matching.",
      inputSchema: zodToInputSchema(listMemoriesSchema),
      handler: async (args) => store.list(listMemoriesSchema.parse(args))
    },
    {
      name: "get_memory",
      description: "Get a single memory by ID (with relationships). Use when you have a specific ID and want the full record.",
      inputSchema: zodToInputSchema(getMemorySchema),
      handler: async (args) => {
        const p = getMemorySchema.parse(args);
        return store.get(p.id, p.includeRelationships);
      }
    },
    {
      name: "get_metrics",
      description: "Query brain-loop metrics (recall_hit_rate, correction_retention, duplicate_rate, memory_bloat_ratio, preference_compliance). Returns per-metric aggregates: count, sum, avg, latest, latest_at.",
      inputSchema: zodToInputSchema(getMetricsSchema),
      handler: async (args) => {
        const p = getMetricsSchema.parse(args);
        return store.getMetricSummary(p.name, p.since);
      }
    },
    // Synthetic-brain Phase 7: native memory tools
    {
      name: "memory_why",
      description: "Introspect on why the memory system recently blocked, rewrote, or warned about a tool call. Returns recent reflex actions (block/rewrite/warn/override) with the source memory IDs, action types, and timestamps. Use this when a tool call was blocked or modified and you want to understand why.",
      inputSchema: zodToInputSchema(memoryWhySchema),
      handler: async (args) => {
        const p = memoryWhySchema.parse(args);
        const prefixes = ["reflex_block:", "reflex_rewrite:", "reflex_fire:", "reflex_override:"];
        const all = [];
        for (const prefix of prefixes) {
          const rows = await store.getRecentMetricsByPrefix(prefix, p.limit);
          all.push(...rows);
        }
        all.sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));
        return all.slice(0, p.limit).map((r) => {
          const [_, memoryId] = r.metric_name.split(":");
          const action = r.metric_name.split(":")[0].replace("reflex_", "");
          return {
            action,
            memoryId,
            sessionId: r.session_id,
            recordedAt: r.recorded_at
          };
        });
      }
    },
    {
      name: "memory_recall",
      description: "Deliberately search your memory for relevant context. Use when the injected working-memory window wasn't enough and you need to recall something specific from past sessions.",
      inputSchema: zodToInputSchema(memoryRecallSchema),
      handler: async (args) => {
        const p = memoryRecallSchema.parse(args);
        return store.recall({
          query: p.query,
          scope: "all",
          limit: p.limit,
          threshold: p.threshold,
          traverse: true
        });
      }
    },
    {
      name: "memory_note",
      description: 'Explicitly remember something for future sessions. Use when you want to store a lesson, preference, or fact \u2014 "remember this" as a deliberate act.',
      inputSchema: zodToInputSchema(memoryNoteSchema),
      handler: async (args) => {
        const p = memoryNoteSchema.parse(args);
        return store.store({
          content: p.content,
          type: p.type,
          scope: "project",
          confidence: p.confidence,
          tags: p.tags
        });
      }
    }
  ];
}
var SERVER_NAME = "realmemory";
async function startMcpServer(config, opts) {
  const mergedConfig = config ?? loadConfig();
  const ownLifecycle = opts?.ownLifecycle ?? false;
  const store = new MemoryStore(mergedConfig);
  await store.init();
  const tools = createMcpTools(store);
  const server = new import_server.Server(
    { name: SERVER_NAME, version: VERSION },
    { capabilities: { tools: {} } }
  );
  server.setRequestHandler(import_types.ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema
    }))
  }));
  server.setRequestHandler(import_types.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const tool = tools.find((t) => t.name === name);
    if (!tool) {
      return {
        content: [{ type: "text", text: `Error: unknown tool: ${name}` }],
        isError: true
      };
    }
    try {
      const result = await tool.handler(args ?? {});
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error: ${message}` }],
        isError: true
      };
    }
  });
  const transport = new import_stdio.StdioServerTransport();
  await server.connect(transport);
  let browserServer;
  if (mergedConfig.autoStartBrowser !== false) {
    try {
      browserServer = startBrowserServer(store, {
        port: 9333,
        ownLifecycle: false
        // the MCP server owns the lifecycle and the shared store
      });
    } catch (err) {
      console.error("[realmemory] browser side channel failed to start:", err);
    }
  }
  if (ownLifecycle) {
    const shutdown = async () => {
      try {
        browserServer?.close();
      } catch {
      }
      try {
        await store.close();
      } catch {
      }
      process.exit(0);
    };
    process.on("SIGINT", () => void shutdown());
    process.on("SIGTERM", () => void shutdown());
  }
}

// src/hook-probe.ts
var ALWAYS_FIRE_HOOKS = [
  "event:session.created",
  "event:session.idle",
  "chat.message",
  "experimental.chat.system.transform",
  "chat.params"
];
var CONDITIONAL_HOOKS = [
  "tool.execute.after",
  "experimental.session.compacting",
  "tool.execute.before",
  "tool.definition"
];
var PROBED_HOOKS = [...ALWAYS_FIRE_HOOKS, ...CONDITIONAL_HOOKS];
var TRANSFORM_HOOK = "experimental.chat.system.transform";
var FALLBACK_NOTICE = `DEGRADED: experimental.chat.system.transform fires and output.system is
observable in the transcript, but the sentinel did not land. The hook's
mutation is being dropped downstream.
Fallback delivery path:
  1. Ensure the realmemory MCP server is registered in your OpenCode config
     (it exposes the \`recall\` and \`store_memory\` tools \u2014 the agent can call
     them directly, bypassing the transform hook).
  2. Add this line to your project's AGENTS.md (or the
     MEMORY.md convention):

       At session start and before any non-trivial task, call the realmemory
       \`recall\` tool with the project path as the query, and act on the
       returned memories.

  3. Re-run \`realmemory-mcp --doctor\` after a host upgrade to re-check.`;
var UNVERIFIABLE_NOTICE = `UNVERIFIABLE: this host does not persist system-prompt content in the session
transcript (only user/assistant messages are stored \u2014 recorded as
host_capability:persists-system-content=0). The probe can prove the hook FIRED
and that output.system was MUTATED, but cannot prove the mutation reached the
LLM's context. To verify landing manually: trigger a realmemory recall, then
ask the agent whether it sees the recalled memory in its context. A Phase-1+
mechanism (sentinel-echo: instruct the model to echo the probe token in its
first reply) would make landing observable on this host.`;
var FETCH_FAILED_NOTICE = `FETCH-FAILED: the transform hook fired and a sentinel was pushed, but the
session.idle transcript fetch returned no data (the client was unavailable
or the transcript was too thin). Landing could not be evaluated. Re-run
\`realmemory-mcp --doctor\` after another session.`;
async function getDoctorReport(store) {
  const summary = await store.getMetricSummary();
  if (summary.length === 0) {
    const memCount2 = await store.count();
    if (memCount2 === 0) {
      const rows2 = PROBED_HOOKS.map((hook) => ({
        hook,
        conditional: CONDITIONAL_HOOKS.includes(hook),
        fires: "no",
        fireCount: 0,
        lastSeen: null,
        lands: hook === TRANSFORM_HOOK ? "unverified" : "na",
        hostVersion: null,
        degraded: false
      }));
      return {
        rows: rows2,
        degraded: false,
        inconclusive: true,
        fallbackNotice: null,
        unverifiableNotice: null,
        fetchFailedNotice: null
      };
    }
  }
  const fireCounts = /* @__PURE__ */ new Map();
  for (const row of summary) {
    if (row.metric_name.startsWith("hook_fired:")) {
      fireCounts.set(row.metric_name, { count: row.count, latestAt: row.latest_at });
    }
  }
  const landsRow = await store.getLatestMetricRow("hook_lands:");
  let lands = "unverified";
  if (landsRow) {
    const v = landsRow.metric_value;
    if (v === 1) lands = "yes";
    else if (v === 0) lands = "no";
    else if (v === -1) lands = "unverifiable";
    else if (v === -2) lands = "fetch-failed";
  }
  const versionRow = await store.getLatestMetricRow("host_version:");
  const hostVersion = versionRow ? versionRow.metric_name.replace("host_version:", "") : null;
  const hasAlwaysFireEvidence = ALWAYS_FIRE_HOOKS.some(
    (h) => (fireCounts.get(`hook_fired:${h}`)?.count ?? 0) > 0
  );
  const rows = PROBED_HOOKS.map((hook) => {
    const isConditional = CONDITIONAL_HOOKS.includes(hook);
    const fc = fireCounts.get(`hook_fired:${hook}`);
    const count = fc?.count ?? 0;
    const lastSeen = fc?.latestAt || null;
    let fires;
    if (count > 0) {
      fires = "yes";
    } else if (isConditional) {
      fires = "no-evidence";
    } else {
      fires = "no";
    }
    const hookLands = hook === TRANSFORM_HOOK ? lands : "na";
    const degraded2 = hook === TRANSFORM_HOOK && lands === "no";
    return {
      hook,
      conditional: isConditional,
      fires,
      fireCount: count,
      lastSeen,
      lands: hookLands,
      hostVersion,
      degraded: degraded2
    };
  });
  const transformDegraded = lands === "no";
  const alwaysFireSilent = !hasAlwaysFireEvidence && summary.some(
    (r) => !r.metric_name.startsWith("hook_fired:") && !r.metric_name.startsWith("host_version:")
  );
  const sessionEvidenceMetrics = summary.filter(
    (r) => !r.metric_name.startsWith("hook_fired:") && !r.metric_name.startsWith("host_version:") && !r.metric_name.startsWith("hook_lands:") && !r.metric_name.startsWith("host_capability:")
  );
  const memCount = await store.count();
  const hasSessionEvidence = sessionEvidenceMetrics.length > 0 || memCount > 0;
  const silentAlwaysFire = ALWAYS_FIRE_HOOKS.some(
    (h) => (fireCounts.get(`hook_fired:${h}`)?.count ?? 0) === 0
  );
  const zeroFiresDegraded = hasSessionEvidence && silentAlwaysFire;
  const degraded = transformDegraded || zeroFiresDegraded;
  return {
    rows,
    degraded,
    inconclusive: false,
    fallbackNotice: transformDegraded ? FALLBACK_NOTICE : null,
    unverifiableNotice: lands === "unverifiable" ? UNVERIFIABLE_NOTICE : null,
    fetchFailedNotice: lands === "fetch-failed" ? FETCH_FAILED_NOTICE : null
  };
}
async function printDoctorTable(store, stdout = process.stdout) {
  const report = await getDoctorReport(store);
  const versionRow = await store.getLatestMetricRow("host_version:");
  const hostVersion = versionRow ? versionRow.metric_name.replace("host_version:", "") : "unknown";
  const sessionRow = await store.getLatestMetricRow("hook_fired:");
  const sessionId = sessionRow?.session_id ?? "none";
  stdout.write("realmemory doctor \u2014 hook probe report\n");
  stdout.write(`host version: ${hostVersion}
`);
  stdout.write(`session: ${sessionId}

`);
  stdout.write(
    "hook                                          fires        count   last-seen             lands\n"
  );
  for (const row of report.rows) {
    const hookPad = row.hook.padEnd(44);
    const firesStr = row.fires.padEnd(12);
    const countStr = String(row.fireCount).padEnd(7);
    const lastSeen = row.lastSeen ?? "\u2014";
    const lastSeenPad = lastSeen.padEnd(21);
    const landsStr = row.lands;
    stdout.write(`${hookPad} ${firesStr} ${countStr} ${lastSeenPad} ${landsStr}
`);
  }
  stdout.write("\n");
  if (report.inconclusive) {
    stdout.write(
      "NO DATA \u2014 no metric rows found. Run at least one real session with the\n"
    );
    stdout.write(
      "realmemory plugin loaded, then re-run `realmemory-mcp --doctor`.\n"
    );
    return 3;
  }
  if (report.fallbackNotice) {
    stdout.write(report.fallbackNotice + "\n");
  }
  if (report.unverifiableNotice) {
    stdout.write(report.unverifiableNotice + "\n");
  }
  if (report.fetchFailedNotice) {
    stdout.write(report.fetchFailedNotice + "\n");
  }
  if (report.degraded && !report.fallbackNotice) {
    const silentHooks = report.rows.filter((r) => r.fires === "no" && !r.conditional).map((r) => r.hook);
    if (silentHooks.length > 0) {
      stdout.write(
        `
DEGRADED: the following always-fire hooks registered 0 fires despite
`
      );
      stdout.write(
        `evidence of real sessions (${silentHooks.length} of ${ALWAYS_FIRE_HOOKS.length}):
`
      );
      for (const h of silentHooks) {
        stdout.write(`  - ${h}
`);
      }
      stdout.write(
        "The host is silently discarding these hook keys \u2014 the issue-#28 failure mode.\n"
      );
      stdout.write(
        'Fallback delivery path: "these hooks are not firing \u2014 file an issue or\n'
      );
      stdout.write(
        're-run `realmemory-mcp --doctor` after a session with the instrumented plugin."\n'
      );
    }
  }
  if (report.degraded) return 2;
  try {
    const sixtySecondsAgo = new Date(Date.now() - 6e4).toISOString();
    const recentEvents = await store.getBrainEvents(0, 1e3);
    const eventsLastMin = recentEvents.filter(
      (e) => e.recorded_at >= sixtySecondsAgo
    ).length;
    const totalEvents = recentEvents.length;
    const metricsSummary = await store.getMetricSummary();
    const recallHit = metricsSummary.find((m) => m.metric_name === "recall_hit");
    const recallMiss = metricsSummary.find((m) => m.metric_name === "recall_miss");
    const hitCount = recallHit?.count ?? 0;
    const missCount = recallMiss?.count ?? 0;
    const totalRecall = hitCount + missCount;
    const recallHitRate = totalRecall > 0 ? hitCount / totalRecall : 0;
    stdout.write("\n\u2500\u2500 event spine (synthetic-self Phase 8) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\n");
    stdout.write(`brain_events total:     ${totalEvents}
`);
    stdout.write(`events last 60s:        ${eventsLastMin}/min
`);
    stdout.write(`recall_hit_rate:        ${recallHitRate.toFixed(2)} (${hitCount} hits / ${missCount} misses)`);
    if (totalRecall === 0) {
      stdout.write(" \u2014 no recall data yet (run a session with injected memories)");
    } else if (recallHitRate === 0 && missCount > 0) {
      stdout.write(" \u2014 WARNING: recall_miss > 0 but recall_hit = 0 (dead-metric signature?)");
    } else {
      stdout.write(" \u2014 replies that followed a recall, not proof the memories were used");
    }
    stdout.write("\n");
    stdout.write("dropped/flush-lag:      plugin-process-only (see /brain LIVE badge)\n");
  } catch {
  }
  return 0;
}

// src/traits.ts
var BASELINE_TRAITS = {
  caution: 0.5,
  curiosity: 0.5,
  skepticism: 0.5,
  tenacity: 0.5,
  thoroughness: 0.5,
  tempo: 0.5
};
var TRAITS_META_KEY = "traits:v1";
function baselineTraits() {
  return { ...BASELINE_TRAITS };
}
async function saveTraits(store, traits) {
  try {
    await store.setMeta(TRAITS_META_KEY, JSON.stringify(traits));
  } catch {
  }
}
async function resetTraits(store) {
  const baseline = baselineTraits();
  await saveTraits(store, baseline);
  return baseline;
}
function parseResetScope(args) {
  for (const a of args) {
    if (a === "--reset-self" || a === "--reset-self=all") return "all";
    if (a === "--reset-self=traits" || a === "--traits") return "traits";
    if (a === "--reset-self=affect" || a === "--affect") return "affect";
    if (a === "--reset-self=identity" || a === "--identity") return "identity";
  }
  return null;
}

// src/affect.ts
var AFFECT_META_KEY = "affect:v1";
function emptyAffect() {
  return {};
}
async function saveAffect(store, state) {
  try {
    await store.setMeta(AFFECT_META_KEY, JSON.stringify(state));
  } catch {
  }
}
async function resetAffect(store) {
  const empty = emptyAffect();
  await saveAffect(store, empty);
  return empty;
}

// src/clean-noise.ts
var CLEAN_NOISE_MARK = "clean-noise";
var EXAMPLES_PER_KIND = 3;
async function cleanNoise(store, opts) {
  const write = opts.write ?? ((line) => console.log(line));
  if (opts.dbPath) write(`Database: ${opts.dbPath}`);
  const total = await store.count();
  const noise = await store.findNoise();
  if (noise.length === 0) {
    write(`No noise found in ${total} active memories.`);
    return { found: 0, archived: 0 };
  }
  const percent = Math.round(100 * noise.length / total);
  write(`${noise.length} of ${total} active memories (${percent}%) are noise written by older versions:`);
  const byKind = /* @__PURE__ */ new Map();
  for (const n of noise) byKind.set(n.kind, [...byKind.get(n.kind) ?? [], n]);
  for (const [kind, rows] of [...byKind].sort((a, b) => b[1].length - a[1].length)) {
    write("");
    write(`  ${rows.length} \xD7 ${NOISE_LABELS[kind]}`);
    for (const { memory } of rows.slice(0, EXAMPLES_PER_KIND)) {
      write(`      [${memory.weight.toFixed(2)}] ${memory.content.replace(/\s+/g, " ").slice(0, 100)}`);
    }
    if (rows.length > EXAMPLES_PER_KIND) write(`      \u2026 and ${rows.length - EXAMPLES_PER_KIND} more`);
  }
  write("");
  if (!opts.apply) {
    write("Dry run: nothing was changed. Re-run with --clean-noise --apply to archive these rows.");
    return { found: noise.length, archived: 0 };
  }
  const archived = await store.archiveMany(noise.map((n) => n.memory.id), CLEAN_NOISE_MARK);
  write(`Archived ${archived} rows. ${total - archived} active memories remain. Nothing was deleted; to undo:`);
  write(
    `  sqlite3 ${opts.dbPath ?? "<database>"} "UPDATE memories SET status='active' WHERE status='archived' AND json_extract(metadata,'$.archivedBy')='${CLEAN_NOISE_MARK}'"`
  );
  return { found: noise.length, archived };
}

// src/bin.ts
function parseArgs(argv) {
  let ui2 = false;
  let port2 = 9333;
  let noBrowser2 = false;
  let doctor2 = false;
  let resetSelf2 = null;
  let clean = false;
  let apply = false;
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
    } else if (a === "--clean-noise") {
      clean = true;
    } else if (a === "--apply") {
      apply = true;
    }
  }
  resetSelf2 = parseResetScope(argv);
  return { ui: ui2, port: port2, noBrowser: noBrowser2, doctor: doctor2, resetSelf: resetSelf2, cleanNoise: clean ? { apply } : null };
}
var { ui, port, noBrowser, doctor, resetSelf, cleanNoise: cleanNoiseMode } = parseArgs(process.argv);
if (resetSelf) {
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
} else if (cleanNoiseMode) {
  const config = { ...loadConfig(), embeddingModel: null };
  const store = new MemoryStore(config);
  store.init().then(() => cleanNoise(store, { ...cleanNoiseMode, dbPath: config.storagePath })).then(() => store.close()).then(() => {
    process.exit(0);
  }).catch((err) => {
    console.error(
      `realmemory clean-noise: ${err instanceof Error ? err.message : String(err)}`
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
  store.init().then(() => startBrowserServer(store, { port })).catch((err) => {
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  parseArgs
});
