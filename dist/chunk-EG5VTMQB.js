import {
  MemoryNotFoundError,
  MemoryStore,
  MemoryStoreError,
  callSummaryProvider,
  formatRecallResults,
  generateUlid,
  loadConfig
} from "./chunk-OFJ4UXJU.js";

// src/mcp-server.ts
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// src/version.ts
var VERSION = "0.20.2";

// src/browser/server.ts
import { createServer } from "http";
import { fileURLToPath } from "url";
import { dirname, join as join2, normalize, extname } from "path";
import { readFileSync as readFileSync2, existsSync as existsSync2 } from "fs";

// src/browser/local-api.ts
import { randomBytes, timingSafeEqual } from "crypto";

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
function rowToEvent(r) {
  let detail = {};
  try {
    detail = JSON.parse(String(r.detail ?? "{}"));
  } catch {
    detail = {};
  }
  return {
    seq: Number(r.seq),
    memoryId: String(r.memory_id),
    action: String(r.action),
    reason: r.reason ?? null,
    actor: String(r.actor ?? "ui"),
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
async function storeMemory(store, input, reason) {
  const db = store.connection();
  const before = new Set(
    db.prepare("SELECT id FROM memories").all().map((r) => r.id)
  );
  const memory = await store.store(input);
  const deduplicated = before.has(memory.id);
  recordEvent(db, memory.id, deduplicated ? "reinforce" : "store", reason?.trim() || null, {
    deduplicated,
    type: memory.type,
    scope: memory.scope,
    after: snapshot(memory)
  });
  return memory;
}
async function relateMemories(store, sourceId, targetId, type, reason) {
  const db = store.connection();
  const rel = await store.relate(sourceId, targetId, type);
  const detail = { relationshipId: rel.id, type, sourceId, targetId };
  recordEvent(db, sourceId, "relate", reason?.trim() || null, { ...detail, direction: "outgoing" });
  recordEvent(db, targetId, "relate", reason?.trim() || null, { ...detail, direction: "incoming" });
  return rel;
}
async function reinforceMemory(store, id2, reason) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id2, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] }
  });
  recordEvent(store.connection(), id2, "reinforce", why, { before: snapshot(prev), after: snapshot(next) });
  return next;
}
async function deweightMemory(store, id2, reason) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const confidence = Math.max(MIN_CONFIDENCE, Number((prev.confidence * DEWEIGHT_FACTOR).toFixed(4)));
  const next = await store.update(id2, { confidence });
  recordEvent(store.connection(), id2, "deweight", why, {
    rule: `confidence x ${DEWEIGHT_FACTOR} (min ${MIN_CONFIDENCE}); weight recomputed`,
    before: snapshot(prev),
    after: snapshot(next)
  });
  return next;
}
function archiveMemory(store, id2, reason) {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id2);
  if (!prev) throw new MemoryNotFoundError(id2);
  if (prev.status === "archived") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), id2);
    recordEvent(db, id2, "archive", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "archived" } });
    flagKnowledge(db, id2, `Source ${id2} was archived: re-check that the rule still holds.`, false);
  });
  return readAnyMemory(store, id2);
}
function restoreMemory(store, id2, reason) {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id2);
  if (!prev) throw new MemoryNotFoundError(id2);
  if (prev.status === "active") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(nowIso(), id2);
    recordEvent(db, id2, "restore", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "active" } });
  });
  return readAnyMemory(store, id2);
}
function knowledgeCiting(db, id2) {
  return db.prepare("SELECT id, code, title, status, source_ids, evidence, issues, memory_id FROM knowledge WHERE source_ids LIKE ?").all(`%"${id2}"%`).filter((k) => {
    try {
      return JSON.parse(k.source_ids).includes(id2);
    } catch {
      return false;
    }
  });
}
function flagKnowledge(db, id2, issue, remove, purgedContent) {
  const rows = knowledgeCiting(db, id2);
  for (const k of rows) {
    const issues = [...JSON.parse(k.issues || "[]"), issue];
    let sources = JSON.parse(k.source_ids);
    let evidence = JSON.parse(k.evidence || "[]");
    if (remove) {
      sources = sources.filter((s) => s !== id2);
      evidence = evidence.filter((e) => e.memoryId !== id2);
    }
    const status = k.status === "retired" ? "retired" : "needs_review";
    if (remove && purgedContent) scrubKnowledgeText(db, k.id, k.memory_id, purgedContent);
    db.prepare("UPDATE knowledge SET status = ?, issues = ?, source_ids = ?, evidence = ?, updated_at = ? WHERE id = ?").run(
      status,
      JSON.stringify(issues),
      JSON.stringify(sources),
      JSON.stringify(evidence),
      nowIso(),
      k.id
    );
    if (remove && k.memory_id) {
      db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ? AND status = 'active'").run(nowIso(), k.memory_id);
      recordEvent(db, k.memory_id, "archive", `Knowledge ${k.code} lost source ${id2} to a purge; held for review.`, { knowledgeId: k.id }, "system");
    }
  }
  return rows.length;
}
var REMOVED = "[removed: source purged]";
function derivedFrom(field, purged) {
  const f = field.replace(/…$/, "").trim();
  if (f.length < 12) return false;
  return purged.includes(f) || f.includes(purged.trim());
}
function scrubKnowledgeText(db, knowledgeId, memoryId, purged) {
  const k = db.prepare("SELECT title, when_text, then_text, steps, pattern FROM knowledge WHERE id = ?").get(knowledgeId);
  const steps = JSON.parse(k.steps || "[]").map((x) => derivedFrom(x, purged) ? REMOVED : x);
  const then = derivedFrom(k.then_text, purged) ? REMOVED : k.then_text;
  const when = derivedFrom(k.when_text, purged) ? REMOVED : k.when_text;
  db.prepare("UPDATE knowledge SET then_text = ?, when_text = ?, steps = ? WHERE id = ?").run(then, when, JSON.stringify(steps), knowledgeId);
  if (memoryId) {
    const stepText = steps.length ? ` Steps: ${steps.map((x, i) => `${i + 1}) ${x}`).join(" ")}` : "";
    db.prepare("UPDATE memories SET content = ? WHERE id = ?").run(`${k.title}. WHEN ${when} THEN ${then}${stepText}`, memoryId);
  }
}
function purgeReach(store, id2) {
  const db = store.connection();
  const row = db.prepare("SELECT id, status FROM memories WHERE id = ?").get(id2);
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
      "SQLite may keep freed pages on disk until the database is vacuumed."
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
    knowledgeFlagged = flagKnowledge(db, id2, `Source ${id2} was purged: evidence removed, rule held for review.`, true, content);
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
var SOURCE_TYPES = ["lesson_learned", "contextual_note", "session_summary", "codebase_fact"];
var MAX_SOURCES = 40;
var MIN_SUPPORT = 3;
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
  const r = db.prepare("SELECT * FROM knowledge WHERE id = ? OR code = ?").get(id2, id2);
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
  const scopeSql = "(project_id IS ? OR project_id IS NULL)";
  if (req.ids && req.ids.length > 0) {
    const ids = req.ids.slice(0, MAX_SOURCES);
    const ph = ids.map(() => "?").join(",");
    return db.prepare(`SELECT id, content, type, scope, project_id, domain, tags, weight, confidence, created_at FROM memories WHERE status = 'active' AND id IN (${ph}) AND ${scopeSql}`).all(...ids, pid);
  }
  const tph = SOURCE_TYPES.map(() => "?").join(",");
  const params = [...SOURCE_TYPES, pid];
  let sql = `SELECT id, content, type, scope, project_id, domain, tags, weight, confidence, created_at FROM memories WHERE status = 'active' AND type IN (${tph}) AND ${scopeSql}`;
  if (req.domain) {
    sql += " AND domain = ?";
    params.push(req.domain);
  }
  sql += " ORDER BY weight DESC LIMIT ?";
  params.push(MAX_SOURCES);
  return db.prepare(sql).all(...params);
}
function groupSources(rows, explicit) {
  if (explicit) return rows.length >= 2 ? [rows] : [];
  const by = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const k = r.domain ?? "(no domain)";
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return [...by.values()].filter((g) => g.length >= 2);
}
var STOP = new Set(
  "the a an and or of to in on for with is are was were be been it this that as at by from we you i not no but if then when into our their its use used using should must can will".split(" ")
);
function words(s) {
  return s.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? [];
}
function firstSentence(s, max = 160) {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  const out = m ? m[1] : t;
  return out.length > max ? `${out.slice(0, max - 1)}\u2026` : out;
}
var IMPERATIVE = /^(always|never|avoid|check|confirm|do|don't|ensure|give|keep|make|prefer|rehearse|run|set|take|test|use|verify|wait)\b/i;
function instruction(rows) {
  for (const r of rows) {
    for (const sentence of r.content.replace(/\s+/g, " ").match(/[^.!?]+[.!?]?/g) ?? []) {
      const t = sentence.trim();
      if (IMPERATIVE.test(t)) return t.length > 220 ? `${t.slice(0, 219)}\u2026` : t;
    }
  }
  return null;
}
var RULE_TYPES = ["task_pattern", "lesson_learned", "codebase_fact"];
function heuristicDraft(group, avoid = /* @__PURE__ */ new Set()) {
  const freq = /* @__PURE__ */ new Map();
  for (const r of group) for (const w of /* @__PURE__ */ new Set([...words(r.content), ...j(r.tags, [])])) freq.set(w, (freq.get(w) ?? 0) + 1);
  const shared = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([w]) => w);
  const rank = (r) => avoid.has(r.id) ? 2 : RULE_TYPES.includes(r.type) ? 0 : 1;
  const top = [...group].sort((a, b) => rank(a) - rank(b) || b.weight - a.weight);
  const domain = group[0].domain ?? "general";
  const terms = shared.slice(0, 3);
  const title = terms.length ? `${capitalize(domain)}: ${terms.join(", ")}` : `${capitalize(domain)} pattern`;
  return {
    title,
    pattern: `${group.length} experiences in ${domain} share ${terms.length ? terms.join(", ") : "a domain but few common terms"}.`,
    when: terms.length ? `Work in ${domain} that involves ${terms.join(" or ")}.` : `Work in ${domain}.`,
    then: instruction(top.filter((r) => !avoid.has(r.id))) ?? firstSentence(top[0].content, 220),
    steps: top.slice(1, 4).filter((r) => !avoid.has(r.id)).map((r) => firstSentence(r.content)),
    evidence: group.map((r) => {
      const overlap2 = words(r.content).filter((w) => terms.includes(w));
      return {
        memoryId: r.id,
        role: "supports",
        note: overlap2.length ? `Mentions ${[...new Set(overlap2)].join(", ")}.` : "Same domain; no shared terms (weak support)."
      };
    })
  };
}
async function modelDraft(store, group) {
  const provider = store.settings.summaryProvider;
  if (!provider || !provider.apiKey) return null;
  const list = group.map((r) => `- [${r.id}] (${r.type}) ${r.content.slice(0, 600)}`).join("\n");
  const prompt = `You consolidate an AI agent's experiences into one reusable rule.
Only use what the experiences say. If they do not agree, say so in the pattern.
Return JSON only: {"title": str, "pattern": str, "when": str, "then": str, "steps": [str], "evidence": [{"memoryId": str, "note": str}]}
Every evidence memoryId must be one of the ids below, with a short note on what it shows.

Experiences:
${list}`;
  const text = await callSummaryProvider(provider, prompt);
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Model reply had no JSON object.");
  const raw = JSON.parse(m[0]);
  const ids = new Set(group.map((g) => g.id));
  return {
    title: String(raw.title ?? "Untitled pattern").slice(0, 120),
    pattern: String(raw.pattern ?? ""),
    when: String(raw.when ?? ""),
    then: String(raw.then ?? ""),
    steps: Array.isArray(raw.steps) ? raw.steps.map(String).slice(0, 8) : [],
    // drop citations to anything that is not one of the sources
    evidence: (raw.evidence ?? []).filter((e) => e.memoryId && ids.has(e.memoryId)).map((e) => ({ memoryId: String(e.memoryId), note: String(e.note ?? ""), role: "supports" }))
  };
}
function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function linked(db, ids, type) {
  if (ids.length === 0) return [];
  const ph = ids.map(() => "?").join(",");
  const rows = db.prepare(
    `SELECT r.source_id, r.target_id FROM relationships r
       WHERE r.type = ? AND (r.source_id IN (${ph}) OR r.target_id IN (${ph}))`
  ).all(type, ...ids, ...ids);
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const read = db.prepare("SELECT id, content FROM memories WHERE id = ? AND status = 'active'");
  for (const r of rows) {
    const mid = type === "exception_to" ? r.source_id : ids.includes(r.source_id) && !ids.includes(r.target_id) ? r.target_id : r.source_id;
    const anchor = mid === r.source_id ? r.target_id : r.source_id;
    if (seen.has(mid)) continue;
    const m = read.get(mid);
    if (!m) continue;
    seen.add(mid);
    out.push({ memoryId: mid, role: type === "contradicts" ? "counterexample" : "exception", note: `${firstSentence(m.content, 140)} (linked to ${anchor} by ${type})` });
  }
  return out;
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
async function runConsolidation(store, req = {}) {
  const db = store.connection();
  const runId = generateUlid();
  const explicit = !!(req.ids && req.ids.length);
  const useModel = !!store.settings.summaryProvider?.apiKey;
  const method = useModel ? `model:${store.settings.summaryProvider.provider}/${store.settings.summaryProvider.model}` : "heuristic";
  db.prepare("INSERT INTO consolidation_runs (id, scope, status, method, summary, created_at) VALUES (?, ?, 'running', ?, '{}', ?)").run(
    runId,
    JSON.stringify({ ids: req.ids ?? null, domain: req.domain ?? null, projectId: store.projectId }),
    method,
    now()
  );
  const created = [];
  const counts = { sources: 0, groups: 0, created: 0, versioned: 0, unchanged: 0, needsReview: 0 };
  try {
    const sources = selectSources(store, req);
    counts.sources = sources.length;
    const groups = groupSources(sources, explicit);
    counts.groups = groups.length;
    if (explicit && sources.length < 2) throw new MemoryStoreError("Select at least two active experiences in scope to consolidate.");
    const existing = listKnowledge(db).filter((k) => ["candidate", "active", "needs_review"].includes(k.status));
    for (const group of groups) {
      const ids = group.map((g) => g.id);
      const counterexamples = linked(db, ids, "contradicts");
      const exceptions = linked(db, ids, "exception_to");
      let draft = await modelDraft(store, group).catch(() => null);
      const drafted = draft ? method : "heuristic";
      if (!draft) draft = heuristicDraft(group, new Set([...counterexamples, ...exceptions].map((e) => e.memoryId)));
      const issues = [];
      if (group.length < MIN_SUPPORT) issues.push(`Only ${group.length} supporting experiences; ${MIN_SUPPORT} or more are needed before this counts as established.`);
      if (counterexamples.length) issues.push(`${counterexamples.length} contradicting experience${counterexamples.length > 1 ? "s" : ""} found.`);
      const weak = draft.evidence.filter((e) => /weak support/.test(e.note)).length;
      if (weak) issues.push(`${weak} source${weak > 1 ? "s" : ""} share the domain but not the pattern.`);
      if (drafted === "heuristic" && useModel) issues.push("Model synthesis failed; built from source text instead.");
      const scope = group.every((g) => g.project_id && g.project_id === store.projectId) ? "project" : "global";
      const domain = group[0].domain ?? null;
      const prior = existing.filter((k2) => (k2.domain ?? null) === domain && overlap(k2.sourceIds, ids) >= 0.5).sort((a, b) => b.version - a.version)[0];
      if (prior && sameSet(prior.sourceIds, ids) && prior.issues.join("|") === issues.join("|")) {
        counts.unchanged++;
        continue;
      }
      const id2 = generateUlid();
      const k = {
        id: id2,
        code: prior ? prior.code.replace(/\.v\d+$/, "") : nextCode(db),
        lineage: prior?.lineage ?? id2,
        version: prior ? prior.version + 1 : 1,
        status: "candidate",
        kind: "procedure",
        title: draft.title,
        pattern: draft.pattern,
        when: draft.when,
        then: draft.then,
        steps: draft.steps,
        scope,
        projectId: scope === "project" ? store.projectId : null,
        domain,
        sourceIds: ids,
        evidence: draft.evidence,
        counterexamples,
        exceptions,
        issues,
        memoryId: null,
        runId,
        supersedes: prior?.id ?? null,
        createdAt: now(),
        updatedAt: now()
      };
      insertKnowledge(db, k);
      if (prior && prior.status === "candidate") {
        db.prepare("UPDATE knowledge SET status = 'superseded', updated_at = ? WHERE id = ?").run(now(), prior.id);
      }
      prior ? counts.versioned++ : counts.created++;
      if (issues.length) counts.needsReview++;
      created.push(k);
    }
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
  return { run: listRuns(db, 50).find((r) => r.id === runId), knowledge: created };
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
function reviseKnowledge(store, id2, patch) {
  const db = store.connection();
  const k = getKnowledge(db, id2);
  if (!k) throw new MemoryStoreError(`Knowledge ${id2} not found.`);
  if (k.status !== "candidate" && k.status !== "needs_review") throw new MemoryStoreError("Only candidates and rules held for review can be edited.");
  const clip = (s, n) => typeof s === "string" ? s.trim().slice(0, n) : void 0;
  db.prepare("UPDATE knowledge SET title = ?, when_text = ?, then_text = ?, steps = ?, updated_at = ? WHERE id = ?").run(
    clip(patch.title, 120) || k.title,
    clip(patch.when, 600) ?? k.when,
    clip(patch.then, 1200) ?? k.then,
    JSON.stringify(Array.isArray(patch.steps) ? patch.steps.map((s) => String(s).slice(0, 300)).slice(0, 12) : k.steps),
    now(),
    k.id
  );
  return getKnowledge(db, k.id);
}
function ruleText(k) {
  const steps = k.steps.length ? ` Steps: ${k.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}` : "";
  return `${k.title}. WHEN ${k.when} THEN ${k.then}${steps}`;
}
async function promoteKnowledge(store, id2, reason) {
  const db = store.connection();
  const k = getKnowledge(db, id2);
  if (!k) throw new MemoryStoreError(`Knowledge ${id2} not found.`);
  if (k.status !== "candidate" && k.status !== "needs_review") throw new MemoryStoreError(`Knowledge ${k.code} is ${k.status}; only candidates can be promoted.`);
  const live = k.sourceIds.filter((sid) => {
    const r = db.prepare("SELECT status FROM memories WHERE id = ?").get(sid);
    return r?.status === "active";
  });
  if (live.length < 2) throw new MemoryStoreError("Fewer than two of its sources are still active; re-run consolidation instead.");
  let memoryId = k.memoryId;
  if (memoryId) {
    db.prepare("UPDATE memories SET status = 'active', content = ?, updated_at = ? WHERE id = ?").run(ruleText(k), now(), memoryId);
  } else {
    const mem = await store.store({
      content: ruleText(k),
      type: "task_pattern",
      scope: k.scope === "project" ? "project" : "global",
      domain: k.domain ?? void 0,
      confidence: Math.min(0.95, 0.5 + 0.1 * live.length),
      tags: ["knowledge", k.code.toLowerCase()],
      metadata: { knowledgeId: k.id, lineage: k.lineage, version: k.version, synthesized: true, sourceEpisodeIds: live }
    });
    memoryId = mem.id;
    for (const sid of live) {
      try {
        await store.relate(sid, mem.id, "derived_from");
      } catch {
      }
    }
  }
  db.exec("BEGIN");
  try {
    for (const old of knowledgeVersions(db, k.lineage)) {
      if (old.id !== k.id && old.status === "active") {
        db.prepare("UPDATE knowledge SET status = 'superseded', updated_at = ? WHERE id = ?").run(now(), old.id);
        if (old.memoryId && old.memoryId !== memoryId) {
          db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(now(), old.memoryId);
          recordEvent(db, old.memoryId, "archive", `Superseded by ${k.code} v${k.version}`, { knowledgeId: old.id }, "system");
        }
      }
    }
    db.prepare("UPDATE knowledge SET status = 'active', memory_id = ?, updated_at = ? WHERE id = ?").run(memoryId, now(), k.id);
    recordEvent(db, memoryId, "knowledge", reason?.trim() || `Promoted ${k.code} v${k.version}`, { knowledgeId: k.id, sources: live }, "ui");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return getKnowledge(db, k.id);
}
function rejectKnowledge(store, id2, reason) {
  const db = store.connection();
  const k = getKnowledge(db, id2);
  if (!k) throw new MemoryStoreError(`Knowledge ${id2} not found.`);
  const issues = [...k.issues, `Rejected: ${reason?.trim() || "no reason given"}`];
  db.prepare("UPDATE knowledge SET status = ?, issues = ?, updated_at = ? WHERE id = ?").run(k.status === "active" ? "retired" : "rejected", JSON.stringify(issues), now(), k.id);
  if (k.memoryId) db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(now(), k.memoryId);
  return getKnowledge(db, k.id);
}

// src/evaluation.ts
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "fs";
import { createHash } from "crypto";
import { homedir, tmpdir } from "os";
import { join, resolve } from "path";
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
  return join(homedir(), ".config", "realmemory", "evals");
}
function listTaskSets(dirs = [taskSetDir()]) {
  const out = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
      const file = join(dir, f);
      try {
        const t = validateTaskSet(JSON.parse(readFileSync(file, "utf8")));
        out.push({ file, name: t.name, version: t.version, cases: t.cases.length });
      } catch (e) {
        out.push({ file, name: f, version: "?", cases: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return out;
}
function loadTaskSet(file, allowedDirs = [taskSetDir()]) {
  const full = resolve(file);
  if (!allowedDirs.some((d) => full.startsWith(resolve(d) + "/"))) throw new Error("Task sets are read only from the evals folder.");
  if (statSync(full).size > 2e6) throw new Error("Task set file is too large.");
  return validateTaskSet(JSON.parse(readFileSync(full, "utf8")));
}
var SYSTEM = `Answer the task. If you rely on a memory from the context, cite it as [mem:ID]. Do not cite anything that is not in the context.`;
function modelProvider(cfg) {
  return {
    id: cfg.provider,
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
  const tmp = mkdtempSync(join(tmpdir(), "realmemory-eval-"));
  const snapshotPath = join(tmp, "snapshot.db");
  const createdAt = now2();
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
  const hash = createHash("sha256").update(readFileSync(snapshotPath)).digest("hex");
  const counts = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM memories").get();
  const k = db.prepare("SELECT COUNT(*) AS c FROM knowledge WHERE status = 'active'").get();
  const config = {
    provider: opts.provider.id,
    model: opts.provider.model,
    harness: "realmemory-paired-v1: same prompt, provider and budget; off = no memory context, on = MemoryStore.recall context",
    recall: { scope: "all", limit: opts.limit ?? 5, traverse: true },
    budget: { maxOutputChars: opts.maxOutputChars ?? 4e3, contextChars: 6e3 },
    rubric: "deterministic: mustInclude all, mustNotInclude none; knownFailure regex; evidence = cited [mem:ID] retrieved, active, in scope, pre-snapshot"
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
      if (r.project_id && r.project_id !== store.projectId) return "belongs to another project";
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
    rmSync(tmp, { recursive: true, force: true });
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
  return {
    id: String(r.id),
    status: r.status,
    taskSet: String(r.task_set),
    taskSetVersion: String(r.task_set_version),
    config: j2(r.config, {}),
    snapshot: j2(r.snapshot, {}),
    summary: j2(r.summary, null),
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

// src/browser/local-api.ts
var STUDIO_TOKEN = randomBytes(24).toString("base64url");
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
    description: "How to act: task patterns, promoted knowledge and lessons learned from mistakes."
  },
  working: {
    label: "Working",
    types: [],
    description: "What the agent held in its context window at the last assembled turn (from the brain-event tape)."
  }
};
var RELATIONSHIP_TYPES = /* @__PURE__ */ new Set(["reinforces", "contradicts", "extends", "exception_to", "derived_from"]);
var MEMORY_TYPES = /* @__PURE__ */ new Set(["codebase_fact", "user_preference", "task_pattern", "lesson_learned", "session_summary", "contextual_note", "self_model"]);
var recovered = false;
function injectToken(html) {
  return html.replace("</head>", `<meta name="realmemory-token" content="${STUDIO_TOKEN}"></head>`);
}
function hostAllowed(req, port) {
  const host = req.headers.host ?? "";
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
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
      summaryProvider: sp?.apiKey ? { provider: sp.provider, model: sp.model } : null,
      recallMode: store.settings.embeddingModel === null ? "keyword" : "semantic-if-available",
      taskSetDir: taskSetDir()
    });
    return true;
  }
  if (pathname === "/api/systems") {
    const pid = store.projectId;
    const rows = db.prepare("SELECT type, status, COUNT(*) AS c FROM memories WHERE (project_id IS ? OR project_id IS NULL) GROUP BY type, status").all(pid);
    const wm = db.prepare("SELECT payload, recorded_at FROM brain_events WHERE kind = 'wm.assembled' ORDER BY seq DESC LIMIT 1").get();
    let working = { ids: [], at: null };
    if (wm) {
      try {
        const p = JSON.parse(wm.payload);
        const ids = /* @__PURE__ */ new Set();
        for (const k of ["delivered", "taskFrame", "queriedLessons", "freshLessons", "openPredictions", "identity"]) {
          for (const id2 of p[k] ?? []) ids.add(id2);
        }
        working = { ids: [...ids], at: wm.recorded_at };
      } catch {
      }
    }
    const systems = Object.entries(MEMORY_SYSTEMS).map(([key, s]) => {
      if (key === "working") return { key, ...s, active: working.ids.length, archived: 0, ids: working.ids, at: working.at, available: !!wm };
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
    const recorded = db.prepare("SELECT substr(created_at,1,10) AS d, type, COUNT(*) AS c FROM memories WHERE created_at >= ? AND (project_id IS ? OR project_id IS NULL) GROUP BY d, type").all(since, pid);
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
    const rows = db.prepare("SELECT id, content, type, scope, domain, weight, confidence, updated_at FROM memories WHERE status = 'archived' AND (project_id IS ? OR project_id IS NULL) ORDER BY updated_at DESC LIMIT 200").all(store.projectId);
    send(res, 200, { memories: rows });
    return true;
  }
  if (pathname === "/api/lifecycle") {
    send(res, 200, { events: recentEvents(db, 100) });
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
    send(res, 200, { knowledge: listKnowledge(db, { includeHistory: all }), runs: listRuns(db, 10) });
    return true;
  }
  const know = pathname.match(/^\/api\/knowledge\/([A-Za-z0-9_.-]+)$/);
  if (know) {
    const k = getKnowledge(db, know[1]);
    if (!k) {
      send(res, 404, { error: "Knowledge not found" });
      return true;
    }
    const ids = [.../* @__PURE__ */ new Set([...k.sourceIds, ...k.counterexamples.map((c) => c.memoryId), ...k.exceptions.map((c) => c.memoryId)])];
    const sources = ids.map((id2) => {
      const m = readAnyMemory(store, id2);
      return m ? { id: m.id, content: m.content, type: m.type, scope: m.scope, domain: m.domain ?? null, status: m.status, createdAt: m.createdAt, weight: m.weight } : { id: id2, missing: true };
    });
    send(res, 200, { knowledge: k, versions: knowledgeVersions(db, k.lineage), sources });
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
  return a.length === b.length && timingSafeEqual(a, b);
}
function commandGuard(req, port) {
  if (req.method !== "POST") return "Commands must be POST.";
  if (!hostAllowed(req, port)) return "Host not allowed.";
  const origin = req.headers.origin;
  if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return "Origin not allowed.";
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return "Cross-site request refused.";
  if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return "Content-Type must be application/json.";
  if (!tokenOk(req.headers["x-realmemory-token"])) return "Missing or wrong session token. Reload the page.";
  return null;
}
function readBody(req) {
  return new Promise((resolve2, reject) => {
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
        resolve2(v);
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
async function handleCommand(name, req, res, store, port) {
  const refused = commandGuard(req, port);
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
    if (out === void 0) send(res, 404, { error: `Unknown command: ${name}` });
    else send(res, 200, out);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    send(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
  }
}
async function runCommand(name, b, store) {
  switch (name) {
    case "trace":
      return runRecallTrace(store, {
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
    case "consolidate":
      return runConsolidation(store, {
        ids: Array.isArray(b.ids) ? b.ids.map((x) => id(x)).slice(0, 40) : void 0,
        domain: str(b.domain) || void 0
      });
    case "knowledge-revise":
      return reviseKnowledge(store, id(b.id), {
        title: str(b.title) || void 0,
        when: typeof b.when === "string" ? b.when : void 0,
        then: typeof b.then === "string" ? b.then : void 0,
        steps: Array.isArray(b.steps) ? b.steps.map(String) : void 0
      });
    case "knowledge-promote":
      return promoteKnowledge(store, id(b.id), str(b.reason));
    case "knowledge-reject":
      return rejectKnowledge(store, id(b.id), str(b.reason));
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
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Built package: dist/browser/static/ui/ (server bundled into dist/bin.js).
    join2(here, "browser", "static", "ui"),
    // Dev: src/browser/server.ts -> src/browser/static/ui/.
    join2(here, "static", "ui"),
    // Dev fallback: relative to cwd.
    join2(process.cwd(), "src", "browser", "static", "ui")
  ];
  for (const p of candidates) {
    if (existsSync2(join2(p, "index.html"))) return p;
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
  ".map": "application/json; charset=utf-8"
};
function mimeFor(filename) {
  return MIME_TYPES[extname(filename).toLowerCase()] ?? "application/octet-stream";
}
function startBrowserServer(store, opts) {
  const uiDir = getUiDir();
  const ownLifecycle = opts.ownLifecycle ?? true;
  const server = createServer((req, res) => {
    const actualPort = server.address()?.port ?? opts.port;
    handleRequest(req, res, store, uiDir, actualPort).catch((err) => {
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
async function handleRequest(req, res, store, uiDir, port) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;
  if (pathname.startsWith("/api/command/")) {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Content-Length": 0 });
      res.end();
      return;
    }
    await handleCommand(pathname.slice("/api/command/".length), req, res, store, port);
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
  const normalizedPath = normalize(pathname);
  if (normalizedPath.includes("..")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  const uiRootFiles = ["/favicon.ico"];
  if (uiRootFiles.includes(normalizedPath)) {
    const filePath = join2(
      uiDir,
      normalizedPath === "/favicon.ico" ? "brand/realhax-app-icon.svg" : normalizedPath.slice(1)
    );
    if (existsSync2(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  if (["/assets/", "/fonts/", "/brand/", "/studio/"].some((prefix) => normalizedPath.startsWith(prefix))) {
    const filePath = join2(uiDir, normalizedPath.slice(1));
    if (existsSync2(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  serveShell(req, res, join2(uiDir, "index.html"), port);
}
function serveShell(req, res, filePath, port) {
  res.removeHeader("Access-Control-Allow-Origin");
  res.removeHeader("Access-Control-Allow-Methods");
  res.removeHeader("Access-Control-Allow-Headers");
  res.removeHeader("Access-Control-Max-Age");
  if (!hostAllowed(req, port)) {
    sendJson(res, 421, { error: "Open RealMemory at http://127.0.0.1:" + port });
    return;
  }
  try {
    const html = injectToken(readFileSync2(filePath, "utf8"));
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
    const content = readFileSync2(filePath);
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
  const json = z.toJSONSchema(schema, { io: "input" });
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
var memoryTypeSchema = z.enum([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
]);
var relationshipTypeSchema = z.enum([
  "reinforces",
  "contradicts",
  "extends",
  "exception_to",
  "derived_from"
]);
var storeMemorySchema = z.object({
  content: z.string().describe("The memory content"),
  type: memoryTypeSchema,
  tags: z.array(z.string()).optional().default([]),
  scope: z.enum(["project", "global"]).optional().default("project"),
  domain: z.string().optional().describe("Primary technology/topic domain (e.g. 'aws', 'testing', 'opencode')"),
  category: z.string().optional().describe("Sub-classification within type (e.g. 'gotcha', 'cost', 'safety', 'process', 'tooling')"),
  source: z.object({
    project: z.string().optional(),
    session: z.string().optional(),
    ref: z.string().optional(),
    refType: z.enum(["issue", "pr", "adr", "file", "commit", "url"]).optional()
  }).optional().describe("Origin tracking \u2014 where this memory came from"),
  confidence: z.number().min(0).max(1).optional().default(0.5),
  relationships: z.array(
    z.object({
      targetId: z.string(),
      type: relationshipTypeSchema
    })
  ).optional().default([]),
  metadata: z.record(z.string(), z.unknown()).optional().default({})
});
var recallSchema = z.object({
  query: z.string().describe("Natural-language query \u2014 what you want to recall"),
  scope: z.enum(["project", "global", "all"]).optional().default("all"),
  limit: z.number().optional().default(5),
  threshold: z.number().min(0).max(1).optional().default(0.3),
  types: z.array(memoryTypeSchema).optional(),
  tags: z.array(z.string()).optional(),
  domain: z.string().optional().describe("Filter by domain (e.g. 'aws', 'testing')"),
  traverse: z.boolean().optional().default(true)
});
var searchSchema = z.object({
  scope: z.enum(["project", "global", "all"]).optional().default("all"),
  types: z.array(memoryTypeSchema).optional(),
  tags: z.array(z.string()).optional(),
  domain: z.string().optional().describe("Filter by domain"),
  category: z.string().optional().describe("Filter by category"),
  minWeight: z.number().optional(),
  createdAfter: z.string().optional(),
  createdBefore: z.string().optional(),
  limit: z.number().optional().default(20),
  offset: z.number().optional().default(0),
  sortBy: z.enum(["weight", "created", "updated", "confidence"]).optional().default("weight"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("desc")
});
var relateSchema = z.object({
  sourceId: z.string(),
  targetId: z.string(),
  type: relationshipTypeSchema
});
var updateMemorySchema = z.object({
  id: z.string(),
  content: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  tags: z.array(z.string()).optional(),
  domain: z.string().optional().describe("Update the domain classification"),
  category: z.string().optional().describe("Update the category"),
  source: z.object({
    project: z.string().optional(),
    session: z.string().optional(),
    ref: z.string().optional(),
    refType: z.enum(["issue", "pr", "adr", "file", "commit", "url"]).optional()
  }).optional().describe("Update the source"),
  metadata: z.record(z.string(), z.unknown()).optional(),
  reinforce: z.boolean().optional().default(false)
});
var forgetSchema = z.object({
  id: z.string(),
  hard: z.boolean().optional().default(false),
  cascadeRelationships: z.boolean().optional().default(true)
});
var listMemoriesSchema = z.object({
  scope: z.enum(["project", "global", "all"]).optional().default("all"),
  type: memoryTypeSchema.optional(),
  tag: z.string().optional(),
  domain: z.string().optional().describe("Filter by domain"),
  category: z.string().optional().describe("Filter by category"),
  minWeight: z.number().optional(),
  limit: z.number().optional().default(50),
  offset: z.number().optional().default(0)
});
var getMemorySchema = z.object({
  id: z.string(),
  includeRelationships: z.boolean().optional().default(true)
});
var getMetricsSchema = z.object({
  name: z.string().optional().describe("Filter by metric name (e.g. 'recall_hit'). If omitted, returns all metrics."),
  since: z.string().optional().describe("Only include metrics recorded at or after this ISO timestamp.")
});
var memoryWhySchema = z.object({
  limit: z.number().optional().default(10).describe("Max number of recent reflex actions to return (default 10).")
});
var memoryRecallSchema = z.object({
  query: z.string().describe("What you want to recall \u2014 natural-language query."),
  limit: z.number().optional().default(5),
  threshold: z.number().min(0).max(1).optional().default(0.3)
});
var memoryNoteSchema = z.object({
  content: z.string().describe("The memory content \u2014 what to remember."),
  type: memoryTypeSchema.optional().default("lesson_learned"),
  tags: z.array(z.string()).optional().default([]),
  confidence: z.number().min(0).max(1).optional().default(0.6)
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
  const server = new Server(
    { name: SERVER_NAME, version: VERSION },
    { capabilities: { tools: {} } }
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema
    }))
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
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
  const transport = new StdioServerTransport();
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

export {
  VERSION,
  startBrowserServer,
  createMcpTools,
  startMcpServer
};
