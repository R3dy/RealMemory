import { MemoryStore } from "./store";
import { loadConfig } from "./config";
import { deriveProjectId } from "./project-id";
import { classifyIntent, dynamicLimit, evaluateDelta } from "./brain-loop";
import type { Intent, ToolCapture } from "./brain-loop";
import { emit, flush, configureBrainEvents } from "./brain-events";
import { recordSelfEpisode, assembleIdentity } from "./self";
import {
  loadTraits,
  saveTraits,
  updateTraits,
  type TraitObservations,
  type TraitVector,
} from "./traits";
import {
  recordAffect,
  loadAffect,
  isSustainedNegative,
  inferDomainFromPath,
  valenceTemperatureReduction,
  type AffectState,
} from "./affect";
import {
  createProbeState,
  resetProbeForSession,
  resolveHostVersion,
  recordHookFired,
  recordLandsOutcome,
  pushSentinel,
  checkSentinelLanded,
  type ProbeState,
} from "./hook-probe";
import { appendToSystemLast } from "./system-prompt";
import {
  buildReflexCache,
  matchCall,
  emptyReflexCache,
  refreshRule,
  decideAction,
  decrementRuleConfidence,
  matchTool,
  computeArousal,
  emptyArousalTracker,
  pushArousalSignal,
  AROUSAL_TEMP_DELTA,
  AROUSAL_THRESHOLD,
  type ReflexCache,
  type ToolCall,
  type InhibitionLevel,
  type ArousalTracker,
  OVERRIDE_CONFIDENCE_DEC,
} from "./reflex";
import {
  predictOutcome,
  classifyOutcome,
  computeSurprise,
  shouldEncode,
  surpriseBin,
  describe,
  hashArgs,
  sortKeys,
  consumePrediction,
  type Prediction,
  type Outcome,
} from "./predict";
import {
  emptyOutcomeStats,
  hasFailedBefore,
  recordOutcome,
  successRate,
  syncOutcomeStats,
  type OutcomeStats,
} from "./outcomes";
import {
  buildSummarizationPrompt,
  callSummaryProvider,
  parseSummarizationResponse,
} from "./summarize";
import type { MemoryStoreConfig, RecallResult, SummaryProviderConfig } from "./types";
import {
  assembleWorkingMemory,
  emptySlots,
  type WorkingMemorySlots,
} from "./working-memory";

/** Shape of the OpenCode plugin context object passed to the plugin entry point. */
export interface OpenCodePluginContext {
  project: { path?: string; name?: string } | unknown;
  client:
    | {
        app?: {
          log?: (args: {
            body: { service: string; level: string; message: string; extra?: unknown };
          }) => Promise<void>;
        };
      }
    | unknown;
  $: unknown;
  directory: string;
  worktree: string;
}

interface PluginState {
  store: MemoryStore | null;
  config: MemoryStoreConfig | null;
  injectedMemoryIds: Set<string>;
  /** Synthetic-brain Phase 3: working-memory slots staged by detached hooks.
   *  Replaces the old pendingInjection field. */
  workingMemory: WorkingMemorySlots;
  initialized: boolean;
  /** Shared in-flight init promise so concurrent detached hooks init once. */
  initPromise: Promise<MemoryStore> | null;
  lastUserText: string | null;
  lastUserIntent: Intent | null;
  recentUserTexts: string[];
  lastToolCapture: ToolCapture | null;
  lastInjectedMemoryIds: string[] | null;
  deltaTurnDone: boolean;
  /** Synthetic-brain Phase 0 probe state. */
  probe: ProbeState;
  sessionId: string | null;
  /** Synthetic-brain Phase 1: in-RAM reflex cache. Built at session.created (detached). */
  reflexCache: ReflexCache | null;
  /** Synthetic-brain Phase 1: warn note queued by tool.execute.before. Separate from
   *  pendingInjection to avoid the race where chat.message's detached recall
   *  overwrites pendingInjection (assignment) after tool.execute.before queued a note. */
  pendingWarnNote: string | null;
  /** Synthetic-brain Phase 2: pending predictions keyed by synthesized call ID.
   *  Set in tool.execute.before (reflex path), consumed+deleted in tool.execute.after
   *  (deliberative path). Swept on session.idle to prevent leaks. */
  pendingPredictions: Map<string, Prediction>;
  /** Synthetic-purpose Phase 15: learned success rates, read by the reflex path. */
  outcomeStats: OutcomeStats;
  /** Messages already sent to the summarizer, by session ID. Saved in `meta`. */
  summarizedUpTo: Map<string, number>;
  /** Monotonic counter for synthesizing call IDs (OpenCode provides none). */
  predictionCounter: number;
  /** Outcome of the most-recently-consumed prediction (same pattern as
   *  lastToolCapture). Consumed by the next turn's chat.message correction
   *  path — pendingPredictions is already empty by then because
   *  tool.execute.after consumes within the same turn. */
  lastPredictionOutcome: {
    prediction: Prediction;
    actual: Outcome;
    surprise: number;
    encodedMemoryId: string | null;
  } | null;
  /** Synthetic-brain Phase 4a: set when a `block` action fires. The next
   *  tool.execute.before checks whether the model retried the same call
   *  (override = exception). Cleared on a different call, on session.idle,
   *  or on override (consumed). Uses UNTRUNCATED argsKey (not hashArgs,
   *  which truncates at 200 chars — R1-C3). */
  lastBlock: {
    tool: string;
    argsKey: string;
    memoryId: string;
    confidence: number;
  } | null;
  /** Synthetic-brain Phase 5: rolling arousal signal tracker (last 5 turns). */
  arousalTracker: ArousalTracker;
  /** Synthetic-self Phase 11: in-RAM affect state (per-domain valence/arousal).
   *  Loaded at session.created (detached, gated brain.affect) so chat.params can
   *  read it without per-message I/O (mirrors arousalTracker). Null when affect
   *  is off or not yet loaded. */
  affectState: AffectState | null;
}

/** Check if a file path looks like a config, schema, or route file worth capturing. */
export function isConfigOrSchemaFile(filePath: string): boolean {
  const patterns = [
    /package\.json$/,
    /tsconfig\.json$/,
    /\.env$/,
    /config\.(json|js|ts|yaml|yml)$/,
    /schema\.(ts|js|sql)$/,
    /routes?\.(ts|js)$/,
    /migration.*\.(ts|js|sql)$/,
    /Dockerfile$/,
    /docker-compose/,
  ];
  return patterns.some((p) => p.test(filePath));
}

/** Check if a bash result string looks like an error. */
export function isErrorResult(result: string): boolean {
  const errorPatterns = [
    /error:/i,
    /Error:/,
    /failed/i,
    /FAIL/,
    /cannot find/i,
    /permission denied/i,
    /not found/i,
    /exception/i,
    /traceback/i,
  ];
  return errorPatterns.some((p) => p.test(result));
}

/**
 * Synthetic-brain Phase 4a: build the block exception message.
 * The thrown message IS the teaching signal — names the memory, the consequence,
 * and tells the model how to override (retry = exception).
 */
export function blockMessage(rule: { note: string; memoryId: string }): string {
  return `Blocked by realmemory: ${rule.note} (memory ${rule.memoryId}). If this is intentional, retry the command and it will be recorded as an exception.`;
}

/**
 * Synthetic-brain Phase 4a: untruncated args key for override detection.
 * Uses sortKeys (exported from predict.ts) for deterministic key order, then
 * full JSON.stringify — NO truncation (hashArgs truncates at 200 chars, which
 * would cause false-positive overrides on long commands — R1-C3).
 */
function safeArgsKey(args: Record<string, unknown>): string {
  try {
    return JSON.stringify(sortKeys(args));
  } catch {
    return "";
  }
}

/** Format recall results as a readable system message for injection. */
export function formatRecallResults(results: RecallResult[]): string {
  if (results.length === 0) return "";
  const lines = ["## Relevant memories from previous sessions", ""];
  results.forEach((r, i) => {
    const m = r.memory;
    lines.push(`${i + 1}. [${m.type}, weight: ${m.weight.toFixed(2)}] ${m.content}`);
    if (r.related.length > 0) {
      const relatedStr = r.related.map((rel) => `"${rel.content}"`).join("; ");
      lines.push(`   Related: ${relatedStr}`);
    }
  });
  return lines.join("\n");
}

/**
 * Extract the typed text from an OpenCode message's `parts` array. Text parts
 * carry `type: "text"` and a `text` field; synthetic and ignored parts are
 * skipped so only the user's own input drives recall.
 */
export function extractUserText(parts: unknown[]): string {
  if (!Array.isArray(parts)) return "";
  return (parts as Array<{
    type?: string;
    text?: string;
    synthetic?: boolean;
    ignored?: boolean;
  }>)
    .filter(
      (p) =>
        p?.type === "text" &&
        typeof p?.text === "string" &&
        p.text.length > 0 &&
        p.synthetic !== true &&
        p.ignored !== true,
    )
    .map((p) => p.text)
    .join("\n")
    .trim();
}

/** One message of a session, reduced to the text a person or the model wrote. */
interface SessionMessage {
  role: string;
  text: string;
}

/**
 * Fetch a session's messages through the OpenCode client, keeping those with
 * text. Tool calls and synthetic parts are dropped.
 *
 * The client returns `{ data: [{ info: { role }, parts }] }`. Returns `null`
 * when the client has no such method, the call fails, or the payload has
 * another shape — the caller treats that as "skip".
 */
async function fetchSessionMessages(
  ctx: OpenCodePluginContext,
  sessionID: string,
): Promise<SessionMessage[] | null> {
  const client = ctx.client as {
    session?: {
      messages?: (args: { path: { id: string } }) => Promise<{ data?: unknown } | undefined>;
    };
  };
  if (typeof client?.session?.messages !== "function") return null;

  let data: unknown;
  try {
    // Called as a method: the SDK reads its HTTP client from `this`.
    data = (await client.session.messages({ path: { id: sessionID } }))?.data;
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;

  const messages: SessionMessage[] = [];
  for (const item of data as Array<{ info?: { role?: unknown }; parts?: unknown } | null>) {
    const text = extractUserText(Array.isArray(item?.parts) ? item.parts : []);
    if (!text) continue;
    const role = item?.info?.role;
    messages.push({ role: typeof role === "string" ? role : "unknown", text });
  }
  return messages;
}

/** Join messages as `"role: text"` lines. */
function formatTranscript(messages: SessionMessage[]): string {
  return messages.map((m) => `${m.role}: ${m.text}`).join("\n");
}

/** Whether a transcript is worth an LLM call (>= 3 messages, >= 100 characters). */
function isSubstantive(messages: SessionMessage[]): boolean {
  return messages.length >= 3 && formatTranscript(messages).length >= 100;
}

/**
 * `session.idle` fires after every turn, not once at the end. After the first
 * summary, wait for this many new messages before paying for another.
 */
const RESUMMARIZE_AFTER_MESSAGES = 10;

/** Meta key and size cap for {@link loadSummarizedUpTo}. */
const SUMMARIZED_META_KEY = "summarized:v1";
const MAX_SUMMARIZED_SESSIONS = 200;

async function readSummarized(store: MemoryStore): Promise<Map<string, number>> {
  try {
    const raw = await store.getMeta(SUMMARIZED_META_KEY);
    const entries = Object.entries(JSON.parse(raw ?? "{}") as Record<string, unknown>);
    return new Map(entries.filter((e): e is [string, number] => typeof e[1] === "number"));
  } catch {
    return new Map();
  }
}

/** How many of a session's messages earlier processes already summarized. */
async function loadSummarizedUpTo(store: MemoryStore, sessionID: string): Promise<number> {
  return (await readSummarized(store)).get(sessionID) ?? 0;
}

/** Remember it across restarts, so resuming a session doesn't start over. */
async function saveSummarizedUpTo(store: MemoryStore, sessionID: string, count: number): Promise<void> {
  const all = await readSummarized(store);
  all.delete(sessionID); // re-insert last: insertion order doubles as recency
  all.set(sessionID, count);
  const recent = [...all].slice(-MAX_SUMMARIZED_SESSIONS);
  await store.setMeta(SUMMARIZED_META_KEY, JSON.stringify(Object.fromEntries(recent)));
}

/**
 * How much confidence a failure lesson keeps when the same call then succeeds.
 * A once-seen failure drops below the reflex floor after one success; a
 * repeatedly confirmed one takes two.
 */
const EXTINCTION_FACTOR = 0.6;

/**
 * OpenCode plugin entry point. Initializes a MemoryStore on first use (with
 * config loaded relative to `ctx.directory` and a project ID derived from it),
 * then returns the hook handlers:
 *   - `event` — auto-recall on `session.created` (staged for injection),
 *     auto-summarize on `session.idle`
 *   - `tool.execute.after` — learn from failures (a failed call becomes one
 *     `lesson_learned`; the same call succeeding later weakens it);
 *     fire-and-forget so a slow write never blocks the tool loop
 *   - `chat.message` — auto-recall on user messages, formatted results staged
 *     for injection and deduplicated against memories already delivered this
 *     session; fire-and-forget
 *   - `experimental.chat.system.transform` — the delivery mechanism: appends
 *     the staged recall block to the agent's system prompt and clears it, so
 *     the LLM actually sees the recalled memories
 *
 * @returns the hook handler map OpenCode installs the plugin's handlers from.
 */
export default async function realmemoryPlugin(
  ctx: OpenCodePluginContext,
): Promise<Record<string, unknown>> {
  const state: PluginState = {
    store: null,
    // Load config eagerly (a synchronous file read — no DB touch) so hooks
    // can honor switches like `autoCapture: false` BEFORE any store init.
    config: {
      ...loadConfig(ctx.directory),
      projectId: deriveProjectId(ctx.directory),
    },
    injectedMemoryIds: new Set(),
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
    pendingPredictions: new Map(),
    outcomeStats: emptyOutcomeStats(),
    summarizedUpTo: new Map(),
    predictionCounter: 0,
    lastPredictionOutcome: null,
    lastBlock: null,
    arousalTracker: emptyArousalTracker(),
    affectState: null,
  };

  // Resolve host version once at plugin init (Phase 0 probe).
  state.probe.hostVersion = resolveHostVersion(ctx as Parameters<typeof resolveHostVersion>[0]);

  /**
   * Lazily create and initialize the MemoryStore. Concurrent calls (e.g. two
   * detached hook promises firing at once) share a single in-flight init so the
   * store is only ever constructed and initialized once — no double-opens of the
   * SQLite file, no double migration runs. A failed init clears the shared
   * promise so a later call can retry.
   */
  async function getStore(): Promise<MemoryStore> {
    if (state.initialized) return state.store!;
    if (!state.initPromise) {
      state.initPromise = (async () => {
        const store = new MemoryStore(state.config as MemoryStoreConfig);
        await store.init();
        // Load learned success rates before anything is judged against them.
        await syncOutcomeStats(store, state.outcomeStats, state.config?.projectId).catch(() => {});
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

  async function log(level: string, message: string, extra?: unknown): Promise<void> {
    try {
      const client = ctx.client as {
        app?: { log?: (args: unknown) => Promise<void> };
      };
      if (client?.app?.log) {
        await client.app.log({ body: { service: "realmemory", level, message, extra } });
      }
    } catch {
      // Logging must never break hook execution or produce unhandled rejections.
    }
  }

  /**
   * Phase 3: record per-slot working-memory metrics (detached, INV-017).
   * Not exported. Records `working_memory:<slot>` for each non-empty slot.
   */
  function recordWorkingMemoryMetrics(
    getStore: () => Promise<MemoryStore>,
    sessionId: string | null,
    slots: import("./working-memory").WorkingMemorySlots,
  ): void {
    void (async () => {
      try {
        const store = await getStore();
        const slotNames: Array<[string, { content: string }]> = [
          ["identity", slots.identity],
          ["taskFrame", slots.taskFrame],
          ["queriedLessons", slots.queriedLessons],
          ["freshLessons", slots.freshLessons],
          ["openPredictions", slots.openPredictions],
        ];
        for (const [name, slot] of slotNames) {
          if (slot.content.length > 0) {
            await store.recordMetric(`working_memory:${name}`, 1, sessionId ?? undefined);
          }
        }
      } catch {
        // Metric recording is fire-and-forget — never throw.
      }
    })();
  }

  return {
    // On session events: auto-recall (created) and auto-summarize (idle).
    event: async ({
      event,
    }: {
      event: { type: string; [key: string]: unknown };
    }) => {
      if (event.type === "session.created") {
        // Phase 0 probe: reset probe state + capture sessionId BEFORE any config gate.
        // Newer hosts send `properties.sessionID`; the published event type only
        // promises `properties.info.id`.
        const created = (event as { properties?: { sessionID?: string; info?: { id?: string } } })
          ?.properties;
        const sid = created?.sessionID ?? created?.info?.id;
        if (sid) {
          resetProbeForSession(state.probe, sid);
          state.sessionId = sid;
        }
        // Phase 5: clear arousal tracker (fresh session).
        state.arousalTracker = emptyArousalTracker();
        recordHookFired(getStore, state.probe, "event:session.created");

        try {
          const store = await getStore();
          const queryText = `Project at ${ctx.directory}`;
          const results = await store.recall({
            query: queryText,
            scope: "all",
            limit:
              (state.config as { maxRecallResults?: number }).maxRecallResults || 5,
            threshold:
              (state.config as { recallThreshold?: number }).recallThreshold || 0.3,
            traverse: true,
            passive: true,
          });
          // Mark these as delivered so we don't re-inject them later, and
          // stage them in the working-memory taskFrame slot.
          results.forEach((r) => state.injectedMemoryIds.add(r.memory.id));
          if (results.length > 0) {
            state.workingMemory.taskFrame = {
              content: formatRecallResults(results),
              memoryIds: results.map((r) => r.memory.id),
            };
            await log("info", `Auto-recalled ${results.length} memories for new session`);
          }

          // ----- Synthetic-brain Phase 3 / Synthetic-self Phase 9: identity slot -----
          // Phase 9: replaced the single-preference query with assembleIdentity,
          // which returns a tiered block (Tier 1 self_model dispositions + Tier 2
          // situational lessons). Falls back to the top user_preference when no
          // self_model rows exist yet (backward compat). Set once at session start.
          // Gated on brain.workingMemory (defaults true) + brain.selfModel (defaults true).
          const brainConfigWM = state.config as {
            brain?: { workingMemory?: boolean; selfModel?: boolean; identityTokens?: number };
          };
          if (brainConfigWM.brain?.workingMemory !== false) {
            try {
              if (brainConfigWM.brain?.selfModel !== false) {
                // Phase 9: assemble the tiered identity block.
                // Phase 11: pass sustained-negative domains (from persistent
                // affect) so the situational "I have been wrong before" line
                // is included. Gated on brain.affect.
                let sustainedNegativeDomains: string[] | undefined;
                const affectCfgId = state.config as { brain?: { affect?: boolean } };
                if (affectCfgId.brain?.affect === true) {
                  try {
                    const affectState = await loadAffect(store);
                    sustainedNegativeDomains = Object.entries(affectState)
                      .filter(([, a]) => isSustainedNegative(a))
                      .map(([d]) => d);
                  } catch {
                    // Fire-safe — identity line is best-effort.
                  }
                }
                const identity = await assembleIdentity(
                  store,
                  {
                    identityTokens: brainConfigWM.brain?.identityTokens,
                  },
                  sustainedNegativeDomains,
                );
                if (identity.content) {
                  state.workingMemory.identity = {
                    content: identity.content,
                    memoryIds: identity.memoryIds,
                  };
                }
              } else {
                // selfModel disabled — fall back to the Phase 3 single-preference query.
                const idResults = await store.search({
                  scope: "global",
                  types: ["user_preference"],
                  sortBy: "weight",
                  sortOrder: "desc",
                  limit: 1,
                });
                if (idResults.memories.length > 0) {
                  const m = idResults.memories[0];
                  state.workingMemory.identity = {
                    content: m.content,
                    memoryIds: [m.id],
                  };
                }
              }
            } catch {
              // Identity query failure is non-fatal — the slot stays empty.
            }
          }
        } catch (error) {
          await log(
            "error",
            `Auto-recall failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }

        // ----- Decay scheduling (fire-and-forget) -----
        // Kick off decay rate-limited to once per decayIntervalHours. Runs on
        // a detached promise so it never blocks session startup; any failure is
        // logged, never thrown out of the handler.
        void (async () => {
          const store = await getStore();
          const intervalHours =
            (state.config as { decayIntervalHours?: number }).decayIntervalHours ?? 24;
          const ran = await store.maybeDecay("decay:lastRun", intervalHours);
          if (ran) {
            await log("info", "Memory decay completed");
          }
        })().catch((error) =>
          log(
            "error",
            `Memory decay failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );

        // ----- Synthetic-self Phase 8: configure brain event spine -----
        // Observation-only. emit() self-gates on ring.enabled (brain.events !== false).
        // Configured once here so the gates + retention are set before any emit.
        const brainEventsCfg = state.config as {
          brain?: { events?: boolean; eventRetention?: number };
        };
        configureBrainEvents({
          enabled: brainEventsCfg.brain?.events !== false,
          retention: brainEventsCfg.brain?.eventRetention ?? 20000,
        });

        // ----- Synthetic-brain Phase 1: build ReflexCache (detached) -----
        // Gated on brain.reflex (defaults true). Cold cache = no inhibition = safe.
        if ((state.config as { brain?: { reflex?: boolean } }).brain?.reflex !== false) {
          void (async () => {
            try {
              const store = await getStore();
              // Synthetic-self Phase 11: load affect state for recall bias
              // (lower reflex weight floor in negative-valence domains) + cache
              // it in-RAM for chat.params. Gated on brain.affect.
              const affectCfg = state.config as { brain?: { affect?: boolean } };
              let affect: AffectState | undefined;
              if (affectCfg.brain?.affect === true) {
                try {
                  affect = await loadAffect(store);
                  state.affectState = affect;
                } catch {
                  // Fire-safe — recall bias is best-effort.
                }
              }
              state.reflexCache = await buildReflexCache(store, affect);
              await log("debug", `ReflexCache built: ${state.reflexCache.rules.length} rules`);
            } catch (error) {
              await log(
                "error",
                `ReflexCache build failed: ${error instanceof Error ? error.message : String(error)}`,
              );
              // Cold cache = no inhibition — safe failure mode.
            }
          })();
        }
      }

      if (event.type === "session.idle") {
        // Phase 0 probe: record fire + check sentinel landing (detached, independent of autoSummarize).
        recordHookFired(getStore, state.probe, "event:session.idle");

        // Synthetic-brain Phase 5: capture arousal signals BEFORE the clearing
        // block below (R1-C1 fix — lastBlock and lastPredictionOutcome are
        // cleared at lines 534-536, so we must read them first).
        pushArousalSignal(state.arousalTracker, {
          correction: state.lastUserIntent === "correction",
          block: state.lastBlock !== null,
          highSurprise:
            state.lastPredictionOutcome !== null &&
            state.lastPredictionOutcome.surprise >= 0.5,
        });
        if (state.reflexCache) {
          state.reflexCache.arousal = computeArousal(state.arousalTracker);
          // Synthetic-self Phase 8: emit arousal.change (observation-only).
          emit(
            "arousal.change",
            { arousal: state.reflexCache.arousal },
            state.sessionId ?? undefined,
          );
        }

        // Synthetic-brain Phase 2: leak prevention. Pending predictions that
        // never got an `after` (e.g. tool was blocked, session ended mid-call)
        // are dropped rather than accumulated. The Map is bounded in practice
        // by the number of tool calls in a turn. lastPredictionOutcome is
        // also cleared — it's only meaningful within one turn of the outcome.
        // Phase 4a: clear lastBlock too (a block across sessions is stale).
        state.pendingPredictions.clear();
        state.lastPredictionOutcome = null;
        state.lastBlock = null;
        if (state.probe.sentinelToken && !state.probe.sentinelChecked) {
          const idleSid = (event as { properties?: { sessionID?: string } })?.properties?.sessionID;
          if (idleSid) {
            void (async () => {
              try {
                const store = await getStore();
                await checkSentinelLanded(
                  store,
                  state.probe,
                  async () => {
                    const messages = await fetchSessionMessages(ctx, idleSid);
                    // One line per message: the check looks for lines starting
                    // with "system:", which user text can contain.
                    return messages && messages
                      .map((m) => `${m.role}: ${m.text.replace(/\n/g, " ")}`)
                      .join("\n");
                  },
                );
              } catch {
                // Fire-safe.
              }
            })().catch(() => {});
          }
        }

        // Persist learned success rates (detached).
        void getStore()
          .then((store) => syncOutcomeStats(store, state.outcomeStats, state.config?.projectId))
          .catch(() => {});

        // C1 fix (PRIMARY trigger): per-turn delta evaluation on session.idle.
        // Runs BEFORE the LLM summarization. Detached (INV-017).
        if ((state.config as { brainLoop?: boolean }).brainLoop !== false) {
          // C1 fix: double-fire guard.
          if (state.deltaTurnDone) {
            state.deltaTurnDone = false;
          } else {
            void (async () => {
              const store = await getStore();
              // The last assistant reply, for the recall_hit metric.
              let assistantText = "";
              const idleSid2 = (event as { properties?: { sessionID?: string } })?.properties?.sessionID;
              if (idleSid2) {
                const messages = await fetchSessionMessages(ctx, idleSid2);
                assistantText = messages?.filter((m) => m.role === "assistant").pop()?.text ?? "";
              }
              await evaluateDelta(
                store,
                state as unknown as import("./brain-loop").BrainLoopState,
                state.lastUserText ?? "",
                assistantText,
              );
              // C2 fix: clear lastToolCapture AFTER evaluateDelta completes.
              // Capture for the affect block (which runs after the clear and
              // needs the tool capture for domain inference).
              const lastTcForPostDelta = state.lastToolCapture;
              state.lastToolCapture = null;
              // Synthetic-self Phase 8: flush the brain event ring (detached).
              await flush(store).catch(() => {});
              // Synthetic-self Phase 9: record self-episodes from this session's
              // state (overrides, high-surprise outcomes, corrections, tool mix).
              // Detached — deliberative path (ADR-010). Gated on brain.selfModel.
              try {
                const selfCount = await recordSelfEpisode(store, {
                  sessionId: state.sessionId ?? undefined,
                  lastUserText: state.lastUserText,
                  lastUserIntent: state.lastUserIntent,
                  lastPredictionOutcome: state.lastPredictionOutcome,
                  lastBlock: state.lastBlock,
                  injectedMemoryIds: state.injectedMemoryIds,
                  lastInjectedMemoryIds: state.lastInjectedMemoryIds,
                  config: state.config as { brain?: { selfModel?: boolean } },
                });
                if (selfCount > 0) {
                  await log("debug", `Self-episode: recorded ${selfCount} self_model rows`);
                }
              } catch (selfErr) {
                // Fire-safe — self-episodes must never break session.idle.
              }
              // Synthetic-self Phase 10: trait drift. OPT-IN — gated on
              // brain.traits (default false). Runs once per session at idle on
              // the deliberative path (ADR-010). Computes per-trait observations
              // from this session's state, applies the EMA update, persists,
              // emits trait.drift events, and writes a self_model row when a
              // trait crosses a 0.1 boundary.
              const brainCfg = (state.config as { brain?: { traits?: boolean; traitLearningRate?: number } }).brain;
              if (brainCfg?.traits === true) {
                try {
                  const traits = await loadTraits(store);
                  // Compute observations from session state (each in [0,1]).
                  // Missing evidence -> null (trait pulled toward 0.5).
                  const obs: TraitObservations = {};
                  // caution: rises on corrections + blocks that stuck.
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
                  // curiosity: high when reflex cache existed but few blocks fired
                  // (exploration over inhibition). Proxy: no blocks this session.
                  obs.curiosity = state.lastBlock ? 0.3 : 0.6;
                  // skepticism: from duplicate rate — high dup rate -> high skepticism.
                  // (No cheap per-session dup counter today; leave neutral for now.)
                  obs.skepticism = null;
                  // tenacity: from recall hits — if injected memories were useful,
                  // old memories keep proving useful.
                  if (state.lastInjectedMemoryIds && state.lastInjectedMemoryIds.length > 0) {
                    obs.tenacity = 0.7;
                  } else {
                    obs.tenacity = null;
                  }
                  // thoroughness: from working-memory token budget usage.
                  obs.thoroughness = null; // wired when WM instrumentation lands
                  // tempo: from correction density about verbosity.
                  obs.tempo =
                    state.lastUserIntent === "correction" && state.lastUserText
                      ? 0.3
                      : null;
                  const alpha = brainCfg.traitLearningRate ?? 0.02;
                  const { vector, results } = updateTraits(traits, obs, alpha);
                  await saveTraits(store, vector);
                  // Emit trait.drift for every trait that moved + boundary self_model rows.
                  for (const r of results) {
                    if (Math.abs(r.delta) > 0) {
                      emit("trait.drift", {
                        trait: r.name,
                        before: Number(r.before.toFixed(4)),
                        after: Number(r.after.toFixed(4)),
                        delta: Number(r.delta.toFixed(4)),
                        observed: r.observed,
                        boundary: r.crossedBoundary,
                      });
                    }
                    if (r.crossedBoundary) {
                      try {
                        await store.store({
                          content: `My ${r.name} trait drifted from ${r.before.toFixed(2)} to ${r.after.toFixed(2)} this session${r.observed !== null ? ` (observed ${r.observed.toFixed(2)})` : " (no evidence — pulled toward baseline)"}.`,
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
                            source: "trait-drift",
                          } as Record<string, unknown>,
                        });
                      } catch {
                        // Fire-safe — boundary self_model must never break idle.
                      }
                    }
                  }
                  // Flush the trait.drift events (detached).
                  await flush(store).catch(() => {});
                } catch (traitErr) {
                  // Fire-safe — trait drift must never break session.idle.
                }
              }
              // Synthetic-self Phase 11: valence + persistent affect. OPT-IN
              // — gated on brain.affect (default false). Runs once per session
              // at idle on the deliberative path (ADR-010). Records per-domain
              // valence/arousal from this session's outcomes (failures ->
              // negative valence + high arousal). Never drives tone of voice.
              const affectCfg = (state.config as { brain?: { affect?: boolean } }).brain;
              if (affectCfg?.affect === true) {
                try {
                  // Determine the domain from the last tool capture (if any).
                  // Domains come from memory.domain; for a session without a
                  // clear domain signal, we skip affect recording (no domain).
                  const tc = lastTcForPostDelta;
                  const domain = tc?.filePath ? inferDomainFromPath(tc.filePath) : null;
                  if (domain) {
                    // Failure -> negative valence + high arousal; success -> positive + low.
                    const isError = tc?.isError ?? false;
                    const surprise = state.lastPredictionOutcome?.surprise ?? 0;
                    const valence = isError ? -0.7 - 0.3 * surprise : 0.4 - 0.3 * surprise;
                    const arousal = isError ? 0.7 + 0.3 * surprise : 0.2 + 0.3 * surprise;
                    const recorded = await recordAffect(store, domain, { valence, arousal });
                    // Synthetic-self Phase 11: emit affect.record brain event
                    // (observation-only — self-gates on ring.enabled). Fire-safe.
                    if (recorded) {
                      try {
                        emit(
                          "affect.record",
                          { domain, valence: recorded.valence, arousal: recorded.arousal, n: recorded.n },
                          state.sessionId ?? undefined,
                        );
                      } catch {
                        // Fire-safe — telemetry must never break session.idle.
                      }
                    }
                  }
                  // Sustained negative valence feeds caution trait (if traits on).
                  if (brainCfg?.traits === true && domain) {
                    const affectState = await loadAffect(store);
                    const domainAffect = affectState[domain];
                    if (isSustainedNegative(domainAffect)) {
                      // Feed caution: a sustained-negative domain nudges caution up.
                      try {
                        const traits = await loadTraits(store);
                        const { vector } = updateTraits(traits, { caution: 0.65 }, brainCfg.traitLearningRate ?? 0.02);
                        await saveTraits(store, vector);
                      } catch {
                        // Fire-safe.
                      }
                    }
                  }
                } catch (affectErr) {
                  // Fire-safe — affect must never break session.idle.
                }
              }
            })().catch((error) =>
              log(
                "error",
                `evaluateDelta failed: ${error instanceof Error ? error.message : String(error)}`,
              ),
            );
          }
        }

        try {
          // Ensure config is loaded (getStore initializes state.config) before
          // deciding whether auto-summarization applies.
          await getStore();
          const config = state.config as {
            autoSummarize?: boolean;
            summaryProvider?: SummaryProviderConfig;
          };
          if (!config.autoSummarize || !config.summaryProvider) {
            await log("info", "Session idle — summarization skipped (no provider configured)");
            return;
          }
          const sessionID = (event as { properties?: { sessionID?: string } })
            .properties?.sessionID;
          if (!sessionID) {
            await log("info", "Session idle — summarization skipped (no session id)");
            return;
          }

          // ----- Detached reflective summarization (fire-and-forget) -----
          // The LLM call can take seconds; it must never block this handler
          // or a subsequent session.created. All work runs on a detached
          // promise and any failure is logged, never thrown out of the hook.
          void (async () => {
            try {
              const store = await getStore();
              const provider = config.summaryProvider!;
              const messages = (await fetchSessionMessages(ctx, sessionID)) ?? [];
              const alreadyDone =
                state.summarizedUpTo.get(sessionID) ?? (await loadSummarizedUpTo(store, sessionID));
              const fresh = messages.slice(alreadyDone);
              if (!isSubstantive(fresh)) {
                await log(
                  "info",
                  "Session idle — summarization skipped (no substantive transcript)",
                );
                return;
              }
              if (alreadyDone > 0 && fresh.length < RESUMMARIZE_AFTER_MESSAGES) {
                await log("debug", "Session idle — summarization skipped (too little is new)");
                return;
              }
              // Claimed before the call so an overlapping idle can't repeat it.
              state.summarizedUpTo.set(sessionID, messages.length);
              let response: string;
              try {
                response = await callSummaryProvider(
                  provider,
                  buildSummarizationPrompt(formatTranscript(fresh)),
                );
              } catch (error) {
                state.summarizedUpTo.set(sessionID, alreadyDone); // retry next time
                throw error;
              }
              await saveSummarizedUpTo(store, sessionID, messages.length);
              const memories = parseSummarizationResponse(response);
              if (memories.length === 0) {
                await log("info", "Session idle — LLM returned no parseable memories");
                return;
              }
              for (const m of memories) {
                await store.store({
                  content: m.content,
                  type: m.type,
                  scope: "project",
                  confidence: m.confidence,
                  tags: [...m.tags, "auto-summarized"],
                });
              }
              await log(
                "info",
                `Session idle — stored ${memories.length} auto-summarized memories`,
              );
            } catch (error) {
              await log(
                "error",
                `Session summarize failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          })();
        } catch (error) {
          await log(
            "error",
            `Session summarize failed: ${error instanceof Error ? error.message : String(error)}`,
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
    // no-match calls (no match → the learned success rate, an in-RAM lookup).
    // Gated ONLY on brain.predictionError !== false, independent of the
    // reflex/inhibition gates — a user who turns off warn notes still gets
    // prediction-error learning.
    //
    // Synthetic-brain Phase 4a: rewrite + block. The inhibition ceiling
    // (brain.inhibition) controls the max action: "warn" (default, Phase 1
    // behavior), "rewrite" (mutate output.args), "block" (throw + set
    // lastBlock for override detection). Override = same call retried →
    // confidence decrement (in-RAM + DB) → extinction.
    "tool.execute.before": (
      input: { tool: string; args?: Record<string, unknown> },
      output: { args?: Record<string, unknown> },
    ) => {
      // Phase 0 probe: record fire.
      recordHookFired(getStore, state.probe, "tool.execute.before");

      const brainConfig = state.config as {
        brain?: {
          reflex?: boolean;
          inhibition?: string;
          predictionError?: boolean;
        };
      };

      const inhibition: InhibitionLevel =
        (brainConfig.brain?.inhibition as InhibitionLevel) ?? "warn";

      // ----- Phase 4a: Override detection (R1-C1, R1-C3) -----
      // Check if the model retried the same call that was just blocked.
      // Uses UNTRUNCATED argsKey (R1-C3) — hashArgs truncates at 200 chars.
      const currentArgs = input.args ?? output.args ?? {};
      const currentArgsKey = safeArgsKey(currentArgs);
      const expectedRate = successRate(state.outcomeStats, { tool: input.tool, args: currentArgs });

      if (state.lastBlock && state.lastBlock.tool === input.tool && state.lastBlock.argsKey === currentArgsKey) {
        // Override: the model retried the blocked call (the "exception").
        const blocked = state.lastBlock;
        state.lastBlock = null; // consume

        // Detached: metric + DB confidence decrement + in-RAM extinction (R1-C2 + R2-C1).
        const memId = blocked.memoryId;
        const newConfidence = Math.max(0, blocked.confidence - OVERRIDE_CONFIDENCE_DEC);
        if (state.reflexCache) {
          decrementRuleConfidence(state.reflexCache, memId, OVERRIDE_CONFIDENCE_DEC);
        }
        void (async () => {
          try {
            const store = await getStore();
            await store.recordMetric(`reflex_override:${memId}`, 1, state.sessionId ?? undefined);
            await store.update(memId, { confidence: newConfidence }).catch(() => {});
          } catch {
            // Fire-safe.
          }
        })();
        // Synthetic-self Phase 8: emit reflex.override (observation-only).
        emit(
          "reflex.override",
          { memoryId: memId, tool: input.tool },
          state.sessionId ?? undefined,
        );

        // Skip inhibition (decideAction NOT called). Still run predict+stash
        // (the retried call is real — tool.execute.after will classify it).
        // matchCall called ONLY to get the rule for prediction (R1-C1 step 6).
        if (brainConfig.brain?.predictionError !== false) {
          const cache = state.reflexCache;
          const rule = cache && cache.rules.length > 0
            ? matchCall(cache, { tool: input.tool, args: currentArgs })
            : null;
          const prediction = predictOutcome(rule, expectedRate);
          const callId = `${input.tool}:${hashArgs(currentArgs)}:${state.predictionCounter++}`;
          state.pendingPredictions.set(callId, prediction);
          // Synthetic-self Phase 8: emit predict.made (observation-only).
          emit(
            "predict.made",
            { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
            state.sessionId ?? undefined,
          );
        }
        return; // call proceeds without inhibition
      }

      // Not an override — clear any stale lastBlock (a different call means
      // the model learned; the block is consumed).
      state.lastBlock = null;

      // ----- Normal inhibition path -----
      // C1: compute cache + rule WITHOUT the early returns that would make
      // predictOutcome(null) dead code. Cold cache → rule = null.
      const cache = state.reflexCache;
      const rule =
        cache && cache.rules.length > 0
          ? matchCall(cache, { tool: input.tool, args: input.args ?? output.args })
          : null;

      // Phase 4a: decide the action from config ceiling + rule capabilities.
      // brain.reflex !== false is implicitly preserved: reflex:false → cache
      // never built → rule=null → decideAction returns "none" (R1-N2).
      const action = decideAction(rule, inhibition);

      if (action === "block" && rule) {
        // Block: set lastBlock, record metric (detached BEFORE throw), then throw.
        state.lastBlock = {
          tool: input.tool,
          argsKey: currentArgsKey,
          memoryId: rule.memoryId,
          confidence: rule.confidence,
        };
        // Synthetic-self Phase 8: emit reflex.block (observation-only, before throw).
        emit(
          "reflex.block",
          { memoryId: rule.memoryId, tool: input.tool, note: rule.note },
          state.sessionId ?? undefined,
        );
        void (async () => {
          try {
            const store = await getStore();
            await store.recordMetric(
              `reflex_block:${rule.memoryId}`,
              1,
              state.sessionId ?? undefined,
            );
          } catch {
            // Fire-safe.
          }
        })();
        // Phase 2: still stash a prediction for this call (the block may be
        // overridden; if so, the outcome is classified). This must happen
        // BEFORE the throw.
        if (brainConfig.brain?.predictionError !== false) {
          const prediction = predictOutcome(rule, expectedRate);
          const callId = `${input.tool}:${hashArgs(currentArgs)}:${state.predictionCounter++}`;
          state.pendingPredictions.set(callId, prediction);
          emit(
            "predict.made",
            { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
            state.sessionId ?? undefined,
          );
        }
        throw new Error(blockMessage(rule));
      }

      if (action === "rewrite" && rule?.rewrite) {
        // Rewrite: mutate output.args in place.
        const origArgs = output.args ?? input.args ?? {};
        const rewritten = rule.rewrite(origArgs);
        if (rewritten !== origArgs) {
          // The rewrite fn changed the args — apply the mutation.
          output.args = rewritten;
          // Synthetic-self Phase 8: emit reflex.rewrite (observation-only).
          emit(
            "reflex.rewrite",
            { memoryId: rule.memoryId, tool: input.tool, note: rule.note },
            state.sessionId ?? undefined,
          );
          void (async () => {
            try {
              const store = await getStore();
              await store.recordMetric(
                `reflex_rewrite:${rule.memoryId}`,
                1,
                state.sessionId ?? undefined,
              );
            } catch {
              // Fire-safe.
            }
          })();
          state.pendingWarnNote = `[realmemory reflex] Rewrote args: ${rule.note}`;
        } else {
          // Rewrite was a no-op (from not present — R1-N6). Fall back to warn.
          state.pendingWarnNote = `[realmemory reflex] ${rule.note}`;
          emit(
            "reflex.fire",
            { memoryId: rule.memoryId, tool: input.tool, note: rule.note, action: "warn-fallback" },
            state.sessionId ?? undefined,
          );
          void (async () => {
            try {
              const store = await getStore();
              await store.recordMetric(
                `reflex_fire:${rule.memoryId}`,
                1,
                state.sessionId ?? undefined,
              );
            } catch {
              // Fire-safe.
            }
          })();
        }
      } else if (action === "warn" && rule) {
        // Warn: today's Phase 1 behavior (regression-free).
        state.pendingWarnNote = `[realmemory reflex] ${rule.note}`;
        // Synthetic-self Phase 8: emit reflex.fire (observation-only).
        emit(
          "reflex.fire",
          { memoryId: rule.memoryId, tool: input.tool, note: rule.note, action: "warn" },
          state.sessionId ?? undefined,
        );
        void (async () => {
          try {
            const store = await getStore();
            await store.recordMetric(
              `reflex_fire:${rule.memoryId}`,
              1,
              state.sessionId ?? undefined,
            );
          } catch {
            // Fire-safe — never throw out of the reflex path.
          }
        })();
      }

      // Phase 2: predict + stash. Reflex path — cache-only, no I/O (ADR-010).
      // Gated ONLY on brain.predictionError !== false, so it runs for BOTH
      // match and no-match calls. Deliberately independent of the
      // reflex/inhibition gates. Runs AFTER inhibition actions (the prediction
      // is about the call as proposed — for rewrite, the ORIGINAL args, not
      // the corrected ones).
      if (brainConfig.brain?.predictionError !== false) {
        const prediction = predictOutcome(rule, expectedRate); // null-safe
        const callId = `${input.tool}:${hashArgs(input.args ?? output.args)}:${state.predictionCounter++}`;
        state.pendingPredictions.set(callId, prediction);
        // Synthetic-self Phase 8: emit predict.made (normal path — observation-only).
        emit(
          "predict.made",
          { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
          state.sessionId ?? undefined,
        );
      }
    },

    // On tool execution: learn from failures (auto-capture, default true) +
    // synthetic-brain Phase 2: prediction error (surprise-driven encoding).
    // An ordinary success writes nothing.
    // Non-blocking: the handler resolves immediately and all store work (DB
    // init + write) runs on a detached promise, so a slow write never blocks
    // the tool loop. Errors are logged, never thrown out of the handler.
    "tool.execute.after": (
      input: { tool: string; args?: Record<string, unknown> },
      output: { args?: Record<string, unknown>; output?: unknown; metadata?: unknown },
    ) => {
      // Phase 0 probe: record fire before any config gate.
      recordHookFired(getStore, state.probe, "tool.execute.after");

      const captureConfig = state.config as { autoCapture?: boolean } | null;
      const brainConfig = state.config as {
        brain?: { predictionError?: boolean };
      };

      // C2: dual-gate early return. Only short-circuit the WHOLE handler when
      // BOTH the legacy auto-capture AND the prediction-error loop are
      // explicitly disabled. This preserves the fast no-op when both are off,
      // but ensures prediction-error runs even when autoCapture is false.
      if (
        captureConfig?.autoCapture === false &&
        brainConfig.brain?.predictionError === false
      )
        return;

      void (async () => {
        try {
          const store = await getStore();
          // Accept args from either position: the real OpenCode runtime passes
          // them on `input.args`; older callers/tests used `output.args`.
          const args: Record<string, unknown> = input?.args ?? output?.args ?? {};
          const command = typeof args.command === "string" ? args.command : null;
          const filePath = typeof args.filePath === "string" ? args.filePath : null;
          const call = { tool: input.tool, args };
          const text = String(output?.output ?? "");
          const exit = (output?.metadata as { exit?: unknown } | undefined)?.exit;
          const actual = classifyOutcome(input.tool, output?.output, isErrorResult, {
            exit: typeof exit === "number" ? exit : null,
            command: command ?? undefined,
          });

          const autoCapture = captureConfig?.autoCapture !== false;
          const predictionError = brainConfig.brain?.predictionError !== false;
          const reflexEnabled =
            (state.config as { brain?: { reflex?: boolean } }).brain?.reflex !== false;

          // Brain-loop capture: remember the tool outcome this turn so
          // classifyIntent can see it on the next user message. In RAM only.
          const isConfigRead =
            input.tool === "read" && filePath !== null && isConfigOrSchemaFile(filePath);
          if (autoCapture && (isConfigRead || (input.tool === "bash" && !actual.success))) {
            state.lastToolCapture = {
              tool: input.tool,
              ...(command !== null ? { command } : {}),
              ...(filePath !== null ? { filePath } : {}),
              isError: !actual.success,
              timestamp: Date.now(),
            };
          }

          // ----- Synthetic-brain Phase 2: compare with the prediction -----
          // Deliberative path (detached — INV-017). Gated on
          // brain.predictionError !== false, independent of autoCapture.
          let prediction: Prediction | null = null;
          let surprise = 0;
          const failedBefore = hasFailedBefore(state.outcomeStats, call);
          if (predictionError) {
            // C4: match the EXACT call via the full tool:argsHash: prefix.
            // tool.execute.after receives the same args as tool.execute.before,
            // so a full-prefix match disambiguates interleaved same-tool calls.
            // Fall back to most-recent-for-tool only when no hash matches.
            const callId = consumePrediction(
              state.pendingPredictions,
              input.tool,
              input.args ?? output?.args,
            );
            if (callId) {
              prediction = state.pendingPredictions.get(callId)!;
              state.pendingPredictions.delete(callId);
              surprise = computeSurprise(prediction, actual);
              const bin = surpriseBin(surprise);
              // Synthetic-self Phase 8: emit predict.resolved (observation-only).
              emit(
                "predict.resolved",
                { tool: input.tool, willSucceed: prediction.willSucceed, actualSuccess: actual.success, surprise, bin, callId },
                state.sessionId ?? undefined,
              );
              await store.recordMetric(
                `prediction_error:${bin}`,
                1,
                state.sessionId ?? undefined,
              );
            }
            recordOutcome(state.outcomeStats, call, actual.success);
          }

          const encode = prediction !== null && shouldEncode(surprise);
          let encodedMemoryId: string | null = null;
          let weakened = 0;

          if (!actual.success) {
            // ----- Failure: one lesson per call that failed -----
            // Auto-capture keeps the error text of failed shell commands;
            // prediction error covers every tool and sets the salience (§4.5).
            const capture = autoCapture && input.tool === "bash";
            if (capture || encode) {
              const confidence = encode ? 0.4 + 0.4 * surprise : 0.4;
              const [known] = await store.findFailureLessons({ tool: input.tool, command, filePath });
              const lesson = known
                ? await store.update(known.id, {
                    reinforce: true,
                    confidence: Math.max(known.confidence, confidence),
                  })
                : await store.store({
                    content: capture
                      ? `Command failed: ${(command ?? "").slice(0, 200)} → ${text.slice(0, 200)}`
                      : describe(call, actual, prediction!),
                    type: "lesson_learned",
                    scope: "project",
                    confidence,
                    tags: [
                      ...(capture ? ["auto-captured", "bash-error"] : []),
                      ...(encode ? ["prediction-error"] : []),
                    ],
                    metadata: {
                      source: encode ? "prediction-error" : "tool.execute.after",
                      tool: input.tool,
                      command,
                      filePath,
                      ...(capture ? { severity: "medium" } : {}),
                      ...(encode ? { surprise, predicted: prediction } : {}),
                    },
                  });
              if (encode) encodedMemoryId = lesson.id;
              if (!known && (state.config as { autoRelate?: boolean }).autoRelate !== false) {
                void store.maybeRelate(lesson.id, lesson.content, lesson.type).catch(() => {});
              }
              // Synthetic-self Phase 8: observation-only.
              if (known) {
                emit(
                  "encode.reinforced",
                  { memoryId: lesson.id, tool: input.tool },
                  state.sessionId ?? undefined,
                );
              } else {
                emit(
                  "encode.stored",
                  { memoryId: lesson.id, type: "lesson_learned", tool: input.tool, ...(command ? { command } : {}), surprise },
                  state.sessionId ?? undefined,
                );
              }
              // Strong surprise → immediate reflex on the next call. A rule
              // already in the cache picks up its new weight.
              const cached = state.reflexCache?.rules.some((r) => r.memoryId === lesson.id);
              if (reflexEnabled && state.reflexCache && (surprise > 0.7 || cached)) {
                refreshRule(state.reflexCache, lesson);
              }
              await log("debug", `Failure lesson ${known ? "reinforced" : "stored"} (surprise=${surprise.toFixed(2)})`);
            }
            if (prediction?.sourceMemoryId && !encode && prediction.sourceMemoryId !== encodedMemoryId) {
              // Low surprise: cheaply reinforce the rule that produced the
              // prediction (INV-018 — explicit reinforcement, no new row).
              await store
                .update(prediction.sourceMemoryId, { reinforce: true })
                .catch(() => {});
              // Synthetic-self Phase 8: emit encode.reinforced (observation-only).
              emit(
                "encode.reinforced",
                { memoryId: prediction.sourceMemoryId, tool: input.tool },
                state.sessionId ?? undefined,
              );
            }
          } else if (prediction && (prediction.sourceMemoryId || failedBefore)) {
            // ----- Success after failure: extinction -----
            // The lesson said this exact call fails, and it just didn't. Lessons
            // the agent or user wrote are left alone: `rm -rf` succeeding does
            // not make it safe.
            for (const lesson of await store.findFailureLessons({ tool: input.tool, command, filePath })) {
              const weaker = await store.update(lesson.id, {
                confidence: lesson.confidence * EXTINCTION_FACTOR,
              });
              if (state.reflexCache) refreshRule(state.reflexCache, weaker);
              weakened++;
            }
            if (weakened > 0) {
              await store.recordMetric("lesson_weakened", weakened, state.sessionId ?? undefined);
            }
          }

          if (prediction) {
            // C3: record the outcome for the next turn's correction path.
            state.lastPredictionOutcome = { prediction, actual, surprise, encodedMemoryId };

            // ----- Synthetic-brain Phase 3: stage freshLessons + openPredictions -----
            // C4 fix: freshLessons is a separate sub-slot (assignment, NOT prepend).
            // Same-turn overwrite is intended — two surprising outcomes in one turn
            // leave only the last. The earlier ones are encoded by Phase 2 and surface
            // via queriedLessons on later turns. Do NOT "fix" into an append.
            if (encodedMemoryId) {
              state.workingMemory.freshLessons = {
                content: `- ${describe(call, actual, prediction)}`,
                memoryIds: [encodedMemoryId],
              };
            }
            // C5 fix / 2-C1 fix: stage openPredictions for delivery on the NEXT
            // transform (consume-and-clear at the transform, NOT at chat.message).
            // Only a wrong prediction is worth telling the agent about.
            if (prediction.willSucceed !== actual.success && (encodedMemoryId || weakened > 0)) {
              state.workingMemory.openPredictions = {
                content: `**Prediction error** (${input.tool}): expected ${prediction.willSucceed ? "success" : "failure"}, observed ${actual.success ? "success" : "error"} (surprise=${surprise.toFixed(2)})`,
                memoryIds: encodedMemoryId ? [encodedMemoryId] : [],
              };
            }
          }
        } catch (error) {
          await log(
            "error",
            `Auto-capture/prediction failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        // Synthetic-self Phase 8: flush the brain event ring after each tool
        // call (detached — this whole block runs detached per INV-017).
        // Fire-safe: getStore may throw on a bad path in test envs; the flush
        // must never reject out of the detached block (unhandled rejection).
        try {
          const flushStore = await getStore();
          await flush(flushStore);
        } catch {
          // Fire-safe — brain events are telemetry, never break the tool loop.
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
    "chat.message": (
      _input: { sessionID?: string },
      output: { message?: { role?: string }; parts?: unknown[] },
    ) => {
      // Phase 0 probe: record fire before any role check.
      recordHookFired(getStore, state.probe, "chat.message");

      if (output?.message?.role !== "user") return;
      const content = extractUserText(output?.parts ?? []);
      if (!content) return;

      // Reset per-turn injection state (new user message starts a new turn).
      // C2 fix: do NOT clear lastToolCapture here — it survives from the prior
      // turn's tool.execute.after through classifyIntent and evaluateDelta.
      state.lastInjectedMemoryIds = null;
      state.deltaTurnDone = false;

      // C4 fix: gate classification on brainLoop. When disabled, use fixed limit:3 (v0.3.0 behavior).
      const brainLoopEnabled = (state.config as { brainLoop?: boolean }).brainLoop !== false;
      let recallLimit = 3;
      let intent: import("./brain-loop").Intent = "generic";
      if (brainLoopEnabled) {
        intent = classifyIntent(content, "", state.recentUserTexts, state.lastToolCapture);
        state.lastUserText = content;
        state.lastUserIntent = intent;
        recallLimit = dynamicLimit(intent);
        // C4 fix: classify FIRST (check if in buffer), THEN push.
        state.recentUserTexts.push(content);
        if (state.recentUserTexts.length > 5) state.recentUserTexts.shift();
        // Synthetic-self Phase 8: emit perceive.intent (observation-only).
        emit(
          "perceive.intent",
          { intent, textSnippet: content.slice(0, 80) },
          state.sessionId ?? undefined,
        );
      }

      // ----- Synthetic-brain Phase 2: user correction via lastPredictionOutcome -----
      // A user correction is by definition maximal prediction error (§4.5) —
      // the agent's model of what the user wanted was wrong. Consume the last
      // tool-call's prediction outcome (set by tool.execute.after on the prior
      // turn) and force it to surprise=1.0. Coexists with evaluateDelta.
      const brainConfigPred = state.config as {
        brain?: { predictionError?: boolean };
      };
      if (
        intent === "correction" &&
        brainConfigPred.brain?.predictionError !== false &&
        state.lastPredictionOutcome
      ) {
        const outcome = state.lastPredictionOutcome;
        state.lastPredictionOutcome = null; // consume once
        void (async () => {
          try {
            const store = await getStore();
            // The last call failed and was encoded: the correction raises that
            // lesson to max salience. Either way the correction itself is stored
            // once, by evaluateDelta on session.idle.
            if (outcome.encodedMemoryId) {
              await store
                .update(outcome.encodedMemoryId, {
                  reinforce: true,
                  confidence: 0.8, // 0.4 + 0.4 * 1.0
                })
                .catch(() => {});
            }
            await store.recordMetric("prediction_error:high", 1, state.sessionId ?? undefined);
            await log("debug", "Prediction error: user correction recorded");
          } catch (error) {
            await log(
              "error",
              `Prediction-error correction failed: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        })();
      }

      void (async () => {
        try {
          const store = await getStore();
          const config = state.config as {
            recallThreshold?: number;
            maxRecallResults?: number;
          };
          const results = await store.recall({
            query: content,
            scope: "all",
            limit: recallLimit,
            threshold: config.recallThreshold || 0.3,
            traverse: true,
            passive: true,
          });

          // Deduplicate: skip memories already delivered this compaction window.
          const newResults = results.filter(
            (r) => !state.injectedMemoryIds.has(r.memory.id),
          );
          if (newResults.length > 0) {
            newResults.forEach((r) => state.injectedMemoryIds.add(r.memory.id));
            // Phase 3: stage into workingMemory.taskFrame (replaces pendingInjection).
            state.workingMemory.taskFrame = {
              content: formatRecallResults(newResults),
              memoryIds: newResults.map((r) => r.memory.id),
            };
            await log("info", `Auto-recalled ${newResults.length} memories for user message`);
          }

          // ----- Synthetic-brain Phase 3: stage queriedLessons (detached) -----
          // Top-N lesson_learned by weight. Gated on brain.workingMemory.
          // Tool-specific matching is the ReflexCache's job (Phase 1); the
          // working-memory window's active-lessons slot is broader salience-weighted context.
          const brainConfigWM = state.config as { brain?: { workingMemory?: boolean } };
          if (brainConfigWM.brain?.workingMemory !== false) {
            try {
              const lessonResults = await store.search({
                types: ["lesson_learned"],
                scope: "all",
                minWeight: 0.3,
                sortBy: "weight",
                sortOrder: "desc",
                limit: 5,
              });
              if (lessonResults.memories.length > 0) {
                const lessonTexts = lessonResults.memories.map((m) => `- ${m.content.slice(0, 200)}`);
                state.workingMemory.queriedLessons = {
                  content: lessonTexts.join("\n"),
                  memoryIds: lessonResults.memories.map((m) => m.id),
                };
              }
            } catch {
              // Lesson query failure is non-fatal — the slot stays empty.
            }
          }
        } catch (error) {
          await log(
            "error",
            `Message recall failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      })();
    },

    // Delivery mechanism: OpenCode builds the LLM request (system prompt)
    // after a user message is received, so any recall block staged by
    // `session.created` or `chat.message` is appended to the system prompt
    // here. Phase 3: replaced the one-shot pendingInjection with a budgeted,
    // slotted working-memory window rebuilt every turn.
    "experimental.chat.system.transform": (
      _input: unknown,
      output: { system?: string[] },
    ) => {
      // Phase 0 probe — runs on EVERY transform fire, independent of
      // the working-memory window. Sentinel is pushed once per session.
      recordHookFired(getStore, state.probe, "experimental.chat.system.transform");
      const r = pushSentinel(state.probe, output);
      if (r.pushed && !r.assertionOk) {
        recordLandsOutcome(getStore, state.probe, 0);
      }

      if (!Array.isArray(output?.system)) {
        // Defensive: clear pendingWarnNote even on the not-an-array path
        // (C2 fix — matches the old plugin.ts defensive clear).
        state.pendingWarnNote = null;
        return;
      }

      const brainConfig = state.config as {
        brain?: { workingMemory?: boolean; workingMemoryTokens?: number };
      };

      if (brainConfig.brain?.workingMemory === false) {
        // Phase 3 disabled — deliver pendingWarnNote independently (C2 fix).
        // Warn-note delivery is gated by brain.inhibition, NOT brain.workingMemory.
        if (state.pendingWarnNote) {
          // issue #64: merge into the last system element — a pushed element
          // serializes as a second system message.
          appendToSystemLast(output.system, state.pendingWarnNote);
          state.pendingWarnNote = null;
        }
        return;
      }

      // Phase 3: assemble working-memory window
      const { formatted, deliveredMemoryIds } = assembleWorkingMemory(
        state.workingMemory,
        state.pendingWarnNote,
        { workingMemoryTokens: brainConfig.brain?.workingMemoryTokens },
      );

      // Synthetic-self Phase 8: emit wm.assembled (observation-only).
      // Payload: slot memory IDs + token budget + slot occupancy, so the UI's
      // WorkingMemoryWindow panel can render real slot contents against the 800 budget.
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
          deliveredThisTurn: formatted ? true : false,
        },
        state.sessionId ?? undefined,
      );

      if (formatted) {
        // issue #64: merge into the last system element — a pushed element
        // serializes as a second system message.
        appendToSystemLast(output.system, formatted);
        // C3 fix: set lastInjectedMemoryIds from taskFrame IDs ONLY (not the union
        // of all slots). Preserves recall_hit_rate semantics.
        // 2-C6 fix: the chat.message staging-time write of lastInjectedMemoryIds
        // is removed (single writer at delivery — the transform).
        state.lastInjectedMemoryIds = state.workingMemory.taskFrame.memoryIds.slice(-5);
        // Track delivered IDs for the compaction-scoped dedup.
        deliveredMemoryIds.forEach((id) => state.injectedMemoryIds.add(id));
        // 2-C5 fix: record per-slot metrics by passing the slots object.
        // Helper is detached (INV-017), lives in plugin.ts, not exported.
        recordWorkingMemoryMetrics(getStore, state.sessionId, state.workingMemory);
      }

      // 2-C1 fix: consume-and-clear openPredictions after assembly (delivery-then-
      // clear, mirroring pendingInjection). A surprise from turn N's tool loop is
      // delivered on turn N+1's transform and cleared here.
      state.workingMemory.openPredictions = { content: "", memoryIds: [] };

      // Clear pendingWarnNote (consumed by the window — C1 fix: only clear when
      // the window was assembled and the warn note was included in it. If formatted
      // is null AND warn note is non-null, the warn note wasn't delivered — don't clear.)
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
      // Phase 0 probe: record fire.
      recordHookFired(getStore, state.probe, "experimental.session.compacting");

      // Phase 3: clear injectedMemoryIds (re-injectable after compaction) +
      // clear stale slots (force re-query on next chat.message). Keep identity (sticky).
      state.injectedMemoryIds.clear();
      state.workingMemory.taskFrame = { content: "", memoryIds: [] };
      state.workingMemory.queriedLessons = { content: "", memoryIds: [] };
      state.workingMemory.freshLessons = { content: "", memoryIds: [] };
      state.workingMemory.openPredictions = { content: "", memoryIds: [] };

      // Detached hygiene (INV-017). Runs on context compaction.
      void (async () => {
        try {
          const store = await getStore();
          const config = state.config as { compactingIntervalHours?: number };
          const intervalHours = config.compactingIntervalHours ?? 4;
          // Rate-limited decay check (separate from session.created's decay:lastRun).
          const decayRan = await store.maybeDecay("decay:compacting", intervalHours);
          // Synthetic-self Phase 8: emit decay.run (observation-only).
          emit(
            "decay.run",
            { ran: decayRan, intervalHours },
            state.sessionId ?? undefined,
          );
          // Always run dedupPass (it's bounded and idempotent).
          await store.dedupPass();
          // If maybeDecay didn't run (rate-limited), still record bloat ratio.
          await store.recordMetric("memory_bloat_ratio", await store.getBloatRatio());

          // Synthetic-brain Phase 6: schema formation (episodic-to-semantic
          // consolidation). Deliberative path (ADR-010): detached, async.
          // Gated on brain.schemaFormation !== false (default true).
          const brainConfig = state.config as {
            brain?: { schemaFormation?: boolean };
          };
          if (brainConfig.brain?.schemaFormation !== false) {
            const { consolidatePass } = await import("./consolidate");
            const rules = await consolidatePass(
              store,
              state.config as import("./types").MemoryStoreConfig,
            );
            if (rules > 0) {
              await store.recordMetric("schema_formation", rules);
              // Synthetic-self Phase 8: emit consolidate.cluster (observation-only).
              emit(
                "consolidate.cluster",
                { rulesSynthesized: rules },
                state.sessionId ?? undefined,
              );
            }
          }
        } catch (error) {
          await log(
            "error",
            `Compacting hygiene failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        // Synthetic-self Phase 8: flush the brain event ring after compaction hygiene (detached).
        // Fire-safe (same pattern as tool.execute.after flush).
        try {
          const flushStore = await getStore();
          await flush(flushStore);
        } catch {
          // Fire-safe — brain events are telemetry.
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
    "chat.params": (
      _input: { sessionID?: string; agent?: string; model?: unknown; provider?: string },
      output: { temperature?: number; topP?: number; topK?: number; maxOutputTokens?: number },
    ) => {
      recordHookFired(getStore, state.probe, "chat.params");

      const brainConfig = state.config as {
        brain?: { arousalModulation?: boolean; affect?: boolean };
      };
      const arousalOn = brainConfig.brain?.arousalModulation === true;
      const affectOn = brainConfig.brain?.affect === true;
      if (!arousalOn && !affectOn) return;

      if (typeof output.temperature !== "number" || output.temperature <= 0) return;

      let reduction = 0;
      // Phase 5: ephemeral arousal clamp.
      if (arousalOn) {
        const cache = state.reflexCache;
        if (cache && cache.arousal >= AROUSAL_THRESHOLD) {
          reduction += cache.arousal * AROUSAL_TEMP_DELTA;
        }
      }
      // Phase 11: persistent valence clamp. The domain is inferred from the
      // prior turn's tool capture (lastToolCapture survives per the C2 fix).
      if (affectOn) {
        const tc = state.lastToolCapture;
        const domain = tc?.filePath ? inferDomainFromPath(tc.filePath) : null;
        const af = domain ? state.affectState?.[domain] : undefined;
        if (af) {
          reduction += valenceTemperatureReduction(af.valence);
        }
      }
      // Combined ceiling — never reduces by more than 0.15.
      reduction = Math.min(0.15, reduction);
      if (reduction <= 0) return;

      const newTemp = Math.max(0, output.temperature - reduction);
      output.temperature = newTemp;
      // Record metric (detached — INV-017).
      void (async () => {
        try {
          const store = await getStore();
          await store.recordMetric("arousal_modulation", reduction, state.sessionId ?? undefined);
        } catch {
          // Fire-safe.
        }
      })();
    },

    // Synthetic-brain Phase 5: memory notes in tool descriptions.
    // Reflex path (ADR-010): synchronous, cache-only, <5ms. Appends a one-line
    // note from the top reflex rule to the tool's description. Default off
    // (brain.toolDefinitionNotes !== false gate).
    "tool.definition": (
      input: { toolID?: string },
      output: { description?: string },
    ) => {
      recordHookFired(getStore, state.probe, "tool.definition");

      const brainConfig = state.config as {
        brain?: { toolDefinitionNotes?: boolean };
      };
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
          await store.recordMetric(`tool_definition_note:${rule.memoryId}`, 1, state.sessionId ?? undefined);
        } catch {
          // Fire-safe.
        }
      })();
    },
  };
}
