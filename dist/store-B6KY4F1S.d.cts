import { MemoryStoreConfig, StoreInput, Memory, MemoryWithRelations, ListQuery, ListResult, ForgetResult, MemoryType, RecallQuery, RecallResult, SearchQuery, SearchResult, RelationshipType, Relationship, UpdatePatch } from './types.cjs';

/**
 * Unified database connection interface — the common shape returned by
 * `openDatabase()` regardless of whether the underlying driver is `bun:sqlite`
 * or `better-sqlite3`.
 */
interface Statement {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
    run(...params: unknown[]): {
        changes: number;
        lastInsertRowid: number;
    };
}
interface DbConnection {
    prepare(sql: string): Statement;
    exec(sql: string): void;
    close(): void;
}

/**
 * Synthetic-brain Phase 6: schema formation (episodic-to-semantic consolidation).
 *
 * When >= N episodic memories cluster above a similarity threshold, synthesize
 * one abstract rule (`task_pattern`), link it `derived_from` each episode, then
 * let the episodes decay normally. The store converges on rules whose count
 * tracks the number of distinct things true about the project, not the number
 * of events.
 *
 * Design doc: docs/architecture/synthetic-brain.md §4.6.
 * Deliberative path (ADR-010): detached, async, runs on compaction. Fire-safe
 * — errors are caught and never thrown (INV-017).
 */

/** A memory row with its embedding deserialized, for clustering. */
interface ConsolidationCandidate {
    id: string;
    content: string;
    type: string;
    scope: string;
    weight: number;
    confidence: number;
    tags: string[];
    domain: string | null;
    embedding: Float32Array | null;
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
declare class MemoryStore {
    private config;
    private db;
    private embeddingProvider;
    /** True for a project view made by {@link MemoryStore.forProject}: it shares the parent's connection and never closes it. */
    private sharedView;
    private globalOnly;
    constructor(config?: MemoryStoreConfig);
    private get decayHalfLifeDays();
    private get archiveThreshold();
    /**
     * True for the service's whole-brain store (no project, `browseAllProjects`
     * set): scope "all" then means every project, so the app's views and recall
     * traces see the whole brain. Agent sessions always use project views.
     */
    get browsesAllProjects(): boolean;
    private get crossProjectPromotionThreshold();
    /**
     * Open the database, run migrations, and initialize the embedding provider.
     * Must be called exactly once before any other method. A failure to load a
     * local ONNX model degrades gracefully to keyword-only recall rather than
     * throwing.
     */
    init(): Promise<void>;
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
    store(input: StoreInput): Promise<Memory>;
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
    private findDuplicate;
    /** The best match this project can already see, else the best match in another project. */
    private preferVisible;
    /**
     * Whether a near-duplicate memory should be promoted to global scope after a
     * cross-project reinforcement. Requires a promotable type
     * (`user_preference`/`task_pattern`), a project scope (never re-promotes an
     * already-global memory), and at least `crossProjectPromotionThreshold`
     * distinct projects contributing to the memory — the origin project plus
     * every project recorded in `reinforcingProjects`.
     */
    private shouldPromoteToGlobal;
    /**
     * Promote a project-scoped memory to global scope. Used by the `store()`
     * dedup path once a `user_preference`/`task_pattern` memory has been
     * reinforced by enough distinct projects. A direct SQL UPDATE because
     * {@link UpdatePatch} intentionally cannot change `scope`/`project_id`.
     */
    private promoteToGlobal;
    /**
     * Fetch a single active memory by ID. When `includeRelationships` is true
     * (default), the returned object carries one-hop outgoing and incoming
     * relationship edges. Throws {@link MemoryNotFoundError} if the ID does not
     * exist or has been archived.
     */
    get(id: string, includeRelationships?: boolean): Promise<MemoryWithRelations>;
    /**
     * Browse active memories with simple filters and pagination. Returns a page
     * with the total count, ordered by weight descending.
     */
    list(query: ListQuery): Promise<ListResult>;
    /**
     * Forget a memory. Soft-archive (default) sets `status = 'archived'` and
     * cascades the relationship deletion; a no-op if already archived. Hard
     * delete (`hard = true`) removes the row entirely. Returns the count of
     * relationships removed. Throws {@link MemoryNotFoundError} if the ID does
     * not exist.
     */
    forget(id: string, hard?: boolean): Promise<ForgetResult>;
    /**
     * Archive (soft-delete) every active memory of a given type. Used by
     * `--reset-self --identity` (Phase 10 Gate 1) to forget all self_model
     * dispositions without touching the rest of the store. Returns the count of
     * rows archived. Idempotent — already-archived rows are skipped. Does not
     * cascade relationships (self_model rows rarely have any); a follow-up pass
     * could, but the reset semantics are "forget the self," not "orphan-clean."
     */
    archiveByType(type: MemoryType): Promise<number>;
    /**
     * Recall memories relevant to a natural-language query. Uses semantic
     * (cosine-similarity) recall when an embedding provider is available, and
     * falls back to FTS5 keyword (bm25) recall otherwise. Results are ranked by
     * `recallScore` (relevance first, weight softly), a corrected memory gives
     * its place to its correction, `accessCount` is bumped and weight recomputed,
     * and one-hop related memories are attached when `traverse` is true (default). Applies scope/type/tag filters and a relevance threshold.
     */
    recall(query: RecallQuery): Promise<RecallResult[]>;
    /** Keep a query within its scope: this store's project, what applies everywhere, or both (the default). */
    private addScope;
    /**
     * Build the WHERE clause + params for the structured filters shared by
     * recall paths: status, scope, types, tags. Does NOT include the FTS MATCH.
     * `prefix` is applied to column names (e.g. "m.") to avoid ambiguity when
     * joining memories_fts and memories.
     */
    private buildRecallFilter;
    /**
     * Semantic recall: embed the query, score every matching memory by cosine
     * similarity, fall back to FTS5 keyword matching for memories without an
     * stored embedding.
     */
    private recallSemantic;
    /**
     * Keyword-only recall: FTS5 bm25 scoring with weight-weighted ranking.
     * Used when no embedding provider is configured (or failed to load).
     */
    private recallKeyword;
    /**
     * A memory that was corrected gives its place to its correction, so a question
     * that matches the old words gets the answer that holds now. `eligible` finds
     * the correction if the question may see it; otherwise the old one stays.
     */
    private withCorrections;
    /**
     * Shared post-processing: build RecallResult objects, bump access_count +
     * recompute weight, and optionally traverse one-hop relationships.
     */
    private finalizeRecallResults;
    /**
     * Fetch one-hop related memories (both outgoing + incoming edges) for a
     * given memory, excluding IDs already in the `exclude` set, capped at
     * `maxRelated`.
     */
    private fetchRelatedMemories;
    /**
     * Run an FTS5 MATCH against the query text and return the set of memory IDs
     * that match. Used as the keyword fallback signal in semantic recall.
     */
    private ftsMatchIds;
    /**
     * Structured search with filters (scope, types, tags, minWeight, date
     * range), sorting (weight/created/updated/confidence), and pagination.
     * Unlike {@link recall}, search does not embed the query or traverse
     * relationships — it is a deterministic filtered query.
     */
    search(query: SearchQuery): Promise<SearchResult>;
    /**
     * Create a typed, directed relationship between two active memories.
     * Rejects self-relationships and duplicate (source, target, type) triples.
     * `reinforces` boosts the source's confidence (diminishing returns) and
     * bumps its `reinforcementCount`; `contradicts` decays the target's
     * confidence by 10% of its current value. Both recompute the affected
     * memory's weight. The other types are structural only.
     */
    relate(sourceId: string, targetId: string, type: RelationshipType): Promise<Relationship>;
    /**
     * Automatically create relationship edges from a memory to its semantically
     * similar peers. Capped at maxRelatedPerMemory per call. Idempotent (catches
     * DuplicateRelationshipError). Excludes the source memory (INV-007).
     * Returns the number of edges created.
     */
    maybeRelate(memoryId: string, content: string, type: MemoryType): Promise<number>;
    /**
     * Scan active memories for near-duplicate pairs and merge them (reinforce the
     * higher-weight one, archive the lower-weight one). Bounded scan: at most
     * 1000 most-recently-touched active memories. Returns the count of merges.
     * Fire-safe — errors are caught and logged, never thrown (INV-017).
     */
    dedupPass(): Promise<number>;
    /**
     * Synthetic-brain Phase 6: return active episodic memories (types
     * `lesson_learned`, `contextual_note`) with their embeddings, for the
     * consolidation pass (`consolidate.ts`). Bounded scan: at most 1000
     * most-recently-touched. Memories with an existing `derived_from` edge
     * to a `task_pattern` are excluded (idempotency — they've already been
     * consolidated). Fire-safe — returns empty array on error.
     */
    getConsolidationCandidates(): Promise<ConsolidationCandidate[]>;
    /**
     * Patch an existing active memory. Content is scrubbed; tags are replaced
     * (not merged); metadata is merged with existing. `reinforce: true` bumps
     * `reinforcementCount` and boosts confidence (diminishing returns). Any
     * confidence change recomputes the composite weight. Throws
     * {@link MemoryNotFoundError} / {@link InvalidConfidenceError} as appropriate.
     */
    update(id: string, patch: UpdatePatch): Promise<Memory>;
    /**
     * The active memories closest to any of `ids`, best first: those most likely
     * to say the same. Only what this store may read, and not `except`. Compares
     * the stored embeddings, or the words where there are none. Like recall, it
     * shows what replaced a memory instead of one that was corrected already: the
     * replacement can have taken over the same mistake.
     */
    nearest(ids: string[], limit: number, except?: string[]): Memory[];
    /**
     * Give every active memory without an embedding one, and return how many got
     * it. A memory has none when it was stored while no model was available:
     * keyword-only mode, a model that could not be downloaded, an embedding API
     * that was down. Recall by meaning cannot judge such a memory, so this runs
     * in the background on every install. If the model itself failed to load, that
     * is tried again first. Does nothing in keyword-only mode. Stops after three
     * failures in a row. Throws when some are left, so the caller can say why.
     */
    embedMissing(): Promise<number>;
    /**
     * Read a key from the durable `meta` key-value table. Returns `null` when
     * the key has never been set. Used for rate-limiting and persisted settings
     * that must survive process restarts (e.g. `decay:lastRun`).
     */
    getMeta(key: string): Promise<string | null>;
    /**
     * Write a key to the durable `meta` key-value table, replacing any existing
     * value for the same key.
     */
    setMeta(key: string, value: string): Promise<void>;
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
    decay(): Promise<void>;
    /**
     * Ids of what the user asked for, in every project: each preference, and
     * whatever replaced it, whatever kind that is. RealMemory exists so people
     * never have to tell an agent the same thing twice, so these hold until the
     * user changes them. The replacement must last as long as the preference:
     * if it wore off first, the old wish would come back into force.
     */
    askedFor(): Set<string>;
    /**
     * Record that memories were put to use without a recall (for example, listed
     * as rules in force), so their age restarts. Counts and weights are left
     * alone; the next {@link decay} pass picks the new age up.
     */
    markUsed(ids: string[]): void;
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
    maybeDecay(lastRunKey: string, intervalHours: number): Promise<boolean>;
    /**
     * Record a metric observation (brain-loop observability).
     * Stores a single row in the metrics table with a ULID and ISO timestamp.
     * Fire-safe: errors are caught and logged to the store's error log, never
     * thrown (metrics must not break the caller — INV-017).
     */
    recordMetric(name: string, value: number, sessionId?: string): Promise<void>;
    /**
     * Aggregate summary of recorded metrics. Returns per-metric_name aggregates:
     * count, sum, avg, latest, latest_at. Optionally filtered by name and/or
     * since (ISO timestamp).
     */
    getMetricSummary(name?: string, since?: string): Promise<Array<{
        metric_name: string;
        count: number;
        sum: number;
        avg: number;
        latest: number;
        latest_at: string;
    }>>;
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
    getLatestMetricRow(prefix: string): Promise<{
        metric_name: string;
        metric_value: number;
        session_id: string | null;
        recorded_at: string;
    } | null>;
    /**
     * Count active memories in the store. Additive — used by the doctor report
     * to determine if sessions have run (memories present = sessions happened).
     * (Synthetic-brain Phase 0.)
     */
    count(): Promise<number>;
    /**
     * Return recent metrics rows whose metric_name matches the given prefix
     * (LIKE 'prefix%'), ordered by recorded_at desc, limited to `limit` rows.
     * Used by the memory_why MCP tool to surface recent reflex actions.
     * (Synthetic-brain Phase 7.)
     */
    getRecentMetricsByPrefix(prefix: string, limit?: number): Promise<Array<{
        metric_name: string;
        metric_value: number;
        session_id: string | null;
        recorded_at: string;
    }>>;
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
    insertBrainEvents(events: Array<{
        kind: string;
        payload: Record<string, unknown>;
        emittedAt: string;
        sessionId?: string;
    }>): Promise<number>;
    /**
     * Cap the `brain_events` table: delete rows below `max(seq) - retention`.
     * Called by `flush()` after each batched INSERT. Telemetry tape, not
     * memory — bounded by design.
     *
     * (Synthetic-self Phase 8.)
     */
    capBrainEvents(retention: number): Promise<number>;
    /**
     * Read brain events with `seq > afterSeq`, ascending, limited. Used by the
     * UI server's `GET /api/stream` SSE endpoint to tail the event tape.
     *
     * (Synthetic-self Phase 8.)
     */
    getBrainEvents(afterSeq: number, limit?: number): Promise<Array<{
        seq: number;
        session_id: string | null;
        kind: string;
        payload: string;
        recorded_at: string;
    }>>;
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
    getBrainStateSnapshot(): Promise<{
        lastEventAt: string | null;
        liveVsStale: "live" | "stale" | "idle" | "empty";
        reflexRuleCount: number;
        lastArousal: number | null;
        lastWmAssembled: Record<string, unknown> | null;
        eventCount: number;
    }>;
    /**
     * Bloat ratio: fraction of active memories with weight below
     * archiveThreshold. 0.0 on an empty store.
     */
    getBloatRatio(): Promise<number>;
    /**
     * Read-only aggregate statistics for the graph browser's sidebar readout:
     * total active memories, counts per type, counts per scope, and total
     * relationships. Does not mutate any row.
     */
    getStats(): Promise<{
        totalMemories: number;
        byType: Record<string, number>;
        byScope: {
            project: number;
            global: number;
        };
        totalRelationships: number;
    }>;
    /**
     * Read-only full-text search returning memories ranked by bm25 relevance,
     * WITHOUT bumping `access_count` or recomputing weight (the key difference
     * from {@link recall}, which mutates). Used by the graph browser's text
     * filter so browsing does not distort the decay/recency signals. Returns an
     * empty array for a query with no usable tokens.
     */
    searchText(query: string, limit?: number): Promise<Memory[]>;
    /**
     * Read-only bulk fetch of all relationships whose `source_id` OR `target_id`
     * is in the supplied `nodeIds` set. Used by the graph browser to draw edges
     * between the currently-visible nodes without N per-node `get()` calls. Does
     * not mutate any row. Returns an empty array for an empty input set.
     */
    getRelationshipsForNodes(nodeIds: string[]): Promise<Relationship[]>;
    /**
     * A lightweight view of this store bound to another project. It shares the
     * open connection and the loaded embedding model (no second model load),
     * so a long-running service can serve many projects from one store.
     * Closing a view does nothing; close the parent instead.
     */
    forProject(projectId: string | null): MemoryStore;
    /**
     * A view like {@link forProject} for work outside any project: it reads only
     * what applies everywhere (scope `global`).
     */
    forNoProject(): MemoryStore;
    /** Close the database handle. Safe to call multiple times; no-op if already closed. */
    close(): Promise<void>;
    /**
     * The open database connection, for the companion modules that keep their
     * own tables in the same store (lifecycle audit, recall traces, knowledge,
     * evaluation). Throws if the store is not initialized.
     */
    connection(): DbConnection;
    /** The project this store is bound to (null = global only). */
    get projectId(): string | null;
    /**
     * Change settings that are safe to change while running (for example the
     * processing model chosen in the app). Storage and embedding changes need a
     * restart and are ignored here.
     */
    patchConfig(patch: Pick<MemoryStoreConfig, "summaryProvider">): void;
    /** The resolved store configuration (read-only view). */
    get settings(): Readonly<MemoryStoreConfig>;
    private requireDb;
}

export { MemoryStore as M };
