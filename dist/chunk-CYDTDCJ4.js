// src/errors.ts
var NotImplementedError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "NotImplementedError";
  }
};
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
function trueActor(actor, action, reason) {
  if (actor !== "ui" || !reason) return actor;
  const named = reason.match(/^(?:correction|linked|confirmed) by (agent:.+)$/) ?? (action === "archive" ? reason.match(/\((agent:[^()]+)\)$/) : null);
  if (named) return named[1];
  return action === "deweight" && /^superseded by [0-9A-Z]{26}$/.test(reason) ? "agent" : actor;
}
function rowToEvent(r) {
  let detail = {};
  try {
    detail = JSON.parse(String(r.detail ?? "{}"));
  } catch {
    detail = {};
  }
  const action = String(r.action);
  const reason = r.reason ?? null;
  return {
    seq: Number(r.seq),
    memoryId: String(r.memory_id),
    action,
    reason,
    actor: trueActor(String(r.actor ?? "ui"), action, reason),
    detail,
    recordedAt: String(r.recorded_at)
  };
}
function readAnyMemory(store, id) {
  const db = store.connection();
  const row = db.prepare("SELECT * FROM memories WHERE id = ?").get(id);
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
var witness = (w = {}) => ({
  ...w.session ? { session: w.session } : {},
  ...w.call ? { call: w.call } : {},
  ...w.conversation ? { conversation: w.conversation } : {}
});
async function storeMemory(store, input, reason, actor = "ui") {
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
    after: snapshot(memory),
    ...witness(input.source)
  }, actor);
  return memory;
}
async function relateMemories(store, sourceId, targetId, type, reason, actor = "ui") {
  const db = store.connection();
  const rel = await store.relate(sourceId, targetId, type);
  const detail = { relationshipId: rel.id, type, sourceId, targetId };
  recordEvent(db, sourceId, "relate", reason?.trim() || null, { ...detail, direction: "outgoing" }, actor);
  recordEvent(db, targetId, "relate", reason?.trim() || null, { ...detail, direction: "incoming" }, actor);
  if (type === "contradicts") transaction(db, () => doubtKnowledge(db, targetId, "corrected"));
  return rel;
}
async function reinforceMemory(store, id, reason, actor = "ui", by) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] }
  });
  recordEvent(store.connection(), id, "reinforce", why, { before: snapshot(prev), after: snapshot(next), ...witness(by) }, actor);
  return next;
}
async function deweightMemory(store, id, reason, actor = "ui") {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id);
  const confidence = Math.max(MIN_CONFIDENCE, Number((prev.confidence * DEWEIGHT_FACTOR).toFixed(4)));
  const next = await store.update(id, { confidence });
  recordEvent(store.connection(), id, "deweight", why, {
    rule: `confidence x ${DEWEIGHT_FACTOR} (min ${MIN_CONFIDENCE}); weight recomputed`,
    before: snapshot(prev),
    after: snapshot(next)
  }, actor);
  return next;
}
function archiveMemory(store, id, reason, actor = "ui") {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id);
  if (!prev) throw new MemoryNotFoundError(id);
  if (prev.status === "archived") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), id);
    recordEvent(db, id, "archive", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "archived" } }, actor);
    doubtKnowledge(db, id, "archived", why);
  });
  return readAnyMemory(store, id);
}
function restoreMemory(store, id, reason, actor = "ui") {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id);
  if (!prev) throw new MemoryNotFoundError(id);
  if (prev.status === "active") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(nowIso(), id);
    recordEvent(db, id, "restore", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "active" } }, actor);
    db.prepare("UPDATE knowledge SET status = 'candidate', updated_at = ? WHERE memory_id = ? AND status IN ('rejected', 'retired')").run(nowIso(), id);
  });
  return readAnyMemory(store, id);
}
function fadeMemory(db, id, weight, why) {
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', weight = ? WHERE id = ?").run(weight, id);
    recordEvent(db, id, "fade", `Not used for ${why.unusedDays} ${why.unusedDays === 1 ? "day" : "days"}`, { ...why, weight: Number(weight.toFixed(4)) }, "system");
  });
}
function knowledgeCiting(db, id) {
  return db.prepare("SELECT id, code, title, status, source_ids, evidence, issues, memory_id FROM knowledge WHERE source_ids LIKE ? OR memory_id = ?").all(`%"${id}"%`, id).filter((k) => {
    if (k.memory_id === id) return true;
    try {
      return JSON.parse(k.source_ids).includes(id);
    } catch {
      return false;
    }
  });
}
var DOUBT_WHY = {
  corrected: "a memory behind it was corrected",
  archived: "a memory behind it was archived",
  purged: "a memory behind it was deleted"
};
var OPEN = /* @__PURE__ */ new Set(["candidate", "active", "needs_review"]);
function doubtKnowledge(db, id, what, reason, purgedContent) {
  const rows = knowledgeCiting(db, id);
  for (const k of rows) {
    const isRule = k.memory_id === id;
    const purged = what === "purged";
    if (!purged && !OPEN.has(k.status)) continue;
    let sources = JSON.parse(k.source_ids);
    let evidence = JSON.parse(k.evidence || "[]");
    const shown = evidence.filter((e) => e.shows);
    const rests = isRule || shown.length === 0 || shown.some((e) => e.memoryId === id);
    if (!purged && !rests) continue;
    const doubted = OPEN.has(k.status) && rests;
    const status = !doubted ? k.status : isRule && what !== "corrected" ? "rejected" : "needs_review";
    const issues = JSON.parse(k.issues || "[]");
    if (purged) {
      if (isRule) {
        db.prepare("UPDATE knowledge SET title = ?, pattern = '', when_text = '', then_text = '', steps = '[]' WHERE id = ?").run(REMOVED, k.id);
      } else {
        if (rests) issues.push("One of the memories behind it was deleted.");
        sources = sources.filter((s) => s !== id);
        evidence = evidence.filter((e) => e.memoryId !== id);
        if (purgedContent) scrubKnowledgeText(db, k.id, k.memory_id, purgedContent);
      }
    } else if (isRule && what === "archived") {
      issues.push(`Not true: ${reason ?? "its memory was archived"}`);
    }
    db.prepare("UPDATE knowledge SET status = ?, issues = ?, source_ids = ?, evidence = ?, updated_at = ? WHERE id = ?").run(
      status,
      JSON.stringify(issues),
      JSON.stringify(sources),
      JSON.stringify(evidence),
      nowIso(),
      k.id
    );
    if (k.memory_id && doubted && !(isRule && what !== "corrected")) {
      withdrawRule(db, k.memory_id, `Rule ${k.code} is in doubt: ${isRule ? "it was corrected" : DOUBT_WHY[what]}.`, k.id);
    }
  }
  return rows.length;
}
function withdrawRule(db, memoryId, why, knowledgeId, actor = "brain") {
  const own = actor === "ui" ? "" : " AND CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.knowledgeId') END IS NOT NULL";
  const { changes } = db.prepare(`UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ? AND status = 'active'${own}`).run(nowIso(), memoryId);
  if (changes) recordEvent(db, memoryId, "archive", why, { knowledgeId }, actor);
}
var REMOVED = "[removed: source purged]";
function derivedFrom(field, purged) {
  const f = field.replace(/…$/, "").trim();
  if (f.length < 12) return false;
  return purged.includes(f) || f.includes(purged.trim());
}
function ruleText(k) {
  const steps = k.steps.length ? ` Steps: ${k.steps.map((s, i) => `${i + 1}) ${s}`).join(" ")}` : "";
  return k.when ? `${k.title}. WHEN ${k.when} THEN ${k.then}${steps}` : `${k.then}${steps}`;
}
function scrubKnowledgeText(db, knowledgeId, memoryId, purged) {
  const k = db.prepare("SELECT title, when_text, then_text, steps, pattern FROM knowledge WHERE id = ?").get(knowledgeId);
  const steps = JSON.parse(k.steps || "[]").map((x) => derivedFrom(x, purged) ? REMOVED : x);
  const then = derivedFrom(k.then_text, purged) ? REMOVED : k.then_text;
  const when = derivedFrom(k.when_text, purged) ? REMOVED : k.when_text;
  const title = derivedFrom(k.title, purged) ? REMOVED : k.title;
  const pattern = derivedFrom(k.pattern, purged) ? REMOVED : k.pattern;
  db.prepare("UPDATE knowledge SET title = ?, pattern = ?, then_text = ?, when_text = ?, steps = ? WHERE id = ?").run(title, pattern, then, when, JSON.stringify(steps), knowledgeId);
  if (memoryId) db.prepare("UPDATE memories SET content = ? WHERE id = ?").run(ruleText({ title, when, then, steps }), memoryId);
}
function purgeReach(store, id) {
  const db = store.connection();
  const row = readAnyMemory(store, id);
  const count = (sql, ...p) => Number(db.prepare(sql).get(...p)?.c ?? 0);
  const retention = store.settings.brain?.eventRetention ?? 2e4;
  return {
    memoryId: id,
    exists: !!row,
    status: row?.status ?? null,
    relationships: count("SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?", id, id),
    knowledge: knowledgeCiting(db, id).map((k) => ({ id: k.id, code: k.code, title: k.title, status: k.status })),
    recallTraces: count("SELECT COUNT(*) AS c FROM recall_traces WHERE selected LIKE ? OR candidates LIKE ? OR related LIKE ?", `%${id}%`, `%${id}%`, `%${id}%`),
    lifecycleEvents: count("SELECT COUNT(*) AS c FROM memory_events WHERE memory_id = ?", id),
    telemetryEvents: count("SELECT COUNT(*) AS c FROM brain_events WHERE payload LIKE ?", `%${id}%`),
    telemetryRetention: retention,
    limits: [
      "Backups or copies of the database file made outside RealMemory are not touched.",
      `The brain-event telemetry tape keeps this id (never its content) until it rotates out (last ${retention} events).`,
      ...count("SELECT COUNT(*) AS c FROM deliveries WHERE memories LIKE ?", `%${id}%`) ? ["The record of which agents were shown this memory keeps its id, never its content."] : [],
      "SQLite may keep freed pages on disk until the database is vacuumed.",
      ...row?.metadata.learnedBy === "brain" ? ["The brain keeps the masked commands it learned this from until you delete them on the Learning page. It will not bring this lesson back."] : []
    ]
  };
}
function purgeMemory(store, id, confirm) {
  if (confirm !== id) {
    throw new MemoryStoreError("Purge needs explicit confirmation: send the memory id as `confirm`.");
  }
  const db = store.connection();
  const reach = purgeReach(store, id);
  if (!reach.exists) throw new MemoryNotFoundError(id);
  let knowledgeFlagged = 0;
  const content = db.prepare("SELECT content FROM memories WHERE id = ?").get(id).content;
  transaction(db, () => {
    db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id, id);
    db.prepare("DELETE FROM memories WHERE id = ?").run(id);
    redactTraces(db, id, content);
    db.prepare("UPDATE memory_events SET detail = ? WHERE memory_id = ?").run(JSON.stringify({ redacted: true }), id);
    knowledgeFlagged = doubtKnowledge(db, id, "purged", void 0, content);
    recordEvent(db, id, "purge", "Explicit purge", {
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
function redactTraces(db, id, purged) {
  const probe = `%${purged.trim().slice(0, 40)}%`;
  const rows = db.prepare("SELECT id, candidates, selected, related, context FROM recall_traces WHERE selected LIKE ? OR candidates LIKE ? OR related LIKE ? OR context LIKE ?").all(`%${id}%`, `%${id}%`, `%${id}%`, probe);
  for (const r of rows) {
    const scrub = (json) => JSON.stringify(
      JSON.parse(json || "[]").map(
        (e) => e.id === id ? { ...e, content: "[purged]", domain: null, tags: [] } : typeof e.content === "string" ? { ...e, content: scrubText(e.content, purged) } : e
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

// src/project-id.ts
import { createHash } from "crypto";
function deriveProjectId(cwd) {
  return createHash("sha256").update(cwd).digest("hex").slice(0, 16);
}

export {
  NotImplementedError,
  MemoryStoreError,
  MemoryNotFoundError,
  InvalidTypeError,
  InvalidConfidenceError,
  DuplicateRelationshipError,
  SelfRelationshipError,
  recordEvent,
  listEvents,
  recentEvents,
  trueActor,
  readAnyMemory,
  storeMemory,
  relateMemories,
  reinforceMemory,
  deweightMemory,
  archiveMemory,
  restoreMemory,
  fadeMemory,
  withdrawRule,
  ruleText,
  purgeReach,
  purgeMemory,
  deriveProjectId
};
