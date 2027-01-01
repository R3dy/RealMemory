/**
 * Schema definition and migration runner for the realmemory SQLite database.
 */

import type { DbConnection } from "./connection";

/**
 * Schema version 1 — the initial schema.
 *
 * Tables:
 *  - schema_version: tracks applied migrations
 *  - memories:        core memory records
 *  - relationships:   directed edges between memories
 *  - memories_fts:    FTS5 full-text index on memories(content, tags)
 *
 * Triggers keep the FTS index in sync with the memories table.
 */
export const SCHEMA_V1 = `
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

/**
 * Schema version 2 — adds the `meta` key-value table.
 *
 * The meta table stores small durable key/value settings used by the store,
 * e.g. `decay:lastRun` (the ISO timestamp of the most recent decay pass),
 * so that rate-limiting survives process restarts against the same DB file.
 */
export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/**
 * Schema version 3 — adds domain, source, and category columns to the
 * memories table for richer classification and querying.
 *
 * These columns are nullable / defaulted so existing rows survive without
 * a backfill — but the migration script (scripts/migrate-v3.ts) populates
 * them retroactively by parsing tags + content.
 */
export const SCHEMA_V3 = `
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

/**
 * Schema version 4 — adds the `metrics` table for brain-loop observability.
 *
 * The metrics table records observable signals from the self-improving memory
 * loop (recall_hit_rate, correction_retention, duplicate_rate,
 * memory_bloat_ratio, preference_compliance). Each row is a single metric
 * observation with a name, numeric value, optional session id, and timestamp.
 */
export const SCHEMA_V4 = `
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

/**
 * Schema version 5 — adds the `brain_events` table (synthetic-self Phase 8).
 *
 * The brain_events table is an append-only telemetry tape for the synthetic
 * brain: the plugin process emits brain events (reflex fires, predictions,
 * working-memory assembly, encodes, consolidation, decay, arousal) into an
 * in-RAM ring buffer, then flushes them here in detached batches. The web UI
 * server (a separate process) tails this table over SSE so the `/brain` page
 * stops simulating.
 *
 * The table is capped: each flush deletes rows below `max(seq) - eventRetention`
 * (default 20 000). This is telemetry, not memory — `memories` stays the
 * durable record. WAL mode (already relied on by the graph browser) permits
 * the UI server to read concurrently with plugin writes.
 *
 * See `docs/architecture/synthetic-self.md` §4 Phase 8 for the full design.
 */
export const SCHEMA_V5 = `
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

/**
 * Schema v6 — the inspection, lifecycle, knowledge and evaluation records
 * behind the Brain Studio / Knowledge Forge / Learning Lab UI.
 *
 *  - memory_events: append-only audit of lifecycle actions (store, relate,
 *    reinforce, deweight, archive, restore, purge) with reason, before/after.
 *  - recall_traces: an inspectable record of a recall: query, scope, ranking
 *    components of each candidate, the selected records, the relationships
 *    traversed, and the context text delivered.
 *  - knowledge / consolidation_runs: schemas derived from experiences, with
 *    applicability, rule, steps, source ids, evidence, counterexamples,
 *    exceptions, version and status (candidate -> active, needs_review,
 *    retired). Original memories are never modified by consolidation.
 *  - eval_runs / eval_cases: paired (memory off / memory on) evaluation runs
 *    and their per-case results.
 */
export const SCHEMA_V6 = `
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

/**
 * Schema v7 — the service layer: stable project identities, agent profiles,
 * connection tokens, onboarding jobs and agent sessions.
 *
 *  - projects: one row per onboarded project with a stable `prj_` id that
 *    survives other checkout paths and machines.
 *  - project_aliases: other keys that resolve to a project (the legacy
 *    path-hash ids the OpenCode plugin wrote, normalized git remotes, the
 *    paths it was onboarded from). Memories written under a legacy alias are
 *    attached to the project, never deleted.
 *  - agent_profiles: the role, principles and working preferences of an agent
 *    working on a project (rendered into SOUL.md and returned by get_context).
 *  - access_tokens: tokens for MCP connections. Only a SHA-256 hash is
 *    stored; a token can be limited to one project and revoked.
 *  - ingest_jobs: onboarding ingestion runs with progress and errors.
 *  - agent_sessions: MCP sessions seen by the service (client, project,
 *    profile, token) so the app can show who is connected.
 */
export const SCHEMA_V7 = `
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

/**
 * Schema v8: connection evidence for the Connect page. `first_call_at` is when
 * a session first used a memory tool and `last_tool` the tool it used last, so
 * the app can tell an agent that only connected from one that read memory.
 */
export const SCHEMA_V8 = `
ALTER TABLE agent_sessions ADD COLUMN first_call_at TEXT;
ALTER TABLE agent_sessions ADD COLUMN last_tool TEXT;
`;

/**
 * Schema v9: `last_used_at`, when a memory was last recalled or reinforced.
 * Decay counts age from it, so knowledge in use does not expire. Rows that
 * were used before this version get their last touch as the starting point.
 */
export const SCHEMA_V9 = `
ALTER TABLE memories ADD COLUMN last_used_at TEXT;
UPDATE memories SET last_used_at = updated_at WHERE access_count > 0 OR reinforcement_count > 0;
`;

/**
 * Schema v10: `deliveries`, one row per answer that could hold memories, with
 * the ids of the ones in it. It says which session was shown what, so what
 * agents did afterwards can be compared. It never holds a memory's text.
 *
 *  - session_id: the MCP session (agent_sessions.id); `run` stays the same
 *    when that agent reconnects.
 *  - call_id: the id the agent's own tool gave the call, also in its session
 *    log. Null for agents that don't send one.
 *  - memories: JSON, memory ids by the part of the answer they stood in.
 */
export const SCHEMA_V10 = `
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

export const CURRENT_SCHEMA_VERSION = 10;

/**
 * Migrations map: version -> SQL to apply.
 * Each migration runs only if its version is not already in schema_version.
 */
const MIGRATIONS: Record<number, string> = {
  1: SCHEMA_V1,
  2: SCHEMA_V2,
  3: SCHEMA_V3,
  4: SCHEMA_V4,
  5: SCHEMA_V5,
  6: SCHEMA_V6,
  7: SCHEMA_V7,
  8: SCHEMA_V8,
  9: SCHEMA_V9,
  10: SCHEMA_V10,
};

/**
 * Run all pending migrations. Each migration is applied in version order and
 * recorded in the schema_version table. Migrations are idempotent (all
 * statements use IF NOT EXISTS), so re-running on an already-migrated DB is
 * a no-op that still records the version row.
 */
export function runMigrations(db: DbConnection): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);

  const applied = new Set<number>();
  const rows = db
    .prepare("SELECT version FROM schema_version")
    .all() as { version: number }[];
  for (const row of rows) {
    applied.add(row.version);
  }

  const versions = Object.keys(MIGRATIONS)
    .map((v) => Number(v))
    .sort((a, b) => a - b);

  for (const v of versions) {
    if (!applied.has(v)) {
      db.exec(MIGRATIONS[v]);
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(v);
    }
  }
}
