"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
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
var init_similarity = __esm({
  "src/similarity.ts"() {
    "use strict";
  }
});

// src/consolidate.ts
var consolidate_exports = {};
__export(consolidate_exports, {
  consolidatePass: () => consolidatePass,
  findClusters: () => findClusters,
  synthesizeRule: () => synthesizeRule
});
function findClusters(candidates, threshold = 0.8, minCluster = 3) {
  const withEmbeddings = candidates.filter((c) => c.embedding !== null);
  if (withEmbeddings.length < minCluster) return [];
  const byType = /* @__PURE__ */ new Map();
  for (const c of withEmbeddings) {
    if (!byType.has(c.type)) byType.set(c.type, []);
    byType.get(c.type).push(c);
  }
  const clusters = [];
  for (const [, group] of byType) {
    if (group.length < minCluster) continue;
    const assigned = /* @__PURE__ */ new Set();
    for (let i = 0; i < group.length; i++) {
      if (assigned.has(group[i].id)) continue;
      const cluster = [group[i]];
      for (let j = 0; j < group.length; j++) {
        if (i === j) continue;
        if (assigned.has(group[j].id)) continue;
        const sim = cosineSimilarity(
          group[i].embedding,
          group[j].embedding
        );
        if (sim >= threshold) {
          cluster.push(group[j]);
        }
      }
      if (cluster.length >= minCluster) {
        for (const m of cluster) assigned.add(m.id);
        const representative = cluster.reduce(
          (a, b) => a.weight >= b.weight ? a : b
        );
        clusters.push({ episodes: cluster, representative });
      }
    }
  }
  return clusters;
}
function synthesizeRule(cluster) {
  const episodes = cluster.episodes;
  const rep = cluster.representative;
  const allProject = episodes.every((e) => e.scope === "project");
  const scope = allProject ? "project" : "global";
  const tagIntersection = episodes.reduce((acc, e, idx) => {
    if (idx === 0) return new Set(e.tags);
    for (const t of acc) {
      if (!e.tags.includes(t)) acc.delete(t);
    }
    return acc;
  }, /* @__PURE__ */ new Set());
  const maxConfidence = Math.max(...episodes.map((e) => e.confidence));
  const confidence = Math.min(1, maxConfidence + 0.1 * (episodes.length - 1));
  return {
    content: rep.content,
    type: "task_pattern",
    scope,
    tags: Array.from(tagIntersection),
    domain: rep.domain ?? void 0,
    confidence,
    metadata: {
      synthesized: true,
      sourceEpisodeIds: episodes.map((e) => e.id),
      synthesizedAt: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
}
async function consolidatePass(store, config) {
  const brain = config.brain ?? {};
  const threshold = typeof brain.schemaFormationThreshold === "number" ? brain.schemaFormationThreshold : 0.8;
  const minCluster = typeof brain.schemaFormationMinCluster === "number" ? brain.schemaFormationMinCluster : 3;
  try {
    const candidates = await store.getConsolidationCandidates();
    if (candidates.length === 0) return 0;
    if (candidates.every((c) => c.embedding === null)) return 0;
    const clusters = findClusters(candidates, threshold, minCluster);
    if (clusters.length === 0) return 0;
    let rulesSynthesized = 0;
    for (const cluster of clusters) {
      try {
        const ruleInput = synthesizeRule(cluster);
        const rule = await store.store(ruleInput);
        for (const episode of cluster.episodes) {
          try {
            await store.relate(episode.id, rule.id, "derived_from");
          } catch {
          }
        }
        rulesSynthesized++;
      } catch {
      }
    }
    return rulesSynthesized;
  } catch {
    return 0;
  }
}
var init_consolidate = __esm({
  "src/consolidate.ts"() {
    "use strict";
    init_similarity();
  }
});

// src/plugin-entry.ts
var plugin_entry_exports = {};
__export(plugin_entry_exports, {
  default: () => plugin_entry_default
});
module.exports = __toCommonJS(plugin_entry_exports);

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
function recallScore(relevance, weight) {
  return clamp01(relevance) * clamp01(weight) ** 0.3;
}
function computeRecencyFactor(createdAt, decayDays, now = /* @__PURE__ */ new Date()) {
  const ageMs = now.getTime() - new Date(createdAt).getTime();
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
    const before = o.slice(0, at).trimEnd();
    const after = o.slice(at + i.length);
    const startsClean = before === "" || /[.!?:;]$/.test(before) || /\n\s*$/.test(o.slice(0, at));
    const endsClean = after.trim() === "" || /^\s*[.!?\n]/.test(after) || /[.!?]$/.test(i) && /^\s/.test(after);
    if (startsClean && endsClean) return true;
  }
  return false;
}

// src/lifecycle.ts
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function recordEvent(db, memoryId, action, reason, detail = {}, actor = "ui") {
  db.prepare(
    "INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(memoryId, action, reason, actor, JSON.stringify(detail), nowIso());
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
function fadeMemory(db, id, weight, why) {
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', weight = ? WHERE id = ?").run(weight, id);
    recordEvent(db, id, "fade", `Not used for ${why.unusedDays} ${why.unusedDays === 1 ? "day" : "days"}`, { ...why, weight: Number(weight.toFixed(4)) }, "system");
  });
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
    const { dirname: dirname2, join: join3 } = await import("path");
    const { resolve: resolve2 } = await import("path");
    const { homedir: homedir3 } = await import("os");
    const raw = config.storagePath.startsWith("~") ? join3(homedir3(), config.storagePath.slice(1)) : resolve2(config.storagePath);
    env.cacheDir = dirname2(raw);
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

// src/store.ts
init_similarity();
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
    const ranked = this.withCorrections(scored, (id) => eligible.get(id));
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
    const ranked = this.withCorrections(scored, (id) => byId.get(id, ...mParams));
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
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const bumpStmt = db.prepare(
      "UPDATE memories SET access_count = access_count + 1, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
    );
    const results = [];
    const resultIds = /* @__PURE__ */ new Set();
    for (const { row, relevance, matchedBy } of scored) {
      const newWeight = computeWeight(
        {
          createdAt: now,
          // being recalled is a use: the age restarts
          accessCount: row.access_count + 1,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      bumpStmt.run(newWeight, now, now, row.id);
      const memory = rowToMemory({ ...row, access_count: row.access_count + 1, weight: newWeight, last_used_at: now });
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
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(
      `INSERT INTO relationships (id, source_id, target_id, type, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(relId, sourceId, targetId, type, now);
    if (type === "reinforces") {
      const src = db.prepare(
        "SELECT access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(sourceId);
      const newConfidence = src.confidence + 0.1 * (1 - src.confidence);
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newReinforcementCount = src.reinforcement_count + 1;
      const newWeight = computeWeight(
        {
          createdAt: now,
          accessCount: src.access_count,
          reinforcementCount: newReinforcementCount,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET reinforcement_count = ?, confidence = ?, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
      ).run(newReinforcementCount, clampedConfidence, newWeight, now, now, sourceId);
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
          for (let j = i + 1; j < group.length; j++) {
            if (merged.has(group[j].id)) continue;
            const [first, second] = group[i].weight >= group[j].weight ? [group[i], group[j]] : [group[j], group[i]];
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
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (reinforcementIncrement > 0) {
      sets.push("last_used_at = ?");
      params.push(now);
    }
    if (patch.reinforce === true || typeof newConfidence === "number") {
      const projectedMemory = {
        createdAt: reinforcementIncrement > 0 ? now : row.last_used_at ?? row.created_at,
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
      const words2 = buildFtsQuery(from.map((r) => r.content).join(" "));
      const found = words2 === "" ? [] : db.prepare(`SELECT m.id, bm25(memories_fts) AS score FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND ${readable}`).all(words2, ...params);
      close = found.map((f) => ({ row: byId.get(f.id), relevance: -f.score, matchedBy: "keyword" }));
    }
    const skip = /* @__PURE__ */ new Set([...ids, ...except]);
    return this.withCorrections(close, (id) => byId.get(id)).filter((c) => !skip.has(c.row.id)).sort((a, b) => b.relevance - a.relevance).slice(0, limit).map((c) => rowToMemory(c.row));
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
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const archiveThreshold = this.archiveThreshold;
    const decayDays = this.decayHalfLifeDays;
    const updateStmt = db.prepare(`UPDATE memories SET weight = ? WHERE id = ?`);
    for (const row of rows) {
      const ageless = asked.has(row.id);
      const weight = computeWeight(
        {
          createdAt: ageless ? now : row.last_used_at ?? row.created_at,
          accessCount: row.access_count,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: decayDays }
      );
      if (weight < archiveThreshold && !ageless) {
        const unusedDays = Math.floor((Date.parse(now) - Date.parse(row.last_used_at ?? row.created_at)) / 864e5);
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
    const now = (/* @__PURE__ */ new Date()).toISOString();
    for (const id of ids) stmt.run(now, id);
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

// src/brain-events.ts
var BRAIN_EVENT_KINDS = [
  "perceive.intent",
  "reflex.fire",
  "reflex.rewrite",
  "reflex.block",
  "reflex.override",
  "predict.made",
  "predict.resolved",
  "wm.assembled",
  "encode.stored",
  "encode.reinforced",
  "consolidate.cluster",
  "decay.run",
  "arousal.change",
  "trait.drift",
  "affect.record",
  "learn.asked"
];
var KIND_SET = new Set(BRAIN_EVENT_KINDS);
var ring = null;
var RING_CAPACITY = 512;
var MAX_LAG_SAMPLES = 128;
function configureBrainEvents(opts) {
  const capacity = opts.capacity ?? RING_CAPACITY;
  if (!ring) {
    ring = {
      buf: new Array(capacity),
      head: 0,
      count: 0,
      dropped: 0,
      lastFlushAt: 0,
      flushLags: [],
      enabled: opts.enabled,
      retention: opts.retention,
      seq: 0
    };
    return;
  }
  ring.enabled = opts.enabled;
  ring.retention = opts.retention;
  if (ring.buf.length !== capacity) {
    const preserved = drainRingUnsafe(ring).slice(0, capacity);
    ring.buf = new Array(capacity);
    for (let i = 0; i < preserved.length; i++) ring.buf[i] = preserved[i];
    ring.head = 0;
    ring.count = preserved.length;
  }
}
function emit(kind, payload = {}, sessionId) {
  if (!ring || !ring.enabled) return false;
  if (!KIND_SET.has(kind)) {
    console.error(`[realmemory] brain-events: unknown kind "${kind}" (dropped)`);
    return false;
  }
  const event = {
    kind,
    payload,
    emittedAt: (/* @__PURE__ */ new Date()).toISOString(),
    sessionId
  };
  if (ring.count < ring.buf.length) {
    ring.buf[(ring.head + ring.count) % ring.buf.length] = event;
    ring.count++;
  } else {
    ring.buf[ring.head] = event;
    ring.head = (ring.head + 1) % ring.buf.length;
    ring.dropped++;
  }
  ring.seq++;
  return true;
}
function drainRingUnsafe(r) {
  const out = [];
  for (let i = 0; i < r.count; i++) {
    out.push(r.buf[(r.head + i) % r.buf.length]);
  }
  r.head = 0;
  r.count = 0;
  return out;
}
async function flush(store) {
  if (!ring || !ring.enabled || ring.count === 0) return 0;
  const events = drainRingUnsafe(ring);
  if (events.length === 0) return 0;
  let lag = 0;
  try {
    const oldestMs = Date.parse(events[0].emittedAt);
    if (!Number.isNaN(oldestMs)) lag = Date.now() - oldestMs;
  } catch {
  }
  try {
    const inserted = await store.insertBrainEvents(events);
    if (ring.retention > 0) {
      await store.capBrainEvents(ring.retention);
    }
    ring.lastFlushAt = Date.now();
    ring.flushLags.push(lag);
    if (ring.flushLags.length > MAX_LAG_SAMPLES) ring.flushLags.shift();
    return inserted;
  } catch (err) {
    console.error(
      `[realmemory] brain-events flush failed: ${err instanceof Error ? err.message : String(err)} (re-buffering ${events.length} events)`
    );
    for (const e of events) {
      if (ring.count < ring.buf.length) {
        ring.buf[(ring.head + ring.count) % ring.buf.length] = e;
        ring.count++;
      } else {
        ring.buf[ring.head] = e;
        ring.head = (ring.head + 1) % ring.buf.length;
        ring.dropped++;
      }
    }
    return 0;
  }
}

// src/self.ts
async function recordSelfEpisode(store, state) {
  if (state.config.brain?.selfModel === false) return 0;
  let written = 0;
  const sessionId = state.sessionId ?? void 0;
  if (state.lastBlock) {
    const content = `I blocked ${state.lastBlock.tool} (rule ${state.lastBlock.memoryId.slice(0, 8)}, confidence ${state.lastBlock.confidence.toFixed(2)}) and was overruled \u2014 the user retried the call.`;
    try {
      await store.store({
        content,
        type: "self_model",
        scope: "project",
        confidence: 0.5,
        tags: ["self-episode", "override"],
        metadata: {
          category: "failure_mode",
          tool: state.lastBlock.tool,
          memoryId: state.lastBlock.memoryId,
          source: "recordSelfEpisode"
        }
      });
      written++;
    } catch {
    }
  }
  if (state.lastPredictionOutcome && state.lastPredictionOutcome.surprise >= 0.5) {
    const outcome = state.lastPredictionOutcome;
    const content = `I expected ${outcome.prediction.willSucceed ? "success" : "failure"} for a tool call (confidence ${outcome.prediction.confidence.toFixed(2)}), but observed ${outcome.actual.success ? "success" : "error"} \u2014 surprise ${outcome.surprise.toFixed(2)}.`;
    try {
      await store.store({
        content,
        type: "self_model",
        scope: "project",
        confidence: 0.4 + 0.3 * outcome.surprise,
        tags: ["self-episode", "high-surprise"],
        metadata: {
          category: "failure_mode",
          surprise: outcome.surprise,
          predicted: outcome.prediction,
          actual: outcome.actual,
          source: "recordSelfEpisode"
        }
      });
      written++;
    } catch {
    }
  }
  if (state.lastUserIntent === "correction" && state.lastUserText) {
    const content = `I was corrected by the user this session: "${state.lastUserText.slice(0, 120)}".`;
    try {
      await store.store({
        content,
        type: "self_model",
        scope: "project",
        confidence: 0.6,
        tags: ["self-episode", "correction"],
        metadata: {
          category: "failure_mode",
          intent: "correction",
          source: "recordSelfEpisode"
        }
      });
      written++;
    } catch {
    }
  }
  if (state.lastToolCapture) {
    const tc = state.lastToolCapture;
    const isError = tc.isError ? "with errors" : "successfully";
    const content = `I used ${tc.tool} ${isError} this session${tc.command ? ` (${tc.command.slice(0, 60)})` : tc.filePath ? ` (${tc.filePath})` : ""}.`;
    try {
      await store.store({
        content,
        type: "self_model",
        scope: "project",
        confidence: 0.3,
        tags: ["self-episode", "tool-mix"],
        metadata: {
          category: "disposition",
          tool: tc.tool,
          isError: tc.isError,
          source: "recordSelfEpisode"
        }
      });
      written++;
    } catch {
    }
  }
  if (state.reflexCache && state.reflexCache.rules.length > 0) {
    const content = `I have ${state.reflexCache.rules.length} reflex rules cached (arousal ${state.reflexCache.arousal.toFixed(2)}).`;
    try {
      await store.store({
        content,
        type: "self_model",
        scope: "project",
        confidence: 0.3,
        tags: ["self-episode", "reflex-state"],
        metadata: {
          category: "disposition",
          ruleCount: state.reflexCache.rules.length,
          arousal: state.reflexCache.arousal,
          source: "recordSelfEpisode"
        }
      });
      written++;
    } catch {
    }
  }
  return written;
}
async function assembleIdentity(store, opts = {}, sustainedNegativeDomains) {
  const tokenBudget = opts.identityTokens ?? 350;
  const tier1Budget = Math.round(tokenBudget * 0.6);
  const tier2Budget = tokenBudget - tier1Budget;
  const lines = [];
  const memoryIds = [];
  try {
    const selfResults = await store.search({
      types: ["self_model"],
      scope: "all",
      minWeight: 0.3,
      sortBy: "weight",
      sortOrder: "desc",
      limit: 5
    });
    for (const r of selfResults.memories) {
      const line = `- ${r.content.slice(0, 120)}`;
      if (lines.join("\n").length + line.length > tier1Budget) break;
      lines.push(line);
      memoryIds.push(r.id);
    }
  } catch {
  }
  if (lines.length === 0) {
    try {
      const prefResults = await store.search({
        scope: "global",
        types: ["user_preference"],
        sortBy: "weight",
        sortOrder: "desc",
        limit: 1
      });
      if (prefResults.memories.length > 0) {
        const m = prefResults.memories[0];
        lines.push(`- ${m.content.slice(0, 120)}`);
        memoryIds.push(m.id);
      }
    } catch {
    }
  }
  try {
    const lessonResults = await store.search({
      types: ["lesson_learned"],
      scope: "all",
      minWeight: 0.3,
      sortBy: "weight",
      sortOrder: "desc",
      limit: 3
    });
    const tier2Start = lines.length;
    for (const r of lessonResults.memories) {
      const line = `- ${r.content.slice(0, 100)}`;
      const tier2Len = lines.slice(tier2Start).join("\n").length;
      if (tier2Len + line.length > tier2Budget) break;
      lines.push(line);
      memoryIds.push(r.id);
    }
  } catch {
  }
  if (sustainedNegativeDomains && sustainedNegativeDomains.length > 0) {
    const tier2Start = lines.length;
    for (const domain of sustainedNegativeDomains) {
      if (!domain) continue;
      const line = `- In ${domain} I have been wrong before.`;
      const tier2Len = lines.slice(tier2Start).join("\n").length;
      if (tier2Len + line.length > tier2Budget) break;
      lines.push(line);
    }
  }
  if (lines.length === 0) {
    return { content: "", memoryIds: [] };
  }
  return {
    content: lines.join("\n"),
    memoryIds
  };
}

// src/traits.ts
var TRAIT_NAMES = [
  "caution",
  "curiosity",
  "skepticism",
  "tenacity",
  "thoroughness",
  "tempo"
];
var BASELINE_TRAITS = {
  caution: 0.5,
  curiosity: 0.5,
  skepticism: 0.5,
  tenacity: 0.5,
  thoroughness: 0.5,
  tempo: 0.5
};
var TRAITS_META_KEY = "traits:v1";
var TRAIT_MIN = 0.15;
var TRAIT_MAX = 0.85;
var DEFAULT_TRAIT_LEARNING_RATE = 0.02;
var MAX_TRAIT_LEARNING_RATE = 0.05;
var DECAY_TOWARD_BASELINE = 2e-3;
var BOUNDARY_BUCKET = 0.1;
function clampTrait(value) {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(TRAIT_MAX, Math.max(TRAIT_MIN, value));
}
function isTraitVector(v) {
  if (typeof v !== "object" || v === null) return false;
  const o = v;
  for (const name of TRAIT_NAMES) {
    const val = o[name];
    if (typeof val !== "number" || !Number.isFinite(val)) return false;
  }
  return true;
}
function baselineTraits() {
  return { ...BASELINE_TRAITS };
}
async function loadTraits(store) {
  try {
    const raw = await store.getMeta(TRAITS_META_KEY);
    if (!raw) return baselineTraits();
    const parsed = JSON.parse(raw);
    if (!isTraitVector(parsed)) return baselineTraits();
    const out = baselineTraits();
    for (const name of TRAIT_NAMES) {
      out[name] = clampTrait(parsed[name]);
    }
    return out;
  } catch {
    return baselineTraits();
  }
}
async function saveTraits(store, traits) {
  try {
    await store.setMeta(TRAITS_META_KEY, JSON.stringify(traits));
  } catch {
  }
}
function updateOneTrait(before, observed, alpha) {
  const a = Math.min(MAX_TRAIT_LEARNING_RATE, Math.max(0, alpha));
  if (observed === null || !Number.isFinite(observed)) {
    const towardBaseline = before + DECAY_TOWARD_BASELINE * (0.5 - before);
    const after2 = clampTrait(towardBaseline);
    return { after: after2, delta: after2 - before };
  }
  const clampedObs = Math.min(1, Math.max(0, observed));
  const updated = before + a * (clampedObs - before);
  const after = clampTrait(updated);
  return { after, delta: after - before };
}
function crossedBoundaryBucket(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return false;
  const b = Math.floor(before / BOUNDARY_BUCKET);
  const a = Math.floor(after / BOUNDARY_BUCKET);
  return b !== a;
}
function updateTraits(traits, obs, alpha = DEFAULT_TRAIT_LEARNING_RATE) {
  const vector = { ...traits };
  const results = [];
  for (const name of TRAIT_NAMES) {
    const before = vector[name];
    const observed = obs[name] ?? null;
    const { after, delta } = updateOneTrait(before, observed, alpha);
    vector[name] = after;
    results.push({
      name,
      before,
      after,
      observed,
      delta,
      crossedBoundary: crossedBoundaryBucket(before, after)
    });
  }
  return { vector, results };
}

// src/affect.ts
var AFFECT_META_KEY = "affect:v1";
var AFFECT_DECAY_HALFLIFE_DAYS = 30;
function clampValence(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(-1, v));
}
function clampArousal(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}
function emptyAffect() {
  return {};
}
function isAffectState(v) {
  if (typeof v !== "object" || v === null) return false;
  const o = v;
  for (const values of Object.values(o)) {
    if (typeof values !== "object" || values === null) return false;
    const d = values;
    if (typeof d.valence !== "number" || !Number.isFinite(d.valence)) return false;
    if (typeof d.arousal !== "number" || !Number.isFinite(d.arousal)) return false;
    if (typeof d.n !== "number" || !Number.isFinite(d.n)) return false;
    if (typeof d.updatedAt !== "string") return false;
  }
  return true;
}
function decayAffect(affect, now = /* @__PURE__ */ new Date(), halfLifeDays = AFFECT_DECAY_HALFLIFE_DAYS) {
  const factor = computeRecencyFactor(affect.updatedAt, halfLifeDays, now);
  return {
    valence: clampValence(affect.valence * factor),
    arousal: clampArousal(affect.arousal * factor),
    n: affect.n,
    updatedAt: affect.updatedAt
  };
}
function recordAffectOne(current, domain, observed, alpha = 0.1, now = /* @__PURE__ */ new Date()) {
  const prev = current ?? {
    valence: 0,
    arousal: 0,
    n: 0,
    updatedAt: now.toISOString()
  };
  const decayed = decayAffect(prev, now);
  const newValence = clampValence(
    decayed.valence + alpha * (clampValence(observed.valence) - decayed.valence)
  );
  const newArousal = clampArousal(
    decayed.arousal + alpha * (clampArousal(observed.arousal) - decayed.arousal)
  );
  return {
    valence: newValence,
    arousal: newArousal,
    n: prev.n + 1,
    updatedAt: now.toISOString()
  };
}
async function loadAffect(store) {
  try {
    const raw = await store.getMeta(AFFECT_META_KEY);
    if (!raw || raw === "") return emptyAffect();
    const parsed = JSON.parse(raw);
    if (!isAffectState(parsed)) return emptyAffect();
    return parsed;
  } catch {
    return emptyAffect();
  }
}
async function saveAffect(store, state) {
  try {
    await store.setMeta(AFFECT_META_KEY, JSON.stringify(state));
  } catch {
  }
}
async function recordAffect(store, domain, observed, alpha = 0.1) {
  if (!domain || typeof domain !== "string") return null;
  const state = await loadAffect(store);
  const updated = recordAffectOne(state[domain], domain, observed, alpha);
  state[domain] = updated;
  await saveAffect(store, state);
  return updated;
}
function getAffectBias(valence) {
  const v = clampValence(valence);
  return v * 0.15;
}
function valenceTemperatureReduction(valence) {
  const v = clampValence(valence);
  if (v >= 0) return 0;
  return Math.min(0.15, -v * 0.15);
}
function isSustainedNegative(affect, minN = 3, threshold = -0.2) {
  if (!affect || affect.n < minN) return false;
  return affect.valence <= threshold;
}
function inferDomainFromPath(filePath) {
  if (!filePath || typeof filePath !== "string") return null;
  const lower = filePath.toLowerCase();
  const map = {
    aws: "aws",
    terraform: "aws",
    ".tf": "aws",
    ec2: "aws",
    s3: "aws",
    lambda: "aws",
    realhax: "realhax",
    realvol: "realvol",
    realcode: "realcode",
    basecamp: "basecamp",
    realmemory: "realmemory",
    ".test.": "testing",
    "tests/": "testing",
    "test/": "testing",
    "__tests__": "testing",
    spec: "testing",
    vitest: "testing",
    playwright: "testing",
    opencode: "opencode",
    ".opencode": "opencode",
    "opencode.json": "opencode",
    docker: "tooling",
    dockerfile: "tooling",
    ".sh": "tooling",
    nginx: "tooling",
    guacamole: "realhax",
    supabase: "testing",
    prisma: "testing",
    stripe: "realvol",
    trpc: "realvol",
    hono: "realvol"
  };
  for (const [seg, domain] of Object.entries(map)) {
    if (lower.includes(seg)) return domain;
  }
  return null;
}

// src/system-prompt.ts
function appendToSystemLast(system, block) {
  if (!Array.isArray(system)) return;
  if (block === "") return;
  if (system.length === 0) {
    system.push(block);
    return;
  }
  const last = system.length - 1;
  system[last] = system[last] + "\n\n" + block;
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
function createProbeState() {
  return {
    sessionId: null,
    hostVersion: null,
    sentinelToken: null,
    sentinelPushedAt: null,
    sentinelChecked: false,
    lastLandsValue: null,
    hostPersistsSystemContent: null
  };
}
function resetProbeForSession(probe, sessionId) {
  probe.sessionId = sessionId;
  probe.sentinelToken = null;
  probe.sentinelPushedAt = null;
  probe.sentinelChecked = false;
  probe.lastLandsValue = null;
}
function resolveHostVersion(ctx) {
  if (process.env.OPENCODE_VERSION) return process.env.OPENCODE_VERSION;
  const client = ctx?.client;
  if (client?.app?.version) return client.app.version;
  return "unknown";
}
function recordHookFired(getStore, probe, hookName) {
  void (async () => {
    try {
      const store = await getStore();
      await store.recordMetric(`hook_fired:${hookName}`, 1, probe.sessionId ?? void 0);
      if (probe.hostVersion && probe.sentinelToken === null && !probe.sentinelChecked) {
        await store.recordMetric(
          `host_version:${probe.hostVersion}`,
          1,
          probe.sessionId ?? void 0
        );
      }
    } catch {
    }
  })().catch(() => {
  });
}
function recordLandsOutcome(getStore, probe, value) {
  void (async () => {
    try {
      const store = await getStore();
      await store.recordMetric(
        "hook_lands:experimental.chat.system.transform",
        value,
        probe.sessionId ?? void 0
      );
    } catch {
    }
  })().catch(() => {
  });
}
function pushSentinel(probe, output) {
  if (probe.sentinelToken !== null) {
    return { pushed: false, assertionOk: true };
  }
  const token = `<!-- realmemory-probe:${generateUlid()} -->`;
  probe.sentinelToken = token;
  probe.sentinelPushedAt = Date.now();
  const sys = output?.system;
  if (!Array.isArray(sys)) {
    return { pushed: true, assertionOk: false };
  }
  appendToSystemLast(sys, token);
  const assertionOk = sys.some((s) => s.includes(token));
  return { pushed: true, assertionOk };
}
async function checkSentinelLanded(store, probe, fetchTranscript) {
  const transcript = await fetchTranscript();
  if (transcript === null) {
    probe.lastLandsValue = "fetch-failed";
    probe.sentinelChecked = true;
    await store.recordMetric(
      "hook_lands:experimental.chat.system.transform",
      -2,
      probe.sessionId ?? void 0
    );
    return;
  }
  if (probe.sentinelToken && transcript.includes(probe.sentinelToken)) {
    probe.lastLandsValue = "found";
    probe.sentinelChecked = true;
    probe.hostPersistsSystemContent = true;
    await store.recordMetric(
      "hook_lands:experimental.chat.system.transform",
      1,
      probe.sessionId ?? void 0
    );
    await store.recordMetric(
      "host_capability:persists-system-content",
      1,
      probe.sessionId ?? void 0
    );
    return;
  }
  const hasSystemRole = /^system:/m.test(transcript);
  if (hasSystemRole) {
    probe.lastLandsValue = "observable-absent";
    probe.sentinelChecked = true;
    probe.hostPersistsSystemContent = true;
    await store.recordMetric(
      "hook_lands:experimental.chat.system.transform",
      0,
      probe.sessionId ?? void 0
    );
    await store.recordMetric(
      "host_capability:persists-system-content",
      1,
      probe.sessionId ?? void 0
    );
    return;
  }
  probe.lastLandsValue = "unverifiable";
  probe.sentinelChecked = true;
  if (probe.hostPersistsSystemContent === null) {
    probe.hostPersistsSystemContent = false;
  }
  await store.recordMetric(
    "hook_lands:experimental.chat.system.transform",
    -1,
    probe.sessionId ?? void 0
  );
  await store.recordMetric(
    "host_capability:persists-system-content",
    0,
    probe.sessionId ?? void 0
  );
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

// src/reflex.ts
var REFLEX_WEIGHT_FLOOR = 0.3;
var REFLEX_RULE_CAP = 100;
var AROUSAL_TEMP_DELTA = 0.15;
var AROUSAL_THRESHOLD = 0.3;
var AROUSAL_NORMALIZATION = 3;
var AROUSAL_WEIGHT_CORRECTION = 1;
var AROUSAL_WEIGHT_BLOCK = 0.8;
var AROUSAL_WEIGHT_HIGH_SURPRISE = 0.6;
var AROUSAL_WINDOW = 5;
var PREFERENCES_CAP = 10;
var SEARCH_LIMIT = 200;
var NOTE_MAX_LENGTH = 120;
function emptyReflexCache() {
  return {
    rules: [],
    preferences: [],
    arousal: 0,
    builtAt: 0
  };
}
function compileRule(memory) {
  if (memory.type !== "lesson_learned") return null;
  const metadata = memory.metadata ?? {};
  const command = typeof metadata.command === "string" ? metadata.command : null;
  const filePath = typeof metadata.filePath === "string" ? metadata.filePath : null;
  let matcher = null;
  let toolName;
  if (command) {
    toolName = "bash";
    const cmdSubstring = command.slice(0, 100);
    matcher = (call) => {
      if (call.tool !== "bash") return false;
      const callCommand = call.args?.command;
      if (typeof callCommand !== "string") return false;
      return callCommand.includes(cmdSubstring);
    };
  } else if (filePath) {
    toolName = "read";
    const pathSubstring = filePath.slice(0, 200);
    matcher = (call) => {
      if (call.tool !== "read") return false;
      const callFilePath = call.args?.filePath;
      if (typeof callFilePath !== "string") return false;
      return callFilePath.includes(pathSubstring);
    };
  }
  if (!matcher) return null;
  const note = memory.content.length > NOTE_MAX_LENGTH ? `${memory.content.slice(0, NOTE_MAX_LENGTH - 3)}...` : memory.content;
  let rewrite;
  const rewriteMeta = metadata.rewrite ?? null;
  if (rewriteMeta && typeof rewriteMeta.from === "string" && typeof rewriteMeta.to === "string" && rewriteMeta.from.length > 0) {
    const from = rewriteMeta.from;
    const to = rewriteMeta.to;
    rewrite = (args) => {
      const cmd = args?.command;
      if (typeof cmd !== "string" || !cmd.includes(from)) return args;
      return { ...args, command: cmd.split(from).join(to) };
    };
  }
  const blockEligible = memory.category === "safety" || memory.category === "cost";
  return {
    memoryId: memory.id,
    match: matcher,
    rewrite,
    blockEligible,
    tool: toolName,
    note,
    salience: Math.max(0, Math.min(1, memory.weight)),
    confidence: Math.max(0, Math.min(1, memory.confidence))
  };
}
async function buildReflexCache(store, affect) {
  const query = {
    types: ["lesson_learned", "user_preference"],
    minWeight: REFLEX_WEIGHT_FLOOR,
    sortBy: "weight",
    sortOrder: "desc",
    limit: SEARCH_LIMIT
  };
  const results = await store.search(query);
  const allMemories = [...results.memories];
  const seenIds = new Set(allMemories.map((m) => m.id));
  if (affect) {
    for (const [domain, af] of Object.entries(affect)) {
      if (!af || af.valence >= 0) continue;
      const biasedFloor = Math.max(0, REFLEX_WEIGHT_FLOOR + getAffectBias(af.valence));
      if (biasedFloor >= REFLEX_WEIGHT_FLOOR) continue;
      try {
        const extra = await store.search({
          types: ["lesson_learned", "user_preference"],
          domain,
          minWeight: biasedFloor,
          sortBy: "weight",
          sortOrder: "desc",
          limit: SEARCH_LIMIT
        });
        for (const m of extra.memories) {
          if (!seenIds.has(m.id)) {
            seenIds.add(m.id);
            allMemories.push(m);
          }
        }
      } catch {
      }
    }
  }
  const rules = [];
  const preferences = [];
  for (const memory of allMemories) {
    if (memory.type === "user_preference") {
      preferences.push(memory.content);
      continue;
    }
    const rule = compileRule(memory);
    if (rule) rules.push(rule);
  }
  rules.sort((a, b) => b.salience * b.confidence - a.salience * a.confidence);
  return {
    rules: rules.slice(0, REFLEX_RULE_CAP),
    preferences: preferences.slice(0, PREFERENCES_CAP),
    arousal: 0,
    // Phase 1 stub — Phase 5 (arousal) populates this
    builtAt: Date.now()
  };
}
function matchCall(cache, call) {
  if (!cache || cache.rules.length === 0) return null;
  for (const rule of cache.rules) {
    if (typeof rule.match === "function") {
      if (rule.match(call)) return rule;
    } else {
      const callStr = `${call.tool} ${JSON.stringify(call.args ?? {})}`;
      if (rule.match.test(callStr)) return rule;
    }
  }
  return null;
}
function addRule(cache, rule) {
  cache.rules.push(rule);
  cache.rules.sort(
    (a, b) => b.salience * b.confidence - a.salience * a.confidence
  );
  if (cache.rules.length > REFLEX_RULE_CAP) {
    cache.rules.length = REFLEX_RULE_CAP;
  }
}
var BLOCK_CONFIDENCE_FLOOR = 0.5;
var REWRITE_CONFIDENCE_FLOOR = 0.3;
var BLOCK_SALIENCE_FLOOR = 0.8;
var REWRITE_SALIENCE_FLOOR = 0.5;
var OVERRIDE_CONFIDENCE_DEC = 0.2;
function decideAction(rule, inhibition) {
  if (inhibition === "off" || rule === null) return "none";
  if (inhibition === "warn") return "warn";
  if (inhibition === "block" && rule.salience >= BLOCK_SALIENCE_FLOOR && rule.confidence >= BLOCK_CONFIDENCE_FLOOR && rule.blockEligible) {
    return "block";
  }
  if (rule.salience >= REWRITE_SALIENCE_FLOOR && rule.confidence >= REWRITE_CONFIDENCE_FLOOR && rule.rewrite) {
    return "rewrite";
  }
  return "warn";
}
function decrementRuleConfidence(cache, memoryId, amount) {
  const rule = cache.rules.find((r) => r.memoryId === memoryId);
  if (!rule) return;
  rule.confidence = Math.max(0, rule.confidence - amount);
  cache.rules.sort(
    (a, b) => b.salience * b.confidence - a.salience * a.confidence
  );
}
function emptyArousalTracker() {
  return { signals: [] };
}
function computeArousal(tracker) {
  if (tracker.signals.length === 0) return 0;
  let sum = 0;
  for (const s of tracker.signals) {
    if (s.correction) sum += AROUSAL_WEIGHT_CORRECTION;
    if (s.block) sum += AROUSAL_WEIGHT_BLOCK;
    if (s.highSurprise) sum += AROUSAL_WEIGHT_HIGH_SURPRISE;
  }
  return Math.min(1, sum / AROUSAL_NORMALIZATION);
}
function pushArousalSignal(tracker, signal) {
  tracker.signals.push(signal);
  if (tracker.signals.length > AROUSAL_WINDOW) {
    tracker.signals.shift();
  }
}
function matchTool(cache, toolName) {
  if (!cache || cache.rules.length === 0) return null;
  for (const rule of cache.rules) {
    if (rule.tool === toolName) return rule;
  }
  return null;
}

// src/predict.ts
function predictOutcome(matchedRule) {
  if (matchedRule) {
    return {
      willSucceed: false,
      confidence: matchedRule.confidence,
      sourceMemoryId: matchedRule.memoryId
    };
  }
  return {
    willSucceed: true,
    confidence: 0.5,
    sourceMemoryId: null
  };
}
function classifyOutcome(tool, output, isErrorResult2) {
  if (tool === "bash") {
    return { success: !isErrorResult2(String(output ?? "")) };
  }
  if (output instanceof Error) {
    return { success: false };
  }
  if (typeof output === "string" && /error:/i.test(output)) {
    return { success: false };
  }
  return { success: true };
}
function computeSurprise(prediction, actual) {
  const expected = prediction.willSucceed ? prediction.confidence : 1 - prediction.confidence;
  const actualValue = actual.success ? 1 : 0;
  return Math.abs(actualValue - expected);
}
function shouldEncode(surprise) {
  return surprise >= 0.2;
}
function surpriseBin(surprise) {
  if (surprise < 0.2) return "low";
  if (surprise > 0.7) return "high";
  return "med";
}
function describe(call, actual) {
  const args = call.args ?? {};
  const detail = args.command ?? args.filePath ?? "";
  const detailTrunc = detail.slice(0, 200);
  const expected = actual.success ? "success" : "failure";
  const observed = actual.success ? "success" : "error";
  const suffix = detailTrunc ? ` \u2014 ${detailTrunc}` : "";
  return `Prediction error (${call.tool}): expected ${expected}, observed ${observed}${suffix}`;
}
function hashArgs(args) {
  if (!args || typeof args !== "object") return "";
  try {
    const stable = JSON.stringify(sortKeys(args));
    return stable.slice(0, 200);
  } catch {
    return "";
  }
}
function sortKeys(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeys(value[key]);
    }
    return sorted;
  }
  return value;
}
function consumePrediction(pending, tool, args) {
  const fullPrefix = `${tool}:${hashArgs(args)}:`;
  const toolPrefix = `${tool}:`;
  const keys = Array.from(pending.keys()).reverse();
  for (const key of keys) {
    if (key.startsWith(fullPrefix)) return key;
  }
  for (const key of keys) {
    if (key.startsWith(toolPrefix)) return key;
  }
  return null;
}

// src/summarize.ts
var VALID_TYPES2 = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
]);
var DEFAULT_CONFIDENCE = 0.5;
var TYPE_DESCRIPTIONS = {
  user_preference: "anything the user stated about how they want things done.",
  task_pattern: "recurring approaches/conventions used or asked for.",
  codebase_fact: "structural facts discovered about the project.",
  lesson_learned: 'not just errors: includes "approach X worked well", "Y was a dead end", any hard-won insight.',
  session_summary: "one summary of what happened, always.",
  contextual_note: "anything situational worth keeping that doesn't fit above.",
  self_model: "facts the agent has earned about itself: dispositions, competencies, failure modes (templated from measured state, never LLM-interpreted)."
};
function buildSummarizationPrompt(transcript) {
  const typeLines = Object.keys(TYPE_DESCRIPTIONS).map((t) => `- ${t}: ${TYPE_DESCRIPTIONS[t]}`).join("\n");
  return [
    "You are an agent memory curator. Extract durable, reusable memories from",
    "the coding-session transcript below.",
    "",
    "Return ONLY a JSON array. Each element must be an object with exactly these fields:",
    '- "content": a non-empty, self-contained string describing the durable memory',
    "  (third person, past tense, no pronouns that need transcript context).",
    '- "type": exactly one of the six types below.',
    '- "confidence": a number from 0 to 1 (how sure you are this is worth keeping).',
    '- "tags": an array of short lowercase keyword strings (may be empty).',
    "",
    "The six memory types are:",
    typeLines,
    "",
    "Rules:",
    '- Always include exactly one entry with type "session_summary".',
    "- Do not invent facts \u2014 only extract what is actually present in the transcript.",
    "- Do not emit commentary, markdown, or prose outside the JSON array.",
    "",
    "Transcript:",
    '"""',
    transcript,
    '"""'
  ].join("\n");
}
function parseSummarizationResponse(response) {
  if (typeof response !== "string" || response.trim().length === 0) {
    return [];
  }
  const trimmed = response.trim();
  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    parsed = null;
  }
  if (parsed === null || !Array.isArray(parsed)) {
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence && fence[1]) {
      try {
        parsed = JSON.parse(fence[1].trim());
      } catch {
        parsed = null;
      }
    }
  }
  if (parsed === null || !Array.isArray(parsed)) {
    const first = trimmed.indexOf("[");
    const last = trimmed.lastIndexOf("]");
    if (first !== -1 && last > first) {
      try {
        parsed = JSON.parse(trimmed.slice(first, last + 1));
      } catch {
        parsed = null;
      }
    }
  }
  if (!Array.isArray(parsed)) return [];
  const result = [];
  for (const entry of parsed) {
    const memory = validateEntry(entry);
    if (memory) result.push(memory);
  }
  return result;
}
function validateEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const obj = entry;
  if (typeof obj.content !== "string" || obj.content.trim().length === 0) {
    return null;
  }
  if (typeof obj.type !== "string" || !VALID_TYPES2.has(obj.type)) {
    return null;
  }
  let confidence = typeof obj.confidence === "number" ? obj.confidence : DEFAULT_CONFIDENCE;
  if (!Number.isFinite(confidence)) confidence = DEFAULT_CONFIDENCE;
  confidence = Math.max(0, Math.min(1, confidence));
  const tags = Array.isArray(obj.tags) ? obj.tags.filter((t) => typeof t === "string") : [];
  return {
    content: obj.content.trim(),
    type: obj.type,
    confidence,
    tags
  };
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

// src/working-memory.ts
function emptySlot() {
  return { content: "", memoryIds: [] };
}
function emptySlots() {
  return {
    identity: emptySlot(),
    taskFrame: emptySlot(),
    queriedLessons: emptySlot(),
    freshLessons: emptySlot(),
    openPredictions: emptySlot()
  };
}
var SLOT_BUDGETS = {
  identity: 150,
  taskFrame: 200,
  activeLessons: 300,
  // merged queriedLessons + freshLessons, shared budget
  openPredictions: 150
};
var DEFAULT_WORKING_MEMORY_TOKENS = 800;
function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}
function truncateToTokens(content, budget) {
  if (estimateTokens(content) <= budget) return content;
  const lines = content.split("\n");
  let result = "";
  for (const line of lines) {
    const candidate = result ? result + "\n" + line : line;
    if (estimateTokens(candidate) > budget) break;
    result = candidate;
  }
  return result;
}
function truncateSlotContent(content, memoryIds, budget) {
  if (estimateTokens(content) <= budget) {
    return { content, survivingIds: memoryIds };
  }
  const truncated = truncateToTokens(content, budget);
  const ratio = estimateTokens(truncated) / Math.max(estimateTokens(content), 1);
  const survivingCount = Math.ceil(memoryIds.length * ratio);
  return { content: truncated, survivingIds: memoryIds.slice(0, survivingCount) };
}
function assembleWorkingMemory(slots, pendingWarnNote, config) {
  const totalBudget = config.workingMemoryTokens ?? DEFAULT_WORKING_MEMORY_TOKENS;
  const activeLessonsBudget = SLOT_BUDGETS.activeLessons;
  let activeLessonsParts = [];
  let activeLessonsIds = [];
  if (pendingWarnNote) {
    activeLessonsParts.push(pendingWarnNote);
  }
  if (slots.freshLessons.content) {
    activeLessonsParts.push(slots.freshLessons.content);
    activeLessonsIds.push(...slots.freshLessons.memoryIds);
  }
  if (slots.queriedLessons.content) {
    activeLessonsParts.push(slots.queriedLessons.content);
    activeLessonsIds.push(...slots.queriedLessons.memoryIds);
  }
  const activeLessonsRaw = activeLessonsParts.join("\n");
  let activeLessonsTruncated = truncateSlotContent(activeLessonsRaw, activeLessonsIds, activeLessonsBudget);
  const identityTruncated = truncateSlotContent(
    slots.identity.content,
    slots.identity.memoryIds,
    SLOT_BUDGETS.identity
  );
  const taskFrameTruncated = truncateSlotContent(
    slots.taskFrame.content,
    slots.taskFrame.memoryIds,
    SLOT_BUDGETS.taskFrame
  );
  const openPredictionsTruncated = truncateSlotContent(
    slots.openPredictions.content,
    slots.openPredictions.memoryIds,
    SLOT_BUDGETS.openPredictions
  );
  const hasIdentity = identityTruncated.content.length > 0;
  const hasTaskFrame = taskFrameTruncated.content.length > 0;
  const hasActiveLessons = activeLessonsTruncated.content.length > 0;
  const hasOpenPredictions = openPredictionsTruncated.content.length > 0;
  const hasWarnNote = pendingWarnNote !== null && pendingWarnNote.length > 0;
  if (!hasIdentity && !hasTaskFrame && !hasActiveLessons && !hasOpenPredictions && !hasWarnNote) {
    return { formatted: null, deliveredMemoryIds: [] };
  }
  const protectedTokens = estimateTokens(identityTruncated.content) + estimateTokens(taskFrameTruncated.content);
  const remainingBudget = Math.max(0, totalBudget - protectedTokens);
  const activeLessonsCurrent = estimateTokens(activeLessonsTruncated.content);
  const openPredictionsCurrent = estimateTokens(openPredictionsTruncated.content);
  let activeLessonsFinal = activeLessonsTruncated;
  let openPredictionsFinal = openPredictionsTruncated;
  if (activeLessonsCurrent + openPredictionsCurrent > remainingBudget) {
    const afterOpenPredictionsTrim = Math.max(0, remainingBudget - activeLessonsCurrent);
    if (openPredictionsCurrent > afterOpenPredictionsTrim) {
      openPredictionsFinal = truncateSlotContent(
        openPredictionsTruncated.content,
        openPredictionsTruncated.survivingIds,
        afterOpenPredictionsTrim
      );
    }
    const stillOver = estimateTokens(activeLessonsFinal.content) + estimateTokens(openPredictionsFinal.content) > remainingBudget;
    if (stillOver) {
      const activeLessonsAllowed = remainingBudget - estimateTokens(openPredictionsFinal.content);
      activeLessonsFinal = truncateSlotContent(
        activeLessonsTruncated.content,
        activeLessonsTruncated.survivingIds,
        Math.max(0, activeLessonsAllowed)
      );
    }
  }
  const sections = ["## Working memory", ""];
  if (hasIdentity) {
    sections.push(identityTruncated.content);
    sections.push("");
  }
  if (hasTaskFrame) {
    sections.push("### Task");
    sections.push(taskFrameTruncated.content);
    sections.push("");
  }
  if (activeLessonsFinal.content.length > 0) {
    sections.push("### Active lessons");
    sections.push(activeLessonsFinal.content);
    sections.push("");
  }
  if (openPredictionsFinal.content.length > 0) {
    sections.push(openPredictionsFinal.content);
    sections.push("");
  }
  const formatted = sections.join("\n").trimEnd();
  const deliveredMemoryIds = taskFrameTruncated.survivingIds;
  return { formatted, deliveredMemoryIds };
}

// src/plugin.ts
function isConfigOrSchemaFile(filePath) {
  const patterns = [
    /package\.json$/,
    /tsconfig\.json$/,
    /\.env$/,
    /config\.(json|js|ts|yaml|yml)$/,
    /schema\.(ts|js|sql)$/,
    /routes?\.(ts|js)$/,
    /migration.*\.(ts|js|sql)$/,
    /Dockerfile$/,
    /docker-compose/
  ];
  return patterns.some((p) => p.test(filePath));
}
function isErrorResult(result) {
  const errorPatterns = [
    /error:/i,
    /Error:/,
    /failed/i,
    /FAIL/,
    /cannot find/i,
    /permission denied/i,
    /not found/i,
    /exception/i,
    /traceback/i
  ];
  return errorPatterns.some((p) => p.test(result));
}
function blockMessage(rule) {
  return `Blocked by realmemory: ${rule.note} (memory ${rule.memoryId}). If this is intentional, retry the command and it will be recorded as an exception.`;
}
function safeArgsKey(args) {
  try {
    return JSON.stringify(sortKeys(args));
  } catch {
    return "";
  }
}
function extractUserText(parts) {
  if (!Array.isArray(parts)) return "";
  return parts.filter(
    (p) => p?.type === "text" && typeof p?.text === "string" && p.text.length > 0 && p.synthetic !== true && p.ignored !== true
  ).map((p) => p.text).join("\n").trim();
}
function extractMessageText(content) {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object") {
        const p = part;
        if (typeof p.text === "string") return p.text;
      }
      return "";
    }).join("\n").trim();
  }
  return "";
}
async function fetchSessionTranscript(ctx, sessionID) {
  const client = ctx.client;
  if (typeof client?.messages !== "function") return null;
  let messages;
  try {
    messages = await client.messages({ params: { id: sessionID } });
  } catch {
    return null;
  }
  if (!Array.isArray(messages)) return null;
  const lines = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;
    const m = msg;
    const role = typeof m.role === "string" ? m.role : "unknown";
    const text = extractMessageText(m.content);
    if (text) lines.push(`${role}: ${text}`);
  }
  if (lines.length < 3) return null;
  const transcript = lines.join("\n");
  if (transcript.length < 100) return null;
  return transcript;
}
async function realmemoryPlugin(ctx) {
  const state = {
    store: null,
    // Load config eagerly (a synchronous file read — no DB touch) so hooks
    // can honor switches like `autoCapture: false` BEFORE any store init.
    config: {
      ...loadConfig(ctx.directory),
      projectId: deriveProjectId(ctx.directory)
    },
    injectedMemoryIds: /* @__PURE__ */ new Set(),
    workingMemory: emptySlots(),
    initialized: false,
    initPromise: null,
    lastUserText: null,
    lastUserIntent: null,
    recentUserTexts: [],
    lastToolCapture: null,
    lastInjectedMemoryIds: null,
    deltaTurnDone: false,
    probe: createProbeState(),
    sessionId: null,
    reflexCache: emptyReflexCache(),
    pendingWarnNote: null,
    pendingPredictions: /* @__PURE__ */ new Map(),
    predictionCounter: 0,
    lastPredictionOutcome: null,
    lastBlock: null,
    arousalTracker: emptyArousalTracker(),
    affectState: null
  };
  state.probe.hostVersion = resolveHostVersion(ctx);
  async function getStore() {
    if (state.initialized) return state.store;
    if (!state.initPromise) {
      state.initPromise = (async () => {
        const store = new MemoryStore(state.config);
        await store.init();
        state.store = store;
        state.initialized = true;
        return store;
      })().catch((error) => {
        state.initPromise = null;
        throw error;
      });
    }
    return state.initPromise;
  }
  async function log(level, message, extra) {
    try {
      const client = ctx.client;
      if (client?.app?.log) {
        await client.app.log({ body: { service: "realmemory", level, message, extra } });
      }
    } catch {
    }
  }
  function recordWorkingMemoryMetrics(getStore2, sessionId, slots) {
    void (async () => {
      try {
        const store = await getStore2();
        const slotNames = [
          ["identity", slots.identity],
          ["taskFrame", slots.taskFrame],
          ["queriedLessons", slots.queriedLessons],
          ["freshLessons", slots.freshLessons],
          ["openPredictions", slots.openPredictions]
        ];
        for (const [name, slot] of slotNames) {
          if (slot.content.length > 0) {
            await store.recordMetric(`working_memory:${name}`, 1, sessionId ?? void 0);
          }
        }
      } catch {
      }
    })();
  }
  return {
    // On session events: auto-recall (created) and auto-summarize (idle).
    event: async ({
      event
    }) => {
      if (event.type === "session.created") {
        const sid = event?.properties?.sessionID;
        if (sid) {
          resetProbeForSession(state.probe, sid);
          state.sessionId = sid;
        }
        state.arousalTracker = emptyArousalTracker();
        recordHookFired(getStore, state.probe, "event:session.created");
        try {
          const store = await getStore();
          const queryText = `Project at ${ctx.directory}`;
          const results = await store.recall({
            query: queryText,
            scope: "all",
            limit: state.config.maxRecallResults || 5,
            threshold: state.config.recallThreshold || 0.3,
            traverse: true
          });
          results.forEach((r) => state.injectedMemoryIds.add(r.memory.id));
          if (results.length > 0) {
            state.workingMemory.taskFrame = {
              content: formatRecallResults(results),
              memoryIds: results.map((r) => r.memory.id)
            };
            await log("info", `Auto-recalled ${results.length} memories for new session`);
          }
          const brainConfigWM = state.config;
          if (brainConfigWM.brain?.workingMemory !== false) {
            try {
              if (brainConfigWM.brain?.selfModel !== false) {
                let sustainedNegativeDomains;
                const affectCfgId = state.config;
                if (affectCfgId.brain?.affect === true) {
                  try {
                    const affectState = await loadAffect(store);
                    sustainedNegativeDomains = Object.entries(affectState).filter(([, a]) => isSustainedNegative(a)).map(([d]) => d);
                  } catch {
                  }
                }
                const identity = await assembleIdentity(
                  store,
                  {
                    identityTokens: brainConfigWM.brain?.identityTokens
                  },
                  sustainedNegativeDomains
                );
                if (identity.content) {
                  state.workingMemory.identity = {
                    content: identity.content,
                    memoryIds: identity.memoryIds
                  };
                }
              } else {
                const idResults = await store.search({
                  scope: "global",
                  types: ["user_preference"],
                  sortBy: "weight",
                  sortOrder: "desc",
                  limit: 1
                });
                if (idResults.memories.length > 0) {
                  const m = idResults.memories[0];
                  state.workingMemory.identity = {
                    content: m.content,
                    memoryIds: [m.id]
                  };
                }
              }
            } catch {
            }
          }
        } catch (error) {
          await log(
            "error",
            `Auto-recall failed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
        void (async () => {
          const store = await getStore();
          const intervalHours = state.config.decayIntervalHours ?? 24;
          const ran = await store.maybeDecay("decay:lastRun", intervalHours);
          if (ran) {
            await log("info", "Memory decay completed");
          }
        })().catch(
          (error) => log(
            "error",
            `Memory decay failed: ${error instanceof Error ? error.message : String(error)}`
          )
        );
        const brainEventsCfg = state.config;
        configureBrainEvents({
          enabled: brainEventsCfg.brain?.events !== false,
          retention: brainEventsCfg.brain?.eventRetention ?? 2e4
        });
        if (state.config.brain?.reflex !== false) {
          void (async () => {
            try {
              const store = await getStore();
              const affectCfg = state.config;
              let affect;
              if (affectCfg.brain?.affect === true) {
                try {
                  affect = await loadAffect(store);
                  state.affectState = affect;
                } catch {
                }
              }
              state.reflexCache = await buildReflexCache(store, affect);
              await log("debug", `ReflexCache built: ${state.reflexCache.rules.length} rules`);
            } catch (error) {
              await log(
                "error",
                `ReflexCache build failed: ${error instanceof Error ? error.message : String(error)}`
              );
            }
          })();
        }
      }
      if (event.type === "session.idle") {
        recordHookFired(getStore, state.probe, "event:session.idle");
        pushArousalSignal(state.arousalTracker, {
          correction: state.lastUserIntent === "correction",
          block: state.lastBlock !== null,
          highSurprise: state.lastPredictionOutcome !== null && state.lastPredictionOutcome.surprise >= 0.5
        });
        if (state.reflexCache) {
          state.reflexCache.arousal = computeArousal(state.arousalTracker);
          emit(
            "arousal.change",
            { arousal: state.reflexCache.arousal },
            state.sessionId ?? void 0
          );
        }
        state.pendingPredictions.clear();
        state.lastPredictionOutcome = null;
        state.lastBlock = null;
        if (state.probe.sentinelToken && !state.probe.sentinelChecked) {
          const idleSid = event?.properties?.sessionID;
          if (idleSid) {
            void (async () => {
              try {
                const store = await getStore();
                await checkSentinelLanded(
                  store,
                  state.probe,
                  () => fetchSessionTranscript(ctx, idleSid)
                );
              } catch {
              }
            })().catch(() => {
            });
          }
        }
        if (state.config.brainLoop !== false) {
          if (state.deltaTurnDone) {
            state.deltaTurnDone = false;
          } else {
            void (async () => {
              const store = await getStore();
              let assistantText = "";
              const idleSid2 = event?.properties?.sessionID;
              if (idleSid2) {
                try {
                  const transcript = await fetchSessionTranscript(ctx, idleSid2);
                  if (transcript) {
                    const lines = transcript.split("\n");
                    for (let i = lines.length - 1; i >= 0; i--) {
                      if (lines[i].startsWith("assistant:")) {
                        assistantText = lines[i].slice("assistant:".length).trim();
                        break;
                      }
                    }
                  }
                } catch {
                }
              }
              await evaluateDelta(
                store,
                state,
                state.lastUserText ?? "",
                assistantText
              );
              const lastTcForPostDelta = state.lastToolCapture;
              state.lastToolCapture = null;
              await flush(store).catch(() => {
              });
              try {
                const selfCount = await recordSelfEpisode(store, {
                  sessionId: state.sessionId ?? void 0,
                  lastUserText: state.lastUserText,
                  lastUserIntent: state.lastUserIntent,
                  lastToolCapture: lastTcForPostDelta,
                  lastPredictionOutcome: state.lastPredictionOutcome,
                  lastBlock: state.lastBlock,
                  reflexCache: state.reflexCache ? { rules: state.reflexCache.rules, arousal: state.reflexCache.arousal } : null,
                  injectedMemoryIds: state.injectedMemoryIds,
                  lastInjectedMemoryIds: state.lastInjectedMemoryIds,
                  config: state.config
                });
                if (selfCount > 0) {
                  await log("debug", `Self-episode: recorded ${selfCount} self_model rows`);
                }
              } catch (selfErr) {
              }
              const brainCfg = state.config.brain;
              if (brainCfg?.traits === true) {
                try {
                  const traits = await loadTraits(store);
                  const obs = {};
                  let cautionSignals = 0;
                  let cautionN = 0;
                  if (state.lastUserIntent === "correction") {
                    cautionSignals += 1;
                    cautionN += 1;
                  }
                  if (state.lastBlock) {
                    cautionSignals += 1;
                    cautionN += 1;
                  }
                  if (state.lastPredictionOutcome && state.lastPredictionOutcome.surprise >= 0.5) {
                    cautionSignals += 1;
                    cautionN += 1;
                  }
                  obs.caution = cautionN > 0 ? cautionSignals / cautionN : null;
                  obs.curiosity = state.lastBlock ? 0.3 : 0.6;
                  obs.skepticism = null;
                  if (state.lastInjectedMemoryIds && state.lastInjectedMemoryIds.length > 0) {
                    obs.tenacity = 0.7;
                  } else {
                    obs.tenacity = null;
                  }
                  obs.thoroughness = null;
                  obs.tempo = state.lastUserIntent === "correction" && state.lastUserText ? 0.3 : null;
                  const alpha = brainCfg.traitLearningRate ?? 0.02;
                  const { vector, results } = updateTraits(traits, obs, alpha);
                  await saveTraits(store, vector);
                  for (const r of results) {
                    if (Math.abs(r.delta) > 0) {
                      emit("trait.drift", {
                        trait: r.name,
                        before: Number(r.before.toFixed(4)),
                        after: Number(r.after.toFixed(4)),
                        delta: Number(r.delta.toFixed(4)),
                        observed: r.observed,
                        boundary: r.crossedBoundary
                      });
                    }
                    if (r.crossedBoundary) {
                      try {
                        await store.store({
                          content: `My ${r.name} trait drifted from ${r.before.toFixed(2)} to ${r.after.toFixed(2)} this session${r.observed !== null ? ` (observed ${r.observed.toFixed(2)})` : " (no evidence \u2014 pulled toward baseline)"}.`,
                          type: "self_model",
                          scope: "project",
                          confidence: 0.45,
                          tags: ["self-episode", "trait-drift", r.name],
                          metadata: {
                            category: "disposition",
                            trait: r.name,
                            before: r.before,
                            after: r.after,
                            observed: r.observed,
                            source: "trait-drift"
                          }
                        });
                      } catch {
                      }
                    }
                  }
                  await flush(store).catch(() => {
                  });
                } catch (traitErr) {
                }
              }
              const affectCfg = state.config.brain;
              if (affectCfg?.affect === true) {
                try {
                  const tc = lastTcForPostDelta;
                  const domain = tc?.filePath ? inferDomainFromPath(tc.filePath) : null;
                  if (domain) {
                    const isError = tc?.isError ?? false;
                    const surprise = state.lastPredictionOutcome?.surprise ?? 0;
                    const valence = isError ? -0.7 - 0.3 * surprise : 0.4 - 0.3 * surprise;
                    const arousal = isError ? 0.7 + 0.3 * surprise : 0.2 + 0.3 * surprise;
                    const recorded = await recordAffect(store, domain, { valence, arousal });
                    if (recorded) {
                      try {
                        emit(
                          "affect.record",
                          { domain, valence: recorded.valence, arousal: recorded.arousal, n: recorded.n },
                          state.sessionId ?? void 0
                        );
                      } catch {
                      }
                    }
                  }
                  if (brainCfg?.traits === true && domain) {
                    const affectState = await loadAffect(store);
                    const domainAffect = affectState[domain];
                    if (isSustainedNegative(domainAffect)) {
                      try {
                        const traits = await loadTraits(store);
                        const { vector } = updateTraits(traits, { caution: 0.65 }, brainCfg.traitLearningRate ?? 0.02);
                        await saveTraits(store, vector);
                      } catch {
                      }
                    }
                  }
                } catch (affectErr) {
                }
              }
            })().catch(
              (error) => log(
                "error",
                `evaluateDelta failed: ${error instanceof Error ? error.message : String(error)}`
              )
            );
          }
        }
        try {
          await getStore();
          const config = state.config;
          if (!config.autoSummarize || !config.summaryProvider) {
            await log("info", "Session idle \u2014 summarization skipped (no provider configured)");
            return;
          }
          const sessionID = event.properties?.sessionID;
          if (!sessionID) {
            await log("info", "Session idle \u2014 summarization skipped (no session id)");
            return;
          }
          void (async () => {
            try {
              const store = await getStore();
              const provider = config.summaryProvider;
              const transcript = await fetchSessionTranscript(ctx, sessionID);
              if (!transcript) {
                await log(
                  "info",
                  "Session idle \u2014 summarization skipped (no substantive transcript)"
                );
                return;
              }
              const response = await callSummaryProvider(
                provider,
                buildSummarizationPrompt(transcript)
              );
              const memories = parseSummarizationResponse(response);
              if (memories.length === 0) {
                await log("info", "Session idle \u2014 LLM returned no parseable memories");
                return;
              }
              for (const m of memories) {
                await store.store({
                  content: m.content,
                  type: m.type,
                  scope: "project",
                  confidence: m.confidence,
                  tags: [...m.tags, "auto-summarized"]
                });
              }
              await log(
                "info",
                `Session idle \u2014 stored ${memories.length} auto-summarized memories`
              );
            } catch (error) {
              await log(
                "error",
                `Session summarize failed: ${error instanceof Error ? error.message : String(error)}`
              );
            }
          })();
        } catch (error) {
          await log(
            "error",
            `Session summarize failed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    },
    // Synthetic-brain Phase 1: reflex-path inhibition (warn only).
    // SYNCHRONOUS — must complete within 5ms. Cache-only, no I/O (ADR-010).
    // On match: queues a warn note into pendingWarnNote (separate from
    // pendingInjection to avoid the race where chat.message's detached recall
    // overwrites pendingInjection). The transform hook delivers both.
    //
    // Synthetic-brain Phase 2: predict + stash. Runs for BOTH match and
    // no-match calls (the uncertain default is the issue's headline behavior).
    // Gated ONLY on brain.predictionError !== false, independent of the
    // reflex/inhibition gates — a user who turns off warn notes still gets
    // prediction-error learning.
    //
    // Synthetic-brain Phase 4a: rewrite + block. The inhibition ceiling
    // (brain.inhibition) controls the max action: "warn" (default, Phase 1
    // behavior), "rewrite" (mutate output.args), "block" (throw + set
    // lastBlock for override detection). Override = same call retried →
    // confidence decrement (in-RAM + DB) → extinction.
    "tool.execute.before": (input, output) => {
      recordHookFired(getStore, state.probe, "tool.execute.before");
      const brainConfig = state.config;
      const inhibition = brainConfig.brain?.inhibition ?? "warn";
      const currentArgs = input.args ?? output.args ?? {};
      const currentArgsKey = safeArgsKey(currentArgs);
      if (state.lastBlock && state.lastBlock.tool === input.tool && state.lastBlock.argsKey === currentArgsKey) {
        const blocked = state.lastBlock;
        state.lastBlock = null;
        const memId = blocked.memoryId;
        const newConfidence = Math.max(0, blocked.confidence - OVERRIDE_CONFIDENCE_DEC);
        if (state.reflexCache) {
          decrementRuleConfidence(state.reflexCache, memId, OVERRIDE_CONFIDENCE_DEC);
        }
        void (async () => {
          try {
            const store = await getStore();
            await store.recordMetric(`reflex_override:${memId}`, 1, state.sessionId ?? void 0);
            await store.update(memId, { confidence: newConfidence }).catch(() => {
            });
          } catch {
          }
        })();
        emit(
          "reflex.override",
          { memoryId: memId, tool: input.tool },
          state.sessionId ?? void 0
        );
        if (brainConfig.brain?.predictionError !== false) {
          const cache2 = state.reflexCache;
          const rule2 = cache2 && cache2.rules.length > 0 ? matchCall(cache2, { tool: input.tool, args: currentArgs }) : null;
          const prediction = predictOutcome(rule2);
          const callId = `${input.tool}:${hashArgs(currentArgs)}:${state.predictionCounter++}`;
          state.pendingPredictions.set(callId, prediction);
          emit(
            "predict.made",
            { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
            state.sessionId ?? void 0
          );
        }
        return;
      }
      state.lastBlock = null;
      const cache = state.reflexCache;
      const rule = cache && cache.rules.length > 0 ? matchCall(cache, { tool: input.tool, args: input.args ?? output.args }) : null;
      const action = decideAction(rule, inhibition);
      if (action === "block" && rule) {
        state.lastBlock = {
          tool: input.tool,
          argsKey: currentArgsKey,
          memoryId: rule.memoryId,
          confidence: rule.confidence
        };
        emit(
          "reflex.block",
          { memoryId: rule.memoryId, tool: input.tool, note: rule.note },
          state.sessionId ?? void 0
        );
        void (async () => {
          try {
            const store = await getStore();
            await store.recordMetric(
              `reflex_block:${rule.memoryId}`,
              1,
              state.sessionId ?? void 0
            );
          } catch {
          }
        })();
        if (brainConfig.brain?.predictionError !== false) {
          const prediction = predictOutcome(rule);
          const callId = `${input.tool}:${hashArgs(currentArgs)}:${state.predictionCounter++}`;
          state.pendingPredictions.set(callId, prediction);
          emit(
            "predict.made",
            { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
            state.sessionId ?? void 0
          );
        }
        throw new Error(blockMessage(rule));
      }
      if (action === "rewrite" && rule?.rewrite) {
        const origArgs = output.args ?? input.args ?? {};
        const rewritten = rule.rewrite(origArgs);
        if (rewritten !== origArgs) {
          output.args = rewritten;
          emit(
            "reflex.rewrite",
            { memoryId: rule.memoryId, tool: input.tool, note: rule.note },
            state.sessionId ?? void 0
          );
          void (async () => {
            try {
              const store = await getStore();
              await store.recordMetric(
                `reflex_rewrite:${rule.memoryId}`,
                1,
                state.sessionId ?? void 0
              );
            } catch {
            }
          })();
          state.pendingWarnNote = `[realmemory reflex] Rewrote args: ${rule.note}`;
        } else {
          state.pendingWarnNote = `[realmemory reflex] ${rule.note}`;
          emit(
            "reflex.fire",
            { memoryId: rule.memoryId, tool: input.tool, note: rule.note, action: "warn-fallback" },
            state.sessionId ?? void 0
          );
          void (async () => {
            try {
              const store = await getStore();
              await store.recordMetric(
                `reflex_fire:${rule.memoryId}`,
                1,
                state.sessionId ?? void 0
              );
            } catch {
            }
          })();
        }
      } else if (action === "warn" && rule) {
        state.pendingWarnNote = `[realmemory reflex] ${rule.note}`;
        emit(
          "reflex.fire",
          { memoryId: rule.memoryId, tool: input.tool, note: rule.note, action: "warn" },
          state.sessionId ?? void 0
        );
        void (async () => {
          try {
            const store = await getStore();
            await store.recordMetric(
              `reflex_fire:${rule.memoryId}`,
              1,
              state.sessionId ?? void 0
            );
          } catch {
          }
        })();
      }
      if (brainConfig.brain?.predictionError !== false) {
        const prediction = predictOutcome(rule);
        const callId = `${input.tool}:${hashArgs(input.args ?? output.args)}:${state.predictionCounter++}`;
        state.pendingPredictions.set(callId, prediction);
        emit(
          "predict.made",
          { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
          state.sessionId ?? void 0
        );
      }
    },
    // On tool execution: auto-capture learnings (if enabled, default true) +
    // synthetic-brain Phase 2: prediction error (surprise-driven encoding).
    // Non-blocking: the handler resolves immediately and all store work (DB
    // init + write) runs on a detached promise, so a slow write never blocks
    // the tool loop. Errors are logged, never thrown out of the handler.
    "tool.execute.after": (input, output) => {
      recordHookFired(getStore, state.probe, "tool.execute.after");
      const captureConfig = state.config;
      const brainConfig = state.config;
      if (captureConfig?.autoCapture === false && brainConfig.brain?.predictionError === false)
        return;
      void (async () => {
        try {
          const store = await getStore();
          const args = input?.args ?? output?.args ?? {};
          if (captureConfig?.autoCapture !== false) {
            if (input.tool === "read") {
              const filePath = args?.filePath || "";
              if (isConfigOrSchemaFile(filePath)) {
                const stored = await store.store({
                  content: `Read ${filePath}`,
                  type: "codebase_fact",
                  scope: "project",
                  confidence: 0.3,
                  tags: ["auto-captured", "file-read"],
                  metadata: { source: "tool.execute.after", tool: "read", filePath }
                });
                if (state.config.autoRelate !== false) {
                  void store.maybeRelate(stored.id, stored.content, stored.type).catch(() => {
                  });
                }
                emit(
                  "encode.stored",
                  { memoryId: stored.id, type: "codebase_fact", tool: "read", filePath },
                  state.sessionId ?? void 0
                );
                await log("debug", `Auto-captured codebase_fact for ${filePath}`);
                state.lastToolCapture = {
                  tool: input.tool,
                  filePath,
                  isError: isErrorResult(String(output?.output ?? "")),
                  timestamp: Date.now()
                };
              }
            }
            if (input.tool === "bash") {
              const command = args?.command || "";
              const result = String(output?.output ?? "");
              if (isErrorResult(result)) {
                const stored = await store.store({
                  content: `Command failed: ${command.slice(0, 200)} \u2192 ${result.slice(0, 200)}`,
                  type: "lesson_learned",
                  scope: "project",
                  confidence: 0.4,
                  tags: ["auto-captured", "bash-error"],
                  metadata: {
                    source: "tool.execute.after",
                    tool: "bash",
                    command,
                    severity: "medium"
                  }
                });
                if (state.config.autoRelate !== false) {
                  void store.maybeRelate(stored.id, stored.content, stored.type).catch(() => {
                  });
                }
                emit(
                  "encode.stored",
                  { memoryId: stored.id, type: "lesson_learned", tool: "bash", command },
                  state.sessionId ?? void 0
                );
                await log("debug", "Auto-captured lesson_learned from bash error");
                state.lastToolCapture = {
                  tool: input.tool,
                  command,
                  isError: isErrorResult(result),
                  timestamp: Date.now()
                };
              }
            }
          }
          if (brainConfig.brain?.predictionError !== false) {
            const callId = consumePrediction(
              state.pendingPredictions,
              input.tool,
              input.args ?? output?.args
            );
            if (callId) {
              const prediction = state.pendingPredictions.get(callId);
              state.pendingPredictions.delete(callId);
              const actual = classifyOutcome(input.tool, output?.output, isErrorResult);
              const surprise = computeSurprise(prediction, actual);
              const bin = surpriseBin(surprise);
              emit(
                "predict.resolved",
                { tool: input.tool, willSucceed: prediction.willSucceed, actualSuccess: actual.success, surprise, bin, callId },
                state.sessionId ?? void 0
              );
              await store.recordMetric(
                `prediction_error:${bin}`,
                1,
                state.sessionId ?? void 0
              );
              let encodedMemoryId = null;
              if (shouldEncode(surprise)) {
                const m = await store.store({
                  content: describe({ tool: input.tool, args }, actual),
                  type: "lesson_learned",
                  scope: "project",
                  confidence: 0.4 + 0.4 * surprise,
                  tags: ["prediction-error"],
                  metadata: {
                    surprise,
                    predicted: prediction,
                    source: "prediction-error",
                    tool: input.tool,
                    command: args?.command ?? null,
                    filePath: args?.filePath ?? null
                  }
                });
                encodedMemoryId = m.id;
                if (state.config.autoRelate !== false) {
                  void store.maybeRelate(m.id, m.content, m.type).catch(() => {
                  });
                }
                emit(
                  "encode.stored",
                  { memoryId: m.id, type: "lesson_learned", tool: input.tool, surprise },
                  state.sessionId ?? void 0
                );
                if (surprise > 0.7 && state.reflexCache) {
                  const newRule = compileRule(m);
                  if (newRule) addRule(state.reflexCache, newRule);
                }
                await log("debug", `Prediction error: encoded lesson (surprise=${surprise.toFixed(2)}, bin=${bin})`);
              } else if (prediction.sourceMemoryId) {
                await store.update(prediction.sourceMemoryId, { reinforce: true }).catch(() => {
                });
                emit(
                  "encode.reinforced",
                  { memoryId: prediction.sourceMemoryId, tool: input.tool },
                  state.sessionId ?? void 0
                );
              }
              state.lastPredictionOutcome = {
                prediction,
                actual,
                surprise,
                encodedMemoryId
              };
              if (shouldEncode(surprise) && encodedMemoryId) {
                state.workingMemory.freshLessons = {
                  content: `- ${describe({ tool: input.tool, args }, actual)}`,
                  memoryIds: [encodedMemoryId]
                };
              }
              if (surprise >= 0.2) {
                state.workingMemory.openPredictions = {
                  content: `**Prediction error** (${input.tool}): expected ${actual.success ? "failure" : "success"}, observed ${actual.success ? "success" : "error"} (surprise=${surprise.toFixed(2)})`,
                  memoryIds: encodedMemoryId ? [encodedMemoryId] : []
                };
              }
            }
          }
        } catch (error) {
          await log(
            "error",
            `Auto-capture/prediction failed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
        try {
          const flushStore = await getStore();
          await flush(flushStore);
        } catch {
        }
      })();
    },
    // On user message: recall memories matching the message text, format them,
    // and stage them for injection on the next `experimental.chat.system.transform`.
    // Non-blocking: recall runs on a detached promise; the handler resolves
    // immediately so a slow recall never delays message processing. Errors are
    // logged, never thrown out of the handler. Dedup is keyed on
    // `injectedMemoryIds`, so a memory delivered earlier (session start or a
    // previous message) is not staged a second time.
    "chat.message": (_input, output) => {
      recordHookFired(getStore, state.probe, "chat.message");
      if (output?.message?.role !== "user") return;
      const content = extractUserText(output?.parts ?? []);
      if (!content) return;
      state.lastInjectedMemoryIds = null;
      state.deltaTurnDone = false;
      const brainLoopEnabled = state.config.brainLoop !== false;
      let recallLimit = 3;
      let intent = "generic";
      if (brainLoopEnabled) {
        intent = classifyIntent(content, "", state.recentUserTexts, state.lastToolCapture);
        state.lastUserText = content;
        state.lastUserIntent = intent;
        recallLimit = dynamicLimit(intent);
        state.recentUserTexts.push(content);
        if (state.recentUserTexts.length > 5) state.recentUserTexts.shift();
        emit(
          "perceive.intent",
          { intent, textSnippet: content.slice(0, 80) },
          state.sessionId ?? void 0
        );
      }
      const brainConfigPred = state.config;
      if (intent === "correction" && brainConfigPred.brain?.predictionError !== false && state.lastPredictionOutcome) {
        const outcome = state.lastPredictionOutcome;
        state.lastPredictionOutcome = null;
        void (async () => {
          try {
            const store = await getStore();
            if (outcome.encodedMemoryId) {
              await store.update(outcome.encodedMemoryId, {
                reinforce: true,
                confidence: 0.8
                // 0.4 + 0.4 * 1.0
              }).catch(() => {
              });
              await store.recordMetric(
                "prediction_error:high",
                1,
                state.sessionId ?? void 0
              );
            } else {
              const m = await store.store({
                content: `User correction (max prediction error): ${content.slice(0, 200)}`,
                type: "lesson_learned",
                scope: "project",
                confidence: 0.8,
                // 0.4 + 0.4 * 1.0
                tags: ["prediction-error", "user-correction"],
                metadata: {
                  surprise: 1,
                  predicted: outcome.prediction,
                  actual: outcome.actual,
                  source: "prediction-error",
                  intent: "correction"
                }
              });
              void store.maybeRelate(m.id, m.content, m.type).catch(() => {
              });
              await store.recordMetric(
                "prediction_error:high",
                1,
                state.sessionId ?? void 0
              );
              if (state.reflexCache) {
                const newRule = compileRule(m);
                if (newRule) addRule(state.reflexCache, newRule);
              }
            }
            await log("debug", "Prediction error: user correction encoded at max salience");
          } catch (error) {
            await log(
              "error",
              `Prediction-error correction failed: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        })();
      }
      void (async () => {
        try {
          const store = await getStore();
          const config = state.config;
          const results = await store.recall({
            query: content,
            scope: "all",
            limit: recallLimit,
            threshold: config.recallThreshold || 0.3,
            traverse: true
          });
          const newResults = results.filter(
            (r) => !state.injectedMemoryIds.has(r.memory.id)
          );
          if (newResults.length > 0) {
            newResults.forEach((r) => state.injectedMemoryIds.add(r.memory.id));
            state.workingMemory.taskFrame = {
              content: formatRecallResults(newResults),
              memoryIds: newResults.map((r) => r.memory.id)
            };
            await log("info", `Auto-recalled ${newResults.length} memories for user message`);
          }
          const brainConfigWM = state.config;
          if (brainConfigWM.brain?.workingMemory !== false) {
            try {
              const lessonResults = await store.search({
                types: ["lesson_learned"],
                scope: "all",
                minWeight: 0.3,
                sortBy: "weight",
                sortOrder: "desc",
                limit: 5
              });
              if (lessonResults.memories.length > 0) {
                const lessonTexts = lessonResults.memories.map((m) => `- ${m.content.slice(0, 200)}`);
                state.workingMemory.queriedLessons = {
                  content: lessonTexts.join("\n"),
                  memoryIds: lessonResults.memories.map((m) => m.id)
                };
              }
            } catch {
            }
          }
        } catch (error) {
          await log(
            "error",
            `Message recall failed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      })();
    },
    // Delivery mechanism: OpenCode builds the LLM request (system prompt)
    // after a user message is received, so any recall block staged by
    // `session.created` or `chat.message` is appended to the system prompt
    // here. Phase 3: replaced the one-shot pendingInjection with a budgeted,
    // slotted working-memory window rebuilt every turn.
    "experimental.chat.system.transform": (_input, output) => {
      recordHookFired(getStore, state.probe, "experimental.chat.system.transform");
      const r = pushSentinel(state.probe, output);
      if (r.pushed && !r.assertionOk) {
        recordLandsOutcome(getStore, state.probe, 0);
      }
      if (!Array.isArray(output?.system)) {
        state.pendingWarnNote = null;
        return;
      }
      const brainConfig = state.config;
      if (brainConfig.brain?.workingMemory === false) {
        if (state.pendingWarnNote) {
          appendToSystemLast(output.system, state.pendingWarnNote);
          state.pendingWarnNote = null;
        }
        return;
      }
      const { formatted, deliveredMemoryIds } = assembleWorkingMemory(
        state.workingMemory,
        state.pendingWarnNote,
        { workingMemoryTokens: brainConfig.brain?.workingMemoryTokens }
      );
      emit(
        "wm.assembled",
        {
          delivered: formatted ? deliveredMemoryIds : [],
          taskFrame: state.workingMemory.taskFrame.memoryIds,
          queriedLessons: state.workingMemory.queriedLessons.memoryIds,
          freshLessons: state.workingMemory.freshLessons.memoryIds,
          openPredictions: state.workingMemory.openPredictions.memoryIds,
          identity: state.workingMemory.identity?.memoryIds ?? [],
          tokenBudget: brainConfig.brain?.workingMemoryTokens ?? 800,
          deliveredThisTurn: formatted ? true : false
        },
        state.sessionId ?? void 0
      );
      if (formatted) {
        appendToSystemLast(output.system, formatted);
        state.lastInjectedMemoryIds = state.workingMemory.taskFrame.memoryIds.slice(-5);
        deliveredMemoryIds.forEach((id) => state.injectedMemoryIds.add(id));
        recordWorkingMemoryMetrics(getStore, state.sessionId, state.workingMemory);
      }
      state.workingMemory.openPredictions = { content: "", memoryIds: [] };
      if (formatted) {
        state.pendingWarnNote = null;
      }
    },
    // On context compaction: run detached hygiene (INV-017) — rate-limited
    // decay under a separate meta key (decay:compacting), a bounded dedup
    // pass, and a bloat-ratio snapshot. The hook resolves immediately; all
    // store work runs on a detached promise and any failure is logged, never
    // thrown out of the handler or the compaction flow.
    "experimental.session.compacting": () => {
      recordHookFired(getStore, state.probe, "experimental.session.compacting");
      state.injectedMemoryIds.clear();
      state.workingMemory.taskFrame = { content: "", memoryIds: [] };
      state.workingMemory.queriedLessons = { content: "", memoryIds: [] };
      state.workingMemory.freshLessons = { content: "", memoryIds: [] };
      state.workingMemory.openPredictions = { content: "", memoryIds: [] };
      void (async () => {
        try {
          const store = await getStore();
          const config = state.config;
          const intervalHours = config.compactingIntervalHours ?? 4;
          const decayRan = await store.maybeDecay("decay:compacting", intervalHours);
          emit(
            "decay.run",
            { ran: decayRan, intervalHours },
            state.sessionId ?? void 0
          );
          await store.embedMissing().catch((e) => log("warn", `Embedding repair failed: ${e instanceof Error ? e.message : String(e)}`));
          await store.dedupPass();
          await store.recordMetric("memory_bloat_ratio", await store.getBloatRatio());
          const brainConfig = state.config;
          if (brainConfig.brain?.schemaFormation !== false) {
            const { consolidatePass: consolidatePass2 } = await Promise.resolve().then(() => (init_consolidate(), consolidate_exports));
            const rules = await consolidatePass2(
              store,
              state.config
            );
            if (rules > 0) {
              await store.recordMetric("schema_formation", rules);
              emit(
                "consolidate.cluster",
                { rulesSynthesized: rules },
                state.sessionId ?? void 0
              );
            }
          }
        } catch (error) {
          await log(
            "error",
            `Compacting hygiene failed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
        try {
          const flushStore = await getStore();
          await flush(flushStore);
        } catch {
        }
      })();
    },
    // Synthetic-brain Phase 5 / Synthetic-self Phase 11: temperature modulation.
    // Reflex path (ADR-010): synchronous, cache-only, <5ms. Composes two
    // independent opt-in clamps, each clamping temperature DOWN (never raises):
    //   - arousalModulation (Phase 5): ephemeral ReflexCache.arousal * 0.15.
    //   - affect (Phase 11): persistent per-domain valence reduction.
    // Combined reduction is capped at 0.15 (same ceiling). No domain signal at
    // chat.params time → no valence contribution (honest: no signal, no clamp).
    "chat.params": (_input, output) => {
      recordHookFired(getStore, state.probe, "chat.params");
      const brainConfig = state.config;
      const arousalOn = brainConfig.brain?.arousalModulation === true;
      const affectOn = brainConfig.brain?.affect === true;
      if (!arousalOn && !affectOn) return;
      if (typeof output.temperature !== "number" || output.temperature <= 0) return;
      let reduction = 0;
      if (arousalOn) {
        const cache = state.reflexCache;
        if (cache && cache.arousal >= AROUSAL_THRESHOLD) {
          reduction += cache.arousal * AROUSAL_TEMP_DELTA;
        }
      }
      if (affectOn) {
        const tc = state.lastToolCapture;
        const domain = tc?.filePath ? inferDomainFromPath(tc.filePath) : null;
        const af = domain ? state.affectState?.[domain] : void 0;
        if (af) {
          reduction += valenceTemperatureReduction(af.valence);
        }
      }
      reduction = Math.min(0.15, reduction);
      if (reduction <= 0) return;
      const newTemp = Math.max(0, output.temperature - reduction);
      output.temperature = newTemp;
      void (async () => {
        try {
          const store = await getStore();
          await store.recordMetric("arousal_modulation", reduction, state.sessionId ?? void 0);
        } catch {
        }
      })();
    },
    // Synthetic-brain Phase 5: memory notes in tool descriptions.
    // Reflex path (ADR-010): synchronous, cache-only, <5ms. Appends a one-line
    // note from the top reflex rule to the tool's description. Default off
    // (brain.toolDefinitionNotes !== false gate).
    "tool.definition": (input, output) => {
      recordHookFired(getStore, state.probe, "tool.definition");
      const brainConfig = state.config;
      if (brainConfig.brain?.toolDefinitionNotes !== true) return;
      const toolID = input?.toolID;
      if (!toolID || typeof output.description !== "string") return;
      const cache = state.reflexCache;
      const rule = matchTool(cache, toolID);
      if (!rule) return;
      const noteText = rule.note.slice(0, 100);
      output.description = `${output.description} **Project note (realmemory): ${noteText}**`;
      void (async () => {
        try {
          const store = await getStore();
          await store.recordMetric(`tool_definition_note:${rule.memoryId}`, 1, state.sessionId ?? void 0);
        } catch {
        }
      })();
    }
  };
}

// src/plugin-entry.ts
var pluginModule = {
  id: "realmemory",
  server: realmemoryPlugin
};
var plugin_entry_default = pluginModule;
