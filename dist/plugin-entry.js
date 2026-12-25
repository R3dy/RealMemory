import {
  appendToSystemLast,
  checkSentinelLanded,
  createProbeState,
  pushSentinel,
  recordHookFired,
  recordLandsOutcome,
  resetProbeForSession,
  resolveHostVersion
} from "./chunk-AJ4CSQNT.js";
import {
  getAffectBias,
  inferDomainFromPath,
  isSustainedNegative,
  loadAffect,
  recordAffect,
  valenceTemperatureReduction
} from "./chunk-UJBYGW3C.js";
import {
  classifyIntent,
  deriveProjectId,
  dynamicLimit,
  evaluateDelta
} from "./chunk-GZJLRVQU.js";
import {
  MemoryStore,
  classifyNoise,
  isObservedFailure,
  loadConfig
} from "./chunk-ZC4CWNN5.js";
import "./chunk-KBPDWWWR.js";
import {
  loadTraits,
  saveTraits,
  updateTraits
} from "./chunk-5H4UUIRU.js";
import "./chunk-B5S5KXU7.js";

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
  "affect.record"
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
var MAX_SEARCH_PAGES = 10;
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
  if (classifyNoise(memory) !== null) return null;
  const metadata = memory.metadata ?? {};
  const command = typeof metadata.command === "string" ? metadata.command : null;
  const filePath = typeof metadata.filePath === "string" ? metadata.filePath : null;
  const observed = isObservedFailure(memory);
  let matcher = null;
  let toolName;
  if (command) {
    toolName = "bash";
    const cmdSubstring = command.slice(0, 100);
    matcher = (call) => {
      if (call.tool !== "bash") return false;
      const callCommand = call.args?.command;
      if (typeof callCommand !== "string") return false;
      return observed ? callCommand.trim() === command.trim() : callCommand.includes(cmdSubstring);
    };
  } else if (filePath) {
    const fileTool = observed && typeof metadata.tool === "string" ? metadata.tool : "read";
    toolName = fileTool;
    const pathSubstring = filePath.slice(0, 200);
    matcher = (call) => {
      if (call.tool !== fileTool) return false;
      const callFilePath = call.args?.filePath;
      if (typeof callFilePath !== "string") return false;
      return observed ? callFilePath === filePath : callFilePath.includes(pathSubstring);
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
  const allMemories = [];
  let usable = 0;
  for (let page = 0; page < MAX_SEARCH_PAGES && usable < SEARCH_LIMIT; page++) {
    const { memories } = await store.search({ ...query, offset: page * SEARCH_LIMIT });
    const real = memories.filter((m) => classifyNoise(m) === null);
    allMemories.push(...real);
    usable += real.length;
    if (memories.length < SEARCH_LIMIT) break;
  }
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
function refreshRule(cache, memory) {
  cache.rules = cache.rules.filter((r) => r.memoryId !== memory.id);
  if (memory.weight < REFLEX_WEIGHT_FLOOR) return;
  const rule = compileRule(memory);
  if (rule) addRule(cache, rule);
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

// src/outcomes.ts
var DEFAULT_SUCCESS_RATE = 0.85;
var PRIOR_STRENGTH = 4;
var MAX_OBSERVATIONS = 50;
var MAX_KEYS = 500;
function emptyOutcomeStats() {
  return { tallies: /* @__PURE__ */ new Map(), unsaved: /* @__PURE__ */ new Map() };
}
function commandFamily(command) {
  const segments = command.trim().split(/\s*(?:&&|;|\n)\s*/).filter(Boolean);
  const main = segments.find((s) => !/^(?:cd|export|source|\.|set)(?:\s|$)/.test(s)) ?? segments[0] ?? "";
  const words = main.split(/\s+/).filter((w) => !/^[A-Za-z_]\w*=/.test(w));
  const program = (words[0] ?? "").slice(0, 60);
  const next = words[1] ?? "";
  const hasSubcommand = /^[a-z][a-z:-]{0,30}$/i.test(next);
  return hasSubcommand ? `${program} ${next}` : program;
}
function keysFor(call) {
  const command = call.args?.command;
  return typeof command === "string" && command.trim() ? [call.tool, `${call.tool} ${commandFamily(command)}`] : [call.tool];
}
function successRate(stats, call) {
  let rate = DEFAULT_SUCCESS_RATE;
  for (const key of keysFor(call)) {
    const t = stats.tallies.get(key);
    if (t) rate = (t.ok + rate * PRIOR_STRENGTH) / (t.ok + t.failed + PRIOR_STRENGTH);
  }
  return rate;
}
function hasFailedBefore(stats, call) {
  const keys = keysFor(call);
  return (stats.tallies.get(keys[keys.length - 1])?.failed ?? 0) > 0;
}
function bump(map, key, add) {
  const t = map.get(key) ?? { ok: 0, failed: 0 };
  let ok = t.ok + add.ok;
  let failed = t.failed + add.failed;
  while (ok + failed > MAX_OBSERVATIONS) {
    ok /= 2;
    failed /= 2;
  }
  map.delete(key);
  map.set(key, { ok, failed });
  if (map.size > MAX_KEYS) map.delete(map.keys().next().value);
}
function recordOutcome(stats, call, success) {
  const add = { ok: success ? 1 : 0, failed: success ? 0 : 1 };
  for (const key of keysFor(call)) {
    bump(stats.tallies, key, add);
    bump(stats.unsaved, key, add);
  }
}
function metaKey(projectId) {
  return `outcomes:v1:${projectId ?? "default"}`;
}
function parseTallies(raw) {
  const out = /* @__PURE__ */ new Map();
  if (!raw) return out;
  try {
    for (const [key, value] of Object.entries(JSON.parse(raw))) {
      if (!Array.isArray(value)) continue;
      const [ok, failed] = value;
      if (typeof ok === "number" && typeof failed === "number" && ok >= 0 && failed >= 0) {
        out.set(key, { ok, failed });
      }
    }
  } catch {
  }
  return out;
}
async function syncOutcomeStats(store, stats, projectId) {
  const key = metaKey(projectId);
  const pending = stats.unsaved;
  stats.unsaved = /* @__PURE__ */ new Map();
  try {
    const merged = parseTallies(await store.getMeta(key));
    for (const [k, t] of pending) bump(merged, k, t);
    if (pending.size > 0) {
      const json = Object.fromEntries([...merged].map(([k, t]) => [k, [t.ok, t.failed]]));
      await store.setMeta(key, JSON.stringify(json));
    }
    for (const [k, t] of stats.unsaved) bump(merged, k, t);
    stats.tallies = merged;
  } catch (error) {
    for (const [k, t] of pending) bump(stats.unsaved, k, t);
    throw error;
  }
}

// src/predict.ts
function predictOutcome(matchedRule, expectedRate = DEFAULT_SUCCESS_RATE) {
  if (matchedRule) {
    return {
      willSucceed: false,
      confidence: matchedRule.confidence,
      sourceMemoryId: matchedRule.memoryId
    };
  }
  const willSucceed = expectedRate >= 0.5;
  return {
    willSucceed,
    confidence: willSucceed ? expectedRate : 1 - expectedRate,
    sourceMemoryId: null
  };
}
var EXIT_ONE_IS_AN_ANSWER = /^(?:e?grep|fgrep|rg|ag|diff|cmp|test|\[|\[\[|which|pgrep|git\s+(?:diff|grep))(?:\s|$)/;
function exitIsAnswer(exit, output, command) {
  if (exit !== 1) return false;
  if (/^(?:\(no output\))?$/.test(output.trim())) return true;
  const last = command.trim().split(/\s*(?:&&|\|\||;|\||\n)\s*/).pop() ?? "";
  return EXIT_ONE_IS_AN_ANSWER.test(last);
}
function classifyOutcome(tool, output, isErrorResult2, shell = {}) {
  if (tool === "bash") {
    const text = String(output ?? "");
    if (typeof shell.exit === "number") {
      return { success: shell.exit === 0 || exitIsAnswer(shell.exit, text, shell.command ?? "") };
    }
    return { success: !isErrorResult2(text) };
  }
  if (output instanceof Error) {
    return { success: false };
  }
  if (typeof output === "string" && /^\s*error:/i.test(output)) {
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
function describe(call, actual, prediction) {
  const args = call.args ?? {};
  const detail = args.command ?? args.filePath ?? "";
  const detailTrunc = detail.slice(0, 200);
  const expected = prediction.willSucceed ? "success" : "failure";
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
var VALID_TYPES = /* @__PURE__ */ new Set([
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
  if (typeof obj.type !== "string" || !VALID_TYPES.has(obj.type)) {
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
function formatRecallResults(results) {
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
function extractUserText(parts) {
  if (!Array.isArray(parts)) return "";
  return parts.filter(
    (p) => p?.type === "text" && typeof p?.text === "string" && p.text.length > 0 && p.synthetic !== true && p.ignored !== true
  ).map((p) => p.text).join("\n").trim();
}
async function fetchSessionMessages(ctx, sessionID) {
  const client = ctx.client;
  if (typeof client?.session?.messages !== "function") return null;
  let data;
  try {
    data = (await client.session.messages({ path: { id: sessionID } }))?.data;
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const messages = [];
  for (const item of data) {
    const text = extractUserText(Array.isArray(item?.parts) ? item.parts : []);
    if (!text) continue;
    const role = item?.info?.role;
    messages.push({ role: typeof role === "string" ? role : "unknown", text });
  }
  return messages;
}
function formatTranscript(messages) {
  return messages.map((m) => `${m.role}: ${m.text}`).join("\n");
}
function isSubstantive(messages) {
  return messages.length >= 3 && formatTranscript(messages).length >= 100;
}
var RESUMMARIZE_AFTER_MESSAGES = 10;
var SUMMARIZED_META_KEY = "summarized:v1";
var MAX_SUMMARIZED_SESSIONS = 200;
async function readSummarized(store) {
  try {
    const raw = await store.getMeta(SUMMARIZED_META_KEY);
    const entries = Object.entries(JSON.parse(raw ?? "{}"));
    return new Map(entries.filter((e) => typeof e[1] === "number"));
  } catch {
    return /* @__PURE__ */ new Map();
  }
}
async function loadSummarizedUpTo(store, sessionID) {
  return (await readSummarized(store)).get(sessionID) ?? 0;
}
async function saveSummarizedUpTo(store, sessionID, count) {
  const all = await readSummarized(store);
  all.delete(sessionID);
  all.set(sessionID, count);
  const recent = [...all].slice(-MAX_SUMMARIZED_SESSIONS);
  await store.setMeta(SUMMARIZED_META_KEY, JSON.stringify(Object.fromEntries(recent)));
}
var EXTINCTION_FACTOR = 0.6;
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
    outcomeStats: emptyOutcomeStats(),
    summarizedUpTo: /* @__PURE__ */ new Map(),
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
        await syncOutcomeStats(store, state.outcomeStats, state.config?.projectId).catch(() => {
        });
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
        const created = event?.properties;
        const sid = created?.sessionID ?? created?.info?.id;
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
            traverse: true,
            passive: true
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
                  async () => {
                    const messages = await fetchSessionMessages(ctx, idleSid);
                    return messages && messages.map((m) => `${m.role}: ${m.text.replace(/\n/g, " ")}`).join("\n");
                  }
                );
              } catch {
              }
            })().catch(() => {
            });
          }
        }
        void getStore().then((store) => syncOutcomeStats(store, state.outcomeStats, state.config?.projectId)).catch(() => {
        });
        if (state.config.brainLoop !== false) {
          if (state.deltaTurnDone) {
            state.deltaTurnDone = false;
          } else {
            void (async () => {
              const store = await getStore();
              let assistantText = "";
              const idleSid2 = event?.properties?.sessionID;
              if (idleSid2) {
                const messages = await fetchSessionMessages(ctx, idleSid2);
                assistantText = messages?.filter((m) => m.role === "assistant").pop()?.text ?? "";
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
                  lastPredictionOutcome: state.lastPredictionOutcome,
                  lastBlock: state.lastBlock,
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
              const messages = await fetchSessionMessages(ctx, sessionID) ?? [];
              const alreadyDone = state.summarizedUpTo.get(sessionID) ?? await loadSummarizedUpTo(store, sessionID);
              const fresh = messages.slice(alreadyDone);
              if (!isSubstantive(fresh)) {
                await log(
                  "info",
                  "Session idle \u2014 summarization skipped (no substantive transcript)"
                );
                return;
              }
              if (alreadyDone > 0 && fresh.length < RESUMMARIZE_AFTER_MESSAGES) {
                await log("debug", "Session idle \u2014 summarization skipped (too little is new)");
                return;
              }
              state.summarizedUpTo.set(sessionID, messages.length);
              let response;
              try {
                response = await callSummaryProvider(
                  provider,
                  buildSummarizationPrompt(formatTranscript(fresh))
                );
              } catch (error) {
                state.summarizedUpTo.set(sessionID, alreadyDone);
                throw error;
              }
              await saveSummarizedUpTo(store, sessionID, messages.length);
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
    "tool.execute.before": (input, output) => {
      recordHookFired(getStore, state.probe, "tool.execute.before");
      const brainConfig = state.config;
      const inhibition = brainConfig.brain?.inhibition ?? "warn";
      const currentArgs = input.args ?? output.args ?? {};
      const currentArgsKey = safeArgsKey(currentArgs);
      const expectedRate = successRate(state.outcomeStats, { tool: input.tool, args: currentArgs });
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
          const prediction = predictOutcome(rule2, expectedRate);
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
          const prediction = predictOutcome(rule, expectedRate);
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
        const prediction = predictOutcome(rule, expectedRate);
        const callId = `${input.tool}:${hashArgs(input.args ?? output.args)}:${state.predictionCounter++}`;
        state.pendingPredictions.set(callId, prediction);
        emit(
          "predict.made",
          { tool: input.tool, willSucceed: prediction.willSucceed, confidence: prediction.confidence, callId },
          state.sessionId ?? void 0
        );
      }
    },
    // On tool execution: learn from failures (auto-capture, default true) +
    // synthetic-brain Phase 2: prediction error (surprise-driven encoding).
    // An ordinary success writes nothing.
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
          const command = typeof args.command === "string" ? args.command : null;
          const filePath = typeof args.filePath === "string" ? args.filePath : null;
          const call = { tool: input.tool, args };
          const text = String(output?.output ?? "");
          const exit = output?.metadata?.exit;
          const actual = classifyOutcome(input.tool, output?.output, isErrorResult, {
            exit: typeof exit === "number" ? exit : null,
            command: command ?? void 0
          });
          const autoCapture = captureConfig?.autoCapture !== false;
          const predictionError = brainConfig.brain?.predictionError !== false;
          const reflexEnabled = state.config.brain?.reflex !== false;
          const isConfigRead = input.tool === "read" && filePath !== null && isConfigOrSchemaFile(filePath);
          if (autoCapture && (isConfigRead || input.tool === "bash" && !actual.success)) {
            state.lastToolCapture = {
              tool: input.tool,
              ...command !== null ? { command } : {},
              ...filePath !== null ? { filePath } : {},
              isError: !actual.success,
              timestamp: Date.now()
            };
          }
          let prediction = null;
          let surprise = 0;
          const failedBefore = hasFailedBefore(state.outcomeStats, call);
          if (predictionError) {
            const callId = consumePrediction(
              state.pendingPredictions,
              input.tool,
              input.args ?? output?.args
            );
            if (callId) {
              prediction = state.pendingPredictions.get(callId);
              state.pendingPredictions.delete(callId);
              surprise = computeSurprise(prediction, actual);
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
            }
            recordOutcome(state.outcomeStats, call, actual.success);
          }
          const encode = prediction !== null && shouldEncode(surprise);
          let encodedMemoryId = null;
          let weakened = 0;
          if (!actual.success) {
            const capture = autoCapture && input.tool === "bash";
            if (capture || encode) {
              const confidence = encode ? 0.4 + 0.4 * surprise : 0.4;
              const [known] = await store.findFailureLessons({ tool: input.tool, command, filePath });
              const lesson = known ? await store.update(known.id, {
                reinforce: true,
                confidence: Math.max(known.confidence, confidence)
              }) : await store.store({
                content: capture ? `Command failed: ${(command ?? "").slice(0, 200)} \u2192 ${text.slice(0, 200)}` : describe(call, actual, prediction),
                type: "lesson_learned",
                scope: "project",
                confidence,
                tags: [
                  ...capture ? ["auto-captured", "bash-error"] : [],
                  ...encode ? ["prediction-error"] : []
                ],
                metadata: {
                  source: encode ? "prediction-error" : "tool.execute.after",
                  tool: input.tool,
                  command,
                  filePath,
                  ...capture ? { severity: "medium" } : {},
                  ...encode ? { surprise, predicted: prediction } : {}
                }
              });
              if (encode) encodedMemoryId = lesson.id;
              if (!known && state.config.autoRelate !== false) {
                void store.maybeRelate(lesson.id, lesson.content, lesson.type).catch(() => {
                });
              }
              if (known) {
                emit(
                  "encode.reinforced",
                  { memoryId: lesson.id, tool: input.tool },
                  state.sessionId ?? void 0
                );
              } else {
                emit(
                  "encode.stored",
                  { memoryId: lesson.id, type: "lesson_learned", tool: input.tool, ...command ? { command } : {}, surprise },
                  state.sessionId ?? void 0
                );
              }
              const cached = state.reflexCache?.rules.some((r) => r.memoryId === lesson.id);
              if (reflexEnabled && state.reflexCache && (surprise > 0.7 || cached)) {
                refreshRule(state.reflexCache, lesson);
              }
              await log("debug", `Failure lesson ${known ? "reinforced" : "stored"} (surprise=${surprise.toFixed(2)})`);
            }
            if (prediction?.sourceMemoryId && !encode && prediction.sourceMemoryId !== encodedMemoryId) {
              await store.update(prediction.sourceMemoryId, { reinforce: true }).catch(() => {
              });
              emit(
                "encode.reinforced",
                { memoryId: prediction.sourceMemoryId, tool: input.tool },
                state.sessionId ?? void 0
              );
            }
          } else if (prediction && (prediction.sourceMemoryId || failedBefore)) {
            for (const lesson of await store.findFailureLessons({ tool: input.tool, command, filePath })) {
              const weaker = await store.update(lesson.id, {
                confidence: lesson.confidence * EXTINCTION_FACTOR
              });
              if (state.reflexCache) refreshRule(state.reflexCache, weaker);
              weakened++;
            }
            if (weakened > 0) {
              await store.recordMetric("lesson_weakened", weakened, state.sessionId ?? void 0);
            }
          }
          if (prediction) {
            state.lastPredictionOutcome = { prediction, actual, surprise, encodedMemoryId };
            if (encodedMemoryId) {
              state.workingMemory.freshLessons = {
                content: `- ${describe(call, actual, prediction)}`,
                memoryIds: [encodedMemoryId]
              };
            }
            if (prediction.willSucceed !== actual.success && (encodedMemoryId || weakened > 0)) {
              state.workingMemory.openPredictions = {
                content: `**Prediction error** (${input.tool}): expected ${prediction.willSucceed ? "success" : "failure"}, observed ${actual.success ? "success" : "error"} (surprise=${surprise.toFixed(2)})`,
                memoryIds: encodedMemoryId ? [encodedMemoryId] : []
              };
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
            }
            await store.recordMetric("prediction_error:high", 1, state.sessionId ?? void 0);
            await log("debug", "Prediction error: user correction recorded");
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
            traverse: true,
            passive: true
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
          await store.dedupPass();
          await store.recordMetric("memory_bloat_ratio", await store.getBloatRatio());
          const brainConfig = state.config;
          if (brainConfig.brain?.schemaFormation !== false) {
            const { consolidatePass } = await import("./consolidate-GVQGGQEN.js");
            const rules = await consolidatePass(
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
export {
  plugin_entry_default as default
};
