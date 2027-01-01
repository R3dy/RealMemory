/**
 * The type of memory — determines how it's categorized and indexed.
 */
type MemoryType = "user_preference" | "task_pattern" | "codebase_fact" | "lesson_learned" | "session_summary" | "contextual_note" | "self_model";
/**
 * The kind of relationship between two memories — used to build the memory graph.
 */
type RelationshipType = "reinforces" | "contradicts" | "extends" | "exception_to" | "derived_from";
/**
 * The scope a memory belongs to — project-local or global across projects.
 */
type MemoryScope = "project" | "global";
/**
 * A sub-classification within a memory type — lets the agent and UI group
 * memories by the *nature* of the knowledge, not just its domain.
 *
 * For lesson_learned:
 *   - "gotcha": a silent failure, a trap, a thing that looks right but isn't
 *   - "cost": a billing / resource leak lesson
 *   - "safety": a destructive-action / data-loss guardrail
 *   - "integration": a cross-system mismatch (key/format/protocol)
 *   - "process": a workflow / tracking / methodology lesson
 *   - "tooling": a tool/version/plugin quirk
 *   - "performance": a perf / timeout / scaling lesson
 *
 * For other types, category is optional and free-form.
 */
type MemoryCategory = "gotcha" | "cost" | "safety" | "integration" | "process" | "tooling" | "performance" | string;
/**
 * Structured origin tracking — where this memory came from.
 * Populated automatically when possible (project context, session id)
 * and retroactively by migration for older memories.
 */
interface MemorySource {
    /** Which project this memory originated from (e.g. "my-app", "cli-tool"). */
    project?: string;
    /** The session that created or captured this memory, if known. */
    session?: string;
    /** The id the agent's own tool gave the call that stored it. Its session log has the same one. */
    call?: string;
    /**
     * The conversation that call was made in, once the session log shows it.
     * `session` changes when an agent reconnects; this does not.
     */
    conversation?: string;
    /** A reference: GitHub issue/PR number, file:line, ADR id, etc. */
    ref?: string;
    /** What kind of reference: "issue", "pr", "adr", "file", "commit", "url". */
    refType?: "issue" | "pr" | "adr" | "file" | "commit" | "url";
}
/**
 * Structured metadata for memory content. Fields are optional and
 * type-dependent — the UI renders whichever are present as labeled sections
 * instead of a wall of free text.
 *
 * For lesson_learned memories, the Assumed/Reality/Lesson structure is
 * parsed into discrete fields so the UI can render them as a structured
 * card and the agent can query them individually.
 */
interface MemoryMetadata {
    /** What was assumed before the lesson was learned. */
    assumed?: string;
    /** What actually happened / the ground truth. */
    reality?: string;
    /** The actionable takeaway. */
    lesson?: string;
    /** History of re-hits / reinforcements with date + context. */
    reinforced?: Array<{
        date: string;
        context: string;
    }>;
    /** When the lesson was first learned (ISO date). */
    learnedDate?: string;
    /** Which project context the lesson was learned in. */
    learnedProject?: string;
    /** Where in the codebase this fact lives (file:line, module, route). */
    location?: string;
    /** Supporting evidence (grep output, test result, etc.). */
    evidence?: string;
    /** What was accomplished in the session. */
    outcomes?: string[];
    /** How long the session lasted (human-readable). */
    duration?: string;
    [key: string]: unknown;
}
/**
 * The core Memory record — a single unit of persistent agent memory.
 */
interface Memory {
    id: string;
    content: string;
    type: MemoryType;
    scope: MemoryScope;
    /** Primary technology/topic domain (e.g. "aws", "testing", "opencode"). */
    domain?: string;
    /** Sub-classification within the type (e.g. "gotcha", "cost", "safety"). */
    category?: string;
    /** Structured origin tracking — where this memory came from. */
    source?: MemorySource;
    tags: string[];
    weight: number;
    confidence: number;
    /** ISO 8601 timestamp. */
    createdAt: string;
    /** ISO 8601 timestamp. */
    updatedAt: string;
    accessCount: number;
    reinforcementCount: number;
    /** Structured metadata — type-dependent fields the UI renders as sections. */
    metadata: MemoryMetadata;
    embedding?: number[];
    status: "active" | "archived";
}
/**
 * A directed relationship between two memories.
 */
interface Relationship {
    id: string;
    sourceId: string;
    targetId: string;
    type: RelationshipType;
    /** ISO 8601 timestamp. */
    createdAt: string;
}
/**
 * Input shape for creating a relationship when storing a memory.
 */
interface RelationshipInput {
    targetId: string;
    type: RelationshipType;
}
/**
 * Input for storing a new memory.
 */
interface StoreInput {
    content: string;
    type: MemoryType;
    tags?: string[];
    scope?: MemoryScope;
    /** Primary technology/topic domain (e.g. "aws", "testing"). */
    domain?: string;
    /** Sub-classification within the type. */
    category?: string;
    /** Structured origin — where this memory came from. */
    source?: MemorySource;
    confidence?: number;
    relationships?: RelationshipInput[];
    metadata?: MemoryMetadata;
    /**
     * When true, content exceeding `concisenessCap` (default 280 chars) is
     * truncated. Set by auto-capture paths (tool.execute.after, evaluateDelta,
     * session.idle summarization). Explicit MCP store_memory does NOT set this —
     * user content is preserved in full. Defaults to false (no truncation).
     */
    concise?: boolean;
}
/**
 * Query for recalling memories by semantic similarity and optional filters.
 */
interface RecallQuery {
    query: string;
    scope?: "project" | "global" | "all";
    limit?: number;
    threshold?: number;
    types?: MemoryType[];
    tags?: string[];
    /** Filter by domain (e.g. "aws", "testing"). */
    domain?: string;
    /** Leave out memories of this category. */
    withoutCategory?: string;
    /**
     * What comes first: `score` (relevance first, weight softly, the default) or
     * `relevance` alone, for when a much-used memory must not push aside the one
     * that fits.
     */
    rankBy?: "score" | "relevance";
    traverse?: boolean;
    /**
     * Optional collector: when present, recall fills it with how it ranked the
     * candidates (eligible count, mode, per-candidate components). Recall
     * results and side effects are unchanged.
     */
    trace?: RecallTraceCollector;
}
/** Ranking components of one recall candidate. */
interface RecallCandidateTrace {
    id: string;
    relevance: number;
    weight: number;
    score: number;
    matchedBy: "semantic" | "keyword";
}
/** Filled in by MemoryStore.recall when `RecallQuery.trace` is set. */
interface RecallTraceCollector {
    mode?: "semantic" | "keyword";
    eligible?: number;
    threshold?: number;
    limit?: number;
    /** Candidates that passed the threshold, best first (capped at 25). */
    candidates?: RecallCandidateTrace[];
}
/**
 * A single recalled memory with its relevance score and related memories.
 */
interface RecallResult {
    memory: Memory;
    score: number;
    matchedBy: "semantic" | "keyword" | "tag" | "traversal";
    related: Memory[];
}
/**
 * Structured search query with filtering, sorting, and pagination.
 */
interface SearchQuery {
    scope?: "project" | "global" | "all";
    types?: MemoryType[];
    tags?: string[];
    /** Filter by domain (e.g. "aws", "testing", "opencode"). */
    domain?: string;
    /** Filter by category (e.g. "gotcha", "cost", "safety"). */
    category?: string;
    minWeight?: number;
    /** ISO 8601 timestamp. */
    createdAfter?: string;
    /** ISO 8601 timestamp. */
    createdBefore?: string;
    limit?: number;
    offset?: number;
    sortBy?: "weight" | "created" | "updated" | "confidence";
    sortOrder?: "asc" | "desc";
    /** Also return archived memories, after all the active ones. Off by default: agents never get them. */
    includeArchived?: boolean;
}
/**
 * A page of search results with total count and pagination info.
 */
interface SearchResult {
    memories: Memory[];
    total: number;
    offset: number;
    limit: number;
}
/**
 * A patch for updating an existing memory. All fields optional.
 */
interface UpdatePatch {
    content?: string;
    confidence?: number;
    tags?: string[];
    /** Update the domain classification. */
    domain?: string;
    /** Update the category. */
    category?: string;
    /** Update the source. */
    source?: MemorySource;
    metadata?: MemoryMetadata;
    reinforce?: boolean;
}
/**
 * Query for listing memories with simple filters and pagination.
 */
interface ListQuery {
    scope?: "project" | "global" | "all";
    type?: MemoryType;
    tag?: string;
    /** Filter by domain. */
    domain?: string;
    /** Filter by category. */
    category?: string;
    minWeight?: number;
    limit?: number;
    offset?: number;
}
/**
 * A page of list results with total count and pagination info.
 */
interface ListResult {
    memories: Memory[];
    total: number;
    offset: number;
    limit: number;
}
/**
 * Result of forgetting (archiving) a memory.
 */
interface ForgetResult {
    id: string;
    archived: boolean;
    relationshipsRemoved: number;
}
/**
 * A relationship edge connecting to a related memory, with direction.
 */
interface RelationshipEdge {
    type: RelationshipType;
    direction: "outgoing" | "incoming";
    memory: Memory;
}
/**
 * A memory along with its relationship edges.
 */
interface MemoryWithRelations {
    memory: Memory;
    relationships: RelationshipEdge[];
}
/**
 * Configuration for the memory store.
 */
interface MemoryStoreConfig {
    storagePath?: string;
    /** Project identifier used for project-scoped memories. null/undefined = global scope only. */
    projectId?: string | null;
    /**
     * Service only: when true and `projectId` is unset, scope "all" covers every
     * project (the app browses the whole brain). Agent sessions never set it.
     */
    browseAllProjects?: boolean;
    embeddingModel?: string | null;
    embeddingApiUrl?: string;
    embeddingApiKey?: string;
    /**
     * How slowly an unused memory fades, in days: it keeps exp(-days / this) of
     * its weight. Despite the name it is not the half-life, which is about 0.69
     * times this. Defaults to 90, so a memory halves every 62 days.
     */
    decayHalfLifeDays?: number;
    /**
     * How often (in hours) automatic decay scheduling runs. A session.created
     * event triggers decay at most once per this interval; the last-run
     * timestamp is stored durably in SQLite so the cadence survives restarts.
     * Defaults to 24.
     */
    decayIntervalHours?: number;
    recallThreshold?: number;
    /**
     * Cosine-similarity threshold used by `store()` to detect a near-duplicate
     * active memory in the same scope and type (embedding mode only). When the
     * incoming content scores at or above this against an existing memory, the
     * existing memory is reinforced instead of inserting a new row. Defaults to
     * 0.92. Lower = more aggressive dedup; higher = fewer merges.
     */
    duplicateSimilarityThreshold?: number;
    /**
     * Minimum number of distinct project scopes that must have reinforced a
     * `user_preference` or `task_pattern` memory (via the `store()` near-
     * duplicate path) before it is automatically promoted from project scope to
     * global scope. Only `user_preference` and `task_pattern` types are ever
     * auto-promoted; project-specific types like `codebase_fact` and
     * `contextual_note` are never promoted regardless of this value. Defaults
     * to 2.
     */
    crossProjectPromotionThreshold?: number;
    maxRecallResults?: number;
    autoCapture?: boolean;
    autoSummarize?: boolean;
    summaryProvider?: SummaryProviderConfig;
    archiveThreshold?: number;
    maxRelatedPerMemory?: number;
    /**
     * When true (default), starting the MCP server auto-starts the read-only
     * graph browser as a side channel at http://127.0.0.1:9333. Set to false
     * (or pass --no-browser to bin.js) to disable.
     */
    autoStartBrowser?: boolean;
    /**
     * Extra host names the local UI answers to (any port). Add one when
     * something forwards to the UI under another name, e.g. `tailscale serve` →
     * "my-box.tail1234.ts.net". localhost and 127.0.0.1 always work. Read from
     * the global config only, so a cloned project cannot widen it. The UI still
     * listens on 127.0.0.1 only.
     */
    allowedHosts?: string[];
    /**
     * Maximum content length (chars) for auto-stored memories (auto-capture,
     * evaluateDelta, auto-summarize). Content exceeding this is truncated.
     * Explicit MCP store_memory calls are NOT capped. Defaults to 280.
     */
    concisenessCap?: number;
    /**
     * When true (default), the brain loop automatically creates relationship
     * edges when a new memory is stored or reinforced. Capped at
     * maxRelatedPerMemory per store. Set to false to disable auto-relate.
     */
    autoRelate?: boolean;
    /**
     * Master switch for the per-turn brain loop (evaluateDelta on session.idle).
     * When false, no delta memories are stored and no delta metrics are recorded.
     * Defaults to true. The existing recall/decay/summarize hooks are NOT
     * affected by this switch (only the delta-evaluation path).
     */
    brainLoop?: boolean;
    /**
     * How often (in hours) the experimental.session.compacting hygiene hook
     * runs a full dedup + decay pass. Defaults to 4.
     */
    compactingIntervalHours?: number;
    /**
     * Synthetic-brain Phase 1: reflex cache + inhibition.
     * When `reflex` is true (default), build ReflexCache at session start and
     * wire `tool.execute.before`. When false, no inhibition (today's behavior).
     * `inhibition` controls the action ceiling: "off" (no-op), "warn" (advisory
     * note, default), "rewrite" (mutate tool args, Phase 4a), "block" (abort the
     * call, Phase 4a). "rewrite" and "block" are opt-in — default "warn" is
     * regression-free (Phase 1 behavior).
     */
    brain?: {
        reflex?: boolean;
        inhibition?: "off" | "warn" | "rewrite" | "block";
        /**
         * Synthetic-brain Phase 2: prediction error (surprise-driven encoding).
         * When `true` (effective default — the field's absence enables the loop),
         * the plugin runs the predict → compare → encode loop on every tool call.
         * When explicitly `false`, the loop is skipped (Phase 1 warn-only
         * behavior preserved). Gated on `!== false`, mirroring the `reflex` pattern.
         */
        predictionError?: boolean;
        /**
         * Synthetic-brain Phase 3: working-memory window. Default true (!== false gate).
         * When true, the transform hook assembles a budgeted, slotted window from
         * staged slot data. When false, no window is assembled (pendingWarnNote
         * still delivered independently). Note: design doc §5's config block lists
         * workingMemoryTokens but not this boolean — the gate follows the
         * established brain.reflex / brain.predictionError pattern.
         */
        workingMemory?: boolean;
        /**
         * Synthetic-brain Phase 3: total token budget for the working-memory window.
         * Default 800. Validated [200, 4000].
         */
        workingMemoryTokens?: number;
        /**
         * Synthetic-brain Phase 5: arousal-based temperature modulation. Default
         * false (opt-in). When true, high arousal (recent corrections/blocks/
         * surprises) lowers the model's temperature by up to 0.15. Never raises
         * temperature above the agent's setting.
         */
        arousalModulation?: boolean;
        /**
         * Synthetic-brain Phase 5: memory notes in tool descriptions. Default
         * false (opt-in). When true, the top reflex rule for a tool appends a
         * one-line note to the tool's description (present at tool selection time).
         */
        toolDefinitionNotes?: boolean;
        /**
         * Synthetic-brain Phase 6: schema formation (episodic-to-semantic
         * consolidation). When true (effective default — the field's absence
         * enables the pass), the compacting hook runs consolidatePass to cluster
         * episodic memories and synthesize abstract rules. Gated on `!== false`,
         * mirroring the established brain.reflex / brain.predictionError pattern.
         */
        schemaFormation?: boolean;
        /**
         * Phase 6: cosine similarity threshold for clustering episodic memories.
         * Default 0.80 (inclusive). Validated [0.5, 1.0].
         */
        schemaFormationThreshold?: number;
        /**
         * Phase 6: minimum cluster size to trigger synthesis. Default 3.
         * Validated integer >= 2.
         */
        schemaFormationMinCluster?: number;
        /**
         * Synthetic-self Phase 8: brain event spine. When true (effective default
         * — the field's absence enables emission), the plugin emits brain events
         * (reflex fires, predictions, working-memory assembly, encodes,
         * consolidation, decay, arousal) into an in-RAM ring and flushes them to
         * the `brain_events` SQLite table. The UI server tails that table over
         * SSE so the `/brain` page renders real activity. Gated on `!== false`,
         * mirroring the established brain.reflex / brain.predictionError pattern.
         * Observation-only — no gate touched, no behavior change.
         */
        events?: boolean;
        /**
         * Phase 8: retention cap for the `brain_events` telemetry tape. Each
         * flush deletes rows below `max(seq) - eventRetention`. Default 20000.
         * Validated integer >= 1000. Telemetry, not memory — `memories` stays
         * the durable record.
         */
        eventRetention?: number;
        /**
         * Synthetic-self Phase 9: self-scope memory. When true (effective default
         * — the field's absence enables the loop), the plugin records first-person
         * self_model episodes at session.idle and assembles a tiered identity block
         * from accumulated self-dispositions. Gated on `!== false`, mirroring the
         * established brain.reflex / brain.predictionError pattern.
         */
        selfModel?: boolean;
        /**
         * Phase 9: total token budget for the identity block (Tier 1 core +
         * Tier 2 situational). Default 350. Validated [100, 1000].
         */
        identityTokens?: number;
        /**
         * Synthetic-self Phase 10: drifting temperament (the trait vector). When
         * true, the plugin updates the six traits once per session at idle via an
         * EMA rule and applies them to existing constants within clamped bands.
         * Defaults to **false** — OPT-IN: this is the first phase that alters
         * behavior on evidence the user did not review. `--reset-self` reverts.
         */
        traits?: boolean;
        /**
         * Phase 10: EMA learning rate for trait drift. Default 0.02. Validated
         * [0, 0.05]. At 0.02 a trait needs ~50 consistent sessions to move
         * meaningfully — personality forms over months, not sliders.
         */
        traitLearningRate?: number;
        /**
         * Synthetic-self Phase 11: valence + persistent affect. When true, the
         * plugin maintains per-domain `{ valence, arousal, n, updatedAt }` in
         * meta `affect:v1`, decaying toward neutral. Drives recall bias,
         * chat.params temperature, trait updates, and one identity line. NEVER
         * tone of voice. Defaults to **false** — OPT-IN. `--reset-self --affect`
         * reverts.
         */
        affect?: boolean;
    };
}
/**
 * Configuration for the summary provider used by auto-summarization.
 */
interface SummaryProviderConfig {
    provider: string;
    model: string;
    apiUrl?: string;
    apiKey?: string;
}

export type { ForgetResult, ListQuery, ListResult, Memory, MemoryCategory, MemoryMetadata, MemoryScope, MemorySource, MemoryStoreConfig, MemoryType, MemoryWithRelations, RecallCandidateTrace, RecallQuery, RecallResult, RecallTraceCollector, Relationship, RelationshipEdge, RelationshipInput, RelationshipType, SearchQuery, SearchResult, StoreInput, SummaryProviderConfig, UpdatePatch };
