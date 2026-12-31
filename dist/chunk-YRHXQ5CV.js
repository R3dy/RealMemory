import {
  getAffectBias
} from "./chunk-MQIYNO7I.js";
import {
  generateUlid
} from "./chunk-JMNRMN52.js";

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
    }
    stdout.write("\n");
    stdout.write("dropped/flush-lag:      plugin-process-only (see /brain LIVE badge)\n");
  } catch {
  }
  return 0;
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

export {
  appendToSystemLast,
  createProbeState,
  resetProbeForSession,
  resolveHostVersion,
  recordHookFired,
  recordLandsOutcome,
  pushSentinel,
  checkSentinelLanded,
  printDoctorTable,
  AROUSAL_TEMP_DELTA,
  AROUSAL_THRESHOLD,
  emptyReflexCache,
  compileRule,
  buildReflexCache,
  matchCall,
  addRule,
  OVERRIDE_CONFIDENCE_DEC,
  decideAction,
  decrementRuleConfidence,
  emptyArousalTracker,
  computeArousal,
  pushArousalSignal,
  matchTool
};
