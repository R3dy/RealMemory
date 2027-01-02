import {
  MemoryStore,
  callSummaryProvider,
  formatRecallResults,
  generateUlid,
  providerName
} from "./chunk-ADFBZBBI.js";
import {
  embeddingFromBuffer
} from "./chunk-B5S5KXU7.js";
import {
  DEFAULT_DECAY_DAYS,
  loadConfig
} from "./chunk-BSXQL6LY.js";
import {
  getProject
} from "./chunk-5KH546W7.js";
import {
  MemoryStoreError,
  archiveMemory,
  deweightMemory,
  listEvents,
  purgeMemory,
  purgeReach,
  readAnyMemory,
  recentEvents,
  recordEvent,
  reinforceMemory,
  relateMemories,
  restoreMemory,
  ruleText,
  storeMemory,
  trueActor,
  withdrawRule
} from "./chunk-CYDTDCJ4.js";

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
import { createHash } from "crypto";
var SOURCE_TYPES = ["lesson_learned", "contextual_note", "session_summary", "codebase_fact"];
var MAX_SOURCES = 40;
var MAX_COMPARED = 1e3;
var SAME_THEME = 0.45;
var MAX_THEME = 12;
var MAX_BACKGROUND_GROUPS = 5;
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
var words = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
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
  const isSaid = !!from && words(quote).split(" ").length >= 3 && words(from.content).includes(words(quote));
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
function beliefs(db, projectId) {
  const live = db.prepare("SELECT 1 FROM memories WHERE id = ? AND status = 'active'");
  return listKnowledge(db, { status: "active" }).filter((k) => (k.projectId === projectId || k.projectId === null) && k.memoryId && live.get(k.memoryId)).map((k) => ({ ...k, standing: weigh(db, k) })).filter((k) => k.standing.stand === "belief").sort((a, b) => b.standing.sessions - a.standing.sessions);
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
    return createHash("sha256").update(group.map((g) => g.id).sort().join(",")).digest("hex").slice(0, 16);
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
async function formRules(root, projectIds, opts) {
  const background = { groupsLeft: MAX_BACKGROUND_GROUPS };
  let formed = 0;
  for (const projectId of [null, ...projectIds]) {
    const { knowledge } = await runConsolidation(root.forProject(projectId), { background, useModel: opts.useModel });
    formed += knowledge.length;
  }
  return formed;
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
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "fs";
import { createHash as createHash2 } from "crypto";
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
  const tmp = mkdtempSync(join(tmpdir(), "realmemory-eval-"));
  const snapshotPath = join(tmp, "snapshot.db");
  const createdAt = now2();
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
  const hash = createHash2("sha256").update(readFileSync(snapshotPath)).digest("hex");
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
  const snapshot = {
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
    JSON.stringify(snapshot),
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
  return a.length === b.length && timingSafeEqual(a, b);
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
  ".bin": "application/octet-stream",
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
    const snapshot = await store.getBrainStateSnapshot();
    sendJson(res, 200, snapshot);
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
  serveShell(req, res, join2(uiDir, "index.html"), port, allowedHosts);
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

export {
  VERSION,
  runRecallTrace,
  EXPLANATION,
  getKnowledge,
  beliefs,
  settleKnowledge,
  formRules,
  DEFAULT_ALLOWED_HOSTS,
  hostAllowed,
  commandGuard,
  readBody,
  startBrowserServer,
  createMcpTools,
  startMcpServer
};
