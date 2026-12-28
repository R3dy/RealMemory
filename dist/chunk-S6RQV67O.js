import {
  MemoryNotFoundError,
  MemoryStoreError
} from "./chunk-I2TEX3FE.js";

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
    after: snapshot(memory)
  }, actor);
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
async function reinforceMemory(store, id, reason) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] }
  });
  recordEvent(store.connection(), id, "reinforce", why, { before: snapshot(prev), after: snapshot(next) });
  return next;
}
async function deweightMemory(store, id, reason) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id);
  const confidence = Math.max(MIN_CONFIDENCE, Number((prev.confidence * DEWEIGHT_FACTOR).toFixed(4)));
  const next = await store.update(id, { confidence });
  recordEvent(store.connection(), id, "deweight", why, {
    rule: `confidence x ${DEWEIGHT_FACTOR} (min ${MIN_CONFIDENCE}); weight recomputed`,
    before: snapshot(prev),
    after: snapshot(next)
  });
  return next;
}
function archiveMemory(store, id, reason) {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id);
  if (!prev) throw new MemoryNotFoundError(id);
  if (prev.status === "archived") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), id);
    recordEvent(db, id, "archive", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "archived" } });
    flagKnowledge(db, id, `Source ${id} was archived: re-check that the rule still holds.`, false);
  });
  return readAnyMemory(store, id);
}
function restoreMemory(store, id, reason) {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id);
  if (!prev) throw new MemoryNotFoundError(id);
  if (prev.status === "active") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(nowIso(), id);
    recordEvent(db, id, "restore", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "active" } });
  });
  return readAnyMemory(store, id);
}
function knowledgeCiting(db, id) {
  return db.prepare("SELECT id, code, title, status, source_ids, evidence, issues, memory_id FROM knowledge WHERE source_ids LIKE ?").all(`%"${id}"%`).filter((k) => {
    try {
      return JSON.parse(k.source_ids).includes(id);
    } catch {
      return false;
    }
  });
}
function flagKnowledge(db, id, issue, remove, purgedContent) {
  const rows = knowledgeCiting(db, id);
  for (const k of rows) {
    const issues = [...JSON.parse(k.issues || "[]"), issue];
    let sources = JSON.parse(k.source_ids);
    let evidence = JSON.parse(k.evidence || "[]");
    if (remove) {
      sources = sources.filter((s) => s !== id);
      evidence = evidence.filter((e) => e.memoryId !== id);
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
      recordEvent(db, k.memory_id, "archive", `Knowledge ${k.code} lost source ${id} to a purge; held for review.`, { knowledgeId: k.id }, "system");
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
function purgeReach(store, id) {
  const db = store.connection();
  const row = db.prepare("SELECT id, status FROM memories WHERE id = ?").get(id);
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
      "SQLite may keep freed pages on disk until the database is vacuumed."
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
    knowledgeFlagged = flagKnowledge(db, id, `Source ${id} was purged: evidence removed, rule held for review.`, true, content);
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

export {
  recordEvent,
  listEvents,
  recentEvents,
  readAnyMemory,
  storeMemory,
  relateMemories,
  reinforceMemory,
  deweightMemory,
  archiveMemory,
  restoreMemory,
  purgeReach,
  purgeMemory
};
