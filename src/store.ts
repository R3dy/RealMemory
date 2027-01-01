import { mkdirSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { homedir } from "node:os";
import type {
  Memory,
  StoreInput,
  RecallQuery,
  RecallResult,
  SearchQuery,
  SearchResult,
  UpdatePatch,
  ListQuery,
  ListResult,
  ForgetResult,
  Relationship,
  RelationshipType,
  RelationshipEdge,
  MemoryWithRelations,
  MemoryStoreConfig,
  MemoryType,
  MemoryScope,
  MemorySource,
} from "./types";
import { MemoryStoreError, MemoryNotFoundError, InvalidTypeError, InvalidConfidenceError, DuplicateRelationshipError, SelfRelationshipError } from "./errors";
import type { DbConnection } from "./db/connection";
import { openDatabase } from "./db/dialect";
import { runMigrations } from "./db/schema";
import { generateUlid } from "./db/ulid";
import { scrubSecrets } from "./scrub";
import { computeWeight, recallScore } from "./weighting";
import { addsNothing, containsStatement } from "./lexical";
import { fadeMemory } from "./lifecycle";
import { DEFAULT_DECAY_DAYS, loadConfig, validateConfig } from "./config";
import { createEmbeddingProvider } from "./embeddings";
import type { EmbeddingProvider } from "./embeddings";
import { cosineSimilarity, embeddingFromBuffer, embeddingToBuffer } from "./similarity";
import type { ConsolidationCandidate } from "./consolidate";

const DEFAULT_STORAGE_PATH = resolve(
  homedir(),
  ".opencode",
  "realmemory",
  "data.db",
);

const VALID_TYPES: ReadonlySet<MemoryType> = new Set<MemoryType>([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
  "self_model",
]);

/**
 * Memory types eligible for automatic cross-project promotion to global scope.
 * Only these types encode preferences/behaviors that generalize across
 * projects; `codebase_fact` and `contextual_note` are project-specific by
 * nature and are never auto-promoted.
 */
const PROMOTABLE_TYPES: ReadonlySet<string> = new Set<string>([
  "user_preference",
  "task_pattern",
]);

const DEFAULT_LIMIT = 50;

/**
 * Keyword-mode dedup gate: an FTS5 candidate must hold at least this fraction
 * of the best (maximum) bm25 score in the result set to be considered a
 * near-duplicate (best match → 1.0). Combined with `DUPLICATE_TOKEN_OVERLAP`
 * below, this only fires for exact/near-exact text, never for partial keyword
 * hits. Keyword dedup is a fallback for stores without an embedding provider
 * and guards against accidental re-stores of the same content — it does not
 * catch semantic paraphrases.
 */
const DUPLICATE_KEYWORD_RELEVANCE = 0.9;
/**
 * Keyword-mode dedup gate: a candidate is treated as a near-duplicate only
 * when its token set overlaps the incoming content by at least this fraction
 * (overlap coefficient = shared tokens / larger token count; 1.0 = identical
 * token set). A low overlap means the FTS hit is a partial keyword match, so
 * we store a new memory instead of reinforcing an unrelated one.
 */
const DUPLICATE_TOKEN_OVERLAP = 0.95;

/** Tokenize text into lowercase alphanumeric tokens (casing/punctuation ignored). */
function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 0);
}

/**
 * Overlap coefficient between two texts: shared token count / larger token
 * count. Returns 0 when either text has no tokens; 1.0 when both token sets
 * are identical.
 */
function tokenOverlap(a: string, b: string): number {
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

/**
 * Build a safe FTS5 MATCH query string from free text. Splits on whitespace,
 * strips FTS5 special characters (double quotes, asterisks), and joins tokens
 * with OR for broad recall. Returns "" when no usable tokens remain.
 */
function buildFtsQuery(text: string): string {
  const tokens = text
    .split(/\s+/)
    .map((t) => t.replace(/["*:()\-]/g, ""))
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"`).join(" OR ");
}

/** Row shape as stored in the memories table (snake_case, JSON-encoded fields). */
interface MemoryRow {
  id: string;
  content: string;
  type: string;
  scope: string;
  tags: string;
  weight: number;
  confidence: number;
  created_at: string;
  /** Last recall or reinforcement; null when never used since stored. */
  last_used_at?: string | null;
  updated_at: string;
  access_count: number;
  reinforcement_count: number;
  metadata: string;
  embedding: Uint8Array | null;
  status: string;
  project_id: string | null;
  domain: string | null;
  source: string;
  category: string | null;
}

/** Joined row from a relationships+memories query with aliased rel_* columns. */
interface JoinRow extends MemoryRow {
  rel_id: string;
  rel_source: string;
  rel_target: string;
  rel_type: string;
  rel_created: string;
}

/** Parse the JSON-encoded metadata column into an object; corrupt/invalid values become {}. */
function parseMetadataJson(metadataJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through — invalid/corrupt metadata is treated as empty.
  }
  return {};
}

/** Parse a JSON-encoded source column into a MemorySource object; corrupt/invalid values become {}. */
function parseSourceJson(sourceJson: string): MemorySource {
  try {
    const parsed = JSON.parse(sourceJson) as unknown;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as MemorySource;
    }
  } catch {
    // Fall through — invalid/corrupt source is treated as empty.
  }
  return {};
}

/** Convert a raw DB row (snake_case, JSON strings) into a public Memory object. */
function rowToMemory(row: MemoryRow): Memory {
  let tags: string[];
  try {
    tags = JSON.parse(row.tags) as string[];
    if (!Array.isArray(tags)) tags = [];
  } catch {
    tags = [];
  }

  const metadata = parseMetadataJson(row.metadata);
  const source = parseSourceJson(row.source);

  let embedding: number[] | undefined;
  if (row.embedding) {
    const vec = embeddingFromBuffer(row.embedding as unknown as Uint8Array);
    if (vec) {
      embedding = Array.from(vec);
    }
  }

  return {
    id: row.id,
    content: row.content,
    type: row.type as MemoryType,
    scope: row.scope as MemoryScope,
    domain: row.domain ?? undefined,
    category: row.category ?? undefined,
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
    status: row.status as "active" | "archived",
  };
}

/** Convert an aliased join row (relationships + memories) to a RelationshipEdge. */
function joinRowToEdge(row: JoinRow, memoryId: string): RelationshipEdge {
  const direction = row.rel_source === memoryId ? "outgoing" : "incoming";
  return {
    type: row.rel_type as RelationshipType,
    direction,
    memory: rowToMemory(row),
  };
}

/**
 * The core persistent-memory store. Backed by SQLite (with full-text and
 * optional vector-embedding indexes), it owns the full memory lifecycle:
 * store, get, list, search, recall, relate, update, forget, decay, close.
 *
 * Construct with a {@link MemoryStoreConfig} (which skips file-based config
 * loading) or with no argument (which loads config from the standard files
 * merged with defaults). Call {@link MemoryStore.init} before any other
 * method, and {@link MemoryStore.close} when done.
 */
export class MemoryStore {
  private config: MemoryStoreConfig;
  private db: DbConnection | null = null;
  private embeddingProvider: EmbeddingProvider | null = null;
  /** True for a project view made by {@link MemoryStore.forProject}: it shares the parent's connection and never closes it. */
  private sharedView = false;
  private globalOnly = false;

  constructor(config?: MemoryStoreConfig) {
    // If no config provided, load from config files merged with defaults.
    const loaded = config ?? loadConfig();
    validateConfig(loaded);
    this.config = {
      decayHalfLifeDays: DEFAULT_DECAY_DAYS,
      archiveThreshold: 0.05,
      ...loaded,
    };
  }

  private get decayHalfLifeDays(): number {
    return this.config.decayHalfLifeDays ?? DEFAULT_DECAY_DAYS;
  }

  private get archiveThreshold(): number {
    return this.config.archiveThreshold ?? 0.05;
  }

  /**
   * True for the service's whole-brain store (no project, `browseAllProjects`
   * set): scope "all" then means every project, so the app's views and recall
   * traces see the whole brain. Agent sessions always use project views.
   */
  get browsesAllProjects(): boolean {
    return this.config.browseAllProjects === true && !this.config.projectId;
  }

  private get crossProjectPromotionThreshold(): number {
    return this.config.crossProjectPromotionThreshold ?? 2;
  }

  /**
   * Open the database, run migrations, and initialize the embedding provider.
   * Must be called exactly once before any other method. A failure to load a
   * local ONNX model degrades gracefully to keyword-only recall rather than
   * throwing.
   */
  async init(): Promise<void> {
    const rawPath = this.config.storagePath ?? DEFAULT_STORAGE_PATH;
    // Expand a leading ~ to the user's home directory.
    const storagePath = rawPath.startsWith("~")
      ? join(homedir(), rawPath.slice(1))
      : resolve(rawPath);
    const dir = dirname(storagePath);
    mkdirSync(dir, { recursive: true });

    const db = await openDatabase(storagePath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    runMigrations(db);
    this.db = db;

    // A project id that is a known alias (for example the path hash the
    // OpenCode plugin derives from a checkout folder, after that folder was
    // onboarded as a project) resolves to the project's stable id, so every
    // entry point reads and writes the same project.
    if (this.config.projectId) {
      this.config.projectId = resolveProjectAlias(db, this.config.projectId);
    }

    // Initialize the embedding provider. A failure to load a local model
    // (network error, missing ONNX runtime, etc.) returns null and we fall
    // back to keyword-only recall rather than crashing init.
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
  async store(input: StoreInput): Promise<Memory> {
    const db = this.requireDb();

    // 1. Validate type.
    if (!VALID_TYPES.has(input.type)) {
      throw new InvalidTypeError(input.type);
    }

    // 2. Validate confidence.
    const confidence = input.confidence ?? 0.5;
    if (typeof confidence !== "number" || Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
      throw new InvalidConfidenceError(confidence);
    }

    // 3. Scope + scrubbed content, shared by the dedup check and the insert.
    const scope: MemoryScope = input.scope ?? "project";
    let content = scrubSecrets(input.content);

    // Conciseness cap (auto-stored memories only — explicit MCP calls are not capped).
    const concisenessCap = this.config.concisenessCap ?? 280;
    if (input.concise && content.length > concisenessCap) {
      content = content.slice(0, concisenessCap) + "...";
    }

    // 4. Near-duplicate check: when an active memory in the same scope and
    //    type already holds identical/near-identical content, reinforce the
    //    existing memory instead of inserting a second row. Relationships
    //    passed in the input are intentionally not created on this path — no
    //    new row exists to attach them to.
    const duplicate = await this.findDuplicate(content, input.type, scope);
    if (duplicate) {
      // Cross-project reinforcement: when the near-duplicate was created by a
      // different project than this store's, record this store's project in
      // the memory's `metadata.crossProjectReinforcements`. Once enough
      // distinct projects have reinforced a promotable memory
      // (`user_preference`/`task_pattern`), promote it to global scope. The
      // threshold check counts the origin project plus every reinforcing
      // project in the metadata array.
      if (
        duplicate.project_id !== null &&
        duplicate.project_id !== this.config.projectId
      ) {
        const existingMetadata = parseMetadataJson(duplicate.metadata);
        const existing = Array.isArray(existingMetadata.crossProjectReinforcements)
          ? (existingMetadata.crossProjectReinforcements as unknown[]).filter(
              (p): p is string => typeof p === "string",
            )
          : [];
        // Reinforcing projects recorded so far (excluding the origin project,
        // which is implicit). Deduped; a store with no projectId records none.
        const reinforcingProjects = this.config.projectId
          ? Array.from(new Set([...existing, this.config.projectId]))
          : [...existing];
        const promote = this.shouldPromoteToGlobal(duplicate, reinforcingProjects);
        if (promote) this.promoteToGlobal(duplicate.id);
        const reinforced = await this.update(duplicate.id, {
          reinforce: true,
          metadata: { crossProjectReinforcements: reinforcingProjects },
        });
        // Not promoted: the match still belongs to the other project, where
        // this project's recall cannot see it. Fall through and store a copy
        // here, or what this project just learned would be lost.
        if (promote) return reinforced;
      } else {
        return this.update(duplicate.id, { reinforce: true });
      }
    }

    // 5. Identity + timestamps.
    const id = generateUlid();
    const now = new Date().toISOString();

    // 6. project_id (scope resolved above).
    const projectId = scope === "global" ? null : this.config.projectId ?? null;

    // 7. Serialize tags + metadata + source.
    const tagsJson = JSON.stringify(input.tags ?? []);
    const metadataJson = JSON.stringify(input.metadata ?? {});
    const sourceJson = JSON.stringify(input.source ?? {});

    // 8. Initial composite weight (relevance = 1.0 at store time; no query context yet).
    const weight = computeWeight(
      { createdAt: now, accessCount: 0, reinforcementCount: 0, confidence },
      1.0,
      { decayHalfLifeDays: this.decayHalfLifeDays },
    );

    // 9. INSERT.
    db.prepare(
      `INSERT INTO memories
        (id, content, type, scope, tags, weight, confidence, created_at, updated_at, access_count, reinforcement_count, metadata, status, project_id, domain, source, category)
       VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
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
      input.category ?? null,
    );

    // 9b. Embedding (async, best-effort — never block store on failure).
    if (this.embeddingProvider) {
      try {
        const vec = await this.embeddingProvider.embed(content);
        db.prepare("UPDATE memories SET embedding = ? WHERE id = ?").run(
          embeddingToBuffer(vec),
          id,
        );
      } catch (err) {
        // A single embedding failure shouldn't break the store call; the
        // memory is already persisted and will be matched by keyword fallback.
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Embedding computation failed for ${id}: ${msg}`);
      }
    }

    // 10. Relationships.
    if (input.relationships && input.relationships.length > 0) {
      for (const rel of input.relationships) {
        const target = db
          .prepare("SELECT id FROM memories WHERE id = ?")
          .get(rel.targetId) as { id: string } | undefined;
        if (!target) {
          throw new MemoryStoreError(
            `RELATIONSHIP_NOT_FOUND: target memory ${rel.targetId} does not exist`,
          );
        }
        const relId = generateUlid();
        db.prepare(
          `INSERT INTO relationships (id, source_id, target_id, type, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(relId, id, rel.targetId, rel.type, now);
      }
    }

    // 11. Return the stored Memory (re-read to get canonical representation).
    const stored = db
      .prepare("SELECT * FROM memories WHERE id = ?")
      .get(id) as MemoryRow | undefined;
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
  private async findDuplicate(
    content: string,
    type: MemoryType,
    scope: MemoryScope,
  ): Promise<MemoryRow | null> {
    const db = this.requireDb();
    // Same type as the incoming memory. The project scope clause is omitted so
    // a project-scoped store() sees near-duplicates from every project (and
    // global memories); only a global-scoped store() narrows to global rows.
    const where: string[] = ["status = 'active'", "type = ?"];
    const params: unknown[] = [type];
    const joinWhere: string[] = ["m.status = 'active'", "m.type = ?"];
    const joinParams: unknown[] = [type];
    if (scope === "global") {
      where.push("project_id IS NULL");
      joinWhere.push("m.project_id IS NULL");
    }
    const whereSql = where.join(" AND ");
    const joinWhereSql = joinWhere.join(" AND ");

    // Embedding mode: cosine similarity against every same-scope/type active
    // memory.
    if (this.embeddingProvider) {
      try {
        const vec = await this.embeddingProvider.embed(content);
        const rows = db
          .prepare(`SELECT * FROM memories WHERE ${whereSql}`)
          .all(...params) as unknown as MemoryRow[];
        const threshold = this.config.duplicateSimilarityThreshold ?? 0.92;
        const matches: Array<{ row: MemoryRow; sim: number }> = [];
        for (const row of rows) {
          const embedding = embeddingFromBuffer(row.embedding as unknown as Uint8Array);
          if (!embedding) continue;
          const sim = cosineSimilarity(vec, embedding);
          if (sim >= threshold && addsNothing(content, row.content)) matches.push({ row, sim });
        }
        matches.sort((x, y) => y.sim - x.sim);
        return this.preferVisible(matches.map((m) => m.row));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Duplicate check (embedding) failed: ${msg}`);
        // Best-effort: continue to the keyword gate below.
      }
    }

    // Keyword mode: FTS5 candidates + near-exact text overlap.
    const ftsQuery = buildFtsQuery(content);
    if (ftsQuery === "") return null;
    const candidates = db
      .prepare(
        `SELECT m.*, bm25(memories_fts) AS fts_score
         FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${joinWhereSql}
         ORDER BY bm25(memories_fts) ASC
         LIMIT 20`,
      )
      .all(ftsQuery, ...joinParams) as unknown as Array<MemoryRow & { fts_score: number }>;
    if (candidates.length === 0) return null;

    // Normalize bm25 the same way recall does (best match → 1.0), then require
    // both a high relative score and a near-identical token set so a partial
    // keyword hit never collapses an unrelated memory into a reinforcement.
    const rawScores = candidates.map((r) => -r.fts_score);
    const maxRaw = Math.max(...rawScores, 1e-9);
    const matches = candidates.filter(
      (c, i) =>
        rawScores[i] / maxRaw >= DUPLICATE_KEYWORD_RELEVANCE &&
        tokenOverlap(content, c.content) >= DUPLICATE_TOKEN_OVERLAP &&
        addsNothing(content, c.content),
    );
    return this.preferVisible(matches);
  }

  /** The best match this project can already see, else the best match in another project. */
  private preferVisible(matches: MemoryRow[]): MemoryRow | null {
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
  private shouldPromoteToGlobal(
    duplicate: MemoryRow,
    reinforcingProjects: string[],
  ): boolean {
    // Idempotency: an already-global memory is never re-promoted.
    if (duplicate.scope === "global") return false;
    // Only preferences/behavior patterns generalize across projects.
    if (!PROMOTABLE_TYPES.has(duplicate.type)) return false;
    const distinctProjects = new Set([duplicate.project_id!, ...reinforcingProjects]).size;
    return distinctProjects >= this.crossProjectPromotionThreshold;
  }

  /**
   * Promote a project-scoped memory to global scope. Used by the `store()`
   * dedup path once a `user_preference`/`task_pattern` memory has been
   * reinforced by enough distinct projects. A direct SQL UPDATE because
   * {@link UpdatePatch} intentionally cannot change `scope`/`project_id`.
   */
  private promoteToGlobal(id: string): void {
    const db = this.requireDb();
    db.prepare(
      "UPDATE memories SET scope = 'global', project_id = NULL, updated_at = ? WHERE id = ?",
    ).run(new Date().toISOString(), id);
    console.log(
      `[realmemory] Promoted memory ${id} to global scope after cross-project reinforcement`,
    );
  }

  /**
   * Fetch a single active memory by ID. When `includeRelationships` is true
   * (default), the returned object carries one-hop outgoing and incoming
   * relationship edges. Throws {@link MemoryNotFoundError} if the ID does not
   * exist or has been archived.
   */
  async get(id: string, includeRelationships = true): Promise<MemoryWithRelations> {
    const db = this.requireDb();

    // 1. Fetch the memory (only active).
    const row = db
      .prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'")
      .get(id) as MemoryRow | undefined;
    if (!row) {
      throw new MemoryNotFoundError(id);
    }

    const memory = rowToMemory(row);

    // 4. Relationships.
    const relationships: RelationshipEdge[] = [];
    if (includeRelationships) {
      // Outgoing edges: this memory is the source.
      const outRows = db
        .prepare(
          `SELECT
             r.id AS rel_id, r.source_id AS rel_source, r.target_id AS rel_target,
             r.type AS rel_type, r.created_at AS rel_created,
             m.id, m.content, m.type, m.scope, m.tags, m.weight, m.confidence,
             m.created_at, m.updated_at, m.access_count, m.reinforcement_count,
             m.metadata, m.embedding, m.status, m.project_id
           FROM relationships r
           JOIN memories m ON m.id = r.target_id
           WHERE r.source_id = ?`,
        )
        .all(id) as unknown as JoinRow[];
      for (const r of outRows) {
        relationships.push(joinRowToEdge(r, id));
      }
      // Incoming edges: this memory is the target.
      const inRows = db
        .prepare(
          `SELECT
             r.id AS rel_id, r.source_id AS rel_source, r.target_id AS rel_target,
             r.type AS rel_type, r.created_at AS rel_created,
             m.id, m.content, m.type, m.scope, m.tags, m.weight, m.confidence,
             m.created_at, m.updated_at, m.access_count, m.reinforcement_count,
             m.metadata, m.embedding, m.status, m.project_id
           FROM relationships r
           JOIN memories m ON m.id = r.source_id
           WHERE r.target_id = ?`,
        )
        .all(id) as unknown as JoinRow[];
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
  async list(query: ListQuery): Promise<ListResult> {
    const db = this.requireDb();

    const where: string[] = ["status = 'active'"];
    const params: unknown[] = [];

    // Scope filter.
    this.addScope(where, params, query.scope);

    // Type filter.
    if (query.type) {
      where.push("type = ?");
      params.push(query.type);
    }

    // Tag filter (JSON contains).
    if (query.tag) {
      where.push("tags LIKE ?");
      params.push(`%"${query.tag.replace(/[%_]/g, (c) => "\\" + c)}"%`);
    }

    // Domain filter.
    if (query.domain) {
      where.push("domain = ?");
      params.push(query.domain);
    }

    // Category filter.
    if (query.category) {
      where.push("category = ?");
      params.push(query.category);
    }

    // minWeight filter.
    if (typeof query.minWeight === "number") {
      where.push("weight >= ?");
      params.push(query.minWeight);
    }

    const whereSql = where.join(" AND ");
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? 0;

    // Total count.
    const countRow = db
      .prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`)
      .get(...params) as { c: number } | undefined;
    const total = countRow?.c ?? 0;

    // Page.
    const rows = db
      .prepare(
        `SELECT * FROM memories WHERE ${whereSql} ORDER BY weight DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as unknown as MemoryRow[];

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
  async forget(id: string, hard = false): Promise<ForgetResult> {
    const db = this.requireDb();

    // 1. Check the memory exists.
    const row = db
      .prepare("SELECT id, status FROM memories WHERE id = ?")
      .get(id) as { id: string; status: string } | undefined;
    if (!row) {
      throw new MemoryNotFoundError(id);
    }

    // 2. Count relationships.
    const countRow = db
      .prepare(
        "SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?",
      )
      .get(id, id) as { c: number } | undefined;
    const relationshipsRemoved = countRow?.c ?? 0;

    // 5. Already archived + soft = no-op.
    if (row.status === "archived" && !hard) {
      return { id, archived: true, relationshipsRemoved: 0 };
    }

    if (hard) {
      // 3. Hard delete.
      db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id, id);
      db.prepare("DELETE FROM memories WHERE id = ?").run(id);
      return { id, archived: false, relationshipsRemoved };
    }

    // 4. Soft archive + cascade relationships (default true).
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      id,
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
  async archiveByType(type: MemoryType): Promise<number> {
    const db = this.requireDb();
    const now = new Date().toISOString();
    const info = db
      .prepare(
        "UPDATE memories SET status = 'archived', updated_at = ? WHERE type = ? AND status = 'active'",
      )
      .run(now, type);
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
  async recall(query: RecallQuery): Promise<RecallResult[]> {
    const db = this.requireDb();

    const limit = query.limit ?? this.config.maxRecallResults ?? 5;
    const threshold = query.threshold ?? this.config.recallThreshold ?? 0.3;
    const maxRelated = this.config.maxRelatedPerMemory ?? 3;
    const traverse = query.traverse ?? true;

    // Build the structured filter (scope, types, tags) shared by both paths.
    const { whereSql, params } = this.buildRecallFilter(query);

    // Empty DB fast path.
    const countRow = db
      .prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`)
      .get(...params) as { c: number } | undefined;
    if (query.trace) {
      query.trace.eligible = countRow?.c ?? 0;
      query.trace.threshold = threshold;
      query.trace.limit = limit;
      query.trace.mode = this.embeddingProvider ? "semantic" : "keyword";
      query.trace.candidates = [];
    }
    if ((countRow?.c ?? 0) === 0) return [];

    // ----- Path 1: semantic recall (embedding provider available) -----
    if (this.embeddingProvider) {
      return await this.recallSemantic(query, whereSql, params, limit, threshold, maxRelated, traverse);
    }

    // ----- Path 2: keyword-only recall (FTS5) -----
    return await this.recallKeyword(query, whereSql, params, limit, threshold, maxRelated, traverse);
  }

  /** Keep a query within its scope: this store's project, what applies everywhere, or both (the default). */
  private addScope(where: string[], params: unknown[], scope: MemoryScope | "all" = "all", prefix = ""): void {
    if (this.globalOnly) {
      // Not "has no project": a memory can be marked as a project's while
      // nobody knows which one, and that must not surface everywhere.
      where.push(scope === "project" ? "0" : `${prefix}scope = 'global'`);
    } else if (scope === "project") {
      where.push(`${prefix}project_id IS ?`);
      params.push(this.config.projectId ?? null);
    } else if (scope === "global") {
      where.push(`${prefix}project_id IS NULL`);
    } else if (!this.browsesAllProjects) {
      // The current project and global, not other projects.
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
  private buildRecallFilter(query: RecallQuery, prefix = ""): { whereSql: string; params: unknown[] } {
    const where: string[] = [`${prefix}status = 'active'`];
    const params: unknown[] = [];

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
  private async recallSemantic(
    query: RecallQuery,
    whereSql: string,
    params: unknown[],
    limit: number,
    threshold: number,
    maxRelated: number,
    traverse: boolean,
  ): Promise<RecallResult[]> {
    const db = this.requireDb();
    const provider = this.embeddingProvider!;
    const queryEmbedding = await provider.embed(query.query);

    // Fetch all memories matching the structured filters.
    const rows = db
      .prepare(`SELECT * FROM memories WHERE ${whereSql}`)
      .all(...params) as unknown as MemoryRow[];

    // Separately run FTS5 to discover keyword matches (for memories without
    // embeddings, and as a relevance signal boost).
    const keywordIds = await this.ftsMatchIds(query.query, whereSql, params);

    interface Scored {
      row: MemoryRow;
      relevance: number;
      matchedBy: "semantic" | "keyword";
    }
    const scored: Scored[] = [];

    for (const row of rows) {
      const embedding = embeddingFromBuffer(row.embedding as unknown as Uint8Array);
      if (embedding) {
        const sim = cosineSimilarity(queryEmbedding, embedding);
        if (sim < threshold) continue;
        scored.push({ row, relevance: sim, matchedBy: "semantic" });
      } else if (keywordIds.has(row.id)) {
        // No embedding yet (see embedMissing), but it shares words with the
        // question: the lowest relevance a match by meaning can have.
        const rel = 0.3;
        if (rel < threshold) continue;
        scored.push({ row, relevance: rel, matchedBy: "keyword" });
      }
    }

    const eligible = new Map(rows.map((r) => [r.id, r]));
    const ranked = this.withCorrections(scored, (id) => eligible.get(id));
    const rank = (c: Scored) => (query.rankBy === "relevance" ? c.relevance : recallScore(c.relevance, c.row.weight));
    ranked.sort((a, b) => rank(b) - rank(a));

    if (query.trace) {
      query.trace.candidates = ranked.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: recallScore(c.relevance, c.row.weight),
        matchedBy: c.matchedBy,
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
  private async recallKeyword(
    query: RecallQuery,
    _whereSql: string,
    _params: unknown[],
    limit: number,
    threshold: number,
    maxRelated: number,
    traverse: boolean,
  ): Promise<RecallResult[]> {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(query.query);
    if (ftsQuery === "") return [];

    // Rebuild the structured filter with the `m.` prefix to avoid ambiguity
    // between memories_fts.tags and memories.tags.
    const { whereSql: mWhereSql, params: mParams } = this.buildRecallFilter(query, "m.");

    // We need to join memories_fts with memories to apply the structured
    // filters AND get the bm25 score. FTS5's bm25() returns negative values
    // (more negative = better match), so we negate for "higher = better".
    const rows = db
      .prepare(
        `SELECT m.*, bm25(memories_fts) AS fts_score
         FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${mWhereSql}
         ORDER BY fts_score ASC
         LIMIT 100`,
      )
      .all(ftsQuery, ...mParams) as unknown as Array<MemoryRow & { fts_score: number }>;

    if (rows.length === 0) return [];

    // Normalize bm25 to a 0..1 relevance score (best match → 1.0).
    const rawScores = rows.map((r) => -r.fts_score);
    const maxRaw = Math.max(...rawScores, 1e-9);

    interface Scored {
      row: MemoryRow & { fts_score: number };
      relevance: number;
      matchedBy: "keyword";
    }
    const scored: Scored[] = [];
    for (let i = 0; i < rows.length; i++) {
      const relevance = rawScores[i] / maxRaw;
      if (relevance < threshold) continue;
      scored.push({ row: rows[i], relevance, matchedBy: "keyword" });
    }

    const byId = db.prepare(`SELECT m.* FROM memories m WHERE m.id = ? AND ${mWhereSql}`);
    const ranked = this.withCorrections(scored, (id) => byId.get(id, ...mParams) as MemoryRow | undefined);
    const rank = (c: { row: MemoryRow; relevance: number }) => (query.rankBy === "relevance" ? c.relevance : recallScore(c.relevance, c.row.weight));
    ranked.sort((a, b) => rank(b) - rank(a));

    if (query.trace) {
      query.trace.candidates = ranked.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: recallScore(c.relevance, c.row.weight),
        matchedBy: c.matchedBy,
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
  private withCorrections<T extends { row: MemoryRow; relevance: number; matchedBy: "semantic" | "keyword" }>(
    scored: T[],
    eligible: (id: string) => MemoryRow | undefined,
  ): Array<{ row: MemoryRow; relevance: number; matchedBy: T["matchedBy"] }> {
    const newer = this.requireDb().prepare(
      `SELECT r.source_id AS id FROM relationships r
       JOIN memories m ON m.id = r.source_id AND m.status = 'active'
       WHERE r.type = 'contradicts' AND r.target_id = ? ORDER BY r.created_at DESC LIMIT 1`,
    );
    const out = new Map<string, { row: MemoryRow; relevance: number; matchedBy: T["matchedBy"] }>();
    for (const c of scored) {
      let row = c.row;
      const seen = new Set([row.id]);
      for (;;) {
        const next = newer.get(row.id) as { id: string } | undefined;
        const found = next && !seen.has(next.id) ? eligible(next.id) : undefined;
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
  private async finalizeRecallResults(
    scored: Array<{ row: MemoryRow; relevance: number; matchedBy: "semantic" | "keyword" }>,
    _queryText: string,
    traverse: boolean,
    maxRelated: number,
  ): Promise<RecallResult[]> {
    const db = this.requireDb();
    const now = new Date().toISOString();
    const bumpStmt = db.prepare(
      "UPDATE memories SET access_count = access_count + 1, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?",
    );

    const results: RecallResult[] = [];
    const resultIds = new Set<string>();

    for (const { row, relevance, matchedBy } of scored) {
      // Recompute weight with the bumped access_count (relevance factor = 1.0
      // to preserve the stored "intrinsic" weight semantics).
      const newWeight = computeWeight(
        {
          createdAt: now, // being recalled is a use: the age restarts
          accessCount: row.access_count + 1,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence,
        },
        1.0,
        { decayHalfLifeDays: this.decayHalfLifeDays },
      );
      bumpStmt.run(newWeight, now, now, row.id);

      const memory = rowToMemory({ ...row, access_count: row.access_count + 1, weight: newWeight, last_used_at: now });
      resultIds.add(memory.id);
      results.push({
        memory,
        score: recallScore(relevance, row.weight),
        matchedBy,
        related: [],
      });
    }

    // Relationship traversal (one-hop, both directions).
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
  private fetchRelatedMemories(memoryId: string, maxRelated: number, exclude: Set<string>): Memory[] {
    const db = this.requireDb();
    // Outside a project a link must not pull in a project's memory either.
    const everywhere = this.globalOnly ? " AND m.scope = 'global'" : "";
    const outRows = db
      .prepare(
        `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.target_id AND m.status = 'active'${everywhere}
         WHERE r.source_id = ?`,
      )
      .all(memoryId) as unknown as MemoryRow[];
    const inRows = db
      .prepare(
        `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.source_id AND m.status = 'active'${everywhere}
         WHERE r.target_id = ?`,
      )
      .all(memoryId) as unknown as MemoryRow[];

    const seen = new Set<string>();
    const related: Memory[] = [];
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
  private async ftsMatchIds(queryText: string, whereSql: string, params: unknown[]): Promise<Set<string>> {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(queryText);
    if (ftsQuery === "") return new Set();
    const rows = db
      .prepare(
        `SELECT m.id FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${whereSql}`,
      )
      .all(ftsQuery, ...params) as Array<{ id: string }>;
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Structured search with filters (scope, types, tags, minWeight, date
   * range), sorting (weight/created/updated/confidence), and pagination.
   * Unlike {@link recall}, search does not embed the query or traverse
   * relationships — it is a deterministic filtered query.
   */
  async search(query: SearchQuery): Promise<SearchResult> {
    const db = this.requireDb();

    const where: string[] = [query.includeArchived ? "1 = 1" : "status = 'active'"];
    const params: unknown[] = [];

    // Scope filter.
    this.addScope(where, params, query.scope);

    // Types filter (multiple).
    if (query.types && query.types.length > 0) {
      const placeholders = query.types.map(() => "?").join(", ");
      where.push(`type IN (${placeholders})`);
      params.push(...query.types);
    }

    // Tags filter (OR semantics — match any of the provided tags).
    if (query.tags && query.tags.length > 0) {
      const tagClauses = query.tags.map(() => "tags LIKE ?");
      where.push(`(${tagClauses.join(" OR ")})`);
      for (const tag of query.tags) {
        params.push(`%"${tag.replace(/[%_\\]/g, (c) => "\\" + c)}"%`);
      }
    }

    // Domain filter.
    if (query.domain) {
      where.push("domain = ?");
      params.push(query.domain);
    }

    // Category filter.
    if (query.category) {
      where.push("category = ?");
      params.push(query.category);
    }

    // minWeight filter.
    if (typeof query.minWeight === "number") {
      where.push("weight >= ?");
      params.push(query.minWeight);
    }

    // createdAfter / createdBefore.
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

    // Sorting.
    const sortBy = query.sortBy ?? "weight";
    const sortOrder = query.sortOrder ?? "desc";
    const sortColumn =
      sortBy === "created"
        ? "created_at"
        : sortBy === "updated"
          ? "updated_at"
          : sortBy === "confidence"
            ? "confidence"
            : "weight";
    const sortDir = sortOrder === "asc" ? "ASC" : "DESC";

    // Total count.
    const countRow = db
      .prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`)
      .get(...params) as { c: number } | undefined;
    const total = countRow?.c ?? 0;

    // Page.
    const rows = db
      .prepare(
        `SELECT * FROM memories WHERE ${whereSql} ORDER BY ${query.includeArchived ? "status = 'active' DESC, " : ""}${sortColumn} ${sortDir} LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as unknown as MemoryRow[];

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
  async relate(
    sourceId: string,
    targetId: string,
    type: RelationshipType,
  ): Promise<Relationship> {
    const db = this.requireDb();

    // 1. Validate source exists and is active.
    const sourceRow = db
      .prepare("SELECT id FROM memories WHERE id = ? AND status = 'active'")
      .get(sourceId) as { id: string } | undefined;
    if (!sourceRow) {
      throw new MemoryNotFoundError(sourceId);
    }

    // 2. Validate target exists and is active.
    const targetRow = db
      .prepare("SELECT id FROM memories WHERE id = ? AND status = 'active'")
      .get(targetId) as { id: string } | undefined;
    if (!targetRow) {
      throw new MemoryNotFoundError(targetId);
    }

    // 3. Reject self-relationships.
    if (sourceId === targetId) {
      throw new SelfRelationshipError(sourceId);
    }

    // 4. Reject duplicates (same source, target, type).
    const existing = db
      .prepare(
        "SELECT id FROM relationships WHERE source_id = ? AND target_id = ? AND type = ?",
      )
      .get(sourceId, targetId, type) as { id: string } | undefined;
    if (existing) {
      throw new DuplicateRelationshipError(sourceId, targetId, type);
    }

    // 5. Insert the relationship edge.
    const relId = generateUlid();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO relationships (id, source_id, target_id, type, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(relId, sourceId, targetId, type, now);

    // 6. Apply confidence side effects based on relationship type.
    if (type === "reinforces") {
      // Boost the SOURCE memory's confidence (diminishing returns) + bump
      // reinforcement_count, then recompute its weight.
      const src = db
        .prepare(
          "SELECT access_count, reinforcement_count, confidence FROM memories WHERE id = ?",
        )
        .get(sourceId) as {
          access_count: number;
          reinforcement_count: number;
          confidence: number;
        };
      const newConfidence = src.confidence + 0.1 * (1 - src.confidence);
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newReinforcementCount = src.reinforcement_count + 1;
      const newWeight = computeWeight(
        {
          createdAt: now,
          accessCount: src.access_count,
          reinforcementCount: newReinforcementCount,
          confidence: clampedConfidence,
        },
        1.0,
        { decayHalfLifeDays: this.decayHalfLifeDays },
      );
      db.prepare(
        "UPDATE memories SET reinforcement_count = ?, confidence = ?, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?",
      ).run(newReinforcementCount, clampedConfidence, newWeight, now, now, sourceId);
    } else if (type === "contradicts") {
      // Decay the TARGET memory's confidence by 10% of its current value, then
      // recompute its weight. The SOURCE is unaffected.
      const tgt = db
        .prepare(
          "SELECT created_at, last_used_at, access_count, reinforcement_count, confidence FROM memories WHERE id = ?",
        )
        .get(targetId) as {
          created_at: string;
          last_used_at: string | null;
          access_count: number;
          reinforcement_count: number;
          confidence: number;
        };
      const newConfidence = tgt.confidence - 0.1 * tgt.confidence;
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newWeight = computeWeight(
        {
          createdAt: tgt.last_used_at ?? tgt.created_at,
          accessCount: tgt.access_count,
          reinforcementCount: tgt.reinforcement_count,
          confidence: clampedConfidence,
        },
        1.0,
        { decayHalfLifeDays: this.decayHalfLifeDays },
      );
      db.prepare(
        "UPDATE memories SET confidence = ?, weight = ?, updated_at = ? WHERE id = ?",
      ).run(clampedConfidence, newWeight, now, targetId);
    }
    // "extends", "exception_to", "derived_from" — no confidence side effects.

    // 7. Return the Relationship object.
    return {
      id: relId,
      sourceId,
      targetId,
      type,
      createdAt: now,
    };
  }

  /**
   * Automatically create relationship edges from a memory to its semantically
   * similar peers. Capped at maxRelatedPerMemory per call. Idempotent (catches
   * DuplicateRelationshipError). Excludes the source memory (INV-007).
   * Returns the number of edges created.
   */
  async maybeRelate(
    memoryId: string,
    content: string,
    type: MemoryType,
  ): Promise<number> {
    const maxEdges = this.config.maxRelatedPerMemory ?? 3;
    let edgesCreated = 0;
    try {
      // Recall candidates matching the content, excluding the source memory.
      const results = await this.recall({
        query: content,
        scope: "all",
        limit: maxEdges + 1, // +1 in case the source is in results (we exclude it)
        threshold: this.config.recallThreshold ?? 0.3,
        traverse: false,
      });
      for (const result of results) {
        if (edgesCreated >= maxEdges) break;
        const candidate = result.memory;
        // Exclude self (INV-007).
        if (candidate.id === memoryId) continue;
        // Exclude archived memories.
        if (candidate.status === "archived") continue;
        // Determine edge type.
        let edgeType: RelationshipType = "extends";
        if (type === "lesson_learned" && (candidate.type === "user_preference" || candidate.type === "task_pattern")) {
          edgeType = "derived_from";
        } else if (type === candidate.type) {
          edgeType = "reinforces";
        }
        try {
          await this.relate(memoryId, candidate.id, edgeType);
          edgesCreated++;
        } catch (error) {
          // DuplicateRelationshipError (INV-008 idempotent) or MemoryNotFoundError — skip.
          if (error instanceof DuplicateRelationshipError || error instanceof MemoryNotFoundError) {
            continue;
          }
          throw error;
        }
      }
    } catch {
      // maybeRelate must never break the caller (INV-017).
    }
    return edgesCreated;
  }

  /**
   * Scan active memories for near-duplicate pairs and merge them (reinforce the
   * higher-weight one, archive the lower-weight one). Bounded scan: at most
   * 1000 most-recently-touched active memories. Returns the count of merges.
   * Fire-safe — errors are caught and logged, never thrown (INV-017).
   */
  async dedupPass(): Promise<number> {
    if (!this.db) return 0;
    let merges = 0;
    try {
      // Bounded scan: 1000 most-recently-touched active memories.
      const rows = this.db
        .prepare(
          "SELECT id, content, type, weight, tags, project_id FROM memories WHERE status = 'active' ORDER BY updated_at DESC LIMIT 1000",
        )
        .all() as Array<{ id: string; content: string; type: string; weight: number; tags: string; project_id: string | null }>;
      // Find near-duplicate pairs by comparing content (normalized) + type.
      // Group by type first to reduce comparisons.
      const byType = new Map<string, Array<{ id: string; content: string; weight: number }>>();
      // Group by type AND project, so two projects' memories are never merged.
      for (const row of rows) {
        const key = `${row.type}\u0000${row.project_id ?? ""}`;
        if (!byType.has(key)) byType.set(key, []);
        byType.get(key)!.push({ id: row.id, content: row.content, weight: row.weight });
      }
      const merged = new Set<string>(); // IDs already merged (archived).
      for (const [, group] of byType) {
        for (let i = 0; i < group.length; i++) {
          if (merged.has(group[i].id)) continue;
          for (let j = i + 1; j < group.length; j++) {
            if (merged.has(group[j].id)) continue;
            // Check if this pair is a near-duplicate (normalized content match).
            const [first, second] = group[i].weight >= group[j].weight ? [group[i], group[j]] : [group[j], group[i]];
            const firstHasAll = containsStatement(first.content, second.content);
            if (firstHasAll || containsStatement(second.content, first.content)) {
              // Merge: keep the one that says everything (the higher-weight
              // one when they say the same), archive the other.
              const higher = firstHasAll ? first : second;
              const lower = firstHasAll ? second : first;
              try {
                // Reinforce the higher (increment reinforcement_count + recompute weight).
                this.db
                  .prepare("UPDATE memories SET reinforcement_count = reinforcement_count + 1, updated_at = ? WHERE id = ?")
                  .run(new Date().toISOString(), higher.id);
                // Archive the lower.
                this.db
                  .prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?")
                  .run(new Date().toISOString(), lower.id);
                // The session that said it too is evidence, so it moves along.
                this.db
                  .prepare(
                    `INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at)
                     SELECT ?, 'reinforce', 'Another memory said the same', 'system', json_object('mergedFrom', id, 'session', json_extract(source, '$.session'), 'call', json_extract(source, '$.call'), 'conversation', json_extract(source, '$.conversation')), ?
                     FROM (SELECT id, CASE WHEN json_valid(source) THEN source ELSE '{}' END AS source FROM memories) WHERE id = ?`,
                  )
                  .run(higher.id, new Date().toISOString(), lower.id);
                merged.add(lower.id);
                merges++;
              } catch {
                // Skip this pair on error.
              }
              if (merged.has(group[i].id)) break; // Move to the next i.
            }
          }
        }
      }
    } catch {
      // dedupPass must never break the caller.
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
  async getConsolidationCandidates(): Promise<ConsolidationCandidate[]> {
    if (!this.db) return [];
    try {
      // Fetch active episodic memories, bounded to 1000.
      const rows = this.db
        .prepare(
          "SELECT id, content, type, scope, weight, confidence, tags, domain, embedding, updated_at " +
            "FROM memories WHERE status = 'active' AND type IN ('lesson_learned', 'contextual_note') AND category IS NOT 'learned' " +
            "ORDER BY updated_at DESC LIMIT 1000",
        )
        .all() as Array<{
          id: string;
          content: string;
          type: string;
          scope: string;
          weight: number;
          confidence: number;
          tags: string;
          domain: string | null;
          embedding: Uint8Array | null;
        }>;

      // Filter out memories that already have a derived_from edge to a task_pattern.
      const consolidated = new Set<string>();
      const consolidateStmt = this.db.prepare(
        "SELECT r.source_id FROM relationships r " +
          "JOIN memories m ON m.id = r.target_id " +
          "WHERE r.type = 'derived_from' AND m.type = 'task_pattern' AND r.source_id = ? " +
          "LIMIT 1",
      );
      for (const row of rows) {
        const existing = consolidateStmt.get(row.id) as
          | { source_id: string }
          | undefined;
        if (existing) consolidated.add(row.id);
      }

      return rows
        .filter((r) => !consolidated.has(r.id))
        .map((r) => ({
          id: r.id,
          content: r.content,
          type: r.type,
          scope: r.scope,
          weight: r.weight,
          confidence: r.confidence,
          tags: JSON.parse(r.tags) as string[],
          domain: r.domain,
          embedding: embeddingFromBuffer(r.embedding),
        }));
    } catch {
      // Fire-safe — never break the caller.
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
  async update(id: string, patch: UpdatePatch): Promise<Memory> {
    const db = this.requireDb();

    // 1. Load the existing active memory.
    const row = db
      .prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'")
      .get(id) as MemoryRow | undefined;
    if (!row) {
      throw new MemoryNotFoundError(id);
    }

    // 2. Validate confidence if provided.
    if (
      typeof patch.confidence === "number" &&
      (Number.isNaN(patch.confidence) ||
        patch.confidence < 0 ||
        patch.confidence > 1)
    ) {
      throw new InvalidConfidenceError(patch.confidence);
    }

    // 3. Build the set clauses.
    const sets: string[] = [];
    const params: unknown[] = [];

    // content (scrubbed).
    if (typeof patch.content === "string") {
      const content = scrubSecrets(patch.content);
      sets.push("content = ?");
      params.push(content);
    }

    // confidence (explicit patch value; may be overridden by reinforce below).
    let newConfidence: number | undefined;
    if (typeof patch.confidence === "number") {
      newConfidence = patch.confidence;
    }

    // tags (replace, not merge).
    if (Array.isArray(patch.tags)) {
      sets.push("tags = ?");
      params.push(JSON.stringify(patch.tags));
    }

    // metadata (merge with existing).
    if (patch.metadata && typeof patch.metadata === "object") {
      let existingMetadata: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(row.metadata) as unknown;
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          existingMetadata = parsed as Record<string, unknown>;
        }
      } catch {
        existingMetadata = {};
      }
      const mergedMetadata: Record<string, unknown> = {
        ...existingMetadata,
        ...patch.metadata,
      };
      sets.push("metadata = ?");
      params.push(JSON.stringify(mergedMetadata));
    }

    // domain (direct replacement).
    if (typeof patch.domain === "string") {
      sets.push("domain = ?");
      params.push(patch.domain);
    }

    // category (direct replacement).
    if (typeof patch.category === "string") {
      sets.push("category = ?");
      params.push(patch.category);
    }

    // source (merge with existing, like metadata).
    if (patch.source && typeof patch.source === "object") {
      const existingSource = parseSourceJson(row.source);
      const mergedSource = { ...existingSource, ...patch.source };
      sets.push("source = ?");
      params.push(JSON.stringify(mergedSource));
    }

    // 4. Reinforce: bump reinforcement_count + boost confidence (diminishing returns).
    let reinforcementIncrement = 0;
    if (patch.reinforce === true) {
      reinforcementIncrement = 1;
      const base = typeof newConfidence === "number" ? newConfidence : row.confidence;
      newConfidence = base + 0.1 * (1 - base);
      // Clamp to [0, 1] to guard against floating-point drift at the extremes.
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

    // 4b. Recompute weight when reinforcing (or when confidence changed).
    //     A reinforcement is a use, so the memory's age restarts.
    const now = new Date().toISOString();
    if (reinforcementIncrement > 0) {
      sets.push("last_used_at = ?");
      params.push(now);
    }
    if (patch.reinforce === true || typeof newConfidence === "number") {
      const projectedMemory = {
        createdAt: reinforcementIncrement > 0 ? now : row.last_used_at ?? row.created_at,
        accessCount: row.access_count,
        reinforcementCount: row.reinforcement_count + reinforcementIncrement,
        confidence: typeof newConfidence === "number" ? newConfidence : row.confidence,
      };
      const newWeight = computeWeight(projectedMemory, 1.0, {
        decayHalfLifeDays: this.decayHalfLifeDays,
      });
      sets.push("weight = ?");
      params.push(newWeight);
    }

    // 5. Always update updated_at.
    sets.push("updated_at = ?");
    params.push(now);

    // 6. Execute the UPDATE.
    params.push(id);
    db.prepare(`UPDATE memories SET ${sets.join(", ")} WHERE id = ?`).run(...params);

    // 7. Re-read and return.
    const updated = db
      .prepare("SELECT * FROM memories WHERE id = ?")
      .get(id) as MemoryRow | undefined;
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
  nearest(ids: string[], limit: number, except: string[] = []): Memory[] {
    if (ids.length === 0) return [];
    const db = this.requireDb();
    const where = ["m.status = 'active'"];
    const params: unknown[] = [];
    this.addScope(where, params, "all", "m.");
    const readable = where.join(" AND ");
    const from = db.prepare(`SELECT content, embedding FROM memories WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as Array<Pick<MemoryRow, "content" | "embedding">>;
    const vectors = from.map((r) => embeddingFromBuffer(r.embedding as unknown as Uint8Array)).filter((v) => v !== null);
    const rows = db.prepare(`SELECT m.* FROM memories m WHERE ${readable}`).all(...params) as unknown as MemoryRow[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    let close: Array<{ row: MemoryRow; relevance: number; matchedBy: "semantic" | "keyword" }>;
    if (vectors.length > 0) {
      close = rows.flatMap((row) => {
        const own = embeddingFromBuffer(row.embedding as unknown as Uint8Array);
        return own ? [{ row, relevance: Math.max(...vectors.map((v) => cosineSimilarity(v, own))), matchedBy: "semantic" as const }] : [];
      });
    } else {
      const words = buildFtsQuery(from.map((r) => r.content).join(" "));
      const found = words === "" ? [] : (db
        .prepare(`SELECT m.id, bm25(memories_fts) AS score FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND ${readable}`)
        .all(words, ...params) as Array<{ id: string; score: number }>);
      close = found.map((f) => ({ row: byId.get(f.id)!, relevance: -f.score, matchedBy: "keyword" as const }));
    }
    const skip = new Set([...ids, ...except]);
    return this.withCorrections(close, (id) => byId.get(id))
      .filter((c) => !skip.has(c.row.id))
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, limit)
      .map((c) => rowToMemory(c.row));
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
  async embedMissing(): Promise<number> {
    const db = this.requireDb();
    const missing = "status = 'active' AND (embedding IS NULL OR length(embedding) = 0)";
    const rows = db.prepare(`SELECT id, content FROM memories WHERE ${missing}`).all() as Array<{ id: string; content: string }>;
    if (rows.length === 0) return 0;
    this.embeddingProvider ??= await createEmbeddingProvider(this.config);
    if (!this.embeddingProvider) return 0;
    let done = 0;
    let failedInARow = 0;
    let problem: string | null = null;
    for (const row of rows) {
      let vec: Float32Array;
      try {
        vec = await this.embeddingProvider.embed(row.content);
      } catch (err) {
        problem = err instanceof Error ? err.message : String(err);
        if (++failedInARow === 3) break;
        continue;
      }
      failedInARow = 0;
      // The text may have changed, or another process may have been faster.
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
  async getMeta(key: string): Promise<string | null> {
    const db = this.requireDb();
    const row = db
      .prepare("SELECT value FROM meta WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row ? (row.value as string) : null;
  }

  /**
   * Write a key to the durable `meta` key-value table, replacing any existing
   * value for the same key.
   */
  async setMeta(key: string, value: string): Promise<void> {
    const db = this.requireDb();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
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
  async decay(): Promise<void> {
    const db = this.requireDb();

    const rows = db
      .prepare(
        `SELECT id, created_at, last_used_at, access_count, reinforcement_count, confidence
         FROM memories WHERE status = 'active'`,
      )
      .all() as Array<{
        id: string;
        created_at: string;
        last_used_at: string | null;
        access_count: number;
        reinforcement_count: number;
        confidence: number;
      }>;

    const asked = this.askedFor();
    const now = new Date().toISOString();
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
          confidence: row.confidence,
        },
        1.0,
        { decayHalfLifeDays: decayDays },
      );
      if (weight < archiveThreshold && !ageless) {
        const unusedDays = Math.floor((Date.parse(now) - Date.parse(row.last_used_at ?? row.created_at)) / 86_400_000);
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
  askedFor(): Set<string> {
    const rows = this.requireDb()
      .prepare(
        `WITH RECURSIVE asked(id) AS (
           SELECT id FROM memories WHERE type = 'user_preference'
           UNION
           SELECT r.source_id FROM relationships r JOIN asked ON r.target_id = asked.id WHERE r.type = 'contradicts'
         ) SELECT id FROM asked`,
      )
      .all() as Array<{ id: string }>;
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Record that memories were put to use without a recall (for example, listed
   * as rules in force), so their age restarts. Counts and weights are left
   * alone; the next {@link decay} pass picks the new age up.
   */
  markUsed(ids: string[]): void {
    const stmt = this.requireDb().prepare("UPDATE memories SET last_used_at = ? WHERE id = ?");
    const now = new Date().toISOString();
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
  async maybeDecay(lastRunKey: string, intervalHours: number): Promise<boolean> {
    const now = Date.now();
    const lastRunRaw = await this.getMeta(lastRunKey);
    if (lastRunRaw !== null) {
      const lastRun = new Date(lastRunRaw).getTime();
      if (
        !Number.isNaN(lastRun) &&
        now - lastRun < intervalHours * 60 * 60 * 1000
      ) {
        // Still within the interval — skip.
        return false;
      }
    }

    // Interval elapsed (or never run) — decay now and record the timestamp.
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
  async recordMetric(
    name: string,
    value: number,
    sessionId?: string,
  ): Promise<void> {
    if (!this.db) return;
    try {
      const id = generateUlid();
      const recordedAt = new Date().toISOString();
      this.db
        .prepare(
          "INSERT INTO metrics (id, metric_name, metric_value, session_id, recorded_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run(id, name, value, sessionId ?? null, recordedAt);
    } catch {
      // Metrics must never break the caller.
    }
  }

  /**
   * Aggregate summary of recorded metrics. Returns per-metric_name aggregates:
   * count, sum, avg, latest, latest_at. Optionally filtered by name and/or
   * since (ISO timestamp).
   */
  async getMetricSummary(
    name?: string,
    since?: string,
  ): Promise<
    Array<{
      metric_name: string;
      count: number;
      sum: number;
      avg: number;
      latest: number;
      latest_at: string;
    }>
  > {
    if (!this.db) return [];
    let sql =
      "SELECT metric_name, COUNT(*) as count, SUM(metric_value) as sum, AVG(metric_value) as avg, MAX(metric_value) as latest FROM metrics";
    const conditions: string[] = [];
    const params: unknown[] = [];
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
    const rows = this.db.prepare(sql).all(...params) as Array<{
      metric_name: string;
      count: number;
      sum: number;
      avg: number;
      latest: number;
    }>;
    // Get latest_at per metric_name (the recorded_at of the latest row).
    return rows.map((row) => {
      const latestRow = this.db!
        .prepare(
          "SELECT recorded_at FROM metrics WHERE metric_name = ? ORDER BY recorded_at DESC LIMIT 1",
        )
        .get(row.metric_name) as { recorded_at: string } | undefined;
      return {
        metric_name: row.metric_name,
        count: row.count,
        sum: row.sum,
        avg: row.avg,
        latest: row.latest,
        latest_at: latestRow?.recorded_at ?? "",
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
  async getLatestMetricRow(
    prefix: string,
  ): Promise<{
    metric_name: string;
    metric_value: number;
    session_id: string | null;
    recorded_at: string;
  } | null> {
    if (!this.db) return null;
    const row = this.db
      .prepare(
        "SELECT metric_name, metric_value, session_id, recorded_at FROM metrics " +
          "WHERE metric_name LIKE ? ORDER BY recorded_at DESC LIMIT 1",
      )
      .get(`${prefix}%`) as
      | {
          metric_name: string;
          metric_value: number;
          session_id: string | null;
          recorded_at: string;
        }
      | undefined;
    return row ?? null;
  }

  /**
   * Count active memories in the store. Additive — used by the doctor report
   * to determine if sessions have run (memories present = sessions happened).
   * (Synthetic-brain Phase 0.)
   */
  async count(): Promise<number> {
    if (!this.db) return 0;
    const row = this.db
      .prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'")
      .get() as { c: number };
    return row.c;
  }

  /**
   * Return recent metrics rows whose metric_name matches the given prefix
   * (LIKE 'prefix%'), ordered by recorded_at desc, limited to `limit` rows.
   * Used by the memory_why MCP tool to surface recent reflex actions.
   * (Synthetic-brain Phase 7.)
   */
  async getRecentMetricsByPrefix(
    prefix: string,
    limit = 20,
  ): Promise<
    Array<{
      metric_name: string;
      metric_value: number;
      session_id: string | null;
      recorded_at: string;
    }>
  > {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        "SELECT metric_name, metric_value, session_id, recorded_at FROM metrics " +
          "WHERE metric_name LIKE ? ORDER BY recorded_at DESC LIMIT ?",
      )
      .all(`${prefix}%`, limit) as Array<{
      metric_name: string;
      metric_value: number;
      session_id: string | null;
      recorded_at: string;
    }>;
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
  async insertBrainEvents(
    events: Array<{
      kind: string;
      payload: Record<string, unknown>;
      emittedAt: string;
      sessionId?: string;
    }>,
  ): Promise<number> {
    if (!this.db || events.length === 0) return 0;
    try {
      const stmt = this.db.prepare(
        "INSERT INTO brain_events (session_id, kind, payload, recorded_at) VALUES (?, ?, ?, ?)",
      );
      let inserted = 0;
      for (const e of events) {
        stmt.run(
          e.sessionId ?? null,
          e.kind,
          JSON.stringify(e.payload),
          e.emittedAt,
        );
        inserted++;
      }
      return inserted;
    } catch {
      // Brain events are telemetry — a write failure must never break the
      // deliberative path (INV-017 spirit). Caller re-buffers on failure.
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
  async capBrainEvents(retention: number): Promise<number> {
    if (!this.db || retention <= 0) return 0;
    try {
      const maxRow = this.db
        .prepare("SELECT MAX(seq) as m FROM brain_events")
        .get() as { m: number | null };
      const maxSeq = maxRow?.m ?? 0;
      if (maxSeq <= retention) return 0;
      const cutoff = maxSeq - retention;
      const info = this.db
        .prepare("DELETE FROM brain_events WHERE seq < ?")
        .run(cutoff);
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
  async getBrainEvents(
    afterSeq: number,
    limit = 100,
  ): Promise<
    Array<{
      seq: number;
      session_id: string | null;
      kind: string;
      payload: string;
      recorded_at: string;
    }>
  > {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        "SELECT seq, session_id, kind, payload, recorded_at FROM brain_events " +
          "WHERE seq > ? ORDER BY seq ASC LIMIT ?",
      )
      .all(afterSeq, limit) as Array<{
      seq: number;
      session_id: string | null;
      kind: string;
      payload: string;
      recorded_at: string;
    }>;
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
  async getBrainStateSnapshot(): Promise<{
    lastEventAt: string | null;
    liveVsStale: "live" | "stale" | "idle" | "empty";
    reflexRuleCount: number;
    lastArousal: number | null;
    lastWmAssembled: Record<string, unknown> | null;
    eventCount: number;
  }> {
    if (!this.db) {
      return {
        lastEventAt: null,
        liveVsStale: "empty",
        reflexRuleCount: 0,
        lastArousal: null,
        lastWmAssembled: null,
        eventCount: 0,
      };
    }
    const lastRow = this.db
      .prepare(
        "SELECT recorded_at FROM brain_events ORDER BY seq DESC LIMIT 1",
      )
      .get() as { recorded_at: string } | undefined;
    const countRow = this.db
      .prepare("SELECT COUNT(*) as c FROM brain_events")
      .get() as { c: number };
    const eventCount = countRow?.c ?? 0;
    let liveVsStale: "live" | "stale" | "idle" | "empty" = "empty";
    let lastEventAt: string | null = null;
    if (lastRow?.recorded_at) {
      lastEventAt = lastRow.recorded_at;
      const ms = Date.now() - Date.parse(lastRow.recorded_at);
      if (!Number.isNaN(ms)) {
        if (ms < 30_000) liveVsStale = "live";
        else if (ms > 5 * 60_000) liveVsStale = "stale";
        else liveVsStale = "idle";
      }
    }
    // Reflex rule count: active lesson_learned above the reflex weight floor.
    const ruleRow = this.db
      .prepare(
        "SELECT COUNT(*) as c FROM memories WHERE status = 'active' AND type = 'lesson_learned' AND weight >= 0.3",
      )
      .get() as { c: number };
    // Last arousal.change payload.arousal.
    let lastArousal: number | null = null;
    const arousalRow = this.db
      .prepare(
        "SELECT payload FROM brain_events WHERE kind = 'arousal.change' ORDER BY seq DESC LIMIT 1",
      )
      .get() as { payload: string } | undefined;
    if (arousalRow?.payload) {
      try {
        const p = JSON.parse(arousalRow.payload) as { arousal?: number };
        if (typeof p.arousal === "number") lastArousal = p.arousal;
      } catch {
        // ignore malformed payload
      }
    }
    // Last wm.assembled payload.
    let lastWmAssembled: Record<string, unknown> | null = null;
    const wmRow = this.db
      .prepare(
        "SELECT payload FROM brain_events WHERE kind = 'wm.assembled' ORDER BY seq DESC LIMIT 1",
      )
      .get() as { payload: string } | undefined;
    if (wmRow?.payload) {
      try {
        lastWmAssembled = JSON.parse(wmRow.payload) as Record<string, unknown>;
      } catch {
        // ignore malformed payload
      }
    }
    return {
      lastEventAt,
      liveVsStale,
      reflexRuleCount: ruleRow?.c ?? 0,
      lastArousal,
      lastWmAssembled,
      eventCount,
    };
  }

  /**
   * Bloat ratio: fraction of active memories with weight below
   * archiveThreshold. 0.0 on an empty store.
   */
  async getBloatRatio(): Promise<number> {
    if (!this.db) return 0;
    const threshold = this.config.archiveThreshold ?? 0.05;
    const total = this.db
      .prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'")
      .get() as { c: number };
    if (total.c === 0) return 0;
    const bloat = this.db
      .prepare(
        "SELECT COUNT(*) as c FROM memories WHERE status = 'active' AND weight < ?",
      )
      .get(threshold) as { c: number };
    return bloat.c / total.c;
  }

  /**
   * Read-only aggregate statistics for the graph browser's sidebar readout:
   * total active memories, counts per type, counts per scope, and total
   * relationships. Does not mutate any row.
   */
  async getStats(): Promise<{
    totalMemories: number;
    byType: Record<string, number>;
    byScope: { project: number; global: number };
    totalRelationships: number;
  }> {
    const db = this.requireDb();
    const totalMemories = (
      db
        .prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'")
        .get() as { c: number }
    ).c;
    const typeRows = db
      .prepare(
        "SELECT type, COUNT(*) AS c FROM memories WHERE status = 'active' GROUP BY type",
      )
      .all() as Array<{ type: string; c: number }>;
    const byType: Record<string, number> = {};
    for (const r of typeRows) byType[r.type] = r.c;
    const projectCount = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id IS NOT NULL",
        )
        .get() as { c: number }
    ).c;
    const globalCount = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id IS NULL",
        )
        .get() as { c: number }
    ).c;
    const totalRelationships = (
      db.prepare("SELECT COUNT(*) AS c FROM relationships").get() as { c: number }
    ).c;
    return {
      totalMemories,
      byType,
      byScope: { project: projectCount, global: globalCount },
      totalRelationships,
    };
  }

  /**
   * Read-only full-text search returning memories ranked by bm25 relevance,
   * WITHOUT bumping `access_count` or recomputing weight (the key difference
   * from {@link recall}, which mutates). Used by the graph browser's text
   * filter so browsing does not distort the decay/recency signals. Returns an
   * empty array for a query with no usable tokens.
   */
  async searchText(query: string, limit?: number): Promise<Memory[]> {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(query);
    if (ftsQuery === "") return [];
    const cap = limit ?? 100;
    const rows = db
      .prepare(
        `SELECT m.* FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND m.status = 'active'
         ORDER BY bm25(memories_fts) ASC
         LIMIT ?`,
      )
      .all(ftsQuery, cap) as unknown as MemoryRow[];
    return rows.map(rowToMemory);
  }

  /**
   * Read-only bulk fetch of all relationships whose `source_id` OR `target_id`
   * is in the supplied `nodeIds` set. Used by the graph browser to draw edges
   * between the currently-visible nodes without N per-node `get()` calls. Does
   * not mutate any row. Returns an empty array for an empty input set.
   */
  async getRelationshipsForNodes(nodeIds: string[]): Promise<Relationship[]> {
    const db = this.requireDb();
    if (nodeIds.length === 0) return [];
    const placeholders = nodeIds.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT id, source_id, target_id, type, created_at FROM relationships
         WHERE source_id IN (${placeholders}) OR target_id IN (${placeholders})`,
      )
      .all(...nodeIds, ...nodeIds) as Array<{
      id: string;
      source_id: string;
      target_id: string;
      type: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      sourceId: r.source_id,
      targetId: r.target_id,
      type: r.type as RelationshipType,
      createdAt: r.created_at,
    }));
  }

  /**
   * A lightweight view of this store bound to another project. It shares the
   * open connection and the loaded embedding model (no second model load),
   * so a long-running service can serve many projects from one store.
   * Closing a view does nothing; close the parent instead.
   */
  forProject(projectId: string | null): MemoryStore {
    const db = this.requireDb();
    const view = new MemoryStore({ ...this.config, browseAllProjects: false, projectId: projectId ? resolveProjectAlias(db, projectId) : null });
    view.db = db;
    view.embeddingProvider = this.embeddingProvider;
    view.sharedView = true;
    return view;
  }

  /**
   * A view like {@link forProject} for work outside any project: it reads only
   * what applies everywhere (scope `global`).
   */
  forNoProject(): MemoryStore {
    const view = this.forProject(null);
    view.globalOnly = true;
    return view;
  }

  /** Close the database handle. Safe to call multiple times; no-op if already closed. */
  async close(): Promise<void> {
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
  connection(): DbConnection {
    return this.requireDb();
  }

  /** The project this store is bound to (null = global only). */
  get projectId(): string | null {
    return this.config.projectId ?? null;
  }

  /**
   * Change settings that are safe to change while running (for example the
   * processing model chosen in the app). Storage and embedding changes need a
   * restart and are ignored here.
   */
  patchConfig(patch: Pick<MemoryStoreConfig, "summaryProvider">): void {
    if ("summaryProvider" in patch) this.config.summaryProvider = patch.summaryProvider;
  }

  /** The resolved store configuration (read-only view). */
  get settings(): Readonly<MemoryStoreConfig> {
    return this.config;
  }

    private requireDb(): DbConnection {
    if (!this.db) {
      throw new MemoryStoreError("MemoryStore is not initialized. Call init() first.");
    }
    return this.db;
  }
}

/**
 * Resolve a project id through the `project_aliases` table (schema v7).
 * Returns the id unchanged when it is not an alias or the table is missing.
 */
export function resolveProjectAlias(db: DbConnection, projectId: string): string {
  try {
    const row = db.prepare("SELECT project_id FROM project_aliases WHERE alias = ?").get(projectId) as
      | { project_id: string }
      | undefined;
    return row?.project_id ?? projectId;
  } catch {
    return projectId;
  }
}
