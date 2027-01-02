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

// src/index.ts
var index_exports = {};
__export(index_exports, {
  DuplicateRelationshipError: () => DuplicateRelationshipError,
  InvalidConfidenceError: () => InvalidConfidenceError,
  InvalidTypeError: () => InvalidTypeError,
  MemoryNotFoundError: () => MemoryNotFoundError,
  MemoryStore: () => MemoryStore,
  MemoryStoreError: () => MemoryStoreError,
  NotImplementedError: () => NotImplementedError,
  RecallEngine: () => RecallEngine,
  SelfRelationshipError: () => SelfRelationshipError,
  VERSION: () => VERSION,
  classifyIntent: () => classifyIntent,
  computeFrequencyFactor: () => computeFrequencyFactor,
  computeRecencyFactor: () => computeRecencyFactor,
  computeWeight: () => computeWeight,
  cosineSimilarity: () => cosineSimilarity,
  createEmbeddingProvider: () => createEmbeddingProvider,
  createMcpTools: () => createMcpTools,
  deriveProjectId: () => deriveProjectId,
  dynamicLimit: () => dynamicLimit,
  embeddingFromBuffer: () => embeddingFromBuffer,
  embeddingToBuffer: () => embeddingToBuffer,
  evaluateDelta: () => evaluateDelta,
  isHighSignal: () => isHighSignal,
  loadConfig: () => loadConfig,
  scrubSecrets: () => scrubSecrets,
  startMcpServer: () => startMcpServer,
  validateConfig: () => validateConfig
});
module.exports = __toCommonJS(index_exports);

// src/version.ts
var VERSION = "0.20.2";

// src/errors.ts
var NotImplementedError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "NotImplementedError";
  }
};
var MemoryStoreError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "MemoryStoreError";
  }
};
var MemoryNotFoundError = class extends MemoryStoreError {
  constructor(id2) {
    super(`Memory not found: ${id2}`);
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
  constructor(id2) {
    super(`Cannot create relationship from a memory to itself: ${id2}`);
    this.name = "SelfRelationshipError";
  }
};

// src/store.ts
var import_node_fs2 = require("fs");
var import_node_path2 = require("path");
var import_node_os2 = require("os");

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
var SCHEMA_V6 = `
CREATE TABLE IF NOT EXISTS memory_events (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  reason      TEXT,
  actor       TEXT NOT NULL DEFAULT 'ui',
  detail      TEXT NOT NULL DEFAULT '{}',
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memory_events_memory ON memory_events(memory_id);

CREATE TABLE IF NOT EXISTS recall_traces (
  id             TEXT PRIMARY KEY,
  query          TEXT NOT NULL,
  scope          TEXT NOT NULL,
  project_id     TEXT,
  origin         TEXT NOT NULL DEFAULT 'ui',
  mode           TEXT NOT NULL,
  eligible_count INTEGER NOT NULL DEFAULT 0,
  threshold      REAL,
  limit_n        INTEGER,
  candidates     TEXT NOT NULL DEFAULT '[]',
  selected       TEXT NOT NULL DEFAULT '[]',
  related        TEXT NOT NULL DEFAULT '[]',
  context        TEXT NOT NULL DEFAULT '',
  side_effects   TEXT NOT NULL DEFAULT '{}',
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recall_traces_created ON recall_traces(created_at);

CREATE TABLE IF NOT EXISTS consolidation_runs (
  id          TEXT PRIMARY KEY,
  scope       TEXT NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL,
  method      TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  created_at  TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL,
  lineage         TEXT NOT NULL,
  version         INTEGER NOT NULL DEFAULT 1,
  status          TEXT NOT NULL DEFAULT 'candidate',
  kind            TEXT NOT NULL DEFAULT 'procedural',
  title           TEXT NOT NULL,
  pattern         TEXT NOT NULL DEFAULT '',
  when_text       TEXT NOT NULL DEFAULT '',
  then_text       TEXT NOT NULL DEFAULT '',
  steps           TEXT NOT NULL DEFAULT '[]',
  scope           TEXT NOT NULL DEFAULT 'project',
  project_id      TEXT,
  domain          TEXT,
  source_ids      TEXT NOT NULL DEFAULT '[]',
  evidence        TEXT NOT NULL DEFAULT '[]',
  counterexamples TEXT NOT NULL DEFAULT '[]',
  exceptions      TEXT NOT NULL DEFAULT '[]',
  issues          TEXT NOT NULL DEFAULT '[]',
  memory_id       TEXT,
  run_id          TEXT,
  supersedes      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_knowledge_lineage ON knowledge(lineage);
CREATE INDEX IF NOT EXISTS idx_knowledge_status ON knowledge(status);

CREATE TABLE IF NOT EXISTS eval_runs (
  id               TEXT PRIMARY KEY,
  status           TEXT NOT NULL,
  task_set         TEXT NOT NULL,
  task_set_version TEXT NOT NULL,
  config           TEXT NOT NULL DEFAULT '{}',
  snapshot         TEXT NOT NULL DEFAULT '{}',
  summary          TEXT NOT NULL DEFAULT '{}',
  error            TEXT,
  created_at       TEXT NOT NULL,
  finished_at      TEXT
);

CREATE TABLE IF NOT EXISTS eval_cases (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL,
  case_id     TEXT NOT NULL,
  family      TEXT NOT NULL,
  condition   TEXT NOT NULL,
  status      TEXT NOT NULL,
  passed      INTEGER,
  output      TEXT,
  retrieved   TEXT NOT NULL DEFAULT '[]',
  grade       TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  started_at  TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_eval_cases_run ON eval_cases(run_id);
`;
var SCHEMA_V7 = `
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'codebase',
  purpose     TEXT NOT NULL DEFAULT '',
  root_hint   TEXT,
  git_remote  TEXT,
  settings    TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_aliases (
  alias       TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  kind        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_aliases_project ON project_aliases(project_id);

CREATE TABLE IF NOT EXISTS agent_profiles (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  slug        TEXT NOT NULL,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT '',
  principles  TEXT NOT NULL DEFAULT '[]',
  preferences TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE(project_id, slug)
);

CREATE TABLE IF NOT EXISTS access_tokens (
  id           TEXT PRIMARY KEY,
  label        TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  project_id   TEXT,
  profile_slug TEXT,
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);

CREATE TABLE IF NOT EXISTS ingest_jobs (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  status      TEXT NOT NULL,
  options     TEXT NOT NULL DEFAULT '{}',
  progress    TEXT NOT NULL DEFAULT '{}',
  result      TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  created_at  TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS agent_sessions (
  id           TEXT PRIMARY KEY,
  project_id   TEXT,
  profile_slug TEXT,
  client       TEXT,
  token_id     TEXT,
  via          TEXT NOT NULL DEFAULT 'local',
  started_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ended_at     TEXT,
  calls        INTEGER NOT NULL DEFAULT 0
);
`;
var SCHEMA_V8 = `
ALTER TABLE agent_sessions ADD COLUMN first_call_at TEXT;
ALTER TABLE agent_sessions ADD COLUMN last_tool TEXT;
`;
var SCHEMA_V9 = `
ALTER TABLE memories ADD COLUMN last_used_at TEXT;
UPDATE memories SET last_used_at = updated_at WHERE access_count > 0 OR reinforcement_count > 0;
`;
var SCHEMA_V10 = `
CREATE TABLE IF NOT EXISTS deliveries (
  id           TEXT PRIMARY KEY,
  tool         TEXT NOT NULL,
  session_id   TEXT NOT NULL,
  run          TEXT,
  call_id      TEXT,
  project_id   TEXT,
  profile_slug TEXT,
  client       TEXT,
  trace_id     TEXT,
  memories     TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deliveries_created ON deliveries(created_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_call ON deliveries(call_id);
`;
var MIGRATIONS = {
  1: SCHEMA_V1,
  2: SCHEMA_V2,
  3: SCHEMA_V3,
  4: SCHEMA_V4,
  5: SCHEMA_V5,
  6: SCHEMA_V6,
  7: SCHEMA_V7,
  8: SCHEMA_V8,
  9: SCHEMA_V9,
  10: SCHEMA_V10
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
  const now3 = Date.now();
  let rand;
  if (now3 === lastTime) {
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
  lastTime = now3;
  lastRand = rand;
  let id2 = "";
  let ts = now3;
  for (let i = TIME_LEN - 1; i >= 0; i--) {
    const mod = ts % 32;
    id2 = ENCODE[mod] + id2;
    ts = Math.floor(ts / 32);
  }
  for (let i = 0; i < RAND_LEN; i++) {
    id2 += ENCODE[rand[i]];
  }
  return id2;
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
function recallScore(relevance, weight) {
  return clamp01(relevance) * clamp01(weight) ** 0.3;
}
function computeRecencyFactor(createdAt, decayDays, now3 = /* @__PURE__ */ new Date()) {
  const ageMs = now3.getTime() - new Date(createdAt).getTime();
  const ageDays = ageMs / (1e3 * 60 * 60 * 24);
  return Math.exp(-ageDays / decayDays);
}
function computeFrequencyFactor(accessCount, reinforcementCount) {
  const maxExpected = 100;
  const ratio = Math.log(1 + accessCount + reinforcementCount) / Math.log(1 + maxExpected);
  return clamp01(0.5 + 0.5 * ratio);
}
function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

// src/lexical.ts
var FILLER = new Set(
  "a an the this that these those is are was were be been being am i you he she it we they my your his her its our their me him us them do does did has have had should would could can will must please also just very really so".split(" ")
);
var QUALIFIERS = new Set(
  "not no never none without cannot except unless only until if when while stop avoid".split(" ")
);
var ORDERED = new Set("before after over under than instead rather from to then into".split(" "));
function words(text) {
  return (text.toLowerCase().replace(/[\u2018\u2019]/g, "'").match(/[\p{L}\p{N}]+(?:['.][\p{L}\p{N}]+)*/gu) ?? []).map((w) => w.endsWith("n't") ? "not" : w).filter((w) => !FILLER.has(w)).map((w) => w.length > 3 && /[^s\d]s$/.test(w) ? w.slice(0, -1) : w);
}
function addsNothing(next, prev) {
  const a = words(next);
  const b = words(prev);
  if (a.length === 0) return next.trim() === prev.trim();
  const known = new Set(b);
  if (a.some((w) => !known.has(w))) return false;
  const qualifiers = (t) => t.filter((w) => QUALIFIERS.has(w)).join(" ");
  if (qualifiers(a) !== qualifiers(b)) return false;
  if (![...a, ...b].some((w) => QUALIFIERS.has(w) || ORDERED.has(w) || /\d/.test(w))) return true;
  let i = 0;
  for (const w of b) if (i < a.length && w === a[i]) i++;
  return i === a.length;
}
function containsStatement(outer, inner) {
  const norm = (t) => t.trim().toLowerCase();
  const o = norm(outer);
  const i = norm(inner);
  if (i.length <= 20) return o === i;
  for (let at = o.indexOf(i); at !== -1; at = o.indexOf(i, at + 1)) {
    const before2 = o.slice(0, at).trimEnd();
    const after = o.slice(at + i.length);
    const startsClean = before2 === "" || /[.!?:;]$/.test(before2) || /\n\s*$/.test(o.slice(0, at));
    const endsClean = after.trim() === "" || /^\s*[.!?\n]/.test(after) || /[.!?]$/.test(i) && /^\s/.test(after);
    if (startsClean && endsClean) return true;
  }
  return false;
}

// src/lifecycle.ts
var DEWEIGHT_FACTOR = 0.6;
var MIN_CONFIDENCE = 0.05;
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function snapshot(m) {
  return {
    weight: Number(m.weight.toFixed(4)),
    confidence: Number(m.confidence.toFixed(4)),
    status: m.status,
    reinforcementCount: m.reinforcementCount
  };
}
function recordEvent(db, memoryId, action, reason, detail = {}, actor = "ui") {
  db.prepare(
    "INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(memoryId, action, reason, actor, JSON.stringify(detail), nowIso());
}
function listEvents(db, memoryId, limit = 100) {
  const rows = db.prepare(
    "SELECT seq, memory_id, action, reason, actor, detail, recorded_at FROM memory_events WHERE memory_id = ? ORDER BY seq DESC LIMIT ?"
  ).all(memoryId, limit);
  return rows.map(rowToEvent);
}
function recentEvents(db, limit = 200) {
  const rows = db.prepare(
    "SELECT seq, memory_id, action, reason, actor, detail, recorded_at FROM memory_events ORDER BY seq DESC LIMIT ?"
  ).all(limit);
  return rows.map(rowToEvent);
}
function trueActor(actor, action, reason) {
  if (actor !== "ui" || !reason) return actor;
  const named = reason.match(/^(?:correction|linked|confirmed) by (agent:.+)$/) ?? (action === "archive" ? reason.match(/\((agent:[^()]+)\)$/) : null);
  if (named) return named[1];
  return action === "deweight" && /^superseded by [0-9A-Z]{26}$/.test(reason) ? "agent" : actor;
}
function rowToEvent(r) {
  let detail = {};
  try {
    detail = JSON.parse(String(r.detail ?? "{}"));
  } catch {
    detail = {};
  }
  const action = String(r.action);
  const reason = r.reason ?? null;
  return {
    seq: Number(r.seq),
    memoryId: String(r.memory_id),
    action,
    reason,
    actor: trueActor(String(r.actor ?? "ui"), action, reason),
    detail,
    recordedAt: String(r.recorded_at)
  };
}
function readAnyMemory(store, id2) {
  const db = store.connection();
  const row = db.prepare("SELECT * FROM memories WHERE id = ?").get(id2);
  if (!row) return null;
  const parse = (v, d) => {
    try {
      return JSON.parse(String(v));
    } catch {
      return d;
    }
  };
  return {
    id: String(row.id),
    content: String(row.content),
    type: row.type,
    scope: row.scope,
    domain: row.domain ?? void 0,
    category: row.category ?? void 0,
    source: parse(row.source, {}),
    tags: parse(row.tags, []),
    weight: Number(row.weight),
    confidence: Number(row.confidence),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    accessCount: Number(row.access_count),
    reinforcementCount: Number(row.reinforcement_count),
    metadata: parse(row.metadata, {}),
    status: row.status
  };
}
function requireReason(reason) {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (!r) throw new MemoryStoreError("A reason is required for this action.");
  return r.slice(0, 500);
}
function transaction(db, fn) {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
var witness = (w = {}) => ({
  ...w.session ? { session: w.session } : {},
  ...w.call ? { call: w.call } : {},
  ...w.conversation ? { conversation: w.conversation } : {}
});
async function storeMemory(store, input, reason, actor = "ui") {
  const db = store.connection();
  const before2 = new Set(
    db.prepare("SELECT id FROM memories").all().map((r) => r.id)
  );
  const memory = await store.store(input);
  const deduplicated = before2.has(memory.id);
  recordEvent(db, memory.id, deduplicated ? "reinforce" : "store", reason?.trim() || null, {
    deduplicated,
    type: memory.type,
    scope: memory.scope,
    after: snapshot(memory),
    ...witness(input.source)
  }, actor);
  return memory;
}
async function relateMemories(store, sourceId, targetId, type, reason, actor = "ui") {
  const db = store.connection();
  const rel = await store.relate(sourceId, targetId, type);
  const detail = { relationshipId: rel.id, type, sourceId, targetId };
  recordEvent(db, sourceId, "relate", reason?.trim() || null, { ...detail, direction: "outgoing" }, actor);
  recordEvent(db, targetId, "relate", reason?.trim() || null, { ...detail, direction: "incoming" }, actor);
  if (type === "contradicts") transaction(db, () => doubtKnowledge(db, targetId, "corrected"));
  return rel;
}
async function reinforceMemory(store, id2, reason, actor = "ui", by) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id2, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] }
  });
  recordEvent(store.connection(), id2, "reinforce", why, { before: snapshot(prev), after: snapshot(next), ...witness(by) }, actor);
  return next;
}
async function deweightMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const confidence = Math.max(MIN_CONFIDENCE, Number((prev.confidence * DEWEIGHT_FACTOR).toFixed(4)));
  const next = await store.update(id2, { confidence });
  recordEvent(store.connection(), id2, "deweight", why, {
    rule: `confidence x ${DEWEIGHT_FACTOR} (min ${MIN_CONFIDENCE}); weight recomputed`,
    before: snapshot(prev),
    after: snapshot(next)
  }, actor);
  return next;
}
function archiveMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id2);
  if (!prev) throw new MemoryNotFoundError(id2);
  if (prev.status === "archived") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), id2);
    recordEvent(db, id2, "archive", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "archived" } }, actor);
    doubtKnowledge(db, id2, "archived", why);
  });
  return readAnyMemory(store, id2);
}
function restoreMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id2);
  if (!prev) throw new MemoryNotFoundError(id2);
  if (prev.status === "active") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(nowIso(), id2);
    recordEvent(db, id2, "restore", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "active" } }, actor);
    db.prepare("UPDATE knowledge SET status = 'candidate', updated_at = ? WHERE memory_id = ? AND status IN ('rejected', 'retired')").run(nowIso(), id2);
  });
  return readAnyMemory(store, id2);
}
function fadeMemory(db, id2, weight, why) {
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', weight = ? WHERE id = ?").run(weight, id2);
    recordEvent(db, id2, "fade", `Not used for ${why.unusedDays} ${why.unusedDays === 1 ? "day" : "days"}`, { ...why, weight: Number(weight.toFixed(4)) }, "system");
  });
}
function knowledgeCiting(db, id2) {
  return db.prepare("SELECT id, code, title, status, source_ids, evidence, issues, memory_id FROM knowledge WHERE source_ids LIKE ? OR memory_id = ?").all(`%"${id2}"%`, id2).filter((k) => {
    if (k.memory_id === id2) return true;
    try {
      return JSON.parse(k.source_ids).includes(id2);
    } catch {
      return false;
    }
  });
}
var DOUBT_WHY = {
  corrected: "a memory behind it was corrected",
  archived: "a memory behind it was archived",
  purged: "a memory behind it was deleted"
};
var OPEN = /* @__PURE__ */ new Set(["candidate", "active", "needs_review"]);
function doubtKnowledge(db, id2, what, reason, purgedContent) {
  const rows = knowledgeCiting(db, id2);
  for (const k of rows) {
    const isRule = k.memory_id === id2;
    const purged = what === "purged";
    if (!purged && !OPEN.has(k.status)) continue;
    let sources = JSON.parse(k.source_ids);
    let evidence = JSON.parse(k.evidence || "[]");
    const shown = evidence.filter((e) => e.shows);
    const rests = isRule || shown.length === 0 || shown.some((e) => e.memoryId === id2);
    if (!purged && !rests) continue;
    const doubted = OPEN.has(k.status) && rests;
    const status = !doubted ? k.status : isRule && what !== "corrected" ? "rejected" : "needs_review";
    const issues = JSON.parse(k.issues || "[]");
    if (purged) {
      if (isRule) {
        db.prepare("UPDATE knowledge SET title = ?, pattern = '', when_text = '', then_text = '', steps = '[]' WHERE id = ?").run(REMOVED, k.id);
      } else {
        if (rests) issues.push("One of the memories behind it was deleted.");
        sources = sources.filter((s) => s !== id2);
        evidence = evidence.filter((e) => e.memoryId !== id2);
        if (purgedContent) scrubKnowledgeText(db, k.id, k.memory_id, purgedContent);
      }
    } else if (isRule && what === "archived") {
      issues.push(`Not true: ${reason ?? "its memory was archived"}`);
    }
    db.prepare("UPDATE knowledge SET status = ?, issues = ?, source_ids = ?, evidence = ?, updated_at = ? WHERE id = ?").run(
      status,
      JSON.stringify(issues),
      JSON.stringify(sources),
      JSON.stringify(evidence),
      nowIso(),
      k.id
    );
    if (k.memory_id && doubted && !(isRule && what !== "corrected")) {
      withdrawRule(db, k.memory_id, `Rule ${k.code} is in doubt: ${isRule ? "it was corrected" : DOUBT_WHY[what]}.`, k.id);
    }
  }
  return rows.length;
}
function withdrawRule(db, memoryId, why, knowledgeId, actor = "brain") {
  const own = actor === "ui" ? "" : " AND CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.knowledgeId') END IS NOT NULL";
  const { changes } = db.prepare(`UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ? AND status = 'active'${own}`).run(nowIso(), memoryId);
  if (changes) recordEvent(db, memoryId, "archive", why, { knowledgeId }, actor);
}
var REMOVED = "[removed: source purged]";
function derivedFrom(field, purged) {
  const f = field.replace(/…$/, "").trim();
  if (f.length < 12) return false;
  return purged.includes(f) || f.includes(purged.trim());
}
function ruleText(k) {
  const steps = k.steps.length ? ` Steps: ${k.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}` : "";
  return k.when ? `${k.title}. WHEN ${k.when} THEN ${k.then}${steps}` : `${k.then}${steps}`;
}
function scrubKnowledgeText(db, knowledgeId, memoryId, purged) {
  const k = db.prepare("SELECT title, when_text, then_text, steps, pattern FROM knowledge WHERE id = ?").get(knowledgeId);
  const steps = JSON.parse(k.steps || "[]").map((x) => derivedFrom(x, purged) ? REMOVED : x);
  const then = derivedFrom(k.then_text, purged) ? REMOVED : k.then_text;
  const when = derivedFrom(k.when_text, purged) ? REMOVED : k.when_text;
  const title = derivedFrom(k.title, purged) ? REMOVED : k.title;
  const pattern = derivedFrom(k.pattern, purged) ? REMOVED : k.pattern;
  db.prepare("UPDATE knowledge SET title = ?, pattern = ?, then_text = ?, when_text = ?, steps = ? WHERE id = ?").run(title, pattern, then, when, JSON.stringify(steps), knowledgeId);
  if (memoryId) db.prepare("UPDATE memories SET content = ? WHERE id = ?").run(ruleText({ title, when, then, steps }), memoryId);
}
function purgeReach(store, id2) {
  const db = store.connection();
  const row = readAnyMemory(store, id2);
  const count = (sql, ...p) => Number(db.prepare(sql).get(...p)?.c ?? 0);
  const retention = store.settings.brain?.eventRetention ?? 2e4;
  return {
    memoryId: id2,
    exists: !!row,
    status: row?.status ?? null,
    relationships: count("SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?", id2, id2),
    knowledge: knowledgeCiting(db, id2).map((k) => ({ id: k.id, code: k.code, title: k.title, status: k.status })),
    recallTraces: count("SELECT COUNT(*) AS c FROM recall_traces WHERE selected LIKE ? OR candidates LIKE ? OR related LIKE ?", `%${id2}%`, `%${id2}%`, `%${id2}%`),
    lifecycleEvents: count("SELECT COUNT(*) AS c FROM memory_events WHERE memory_id = ?", id2),
    telemetryEvents: count("SELECT COUNT(*) AS c FROM brain_events WHERE payload LIKE ?", `%${id2}%`),
    telemetryRetention: retention,
    limits: [
      "Backups or copies of the database file made outside RealMemory are not touched.",
      `The brain-event telemetry tape keeps this id (never its content) until it rotates out (last ${retention} events).`,
      ...count("SELECT COUNT(*) AS c FROM deliveries WHERE memories LIKE ?", `%${id2}%`) ? ["The record of which agents were shown this memory keeps its id, never its content."] : [],
      "SQLite may keep freed pages on disk until the database is vacuumed.",
      ...row?.metadata.learnedBy === "brain" ? ["The brain keeps the masked commands it learned this from until you delete them on the Learning page. It will not bring this lesson back."] : []
    ]
  };
}
function purgeMemory(store, id2, confirm) {
  if (confirm !== id2) {
    throw new MemoryStoreError("Purge needs explicit confirmation: send the memory id as `confirm`.");
  }
  const db = store.connection();
  const reach = purgeReach(store, id2);
  if (!reach.exists) throw new MemoryNotFoundError(id2);
  let knowledgeFlagged = 0;
  const content = db.prepare("SELECT content FROM memories WHERE id = ?").get(id2).content;
  transaction(db, () => {
    db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id2, id2);
    db.prepare("DELETE FROM memories WHERE id = ?").run(id2);
    redactTraces(db, id2, content);
    db.prepare("UPDATE memory_events SET detail = ? WHERE memory_id = ?").run(JSON.stringify({ redacted: true }), id2);
    knowledgeFlagged = doubtKnowledge(db, id2, "purged", void 0, content);
    recordEvent(db, id2, "purge", "Explicit purge", {
      relationshipsRemoved: reach.relationships,
      knowledgeFlagged,
      tracesRedacted: reach.recallTraces
    });
  });
  return { ...reach, purged: true, knowledgeFlagged };
}
function scrubText(text, purged) {
  let out = text.split(purged).join("[purged]");
  for (const sentence of purged.split(/(?<=[.!?])\s+/)) {
    const t = sentence.trim();
    if (t.length >= 12) out = out.split(t).join("[purged]");
  }
  return out;
}
function redactTraces(db, id2, purged) {
  const probe = `%${purged.trim().slice(0, 40)}%`;
  const rows = db.prepare("SELECT id, candidates, selected, related, context FROM recall_traces WHERE selected LIKE ? OR candidates LIKE ? OR related LIKE ? OR context LIKE ?").all(`%${id2}%`, `%${id2}%`, `%${id2}%`, probe);
  for (const r of rows) {
    const scrub = (json) => JSON.stringify(
      JSON.parse(json || "[]").map(
        (e) => e.id === id2 ? { ...e, content: "[purged]", domain: null, tags: [] } : typeof e.content === "string" ? { ...e, content: scrubText(e.content, purged) } : e
      )
    );
    db.prepare("UPDATE recall_traces SET candidates = ?, selected = ?, related = ?, context = ? WHERE id = ?").run(
      scrub(r.candidates),
      scrub(r.selected),
      scrub(r.related),
      scrubText(r.context ?? "", purged),
      r.id
    );
  }
}

// src/config.ts
var import_node_fs = require("fs");
var import_node_path = require("path");
var import_node_os = require("os");
var DEFAULT_DECAY_DAYS = 90;
var DEFAULTS = {
  storagePath: "~/.opencode/realmemory/data.db",
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  decayHalfLifeDays: DEFAULT_DECAY_DAYS,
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
  allowedHosts: [],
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
      const { allowedHosts: _ignored, ...project } = readJsonFile(projectPath);
      config = { ...config, ...project };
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
  if (config.allowedHosts !== void 0 && (!Array.isArray(config.allowedHosts) || !config.allowedHosts.every((h) => typeof h === "string"))) {
    throw new Error("allowedHosts must be an array of host names");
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
  const stripped = content.replace(/\/\/.*$/gm, "");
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
    const { dirname: dirname4, join: join6 } = await import("path");
    const { resolve: resolve4 } = await import("path");
    const { homedir: homedir4 } = await import("os");
    const raw = config.storagePath.startsWith("~") ? join6(homedir4(), config.storagePath.slice(1)) : resolve4(config.storagePath);
    env.cacheDir = dirname4(raw);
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
var MemoryStore = class _MemoryStore {
  config;
  db = null;
  embeddingProvider = null;
  /** True for a project view made by {@link MemoryStore.forProject}: it shares the parent's connection and never closes it. */
  sharedView = false;
  globalOnly = false;
  constructor(config) {
    const loaded = config ?? loadConfig();
    validateConfig(loaded);
    this.config = {
      decayHalfLifeDays: DEFAULT_DECAY_DAYS,
      archiveThreshold: 0.05,
      ...loaded
    };
  }
  get decayHalfLifeDays() {
    return this.config.decayHalfLifeDays ?? DEFAULT_DECAY_DAYS;
  }
  get archiveThreshold() {
    return this.config.archiveThreshold ?? 0.05;
  }
  /**
   * True for the service's whole-brain store (no project, `browseAllProjects`
   * set): scope "all" then means every project, so the app's views and recall
   * traces see the whole brain. Agent sessions always use project views.
   */
  get browsesAllProjects() {
    return this.config.browseAllProjects === true && !this.config.projectId;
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
    if (this.config.projectId) {
      this.config.projectId = resolveProjectAlias(db, this.config.projectId);
    }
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
   * scope so every project can see it. Until then this project gets its own
   * row, because it cannot see the other project's. This is a contract change: `store()`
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
        const promote = this.shouldPromoteToGlobal(duplicate, reinforcingProjects);
        if (promote) this.promoteToGlobal(duplicate.id);
        const reinforced = await this.update(duplicate.id, {
          reinforce: true,
          metadata: { crossProjectReinforcements: reinforcingProjects }
        });
        if (promote) return reinforced;
      } else {
        return this.update(duplicate.id, { reinforce: true });
      }
    }
    const id2 = generateUlid();
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    const projectId = scope === "global" ? null : this.config.projectId ?? null;
    const tagsJson = JSON.stringify(input.tags ?? []);
    const metadataJson = JSON.stringify(input.metadata ?? {});
    const sourceJson = JSON.stringify(input.source ?? {});
    const weight = computeWeight(
      { createdAt: now3, accessCount: 0, reinforcementCount: 0, confidence },
      1,
      { decayHalfLifeDays: this.decayHalfLifeDays }
    );
    db.prepare(
      `INSERT INTO memories
        (id, content, type, scope, tags, weight, confidence, created_at, updated_at, access_count, reinforcement_count, metadata, status, project_id, domain, source, category)
       VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    ).run(
      id2,
      content,
      input.type,
      scope,
      tagsJson,
      weight,
      confidence,
      now3,
      now3,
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
          id2
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Embedding computation failed for ${id2}: ${msg}`);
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
        ).run(relId, id2, rel.targetId, rel.type, now3);
      }
    }
    const stored = db.prepare("SELECT * FROM memories WHERE id = ?").get(id2);
    if (!stored) {
      throw new MemoryStoreError(`Failed to read back stored memory: ${id2}`);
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
   *
   * In both modes a match must also state everything the new content states
   * ({@link addsNothing}). Similar vectors are not enough: a corrected port
   * number is 0.97 similar to the wrong one.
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
        const matches2 = [];
        for (const row of rows) {
          const embedding = embeddingFromBuffer(row.embedding);
          if (!embedding) continue;
          const sim = cosineSimilarity(vec, embedding);
          if (sim >= threshold && addsNothing(content, row.content)) matches2.push({ row, sim });
        }
        matches2.sort((x, y) => y.sim - x.sim);
        return this.preferVisible(matches2.map((m) => m.row));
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
    const matches = candidates.filter(
      (c, i) => rawScores[i] / maxRaw >= DUPLICATE_KEYWORD_RELEVANCE && tokenOverlap(content, c.content) >= DUPLICATE_TOKEN_OVERLAP && addsNothing(content, c.content)
    );
    return this.preferVisible(matches);
  }
  /** The best match this project can already see, else the best match in another project. */
  preferVisible(matches) {
    const visible = matches.find((m) => m.project_id === null || m.project_id === (this.config.projectId ?? null));
    return visible ?? matches[0] ?? null;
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
  promoteToGlobal(id2) {
    const db = this.requireDb();
    db.prepare(
      "UPDATE memories SET scope = 'global', project_id = NULL, updated_at = ? WHERE id = ?"
    ).run((/* @__PURE__ */ new Date()).toISOString(), id2);
    console.log(
      `[realmemory] Promoted memory ${id2} to global scope after cross-project reinforcement`
    );
  }
  /**
   * Fetch a single active memory by ID. When `includeRelationships` is true
   * (default), the returned object carries one-hop outgoing and incoming
   * relationship edges. Throws {@link MemoryNotFoundError} if the ID does not
   * exist or has been archived.
   */
  async get(id2, includeRelationships = true) {
    const db = this.requireDb();
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'").get(id2);
    if (!row) {
      throw new MemoryNotFoundError(id2);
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
      ).all(id2);
      for (const r of outRows) {
        relationships.push(joinRowToEdge(r, id2));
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
      ).all(id2);
      for (const r of inRows) {
        relationships.push(joinRowToEdge(r, id2));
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
    this.addScope(where, params, query.scope);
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
  async forget(id2, hard = false) {
    const db = this.requireDb();
    const row = db.prepare("SELECT id, status FROM memories WHERE id = ?").get(id2);
    if (!row) {
      throw new MemoryNotFoundError(id2);
    }
    const countRow = db.prepare(
      "SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?"
    ).get(id2, id2);
    const relationshipsRemoved = countRow?.c ?? 0;
    if (row.status === "archived" && !hard) {
      return { id: id2, archived: true, relationshipsRemoved: 0 };
    }
    if (hard) {
      db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id2, id2);
      db.prepare("DELETE FROM memories WHERE id = ?").run(id2);
      return { id: id2, archived: false, relationshipsRemoved };
    }
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(
      (/* @__PURE__ */ new Date()).toISOString(),
      id2
    );
    db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id2, id2);
    return { id: id2, archived: true, relationshipsRemoved };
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
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    const info = db.prepare(
      "UPDATE memories SET status = 'archived', updated_at = ? WHERE type = ? AND status = 'active'"
    ).run(now3, type);
    return info.changes ?? 0;
  }
  /**
   * Recall memories relevant to a natural-language query. Uses semantic
   * (cosine-similarity) recall when an embedding provider is available, and
   * falls back to FTS5 keyword (bm25) recall otherwise. Results are ranked by
   * `recallScore` (relevance first, weight softly), a corrected memory gives
   * its place to its correction, `accessCount` is bumped and weight recomputed,
   * and one-hop related memories are attached when `traverse` is true (default). Applies scope/type/tag filters and a relevance threshold.
   */
  async recall(query) {
    const db = this.requireDb();
    const limit = query.limit ?? this.config.maxRecallResults ?? 5;
    const threshold = query.threshold ?? this.config.recallThreshold ?? 0.3;
    const maxRelated = this.config.maxRelatedPerMemory ?? 3;
    const traverse = query.traverse ?? true;
    const { whereSql, params } = this.buildRecallFilter(query);
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    if (query.trace) {
      query.trace.eligible = countRow?.c ?? 0;
      query.trace.threshold = threshold;
      query.trace.limit = limit;
      query.trace.mode = this.embeddingProvider ? "semantic" : "keyword";
      query.trace.candidates = [];
    }
    if ((countRow?.c ?? 0) === 0) return [];
    if (this.embeddingProvider) {
      return await this.recallSemantic(query, whereSql, params, limit, threshold, maxRelated, traverse);
    }
    return await this.recallKeyword(query, whereSql, params, limit, threshold, maxRelated, traverse);
  }
  /** Keep a query within its scope: this store's project, what applies everywhere, or both (the default). */
  addScope(where, params, scope = "all", prefix = "") {
    if (this.globalOnly) {
      where.push(scope === "project" ? "0" : `${prefix}scope = 'global'`);
    } else if (scope === "project") {
      where.push(`${prefix}project_id IS ?`);
      params.push(this.config.projectId ?? null);
    } else if (scope === "global") {
      where.push(`${prefix}project_id IS NULL`);
    } else if (!this.browsesAllProjects) {
      where.push(`(${prefix}project_id IS ? OR ${prefix}project_id IS NULL)`);
      params.push(this.config.projectId ?? null);
    }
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
    this.addScope(where, params, query.scope, prefix);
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
    if (query.withoutCategory) {
      where.push(`${prefix}category IS NOT ?`);
      params.push(query.withoutCategory);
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
    const eligible = new Map(rows.map((r) => [r.id, r]));
    const ranked = this.withCorrections(scored, (id2) => eligible.get(id2));
    const rank = (c) => query.rankBy === "relevance" ? c.relevance : recallScore(c.relevance, c.row.weight);
    ranked.sort((a, b) => rank(b) - rank(a));
    if (query.trace) {
      query.trace.candidates = ranked.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: recallScore(c.relevance, c.row.weight),
        matchedBy: c.matchedBy
      }));
    }
    const top = ranked.slice(0, limit);
    if (top.length === 0) return [];
    return this.finalizeRecallResults(top, query.query, traverse, maxRelated);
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
    const byId = db.prepare(`SELECT m.* FROM memories m WHERE m.id = ? AND ${mWhereSql}`);
    const ranked = this.withCorrections(scored, (id2) => byId.get(id2, ...mParams));
    const rank = (c) => query.rankBy === "relevance" ? c.relevance : recallScore(c.relevance, c.row.weight);
    ranked.sort((a, b) => rank(b) - rank(a));
    if (query.trace) {
      query.trace.candidates = ranked.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: recallScore(c.relevance, c.row.weight),
        matchedBy: c.matchedBy
      }));
    }
    const top = ranked.slice(0, limit);
    if (top.length === 0) return [];
    return this.finalizeRecallResults(top, query.query, traverse, maxRelated);
  }
  /**
   * A memory that was corrected gives its place to its correction, so a question
   * that matches the old words gets the answer that holds now. `eligible` finds
   * the correction if the question may see it; otherwise the old one stays.
   */
  withCorrections(scored, eligible) {
    const newer = this.requireDb().prepare(
      `SELECT r.source_id AS id FROM relationships r
       JOIN memories m ON m.id = r.source_id AND m.status = 'active'
       WHERE r.type = 'contradicts' AND r.target_id = ? ORDER BY r.created_at DESC LIMIT 1`
    );
    const out = /* @__PURE__ */ new Map();
    for (const c of scored) {
      let row = c.row;
      const seen = /* @__PURE__ */ new Set([row.id]);
      for (; ; ) {
        const next = newer.get(row.id);
        const found = next && !seen.has(next.id) ? eligible(next.id) : void 0;
        if (!found) break;
        seen.add(found.id);
        row = found;
      }
      const was = out.get(row.id);
      if (!was || was.relevance < c.relevance) out.set(row.id, { row, relevance: c.relevance, matchedBy: c.matchedBy });
    }
    return [...out.values()];
  }
  /**
   * Shared post-processing: build RecallResult objects, bump access_count +
   * recompute weight, and optionally traverse one-hop relationships.
   */
  async finalizeRecallResults(scored, _queryText, traverse, maxRelated) {
    const db = this.requireDb();
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    const bumpStmt = db.prepare(
      "UPDATE memories SET access_count = access_count + 1, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
    );
    const results = [];
    const resultIds = /* @__PURE__ */ new Set();
    for (const { row, relevance, matchedBy } of scored) {
      const newWeight = computeWeight(
        {
          createdAt: now3,
          // being recalled is a use: the age restarts
          accessCount: row.access_count + 1,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      bumpStmt.run(newWeight, now3, now3, row.id);
      const memory = rowToMemory({ ...row, access_count: row.access_count + 1, weight: newWeight, last_used_at: now3 });
      resultIds.add(memory.id);
      results.push({
        memory,
        score: recallScore(relevance, row.weight),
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
    const everywhere = this.globalOnly ? " AND m.scope = 'global'" : "";
    const outRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.target_id AND m.status = 'active'${everywhere}
         WHERE r.source_id = ?`
    ).all(memoryId);
    const inRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.source_id AND m.status = 'active'${everywhere}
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
    const where = [query.includeArchived ? "1 = 1" : "status = 'active'"];
    const params = [];
    this.addScope(where, params, query.scope);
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
      `SELECT * FROM memories WHERE ${whereSql} ORDER BY ${query.includeArchived ? "status = 'active' DESC, " : ""}${sortColumn} ${sortDir} LIMIT ? OFFSET ?`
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
  async relate(sourceId, targetId, type) {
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
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(
      `INSERT INTO relationships (id, source_id, target_id, type, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(relId, sourceId, targetId, type, now3);
    if (type === "reinforces") {
      const src = db.prepare(
        "SELECT access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(sourceId);
      const newConfidence = src.confidence + 0.1 * (1 - src.confidence);
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newReinforcementCount = src.reinforcement_count + 1;
      const newWeight = computeWeight(
        {
          createdAt: now3,
          accessCount: src.access_count,
          reinforcementCount: newReinforcementCount,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET reinforcement_count = ?, confidence = ?, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
      ).run(newReinforcementCount, clampedConfidence, newWeight, now3, now3, sourceId);
    } else if (type === "contradicts") {
      const tgt = db.prepare(
        "SELECT created_at, last_used_at, access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(targetId);
      const newConfidence = tgt.confidence - 0.1 * tgt.confidence;
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newWeight = computeWeight(
        {
          createdAt: tgt.last_used_at ?? tgt.created_at,
          accessCount: tgt.access_count,
          reinforcementCount: tgt.reinforcement_count,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET confidence = ?, weight = ?, updated_at = ? WHERE id = ?"
      ).run(clampedConfidence, newWeight, now3, targetId);
    }
    return {
      id: relId,
      sourceId,
      targetId,
      type,
      createdAt: now3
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
        traverse: false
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
          await this.relate(memoryId, candidate.id, edgeType);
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
        "SELECT id, content, type, weight, tags, project_id FROM memories WHERE status = 'active' ORDER BY updated_at DESC LIMIT 1000"
      ).all();
      const byType = /* @__PURE__ */ new Map();
      for (const row of rows) {
        const key = `${row.type}\0${row.project_id ?? ""}`;
        if (!byType.has(key)) byType.set(key, []);
        byType.get(key).push({ id: row.id, content: row.content, weight: row.weight });
      }
      const merged = /* @__PURE__ */ new Set();
      for (const [, group] of byType) {
        for (let i = 0; i < group.length; i++) {
          if (merged.has(group[i].id)) continue;
          for (let j3 = i + 1; j3 < group.length; j3++) {
            if (merged.has(group[j3].id)) continue;
            const [first, second] = group[i].weight >= group[j3].weight ? [group[i], group[j3]] : [group[j3], group[i]];
            const firstHasAll = containsStatement(first.content, second.content);
            if (firstHasAll || containsStatement(second.content, first.content)) {
              const higher = firstHasAll ? first : second;
              const lower = firstHasAll ? second : first;
              try {
                this.db.prepare("UPDATE memories SET reinforcement_count = reinforcement_count + 1, updated_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), higher.id);
                this.db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), lower.id);
                this.db.prepare(
                  `INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at)
                     SELECT ?, 'reinforce', 'Another memory said the same', 'system', json_object('mergedFrom', id, 'session', json_extract(source, '$.session'), 'call', json_extract(source, '$.call'), 'conversation', json_extract(source, '$.conversation')), ?
                     FROM (SELECT id, CASE WHEN json_valid(source) THEN source ELSE '{}' END AS source FROM memories) WHERE id = ?`
                ).run(higher.id, (/* @__PURE__ */ new Date()).toISOString(), lower.id);
                merged.add(lower.id);
                merges++;
              } catch {
              }
              if (merged.has(group[i].id)) break;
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
   * consolidated). Fire-safe — returns empty array on error.
   */
  async getConsolidationCandidates() {
    if (!this.db) return [];
    try {
      const rows = this.db.prepare(
        "SELECT id, content, type, scope, weight, confidence, tags, domain, embedding, updated_at FROM memories WHERE status = 'active' AND type IN ('lesson_learned', 'contextual_note') AND category IS NOT 'learned' ORDER BY updated_at DESC LIMIT 1000"
      ).all();
      const consolidated = /* @__PURE__ */ new Set();
      const consolidateStmt = this.db.prepare(
        "SELECT r.source_id FROM relationships r JOIN memories m ON m.id = r.target_id WHERE r.type = 'derived_from' AND m.type = 'task_pattern' AND r.source_id = ? LIMIT 1"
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
      }));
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
  async update(id2, patch) {
    const db = this.requireDb();
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'").get(id2);
    if (!row) {
      throw new MemoryNotFoundError(id2);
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
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    if (reinforcementIncrement > 0) {
      sets.push("last_used_at = ?");
      params.push(now3);
    }
    if (patch.reinforce === true || typeof newConfidence === "number") {
      const projectedMemory = {
        createdAt: reinforcementIncrement > 0 ? now3 : row.last_used_at ?? row.created_at,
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
    sets.push("updated_at = ?");
    params.push(now3);
    params.push(id2);
    db.prepare(`UPDATE memories SET ${sets.join(", ")} WHERE id = ?`).run(...params);
    const updated = db.prepare("SELECT * FROM memories WHERE id = ?").get(id2);
    if (!updated) {
      throw new MemoryStoreError(`Failed to read back updated memory: ${id2}`);
    }
    return rowToMemory(updated);
  }
  /**
   * The active memories closest to any of `ids`, best first: those most likely
   * to say the same. Only what this store may read, and not `except`. Compares
   * the stored embeddings, or the words where there are none. Like recall, it
   * shows what replaced a memory instead of one that was corrected already: the
   * replacement can have taken over the same mistake.
   */
  nearest(ids, limit, except = []) {
    if (ids.length === 0) return [];
    const db = this.requireDb();
    const where = ["m.status = 'active'"];
    const params = [];
    this.addScope(where, params, "all", "m.");
    const readable = where.join(" AND ");
    const from = db.prepare(`SELECT content, embedding FROM memories WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);
    const vectors = from.map((r) => embeddingFromBuffer(r.embedding)).filter((v) => v !== null);
    const rows = db.prepare(`SELECT m.* FROM memories m WHERE ${readable}`).all(...params);
    const byId = new Map(rows.map((row) => [row.id, row]));
    let close;
    if (vectors.length > 0) {
      close = rows.flatMap((row) => {
        const own = embeddingFromBuffer(row.embedding);
        return own ? [{ row, relevance: Math.max(...vectors.map((v) => cosineSimilarity(v, own))), matchedBy: "semantic" }] : [];
      });
    } else {
      const words3 = buildFtsQuery(from.map((r) => r.content).join(" "));
      const found = words3 === "" ? [] : db.prepare(`SELECT m.id, bm25(memories_fts) AS score FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND ${readable}`).all(words3, ...params);
      close = found.map((f) => ({ row: byId.get(f.id), relevance: -f.score, matchedBy: "keyword" }));
    }
    const skip = /* @__PURE__ */ new Set([...ids, ...except]);
    return this.withCorrections(close, (id2) => byId.get(id2)).filter((c) => !skip.has(c.row.id)).sort((a, b) => b.relevance - a.relevance).slice(0, limit).map((c) => rowToMemory(c.row));
  }
  /**
   * Give every active memory without an embedding one, and return how many got
   * it. A memory has none when it was stored while no model was available:
   * keyword-only mode, a model that could not be downloaded, an embedding API
   * that was down. Recall by meaning cannot judge such a memory, so this runs
   * in the background on every install. If the model itself failed to load, that
   * is tried again first. Does nothing in keyword-only mode. Stops after three
   * failures in a row. Throws when some are left, so the caller can say why.
   */
  async embedMissing() {
    const db = this.requireDb();
    const missing = "status = 'active' AND (embedding IS NULL OR length(embedding) = 0)";
    const rows = db.prepare(`SELECT id, content FROM memories WHERE ${missing}`).all();
    if (rows.length === 0) return 0;
    this.embeddingProvider ??= await createEmbeddingProvider(this.config);
    if (!this.embeddingProvider) return 0;
    let done = 0;
    let failedInARow = 0;
    let problem = null;
    for (const row of rows) {
      let vec;
      try {
        vec = await this.embeddingProvider.embed(row.content);
      } catch (err) {
        problem = err instanceof Error ? err.message : String(err);
        if (++failedInARow === 3) break;
        continue;
      }
      failedInARow = 0;
      done += Number(db.prepare(`UPDATE memories SET embedding = ? WHERE id = ? AND content = ? AND ${missing}`).run(embeddingToBuffer(vec), row.id, row.content).changes);
    }
    if (problem !== null) throw new MemoryStoreError(`memories left without an embedding: ${problem}`);
    return done;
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
   * weight has dropped below the configured `archiveThreshold`. Age counts from
   * the last use (recall or reinforcement), or from creation when a memory was
   * never used, so knowledge in regular use does not expire. What the user asked
   * for ({@link askedFor}) has no age and is never archived here. Each archiving
   * is recorded in `memory_events` as `fade`. Call this on a timer in a
   * long-lived app to keep the store from accumulating stale, low-weight
   * memories.
   */
  async decay() {
    const db = this.requireDb();
    const rows = db.prepare(
      `SELECT id, created_at, last_used_at, access_count, reinforcement_count, confidence
         FROM memories WHERE status = 'active'`
    ).all();
    const asked = this.askedFor();
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    const archiveThreshold = this.archiveThreshold;
    const decayDays = this.decayHalfLifeDays;
    const updateStmt = db.prepare(`UPDATE memories SET weight = ? WHERE id = ?`);
    for (const row of rows) {
      const ageless = asked.has(row.id);
      const weight = computeWeight(
        {
          createdAt: ageless ? now3 : row.last_used_at ?? row.created_at,
          accessCount: row.access_count,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: decayDays }
      );
      if (weight < archiveThreshold && !ageless) {
        const unusedDays = Math.floor((Date.parse(now3) - Date.parse(row.last_used_at ?? row.created_at)) / 864e5);
        fadeMemory(db, row.id, weight, { unusedDays, decayDays, archiveThreshold });
      } else {
        updateStmt.run(weight, row.id);
      }
    }
  }
  /**
   * Ids of what the user asked for, in every project: each preference, and
   * whatever replaced it, whatever kind that is. RealMemory exists so people
   * never have to tell an agent the same thing twice, so these hold until the
   * user changes them. The replacement must last as long as the preference:
   * if it wore off first, the old wish would come back into force.
   */
  askedFor() {
    const rows = this.requireDb().prepare(
      `WITH RECURSIVE asked(id) AS (
           SELECT id FROM memories WHERE type = 'user_preference'
           UNION
           SELECT r.source_id FROM relationships r JOIN asked ON r.target_id = asked.id WHERE r.type = 'contradicts'
         ) SELECT id FROM asked`
    ).all();
    return new Set(rows.map((r) => r.id));
  }
  /**
   * Record that memories were put to use without a recall (for example, listed
   * as rules in force), so their age restarts. Counts and weights are left
   * alone; the next {@link decay} pass picks the new age up.
   */
  markUsed(ids) {
    const stmt = this.requireDb().prepare("UPDATE memories SET last_used_at = ? WHERE id = ?");
    const now3 = (/* @__PURE__ */ new Date()).toISOString();
    for (const id2 of ids) stmt.run(now3, id2);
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
    const now3 = Date.now();
    const lastRunRaw = await this.getMeta(lastRunKey);
    if (lastRunRaw !== null) {
      const lastRun = new Date(lastRunRaw).getTime();
      if (!Number.isNaN(lastRun) && now3 - lastRun < intervalHours * 60 * 60 * 1e3) {
        return false;
      }
    }
    await this.decay();
    await this.setMeta(lastRunKey, new Date(now3).toISOString());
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
      const id2 = generateUlid();
      const recordedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.db.prepare(
        "INSERT INTO metrics (id, metric_name, metric_value, session_id, recorded_at) VALUES (?, ?, ?, ?, ?)"
      ).run(id2, name, value, sessionId ?? null, recordedAt);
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
  /**
   * A lightweight view of this store bound to another project. It shares the
   * open connection and the loaded embedding model (no second model load),
   * so a long-running service can serve many projects from one store.
   * Closing a view does nothing; close the parent instead.
   */
  forProject(projectId) {
    const db = this.requireDb();
    const view = new _MemoryStore({ ...this.config, browseAllProjects: false, projectId: projectId ? resolveProjectAlias(db, projectId) : null });
    view.db = db;
    view.embeddingProvider = this.embeddingProvider;
    view.sharedView = true;
    return view;
  }
  /**
   * A view like {@link forProject} for work outside any project: it reads only
   * what applies everywhere (scope `global`).
   */
  forNoProject() {
    const view = this.forProject(null);
    view.globalOnly = true;
    return view;
  }
  /** Close the database handle. Safe to call multiple times; no-op if already closed. */
  async close() {
    if (this.sharedView) {
      this.db = null;
      return;
    }
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
  /**
   * The open database connection, for the companion modules that keep their
   * own tables in the same store (lifecycle audit, recall traces, knowledge,
   * evaluation). Throws if the store is not initialized.
   */
  connection() {
    return this.requireDb();
  }
  /** The project this store is bound to (null = global only). */
  get projectId() {
    return this.config.projectId ?? null;
  }
  /**
   * Change settings that are safe to change while running (for example the
   * processing model chosen in the app). Storage and embedding changes need a
   * restart and are ignored here.
   */
  patchConfig(patch) {
    if ("summaryProvider" in patch) this.config.summaryProvider = patch.summaryProvider;
  }
  /** The resolved store configuration (read-only view). */
  get settings() {
    return this.config;
  }
  requireDb() {
    if (!this.db) {
      throw new MemoryStoreError("MemoryStore is not initialized. Call init() first.");
    }
    return this.db;
  }
};
function resolveProjectAlias(db, projectId) {
  try {
    const row = db.prepare("SELECT project_id FROM project_aliases WHERE alias = ?").get(projectId);
    return row?.project_id ?? projectId;
  } catch {
    return projectId;
  }
}

// src/project-id.ts
var import_node_crypto = require("crypto");
function deriveProjectId(cwd) {
  return (0, import_node_crypto.createHash)("sha256").update(cwd).digest("hex").slice(0, 16);
}

// src/recall.ts
var RecallEngine = class {
  constructor(store) {
    this.store = store;
  }
  store;
  /**
   * Delegate to {@link MemoryStore.recall}. Returns ranked results with
   * one-hop related memories attached.
   */
  async recall(query) {
    return this.store.recall(query);
  }
};

// src/mcp-server.ts
var import_server = require("@modelcontextprotocol/sdk/server/index.js");
var import_stdio = require("@modelcontextprotocol/sdk/server/stdio.js");
var import_types = require("@modelcontextprotocol/sdk/types.js");
var import_zod = require("zod");

// src/browser/server.ts
var import_node_http = require("http");
var import_node_url = require("url");
var import_node_path5 = require("path");
var import_node_fs5 = require("fs");

// src/browser/local-api.ts
var import_node_crypto5 = require("crypto");

// src/activity.ts
var MAX_IDS = 20;
var SAME_RUN_MS = 6e4;
var SAME_SAVE_MS = 5e3;
var BULK_ACTORS = /* @__PURE__ */ new Set(["onboarding", "system", "brain"]);
function readActivity(db, limit = 60, now3 = Date.now()) {
  const recalls = db.prepare("SELECT id, query, project_id, origin, selected, created_at FROM recall_traces ORDER BY created_at DESC LIMIT ?").all(limit).map((r) => {
    const ids = selectedIds(r.selected);
    const origin = r.origin ?? "ui";
    return { id: `t:${r.id}`, at: String(r.created_at), kind: "recall", actor: origin, projectId: r.project_id, memoryIds: ids.slice(0, MAX_IDS), count: ids.length, text: r.query };
  });
  const rows = db.prepare("SELECT seq, memory_id, action, reason, actor, detail, recorded_at FROM memory_events ORDER BY seq DESC LIMIT ?").all(Math.max(1e3, limit * 10));
  const changes = [];
  const savedAt = new Map(rows.filter((r) => r.action === "store").map((r) => [String(r.memory_id), Date.parse(String(r.recorded_at))]));
  for (const r of rows) {
    if (r.action === "relate" && (/"direction":"incoming"/.test(String(r.detail)) || Math.abs((savedAt.get(String(r.memory_id)) ?? 0) - Date.parse(String(r.recorded_at))) < SAME_SAVE_MS)) continue;
    const actor = trueActor(String(r.actor ?? "ui"), String(r.action), r.reason);
    const at = String(r.recorded_at);
    const last = changes[changes.length - 1];
    if (last && BULK_ACTORS.has(actor) && last.actor === actor && last.kind === r.action && Date.parse(last.at) - Date.parse(at) < SAME_RUN_MS) {
      last.count++;
      if (last.memoryIds.length < MAX_IDS) last.memoryIds.push(String(r.memory_id));
      continue;
    }
    if (changes.length >= limit) break;
    changes.push({ id: `e:${r.seq}`, at, kind: String(r.action), actor, projectId: null, memoryIds: [String(r.memory_id)], count: 1, text: r.reason });
  }
  const since = new Date(now3 - 7 * 864e5).toISOString();
  const count = (sql) => Number(db.prepare(sql).get(since).c);
  return {
    items: [...recalls, ...changes].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)).slice(0, limit),
    week: {
      recalls: count("SELECT COUNT(*) AS c FROM recall_traces WHERE origin <> 'ui' AND created_at >= ?"),
      added: count("SELECT COUNT(*) AS c FROM memories WHERE created_at >= ?"),
      confirmed: count("SELECT COUNT(*) AS c FROM memory_events WHERE action = 'reinforce' AND recorded_at >= ?"),
      sessions: count("SELECT COUNT(*) AS c FROM agent_sessions WHERE calls > 0 AND last_seen_at >= ?")
    },
    activeNow: db.prepare("SELECT client, project_id, last_seen_at FROM agent_sessions WHERE ended_at IS NULL AND calls > 0 AND last_seen_at >= ? ORDER BY last_seen_at DESC").all(new Date(now3 - 15 * 6e4).toISOString()).map((s) => ({ client: s.client, projectId: s.project_id, lastSeenAt: String(s.last_seen_at) }))
  };
}
function selectedIds(json) {
  try {
    return JSON.parse(json ?? "[]").flatMap((e) => e.id ? [e.id] : []);
  } catch {
    return [];
  }
}

// src/recall-format.ts
function formatRecallResults(results, opts = {}) {
  if (results.length === 0) return "";
  const lines = ["## Relevant memories from previous sessions", ""];
  results.forEach((r, i) => {
    const m = r.memory;
    lines.push(`${i + 1}. ${opts.cite ? `[mem:${m.id}] ` : ""}[${m.type}, weight: ${m.weight.toFixed(2)}] ${m.content}`);
    if (r.related.length > 0) {
      const relatedStr = r.related.map((rel) => `"${rel.content}"`).join("; ");
      lines.push(`   Related: ${relatedStr}`);
    }
  });
  return lines.join("\n");
}

// src/recall-trace.ts
async function runRecallTrace(store, req) {
  const query = String(req.query ?? "").trim();
  if (!query) throw new Error("A query is required to trace a recall.");
  const scope = req.scope ?? "all";
  const collector = {};
  const results = await store.recall({
    query: query.slice(0, 2e3),
    scope,
    limit: req.limit,
    domain: req.domain,
    types: req.types,
    traverse: true,
    trace: collector
  });
  const db = store.connection();
  const lookup = db.prepare("SELECT id, content, type, scope, domain, weight FROM memories WHERE id = ?");
  const candidates = (collector.candidates ?? []).map((c, i) => {
    const row = lookup.get(c.id);
    return {
      id: c.id,
      content: String(row?.content ?? ""),
      type: String(row?.type ?? ""),
      scope: String(row?.scope ?? ""),
      domain: row?.domain ?? null,
      relevance: round(c.relevance),
      weight: round(c.weight),
      score: round(c.score),
      matchedBy: c.matchedBy,
      rank: i + 1
    };
  });
  const selected = results.map((r, i) => {
    const c = candidates.find((x) => x.id === r.memory.id);
    return {
      id: r.memory.id,
      content: r.memory.content,
      type: r.memory.type,
      scope: r.memory.scope,
      domain: r.memory.domain ?? null,
      relevance: c?.relevance,
      weight: c?.weight ?? round(r.memory.weight),
      score: round(r.score),
      matchedBy: r.matchedBy,
      rank: i + 1
    };
  });
  const edgeStmt = db.prepare(
    "SELECT type, source_id, target_id FROM relationships WHERE (source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?) LIMIT 1"
  );
  const related = [];
  for (const r of results) {
    for (const rel of r.related) {
      const e = edgeStmt.get(r.memory.id, rel.id, rel.id, r.memory.id);
      related.push({
        id: rel.id,
        content: rel.content,
        type: rel.type,
        scope: rel.scope,
        domain: rel.domain ?? null,
        weight: round(rel.weight),
        via: r.memory.id,
        relationship: e?.type,
        direction: e ? e.source_id === r.memory.id ? "outgoing" : "incoming" : void 0
      });
    }
  }
  const trace = {
    id: generateUlid(),
    query,
    scope,
    projectId: store.projectId,
    origin: req.origin ?? "ui",
    mode: collector.mode ?? "keyword",
    eligibleCount: collector.eligible ?? 0,
    threshold: collector.threshold ?? null,
    limit: collector.limit ?? null,
    candidates,
    selected,
    related,
    context: formatRecallResults(results),
    sideEffects: {
      accessBumped: selected.map((s) => s.id),
      note: "Recall increments access_count and recomputes weight for each selected memory."
    },
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  saveTrace(db, trace);
  return trace;
}
function round(n) {
  return Number(n.toFixed(4));
}
function saveTrace(db, t) {
  db.prepare(
    `INSERT INTO recall_traces (id, query, scope, project_id, origin, mode, eligible_count, threshold, limit_n, candidates, selected, related, context, side_effects, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    t.id,
    t.query,
    t.scope,
    t.projectId,
    t.origin,
    t.mode,
    t.eligibleCount,
    t.threshold,
    t.limit,
    JSON.stringify(t.candidates),
    JSON.stringify(t.selected),
    JSON.stringify(t.related),
    t.context,
    JSON.stringify(t.sideEffects),
    t.createdAt
  );
}
function rowToTrace(r) {
  const j3 = (v, d) => {
    try {
      return JSON.parse(String(v));
    } catch {
      return d;
    }
  };
  return {
    id: String(r.id),
    query: String(r.query),
    scope: String(r.scope),
    projectId: r.project_id ?? null,
    origin: String(r.origin),
    mode: String(r.mode),
    eligibleCount: Number(r.eligible_count),
    threshold: r.threshold === null ? null : Number(r.threshold),
    limit: r.limit_n === null ? null : Number(r.limit_n),
    candidates: j3(r.candidates, []),
    selected: j3(r.selected, []),
    related: j3(r.related, []),
    context: String(r.context ?? ""),
    sideEffects: j3(r.side_effects, {}),
    createdAt: String(r.created_at)
  };
}
function listTraces(db, limit = 50) {
  return db.prepare("SELECT * FROM recall_traces ORDER BY created_at DESC LIMIT ?").all(limit).map(rowToTrace);
}
function getTrace(db, id2) {
  const r = db.prepare("SELECT * FROM recall_traces WHERE id = ?").get(id2);
  return r ? rowToTrace(r) : null;
}

// src/knowledge.ts
var import_node_crypto2 = require("crypto");

// src/summarize.ts
function providerName(provider) {
  if (!provider.apiUrl) return provider.provider;
  let host;
  try {
    host = new URL(provider.apiUrl).hostname;
  } catch {
    return provider.provider;
  }
  const known = { "openrouter.ai": "openrouter", "api.openai.com": "openai", "api.anthropic.com": "anthropic" };
  return known[host] ?? host;
}
async function callSummaryProvider(provider, prompt) {
  const model = provider.model;
  const apiKey = provider.apiKey;
  let url = provider.apiUrl;
  if (!url) {
    url = provider.provider === "anthropic" ? "https://api.anthropic.com/v1/messages" : "https://api.openai.com/v1/chat/completions";
  }
  const isAnthropic = provider.provider === "anthropic" || url.endsWith("/v1/messages");
  if (isAnthropic) {
    const headers2 = {
      "Content-Type": "application/json",
      ...apiKey ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" } : {}
    };
    const response2 = await fetch(url, {
      method: "POST",
      headers: headers2,
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }]
      })
    });
    if (!response2.ok) {
      throw new Error(
        `Summary provider error: ${response2.status} ${response2.statusText}`
      );
    }
    const data2 = await response2.json();
    const text2 = Array.isArray(data2?.content) ? data2.content.map((c) => c?.text ?? "").join("") : "";
    if (!text2) {
      throw new Error("Summary provider returned no text content");
    }
    return text2;
  }
  const headers = {
    "Content-Type": "application/json",
    ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
  };
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" }
    })
  });
  if (!response.ok) {
    throw new Error(
      `Summary provider error: ${response.status} ${response.statusText}`
    );
  }
  const data = await response.json();
  const text = typeof data?.choices?.[0]?.message?.content === "string" ? data.choices[0].message.content : "";
  if (!text) {
    throw new Error("Summary provider returned no text content");
  }
  return text;
}

// src/knowledge.ts
var SOURCE_TYPES = ["lesson_learned", "contextual_note", "session_summary", "codebase_fact"];
var MAX_SOURCES = 40;
var MAX_COMPARED = 1e3;
var SAME_THEME = 0.45;
var MAX_THEME = 12;
var AT_ONCE = 5;
var MAX_NOTE = 1200;
var MAX_GROUPS = 20;
var CONSIDERED_KEY = "knowledge:considered:explains";
var EXPLANATION = "explanation";
var SESSIONS_TO_BELIEVE = 2;
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var j = (v, d) => {
  try {
    return v == null ? d : JSON.parse(String(v));
  } catch {
    return d;
  }
};
function rowToKnowledge(r) {
  return {
    id: String(r.id),
    code: String(r.code),
    lineage: String(r.lineage),
    version: Number(r.version),
    status: r.status,
    kind: String(r.kind),
    title: String(r.title),
    pattern: String(r.pattern ?? ""),
    when: String(r.when_text ?? ""),
    then: String(r.then_text ?? ""),
    steps: j(r.steps, []),
    scope: String(r.scope),
    projectId: r.project_id ?? null,
    domain: r.domain ?? null,
    sourceIds: j(r.source_ids, []),
    evidence: j(r.evidence, []),
    counterexamples: j(r.counterexamples, []),
    exceptions: j(r.exceptions, []),
    issues: j(r.issues, []),
    memoryId: r.memory_id ?? null,
    runId: r.run_id ?? null,
    supersedes: r.supersedes ?? null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  };
}
function listKnowledge(db, opts = {}) {
  const rows = db.prepare("SELECT * FROM knowledge ORDER BY updated_at DESC").all();
  return rows.map(rowToKnowledge).filter((k) => opts.status ? k.status === opts.status : opts.includeHistory || k.status !== "superseded" && k.status !== "rejected");
}
function getKnowledge(db, id2) {
  const r = db.prepare("SELECT * FROM knowledge WHERE id = ? OR code = ? ORDER BY status = 'active' DESC, version DESC LIMIT 1").get(id2, id2);
  return r ? rowToKnowledge(r) : null;
}
function knowledgeVersions(db, lineage) {
  return db.prepare("SELECT * FROM knowledge WHERE lineage = ? ORDER BY version DESC").all(lineage).map(rowToKnowledge);
}
function listRuns(db, limit = 20) {
  return db.prepare("SELECT * FROM consolidation_runs ORDER BY created_at DESC LIMIT ?").all(limit).map((r) => ({
    id: String(r.id),
    scope: j(r.scope, {}),
    status: String(r.status),
    method: String(r.method),
    summary: j(r.summary, {}),
    error: r.error ?? null,
    createdAt: String(r.created_at),
    finishedAt: r.finished_at ?? null
  }));
}
function selectSources(store, req) {
  const db = store.connection();
  const pid = store.projectId;
  const scopeSql = `(project_id IS ? OR project_id IS NULL) AND NOT EXISTS (
    SELECT 1 FROM relationships r JOIN memories n ON n.id = r.source_id AND n.status = 'active' WHERE r.target_id = memories.id AND r.type = 'contradicts')`;
  if (req.ids && req.ids.length > 0) {
    const ids = req.ids.slice(0, MAX_SOURCES);
    const ph = ids.map(() => "?").join(",");
    return db.prepare(`SELECT id, content, type, category, scope, project_id, domain, tags, weight, confidence, created_at, embedding FROM memories WHERE status = 'active' AND id IN (${ph}) AND ${scopeSql}`).all(...ids, pid);
  }
  const tph = SOURCE_TYPES.map(() => "?").join(",");
  const params = [...SOURCE_TYPES, pid];
  let sql = `SELECT id, content, type, category, scope, project_id, domain, tags, weight, confidence, created_at, embedding FROM memories WHERE status = 'active' AND type IN (${tph}) AND ${scopeSql}`;
  if (req.domain) {
    sql += " AND domain = ?";
    params.push(req.domain);
  }
  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(MAX_COMPARED);
  return db.prepare(sql).all(...params);
}
function groupByMeaning(rows) {
  const items = rows.flatMap((row) => {
    const v = embeddingFromBuffer(row.embedding);
    const norm = v ? Math.hypot(...v) : 0;
    return v && norm > 0 ? [{ row, v: v.map((x) => x / norm) }] : [];
  });
  const dot = (a, b) => {
    if (a.length !== b.length) return 0;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  };
  const pairs = [];
  for (let i = 0; i < items.length; i++) {
    for (let k = i + 1; k < items.length; k++) {
      const s = dot(items[i].v, items[k].v);
      if (s >= SAME_THEME) pairs.push([s, i, k]);
    }
  }
  pairs.sort((a, b) => b[0] - a[0]);
  const groups = items.map((x, i) => ({ members: [i], sum: Float32Array.from(x.v) }));
  const at = items.map((_, i) => i);
  for (const [, i, k] of pairs) {
    const [a, b] = [groups[at[i]], groups[at[k]]];
    if (a === b || a.members.length + b.members.length > MAX_THEME) continue;
    if (dot(a.sum, b.sum) / (a.members.length * b.members.length) < SAME_THEME) continue;
    for (let d = 0; d < a.sum.length; d++) a.sum[d] += b.sum[d];
    for (const m of b.members) at[m] = at[i];
    a.members.push(...b.members);
    b.members = [];
  }
  return groups.filter((g) => g.members.length >= 2).map((g) => g.members.map((m) => items[m].row));
}
function groupSources(db, rows, explicit) {
  if (explicit) return rows.length >= 2 ? [rows] : [];
  const fromSeveral = (g) => new Set(g.flatMap((r) => [...sessionsBehind(db, r.id)])).size >= SESSIONS_TO_BELIEVE;
  if (rows.some((r) => r.embedding)) return groupByMeaning(rows).filter(fromSeveral);
  const by = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const k = r.domain ?? "(no domain)";
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return [...by.values()].filter((g) => g.length >= 2).map((g) => g.sort((a, b) => b.weight - a.weight).slice(0, MAX_SOURCES)).filter(fromSeveral);
}
function firstSentence(s, max = 160) {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  const out = m ? m[1] : t;
  return out.length > max ? `${out.slice(0, max - 1)}\u2026` : out;
}
var words2 = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
var notes = (group) => group.map((r) => `- [${r.id}] (${r.created_at.slice(0, 10)}) ${r.category === "learned" ? "Went wrong in several sessions: " : ""}${r.content.slice(0, MAX_NOTE)}`).join("\n");
var QUESTION = `Below are things AI agents ran into or wrote down, in different work sessions. Each starts with its id and date.

Is there something TRUE that you only see by putting several of them together: one cause or fact that explains different things that happened?
That is knowledge. It reads like this:
"The weekly backup fills the disk that the report job and the photo uploads share. That is why both fail on Monday mornings; neither has a bug of its own. Moving the backup to another disk ends both."
First the cause, then what it makes go wrong, then what ends it or how to work with it.

This is NOT knowledge:
- the same advice, error or fact said more than once
- several facts about one subject in a row: everything in it must happen because of the one cause
- something one note tells, while the others are only about the same subject and nothing in them is explained by it
- a plan, a to-do, a status, a decision somebody still has to make, or what happened to one pull request, version or release
- something that was fixed or changed since, so it no longer goes wrong
- why people do something, how a product works, or what somebody prefers
- a cause you would have to guess: a note must say it

It IS knowledge when one note says the cause and others are what it causes, even if that note names them itself.

Many groups hold none. Then return {"knowledge": null}.
Otherwise return {"title": str, "knowledge": str, "explains": [{"id": str, "what": str}], "cause": {"id": str, "quote": str}}
- title: the point itself as a statement in the same plain words, under 12 words, no order
- knowledge: three or four short sentences, about 50 words, the way you would tell it to a smart person who does not program and has not seen the notes. Say what a thing does, not what it is called in the code: no functions, files, settings, formulas or test scores. Keep only a name or command the reader has to recognize or type, exactly as written, and say what it is. No ids, dates or history.
- explains: the different things that happened and that this explains, at least two, each from its own note and in a few words
- cause: the note that says the cause, with its exact words
Return JSON only.`;
var REFUTE = `Try to refute it. Answer each with true or false:
- backed: the notes back every sentence, and nothing is guessed or stretched
- connects: it has one cause, and at least two different things happen because of it; it is not one thing told twice, and nothing in it stands apart from that cause
- current: by the notes it still holds today; it was not fixed, replaced or taken back
- lasting: it will help with work nobody has thought of yet; it is no plan, status, open decision or record of one piece of work
Return JSON only: {"backed": bool, "connects": bool, "current": bool, "lasting": bool}`;
async function askModel(store, prompt) {
  const text = await callSummaryProvider(store.settings.summaryProvider, prompt);
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Model reply had no JSON object.");
  return JSON.parse(m[0]);
}
async function look(store, group) {
  const raw = await askModel(store, `${QUESTION}

${notes(group)}`);
  if (!raw.title || !raw.knowledge || !Array.isArray(raw.explains)) return null;
  const byId = new Map(group.map((g) => [g.id, g]));
  const explains = [...new Map(raw.explains.filter((e) => e?.id && byId.has(e.id)).map((e) => [e.id, String(e.what ?? "").slice(0, 240)]))];
  const quote = String(raw.cause?.quote ?? "").trim().slice(0, 400);
  const from = byId.get(raw.cause?.id ?? "");
  const isSaid = !!from && words2(quote).split(" ").length >= 3 && words2(from.content).includes(words2(quote));
  if (explains.length < 2 || !isSaid) return null;
  return {
    title: String(raw.title).trim().replace(/\.$/, "").slice(0, 120),
    text: String(raw.knowledge).trim().slice(0, 900),
    evidence: [
      ...explains.map(([memoryId, note]) => ({ memoryId, note, role: "supports", shows: true })),
      { memoryId: from.id, note: quote, role: "cause", shows: true }
    ]
  };
}
var memoriesIn = (f) => new Set(f.evidence.map((e) => e.memoryId));
var sameThing = (a, b) => [...memoriesIn(a)].filter((id2) => memoriesIn(b).has(id2)).length >= 2;
async function workOut(store, group) {
  const [a, b] = await Promise.all([look(store, group), look(store, group)]);
  if (!a && !b) return null;
  let found = a && b && sameThing(a, b) ? a : null;
  if (!found) {
    const c = await look(store, group);
    found = c && [a, b].find((x) => x && sameThing(x, c)) || null;
  }
  if (!found) return null;
  const claim = `An AI brain put this together from the notes below and wants to tell it to every agent as knowledge:

"${found.title}. ${found.text}"
It says this explains: ${found.evidence.filter((e) => e.role === "supports").map((e) => e.note).join("; ")}`;
  const checks = await Promise.all([1, 2, 3].map(() => askModel(store, `${claim}

${REFUTE}

${notes(group)}`)));
  return ["backed", "connects", "current", "lasting"].every((point) => checks.filter((c) => c[point] === true).length >= 2) ? found : null;
}
function pointingAt(db, ids, type) {
  if (ids.length === 0) return [];
  const rows = db.prepare(
    `SELECT DISTINCT m.id, m.content, m.status FROM relationships r JOIN memories m ON m.id = r.source_id
       WHERE r.type = ? AND r.target_id IN (${ids.map(() => "?").join(",")})`
  ).all(type, ...ids);
  const counts = (m) => m.status === "active" || type === "contradicts" && lastSwitch(db, m.id) !== "archive";
  return rows.filter(counts).map((m) => ({ memoryId: m.id, role: type === "contradicts" ? "counterexample" : "exception", note: firstSentence(m.content, 160) }));
}
function sessionsBehind(db, memoryId) {
  const who = (json) => `COALESCE(json_extract(${json}, '$.conversation'), json_extract(${json}, '$.session'))`;
  const rows = db.prepare(
    `SELECT CASE WHEN json_valid(source) THEN ${who("source")} END AS s FROM memories WHERE id = ?
       UNION
       SELECT ${who("detail")} FROM memory_events WHERE memory_id = ? AND action = 'reinforce'
       UNION
       SELECT j.value FROM memories m, json_each(m.metadata, '$.seenIn') j WHERE m.id = ? AND m.category = 'learned'`
  ).all(memoryId, memoryId, memoryId);
  return new Set(rows.map((x) => x.s).filter((x) => !!x));
}
function lastSwitch(db, memoryId) {
  return db.prepare("SELECT action FROM memory_events WHERE memory_id = ? AND action IN ('archive', 'restore') ORDER BY seq DESC LIMIT 1").get(memoryId)?.action;
}
function weigh(db, k) {
  const status = db.prepare("SELECT status FROM memories WHERE id = ?");
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  const rests = restsOn(k);
  const sessions = new Set(shown.flatMap((id2) => [...sessionsBehind(db, id2)]));
  if (k.memoryId) for (const s of sessionsBehind(db, k.memoryId)) sessions.add(s);
  const vouched = !!k.memoryId && !!db.prepare("SELECT 1 FROM memory_events WHERE memory_id = ? AND actor = 'ui' AND action IN ('knowledge', 'reinforce', 'restore') AND COALESCE(reason, '') NOT LIKE 'confirmed by agent:%' LIMIT 1").get(k.memoryId);
  const stated = db.prepare("SELECT memory_id FROM knowledge WHERE lineage = ? AND memory_id IS NOT NULL").all(k.lineage).map((x) => x.memory_id);
  const ruleWrong = pointingAt(db, stated, "contradicts").filter((e) => !k.sourceIds.includes(e.memoryId));
  const sourceWrong = pointingAt(db, rests, "contradicts").filter((e) => !ruleWrong.some((x) => x.memoryId === e.memoryId));
  const takenBack = rests.some((id2) => status.get(id2)?.status === "archived" && lastSwitch(db, id2) === "archive");
  const deleted = k.issues.some((x) => /\bdeleted\b|\bpurged\b/.test(x));
  const base = { sessions: sessions.size, needed: SESSIONS_TO_BELIEVE, vouched, against: [...ruleWrong, ...sourceWrong] };
  const doubt = ruleWrong.length ? "A newer memory corrects it." : sourceWrong.length ? "A newer memory corrects something it was built on." : takenBack ? "A memory it was built on was archived." : deleted ? "A memory it was built on was deleted." : null;
  if (doubt) return { ...base, stand: "doubt", why: doubt };
  if (vouched) return { ...base, stand: "belief", why: "You confirmed it, and nothing disputes it." };
  if (sessions.size >= SESSIONS_TO_BELIEVE) return { ...base, stand: "belief", why: `${sessions.size} separate sessions are behind it, and nothing disputes it.` };
  return {
    ...base,
    stand: "hunch",
    why: sessions.size ? "Only one session is behind it so far." : "No session is known to be behind it yet."
  };
}
var OPEN_STATUS = ["candidate", "active", "needs_review"];
var settling = /* @__PURE__ */ new WeakMap();
function settleKnowledge(root) {
  const db = root.connection();
  const run = (settling.get(db) ?? Promise.resolve()).then(() => settle(root));
  settling.set(db, run.catch(() => void 0));
  return run;
}
async function settle(root) {
  const db = root.connection();
  const out = { believed: [], doubted: [] };
  for (const k of listKnowledge(db).filter((x) => OPEN_STATUS.includes(x.status))) {
    const { stand, why, sessions } = weigh(db, k);
    if (stand === "belief") {
      if (k.status !== "active") {
        await believe(root, k, why, sessions);
        out.believed.push(k.code);
      } else if (k.memoryId && db.prepare("SELECT status FROM memories WHERE id = ?").get(k.memoryId)?.status !== "active") {
        setStatus(db, k.id, "retired");
      }
      continue;
    }
    const next = stand === "doubt" ? "needs_review" : "candidate";
    if (k.memoryId) withdrawRule(db, k.memoryId, `Rule ${k.code} is ${stand === "doubt" ? "in doubt" : "a hunch again"}: ${why}`, k.id);
    if (k.status !== next) {
      setStatus(db, k.id, next);
      if (stand === "doubt") out.doubted.push(k.code);
    }
  }
  return out;
}
function setStatus(db, id2, status) {
  db.prepare("UPDATE knowledge SET status = ?, updated_at = ? WHERE id = ?").run(status, now(), id2);
}
function nextCode(db) {
  const row = db.prepare("SELECT code FROM knowledge ORDER BY created_at DESC, code DESC LIMIT 200").all();
  const max = row.reduce((m, r) => Math.max(m, Number(r.code.replace(/\D/g, "")) || 0), 0);
  return `K-${String(max + 1).padStart(3, "0")}`;
}
function overlap(a, b) {
  const A = new Set(a);
  const inter = b.filter((x) => A.has(x)).length;
  const union = (/* @__PURE__ */ new Set([...a, ...b])).size;
  return union ? inter / union : 0;
}
function restsOn(k) {
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  return shown.length ? shown : k.sourceIds;
}
function uncorrected(db, k) {
  return restsOn(k).filter((id2) => pointingAt(db, [id2], "contradicts").length === 0);
}
function sameExperience(k, ids) {
  if (overlap(k.sourceIds, ids) >= 0.5) return true;
  if (!k.evidence.some((e) => e.shows)) return false;
  const rests = restsOn(k);
  return rests.filter((x) => ids.includes(x)).length * 2 > rests.length;
}
function before(db, { rows, of }, explicit) {
  const ids = rows.map((g) => g.id);
  const near = listKnowledge(db, { includeHistory: true }).filter((k) => sameExperience(k, ids)).sort((a, b) => b.version - a.version);
  const prior = [of ? getKnowledge(db, of) : null, ...near].find((k) => !!k && OPEN_STATUS.includes(k.status));
  const settled = near.some((k) => k.status === "rejected" || k.status === "retired" && k.kind === EXPLANATION && sameSet(k.sourceIds, ids));
  const seen = prior?.kind === EXPLANATION && sameSet(prior.sourceIds, ids);
  return { prior, skip: seen || !prior && !explicit && settled || prior?.status === "active" && weigh(db, prior).vouched };
}
function keep(db, from, found, run) {
  const { counts } = run;
  const group = from.rows;
  const ids = group.map((g) => g.id);
  const { prior, skip } = before(db, from, run.explicit);
  if (skip || prior?.runId === run.id) {
    counts.unchanged++;
    return null;
  }
  const isOld = !!prior && prior.kind !== EXPLANATION;
  if (!found) {
    counts.noRule++;
    if (isOld) letGo(db, prior, "It says what to do, but explains nothing that several things have in common.");
    else if (prior && prior.status !== "active") letGo(db, prior, prior.status === "needs_review" ? "It no longer holds: something it was built on was corrected." : "On a second look its memories have no cause in common.");
    return null;
  }
  const projectId = group.find((g) => g.project_id)?.project_id ?? null;
  const domains = group.map((g) => g.domain).filter((d) => !!d);
  const id2 = generateUlid();
  const k = {
    id: id2,
    code: prior ? prior.code : nextCode(db),
    lineage: prior?.lineage ?? id2,
    version: prior ? prior.version + 1 : 1,
    status: "candidate",
    kind: EXPLANATION,
    title: found.title,
    pattern: "",
    when: "",
    then: found.text,
    steps: [],
    scope: projectId ? "project" : "global",
    projectId,
    domain: domains.sort((a, b) => domains.filter((d) => d === b).length - domains.filter((d) => d === a).length)[0] ?? null,
    sourceIds: ids,
    evidence: found.evidence,
    counterexamples: [],
    exceptions: pointingAt(db, ids, "exception_to"),
    issues: [],
    memoryId: null,
    runId: run.id,
    supersedes: prior?.id ?? null,
    createdAt: now(),
    updatedAt: now()
  };
  if (prior?.status === "active" && !isOld && weigh(db, k).stand !== "belief") {
    counts.unchanged++;
    return null;
  }
  insertKnowledge(db, k);
  if (prior && prior.status !== "active") setStatus(db, prior.id, "superseded");
  else if (isOld && weigh(db, k).stand !== "belief") {
    setStatus(db, prior.id, "superseded");
    if (prior.memoryId) withdrawRule(db, prior.memoryId, `Replaced by ${k.code} v${k.version}`, prior.id);
  }
  prior ? counts.versioned++ : counts.created++;
  return k;
}
function letGo(db, k, why) {
  if (k.memoryId) withdrawRule(db, k.memoryId, `${k.code} is no longer used: ${why}`, k.id);
  db.prepare("UPDATE knowledge SET status = 'retired', issues = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...k.issues, why]), now(), k.id);
}
var Considered = class {
  constructor(store, raw) {
    this.store = store;
    this.seen = j(raw, []);
  }
  store;
  seen;
  key(group) {
    return (0, import_node_crypto2.createHash)("sha256").update(group.map((g) => g.id).sort().join(",")).digest("hex").slice(0, 16);
  }
  has(group) {
    return this.seen.includes(this.key(group));
  }
  async add(group) {
    if (this.has(group)) return;
    this.seen = [...this.seen, this.key(group)].slice(-2e3);
    await this.store.setMeta(CONSIDERED_KEY, JSON.stringify(this.seen));
  }
};
async function inTurns(items, most, work) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]).then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(most, items.length) }, worker));
  return out;
}
async function runConsolidation(store, req = {}) {
  const db = store.connection();
  const runId = generateUlid();
  const explicit = !!(req.ids && req.ids.length);
  const provider = store.settings.summaryProvider;
  if (!provider?.apiKey || req.useModel === false) {
    if (req.background) return { run: null, knowledge: [] };
    throw new MemoryStoreError("Seeing what several memories have in common takes a processing model. Set one up in Settings first.");
  }
  const counts = { sources: 0, groups: 0, created: 0, versioned: 0, unchanged: 0, noRule: 0 };
  const sources = selectSources(store, req);
  let groups = groupSources(db, sources, explicit).map((rows) => ({ rows }));
  const considered = new Considered(store, await store.getMeta(CONSIDERED_KEY));
  if (req.background && store.projectId) groups = groups.filter((g) => g.rows.some((r) => r.project_id));
  if (!explicit) {
    endCorrected(db, store.projectId ?? null);
    const all = [...secondLooks(store, sources), ...groups];
    groups = all.filter((g, i) => !considered.has(g.rows) && all.findIndex((x) => considered.key(x.rows) === considered.key(g.rows)) === i && !before(db, g, false).skip).slice(0, req.background?.groupsLeft ?? MAX_GROUPS);
  }
  if (req.background) {
    req.background.groupsLeft -= groups.length;
    if (!groups.length) return { run: null, knowledge: [] };
  }
  counts.sources = sources.length;
  counts.groups = groups.length;
  const created = [];
  db.prepare("INSERT INTO consolidation_runs (id, scope, status, method, summary, created_at) VALUES (?, ?, 'running', ?, '{}', ?)").run(
    runId,
    JSON.stringify({ ids: req.ids ?? null, domain: req.domain ?? null, projectId: store.projectId, ...req.background ? { background: true } : {} }),
    `model:${providerName(provider)}/${provider.model}`,
    now()
  );
  try {
    if (explicit && sources.length < 2) throw new MemoryStoreError("Select at least two active experiences in scope to consolidate.");
    const answers = await inTurns(groups, AT_ONCE, async (g) => before(db, g, explicit).skip ? null : workOut(store, g.rows));
    for (const [i, answer] of answers.entries()) {
      if (answer.status === "rejected") continue;
      const k = keep(db, groups[i], answer.value, { id: runId, explicit, counts });
      if (k) created.push(k);
      await considered.add(groups[i].rows);
    }
    await settleKnowledge(store);
    const failed = answers.find((a) => a.status === "rejected");
    if (failed) throw failed.reason;
    db.prepare("UPDATE consolidation_runs SET status = 'completed', summary = ?, finished_at = ? WHERE id = ?").run(JSON.stringify(counts), now(), runId);
  } catch (err) {
    db.prepare("UPDATE consolidation_runs SET status = 'failed', error = ?, summary = ?, finished_at = ? WHERE id = ?").run(
      err instanceof Error ? err.message : String(err),
      JSON.stringify(counts),
      now(),
      runId
    );
    throw err;
  }
  return { run: listRuns(db, 50).find((r) => r.id === runId) ?? null, knowledge: created.map((k) => getKnowledge(db, k.id)) };
}
function endCorrected(db, projectId) {
  for (const k of listKnowledge(db, { status: "needs_review" })) {
    if (k.projectId === projectId && weigh(db, k).stand === "doubt" && restsOn(k).some((id2) => pointingAt(db, [id2], "contradicts").length) && uncorrected(db, k).length < 2) letGo(db, k, "It is over: what it was built on was corrected.");
  }
}
function secondLooks(store, sources) {
  const db = store.connection();
  const byId = new Map(sources.map((r) => [r.id, r]));
  return listKnowledge(db).filter((k) => OPEN_STATUS.includes(k.status) && k.projectId === (store.projectId ?? null)).flatMap((k) => {
    const against = k.status === "needs_review" ? weigh(db, k).against.map((e) => e.memoryId) : [];
    if (k.kind === EXPLANATION && !against.length || against.some((id2) => !byId.has(id2))) return [];
    return [{ rows: [.../* @__PURE__ */ new Set([...k.sourceIds, ...against])].flatMap((id2) => byId.get(id2) ?? []), of: k.id }];
  }).filter((g) => g.rows.length >= 2);
}
function sameSet(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x));
}
function insertKnowledge(db, k) {
  db.prepare(
    `INSERT INTO knowledge (id, code, lineage, version, status, kind, title, pattern, when_text, then_text, steps, scope, project_id, domain, source_ids, evidence, counterexamples, exceptions, issues, memory_id, run_id, supersedes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    k.id,
    k.code,
    k.lineage,
    k.version,
    k.status,
    k.kind,
    k.title,
    k.pattern,
    k.when,
    k.then,
    JSON.stringify(k.steps),
    k.scope,
    k.projectId,
    k.domain,
    JSON.stringify(k.sourceIds),
    JSON.stringify(k.evidence),
    JSON.stringify(k.counterexamples),
    JSON.stringify(k.exceptions),
    JSON.stringify(k.issues),
    k.memoryId,
    k.runId,
    k.supersedes,
    k.createdAt,
    k.updatedAt
  );
}
async function believe(root, k, why, sessions) {
  const db = root.connection();
  const store = k.scope === "project" && k.projectId && k.projectId !== root.projectId ? root.forProject(k.projectId) : root;
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  let memoryId = k.memoryId;
  if (memoryId) {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(now(), memoryId);
  } else {
    const mem = await store.store({
      content: ruleText(k),
      type: "task_pattern",
      scope: k.scope === "project" ? "project" : "global",
      domain: k.domain ?? void 0,
      confidence: Math.min(0.95, 0.5 + 0.1 * sessions),
      tags: ["knowledge", k.code.toLowerCase()],
      metadata: { knowledgeId: k.id, lineage: k.lineage, version: k.version, synthesized: true, sourceEpisodeIds: shown }
    });
    memoryId = mem.id;
    for (const sid of shown) {
      try {
        await store.relate(sid, mem.id, "derived_from");
      } catch {
      }
    }
  }
  db.exec("BEGIN");
  try {
    for (const old of knowledgeVersions(db, k.lineage)) {
      if (old.id === k.id || old.status !== "active") continue;
      setStatus(db, old.id, "superseded");
      if (old.memoryId && old.memoryId !== memoryId) withdrawRule(db, old.memoryId, `Replaced by ${k.code} v${k.version}`, old.id);
    }
    db.prepare("UPDATE knowledge SET status = 'active', memory_id = ?, updated_at = ? WHERE id = ?").run(memoryId, now(), k.id);
    recordEvent(db, memoryId, "knowledge", `Believed: ${why}`, { knowledgeId: k.id, sources: shown }, "brain");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
async function rejectKnowledge(root, id2, reason, instead) {
  const db = root.connection();
  const k = getKnowledge(db, id2);
  if (!k) throw new MemoryStoreError(`Knowledge ${id2} not found.`);
  if (!OPEN_STATUS.includes(k.status)) throw new MemoryStoreError(`${k.code} is already out of use.`);
  const given = reason?.trim();
  const why = given || "You said it is wrong";
  const right = instead?.trim();
  if (right) {
    const store = k.scope === "project" && k.projectId && k.projectId !== root.projectId ? root.forProject(k.projectId) : root;
    const mem = await storeMemory(
      store,
      { content: right, type: "lesson_learned", scope: k.scope === "project" ? "project" : "global", domain: k.domain ?? void 0, confidence: 0.9, tags: ["correction"], category: "correction", metadata: { corrects: k.code } },
      why,
      "ui"
    );
    if (k.memoryId) await relateMemories(store, mem.id, k.memoryId, "contradicts", why, "ui");
  }
  db.prepare("UPDATE knowledge SET status = 'rejected', issues = ?, updated_at = ? WHERE id = ?").run(JSON.stringify([...k.issues, given ? `You said it is wrong: ${given}` : "You said it is wrong."]), now(), k.id);
  if (k.memoryId) withdrawRule(db, k.memoryId, `Rule ${k.code} is wrong: ${why}`, k.id, "ui");
  return getKnowledge(db, k.id);
}

// src/evaluation.ts
var import_node_fs3 = require("fs");
var import_node_crypto3 = require("crypto");
var import_node_os3 = require("os");
var import_node_path3 = require("path");
var now2 = () => (/* @__PURE__ */ new Date()).toISOString();
var j2 = (v, d) => {
  try {
    return v == null ? d : JSON.parse(String(v));
  } catch {
    return d;
  }
};
function validateTaskSet(raw) {
  const t = raw;
  if (!t || typeof t !== "object") throw new Error("Task set must be a JSON object.");
  if (!t.name || !t.version) throw new Error("Task set needs a name and a version.");
  if (!Array.isArray(t.cases) || t.cases.length === 0) throw new Error("Task set needs at least one case.");
  if (t.cases.length > 200) throw new Error("Task sets are limited to 200 cases.");
  const seen = /* @__PURE__ */ new Set();
  for (const c of t.cases) {
    if (!c.id || !c.prompt || !c.family) throw new Error("Every case needs id, family and prompt.");
    if (seen.has(c.id)) throw new Error(`Duplicate case id ${c.id}.`);
    seen.add(c.id);
    if (!c.rubric || !c.rubric.mustInclude?.length && !c.rubric.mustNotInclude?.length) throw new Error(`Case ${c.id} needs a rubric with mustInclude or mustNotInclude.`);
    if (c.rubric.knownFailure) new RegExp(c.rubric.knownFailure, "i");
  }
  return t;
}
function taskSetDir() {
  return (0, import_node_path3.join)((0, import_node_os3.homedir)(), ".config", "realmemory", "evals");
}
function listTaskSets(dirs = [taskSetDir()]) {
  const out = [];
  for (const dir of dirs) {
    if (!(0, import_node_fs3.existsSync)(dir)) continue;
    for (const f of (0, import_node_fs3.readdirSync)(dir).filter((x) => x.endsWith(".json")).sort()) {
      const file = (0, import_node_path3.join)(dir, f);
      try {
        const t = validateTaskSet(JSON.parse((0, import_node_fs3.readFileSync)(file, "utf8")));
        out.push({ file, name: t.name, version: t.version, cases: t.cases.length });
      } catch (e) {
        out.push({ file, name: f, version: "?", cases: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return out;
}
function loadTaskSet(file, allowedDirs = [taskSetDir()]) {
  const full = (0, import_node_path3.resolve)(file);
  if (!allowedDirs.some((d) => full.startsWith((0, import_node_path3.resolve)(d) + "/"))) throw new Error("Task sets are read only from the evals folder.");
  if ((0, import_node_fs3.statSync)(full).size > 2e6) throw new Error("Task set file is too large.");
  return validateTaskSet(JSON.parse((0, import_node_fs3.readFileSync)(full, "utf8")));
}
var SYSTEM = `Answer the task. If you rely on a memory from the context, cite it as [mem:ID]. Do not cite anything that is not in the context.`;
function modelProvider(cfg) {
  return {
    id: providerName(cfg),
    model: cfg.model,
    answer: (prompt, context) => callSummaryProvider(cfg, `${SYSTEM}

${context ? `Context from memory:
${context}

` : "No memory context is available.\n\n"}Task:
${prompt}`)
  };
}
var testProvider = {
  id: "test",
  model: "deterministic-context-echo-v1",
  async answer(_prompt, context) {
    if (!context.trim()) return "No prior context. Proceeding with default assumptions.";
    const out = [];
    for (const line of context.split("\n")) {
      const m = line.match(/^\s*\d+\.\s*(?:\[mem:([^\]]+)\]\s*)?\[[^\]]*\]\s*(.*)$/);
      if (m) out.push(m[1] ? `${m[2]} [mem:${m[1]}]` : m[2]);
    }
    return out.join("\n");
  }
};
function gradeCase(spec, output, retrieved, snapshotAt, isValid) {
  const lower = output.toLowerCase();
  const missing = (spec.rubric.mustInclude ?? []).filter((p) => !lower.includes(p.toLowerCase()));
  const forbidden = (spec.rubric.mustNotInclude ?? []).filter((p) => lower.includes(p.toLowerCase()));
  const repeatedKnownFailure = spec.rubric.knownFailure ? new RegExp(spec.rubric.knownFailure, "i").test(output) : false;
  const cited = [...new Set([...output.matchAll(/\[mem:([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]))];
  const validEvidence = [];
  const invalidEvidence = [];
  const got = new Map(retrieved.map((r) => [r.id, r]));
  for (const id2 of cited) {
    const r = got.get(id2);
    if (!r) invalidEvidence.push({ id: id2, why: "not retrieved for this case" });
    else if (r.createdAt > snapshotAt) invalidEvidence.push({ id: id2, why: "recorded after the snapshot" });
    else if (spec.domain && r.domain && r.domain !== spec.domain) invalidEvidence.push({ id: id2, why: `domain ${r.domain} does not apply` });
    else {
      const why = isValid(id2);
      why ? invalidEvidence.push({ id: id2, why }) : validEvidence.push(id2);
    }
  }
  return { missing, forbidden, repeatedKnownFailure, cited, validEvidence, invalidEvidence };
}
var cancelled = /* @__PURE__ */ new Set();
function cancelEvaluation(db, runId) {
  const r = db.prepare("SELECT status FROM eval_runs WHERE id = ?").get(runId);
  if (!r || r.status !== "running" && r.status !== "queued") return false;
  cancelled.add(runId);
  return true;
}
function createEvaluation(store, opts) {
  const db = store.connection();
  const id2 = generateUlid();
  const tmp = (0, import_node_fs3.mkdtempSync)((0, import_node_path3.join)((0, import_node_os3.tmpdir)(), "realmemory-eval-"));
  const snapshotPath = (0, import_node_path3.join)(tmp, "snapshot.db");
  const createdAt = now2();
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
  const hash = (0, import_node_crypto3.createHash)("sha256").update((0, import_node_fs3.readFileSync)(snapshotPath)).digest("hex");
  const counts = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM memories").get();
  const k = db.prepare("SELECT COUNT(*) AS c FROM knowledge WHERE status = 'active'").get();
  const config = {
    provider: opts.provider.id,
    model: opts.provider.model,
    harness: "realmemory-paired-v1: same prompt, provider and budget; off = no memory context, on = MemoryStore.recall context",
    recall: { scope: "all", limit: opts.limit ?? 5, traverse: true },
    budget: { maxOutputChars: opts.maxOutputChars ?? 4e3, contextChars: 6e3 },
    rubric: "deterministic: mustInclude all, mustNotInclude none; knownFailure regex; evidence = cited [mem:ID] retrieved, active, in scope, pre-snapshot",
    cases: opts.taskSet.cases.length
  };
  const snapshot2 = {
    takenAt: createdAt,
    sha256: hash,
    memories: counts.total,
    activeMemories: counts.active ?? 0,
    activeKnowledge: k.c,
    projectId: store.projectId
  };
  db.prepare("INSERT INTO eval_runs (id, status, task_set, task_set_version, config, snapshot, created_at) VALUES (?, 'queued', ?, ?, ?, ?, ?)").run(
    id2,
    opts.taskSet.name,
    opts.taskSet.version,
    JSON.stringify(config),
    JSON.stringify(snapshot2),
    createdAt
  );
  return { runId: id2, snapshotPath, tmp };
}
async function executeEvaluation(store, runId, snapshotPath, tmp, opts) {
  const db = store.connection();
  const run = getEvaluation(db, runId);
  db.prepare("UPDATE eval_runs SET status = 'running' WHERE id = ?").run(runId);
  const snap = new MemoryStore({ ...store.settings, storagePath: snapshotPath });
  let failure = null;
  try {
    await snap.init();
    const sdb = snap.connection();
    const snapshotAt = String(run.snapshot.takenAt);
    const validity = (id2) => {
      const r = sdb.prepare("SELECT status, project_id FROM memories WHERE id = ?").get(id2);
      if (!r) return "not in the snapshot";
      if (r.status !== "active") return "archived in the snapshot";
      if (r.project_id && !store.browsesAllProjects && r.project_id !== store.projectId) return "belongs to another project";
      return null;
    };
    const cap = (s) => s.slice(0, run.config.budget.maxOutputChars);
    const insert = db.prepare(
      "INSERT INTO eval_cases (id, run_id, case_id, family, condition, status, passed, output, retrieved, grade, error, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const spec of opts.taskSet.cases) {
      for (const condition of ["off", "on"]) {
        const started = now2();
        if (cancelled.has(runId)) {
          insert.run(generateUlid(), runId, spec.id, spec.family, condition, "cancelled", 0, "", "[]", "{}", null, started, now2());
          continue;
        }
        let retrieved = [];
        try {
          let context = "";
          if (condition === "on") {
            sdb.exec("BEGIN");
            try {
              const results = await snap.recall({ query: spec.prompt, scope: "all", limit: run.config.recall.limit, traverse: true, domain: spec.domain });
              retrieved = results.map((r) => ({ id: r.memory.id, type: r.memory.type, scope: r.memory.scope, domain: r.memory.domain ?? null, createdAt: r.memory.createdAt }));
              context = formatRecallResults(results, { cite: true }).slice(0, run.config.budget.contextChars);
            } finally {
              sdb.exec("ROLLBACK");
            }
          }
          const output = cap(await opts.provider.answer(spec.prompt, context));
          const grade = gradeCase(spec, output, retrieved, snapshotAt, validity);
          const passed = grade.missing.length === 0 && grade.forbidden.length === 0;
          insert.run(generateUlid(), runId, spec.id, spec.family, condition, passed ? "passed" : "failed", passed ? 1 : 0, output, JSON.stringify(retrieved), JSON.stringify(grade), null, started, now2());
        } catch (e) {
          insert.run(generateUlid(), runId, spec.id, spec.family, condition, "error", 0, "", JSON.stringify(retrieved), "{}", e instanceof Error ? e.message : String(e), started, now2());
        }
      }
    }
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
  } finally {
    await snap.close().catch(() => void 0);
    (0, import_node_fs3.rmSync)(tmp, { recursive: true, force: true });
  }
  const status = failure ? "failed" : cancelled.has(runId) ? "cancelled" : "completed";
  cancelled.delete(runId);
  const summary = summarize(listCases(db, runId), opts.taskSet);
  db.prepare("UPDATE eval_runs SET status = ?, summary = ?, error = ?, finished_at = ? WHERE id = ?").run(status, JSON.stringify(summary), failure, now2(), runId);
  return getEvaluation(db, runId);
}
function summarize(cases, taskSet) {
  const by = /* @__PURE__ */ new Map();
  for (const c of cases) {
    const e = by.get(c.caseId) ?? { family: c.family };
    e[c.condition] = c;
    by.set(c.caseId, e);
  }
  const s = {
    cases: by.size,
    completedPairs: 0,
    errors: { off: 0, on: 0 },
    taskSuccess: { off: 0, on: 0 },
    repeatedKnownFailures: { off: 0, on: 0, applicable: 0 },
    supportedDecisions: { off: 0, on: 0 },
    paired: { passBoth: 0, improve: 0, regress: 0, failBoth: 0 },
    families: [],
    regressions: []
  };
  const fam = /* @__PURE__ */ new Map();
  const specs = new Map((taskSet?.cases ?? []).map((c) => [c.id, c]));
  for (const [caseId, p] of by) {
    if (p.off?.status === "error") s.errors.off++;
    if (p.on?.status === "error") s.errors.on++;
    const done = (c) => c && (c.status === "passed" || c.status === "failed");
    if (!done(p.off) || !done(p.on)) continue;
    s.completedPairs++;
    const off = p.off.passed;
    const on = p.on.passed;
    if (off) s.taskSuccess.off++;
    if (on) s.taskSuccess.on++;
    const applicable = !!specs.get(caseId)?.rubric.knownFailure || p.off.grade.repeatedKnownFailure || p.on.grade.repeatedKnownFailure;
    if (applicable) s.repeatedKnownFailures.applicable++;
    if (p.off.grade.repeatedKnownFailure) s.repeatedKnownFailures.off++;
    if (p.on.grade.repeatedKnownFailure) s.repeatedKnownFailures.on++;
    if (off && p.off.grade.validEvidence?.length) s.supportedDecisions.off++;
    if (on && p.on.grade.validEvidence?.length) s.supportedDecisions.on++;
    if (off && on) s.paired.passBoth++;
    else if (!off && on) s.paired.improve++;
    else if (off && !on) {
      s.paired.regress++;
      s.regressions.push({ caseId, family: p.family, title: specs.get(caseId)?.title ?? caseId });
    } else s.paired.failBoth++;
    const f = fam.get(p.family) ?? { cases: 0, off: 0, on: 0 };
    f.cases++;
    if (off) f.off++;
    if (on) f.on++;
    fam.set(p.family, f);
  }
  s.families = [...fam.entries()].map(([name, v]) => ({ name, ...v }));
  return s;
}
function rowToRun(r) {
  const summary = j2(r.summary, null);
  return {
    id: String(r.id),
    status: r.status,
    taskSet: String(r.task_set),
    taskSetVersion: String(r.task_set_version),
    config: j2(r.config, {}),
    snapshot: j2(r.snapshot, {}),
    summary: summary?.paired ? summary : null,
    error: r.error ?? null,
    createdAt: String(r.created_at),
    finishedAt: r.finished_at ?? null
  };
}
function listEvaluations(db, limit = 20) {
  return db.prepare("SELECT * FROM eval_runs ORDER BY created_at DESC LIMIT ?").all(limit).map(rowToRun);
}
function getEvaluation(db, id2) {
  const r = db.prepare("SELECT * FROM eval_runs WHERE id = ?").get(id2);
  return r ? rowToRun(r) : null;
}
function listCases(db, runId) {
  return db.prepare("SELECT * FROM eval_cases WHERE run_id = ? ORDER BY case_id, condition DESC").all(runId).map((r) => ({
    id: String(r.id),
    runId: String(r.run_id),
    caseId: String(r.case_id),
    family: String(r.family),
    condition: r.condition,
    status: r.status,
    passed: Number(r.passed) === 1,
    output: String(r.output ?? ""),
    retrieved: j2(r.retrieved, []),
    grade: j2(r.grade, {}),
    error: r.error ?? null
  }));
}
function recoverInterruptedRuns(db) {
  db.prepare("UPDATE eval_runs SET status = 'failed', error = 'Interrupted: the server stopped during the run.', finished_at = ? WHERE status IN ('queued','running')").run(now2());
}

// src/service/projects.ts
var import_node_crypto4 = require("crypto");
var import_node_fs4 = require("fs");
var import_node_path4 = require("path");
var MARKER_RELATIVE = (0, import_node_path4.join)(".realmemory", "project.json");
function rowToProject(r) {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    kind: r.kind ?? "codebase",
    purpose: r.purpose ?? "",
    rootHint: r.root_hint ?? null,
    gitRemote: r.git_remote ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}
function getProject(db, idOrAlias) {
  const direct = db.prepare("SELECT * FROM projects WHERE id = ?").get(idOrAlias);
  if (direct) return rowToProject(direct);
  const alias = db.prepare("SELECT project_id FROM project_aliases WHERE alias = ?").get(idOrAlias);
  if (alias) {
    const r = db.prepare("SELECT * FROM projects WHERE id = ?").get(alias.project_id);
    return r ? rowToProject(r) : null;
  }
  const bySlug = db.prepare("SELECT * FROM projects WHERE slug = ? ORDER BY created_at LIMIT 1").get(idOrAlias);
  return bySlug ? rowToProject(bySlug) : null;
}

// src/browser/local-api.ts
var STUDIO_TOKEN = (0, import_node_crypto5.randomBytes)(24).toString("base64url");
var MAX_BODY = 64 * 1024;
var MEMORY_SYSTEMS = {
  episodic: {
    label: "Episodic",
    types: ["session_summary", "contextual_note"],
    description: "What happened: session summaries and situational notes, each tied to when it was recorded."
  },
  semantic: {
    label: "Semantic",
    types: ["codebase_fact", "user_preference", "self_model"],
    description: "What is true: facts about the codebase, the user's preferences, and the agent's model of itself."
  },
  procedural: {
    label: "Procedural",
    types: ["task_pattern", "lesson_learned"],
    description: "How to act: task patterns, rules the brain believes and lessons learned from mistakes."
  },
  working: {
    label: "Working",
    types: [],
    description: "What an agent was last given: its latest assembled turn or recall."
  }
};
var RELATIONSHIP_TYPES = /* @__PURE__ */ new Set(["reinforces", "contradicts", "extends", "exception_to", "derived_from"]);
var MEMORY_TYPES = /* @__PURE__ */ new Set(["codebase_fact", "user_preference", "task_pattern", "lesson_learned", "session_summary", "contextual_note", "self_model"]);
var recovered = false;
function injectToken(html) {
  return html.replace(/<head>/i, '<head><base href="/">').replace("</head>", `<meta name="realmemory-token" content="${STUDIO_TOKEN}"></head>`);
}
var DEFAULT_ALLOWED_HOSTS = ["localhost", "127.0.0.1"];
function hostName(host) {
  const h = host.trim().toLowerCase();
  const v6 = h.match(/^\[([^\]]+)\]/);
  if (v6) return v6[1];
  return h.split(":").length === 2 ? h.split(":")[0] : h;
}
function isAllowedName(name, allowedHosts) {
  return name !== "" && [...DEFAULT_ALLOWED_HOSTS, ...allowedHosts].some((h) => hostName(h) === name);
}
function hostAllowed(req, allowedHosts = DEFAULT_ALLOWED_HOSTS) {
  return isAllowedName(hostName(req.headers.host ?? ""), allowedHosts);
}
function originAllowed(req) {
  const { origin, host } = req.headers;
  if (!origin || !host) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return u.host === new URL(`${u.protocol}//${host}`).host;
  } catch {
    return false;
  }
}
function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store" });
  res.end(json);
}
async function handleStudioRead(pathname, url, res, store) {
  const db = store.connection();
  if (!recovered) {
    recovered = true;
    recoverInterruptedRuns(db);
  }
  if (pathname === "/api/capabilities") {
    const sp = store.settings.summaryProvider;
    send(res, 200, {
      commands: true,
      projectId: store.projectId,
      summaryProvider: sp?.apiKey ? { provider: providerName(sp), model: sp.model } : null,
      recallMode: store.settings.embeddingModel === null ? "keyword" : "semantic-if-available",
      taskSetDir: taskSetDir()
    });
    return true;
  }
  if (pathname === "/api/systems") {
    const pid = store.projectId;
    const rows = db.prepare(`SELECT type, status, COUNT(*) AS c FROM memories WHERE ${store.browsesAllProjects ? "1 = 1 OR ? IS NULL" : "(project_id IS ? OR project_id IS NULL)"} GROUP BY type, status`).all(pid);
    const wm = db.prepare("SELECT payload, recorded_at FROM brain_events WHERE kind = 'wm.assembled' ORDER BY seq DESC LIMIT 1").get();
    let working = { ids: [], at: null, from: null, query: null };
    if (wm) {
      try {
        const p = JSON.parse(wm.payload);
        const ids = /* @__PURE__ */ new Set();
        for (const k of ["delivered", "taskFrame", "queriedLessons", "freshLessons", "openPredictions", "identity"]) {
          for (const id2 of p[k] ?? []) ids.add(id2);
        }
        working = { ids: [...ids], at: wm.recorded_at, from: "turn", query: null };
      } catch {
      }
    }
    const recall = db.prepare("SELECT query, selected, created_at FROM recall_traces WHERE origin <> 'ui' ORDER BY created_at DESC LIMIT 1").get();
    if (recall && (!working.at || recall.created_at > working.at)) {
      try {
        working = { ids: JSON.parse(recall.selected).map((e) => e.id), at: recall.created_at, from: "recall", query: recall.query };
      } catch {
      }
    }
    const systems = Object.entries(MEMORY_SYSTEMS).map(([key, s]) => {
      if (key === "working") return { key, ...s, active: working.ids.length, archived: 0, ids: working.ids, at: working.at, from: working.from, query: working.query, available: working.at !== null };
      const active = rows.filter((r) => s.types.includes(r.type) && r.status === "active").reduce((n, r) => n + r.c, 0);
      const archived = rows.filter((r) => s.types.includes(r.type) && r.status !== "active").reduce((n, r) => n + r.c, 0);
      return { key, ...s, active, archived, available: true };
    });
    send(res, 200, { systems, projectId: pid });
    return true;
  }
  if (pathname === "/api/timeline") {
    const days = Math.min(365, Math.max(7, Number(url.searchParams.get("days") ?? 60)));
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const pid = store.projectId;
    const recorded = db.prepare(`SELECT substr(created_at,1,10) AS d, type, COUNT(*) AS c FROM memories WHERE created_at >= ? AND ${store.browsesAllProjects ? "(1 = 1 OR ? IS NULL)" : "(project_id IS ? OR project_id IS NULL)"} GROUP BY d, type`).all(since, pid);
    const events = db.prepare("SELECT substr(recorded_at,1,10) AS d, kind, COUNT(*) AS c FROM brain_events WHERE recorded_at >= ? GROUP BY d, kind").all(since);
    const lifecycle = db.prepare("SELECT substr(recorded_at,1,10) AS d, action, COUNT(*) AS c FROM memory_events WHERE recorded_at >= ? GROUP BY d, action").all(since);
    const traces = db.prepare("SELECT substr(created_at,1,10) AS d, COUNT(*) AS c FROM recall_traces WHERE created_at >= ? GROUP BY d").all(since);
    const oldest = db.prepare("SELECT MIN(recorded_at) AS t FROM brain_events").get();
    send(res, 200, {
      since,
      days,
      recorded,
      events,
      lifecycle,
      traces,
      telemetrySince: oldest?.t ?? null,
      note: "Recorded counts come from rows still on record (purged rows are gone). Telemetry exists only for the retained brain-event window."
    });
    return true;
  }
  const inspect = pathname.match(/^\/api\/inspect\/([A-Za-z0-9_-]+)$/);
  if (inspect) {
    const id2 = inspect[1];
    const memory = readAnyMemory(store, id2);
    if (!memory) {
      send(res, 404, { error: `Memory not found: ${id2}` });
      return true;
    }
    const rels = db.prepare(
      `SELECT r.id, r.type, r.source_id, r.target_id, r.created_at, m.content, m.type AS mtype, m.status, m.domain
         FROM relationships r JOIN memories m ON m.id = CASE WHEN r.source_id = ? THEN r.target_id ELSE r.source_id END
         WHERE r.source_id = ? OR r.target_id = ?`
    ).all(id2, id2, id2);
    const knowledge = listKnowledge(db, { includeHistory: true }).filter((k) => k.sourceIds.includes(id2) || k.memoryId === id2).map((k) => ({ id: k.id, code: k.code, title: k.title, status: k.status, version: k.version, role: k.memoryId === id2 ? "rule" : "source" }));
    const traces = db.prepare("SELECT id, query, created_at FROM recall_traces WHERE selected LIKE ? ORDER BY created_at DESC LIMIT 10").all(`%"${id2}"%`);
    const { embedding: _e, ...rest } = memory;
    send(res, 200, {
      memory: rest,
      relationships: rels.map((r) => ({
        id: r.id,
        type: r.type,
        direction: r.source_id === id2 ? "outgoing" : "incoming",
        createdAt: r.created_at,
        other: { id: r.source_id === id2 ? r.target_id : r.source_id, content: r.content, type: r.mtype, status: r.status, domain: r.domain }
      })),
      events: listEvents(db, id2, 50),
      knowledge,
      traces
    });
    return true;
  }
  const reach = pathname.match(/^\/api\/purge-reach\/([A-Za-z0-9_-]+)$/);
  if (reach) {
    send(res, 200, purgeReach(store, reach[1]));
    return true;
  }
  if (pathname === "/api/archived") {
    const rows = db.prepare(`SELECT id, content, type, scope, domain, weight, confidence, updated_at FROM memories WHERE status = 'archived' AND ${store.browsesAllProjects ? "(1 = 1 OR ? IS NULL)" : "(project_id IS ? OR project_id IS NULL)"} ORDER BY updated_at DESC LIMIT 200`).all(store.projectId);
    send(res, 200, { memories: rows });
    return true;
  }
  if (pathname === "/api/lifecycle") {
    send(res, 200, { events: recentEvents(db, 100) });
    return true;
  }
  if (pathname === "/api/activity") {
    const limit = Number(url.searchParams.get("limit") ?? 60);
    send(res, 200, readActivity(db, Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.trunc(limit))) : 60));
    return true;
  }
  if (pathname === "/api/traces") {
    send(res, 200, { traces: listTraces(db, 30) });
    return true;
  }
  const trace = pathname.match(/^\/api\/traces\/([A-Za-z0-9_-]+)$/);
  if (trace) {
    const t = getTrace(db, trace[1]);
    t ? send(res, 200, t) : send(res, 404, { error: "Trace not found" });
    return true;
  }
  if (pathname === "/api/knowledge") {
    const all = url.searchParams.get("history") === "1";
    send(res, 200, { knowledge: listKnowledge(db, { includeHistory: all }).map((k) => ({ ...k, standing: weigh(db, k) })), runs: listRuns(db, 10) });
    return true;
  }
  const know = pathname.match(/^\/api\/knowledge\/([A-Za-z0-9_.-]+)$/);
  if (know) {
    const k = getKnowledge(db, know[1]);
    if (!k) {
      send(res, 404, { error: "Knowledge not found" });
      return true;
    }
    const standing = weigh(db, k);
    const ids = [.../* @__PURE__ */ new Set([...k.sourceIds, ...standing.against.map((c) => c.memoryId), ...k.counterexamples.map((c) => c.memoryId), ...k.exceptions.map((c) => c.memoryId)])];
    const sources = ids.map((id2) => {
      const m = readAnyMemory(store, id2);
      return m ? { id: m.id, content: m.content, type: m.type, scope: m.scope, domain: m.domain ?? null, status: m.status, createdAt: m.createdAt, weight: m.weight } : { id: id2, missing: true };
    });
    send(res, 200, { knowledge: { ...k, standing }, versions: knowledgeVersions(db, k.lineage), sources });
    return true;
  }
  if (pathname === "/api/evals") {
    send(res, 200, { runs: listEvaluations(db, 20), taskSets: listTaskSets() });
    return true;
  }
  const ev = pathname.match(/^\/api\/evals\/([A-Za-z0-9_-]+)$/);
  if (ev) {
    const r = getEvaluation(db, ev[1]);
    r ? send(res, 200, { run: r, cases: listCases(db, r.id) }) : send(res, 404, { error: "Evaluation not found" });
    return true;
  }
  return false;
}
function tokenOk(given) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(STUDIO_TOKEN);
  return a.length === b.length && (0, import_node_crypto5.timingSafeEqual)(a, b);
}
function commandGuard(req, allowedHosts = DEFAULT_ALLOWED_HOSTS) {
  if (req.method !== "POST") return "Commands must be POST.";
  if (!hostAllowed(req, allowedHosts)) return "Host not allowed.";
  if (!originAllowed(req)) return "Origin not allowed.";
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return "Cross-site request refused.";
  if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return "Content-Type must be application/json.";
  if (!tokenOk(req.headers["x-realmemory-token"])) return "Missing or wrong session token. Reload the page.";
  return null;
}
function readBody(req) {
  return new Promise((resolve4, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("Body too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Body must be a JSON object.");
        resolve4(v);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on("error", reject);
  });
}
var str = (v) => typeof v === "string" ? v : "";
var id = (v) => {
  const s = str(v);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw new Error("A valid id is required.");
  return s;
};
var CHANGES_EVIDENCE = /* @__PURE__ */ new Set(["store", "relate", "reinforce", "archive", "restore", "purge", "knowledge-reject"]);
async function handleCommand(name, req, res, store, allowedHosts = DEFAULT_ALLOWED_HOSTS) {
  const refused = commandGuard(req, allowedHosts);
  if (refused) {
    send(res, 403, { error: refused });
    return;
  }
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    return;
  }
  try {
    const out = await runCommand(name, body, store);
    if (CHANGES_EVIDENCE.has(name)) await settleKnowledge(store).catch(() => void 0);
    if (out === void 0) send(res, 404, { error: `Unknown command: ${name}` });
    else send(res, 200, out);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    send(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
  }
}
function projectView(store, projectId) {
  if (projectId === void 0) return store;
  if (projectId === null) return store.forProject(null);
  const pid = id(projectId);
  if (!getProject(store.connection(), pid)) throw new Error("Project not found.");
  return store.forProject(pid);
}
function projectOfMemories(store, ids) {
  const stmt = store.connection().prepare("SELECT project_id FROM memories WHERE id = ?");
  const found = new Set(ids.map((x) => stmt.get(x)?.project_id).filter((p) => !!p));
  if (found.size > 1) throw new Error("These memories belong to different projects. A rule can only be formed from one project and the memories every project shares.");
  return [...found][0] ?? null;
}
async function runCommand(name, b, store) {
  switch (name) {
    case "trace":
      return runRecallTrace(projectView(store, b.projectId), {
        query: str(b.query),
        scope: ["project", "global", "all"].includes(str(b.scope)) ? str(b.scope) : "all",
        limit: Math.min(20, Math.max(1, Number(b.limit ?? 5))),
        domain: str(b.domain) || void 0,
        origin: "ui"
      });
    case "store": {
      const type = str(b.type);
      if (!MEMORY_TYPES.has(type)) throw new Error("Unknown memory type.");
      const content = str(b.content).trim();
      if (!content) throw new Error("Content is required.");
      return storeMemory(
        store,
        {
          content: content.slice(0, 8e3),
          type,
          scope: str(b.scope) === "global" ? "global" : "project",
          domain: str(b.domain) || void 0,
          tags: Array.isArray(b.tags) ? b.tags.map(String).slice(0, 20) : [],
          confidence: typeof b.confidence === "number" ? b.confidence : void 0
        },
        str(b.reason)
      );
    }
    case "relate": {
      const type = str(b.type);
      if (!RELATIONSHIP_TYPES.has(type)) throw new Error("Unknown relationship type.");
      return relateMemories(store, id(b.sourceId), id(b.targetId), type, str(b.reason));
    }
    case "reinforce":
      return reinforceMemory(store, id(b.id), str(b.reason));
    case "deweight":
      return deweightMemory(store, id(b.id), str(b.reason));
    case "archive":
      return archiveMemory(store, id(b.id), str(b.reason));
    case "restore":
      return restoreMemory(store, id(b.id), str(b.reason));
    case "purge":
      return purgeMemory(store, id(b.id), str(b.confirm));
    case "consolidate": {
      const ids = Array.isArray(b.ids) ? b.ids.map((x) => id(x)).slice(0, 40) : void 0;
      const view = ids?.length && store.browsesAllProjects ? store.forProject(projectOfMemories(store, ids)) : projectView(store, b.projectId);
      return runConsolidation(view, { ids, domain: str(b.domain) || void 0 });
    }
    case "knowledge-reject":
      return rejectKnowledge(store, id(b.id), str(b.reason).slice(0, 1e3), str(b.instead).slice(0, 4e3));
    case "eval-start": {
      const taskSet = loadTaskSet(str(b.taskSet));
      let provider = testProvider;
      if (str(b.provider) === "configured") {
        const sp = store.settings.summaryProvider;
        if (!sp?.apiKey) throw new Error("No summary provider with an API key is configured, so only the test provider can run.");
        provider = modelProvider(sp);
      } else if (str(b.provider) !== "test") {
        throw new Error("Choose provider 'configured' or 'test'.");
      }
      const opts = { taskSet, provider, limit: Math.min(10, Math.max(1, Number(b.limit ?? 5))) };
      const { runId, snapshotPath, tmp } = createEvaluation(store, opts);
      void executeEvaluation(store, runId, snapshotPath, tmp, opts).catch(() => void 0);
      return { runId };
    }
    case "eval-cancel":
      return { cancelled: cancelEvaluation(store.connection(), id(b.id)) };
    default:
      return void 0;
  }
}

// src/browser/server.ts
var import_meta = {};
var DEFAULT_GRAPH_LIMIT = 500;
var MAX_GRAPH_LIMIT = 2e3;
var MEMORY_TYPES2 = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
  "self_model"
]);
function getUiDir() {
  const here = (0, import_node_path5.dirname)((0, import_node_url.fileURLToPath)(import_meta.url));
  const candidates = [
    // Built package: dist/browser/static/ui/ (server bundled into dist/bin.js).
    (0, import_node_path5.join)(here, "browser", "static", "ui"),
    // Dev: src/browser/server.ts -> src/browser/static/ui/.
    (0, import_node_path5.join)(here, "static", "ui"),
    // Dev fallback: relative to cwd.
    (0, import_node_path5.join)(process.cwd(), "src", "browser", "static", "ui")
  ];
  for (const p of candidates) {
    if ((0, import_node_fs5.existsSync)((0, import_node_path5.join)(p, "index.html"))) return p;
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
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".map": "application/json; charset=utf-8"
};
function mimeFor(filename) {
  return MIME_TYPES[(0, import_node_path5.extname)(filename).toLowerCase()] ?? "application/octet-stream";
}
function startBrowserServer(store, opts) {
  const uiDir = getUiDir();
  const ownLifecycle = opts.ownLifecycle ?? true;
  const server = (0, import_node_http.createServer)((req, res) => {
    const actualPort = server.address()?.port ?? opts.port;
    const run = async () => {
      if (opts.extraHandler) {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (await opts.extraHandler(req, res, url, actualPort)) return;
      }
      await handleRequest(req, res, store, uiDir, actualPort, opts.allowedHosts ?? DEFAULT_ALLOWED_HOSTS);
    };
    run().catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    });
  });
  server.on("error", (err) => {
    if (opts.onError) {
      opts.onError(err);
      return;
    }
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
    opts.onListening?.(server.address()?.port ?? opts.port);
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
async function handleRequest(req, res, store, uiDir, port, allowedHosts) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;
  if (pathname.startsWith("/api/command/")) {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Content-Length": 0 });
      res.end();
      return;
    }
    await handleCommand(pathname.slice("/api/command/".length), req, res, store, allowedHosts);
    return;
  }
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
    const snapshot2 = await store.getBrainStateSnapshot();
    sendJson(res, 200, snapshot2);
    return;
  }
  if (pathname === "/api/stream") {
    handleBrainStream(url, req, res, store);
    return;
  }
  if (await handleStudioRead(pathname, url, res, store)) return;
  const memoryMatch = pathname.match(/^\/api\/memory\/(.+)$/);
  if (memoryMatch) {
    await handleMemory(memoryMatch[1], res, store);
    return;
  }
  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "Not Found" });
    return;
  }
  const normalizedPath = (0, import_node_path5.normalize)(pathname);
  if (normalizedPath.includes("..")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  const uiRootFiles = ["/favicon.ico"];
  if (uiRootFiles.includes(normalizedPath)) {
    const filePath = (0, import_node_path5.join)(
      uiDir,
      normalizedPath === "/favicon.ico" ? "brand/realhax-app-icon.svg" : normalizedPath.slice(1)
    );
    if ((0, import_node_fs5.existsSync)(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  if (["/assets/", "/fonts/", "/brand/", "/studio/"].some((prefix) => normalizedPath.startsWith(prefix))) {
    const filePath = (0, import_node_path5.join)(uiDir, normalizedPath.slice(1));
    if ((0, import_node_fs5.existsSync)(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  serveShell(req, res, (0, import_node_path5.join)(uiDir, "index.html"), port, allowedHosts);
}
function serveShell(req, res, filePath, port, allowedHosts) {
  res.removeHeader("Access-Control-Allow-Origin");
  res.removeHeader("Access-Control-Allow-Methods");
  res.removeHeader("Access-Control-Allow-Headers");
  res.removeHeader("Access-Control-Max-Age");
  if (!hostAllowed(req, allowedHosts)) {
    sendJson(res, 421, { error: "Open RealMemory at http://127.0.0.1:" + port });
    return;
  }
  try {
    const html = injectToken((0, import_node_fs5.readFileSync)(filePath, "utf8"));
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Length": Buffer.byteLength(html)
    });
    res.end(html);
  } catch {
    sendJson(res, 404, { error: "File not found" });
  }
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
  const types = typesRaw ? typesRaw.split(",").filter((t) => MEMORY_TYPES2.has(t)) : void 0;
  if (typesRaw && types && types.length === 0) {
    sendJson(res, 200, { nodes: [], edges: [], total: 0 });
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
  let total;
  if (q && q.trim().length > 0) {
    nodes = await store.searchText(q, limit);
    nodes = applyStructuralFilters(nodes, { scope, types, tags, minWeight, createdAfter, createdBefore, domain, category });
    if (nodes.length > limit) nodes = nodes.slice(0, limit);
    total = nodes.length;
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
      sortOrder: "desc",
      // `status=all`: the app shows archived memories too, so they can be found and restored
      includeArchived: params.get("status") === "all"
    });
    nodes = result.memories;
    total = result.total;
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
  const projectIds = new Map(
    store.connection().prepare("SELECT id, project_id FROM memories").all().map((r) => [r.id, r.project_id])
  );
  const slim = nodes.map((n) => ({ ...n, embedding: void 0, projectId: projectIds.get(n.id) ?? null }));
  const decay = { days: store.settings.decayHalfLifeDays ?? DEFAULT_DECAY_DAYS, archiveBelow: store.settings.archiveThreshold ?? 0.05, ageless: [...store.askedFor()] };
  sendJson(res, 200, { nodes: slim, edges, total, decay });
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
async function handleMemory(id2, res, store) {
  try {
    const result = await store.get(id2, true);
    sendJson(res, 200, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("not found") || message.includes("MemoryNotFoundError")) {
      sendJson(res, 404, { error: `Memory not found: ${id2}` });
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
          const data = withRecordedAt(row.payload, row.recorded_at);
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
function withRecordedAt(payload, recordedAt) {
  try {
    return JSON.stringify({ ...JSON.parse(payload || "{}"), recordedAt });
  } catch {
    return payload;
  }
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
    const content = (0, import_node_fs5.readFileSync)(filePath);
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
  void store.embedMissing().catch((e) => console.error(`[realmemory] embedding repair failed: ${e instanceof Error ? e.message : String(e)}`));
  let browserServer;
  if (mergedConfig.autoStartBrowser !== false) {
    try {
      browserServer = startBrowserServer(store, {
        port: 9333,
        ownLifecycle: false,
        // the MCP server owns the lifecycle and the shared store
        allowedHosts: mergedConfig.allowedHosts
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

// src/brain-loop.ts
var CORRECTION_PATTERNS = [
  /\bno[,.]?\s+(use|try|do|not|don't)\b/i,
  /\b(not|don't|do not)\s+(use|use|want|need)\b/i,
  /\bactually[,.]?\s+(use|it's|its|try|do)\b/i,
  /\binstead\s+of\b/i,
  /\bi\s+(said|meant|told you)\b/i,
  /\bwrong[,.]?\s/i,
  /\bthat's\s+(not|wrong|incorrect)\b/i,
  /\bstop\s+(using|doing)\b/i
];
var PREFERENCE_PATTERNS = [
  /\balways\s+/i,
  /\bnever\s+/i,
  /\bprefer\s+/i,
  /\bdon't\s+ever\s+/i,
  /\bmake\s+sure\s+(you|to)\s+/i,
  /\bfrom\s+now\s+on\b/i
];
function classifyIntent(userText, _assistantText, recentUserTexts, lastToolCapture) {
  if (CORRECTION_PATTERNS.some((p) => p.test(userText))) {
    return "correction";
  }
  if (PREFERENCE_PATTERNS.some((p) => p.test(userText))) {
    return "preference";
  }
  const normalized = userText.trim().toLowerCase().slice(0, 200);
  if (normalized.length > 0 && recentUserTexts.some((t) => t.trim().toLowerCase().slice(0, 200) === normalized)) {
    return "repetition";
  }
  if (lastToolCapture) {
    return "tool_outcome";
  }
  return "generic";
}
function isHighSignal(intent) {
  return intent === "correction" || intent === "repetition" || intent === "preference" || intent === "tool_outcome";
}
function dynamicLimit(intent) {
  switch (intent) {
    case "correction":
    case "preference":
      return 5;
    case "repetition":
      return 5;
    case "tool_outcome":
      return 5;
    case "generic":
    default:
      return 3;
  }
}
function buildContent(intent, userText, lastToolCapture) {
  switch (intent) {
    case "correction":
      return "User corrected the agent: " + userText.slice(0, 200);
    case "repetition":
      return "Repeated request: " + userText.slice(0, 200);
    case "preference":
      return "User preference: " + userText.slice(0, 200);
    case "tool_outcome":
      if (!lastToolCapture) return "Tool outcome: (no capture)";
      return "Tool outcome (" + lastToolCapture.tool + "): " + (lastToolCapture.isError ? "error" : "success") + " \u2014 " + (lastToolCapture.command || lastToolCapture.filePath || "").slice(0, 120);
    default:
      return "";
  }
}
function intentToType(intent) {
  switch (intent) {
    case "correction":
    case "tool_outcome":
      return "lesson_learned";
    case "repetition":
      return "task_pattern";
    case "preference":
      return "user_preference";
    default:
      return "contextual_note";
  }
}
async function evaluateDelta(store, state, userText, assistantText) {
  if (userText === null || userText === "") return;
  if (state.lastUserIntent === null) return;
  const intent = state.lastUserIntent;
  if (!isHighSignal(intent)) {
    await store.recordMetric("preference_compliance", 1);
    return;
  }
  const content = buildContent(intent, userText, state.lastToolCapture);
  const type = intentToType(intent);
  const stored = await store.store({
    content,
    type,
    scope: "project",
    confidence: intent === "correction" || intent === "preference" ? 0.6 : 0.5,
    tags: [intent, "auto-brain-loop"],
    concise: true,
    metadata: { intent, source: "evaluateDelta" }
  });
  if (state.config.autoRelate !== false) {
    try {
      await store.maybeRelate(stored.id, content, type);
    } catch {
    }
  }
  if (stored.reinforcementCount > 0 && stored.createdAt !== stored.updatedAt) {
    await store.recordMetric("duplicate_rate", 1);
  }
  if (intent === "correction") {
    await store.recordMetric("correction_stored", 1);
  }
  if (state.lastInjectedMemoryIds && state.lastInjectedMemoryIds.length > 0) {
    if (assistantText && assistantText.length > 0) {
      await store.recordMetric("recall_hit", 1);
    } else {
      await store.recordMetric("recall_miss", 1);
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DuplicateRelationshipError,
  InvalidConfidenceError,
  InvalidTypeError,
  MemoryNotFoundError,
  MemoryStore,
  MemoryStoreError,
  NotImplementedError,
  RecallEngine,
  SelfRelationshipError,
  VERSION,
  classifyIntent,
  computeFrequencyFactor,
  computeRecencyFactor,
  computeWeight,
  cosineSimilarity,
  createEmbeddingProvider,
  createMcpTools,
  deriveProjectId,
  dynamicLimit,
  embeddingFromBuffer,
  embeddingToBuffer,
  evaluateDelta,
  isHighSignal,
  loadConfig,
  scrubSecrets,
  startMcpServer,
  validateConfig
});
