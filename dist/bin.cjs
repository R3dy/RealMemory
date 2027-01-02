#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/errors.ts
var MemoryStoreError, MemoryNotFoundError, InvalidTypeError, InvalidConfidenceError, DuplicateRelationshipError, SelfRelationshipError;
var init_errors = __esm({
  "src/errors.ts"() {
    "use strict";
    MemoryStoreError = class extends Error {
      constructor(message) {
        super(message);
        this.name = "MemoryStoreError";
      }
    };
    MemoryNotFoundError = class extends MemoryStoreError {
      constructor(id2) {
        super(`Memory not found: ${id2}`);
        this.name = "MemoryNotFoundError";
      }
    };
    InvalidTypeError = class extends MemoryStoreError {
      constructor(type) {
        super(`Invalid memory type: ${type}`);
        this.name = "InvalidTypeError";
      }
    };
    InvalidConfidenceError = class extends MemoryStoreError {
      constructor(value) {
        super(`Invalid confidence value: ${value}. Must be in [0, 1]`);
        this.name = "InvalidConfidenceError";
      }
    };
    DuplicateRelationshipError = class extends MemoryStoreError {
      constructor(sourceId, targetId, type) {
        super(
          `Duplicate relationship: ${sourceId} -> ${targetId} (${type}) already exists`
        );
        this.name = "DuplicateRelationshipError";
      }
    };
    SelfRelationshipError = class extends MemoryStoreError {
      constructor(id2) {
        super(`Cannot create relationship from a memory to itself: ${id2}`);
        this.name = "SelfRelationshipError";
      }
    };
  }
});

// src/lifecycle.ts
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
async function storeMemory(store, input, reason, actor = "ui") {
  const db = store.connection();
  const before2 = new Set(
    db.prepare("SELECT id FROM memories").all().map((r) => r.id)
  );
  const memory = await store.store(input);
  const deduplicated = before2.has(memory.id);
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
async function reinforceMemory(store, id2, reason, actor = "ui", by) {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id2, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] }
  });
  recordEvent(store.connection(), id2, "reinforce", why, { before: snapshot(prev), after: snapshot(next), ...witness(by) }, actor);
  return next;
}
async function deweightMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const confidence = Math.max(MIN_CONFIDENCE, Number((prev.confidence * DEWEIGHT_FACTOR).toFixed(4)));
  const next = await store.update(id2, { confidence });
  recordEvent(store.connection(), id2, "deweight", why, {
    rule: `confidence x ${DEWEIGHT_FACTOR} (min ${MIN_CONFIDENCE}); weight recomputed`,
    before: snapshot(prev),
    after: snapshot(next)
  }, actor);
  return next;
}
function archiveMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id2);
  if (!prev) throw new MemoryNotFoundError(id2);
  if (prev.status === "archived") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(nowIso(), id2);
    recordEvent(db, id2, "archive", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "archived" } }, actor);
    doubtKnowledge(db, id2, "archived", why);
  });
  return readAnyMemory(store, id2);
}
function restoreMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const db = store.connection();
  const prev = readAnyMemory(store, id2);
  if (!prev) throw new MemoryNotFoundError(id2);
  if (prev.status === "active") return prev;
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?").run(nowIso(), id2);
    recordEvent(db, id2, "restore", why, { before: snapshot(prev), after: { ...snapshot(prev), status: "active" } }, actor);
    db.prepare("UPDATE knowledge SET status = 'candidate', updated_at = ? WHERE memory_id = ? AND status IN ('rejected', 'retired')").run(nowIso(), id2);
  });
  return readAnyMemory(store, id2);
}
function fadeMemory(db, id2, weight, why) {
  transaction(db, () => {
    db.prepare("UPDATE memories SET status = 'archived', weight = ? WHERE id = ?").run(weight, id2);
    recordEvent(db, id2, "fade", `Not used for ${why.unusedDays} ${why.unusedDays === 1 ? "day" : "days"}`, { ...why, weight: Number(weight.toFixed(4)) }, "system");
  });
}
function knowledgeCiting(db, id2) {
  return db.prepare("SELECT id, code, title, status, source_ids, evidence, issues, memory_id FROM knowledge WHERE source_ids LIKE ? OR memory_id = ?").all(`%"${id2}"%`, id2).filter((k) => {
    if (k.memory_id === id2) return true;
    try {
      return JSON.parse(k.source_ids).includes(id2);
    } catch {
      return false;
    }
  });
}
function doubtKnowledge(db, id2, what, reason, purgedContent) {
  const rows = knowledgeCiting(db, id2);
  for (const k of rows) {
    const isRule = k.memory_id === id2;
    const purged = what === "purged";
    if (!purged && !OPEN.has(k.status)) continue;
    let sources = JSON.parse(k.source_ids);
    let evidence = JSON.parse(k.evidence || "[]");
    const shown = evidence.filter((e) => e.shows);
    const rests = isRule || shown.length === 0 || shown.some((e) => e.memoryId === id2);
    if (!purged && !rests) continue;
    const doubted = OPEN.has(k.status) && rests;
    const status = !doubted ? k.status : isRule && what !== "corrected" ? "rejected" : "needs_review";
    const issues = JSON.parse(k.issues || "[]");
    if (purged) {
      if (isRule) {
        db.prepare("UPDATE knowledge SET title = ?, pattern = '', when_text = '', then_text = '', steps = '[]' WHERE id = ?").run(REMOVED, k.id);
      } else {
        if (rests) issues.push("One of the memories behind it was deleted.");
        sources = sources.filter((s) => s !== id2);
        evidence = evidence.filter((e) => e.memoryId !== id2);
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
function purgeReach(store, id2) {
  const db = store.connection();
  const row = readAnyMemory(store, id2);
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
      ...count("SELECT COUNT(*) AS c FROM deliveries WHERE memories LIKE ?", `%${id2}%`) ? ["The record of which agents were shown this memory keeps its id, never its content."] : [],
      "SQLite may keep freed pages on disk until the database is vacuumed.",
      ...row?.metadata.learnedBy === "brain" ? ["The brain keeps the masked commands it learned this from until you delete them on the Learning page. It will not bring this lesson back."] : []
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
    knowledgeFlagged = doubtKnowledge(db, id2, "purged", void 0, content);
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
  for (const sentence2 of purged.split(/(?<=[.!?])\s+/)) {
    const t = sentence2.trim();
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
var DEWEIGHT_FACTOR, MIN_CONFIDENCE, witness, DOUBT_WHY, OPEN, REMOVED;
var init_lifecycle = __esm({
  "src/lifecycle.ts"() {
    "use strict";
    init_errors();
    DEWEIGHT_FACTOR = 0.6;
    MIN_CONFIDENCE = 0.05;
    witness = (w = {}) => ({
      ...w.session ? { session: w.session } : {},
      ...w.call ? { call: w.call } : {},
      ...w.conversation ? { conversation: w.conversation } : {}
    });
    DOUBT_WHY = {
      corrected: "a memory behind it was corrected",
      archived: "a memory behind it was archived",
      purged: "a memory behind it was deleted"
    };
    OPEN = /* @__PURE__ */ new Set(["candidate", "active", "needs_review"]);
    REMOVED = "[removed: source purged]";
  }
});

// src/project-id.ts
function deriveProjectId(cwd) {
  return (0, import_node_crypto3.createHash)("sha256").update(cwd).digest("hex").slice(0, 16);
}
var import_node_crypto3;
var init_project_id = __esm({
  "src/project-id.ts"() {
    "use strict";
    import_node_crypto3 = require("crypto");
  }
});

// src/service/projects.ts
var projects_exports = {};
__export(projects_exports, {
  MARKER_RELATIVE: () => MARKER_RELATIVE,
  addAlias: () => addAlias,
  attachLegacyMemories: () => attachLegacyMemories,
  createProject: () => createProject,
  defaultProjectName: () => defaultProjectName,
  detectFolder: () => detectFolder,
  getProfile: () => getProfile,
  getProject: () => getProject,
  legacyPathIds: () => legacyPathIds,
  listProfiles: () => listProfiles,
  listProjects: () => listProjects,
  normalizeGitRemote: () => normalizeGitRemote,
  pathFingerprint: () => pathFingerprint,
  readGitRemote: () => readGitRemote,
  readMarker: () => readMarker,
  slugify: () => slugify,
  updateProject: () => updateProject,
  upsertProfile: () => upsertProfile,
  writeMarker: () => writeMarker
});
function now3() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";
}
function normalizeGitRemote(url) {
  let s = url.trim();
  if (!s) return null;
  s = s.replace(/\.git\/?$/i, "").replace(/\/+$/, "");
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(s);
  if (scp) return `${scp[1]}/${scp[2]}`.toLowerCase();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?\/[^\s]+$/i.test(s)) return s.toLowerCase();
  try {
    const u = new URL(s);
    if (u.protocol === "file:") return null;
    return `${u.hostname}${u.pathname}`.replace(/\/+$/, "").toLowerCase();
  } catch {
    return null;
  }
}
function gitDir(dir) {
  let cur = (0, import_node_path4.resolve)(dir);
  for (let i = 0; i < 40; i++) {
    const g = (0, import_node_path4.join)(cur, ".git");
    if ((0, import_node_fs4.existsSync)(g)) {
      try {
        if ((0, import_node_fs4.statSync)(g).isDirectory()) return g;
        const m = /^gitdir:\s*(.+)$/m.exec((0, import_node_fs4.readFileSync)(g, "utf8"));
        if (m) {
          const wt = (0, import_node_path4.resolve)(cur, m[1].trim());
          const common = (0, import_node_path4.join)(wt, "commondir");
          if ((0, import_node_fs4.existsSync)(common)) return (0, import_node_path4.resolve)(wt, (0, import_node_fs4.readFileSync)(common, "utf8").trim());
          return wt;
        }
      } catch {
        return null;
      }
    }
    const up = (0, import_node_path4.dirname)(cur);
    if (up === cur) break;
    cur = up;
  }
  return null;
}
function readGitRemote(dir) {
  const g = gitDir(dir);
  if (!g) return null;
  try {
    const cfg = (0, import_node_fs4.readFileSync)((0, import_node_path4.join)(g, "config"), "utf8");
    const sections = cfg.split(/^\[/m);
    let first = null;
    for (const sec of sections) {
      const head = /^remote\s+"([^"]+)"\]/.exec(sec);
      if (!head) continue;
      const url = /^\s*url\s*=\s*(.+)$/m.exec(sec)?.[1]?.trim() ?? null;
      if (!url) continue;
      if (head[1] === "origin") return url;
      first ??= url;
    }
    return first;
  } catch {
    return null;
  }
}
function legacyPathIds(dir) {
  const out = /* @__PURE__ */ new Set();
  const abs = (0, import_node_path4.resolve)(dir);
  out.add(deriveProjectId(abs));
  out.add(deriveProjectId(abs + "/"));
  out.add(deriveProjectId(dir));
  try {
    const real = (0, import_node_fs4.realpathSync)(abs);
    out.add(deriveProjectId(real));
  } catch {
  }
  return [...out];
}
function readMarker(dir) {
  const p = (0, import_node_path4.join)(dir, MARKER_RELATIVE);
  if (!(0, import_node_fs4.existsSync)(p)) return null;
  try {
    const m = JSON.parse((0, import_node_fs4.readFileSync)(p, "utf8"));
    return typeof m.projectId === "string" && /^prj_[a-z0-9]+$/.test(m.projectId) ? m : null;
  } catch {
    return null;
  }
}
function writeMarker(dir, marker) {
  const p = (0, import_node_path4.join)(dir, MARKER_RELATIVE);
  (0, import_node_fs4.mkdirSync)((0, import_node_path4.dirname)(p), { recursive: true });
  (0, import_node_fs4.writeFileSync)(p, JSON.stringify(marker, null, 2) + "\n");
  return p;
}
function rowToProject(r) {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    kind: r.kind ?? "codebase",
    purpose: r.purpose ?? "",
    rootHint: r.root_hint ?? null,
    gitRemote: r.git_remote ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}
function rowToProfile(r) {
  const arr = (v) => {
    try {
      const x = JSON.parse(String(v ?? "[]"));
      return Array.isArray(x) ? x.map(String) : [];
    } catch {
      return [];
    }
  };
  return {
    id: r.id,
    projectId: r.project_id,
    slug: r.slug,
    name: r.name,
    role: r.role ?? "",
    principles: arr(r.principles),
    preferences: arr(r.preferences),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}
function getProject(db, idOrAlias) {
  const direct = db.prepare("SELECT * FROM projects WHERE id = ?").get(idOrAlias);
  if (direct) return rowToProject(direct);
  const alias = db.prepare("SELECT project_id FROM project_aliases WHERE alias = ?").get(idOrAlias);
  if (alias) {
    const r = db.prepare("SELECT * FROM projects WHERE id = ?").get(alias.project_id);
    return r ? rowToProject(r) : null;
  }
  const bySlug = db.prepare("SELECT * FROM projects WHERE slug = ? ORDER BY created_at LIMIT 1").get(idOrAlias);
  return bySlug ? rowToProject(bySlug) : null;
}
function listProjects(db) {
  const rows = db.prepare("SELECT * FROM projects ORDER BY updated_at DESC").all();
  return rows.map((r) => {
    const p = rowToProject(r);
    const c = db.prepare("SELECT COUNT(*) AS c, MAX(updated_at) AS last FROM memories WHERE status = 'active' AND project_id = ?").get(p.id);
    return { ...p, memories: c.c, lastActivity: c.last, profiles: listProfiles(db, p.id) };
  });
}
function addAlias(db, alias, projectId, kind) {
  db.prepare("INSERT OR IGNORE INTO project_aliases (alias, project_id, kind, created_at) VALUES (?, ?, ?, ?)").run(alias, projectId, kind, now3());
}
function createProject(db, input) {
  const id2 = `prj_${(0, import_node_crypto4.randomBytes)(6).toString("hex")}`;
  const t = now3();
  const name = input.name.trim().slice(0, 120) || "Untitled project";
  const remote = input.gitRemote ? normalizeGitRemote(input.gitRemote) : null;
  db.prepare(
    "INSERT INTO projects (id, name, slug, kind, purpose, root_hint, git_remote, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(id2, name, slugify(name), input.kind ?? "codebase", (input.purpose ?? "").slice(0, 4e3), input.rootPath ?? null, remote, t, t);
  if (remote) addAlias(db, `git:${remote}`, id2, "git-remote");
  return getProject(db, id2);
}
function updateProject(db, id2, patch) {
  const p = getProject(db, id2);
  if (!p) throw new Error("Project not found.");
  const name = patch.name?.trim() ? patch.name.trim().slice(0, 120) : p.name;
  const remote = patch.gitRemote === void 0 ? p.gitRemote : patch.gitRemote ? normalizeGitRemote(patch.gitRemote) : null;
  db.prepare("UPDATE projects SET name = ?, slug = ?, kind = ?, purpose = ?, root_hint = ?, git_remote = ?, updated_at = ? WHERE id = ?").run(
    name,
    slugify(name),
    patch.kind ?? p.kind,
    patch.purpose !== void 0 ? patch.purpose.slice(0, 4e3) : p.purpose,
    patch.rootPath ?? p.rootHint,
    remote,
    now3(),
    p.id
  );
  if (remote) addAlias(db, `git:${remote}`, p.id, "git-remote");
  return getProject(db, p.id);
}
function detectFolder(db, path) {
  const abs = (0, import_node_path4.resolve)(path);
  const exists = (0, import_node_fs4.existsSync)(abs);
  const isDirectory = exists && (0, import_node_fs4.statSync)(abs).isDirectory();
  const marker = isDirectory ? readMarker(abs) : null;
  const remoteRaw = isDirectory ? readGitRemote(abs) : null;
  const remote = remoteRaw ? normalizeGitRemote(remoteRaw) : null;
  let project = null;
  let matchedBy = null;
  if (marker) {
    project = getProject(db, marker.projectId);
    if (project) matchedBy = "marker";
  }
  if (!project && remote) {
    project = getProject(db, `git:${remote}`);
    if (project) matchedBy = "git-remote";
  }
  const ids = legacyPathIds(abs);
  if (!project) {
    project = getProject(db, `path:${abs}`);
    if (project) matchedBy = "path";
  }
  if (!project) {
    for (const lid of ids) {
      project = getProject(db, lid);
      if (project) {
        matchedBy = "legacy-path";
        break;
      }
    }
  }
  const placeholders = ids.map(() => "?").join(",");
  const legacyMemoryCount = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE project_id IN (${placeholders})`).get(...ids).c;
  return { path: abs, exists, isDirectory, marker, gitRemote: remote, project, matchedBy, legacyIds: ids, legacyMemoryCount };
}
function attachLegacyMemories(db, legacyIds, projectId) {
  if (legacyIds.length === 0) return 0;
  const placeholders = legacyIds.map(() => "?").join(",");
  const rows = db.prepare(`SELECT id, project_id FROM memories WHERE project_id IN (${placeholders})`).all(...legacyIds);
  for (const lid of legacyIds) addAlias(db, lid, projectId, "legacy-path-hash");
  db.prepare(`UPDATE memories SET project_id = ? WHERE project_id IN (${placeholders})`).run(projectId, ...legacyIds);
  db.prepare(`UPDATE knowledge SET project_id = ? WHERE project_id IN (${placeholders})`).run(projectId, ...legacyIds);
  for (const r of rows) {
    recordEvent(db, r.id, "attach_project", "Attached to a project during onboarding", { from: r.project_id, to: projectId }, "service");
  }
  return rows.length;
}
function listProfiles(db, projectId) {
  return db.prepare("SELECT * FROM agent_profiles WHERE project_id = ? ORDER BY created_at").all(projectId).map(rowToProfile);
}
function getProfile(db, projectId, slug) {
  const r = slug ? db.prepare("SELECT * FROM agent_profiles WHERE project_id = ? AND slug = ?").get(projectId, slug) : db.prepare("SELECT * FROM agent_profiles WHERE project_id = ? ORDER BY created_at LIMIT 1").get(projectId);
  return r ? rowToProfile(r) : null;
}
function upsertProfile(db, projectId, input) {
  const slug = slugify(input.slug || input.name);
  const t = now3();
  const clean2 = (a) => (a ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 30).map((s) => s.slice(0, 400));
  const existing = getProfile(db, projectId, slug);
  if (existing) {
    db.prepare("UPDATE agent_profiles SET name = ?, role = ?, principles = ?, preferences = ?, updated_at = ? WHERE id = ?").run(
      input.name.trim().slice(0, 80) || existing.name,
      input.role.trim().slice(0, 2e3),
      JSON.stringify(clean2(input.principles)),
      JSON.stringify(clean2(input.preferences)),
      t,
      existing.id
    );
  } else {
    db.prepare(
      "INSERT INTO agent_profiles (id, project_id, slug, name, role, principles, preferences, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      `apf_${(0, import_node_crypto4.randomBytes)(6).toString("hex")}`,
      projectId,
      slug,
      input.name.trim().slice(0, 80) || slug,
      input.role.trim().slice(0, 2e3),
      JSON.stringify(clean2(input.principles)),
      JSON.stringify(clean2(input.preferences)),
      t,
      t
    );
  }
  return getProfile(db, projectId, slug);
}
function pathFingerprint(p) {
  return (0, import_node_crypto4.createHash)("sha256").update((0, import_node_path4.resolve)(p)).digest("hex").slice(0, 8);
}
function defaultProjectName(dir) {
  try {
    const pkg = JSON.parse((0, import_node_fs4.readFileSync)((0, import_node_path4.join)(dir, "package.json"), "utf8"));
    if (pkg.name && typeof pkg.name === "string") return pkg.name.replace(/^@[^/]+\//, "");
  } catch {
  }
  return (0, import_node_path4.basename)((0, import_node_path4.resolve)(dir));
}
var import_node_crypto4, import_node_fs4, import_node_path4, MARKER_RELATIVE;
var init_projects = __esm({
  "src/service/projects.ts"() {
    "use strict";
    import_node_crypto4 = require("crypto");
    import_node_fs4 = require("fs");
    import_node_path4 = require("path");
    init_project_id();
    init_lifecycle();
    MARKER_RELATIVE = (0, import_node_path4.join)(".realmemory", "project.json");
  }
});

// src/bin.ts
var bin_exports = {};
__export(bin_exports, {
  parseArgs: () => parseArgs
});
module.exports = __toCommonJS(bin_exports);

// src/mcp-server.ts
var import_server = require("@modelcontextprotocol/sdk/server/index.js");
var import_stdio = require("@modelcontextprotocol/sdk/server/stdio.js");
var import_types = require("@modelcontextprotocol/sdk/types.js");
var import_zod = require("zod");

// src/store.ts
var import_node_fs2 = require("fs");
var import_node_path2 = require("path");
var import_node_os2 = require("os");
init_errors();

// src/db/dialect.ts
async function openDatabase(path) {
  if (typeof Bun !== "undefined") {
    const { Database } = await import("bun:sqlite");
    const db2 = new Database(path);
    return wrapBunDb(db2);
  }
  const BetterSqlite3 = (await import("better-sqlite3")).default;
  const db = new BetterSqlite3(path);
  return wrapBetterSqlite3(db);
}
function wrapBunStatement(stmt) {
  return {
    all(...params) {
      return stmt.all(...params);
    },
    get(...params) {
      return stmt.get(...params);
    },
    run(...params) {
      return stmt.run(...params);
    }
  };
}
function wrapBunDb(db) {
  return {
    prepare(sql) {
      return wrapBunStatement(db.prepare(sql));
    },
    exec(sql) {
      db.exec(sql);
    },
    close() {
      db.close();
    }
  };
}
function wrapBetterSqlite3(db) {
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        all(...params) {
          return stmt.all(...params);
        },
        get(...params) {
          return stmt.get(...params);
        },
        run(...params) {
          const res = stmt.run(...params);
          return {
            changes: res.changes,
            lastInsertRowid: typeof res.lastInsertRowid === "bigint" ? Number(res.lastInsertRowid) : res.lastInsertRowid
          };
        }
      };
    },
    exec(sql) {
      db.exec(sql);
    },
    close() {
      db.close();
    }
  };
}

// src/db/schema.ts
var SCHEMA_V1 = `
-- Schema version tracking
CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Memories table
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  type TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'project',
  tags TEXT NOT NULL DEFAULT '[]',
  weight REAL NOT NULL DEFAULT 0.5,
  confidence REAL NOT NULL DEFAULT 0.5,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  access_count INTEGER NOT NULL DEFAULT 0,
  reinforcement_count INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}',
  embedding BLOB,
  status TEXT NOT NULL DEFAULT 'active',
  project_id TEXT
);

-- Relationships table
CREATE TABLE IF NOT EXISTS relationships (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (source_id) REFERENCES memories(id),
  FOREIGN KEY (target_id) REFERENCES memories(id),
  UNIQUE(source_id, target_id, type)
);

-- FTS5 full-text search on memory content and tags
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content,
  tags,
  content='memories',
  content_rowid='rowid'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES('delete', old.rowid, old.content, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES('delete', old.rowid, old.content, old.tags);
  INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
END;

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(type);
CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope);
CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status);
CREATE INDEX IF NOT EXISTS idx_memories_project ON memories(project_id);
CREATE INDEX IF NOT EXISTS idx_memories_weight ON memories(weight);
CREATE INDEX IF NOT EXISTS idx_relationships_source ON relationships(source_id);
CREATE INDEX IF NOT EXISTS idx_relationships_target ON relationships(target_id);
`;
var SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;
var SCHEMA_V3 = `
-- Domain: primary technology/topic (e.g. "aws", "testing", "opencode")
ALTER TABLE memories ADD COLUMN domain TEXT;

-- Source: JSON { project, session, ref, refType } tracking origin
ALTER TABLE memories ADD COLUMN source TEXT NOT NULL DEFAULT '{}';

-- Category: sub-classification within type (e.g. "gotcha", "cost", "safety")
ALTER TABLE memories ADD COLUMN category TEXT;

-- Indexes for the new columns
CREATE INDEX IF NOT EXISTS idx_memories_domain ON memories(domain);
CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
`;
var SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS metrics (
  id TEXT PRIMARY KEY,
  metric_name TEXT NOT NULL,
  metric_value REAL NOT NULL,
  session_id TEXT,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_metrics_name ON metrics(metric_name);
CREATE INDEX IF NOT EXISTS idx_metrics_recorded ON metrics(recorded_at);
`;
var SCHEMA_V5 = `
CREATE TABLE IF NOT EXISTS brain_events (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT,
  kind        TEXT NOT NULL,
  payload     TEXT NOT NULL DEFAULT '{}',
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brain_events_seq  ON brain_events(seq);
CREATE INDEX IF NOT EXISTS idx_brain_events_kind ON brain_events(kind);
`;
var SCHEMA_V6 = `
CREATE TABLE IF NOT EXISTS memory_events (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  reason      TEXT,
  actor       TEXT NOT NULL DEFAULT 'ui',
  detail      TEXT NOT NULL DEFAULT '{}',
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memory_events_memory ON memory_events(memory_id);

CREATE TABLE IF NOT EXISTS recall_traces (
  id             TEXT PRIMARY KEY,
  query          TEXT NOT NULL,
  scope          TEXT NOT NULL,
  project_id     TEXT,
  origin         TEXT NOT NULL DEFAULT 'ui',
  mode           TEXT NOT NULL,
  eligible_count INTEGER NOT NULL DEFAULT 0,
  threshold      REAL,
  limit_n        INTEGER,
  candidates     TEXT NOT NULL DEFAULT '[]',
  selected       TEXT NOT NULL DEFAULT '[]',
  related        TEXT NOT NULL DEFAULT '[]',
  context        TEXT NOT NULL DEFAULT '',
  side_effects   TEXT NOT NULL DEFAULT '{}',
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recall_traces_created ON recall_traces(created_at);

CREATE TABLE IF NOT EXISTS consolidation_runs (
  id          TEXT PRIMARY KEY,
  scope       TEXT NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL,
  method      TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  created_at  TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL,
  lineage         TEXT NOT NULL,
  version         INTEGER NOT NULL DEFAULT 1,
  status          TEXT NOT NULL DEFAULT 'candidate',
  kind            TEXT NOT NULL DEFAULT 'procedural',
  title           TEXT NOT NULL,
  pattern         TEXT NOT NULL DEFAULT '',
  when_text       TEXT NOT NULL DEFAULT '',
  then_text       TEXT NOT NULL DEFAULT '',
  steps           TEXT NOT NULL DEFAULT '[]',
  scope           TEXT NOT NULL DEFAULT 'project',
  project_id      TEXT,
  domain          TEXT,
  source_ids      TEXT NOT NULL DEFAULT '[]',
  evidence        TEXT NOT NULL DEFAULT '[]',
  counterexamples TEXT NOT NULL DEFAULT '[]',
  exceptions      TEXT NOT NULL DEFAULT '[]',
  issues          TEXT NOT NULL DEFAULT '[]',
  memory_id       TEXT,
  run_id          TEXT,
  supersedes      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_knowledge_lineage ON knowledge(lineage);
CREATE INDEX IF NOT EXISTS idx_knowledge_status ON knowledge(status);

CREATE TABLE IF NOT EXISTS eval_runs (
  id               TEXT PRIMARY KEY,
  status           TEXT NOT NULL,
  task_set         TEXT NOT NULL,
  task_set_version TEXT NOT NULL,
  config           TEXT NOT NULL DEFAULT '{}',
  snapshot         TEXT NOT NULL DEFAULT '{}',
  summary          TEXT NOT NULL DEFAULT '{}',
  error            TEXT,
  created_at       TEXT NOT NULL,
  finished_at      TEXT
);

CREATE TABLE IF NOT EXISTS eval_cases (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL,
  case_id     TEXT NOT NULL,
  family      TEXT NOT NULL,
  condition   TEXT NOT NULL,
  status      TEXT NOT NULL,
  passed      INTEGER,
  output      TEXT,
  retrieved   TEXT NOT NULL DEFAULT '[]',
  grade       TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  started_at  TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_eval_cases_run ON eval_cases(run_id);
`;
var SCHEMA_V7 = `
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'codebase',
  purpose     TEXT NOT NULL DEFAULT '',
  root_hint   TEXT,
  git_remote  TEXT,
  settings    TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_aliases (
  alias       TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  kind        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_aliases_project ON project_aliases(project_id);

CREATE TABLE IF NOT EXISTS agent_profiles (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  slug        TEXT NOT NULL,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT '',
  principles  TEXT NOT NULL DEFAULT '[]',
  preferences TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE(project_id, slug)
);

CREATE TABLE IF NOT EXISTS access_tokens (
  id           TEXT PRIMARY KEY,
  label        TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  project_id   TEXT,
  profile_slug TEXT,
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);

CREATE TABLE IF NOT EXISTS ingest_jobs (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  status      TEXT NOT NULL,
  options     TEXT NOT NULL DEFAULT '{}',
  progress    TEXT NOT NULL DEFAULT '{}',
  result      TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  created_at  TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS agent_sessions (
  id           TEXT PRIMARY KEY,
  project_id   TEXT,
  profile_slug TEXT,
  client       TEXT,
  token_id     TEXT,
  via          TEXT NOT NULL DEFAULT 'local',
  started_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ended_at     TEXT,
  calls        INTEGER NOT NULL DEFAULT 0
);
`;
var SCHEMA_V8 = `
ALTER TABLE agent_sessions ADD COLUMN first_call_at TEXT;
ALTER TABLE agent_sessions ADD COLUMN last_tool TEXT;
`;
var SCHEMA_V9 = `
ALTER TABLE memories ADD COLUMN last_used_at TEXT;
UPDATE memories SET last_used_at = updated_at WHERE access_count > 0 OR reinforcement_count > 0;
`;
var SCHEMA_V10 = `
CREATE TABLE IF NOT EXISTS deliveries (
  id           TEXT PRIMARY KEY,
  tool         TEXT NOT NULL,
  session_id   TEXT NOT NULL,
  run          TEXT,
  call_id      TEXT,
  project_id   TEXT,
  profile_slug TEXT,
  client       TEXT,
  trace_id     TEXT,
  memories     TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deliveries_created ON deliveries(created_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_call ON deliveries(call_id);
`;
var MIGRATIONS = {
  1: SCHEMA_V1,
  2: SCHEMA_V2,
  3: SCHEMA_V3,
  4: SCHEMA_V4,
  5: SCHEMA_V5,
  6: SCHEMA_V6,
  7: SCHEMA_V7,
  8: SCHEMA_V8,
  9: SCHEMA_V9,
  10: SCHEMA_V10
};
function runMigrations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  const applied = /* @__PURE__ */ new Set();
  const rows = db.prepare("SELECT version FROM schema_version").all();
  for (const row of rows) {
    applied.add(row.version);
  }
  const versions = Object.keys(MIGRATIONS).map((v) => Number(v)).sort((a, b) => a - b);
  for (const v of versions) {
    if (!applied.has(v)) {
      db.exec(MIGRATIONS[v]);
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(v);
    }
  }
}

// src/db/ulid.ts
var ENCODE = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
var TIME_LEN = 10;
var RAND_LEN = 16;
var lastTime = 0;
var lastRand = [];
function generateUlid() {
  const now4 = Date.now();
  let rand;
  if (now4 === lastTime) {
    rand = lastRand.slice();
    for (let i = RAND_LEN - 1; i >= 0; i--) {
      if (rand[i] === 31) {
        rand[i] = 0;
      } else {
        rand[i]++;
        break;
      }
    }
  } else {
    rand = new Array(RAND_LEN);
    for (let i = 0; i < RAND_LEN; i++) {
      rand[i] = Math.floor(Math.random() * 32);
    }
  }
  lastTime = now4;
  lastRand = rand;
  let id2 = "";
  let ts = now4;
  for (let i = TIME_LEN - 1; i >= 0; i--) {
    const mod = ts % 32;
    id2 = ENCODE[mod] + id2;
    ts = Math.floor(ts / 32);
  }
  for (let i = 0; i < RAND_LEN; i++) {
    id2 += ENCODE[rand[i]];
  }
  return id2;
}

// src/scrub.ts
var SECRET_PATTERNS = [
  // AWS access keys.
  /AKIA[0-9A-Z]{16}/g,
  // AWS secret keys (40-char base64 after an aws_secret_access_key assignment).
  /aws_secret_access_key["\s:=]+["']?[A-Za-z0-9/+=]{40}/gi,
  // GitHub personal access tokens.
  /ghp_[a-zA-Z0-9]{36}/g,
  // GitHub OAuth tokens.
  /gho_[a-zA-Z0-9]{36}/g,
  // GitHub app tokens.
  /ghs_[a-zA-Z0-9]{36}/g,
  // GitHub refresh tokens.
  /ghr_[a-zA-Z0-9]{76}/g,
  // OpenAI API keys.
  /sk-[a-zA-Z0-9]{48}/g,
  // Slack tokens (bot, user, app, oauth, legacy).
  /xox[bpoa]-[a-zA-Z0-9-]+/g,
  // Bearer tokens.
  /Bearer\s+[a-zA-Z0-9_\-.=]+/g,
  // Private keys (PEM format, any key type).
  /-----BEGIN\s+[A-Z\s]+PRIVATE\s+KEY-----[\s\S]*?-----END\s+[A-Z\s]+PRIVATE\s+KEY-----/g,
  // Generic password assignments (quoted or bare value, >= 4 chars).
  /(password|passwd|pwd)["\s:=]+["']?[^\s"']{4,}/gi,
  // Generic API key / token / secret assignments (quoted or bare value >= 20 chars).
  /(api_key|apikey|api-key|access_token|access-token|secret_key|secret-key)["\s:=]+["']?[a-zA-Z0-9_\-]{20,}/gi
];
function scrubSecrets(content) {
  let scrubbed = content;
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    scrubbed = scrubbed.replace(pattern, "[REDACTED]");
  }
  return scrubbed;
}

// src/weighting.ts
function computeWeight(memory, relevanceScore, config) {
  const recencyFactor = computeRecencyFactor(memory.createdAt, config.decayHalfLifeDays);
  const relevanceFactor = clamp01(relevanceScore);
  const frequencyFactor = computeFrequencyFactor(memory.accessCount, memory.reinforcementCount);
  const confidenceFactor = clamp01(memory.confidence);
  return clamp01(recencyFactor * relevanceFactor * frequencyFactor * confidenceFactor);
}
function recallScore(relevance, weight) {
  return clamp01(relevance) * clamp01(weight) ** 0.3;
}
function computeRecencyFactor(createdAt, decayDays, now4 = /* @__PURE__ */ new Date()) {
  const ageMs = now4.getTime() - new Date(createdAt).getTime();
  const ageDays = ageMs / (1e3 * 60 * 60 * 24);
  return Math.exp(-ageDays / decayDays);
}
function computeFrequencyFactor(accessCount, reinforcementCount) {
  const maxExpected = 100;
  const ratio = Math.log(1 + accessCount + reinforcementCount) / Math.log(1 + maxExpected);
  return clamp01(0.5 + 0.5 * ratio);
}
function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

// src/lexical.ts
var FILLER = new Set(
  "a an the this that these those is are was were be been being am i you he she it we they my your his her its our their me him us them do does did has have had should would could can will must please also just very really so".split(" ")
);
var QUALIFIERS = new Set(
  "not no never none without cannot except unless only until if when while stop avoid".split(" ")
);
var ORDERED = new Set("before after over under than instead rather from to then into".split(" "));
function words(text) {
  return (text.toLowerCase().replace(/[\u2018\u2019]/g, "'").match(/[\p{L}\p{N}]+(?:['.][\p{L}\p{N}]+)*/gu) ?? []).map((w) => w.endsWith("n't") ? "not" : w).filter((w) => !FILLER.has(w)).map((w) => w.length > 3 && /[^s\d]s$/.test(w) ? w.slice(0, -1) : w);
}
function addsNothing(next, prev) {
  const a = words(next);
  const b = words(prev);
  if (a.length === 0) return next.trim() === prev.trim();
  const known = new Set(b);
  if (a.some((w) => !known.has(w))) return false;
  const qualifiers = (t) => t.filter((w) => QUALIFIERS.has(w)).join(" ");
  if (qualifiers(a) !== qualifiers(b)) return false;
  if (![...a, ...b].some((w) => QUALIFIERS.has(w) || ORDERED.has(w) || /\d/.test(w))) return true;
  let i = 0;
  for (const w of b) if (i < a.length && w === a[i]) i++;
  return i === a.length;
}
function containsStatement(outer, inner) {
  const norm = (t) => t.trim().toLowerCase();
  const o = norm(outer);
  const i = norm(inner);
  if (i.length <= 20) return o === i;
  for (let at = o.indexOf(i); at !== -1; at = o.indexOf(i, at + 1)) {
    const before2 = o.slice(0, at).trimEnd();
    const after = o.slice(at + i.length);
    const startsClean = before2 === "" || /[.!?:;]$/.test(before2) || /\n\s*$/.test(o.slice(0, at));
    const endsClean = after.trim() === "" || /^\s*[.!?\n]/.test(after) || /[.!?]$/.test(i) && /^\s/.test(after);
    if (startsClean && endsClean) return true;
  }
  return false;
}

// src/store.ts
init_lifecycle();

// src/config.ts
var import_node_fs = require("fs");
var import_node_path = require("path");
var import_node_os = require("os");
var DEFAULT_DECAY_DAYS = 90;
var DEFAULTS = {
  storagePath: "~/.opencode/realmemory/data.db",
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  decayHalfLifeDays: DEFAULT_DECAY_DAYS,
  decayIntervalHours: 24,
  recallThreshold: 0.3,
  duplicateSimilarityThreshold: 0.92,
  crossProjectPromotionThreshold: 2,
  maxRecallResults: 5,
  autoCapture: true,
  autoSummarize: false,
  archiveThreshold: 0.05,
  maxRelatedPerMemory: 3,
  autoStartBrowser: true,
  allowedHosts: [],
  concisenessCap: 280,
  autoRelate: true,
  brainLoop: true,
  compactingIntervalHours: 4
};
function loadConfig(projectDir) {
  let config = {};
  const globalPath = (0, import_node_path.join)((0, import_node_os.homedir)(), ".config", "opencode", "realmemory.json");
  if ((0, import_node_fs.existsSync)(globalPath)) {
    try {
      config = { ...config, ...readJsonFile(globalPath) };
    } catch {
    }
  }
  const projectPath = (0, import_node_path.join)(
    projectDir || process.cwd(),
    ".realmemory",
    "config.json"
  );
  if ((0, import_node_fs.existsSync)(projectPath)) {
    try {
      const { allowedHosts: _ignored, ...project } = readJsonFile(projectPath);
      config = { ...config, ...project };
    } catch {
    }
  }
  return { ...DEFAULTS, ...config };
}
function validateConfig(config) {
  if (config.decayHalfLifeDays !== void 0 && config.decayHalfLifeDays <= 0) {
    throw new Error("decayHalfLifeDays must be > 0");
  }
  if (config.decayIntervalHours !== void 0 && (config.decayIntervalHours <= 0 || Number.isNaN(config.decayIntervalHours))) {
    throw new Error("decayIntervalHours must be > 0");
  }
  if (config.recallThreshold !== void 0 && (config.recallThreshold < 0 || config.recallThreshold > 1)) {
    throw new Error("recallThreshold must be in [0, 1]");
  }
  if (config.duplicateSimilarityThreshold !== void 0 && (config.duplicateSimilarityThreshold < 0 || config.duplicateSimilarityThreshold > 1)) {
    throw new Error("duplicateSimilarityThreshold must be in [0, 1]");
  }
  if (config.crossProjectPromotionThreshold !== void 0 && (!Number.isInteger(config.crossProjectPromotionThreshold) || config.crossProjectPromotionThreshold < 1)) {
    throw new Error("crossProjectPromotionThreshold must be a positive integer");
  }
  if (config.archiveThreshold !== void 0 && (config.archiveThreshold < 0 || config.archiveThreshold > 1)) {
    throw new Error("archiveThreshold must be in [0, 1]");
  }
  if (config.maxRecallResults !== void 0 && config.maxRecallResults < 0) {
    throw new Error("maxRecallResults must be >= 0");
  }
  if (config.autoStartBrowser !== void 0 && typeof config.autoStartBrowser !== "boolean") {
    throw new Error("autoStartBrowser must be a boolean");
  }
  if (config.allowedHosts !== void 0 && (!Array.isArray(config.allowedHosts) || !config.allowedHosts.every((h) => typeof h === "string"))) {
    throw new Error("allowedHosts must be an array of host names");
  }
  if (config.concisenessCap !== void 0 && (config.concisenessCap <= 0 || !Number.isFinite(config.concisenessCap))) {
    throw new Error("concisenessCap must be > 0");
  }
  if (config.compactingIntervalHours !== void 0 && (config.compactingIntervalHours <= 0 || Number.isNaN(config.compactingIntervalHours))) {
    throw new Error("compactingIntervalHours must be > 0");
  }
  if (config.autoRelate !== void 0 && typeof config.autoRelate !== "boolean") {
    throw new Error("autoRelate must be a boolean");
  }
  if (config.brainLoop !== void 0 && typeof config.brainLoop !== "boolean") {
    throw new Error("brainLoop must be a boolean");
  }
  if (config.brain?.predictionError !== void 0 && typeof config.brain.predictionError !== "boolean") {
    throw new Error("brain.predictionError must be a boolean");
  }
  if (config.brain?.inhibition !== void 0) {
    const valid = ["off", "warn", "rewrite", "block"];
    if (!valid.includes(config.brain.inhibition)) {
      throw new Error(`brain.inhibition must be one of: ${valid.join(", ")}`);
    }
  }
  if (config.brain?.arousalModulation !== void 0 && typeof config.brain.arousalModulation !== "boolean") {
    throw new Error("brain.arousalModulation must be a boolean");
  }
  if (config.brain?.toolDefinitionNotes !== void 0 && typeof config.brain.toolDefinitionNotes !== "boolean") {
    throw new Error("brain.toolDefinitionNotes must be a boolean");
  }
  if (config.brain?.schemaFormation !== void 0 && typeof config.brain.schemaFormation !== "boolean") {
    throw new Error("brain.schemaFormation must be a boolean");
  }
  if (config.brain?.schemaFormationThreshold !== void 0 && (typeof config.brain.schemaFormationThreshold !== "number" || config.brain.schemaFormationThreshold < 0.5 || config.brain.schemaFormationThreshold > 1)) {
    throw new Error("brain.schemaFormationThreshold must be a number in [0.5, 1]");
  }
  if (config.brain?.schemaFormationMinCluster !== void 0 && (!Number.isInteger(config.brain.schemaFormationMinCluster) || config.brain.schemaFormationMinCluster < 2)) {
    throw new Error("brain.schemaFormationMinCluster must be an integer >= 2");
  }
  if (config.brain?.workingMemory !== void 0 && typeof config.brain.workingMemory !== "boolean") {
    throw new Error("brain.workingMemory must be a boolean");
  }
  if (config.brain?.workingMemoryTokens !== void 0) {
    if (typeof config.brain.workingMemoryTokens !== "number" || config.brain.workingMemoryTokens < 200 || config.brain.workingMemoryTokens > 4e3) {
      throw new Error("brain.workingMemoryTokens must be a number in [200, 4000]");
    }
  }
  if (config.brain?.events !== void 0 && typeof config.brain.events !== "boolean") {
    throw new Error("brain.events must be a boolean");
  }
  if (config.brain?.eventRetention !== void 0) {
    if (!Number.isInteger(config.brain.eventRetention) || config.brain.eventRetention < 1e3) {
      throw new Error("brain.eventRetention must be an integer >= 1000");
    }
  }
  if (config.brain?.selfModel !== void 0 && typeof config.brain.selfModel !== "boolean") {
    throw new Error("brain.selfModel must be a boolean");
  }
  if (config.brain?.identityTokens !== void 0) {
    if (typeof config.brain.identityTokens !== "number" || config.brain.identityTokens < 100 || config.brain.identityTokens > 1e3) {
      throw new Error("brain.identityTokens must be a number in [100, 1000]");
    }
  }
  if (config.brain?.traits !== void 0 && typeof config.brain.traits !== "boolean") {
    throw new Error("brain.traits must be a boolean");
  }
  if (config.brain?.traitLearningRate !== void 0) {
    if (typeof config.brain.traitLearningRate !== "number" || config.brain.traitLearningRate < 0 || config.brain.traitLearningRate > 0.05) {
      throw new Error(
        "brain.traitLearningRate must be a number in [0, 0.05]"
      );
    }
  }
  if (config.brain?.affect !== void 0 && typeof config.brain.affect !== "boolean") {
    throw new Error("brain.affect must be a boolean");
  }
}
function readJsonFile(path) {
  const content = (0, import_node_fs.readFileSync)(path, "utf-8");
  const stripped = content.replace(/\/\/.*$/gm, "");
  return JSON.parse(stripped);
}

// src/embeddings.ts
async function createEmbeddingProvider(config) {
  if (config.embeddingApiUrl && config.embeddingApiKey) {
    return createRemoteProvider(config);
  }
  if (!config.embeddingModel) {
    return null;
  }
  try {
    return await createLocalProvider(config);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(
      `[realmemory] Failed to load local embedding model "${config.embeddingModel}": ${msg}. Falling back to keyword-only recall.`
    );
    return null;
  }
}
var MINILM_DIMENSIONS = 384;
async function createLocalProvider(config) {
  const { pipeline, env } = await import("@huggingface/transformers");
  if (config.storagePath) {
    const { dirname: dirname9, join: join16 } = await import("path");
    const { resolve: resolve7 } = await import("path");
    const { homedir: homedir9 } = await import("os");
    const raw = config.storagePath.startsWith("~") ? join16(homedir9(), config.storagePath.slice(1)) : resolve7(config.storagePath);
    env.cacheDir = dirname9(raw);
  }
  const model = config.embeddingModel || "Xenova/all-MiniLM-L6-v2";
  const extractor = await pipeline("feature-extraction", model);
  return {
    model,
    dimensions: MINILM_DIMENSIONS,
    async embed(text) {
      const output = await extractor(text, { pooling: "mean", normalize: true });
      const data = output.data;
      return new Float32Array(data);
    }
  };
}
function createRemoteProvider(config) {
  const apiUrl = config.embeddingApiUrl;
  const apiKey = config.embeddingApiKey;
  const model = config.embeddingModel || "text-embedding-3-small";
  let cachedDims = 0;
  const embed = async (text) => {
    const url = apiUrl.endsWith("/") ? `${apiUrl}embeddings` : `${apiUrl}/embeddings`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model, input: text })
    });
    if (!response.ok) {
      throw new Error(
        `Embedding API error: ${response.status} ${response.statusText}`
      );
    }
    const data = await response.json();
    const vec = data.data[0]?.embedding;
    if (!vec || vec.length === 0) {
      throw new Error("Embedding API returned empty vector");
    }
    if (cachedDims === 0) cachedDims = vec.length;
    return new Float32Array(vec);
  };
  return {
    model,
    get dimensions() {
      return cachedDims;
    },
    embed
  };
}

// src/similarity.ts
function cosineSimilarity(a, b) {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
function embeddingFromBuffer(buf) {
  if (!buf || buf.byteLength === 0) return null;
  if (buf.byteLength % 4 !== 0) return null;
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}
function embeddingToBuffer(vec) {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

// src/store.ts
var DEFAULT_STORAGE_PATH = (0, import_node_path2.resolve)(
  (0, import_node_os2.homedir)(),
  ".opencode",
  "realmemory",
  "data.db"
);
var VALID_TYPES = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
  "self_model"
]);
var PROMOTABLE_TYPES = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern"
]);
var DEFAULT_LIMIT = 50;
var DUPLICATE_KEYWORD_RELEVANCE = 0.9;
var DUPLICATE_TOKEN_OVERLAP = 0.95;
function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 0);
}
function tokenOverlap(a, b) {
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
function buildFtsQuery(text) {
  const tokens = text.split(/\s+/).map((t) => t.replace(/["*:()\-]/g, "")).filter((t) => t.length > 0);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"`).join(" OR ");
}
function parseMetadataJson(metadataJson) {
  try {
    const parsed = JSON.parse(metadataJson);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
  }
  return {};
}
function parseSourceJson(sourceJson) {
  try {
    const parsed = JSON.parse(sourceJson);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
  }
  return {};
}
function rowToMemory(row) {
  let tags;
  try {
    tags = JSON.parse(row.tags);
    if (!Array.isArray(tags)) tags = [];
  } catch {
    tags = [];
  }
  const metadata = parseMetadataJson(row.metadata);
  const source = parseSourceJson(row.source);
  let embedding;
  if (row.embedding) {
    const vec = embeddingFromBuffer(row.embedding);
    if (vec) {
      embedding = Array.from(vec);
    }
  }
  return {
    id: row.id,
    content: row.content,
    type: row.type,
    scope: row.scope,
    domain: row.domain ?? void 0,
    category: row.category ?? void 0,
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
    status: row.status
  };
}
function joinRowToEdge(row, memoryId) {
  const direction = row.rel_source === memoryId ? "outgoing" : "incoming";
  return {
    type: row.rel_type,
    direction,
    memory: rowToMemory(row)
  };
}
var MemoryStore = class _MemoryStore {
  config;
  db = null;
  embeddingProvider = null;
  /** True for a project view made by {@link MemoryStore.forProject}: it shares the parent's connection and never closes it. */
  sharedView = false;
  globalOnly = false;
  constructor(config) {
    const loaded = config ?? loadConfig();
    validateConfig(loaded);
    this.config = {
      decayHalfLifeDays: DEFAULT_DECAY_DAYS,
      archiveThreshold: 0.05,
      ...loaded
    };
  }
  get decayHalfLifeDays() {
    return this.config.decayHalfLifeDays ?? DEFAULT_DECAY_DAYS;
  }
  get archiveThreshold() {
    return this.config.archiveThreshold ?? 0.05;
  }
  /**
   * True for the service's whole-brain store (no project, `browseAllProjects`
   * set): scope "all" then means every project, so the app's views and recall
   * traces see the whole brain. Agent sessions always use project views.
   */
  get browsesAllProjects() {
    return this.config.browseAllProjects === true && !this.config.projectId;
  }
  get crossProjectPromotionThreshold() {
    return this.config.crossProjectPromotionThreshold ?? 2;
  }
  /**
   * Open the database, run migrations, and initialize the embedding provider.
   * Must be called exactly once before any other method. A failure to load a
   * local ONNX model degrades gracefully to keyword-only recall rather than
   * throwing.
   */
  async init() {
    const rawPath = this.config.storagePath ?? DEFAULT_STORAGE_PATH;
    const storagePath = rawPath.startsWith("~") ? (0, import_node_path2.join)((0, import_node_os2.homedir)(), rawPath.slice(1)) : (0, import_node_path2.resolve)(rawPath);
    const dir = (0, import_node_path2.dirname)(storagePath);
    (0, import_node_fs2.mkdirSync)(dir, { recursive: true });
    const db = await openDatabase(storagePath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    runMigrations(db);
    this.db = db;
    if (this.config.projectId) {
      this.config.projectId = resolveProjectAlias(db, this.config.projectId);
    }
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
  async store(input) {
    const db = this.requireDb();
    if (!VALID_TYPES.has(input.type)) {
      throw new InvalidTypeError(input.type);
    }
    const confidence = input.confidence ?? 0.5;
    if (typeof confidence !== "number" || Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
      throw new InvalidConfidenceError(confidence);
    }
    const scope = input.scope ?? "project";
    let content = scrubSecrets(input.content);
    const concisenessCap = this.config.concisenessCap ?? 280;
    if (input.concise && content.length > concisenessCap) {
      content = content.slice(0, concisenessCap) + "...";
    }
    const duplicate = await this.findDuplicate(content, input.type, scope);
    if (duplicate) {
      if (duplicate.project_id !== null && duplicate.project_id !== this.config.projectId) {
        const existingMetadata = parseMetadataJson(duplicate.metadata);
        const existing = Array.isArray(existingMetadata.crossProjectReinforcements) ? existingMetadata.crossProjectReinforcements.filter(
          (p) => typeof p === "string"
        ) : [];
        const reinforcingProjects = this.config.projectId ? Array.from(/* @__PURE__ */ new Set([...existing, this.config.projectId])) : [...existing];
        const promote = this.shouldPromoteToGlobal(duplicate, reinforcingProjects);
        if (promote) this.promoteToGlobal(duplicate.id);
        const reinforced = await this.update(duplicate.id, {
          reinforce: true,
          metadata: { crossProjectReinforcements: reinforcingProjects }
        });
        if (promote) return reinforced;
      } else {
        return this.update(duplicate.id, { reinforce: true });
      }
    }
    const id2 = generateUlid();
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    const projectId = scope === "global" ? null : this.config.projectId ?? null;
    const tagsJson = JSON.stringify(input.tags ?? []);
    const metadataJson = JSON.stringify(input.metadata ?? {});
    const sourceJson = JSON.stringify(input.source ?? {});
    const weight = computeWeight(
      { createdAt: now4, accessCount: 0, reinforcementCount: 0, confidence },
      1,
      { decayHalfLifeDays: this.decayHalfLifeDays }
    );
    db.prepare(
      `INSERT INTO memories
        (id, content, type, scope, tags, weight, confidence, created_at, updated_at, access_count, reinforcement_count, metadata, status, project_id, domain, source, category)
       VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    ).run(
      id2,
      content,
      input.type,
      scope,
      tagsJson,
      weight,
      confidence,
      now4,
      now4,
      0,
      0,
      metadataJson,
      projectId,
      input.domain ?? null,
      sourceJson,
      input.category ?? null
    );
    if (this.embeddingProvider) {
      try {
        const vec = await this.embeddingProvider.embed(content);
        db.prepare("UPDATE memories SET embedding = ? WHERE id = ?").run(
          embeddingToBuffer(vec),
          id2
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Embedding computation failed for ${id2}: ${msg}`);
      }
    }
    if (input.relationships && input.relationships.length > 0) {
      for (const rel of input.relationships) {
        const target = db.prepare("SELECT id FROM memories WHERE id = ?").get(rel.targetId);
        if (!target) {
          throw new MemoryStoreError(
            `RELATIONSHIP_NOT_FOUND: target memory ${rel.targetId} does not exist`
          );
        }
        const relId = generateUlid();
        db.prepare(
          `INSERT INTO relationships (id, source_id, target_id, type, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(relId, id2, rel.targetId, rel.type, now4);
      }
    }
    const stored = db.prepare("SELECT * FROM memories WHERE id = ?").get(id2);
    if (!stored) {
      throw new MemoryStoreError(`Failed to read back stored memory: ${id2}`);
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
  async findDuplicate(content, type, scope) {
    const db = this.requireDb();
    const where = ["status = 'active'", "type = ?"];
    const params = [type];
    const joinWhere = ["m.status = 'active'", "m.type = ?"];
    const joinParams = [type];
    if (scope === "global") {
      where.push("project_id IS NULL");
      joinWhere.push("m.project_id IS NULL");
    }
    const whereSql = where.join(" AND ");
    const joinWhereSql = joinWhere.join(" AND ");
    if (this.embeddingProvider) {
      try {
        const vec = await this.embeddingProvider.embed(content);
        const rows = db.prepare(`SELECT * FROM memories WHERE ${whereSql}`).all(...params);
        const threshold = this.config.duplicateSimilarityThreshold ?? 0.92;
        const matches3 = [];
        for (const row of rows) {
          const embedding = embeddingFromBuffer(row.embedding);
          if (!embedding) continue;
          const sim = cosineSimilarity(vec, embedding);
          if (sim >= threshold && addsNothing(content, row.content)) matches3.push({ row, sim });
        }
        matches3.sort((x, y) => y.sim - x.sim);
        return this.preferVisible(matches3.map((m) => m.row));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[realmemory] Duplicate check (embedding) failed: ${msg}`);
      }
    }
    const ftsQuery = buildFtsQuery(content);
    if (ftsQuery === "") return null;
    const candidates = db.prepare(
      `SELECT m.*, bm25(memories_fts) AS fts_score
         FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${joinWhereSql}
         ORDER BY bm25(memories_fts) ASC
         LIMIT 20`
    ).all(ftsQuery, ...joinParams);
    if (candidates.length === 0) return null;
    const rawScores = candidates.map((r) => -r.fts_score);
    const maxRaw = Math.max(...rawScores, 1e-9);
    const matches2 = candidates.filter(
      (c, i) => rawScores[i] / maxRaw >= DUPLICATE_KEYWORD_RELEVANCE && tokenOverlap(content, c.content) >= DUPLICATE_TOKEN_OVERLAP && addsNothing(content, c.content)
    );
    return this.preferVisible(matches2);
  }
  /** The best match this project can already see, else the best match in another project. */
  preferVisible(matches2) {
    const visible = matches2.find((m) => m.project_id === null || m.project_id === (this.config.projectId ?? null));
    return visible ?? matches2[0] ?? null;
  }
  /**
   * Whether a near-duplicate memory should be promoted to global scope after a
   * cross-project reinforcement. Requires a promotable type
   * (`user_preference`/`task_pattern`), a project scope (never re-promotes an
   * already-global memory), and at least `crossProjectPromotionThreshold`
   * distinct projects contributing to the memory — the origin project plus
   * every project recorded in `reinforcingProjects`.
   */
  shouldPromoteToGlobal(duplicate, reinforcingProjects) {
    if (duplicate.scope === "global") return false;
    if (!PROMOTABLE_TYPES.has(duplicate.type)) return false;
    const distinctProjects = (/* @__PURE__ */ new Set([duplicate.project_id, ...reinforcingProjects])).size;
    return distinctProjects >= this.crossProjectPromotionThreshold;
  }
  /**
   * Promote a project-scoped memory to global scope. Used by the `store()`
   * dedup path once a `user_preference`/`task_pattern` memory has been
   * reinforced by enough distinct projects. A direct SQL UPDATE because
   * {@link UpdatePatch} intentionally cannot change `scope`/`project_id`.
   */
  promoteToGlobal(id2) {
    const db = this.requireDb();
    db.prepare(
      "UPDATE memories SET scope = 'global', project_id = NULL, updated_at = ? WHERE id = ?"
    ).run((/* @__PURE__ */ new Date()).toISOString(), id2);
    console.log(
      `[realmemory] Promoted memory ${id2} to global scope after cross-project reinforcement`
    );
  }
  /**
   * Fetch a single active memory by ID. When `includeRelationships` is true
   * (default), the returned object carries one-hop outgoing and incoming
   * relationship edges. Throws {@link MemoryNotFoundError} if the ID does not
   * exist or has been archived.
   */
  async get(id2, includeRelationships = true) {
    const db = this.requireDb();
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'").get(id2);
    if (!row) {
      throw new MemoryNotFoundError(id2);
    }
    const memory = rowToMemory(row);
    const relationships = [];
    if (includeRelationships) {
      const outRows = db.prepare(
        `SELECT
             r.id AS rel_id, r.source_id AS rel_source, r.target_id AS rel_target,
             r.type AS rel_type, r.created_at AS rel_created,
             m.id, m.content, m.type, m.scope, m.tags, m.weight, m.confidence,
             m.created_at, m.updated_at, m.access_count, m.reinforcement_count,
             m.metadata, m.embedding, m.status, m.project_id
           FROM relationships r
           JOIN memories m ON m.id = r.target_id
           WHERE r.source_id = ?`
      ).all(id2);
      for (const r of outRows) {
        relationships.push(joinRowToEdge(r, id2));
      }
      const inRows = db.prepare(
        `SELECT
             r.id AS rel_id, r.source_id AS rel_source, r.target_id AS rel_target,
             r.type AS rel_type, r.created_at AS rel_created,
             m.id, m.content, m.type, m.scope, m.tags, m.weight, m.confidence,
             m.created_at, m.updated_at, m.access_count, m.reinforcement_count,
             m.metadata, m.embedding, m.status, m.project_id
           FROM relationships r
           JOIN memories m ON m.id = r.source_id
           WHERE r.target_id = ?`
      ).all(id2);
      for (const r of inRows) {
        relationships.push(joinRowToEdge(r, id2));
      }
    }
    return { memory, relationships };
  }
  /**
   * Browse active memories with simple filters and pagination. Returns a page
   * with the total count, ordered by weight descending.
   */
  async list(query) {
    const db = this.requireDb();
    const where = ["status = 'active'"];
    const params = [];
    this.addScope(where, params, query.scope);
    if (query.type) {
      where.push("type = ?");
      params.push(query.type);
    }
    if (query.tag) {
      where.push("tags LIKE ?");
      params.push(`%"${query.tag.replace(/[%_]/g, (c) => "\\" + c)}"%`);
    }
    if (query.domain) {
      where.push("domain = ?");
      params.push(query.domain);
    }
    if (query.category) {
      where.push("category = ?");
      params.push(query.category);
    }
    if (typeof query.minWeight === "number") {
      where.push("weight >= ?");
      params.push(query.minWeight);
    }
    const whereSql = where.join(" AND ");
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? 0;
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    const total = countRow?.c ?? 0;
    const rows = db.prepare(
      `SELECT * FROM memories WHERE ${whereSql} ORDER BY weight DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, offset);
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
  async forget(id2, hard = false) {
    const db = this.requireDb();
    const row = db.prepare("SELECT id, status FROM memories WHERE id = ?").get(id2);
    if (!row) {
      throw new MemoryNotFoundError(id2);
    }
    const countRow = db.prepare(
      "SELECT COUNT(*) AS c FROM relationships WHERE source_id = ? OR target_id = ?"
    ).get(id2, id2);
    const relationshipsRemoved = countRow?.c ?? 0;
    if (row.status === "archived" && !hard) {
      return { id: id2, archived: true, relationshipsRemoved: 0 };
    }
    if (hard) {
      db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id2, id2);
      db.prepare("DELETE FROM memories WHERE id = ?").run(id2);
      return { id: id2, archived: false, relationshipsRemoved };
    }
    db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run(
      (/* @__PURE__ */ new Date()).toISOString(),
      id2
    );
    db.prepare("DELETE FROM relationships WHERE source_id = ? OR target_id = ?").run(id2, id2);
    return { id: id2, archived: true, relationshipsRemoved };
  }
  /**
   * Archive (soft-delete) every active memory of a given type. Used by
   * `--reset-self --identity` (Phase 10 Gate 1) to forget all self_model
   * dispositions without touching the rest of the store. Returns the count of
   * rows archived. Idempotent — already-archived rows are skipped. Does not
   * cascade relationships (self_model rows rarely have any); a follow-up pass
   * could, but the reset semantics are "forget the self," not "orphan-clean."
   */
  async archiveByType(type) {
    const db = this.requireDb();
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    const info = db.prepare(
      "UPDATE memories SET status = 'archived', updated_at = ? WHERE type = ? AND status = 'active'"
    ).run(now4, type);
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
  async recall(query) {
    const db = this.requireDb();
    const limit = query.limit ?? this.config.maxRecallResults ?? 5;
    const threshold = query.threshold ?? this.config.recallThreshold ?? 0.3;
    const maxRelated = this.config.maxRelatedPerMemory ?? 3;
    const traverse = query.traverse ?? true;
    const { whereSql, params } = this.buildRecallFilter(query);
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    if (query.trace) {
      query.trace.eligible = countRow?.c ?? 0;
      query.trace.threshold = threshold;
      query.trace.limit = limit;
      query.trace.mode = this.embeddingProvider ? "semantic" : "keyword";
      query.trace.candidates = [];
    }
    if ((countRow?.c ?? 0) === 0) return [];
    if (this.embeddingProvider) {
      return await this.recallSemantic(query, whereSql, params, limit, threshold, maxRelated, traverse);
    }
    return await this.recallKeyword(query, whereSql, params, limit, threshold, maxRelated, traverse);
  }
  /** Keep a query within its scope: this store's project, what applies everywhere, or both (the default). */
  addScope(where, params, scope = "all", prefix = "") {
    if (this.globalOnly) {
      where.push(scope === "project" ? "0" : `${prefix}scope = 'global'`);
    } else if (scope === "project") {
      where.push(`${prefix}project_id IS ?`);
      params.push(this.config.projectId ?? null);
    } else if (scope === "global") {
      where.push(`${prefix}project_id IS NULL`);
    } else if (!this.browsesAllProjects) {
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
  buildRecallFilter(query, prefix = "") {
    const where = [`${prefix}status = 'active'`];
    const params = [];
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
  async recallSemantic(query, whereSql, params, limit, threshold, maxRelated, traverse) {
    const db = this.requireDb();
    const provider = this.embeddingProvider;
    const queryEmbedding = await provider.embed(query.query);
    const rows = db.prepare(`SELECT * FROM memories WHERE ${whereSql}`).all(...params);
    const keywordIds = await this.ftsMatchIds(query.query, whereSql, params);
    const scored2 = [];
    for (const row of rows) {
      const embedding = embeddingFromBuffer(row.embedding);
      if (embedding) {
        const sim = cosineSimilarity(queryEmbedding, embedding);
        if (sim < threshold) continue;
        scored2.push({ row, relevance: sim, matchedBy: "semantic" });
      } else if (keywordIds.has(row.id)) {
        const rel = 0.3;
        if (rel < threshold) continue;
        scored2.push({ row, relevance: rel, matchedBy: "keyword" });
      }
    }
    const eligible = new Map(rows.map((r) => [r.id, r]));
    const ranked = this.withCorrections(scored2, (id2) => eligible.get(id2));
    const rank2 = (c) => query.rankBy === "relevance" ? c.relevance : recallScore(c.relevance, c.row.weight);
    ranked.sort((a, b) => rank2(b) - rank2(a));
    if (query.trace) {
      query.trace.candidates = ranked.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: recallScore(c.relevance, c.row.weight),
        matchedBy: c.matchedBy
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
  async recallKeyword(query, _whereSql, _params, limit, threshold, maxRelated, traverse) {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(query.query);
    if (ftsQuery === "") return [];
    const { whereSql: mWhereSql, params: mParams } = this.buildRecallFilter(query, "m.");
    const rows = db.prepare(
      `SELECT m.*, bm25(memories_fts) AS fts_score
         FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${mWhereSql}
         ORDER BY fts_score ASC
         LIMIT 100`
    ).all(ftsQuery, ...mParams);
    if (rows.length === 0) return [];
    const rawScores = rows.map((r) => -r.fts_score);
    const maxRaw = Math.max(...rawScores, 1e-9);
    const scored2 = [];
    for (let i = 0; i < rows.length; i++) {
      const relevance = rawScores[i] / maxRaw;
      if (relevance < threshold) continue;
      scored2.push({ row: rows[i], relevance, matchedBy: "keyword" });
    }
    const byId = db.prepare(`SELECT m.* FROM memories m WHERE m.id = ? AND ${mWhereSql}`);
    const ranked = this.withCorrections(scored2, (id2) => byId.get(id2, ...mParams));
    const rank2 = (c) => query.rankBy === "relevance" ? c.relevance : recallScore(c.relevance, c.row.weight);
    ranked.sort((a, b) => rank2(b) - rank2(a));
    if (query.trace) {
      query.trace.candidates = ranked.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: recallScore(c.relevance, c.row.weight),
        matchedBy: c.matchedBy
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
  withCorrections(scored2, eligible) {
    const newer = this.requireDb().prepare(
      `SELECT r.source_id AS id FROM relationships r
       JOIN memories m ON m.id = r.source_id AND m.status = 'active'
       WHERE r.type = 'contradicts' AND r.target_id = ? ORDER BY r.created_at DESC LIMIT 1`
    );
    const out = /* @__PURE__ */ new Map();
    for (const c of scored2) {
      let row = c.row;
      const seen = /* @__PURE__ */ new Set([row.id]);
      for (; ; ) {
        const next = newer.get(row.id);
        const found = next && !seen.has(next.id) ? eligible(next.id) : void 0;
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
  async finalizeRecallResults(scored2, _queryText, traverse, maxRelated) {
    const db = this.requireDb();
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    const bumpStmt = db.prepare(
      "UPDATE memories SET access_count = access_count + 1, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
    );
    const results = [];
    const resultIds = /* @__PURE__ */ new Set();
    for (const { row, relevance, matchedBy } of scored2) {
      const newWeight = computeWeight(
        {
          createdAt: now4,
          // being recalled is a use: the age restarts
          accessCount: row.access_count + 1,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      bumpStmt.run(newWeight, now4, now4, row.id);
      const memory = rowToMemory({ ...row, access_count: row.access_count + 1, weight: newWeight, last_used_at: now4 });
      resultIds.add(memory.id);
      results.push({
        memory,
        score: recallScore(relevance, row.weight),
        matchedBy,
        related: []
      });
    }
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
  fetchRelatedMemories(memoryId, maxRelated, exclude) {
    const db = this.requireDb();
    const everywhere = this.globalOnly ? " AND m.scope = 'global'" : "";
    const outRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.target_id AND m.status = 'active'${everywhere}
         WHERE r.source_id = ?`
    ).all(memoryId);
    const inRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.source_id AND m.status = 'active'${everywhere}
         WHERE r.target_id = ?`
    ).all(memoryId);
    const seen = /* @__PURE__ */ new Set();
    const related = [];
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
  async ftsMatchIds(queryText, whereSql, params) {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(queryText);
    if (ftsQuery === "") return /* @__PURE__ */ new Set();
    const rows = db.prepare(
      `SELECT m.id FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND ${whereSql}`
    ).all(ftsQuery, ...params);
    return new Set(rows.map((r) => r.id));
  }
  /**
   * Structured search with filters (scope, types, tags, minWeight, date
   * range), sorting (weight/created/updated/confidence), and pagination.
   * Unlike {@link recall}, search does not embed the query or traverse
   * relationships — it is a deterministic filtered query.
   */
  async search(query) {
    const db = this.requireDb();
    const where = [query.includeArchived ? "1 = 1" : "status = 'active'"];
    const params = [];
    this.addScope(where, params, query.scope);
    if (query.types && query.types.length > 0) {
      const placeholders = query.types.map(() => "?").join(", ");
      where.push(`type IN (${placeholders})`);
      params.push(...query.types);
    }
    if (query.tags && query.tags.length > 0) {
      const tagClauses = query.tags.map(() => "tags LIKE ?");
      where.push(`(${tagClauses.join(" OR ")})`);
      for (const tag of query.tags) {
        params.push(`%"${tag.replace(/[%_\\]/g, (c) => "\\" + c)}"%`);
      }
    }
    if (query.domain) {
      where.push("domain = ?");
      params.push(query.domain);
    }
    if (query.category) {
      where.push("category = ?");
      params.push(query.category);
    }
    if (typeof query.minWeight === "number") {
      where.push("weight >= ?");
      params.push(query.minWeight);
    }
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
    const sortBy = query.sortBy ?? "weight";
    const sortOrder = query.sortOrder ?? "desc";
    const sortColumn = sortBy === "created" ? "created_at" : sortBy === "updated" ? "updated_at" : sortBy === "confidence" ? "confidence" : "weight";
    const sortDir = sortOrder === "asc" ? "ASC" : "DESC";
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE ${whereSql}`).get(...params);
    const total = countRow?.c ?? 0;
    const rows = db.prepare(
      `SELECT * FROM memories WHERE ${whereSql} ORDER BY ${query.includeArchived ? "status = 'active' DESC, " : ""}${sortColumn} ${sortDir} LIMIT ? OFFSET ?`
    ).all(...params, limit, offset);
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
  async relate(sourceId, targetId, type) {
    const db = this.requireDb();
    const sourceRow = db.prepare("SELECT id FROM memories WHERE id = ? AND status = 'active'").get(sourceId);
    if (!sourceRow) {
      throw new MemoryNotFoundError(sourceId);
    }
    const targetRow = db.prepare("SELECT id FROM memories WHERE id = ? AND status = 'active'").get(targetId);
    if (!targetRow) {
      throw new MemoryNotFoundError(targetId);
    }
    if (sourceId === targetId) {
      throw new SelfRelationshipError(sourceId);
    }
    const existing = db.prepare(
      "SELECT id FROM relationships WHERE source_id = ? AND target_id = ? AND type = ?"
    ).get(sourceId, targetId, type);
    if (existing) {
      throw new DuplicateRelationshipError(sourceId, targetId, type);
    }
    const relId = generateUlid();
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(
      `INSERT INTO relationships (id, source_id, target_id, type, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(relId, sourceId, targetId, type, now4);
    if (type === "reinforces") {
      const src = db.prepare(
        "SELECT access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(sourceId);
      const newConfidence = src.confidence + 0.1 * (1 - src.confidence);
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newReinforcementCount = src.reinforcement_count + 1;
      const newWeight = computeWeight(
        {
          createdAt: now4,
          accessCount: src.access_count,
          reinforcementCount: newReinforcementCount,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET reinforcement_count = ?, confidence = ?, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
      ).run(newReinforcementCount, clampedConfidence, newWeight, now4, now4, sourceId);
    } else if (type === "contradicts") {
      const tgt = db.prepare(
        "SELECT created_at, last_used_at, access_count, reinforcement_count, confidence FROM memories WHERE id = ?"
      ).get(targetId);
      const newConfidence = tgt.confidence - 0.1 * tgt.confidence;
      const clampedConfidence = Math.max(0, Math.min(1, newConfidence));
      const newWeight = computeWeight(
        {
          createdAt: tgt.last_used_at ?? tgt.created_at,
          accessCount: tgt.access_count,
          reinforcementCount: tgt.reinforcement_count,
          confidence: clampedConfidence
        },
        1,
        { decayHalfLifeDays: this.decayHalfLifeDays }
      );
      db.prepare(
        "UPDATE memories SET confidence = ?, weight = ?, updated_at = ? WHERE id = ?"
      ).run(clampedConfidence, newWeight, now4, targetId);
    }
    return {
      id: relId,
      sourceId,
      targetId,
      type,
      createdAt: now4
    };
  }
  /**
   * Automatically create relationship edges from a memory to its semantically
   * similar peers. Capped at maxRelatedPerMemory per call. Idempotent (catches
   * DuplicateRelationshipError). Excludes the source memory (INV-007).
   * Returns the number of edges created.
   */
  async maybeRelate(memoryId, content, type) {
    const maxEdges = this.config.maxRelatedPerMemory ?? 3;
    let edgesCreated = 0;
    try {
      const results = await this.recall({
        query: content,
        scope: "all",
        limit: maxEdges + 1,
        // +1 in case the source is in results (we exclude it)
        threshold: this.config.recallThreshold ?? 0.3,
        traverse: false
      });
      for (const result of results) {
        if (edgesCreated >= maxEdges) break;
        const candidate = result.memory;
        if (candidate.id === memoryId) continue;
        if (candidate.status === "archived") continue;
        let edgeType = "extends";
        if (type === "lesson_learned" && (candidate.type === "user_preference" || candidate.type === "task_pattern")) {
          edgeType = "derived_from";
        } else if (type === candidate.type) {
          edgeType = "reinforces";
        }
        try {
          await this.relate(memoryId, candidate.id, edgeType);
          edgesCreated++;
        } catch (error) {
          if (error instanceof DuplicateRelationshipError || error instanceof MemoryNotFoundError) {
            continue;
          }
          throw error;
        }
      }
    } catch {
    }
    return edgesCreated;
  }
  /**
   * Scan active memories for near-duplicate pairs and merge them (reinforce the
   * higher-weight one, archive the lower-weight one). Bounded scan: at most
   * 1000 most-recently-touched active memories. Returns the count of merges.
   * Fire-safe — errors are caught and logged, never thrown (INV-017).
   */
  async dedupPass() {
    if (!this.db) return 0;
    let merges = 0;
    try {
      const rows = this.db.prepare(
        "SELECT id, content, type, weight, tags, project_id FROM memories WHERE status = 'active' ORDER BY updated_at DESC LIMIT 1000"
      ).all();
      const byType = /* @__PURE__ */ new Map();
      for (const row of rows) {
        const key = `${row.type}\0${row.project_id ?? ""}`;
        if (!byType.has(key)) byType.set(key, []);
        byType.get(key).push({ id: row.id, content: row.content, weight: row.weight });
      }
      const merged = /* @__PURE__ */ new Set();
      for (const [, group] of byType) {
        for (let i = 0; i < group.length; i++) {
          if (merged.has(group[i].id)) continue;
          for (let j3 = i + 1; j3 < group.length; j3++) {
            if (merged.has(group[j3].id)) continue;
            const [first, second] = group[i].weight >= group[j3].weight ? [group[i], group[j3]] : [group[j3], group[i]];
            const firstHasAll = containsStatement(first.content, second.content);
            if (firstHasAll || containsStatement(second.content, first.content)) {
              const higher = firstHasAll ? first : second;
              const lower = firstHasAll ? second : first;
              try {
                this.db.prepare("UPDATE memories SET reinforcement_count = reinforcement_count + 1, updated_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), higher.id);
                this.db.prepare("UPDATE memories SET status = 'archived', updated_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), lower.id);
                this.db.prepare(
                  `INSERT INTO memory_events (memory_id, action, reason, actor, detail, recorded_at)
                     SELECT ?, 'reinforce', 'Another memory said the same', 'system', json_object('mergedFrom', id, 'session', json_extract(source, '$.session'), 'call', json_extract(source, '$.call'), 'conversation', json_extract(source, '$.conversation')), ?
                     FROM (SELECT id, CASE WHEN json_valid(source) THEN source ELSE '{}' END AS source FROM memories) WHERE id = ?`
                ).run(higher.id, (/* @__PURE__ */ new Date()).toISOString(), lower.id);
                merged.add(lower.id);
                merges++;
              } catch {
              }
              if (merged.has(group[i].id)) break;
            }
          }
        }
      }
    } catch {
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
  async getConsolidationCandidates() {
    if (!this.db) return [];
    try {
      const rows = this.db.prepare(
        "SELECT id, content, type, scope, weight, confidence, tags, domain, embedding, updated_at FROM memories WHERE status = 'active' AND type IN ('lesson_learned', 'contextual_note') AND category IS NOT 'learned' ORDER BY updated_at DESC LIMIT 1000"
      ).all();
      const consolidated = /* @__PURE__ */ new Set();
      const consolidateStmt = this.db.prepare(
        "SELECT r.source_id FROM relationships r JOIN memories m ON m.id = r.target_id WHERE r.type = 'derived_from' AND m.type = 'task_pattern' AND r.source_id = ? LIMIT 1"
      );
      for (const row of rows) {
        const existing = consolidateStmt.get(row.id);
        if (existing) consolidated.add(row.id);
      }
      return rows.filter((r) => !consolidated.has(r.id)).map((r) => ({
        id: r.id,
        content: r.content,
        type: r.type,
        scope: r.scope,
        weight: r.weight,
        confidence: r.confidence,
        tags: JSON.parse(r.tags),
        domain: r.domain,
        embedding: embeddingFromBuffer(r.embedding)
      }));
    } catch {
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
  async update(id2, patch) {
    const db = this.requireDb();
    const row = db.prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'").get(id2);
    if (!row) {
      throw new MemoryNotFoundError(id2);
    }
    if (typeof patch.confidence === "number" && (Number.isNaN(patch.confidence) || patch.confidence < 0 || patch.confidence > 1)) {
      throw new InvalidConfidenceError(patch.confidence);
    }
    const sets = [];
    const params = [];
    if (typeof patch.content === "string") {
      const content = scrubSecrets(patch.content);
      sets.push("content = ?");
      params.push(content);
    }
    let newConfidence;
    if (typeof patch.confidence === "number") {
      newConfidence = patch.confidence;
    }
    if (Array.isArray(patch.tags)) {
      sets.push("tags = ?");
      params.push(JSON.stringify(patch.tags));
    }
    if (patch.metadata && typeof patch.metadata === "object") {
      let existingMetadata = {};
      try {
        const parsed = JSON.parse(row.metadata);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          existingMetadata = parsed;
        }
      } catch {
        existingMetadata = {};
      }
      const mergedMetadata = {
        ...existingMetadata,
        ...patch.metadata
      };
      sets.push("metadata = ?");
      params.push(JSON.stringify(mergedMetadata));
    }
    if (typeof patch.domain === "string") {
      sets.push("domain = ?");
      params.push(patch.domain);
    }
    if (typeof patch.category === "string") {
      sets.push("category = ?");
      params.push(patch.category);
    }
    if (patch.source && typeof patch.source === "object") {
      const existingSource = parseSourceJson(row.source);
      const mergedSource = { ...existingSource, ...patch.source };
      sets.push("source = ?");
      params.push(JSON.stringify(mergedSource));
    }
    let reinforcementIncrement = 0;
    if (patch.reinforce === true) {
      reinforcementIncrement = 1;
      const base = typeof newConfidence === "number" ? newConfidence : row.confidence;
      newConfidence = base + 0.1 * (1 - base);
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
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    if (reinforcementIncrement > 0) {
      sets.push("last_used_at = ?");
      params.push(now4);
    }
    if (patch.reinforce === true || typeof newConfidence === "number") {
      const projectedMemory = {
        createdAt: reinforcementIncrement > 0 ? now4 : row.last_used_at ?? row.created_at,
        accessCount: row.access_count,
        reinforcementCount: row.reinforcement_count + reinforcementIncrement,
        confidence: typeof newConfidence === "number" ? newConfidence : row.confidence
      };
      const newWeight = computeWeight(projectedMemory, 1, {
        decayHalfLifeDays: this.decayHalfLifeDays
      });
      sets.push("weight = ?");
      params.push(newWeight);
    }
    sets.push("updated_at = ?");
    params.push(now4);
    params.push(id2);
    db.prepare(`UPDATE memories SET ${sets.join(", ")} WHERE id = ?`).run(...params);
    const updated = db.prepare("SELECT * FROM memories WHERE id = ?").get(id2);
    if (!updated) {
      throw new MemoryStoreError(`Failed to read back updated memory: ${id2}`);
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
  nearest(ids, limit, except = []) {
    if (ids.length === 0) return [];
    const db = this.requireDb();
    const where = ["m.status = 'active'"];
    const params = [];
    this.addScope(where, params, "all", "m.");
    const readable = where.join(" AND ");
    const from = db.prepare(`SELECT content, embedding FROM memories WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);
    const vectors = from.map((r) => embeddingFromBuffer(r.embedding)).filter((v) => v !== null);
    const rows = db.prepare(`SELECT m.* FROM memories m WHERE ${readable}`).all(...params);
    const byId = new Map(rows.map((row) => [row.id, row]));
    let close;
    if (vectors.length > 0) {
      close = rows.flatMap((row) => {
        const own = embeddingFromBuffer(row.embedding);
        return own ? [{ row, relevance: Math.max(...vectors.map((v) => cosineSimilarity(v, own))), matchedBy: "semantic" }] : [];
      });
    } else {
      const words3 = buildFtsQuery(from.map((r) => r.content).join(" "));
      const found = words3 === "" ? [] : db.prepare(`SELECT m.id, bm25(memories_fts) AS score FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid WHERE memories_fts MATCH ? AND ${readable}`).all(words3, ...params);
      close = found.map((f) => ({ row: byId.get(f.id), relevance: -f.score, matchedBy: "keyword" }));
    }
    const skip = /* @__PURE__ */ new Set([...ids, ...except]);
    return this.withCorrections(close, (id2) => byId.get(id2)).filter((c) => !skip.has(c.row.id)).sort((a, b) => b.relevance - a.relevance).slice(0, limit).map((c) => rowToMemory(c.row));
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
  async embedMissing() {
    const db = this.requireDb();
    const missing = "status = 'active' AND (embedding IS NULL OR length(embedding) = 0)";
    const rows = db.prepare(`SELECT id, content FROM memories WHERE ${missing}`).all();
    if (rows.length === 0) return 0;
    this.embeddingProvider ??= await createEmbeddingProvider(this.config);
    if (!this.embeddingProvider) return 0;
    let done = 0;
    let failedInARow = 0;
    let problem = null;
    for (const row of rows) {
      let vec;
      try {
        vec = await this.embeddingProvider.embed(row.content);
      } catch (err) {
        problem = err instanceof Error ? err.message : String(err);
        if (++failedInARow === 3) break;
        continue;
      }
      failedInARow = 0;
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
  async getMeta(key) {
    const db = this.requireDb();
    const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
    return row ? row.value : null;
  }
  /**
   * Write a key to the durable `meta` key-value table, replacing any existing
   * value for the same key.
   */
  async setMeta(key, value) {
    const db = this.requireDb();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)"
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
  async decay() {
    const db = this.requireDb();
    const rows = db.prepare(
      `SELECT id, created_at, last_used_at, access_count, reinforcement_count, confidence
         FROM memories WHERE status = 'active'`
    ).all();
    const asked = this.askedFor();
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    const archiveThreshold = this.archiveThreshold;
    const decayDays = this.decayHalfLifeDays;
    const updateStmt = db.prepare(`UPDATE memories SET weight = ? WHERE id = ?`);
    for (const row of rows) {
      const ageless = asked.has(row.id);
      const weight = computeWeight(
        {
          createdAt: ageless ? now4 : row.last_used_at ?? row.created_at,
          accessCount: row.access_count,
          reinforcementCount: row.reinforcement_count,
          confidence: row.confidence
        },
        1,
        { decayHalfLifeDays: decayDays }
      );
      if (weight < archiveThreshold && !ageless) {
        const unusedDays = Math.floor((Date.parse(now4) - Date.parse(row.last_used_at ?? row.created_at)) / 864e5);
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
  askedFor() {
    const rows = this.requireDb().prepare(
      `WITH RECURSIVE asked(id) AS (
           SELECT id FROM memories WHERE type = 'user_preference'
           UNION
           SELECT r.source_id FROM relationships r JOIN asked ON r.target_id = asked.id WHERE r.type = 'contradicts'
         ) SELECT id FROM asked`
    ).all();
    return new Set(rows.map((r) => r.id));
  }
  /**
   * Record that memories were put to use without a recall (for example, listed
   * as rules in force), so their age restarts. Counts and weights are left
   * alone; the next {@link decay} pass picks the new age up.
   */
  markUsed(ids) {
    const stmt = this.requireDb().prepare("UPDATE memories SET last_used_at = ? WHERE id = ?");
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    for (const id2 of ids) stmt.run(now4, id2);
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
  async maybeDecay(lastRunKey, intervalHours) {
    const now4 = Date.now();
    const lastRunRaw = await this.getMeta(lastRunKey);
    if (lastRunRaw !== null) {
      const lastRun = new Date(lastRunRaw).getTime();
      if (!Number.isNaN(lastRun) && now4 - lastRun < intervalHours * 60 * 60 * 1e3) {
        return false;
      }
    }
    await this.decay();
    await this.setMeta(lastRunKey, new Date(now4).toISOString());
    return true;
  }
  /**
   * Record a metric observation (brain-loop observability).
   * Stores a single row in the metrics table with a ULID and ISO timestamp.
   * Fire-safe: errors are caught and logged to the store's error log, never
   * thrown (metrics must not break the caller — INV-017).
   */
  async recordMetric(name, value, sessionId) {
    if (!this.db) return;
    try {
      const id2 = generateUlid();
      const recordedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.db.prepare(
        "INSERT INTO metrics (id, metric_name, metric_value, session_id, recorded_at) VALUES (?, ?, ?, ?, ?)"
      ).run(id2, name, value, sessionId ?? null, recordedAt);
    } catch {
    }
  }
  /**
   * Aggregate summary of recorded metrics. Returns per-metric_name aggregates:
   * count, sum, avg, latest, latest_at. Optionally filtered by name and/or
   * since (ISO timestamp).
   */
  async getMetricSummary(name, since) {
    if (!this.db) return [];
    let sql = "SELECT metric_name, COUNT(*) as count, SUM(metric_value) as sum, AVG(metric_value) as avg, MAX(metric_value) as latest FROM metrics";
    const conditions = [];
    const params = [];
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
    const rows = this.db.prepare(sql).all(...params);
    return rows.map((row) => {
      const latestRow = this.db.prepare(
        "SELECT recorded_at FROM metrics WHERE metric_name = ? ORDER BY recorded_at DESC LIMIT 1"
      ).get(row.metric_name);
      return {
        metric_name: row.metric_name,
        count: row.count,
        sum: row.sum,
        avg: row.avg,
        latest: row.latest,
        latest_at: latestRow?.recorded_at ?? ""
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
  async getLatestMetricRow(prefix) {
    if (!this.db) return null;
    const row = this.db.prepare(
      "SELECT metric_name, metric_value, session_id, recorded_at FROM metrics WHERE metric_name LIKE ? ORDER BY recorded_at DESC LIMIT 1"
    ).get(`${prefix}%`);
    return row ?? null;
  }
  /**
   * Count active memories in the store. Additive — used by the doctor report
   * to determine if sessions have run (memories present = sessions happened).
   * (Synthetic-brain Phase 0.)
   */
  async count() {
    if (!this.db) return 0;
    const row = this.db.prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'").get();
    return row.c;
  }
  /**
   * Return recent metrics rows whose metric_name matches the given prefix
   * (LIKE 'prefix%'), ordered by recorded_at desc, limited to `limit` rows.
   * Used by the memory_why MCP tool to surface recent reflex actions.
   * (Synthetic-brain Phase 7.)
   */
  async getRecentMetricsByPrefix(prefix, limit = 20) {
    if (!this.db) return [];
    const rows = this.db.prepare(
      "SELECT metric_name, metric_value, session_id, recorded_at FROM metrics WHERE metric_name LIKE ? ORDER BY recorded_at DESC LIMIT ?"
    ).all(`${prefix}%`, limit);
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
  async insertBrainEvents(events) {
    if (!this.db || events.length === 0) return 0;
    try {
      const stmt = this.db.prepare(
        "INSERT INTO brain_events (session_id, kind, payload, recorded_at) VALUES (?, ?, ?, ?)"
      );
      let inserted = 0;
      for (const e of events) {
        stmt.run(
          e.sessionId ?? null,
          e.kind,
          JSON.stringify(e.payload),
          e.emittedAt
        );
        inserted++;
      }
      return inserted;
    } catch {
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
  async capBrainEvents(retention) {
    if (!this.db || retention <= 0) return 0;
    try {
      const maxRow = this.db.prepare("SELECT MAX(seq) as m FROM brain_events").get();
      const maxSeq = maxRow?.m ?? 0;
      if (maxSeq <= retention) return 0;
      const cutoff = maxSeq - retention;
      const info = this.db.prepare("DELETE FROM brain_events WHERE seq < ?").run(cutoff);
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
  async getBrainEvents(afterSeq, limit = 100) {
    if (!this.db) return [];
    const rows = this.db.prepare(
      "SELECT seq, session_id, kind, payload, recorded_at FROM brain_events WHERE seq > ? ORDER BY seq ASC LIMIT ?"
    ).all(afterSeq, limit);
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
  async getBrainStateSnapshot() {
    if (!this.db) {
      return {
        lastEventAt: null,
        liveVsStale: "empty",
        reflexRuleCount: 0,
        lastArousal: null,
        lastWmAssembled: null,
        eventCount: 0
      };
    }
    const lastRow = this.db.prepare(
      "SELECT recorded_at FROM brain_events ORDER BY seq DESC LIMIT 1"
    ).get();
    const countRow = this.db.prepare("SELECT COUNT(*) as c FROM brain_events").get();
    const eventCount = countRow?.c ?? 0;
    let liveVsStale = "empty";
    let lastEventAt = null;
    if (lastRow?.recorded_at) {
      lastEventAt = lastRow.recorded_at;
      const ms = Date.now() - Date.parse(lastRow.recorded_at);
      if (!Number.isNaN(ms)) {
        if (ms < 3e4) liveVsStale = "live";
        else if (ms > 5 * 6e4) liveVsStale = "stale";
        else liveVsStale = "idle";
      }
    }
    const ruleRow = this.db.prepare(
      "SELECT COUNT(*) as c FROM memories WHERE status = 'active' AND type = 'lesson_learned' AND weight >= 0.3"
    ).get();
    let lastArousal = null;
    const arousalRow = this.db.prepare(
      "SELECT payload FROM brain_events WHERE kind = 'arousal.change' ORDER BY seq DESC LIMIT 1"
    ).get();
    if (arousalRow?.payload) {
      try {
        const p = JSON.parse(arousalRow.payload);
        if (typeof p.arousal === "number") lastArousal = p.arousal;
      } catch {
      }
    }
    let lastWmAssembled = null;
    const wmRow = this.db.prepare(
      "SELECT payload FROM brain_events WHERE kind = 'wm.assembled' ORDER BY seq DESC LIMIT 1"
    ).get();
    if (wmRow?.payload) {
      try {
        lastWmAssembled = JSON.parse(wmRow.payload);
      } catch {
      }
    }
    return {
      lastEventAt,
      liveVsStale,
      reflexRuleCount: ruleRow?.c ?? 0,
      lastArousal,
      lastWmAssembled,
      eventCount
    };
  }
  /**
   * Bloat ratio: fraction of active memories with weight below
   * archiveThreshold. 0.0 on an empty store.
   */
  async getBloatRatio() {
    if (!this.db) return 0;
    const threshold = this.config.archiveThreshold ?? 0.05;
    const total = this.db.prepare("SELECT COUNT(*) as c FROM memories WHERE status = 'active'").get();
    if (total.c === 0) return 0;
    const bloat = this.db.prepare(
      "SELECT COUNT(*) as c FROM memories WHERE status = 'active' AND weight < ?"
    ).get(threshold);
    return bloat.c / total.c;
  }
  /**
   * Read-only aggregate statistics for the graph browser's sidebar readout:
   * total active memories, counts per type, counts per scope, and total
   * relationships. Does not mutate any row.
   */
  async getStats() {
    const db = this.requireDb();
    const totalMemories = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'").get().c;
    const typeRows = db.prepare(
      "SELECT type, COUNT(*) AS c FROM memories WHERE status = 'active' GROUP BY type"
    ).all();
    const byType = {};
    for (const r of typeRows) byType[r.type] = r.c;
    const projectCount = db.prepare(
      "SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id IS NOT NULL"
    ).get().c;
    const globalCount = db.prepare(
      "SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id IS NULL"
    ).get().c;
    const totalRelationships = db.prepare("SELECT COUNT(*) AS c FROM relationships").get().c;
    return {
      totalMemories,
      byType,
      byScope: { project: projectCount, global: globalCount },
      totalRelationships
    };
  }
  /**
   * Read-only full-text search returning memories ranked by bm25 relevance,
   * WITHOUT bumping `access_count` or recomputing weight (the key difference
   * from {@link recall}, which mutates). Used by the graph browser's text
   * filter so browsing does not distort the decay/recency signals. Returns an
   * empty array for a query with no usable tokens.
   */
  async searchText(query, limit) {
    const db = this.requireDb();
    const ftsQuery = buildFtsQuery(query);
    if (ftsQuery === "") return [];
    const cap = limit ?? 100;
    const rows = db.prepare(
      `SELECT m.* FROM memories_fts
         JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND m.status = 'active'
         ORDER BY bm25(memories_fts) ASC
         LIMIT ?`
    ).all(ftsQuery, cap);
    return rows.map(rowToMemory);
  }
  /**
   * Read-only bulk fetch of all relationships whose `source_id` OR `target_id`
   * is in the supplied `nodeIds` set. Used by the graph browser to draw edges
   * between the currently-visible nodes without N per-node `get()` calls. Does
   * not mutate any row. Returns an empty array for an empty input set.
   */
  async getRelationshipsForNodes(nodeIds) {
    const db = this.requireDb();
    if (nodeIds.length === 0) return [];
    const placeholders = nodeIds.map(() => "?").join(",");
    const rows = db.prepare(
      `SELECT id, source_id, target_id, type, created_at FROM relationships
         WHERE source_id IN (${placeholders}) OR target_id IN (${placeholders})`
    ).all(...nodeIds, ...nodeIds);
    return rows.map((r) => ({
      id: r.id,
      sourceId: r.source_id,
      targetId: r.target_id,
      type: r.type,
      createdAt: r.created_at
    }));
  }
  /**
   * A lightweight view of this store bound to another project. It shares the
   * open connection and the loaded embedding model (no second model load),
   * so a long-running service can serve many projects from one store.
   * Closing a view does nothing; close the parent instead.
   */
  forProject(projectId) {
    const db = this.requireDb();
    const view = new _MemoryStore({ ...this.config, browseAllProjects: false, projectId: projectId ? resolveProjectAlias(db, projectId) : null });
    view.db = db;
    view.embeddingProvider = this.embeddingProvider;
    view.sharedView = true;
    return view;
  }
  /**
   * A view like {@link forProject} for work outside any project: it reads only
   * what applies everywhere (scope `global`).
   */
  forNoProject() {
    const view = this.forProject(null);
    view.globalOnly = true;
    return view;
  }
  /** Close the database handle. Safe to call multiple times; no-op if already closed. */
  async close() {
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
  connection() {
    return this.requireDb();
  }
  /** The project this store is bound to (null = global only). */
  get projectId() {
    return this.config.projectId ?? null;
  }
  /**
   * Change settings that are safe to change while running (for example the
   * processing model chosen in the app). Storage and embedding changes need a
   * restart and are ignored here.
   */
  patchConfig(patch) {
    if ("summaryProvider" in patch) this.config.summaryProvider = patch.summaryProvider;
  }
  /** The resolved store configuration (read-only view). */
  get settings() {
    return this.config;
  }
  requireDb() {
    if (!this.db) {
      throw new MemoryStoreError("MemoryStore is not initialized. Call init() first.");
    }
    return this.db;
  }
};
function resolveProjectAlias(db, projectId) {
  try {
    const row = db.prepare("SELECT project_id FROM project_aliases WHERE alias = ?").get(projectId);
    return row?.project_id ?? projectId;
  } catch {
    return projectId;
  }
}

// src/version.ts
var VERSION = "0.20.2";

// src/browser/server.ts
var import_node_http = require("http");
var import_node_url = require("url");
var import_node_path5 = require("path");
var import_node_fs5 = require("fs");

// src/browser/local-api.ts
var import_node_crypto5 = require("crypto");
init_lifecycle();

// src/activity.ts
init_lifecycle();
var MAX_IDS = 20;
var SAME_RUN_MS = 6e4;
var SAME_SAVE_MS = 5e3;
var BULK_ACTORS = /* @__PURE__ */ new Set(["onboarding", "system", "brain"]);
function readActivity(db, limit = 60, now4 = Date.now()) {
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
  const since = new Date(now4 - 7 * 864e5).toISOString();
  const count = (sql) => Number(db.prepare(sql).get(since).c);
  return {
    items: [...recalls, ...changes].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)).slice(0, limit),
    week: {
      recalls: count("SELECT COUNT(*) AS c FROM recall_traces WHERE origin <> 'ui' AND created_at >= ?"),
      added: count("SELECT COUNT(*) AS c FROM memories WHERE created_at >= ?"),
      confirmed: count("SELECT COUNT(*) AS c FROM memory_events WHERE action = 'reinforce' AND recorded_at >= ?"),
      sessions: count("SELECT COUNT(*) AS c FROM agent_sessions WHERE calls > 0 AND last_seen_at >= ?")
    },
    activeNow: db.prepare("SELECT client, project_id, last_seen_at FROM agent_sessions WHERE ended_at IS NULL AND calls > 0 AND last_seen_at >= ? ORDER BY last_seen_at DESC").all(new Date(now4 - 15 * 6e4).toISOString()).map((s) => ({ client: s.client, projectId: s.project_id, lastSeenAt: String(s.last_seen_at) }))
  };
}
function selectedIds(json) {
  try {
    return JSON.parse(json ?? "[]").flatMap((e) => e.id ? [e.id] : []);
  } catch {
    return [];
  }
}

// src/recall-format.ts
function formatRecallResults(results, opts = {}) {
  if (results.length === 0) return "";
  const lines = ["## Relevant memories from previous sessions", ""];
  results.forEach((r, i) => {
    const m = r.memory;
    lines.push(`${i + 1}. ${opts.cite ? `[mem:${m.id}] ` : ""}[${m.type}, weight: ${m.weight.toFixed(2)}] ${m.content}`);
    if (r.related.length > 0) {
      const relatedStr = r.related.map((rel) => `"${rel.content}"`).join("; ");
      lines.push(`   Related: ${relatedStr}`);
    }
  });
  return lines.join("\n");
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
var import_node_crypto = require("crypto");
init_lifecycle();
init_errors();

// src/summarize.ts
var VALID_TYPES2 = /* @__PURE__ */ new Set([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
]);
var DEFAULT_CONFIDENCE = 0.5;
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
  if (typeof obj.type !== "string" || !VALID_TYPES2.has(obj.type)) {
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
function providerName(provider) {
  if (!provider.apiUrl) return provider.provider;
  let host;
  try {
    host = new URL(provider.apiUrl).hostname;
  } catch {
    return provider.provider;
  }
  const known = { "openrouter.ai": "openrouter", "api.openai.com": "openai", "api.anthropic.com": "anthropic" };
  return known[host] ?? host;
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

// src/knowledge.ts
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
var words2 = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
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
  const isSaid = !!from && words2(quote).split(" ").length >= 3 && words2(from.content).includes(words2(quote));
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
  const run2 = (settling.get(db) ?? Promise.resolve()).then(() => settle(root));
  settling.set(db, run2.catch(() => void 0));
  return run2;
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
function keep(db, from, found, run2) {
  const { counts } = run2;
  const group = from.rows;
  const ids = group.map((g) => g.id);
  const { prior, skip } = before(db, from, run2.explicit);
  if (skip || prior?.runId === run2.id) {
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
    runId: run2.id,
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
    return (0, import_node_crypto.createHash)("sha256").update(group.map((g) => g.id).sort().join(",")).digest("hex").slice(0, 16);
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
var import_node_fs3 = require("fs");
var import_node_crypto2 = require("crypto");
var import_node_os3 = require("os");
var import_node_path3 = require("path");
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
  return (0, import_node_path3.join)((0, import_node_os3.homedir)(), ".config", "realmemory", "evals");
}
function listTaskSets(dirs = [taskSetDir()]) {
  const out = [];
  for (const dir of dirs) {
    if (!(0, import_node_fs3.existsSync)(dir)) continue;
    for (const f of (0, import_node_fs3.readdirSync)(dir).filter((x) => x.endsWith(".json")).sort()) {
      const file = (0, import_node_path3.join)(dir, f);
      try {
        const t = validateTaskSet(JSON.parse((0, import_node_fs3.readFileSync)(file, "utf8")));
        out.push({ file, name: t.name, version: t.version, cases: t.cases.length });
      } catch (e) {
        out.push({ file, name: f, version: "?", cases: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return out;
}
function loadTaskSet(file, allowedDirs = [taskSetDir()]) {
  const full = (0, import_node_path3.resolve)(file);
  if (!allowedDirs.some((d) => full.startsWith((0, import_node_path3.resolve)(d) + "/"))) throw new Error("Task sets are read only from the evals folder.");
  if ((0, import_node_fs3.statSync)(full).size > 2e6) throw new Error("Task set file is too large.");
  return validateTaskSet(JSON.parse((0, import_node_fs3.readFileSync)(full, "utf8")));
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
  const tmp = (0, import_node_fs3.mkdtempSync)((0, import_node_path3.join)((0, import_node_os3.tmpdir)(), "realmemory-eval-"));
  const snapshotPath = (0, import_node_path3.join)(tmp, "snapshot.db");
  const createdAt = now2();
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
  const hash = (0, import_node_crypto2.createHash)("sha256").update((0, import_node_fs3.readFileSync)(snapshotPath)).digest("hex");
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
  const run2 = getEvaluation(db, runId);
  db.prepare("UPDATE eval_runs SET status = 'running' WHERE id = ?").run(runId);
  const snap = new MemoryStore({ ...store.settings, storagePath: snapshotPath });
  let failure = null;
  try {
    await snap.init();
    const sdb = snap.connection();
    const snapshotAt = String(run2.snapshot.takenAt);
    const validity = (id2) => {
      const r = sdb.prepare("SELECT status, project_id FROM memories WHERE id = ?").get(id2);
      if (!r) return "not in the snapshot";
      if (r.status !== "active") return "archived in the snapshot";
      if (r.project_id && !store.browsesAllProjects && r.project_id !== store.projectId) return "belongs to another project";
      return null;
    };
    const cap = (s) => s.slice(0, run2.config.budget.maxOutputChars);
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
              const results = await snap.recall({ query: spec.prompt, scope: "all", limit: run2.config.recall.limit, traverse: true, domain: spec.domain });
              retrieved = results.map((r) => ({ id: r.memory.id, type: r.memory.type, scope: r.memory.scope, domain: r.memory.domain ?? null, createdAt: r.memory.createdAt }));
              context = formatRecallResults(results, { cite: true }).slice(0, run2.config.budget.contextChars);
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
    (0, import_node_fs3.rmSync)(tmp, { recursive: true, force: true });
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
init_projects();
var STUDIO_TOKEN = (0, import_node_crypto5.randomBytes)(24).toString("base64url");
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
  return a.length === b.length && (0, import_node_crypto5.timingSafeEqual)(a, b);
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
  return new Promise((resolve7, reject) => {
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
        resolve7(v);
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
var import_meta = {};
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
  const here = (0, import_node_path5.dirname)((0, import_node_url.fileURLToPath)(import_meta.url));
  const candidates = [
    // Built package: dist/browser/static/ui/ (server bundled into dist/bin.js).
    (0, import_node_path5.join)(here, "browser", "static", "ui"),
    // Dev: src/browser/server.ts -> src/browser/static/ui/.
    (0, import_node_path5.join)(here, "static", "ui"),
    // Dev fallback: relative to cwd.
    (0, import_node_path5.join)(process.cwd(), "src", "browser", "static", "ui")
  ];
  for (const p of candidates) {
    if ((0, import_node_fs5.existsSync)((0, import_node_path5.join)(p, "index.html"))) return p;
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
  return MIME_TYPES[(0, import_node_path5.extname)(filename).toLowerCase()] ?? "application/octet-stream";
}
function startBrowserServer(store, opts) {
  const uiDir = getUiDir();
  const ownLifecycle = opts.ownLifecycle ?? true;
  const server = (0, import_node_http.createServer)((req, res) => {
    const actualPort = server.address()?.port ?? opts.port;
    const run2 = async () => {
      if (opts.extraHandler) {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (await opts.extraHandler(req, res, url, actualPort)) return;
      }
      await handleRequest(req, res, store, uiDir, actualPort, opts.allowedHosts ?? DEFAULT_ALLOWED_HOSTS);
    };
    run2().catch((err) => {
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
async function handleRequest(req, res, store, uiDir, port2, allowedHosts) {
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
  const normalizedPath = (0, import_node_path5.normalize)(pathname);
  if (normalizedPath.includes("..")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  const uiRootFiles = ["/favicon.ico"];
  if (uiRootFiles.includes(normalizedPath)) {
    const filePath = (0, import_node_path5.join)(
      uiDir,
      normalizedPath === "/favicon.ico" ? "brand/realhax-app-icon.svg" : normalizedPath.slice(1)
    );
    if ((0, import_node_fs5.existsSync)(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  if (["/assets/", "/fonts/", "/brand/", "/studio/"].some((prefix) => normalizedPath.startsWith(prefix))) {
    const filePath = (0, import_node_path5.join)(uiDir, normalizedPath.slice(1));
    if ((0, import_node_fs5.existsSync)(filePath)) {
      serveStaticFile(res, filePath);
      return;
    }
  }
  serveShell(req, res, (0, import_node_path5.join)(uiDir, "index.html"), port2, allowedHosts);
}
function serveShell(req, res, filePath, port2, allowedHosts) {
  res.removeHeader("Access-Control-Allow-Origin");
  res.removeHeader("Access-Control-Allow-Methods");
  res.removeHeader("Access-Control-Allow-Headers");
  res.removeHeader("Access-Control-Max-Age");
  if (!hostAllowed(req, allowedHosts)) {
    sendJson(res, 421, { error: "Open RealMemory at http://127.0.0.1:" + port2 });
    return;
  }
  try {
    const html = injectToken((0, import_node_fs5.readFileSync)(filePath, "utf8"));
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
  const q2 = params.get("q");
  let nodes;
  let total;
  if (q2 && q2.trim().length > 0) {
    nodes = await store.searchText(q2, limit);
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
    const content = (0, import_node_fs5.readFileSync)(filePath);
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
  const json = import_zod.z.toJSONSchema(schema, { io: "input" });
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
var memoryTypeSchema = import_zod.z.enum([
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
]);
var relationshipTypeSchema = import_zod.z.enum([
  "reinforces",
  "contradicts",
  "extends",
  "exception_to",
  "derived_from"
]);
var storeMemorySchema = import_zod.z.object({
  content: import_zod.z.string().describe("The memory content"),
  type: memoryTypeSchema,
  tags: import_zod.z.array(import_zod.z.string()).optional().default([]),
  scope: import_zod.z.enum(["project", "global"]).optional().default("project"),
  domain: import_zod.z.string().optional().describe("Primary technology/topic domain (e.g. 'aws', 'testing', 'opencode')"),
  category: import_zod.z.string().optional().describe("Sub-classification within type (e.g. 'gotcha', 'cost', 'safety', 'process', 'tooling')"),
  source: import_zod.z.object({
    project: import_zod.z.string().optional(),
    session: import_zod.z.string().optional(),
    ref: import_zod.z.string().optional(),
    refType: import_zod.z.enum(["issue", "pr", "adr", "file", "commit", "url"]).optional()
  }).optional().describe("Origin tracking \u2014 where this memory came from"),
  confidence: import_zod.z.number().min(0).max(1).optional().default(0.5),
  relationships: import_zod.z.array(
    import_zod.z.object({
      targetId: import_zod.z.string(),
      type: relationshipTypeSchema
    })
  ).optional().default([]),
  metadata: import_zod.z.record(import_zod.z.string(), import_zod.z.unknown()).optional().default({})
});
var recallSchema = import_zod.z.object({
  query: import_zod.z.string().describe("Natural-language query \u2014 what you want to recall"),
  scope: import_zod.z.enum(["project", "global", "all"]).optional().default("all"),
  limit: import_zod.z.number().optional().default(5),
  threshold: import_zod.z.number().min(0).max(1).optional().default(0.3),
  types: import_zod.z.array(memoryTypeSchema).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional(),
  domain: import_zod.z.string().optional().describe("Filter by domain (e.g. 'aws', 'testing')"),
  traverse: import_zod.z.boolean().optional().default(true)
});
var searchSchema = import_zod.z.object({
  scope: import_zod.z.enum(["project", "global", "all"]).optional().default("all"),
  types: import_zod.z.array(memoryTypeSchema).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional(),
  domain: import_zod.z.string().optional().describe("Filter by domain"),
  category: import_zod.z.string().optional().describe("Filter by category"),
  minWeight: import_zod.z.number().optional(),
  createdAfter: import_zod.z.string().optional(),
  createdBefore: import_zod.z.string().optional(),
  limit: import_zod.z.number().optional().default(20),
  offset: import_zod.z.number().optional().default(0),
  sortBy: import_zod.z.enum(["weight", "created", "updated", "confidence"]).optional().default("weight"),
  sortOrder: import_zod.z.enum(["asc", "desc"]).optional().default("desc")
});
var relateSchema = import_zod.z.object({
  sourceId: import_zod.z.string(),
  targetId: import_zod.z.string(),
  type: relationshipTypeSchema
});
var updateMemorySchema = import_zod.z.object({
  id: import_zod.z.string(),
  content: import_zod.z.string().optional(),
  confidence: import_zod.z.number().min(0).max(1).optional(),
  tags: import_zod.z.array(import_zod.z.string()).optional(),
  domain: import_zod.z.string().optional().describe("Update the domain classification"),
  category: import_zod.z.string().optional().describe("Update the category"),
  source: import_zod.z.object({
    project: import_zod.z.string().optional(),
    session: import_zod.z.string().optional(),
    ref: import_zod.z.string().optional(),
    refType: import_zod.z.enum(["issue", "pr", "adr", "file", "commit", "url"]).optional()
  }).optional().describe("Update the source"),
  metadata: import_zod.z.record(import_zod.z.string(), import_zod.z.unknown()).optional(),
  reinforce: import_zod.z.boolean().optional().default(false)
});
var forgetSchema = import_zod.z.object({
  id: import_zod.z.string(),
  hard: import_zod.z.boolean().optional().default(false),
  cascadeRelationships: import_zod.z.boolean().optional().default(true)
});
var listMemoriesSchema = import_zod.z.object({
  scope: import_zod.z.enum(["project", "global", "all"]).optional().default("all"),
  type: memoryTypeSchema.optional(),
  tag: import_zod.z.string().optional(),
  domain: import_zod.z.string().optional().describe("Filter by domain"),
  category: import_zod.z.string().optional().describe("Filter by category"),
  minWeight: import_zod.z.number().optional(),
  limit: import_zod.z.number().optional().default(50),
  offset: import_zod.z.number().optional().default(0)
});
var getMemorySchema = import_zod.z.object({
  id: import_zod.z.string(),
  includeRelationships: import_zod.z.boolean().optional().default(true)
});
var getMetricsSchema = import_zod.z.object({
  name: import_zod.z.string().optional().describe("Filter by metric name (e.g. 'recall_hit'). If omitted, returns all metrics."),
  since: import_zod.z.string().optional().describe("Only include metrics recorded at or after this ISO timestamp.")
});
var memoryWhySchema = import_zod.z.object({
  limit: import_zod.z.number().optional().default(10).describe("Max number of recent reflex actions to return (default 10).")
});
var memoryRecallSchema = import_zod.z.object({
  query: import_zod.z.string().describe("What you want to recall \u2014 natural-language query."),
  limit: import_zod.z.number().optional().default(5),
  threshold: import_zod.z.number().min(0).max(1).optional().default(0.3)
});
var memoryNoteSchema = import_zod.z.object({
  content: import_zod.z.string().describe("The memory content \u2014 what to remember."),
  type: memoryTypeSchema.optional().default("lesson_learned"),
  tags: import_zod.z.array(import_zod.z.string()).optional().default([]),
  confidence: import_zod.z.number().min(0).max(1).optional().default(0.6)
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
  const server = new import_server.Server(
    { name: SERVER_NAME, version: VERSION },
    { capabilities: { tools: {} } }
  );
  server.setRequestHandler(import_types.ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema
    }))
  }));
  server.setRequestHandler(import_types.CallToolRequestSchema, async (request2) => {
    const { name, arguments: args } = request2.params;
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
  const transport = new import_stdio.StdioServerTransport();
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
    const recentEvents2 = await store.getBrainEvents(0, 1e3);
    const eventsLastMin = recentEvents2.filter(
      (e) => e.recorded_at >= sixtySecondsAgo
    ).length;
    const totalEvents = recentEvents2.length;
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

// src/traits.ts
var BASELINE_TRAITS = {
  caution: 0.5,
  curiosity: 0.5,
  skepticism: 0.5,
  tenacity: 0.5,
  thoroughness: 0.5,
  tempo: 0.5
};
var TRAITS_META_KEY = "traits:v1";
function baselineTraits() {
  return { ...BASELINE_TRAITS };
}
async function saveTraits(store, traits) {
  try {
    await store.setMeta(TRAITS_META_KEY, JSON.stringify(traits));
  } catch {
  }
}
async function resetTraits(store) {
  const baseline = baselineTraits();
  await saveTraits(store, baseline);
  return baseline;
}
function parseResetScope(args) {
  for (const a of args) {
    if (a === "--reset-self" || a === "--reset-self=all") return "all";
    if (a === "--reset-self=traits" || a === "--traits") return "traits";
    if (a === "--reset-self=affect" || a === "--affect") return "affect";
    if (a === "--reset-self=identity" || a === "--identity") return "identity";
  }
  return null;
}

// src/affect.ts
var AFFECT_META_KEY = "affect:v1";
function clampValence(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(-1, v));
}
function emptyAffect() {
  return {};
}
async function saveAffect(store, state) {
  try {
    await store.setMeta(AFFECT_META_KEY, JSON.stringify(state));
  } catch {
  }
}
async function resetAffect(store) {
  const empty = emptyAffect();
  await saveAffect(store, empty);
  return empty;
}
function getAffectBias(valence) {
  const v = clampValence(valence);
  return v * 0.15;
}

// src/service/cli.ts
var import_node_child_process4 = require("child_process");
var import_node_fs17 = require("fs");

// src/service/paths.ts
var import_node_os4 = require("os");
var import_node_path6 = require("path");
var import_node_fs6 = require("fs");
function realmemoryHome() {
  if (process.env.REALMEMORY_HOME) return process.env.REALMEMORY_HOME;
  if (process.platform === "win32" && process.env.APPDATA) return (0, import_node_path6.join)(process.env.APPDATA, "realmemory");
  const xdg = process.env.XDG_CONFIG_HOME;
  return (0, import_node_path6.join)(xdg && xdg.length > 0 ? xdg : (0, import_node_path6.join)((0, import_node_os4.homedir)(), ".config"), "realmemory");
}
function ensureHome() {
  const dir = realmemoryHome();
  (0, import_node_fs6.mkdirSync)(dir, { recursive: true, mode: 448 });
  (0, import_node_fs6.mkdirSync)((0, import_node_path6.join)(dir, "run"), { recursive: true, mode: 448 });
  return dir;
}
var paths = {
  settings: () => (0, import_node_path6.join)(realmemoryHome(), "settings.json"),
  localToken: () => (0, import_node_path6.join)(realmemoryHome(), "local-token"),
  state: () => (0, import_node_path6.join)(realmemoryHome(), "run", "service.json"),
  log: () => (0, import_node_path6.join)(realmemoryHome(), "run", "service.log")
};

// src/service/settings.ts
var import_node_fs7 = require("fs");
var import_node_path7 = require("path");
var import_node_os5 = require("os");
var import_node_crypto6 = require("crypto");
var DEFAULT_PORT = 9333;
var DEFAULT_REMOTE_PORT = 9334;
var PROVIDER_URLS = {
  anthropic: "https://api.anthropic.com/v1/messages",
  openai: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions"
};
function legacyGlobalPath() {
  return (0, import_node_path7.join)((0, import_node_os5.homedir)(), ".config", "opencode", "realmemory.json");
}
function defaultSettings() {
  const legacy = loadConfig((0, import_node_path7.join)((0, import_node_os5.homedir)(), ".realmemory-none"));
  const imported = (0, import_node_fs7.existsSync)(legacyGlobalPath());
  const sp = legacy.summaryProvider;
  const provider = !sp ? "none" : sp.provider === "anthropic" ? "anthropic" : sp.provider === "openrouter" ? "openrouter" : sp.apiUrl ? "openai-compatible" : "openai";
  const embedModel = legacy.embeddingModel;
  return {
    version: 1,
    brainId: `brn_${(0, import_node_crypto6.randomBytes)(6).toString("hex")}`,
    brainName: `${(0, import_node_os5.hostname)().split(".")[0] || "local"} brain`,
    storagePath: legacy.storagePath ?? "~/.opencode/realmemory/data.db",
    port: DEFAULT_PORT,
    remote: { enabled: false, host: "0.0.0.0", port: DEFAULT_REMOTE_PORT },
    embedding: embedModel === null || embedModel === "" ? { mode: "off", model: "Xenova/all-MiniLM-L6-v2" } : legacy.embeddingApiUrl && legacy.embeddingApiKey ? { mode: "remote", model: embedModel ?? "text-embedding-3-small", apiUrl: legacy.embeddingApiUrl, apiKey: legacy.embeddingApiKey } : { mode: "local", model: embedModel ?? "Xenova/all-MiniLM-L6-v2" },
    processing: sp ? { provider, model: sp.model, apiUrl: sp.apiUrl, apiKey: sp.apiKey } : { provider: "none", model: "" },
    maintenance: { enabled: true, intervalHours: legacy.compactingIntervalHours ?? 4, useModel: false },
    learning: { readSessionLogs: false },
    unpluggedAgents: [],
    bridgeAutoStart: true,
    importedFrom: imported ? legacyGlobalPath() : void 0
  };
}
function loadSettings() {
  const p = paths.settings();
  const base = defaultSettings();
  if (!(0, import_node_fs7.existsSync)(p)) return base;
  try {
    const raw = JSON.parse((0, import_node_fs7.readFileSync)(p, "utf8"));
    return {
      ...base,
      ...raw,
      remote: { ...base.remote, ...raw.remote ?? {} },
      embedding: { ...base.embedding, ...raw.embedding ?? {} },
      processing: { ...base.processing, ...raw.processing ?? {} },
      maintenance: { ...base.maintenance, ...raw.maintenance ?? {} },
      learning: { ...base.learning, ...raw.learning ?? {} },
      unpluggedAgents: Array.isArray(raw.unpluggedAgents) ? raw.unpluggedAgents.map(String) : [],
      version: 1
    };
  } catch {
    return base;
  }
}
function saveSettings(s) {
  ensureHome();
  const p = paths.settings();
  const tmp = `${p}.${process.pid}.tmp`;
  (0, import_node_fs7.writeFileSync)(tmp, JSON.stringify(s, null, 2) + "\n", { mode: 384 });
  (0, import_node_fs7.renameSync)(tmp, p);
  try {
    (0, import_node_fs7.chmodSync)(p, 384);
  } catch {
  }
}
function loadOrInitSettings() {
  const s = loadSettings();
  saveSettings(s);
  return s;
}
function processingProvider(s) {
  const p = s.processing;
  if (p.provider === "none" || !p.model) return void 0;
  if (p.provider === "openai-compatible") {
    if (!p.apiUrl) return void 0;
    return { provider: "openai", model: p.model, apiUrl: p.apiUrl, apiKey: p.apiKey };
  }
  if (!p.apiKey) return void 0;
  return { provider: p.provider === "anthropic" ? "anthropic" : "openai", model: p.model, apiUrl: p.apiUrl || PROVIDER_URLS[p.provider], apiKey: p.apiKey };
}
function storeConfigFrom(s) {
  const legacy = loadConfig((0, import_node_path7.join)((0, import_node_os5.homedir)(), ".realmemory-none"));
  const cfg = {
    ...legacy,
    storagePath: s.storagePath,
    autoStartBrowser: false,
    browseAllProjects: true,
    summaryProvider: processingProvider(s)
  };
  if (s.embedding.mode === "off") {
    cfg.embeddingModel = null;
    cfg.embeddingApiUrl = void 0;
    cfg.embeddingApiKey = void 0;
  } else if (s.embedding.mode === "remote") {
    cfg.embeddingModel = s.embedding.model;
    cfg.embeddingApiUrl = s.embedding.apiUrl;
    cfg.embeddingApiKey = s.embedding.apiKey;
  } else {
    cfg.embeddingModel = s.embedding.model || "Xenova/all-MiniLM-L6-v2";
    cfg.embeddingApiUrl = void 0;
    cfg.embeddingApiKey = void 0;
  }
  return cfg;
}
function hint(key) {
  if (!key) return null;
  return key.length <= 8 ? "set" : `\u2026${key.slice(-4)}`;
}
function publicSettings(s) {
  const { apiKey: pk, ...processing } = s.processing;
  const { apiKey: ek, ...embedding } = s.embedding;
  return {
    ...s,
    processing: { ...processing, apiKeySet: !!pk, apiKeyHint: hint(pk) },
    embedding: { ...embedding, apiKeySet: !!ek, apiKeyHint: hint(ek) }
  };
}
var PROVIDERS = /* @__PURE__ */ new Set(["none", "anthropic", "openai", "openrouter", "openai-compatible"]);
function cleanUrl(v, field) {
  if (v === void 0 || v === null || v === "") return void 0;
  const s = String(v).trim();
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error(`${field} must be a full URL (https://\u2026).`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${field} must use http or https.`);
  return s;
}
function applySettingsPatch(cur, patch) {
  const next = JSON.parse(JSON.stringify(cur));
  if (typeof patch.brainName === "string" && patch.brainName.trim()) next.brainName = patch.brainName.trim().slice(0, 80);
  if (patch.processing && typeof patch.processing === "object") {
    const p = patch.processing;
    if (p.provider !== void 0) {
      if (!PROVIDERS.has(p.provider)) throw new Error("Unknown provider.");
      next.processing.provider = p.provider;
    }
    if (typeof p.model === "string") next.processing.model = p.model.trim().slice(0, 200);
    if (p.apiUrl !== void 0) next.processing.apiUrl = cleanUrl(p.apiUrl, "API URL");
    if (typeof p.apiKey === "string" && p.apiKey.trim()) next.processing.apiKey = p.apiKey.trim();
    if (p.clearApiKey === true) delete next.processing.apiKey;
    if (next.processing.provider === "openai-compatible" && !next.processing.apiUrl) throw new Error("An OpenAI-compatible provider needs its API URL.");
  }
  if (patch.embedding && typeof patch.embedding === "object") {
    const e = patch.embedding;
    if (e.mode !== void 0) {
      if (!["local", "remote", "off"].includes(String(e.mode))) throw new Error("Embedding mode must be local, remote or off.");
      next.embedding.mode = e.mode;
    }
    if (typeof e.model === "string" && e.model.trim()) next.embedding.model = e.model.trim().slice(0, 200);
    if (e.apiUrl !== void 0) next.embedding.apiUrl = cleanUrl(e.apiUrl, "Embedding API URL");
    if (typeof e.apiKey === "string" && e.apiKey.trim()) next.embedding.apiKey = e.apiKey.trim();
    if (e.clearApiKey === true) delete next.embedding.apiKey;
    if (next.embedding.mode === "remote" && (!next.embedding.apiUrl || !next.embedding.apiKey)) throw new Error("Remote embeddings need an API URL and key.");
  }
  if (patch.remote && typeof patch.remote === "object") {
    const r = patch.remote;
    if (typeof r.enabled === "boolean") next.remote.enabled = r.enabled;
    if (typeof r.host === "string" && r.host.trim()) next.remote.host = r.host.trim();
    if (r.port !== void 0) {
      const port2 = Number(r.port);
      if (!Number.isInteger(port2) || port2 < 1 || port2 > 65535) throw new Error("Remote port must be 1-65535.");
      next.remote.port = port2;
    }
    if (r.publicUrl !== void 0) next.remote.publicUrl = cleanUrl(r.publicUrl, "Public URL");
    if (r.tlsCert !== void 0) next.remote.tlsCert = String(r.tlsCert || "").trim() || void 0;
    if (r.tlsKey !== void 0) next.remote.tlsKey = String(r.tlsKey || "").trim() || void 0;
  }
  if (patch.maintenance && typeof patch.maintenance === "object") {
    const m = patch.maintenance;
    if (typeof m.enabled === "boolean") next.maintenance.enabled = m.enabled;
    if (typeof m.useModel === "boolean") next.maintenance.useModel = m.useModel;
    if (m.intervalHours !== void 0) {
      const h = Number(m.intervalHours);
      if (!(h > 0 && h <= 168)) throw new Error("Maintenance interval must be between 0 and 168 hours.");
      next.maintenance.intervalHours = h;
    }
  }
  if (patch.learning && typeof patch.learning === "object") {
    const l = patch.learning;
    if (typeof l.readSessionLogs === "boolean") next.learning.readSessionLogs = l.readSessionLogs;
  }
  if (typeof patch.bridgeAutoStart === "boolean") next.bridgeAutoStart = patch.bridgeAutoStart;
  return next;
}

// src/service/control.ts
var import_node_child_process2 = require("child_process");
var import_node_fs10 = require("fs");
var import_node_http2 = require("http");

// src/service/client-config.ts
var import_node_url2 = require("url");
var import_node_path8 = require("path");
var import_node_fs8 = require("fs");
var import_meta2 = {};
function binPath() {
  const here = (0, import_node_path8.dirname)((0, import_node_url2.fileURLToPath)(import_meta2.url));
  for (const p of [(0, import_node_path8.join)(here, "bin.js"), (0, import_node_path8.join)(here, "..", "bin.js"), (0, import_node_path8.join)(here, "..", "..", "dist", "bin.js")]) {
    if ((0, import_node_fs8.existsSync)(p)) return p;
  }
  return (0, import_node_path8.join)(here, "bin.js");
}
var INSTRUCTIONS = {
  "claude-code": "Claude Code reads CLAUDE.md, not AGENTS.md. Onboarding adds `@AGENTS.md` and `@SOUL.md` imports to CLAUDE.md. Claude Code also shows the server's workflow instructions to the model.",
  codex: "Codex reads AGENTS.md from the repository on its own. AGENTS.md points to SOUL.md, and get_context returns the same profile, so nothing else is needed.",
  opencode: 'OpenCode reads AGENTS.md on its own. To load SOUL.md as well, add "instructions": ["SOUL.md"] to opencode.json.',
  cursor: "Cursor reads AGENTS.md in the project root. SOUL.md is referenced from it and returned by get_context.",
  other: "Point the client at AGENTS.md if it does not read it on its own. The workflow is also sent as MCP server instructions."
};
function q(s) {
  return /^[A-Za-z0-9_./:@=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}
function localSnippets(opts) {
  const bin = binPath();
  const args = [bin, "mcp", ...opts.pin && opts.projectId ? ["--project", opts.projectId] : [], ...opts.pin && opts.profile ? ["--profile", opts.profile] : []];
  const scope = opts.pin ? "local" : "user";
  return [
    {
      client: "claude-code",
      label: "Claude Code",
      where: opts.pin ? "Run in the project folder (saved for this folder only)" : "Run once (works in every onboarded project)",
      code: `claude mcp add --scope ${scope} realmemory -- node ${args.map(q).join(" ")}`,
      language: "bash",
      instructions: INSTRUCTIONS["claude-code"]
    },
    {
      client: "codex",
      label: "Codex",
      where: "~/.codex/config.toml",
      code: `[mcp_servers.realmemory]
command = "node"
args = [${args.map((a) => JSON.stringify(a)).join(", ")}]`,
      language: "toml",
      instructions: INSTRUCTIONS.codex
    },
    {
      client: "opencode",
      label: "OpenCode",
      where: "opencode.json (project) or ~/.config/opencode/opencode.json",
      code: JSON.stringify({ $schema: "https://opencode.ai/config.json", mcp: { realmemory: { type: "local", command: ["node", ...args], enabled: true } }, instructions: ["SOUL.md"] }, null, 2),
      language: "json",
      instructions: `${INSTRUCTIONS.opencode} Recent OpenCode docs nest servers under "mcp.servers"; if yours does, move the realmemory entry there.`
    },
    {
      client: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json or .cursor/mcp.json",
      code: JSON.stringify({ mcpServers: { realmemory: { command: "node", args } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.cursor
    },
    {
      client: "other",
      label: "Any MCP client",
      where: "The client's MCP settings (stdio)",
      code: JSON.stringify({ mcpServers: { realmemory: { command: "node", args } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.other
    }
  ];
}
function remoteSnippets(opts) {
  const url = `${opts.baseUrl.replace(/\/+$/, "")}/mcp/${opts.projectId}${opts.profile ? `?profile=${encodeURIComponent(opts.profile)}` : ""}`;
  return [
    {
      client: "claude-code",
      label: "Claude Code",
      where: "Run in the project folder after `export REALMEMORY_TOKEN=...`",
      code: `claude mcp add --transport http realmemory ${q(url)} --header "Authorization: Bearer $REALMEMORY_TOKEN"`,
      language: "bash",
      instructions: INSTRUCTIONS["claude-code"]
    },
    {
      client: "codex",
      label: "Codex",
      where: "~/.codex/config.toml (set REALMEMORY_TOKEN in the environment Codex starts from)",
      code: `[mcp_servers.realmemory]
url = ${JSON.stringify(url)}
bearer_token_env_var = "REALMEMORY_TOKEN"`,
      language: "toml",
      instructions: INSTRUCTIONS.codex
    },
    {
      client: "opencode",
      label: "OpenCode",
      where: "opencode.json (set REALMEMORY_TOKEN in the environment)",
      code: JSON.stringify(
        { $schema: "https://opencode.ai/config.json", mcp: { realmemory: { type: "remote", url, oauth: false, headers: { Authorization: "Bearer {env:REALMEMORY_TOKEN}" } } }, instructions: ["SOUL.md"] },
        null,
        2
      ),
      language: "json",
      instructions: `${INSTRUCTIONS.opencode} Recent OpenCode docs nest servers under "mcp.servers"; if yours does, move the realmemory entry there.`
    },
    {
      client: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json (set REALMEMORY_TOKEN in the environment)",
      code: JSON.stringify({ mcpServers: { realmemory: { url, headers: { Authorization: "Bearer ${env:REALMEMORY_TOKEN}" } } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.cursor
    },
    {
      client: "other",
      label: "Any MCP client",
      where: "Streamable HTTP endpoint",
      code: `URL:    ${url}
Header: Authorization: Bearer <your connection token>`,
      language: "bash",
      instructions: INSTRUCTIONS.other
    }
  ];
}

// src/service/autostart.ts
var import_node_child_process = require("child_process");
var import_node_fs9 = require("fs");
var import_node_os6 = require("os");
var import_node_path9 = require("path");
var UNIT = "realmemory.service";
var LABEL = "io.realhax.realmemory";
var TASK = "RealMemory";
function run(cmd, args) {
  try {
    const out = (0, import_node_child_process.execFileSync)(cmd, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15e3 }).toString();
    return { ok: true, out };
  } catch (e) {
    const err = e;
    return { ok: false, out: `${err.stdout?.toString() ?? ""}${err.stderr?.toString() ?? ""}` || String(err.message) };
  }
}
function hasSystemdUser() {
  if (process.platform !== "linux") return false;
  return run("systemctl", ["--user", "show-environment"]).ok;
}
function systemdUnitPath() {
  return (0, import_node_path9.join)(process.env.XDG_CONFIG_HOME || (0, import_node_path9.join)((0, import_node_os6.homedir)(), ".config"), "systemd", "user", UNIT);
}
function xdgDesktopPath() {
  return (0, import_node_path9.join)(process.env.XDG_CONFIG_HOME || (0, import_node_path9.join)((0, import_node_os6.homedir)(), ".config"), "autostart", "realmemory.desktop");
}
function launchdPlistPath() {
  return (0, import_node_path9.join)((0, import_node_os6.homedir)(), "Library", "LaunchAgents", `${LABEL}.plist`);
}
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function systemdUnit(node, bin) {
  const env = process.env.REALMEMORY_HOME ? `Environment=REALMEMORY_HOME=${process.env.REALMEMORY_HOME}
` : "";
  return `[Unit]
Description=RealMemory memory service
After=network.target

[Service]
Type=simple
ExecStart="${node}" "${bin}" serve
${env}Restart=on-failure
RestartSec=3
StandardOutput=append:${paths.log()}
StandardError=append:${paths.log()}

[Install]
WantedBy=default.target
`;
}
function launchdPlist(node, bin) {
  const env = process.env.REALMEMORY_HOME ? `  <key>EnvironmentVariables</key>
  <dict><key>REALMEMORY_HOME</key><string>${esc(process.env.REALMEMORY_HOME)}</string></dict>
` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(node)}</string><string>${esc(bin)}</string><string>serve</string></array>
${env}  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>${esc(paths.log())}</string>
  <key>StandardErrorPath</key><string>${esc(paths.log())}</string>
</dict>
</plist>
`;
}
function autostartStatus() {
  const platform2 = process.platform;
  if (platform2 === "linux") {
    if (hasSystemdUser()) {
      const enabled = run("systemctl", ["--user", "is-enabled", UNIT]).out.trim() === "enabled";
      return { platform: platform2, method: "systemd-user", enabled, file: systemdUnitPath(), note: "Starts when you log in. To start at boot without logging in, run: loginctl enable-linger $USER" };
    }
    const f = xdgDesktopPath();
    return { platform: platform2, method: "xdg-autostart", enabled: (0, import_node_fs9.existsSync)(f), file: f, note: "No systemd user manager here, so RealMemory starts with your desktop session (XDG autostart). Headless machines: use cron @reboot or your init system." };
  }
  if (platform2 === "darwin") {
    const f = launchdPlistPath();
    return { platform: platform2, method: "launchd", enabled: (0, import_node_fs9.existsSync)(f), file: f, note: "LaunchAgent: starts when you log in and restarts after a crash." };
  }
  if (platform2 === "win32") {
    const enabled = run("schtasks", ["/Query", "/TN", TASK]).ok;
    return { platform: platform2, method: "windows-task", enabled, file: null, note: "Scheduled task that runs `realmemory start` when you log on." };
  }
  return { platform: platform2, method: "none", enabled: false, file: null, note: "Automatic start is not supported on this platform." };
}
function enableAutostart(node, bin) {
  const st = autostartStatus();
  switch (st.method) {
    case "systemd-user": {
      const f = systemdUnitPath();
      (0, import_node_fs9.mkdirSync)((0, import_node_path9.dirname)(f), { recursive: true });
      (0, import_node_fs9.writeFileSync)(f, systemdUnit(node, bin));
      const r1 = run("systemctl", ["--user", "daemon-reload"]);
      const r2 = run("systemctl", ["--user", "enable", UNIT]);
      if (!r1.ok || !r2.ok) throw new Error(`systemctl failed: ${r1.out}${r2.out}`.trim());
      break;
    }
    case "xdg-autostart": {
      const f = xdgDesktopPath();
      (0, import_node_fs9.mkdirSync)((0, import_node_path9.dirname)(f), { recursive: true });
      (0, import_node_fs9.writeFileSync)(f, `[Desktop Entry]
Type=Application
Name=RealMemory
Comment=RealMemory memory service
Exec="${node}" "${bin}" start
Terminal=false
X-GNOME-Autostart-enabled=true
`);
      break;
    }
    case "launchd": {
      const f = launchdPlistPath();
      (0, import_node_fs9.mkdirSync)((0, import_node_path9.dirname)(f), { recursive: true });
      (0, import_node_fs9.writeFileSync)(f, launchdPlist(node, bin));
      const uid = process.getuid?.() ?? 501;
      const r = run("launchctl", ["bootstrap", `gui/${uid}`, f]);
      if (!r.ok && !/already|5: Input\/output error/i.test(r.out)) throw new Error(`launchctl failed: ${r.out}`.trim());
      break;
    }
    case "windows-task": {
      const r = run("schtasks", ["/Create", "/TN", TASK, "/SC", "ONLOGON", "/RL", "LIMITED", "/F", "/TR", `"${node}" "${bin}" start`]);
      if (!r.ok) throw new Error(`schtasks failed: ${r.out}`.trim());
      break;
    }
    default:
      throw new Error(st.note);
  }
  return autostartStatus();
}
function disableAutostart() {
  const st = autostartStatus();
  switch (st.method) {
    case "systemd-user":
      run("systemctl", ["--user", "disable", UNIT]);
      (0, import_node_fs9.rmSync)(systemdUnitPath(), { force: true });
      run("systemctl", ["--user", "daemon-reload"]);
      break;
    case "xdg-autostart":
      (0, import_node_fs9.rmSync)(xdgDesktopPath(), { force: true });
      break;
    case "launchd": {
      const uid = process.getuid?.() ?? 501;
      run("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
      (0, import_node_fs9.rmSync)(launchdPlistPath(), { force: true });
      break;
    }
    case "windows-task":
      run("schtasks", ["/Delete", "/TN", TASK, "/F"]);
      break;
    default:
      break;
  }
  return autostartStatus();
}
function managerCommand(action) {
  if (process.platform === "linux" && hasSystemdUser() && run("systemctl", ["--user", "is-enabled", UNIT]).out.trim() === "enabled") {
    return run("systemctl", ["--user", action, UNIT]).ok;
  }
  return false;
}

// src/service/control.ts
function readState() {
  try {
    return JSON.parse((0, import_node_fs10.readFileSync)(paths.state(), "utf8"));
  } catch {
    return null;
  }
}
function writeState(s) {
  ensureHome();
  (0, import_node_fs10.writeFileSync)(paths.state(), JSON.stringify(s, null, 2) + "\n", { mode: 384 });
}
function clearState(pid) {
  const s = readState();
  if (s && s.pid === pid) (0, import_node_fs10.rmSync)(paths.state(), { force: true });
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
function ping(port2, timeoutMs = 1500) {
  return new Promise((resolve7) => {
    const req = (0, import_node_http2.request)({ host: "127.0.0.1", port: port2, path: "/api/service/ping", method: "GET", timeout: timeoutMs, headers: { Host: `127.0.0.1:${port2}` } }, (res) => {
      let data = "";
      res.on("data", (c) => data += c);
      res.on("end", () => {
        try {
          const v = JSON.parse(data);
          resolve7(v && v.ok ? v : null);
        } catch {
          resolve7(null);
        }
      });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve7(null);
    });
    req.on("error", () => resolve7(null));
    req.end();
  });
}
async function serviceStatus() {
  const settings = loadSettings();
  const st = readState();
  const port2 = st?.port ?? settings.port;
  const pong = await ping(port2);
  if (pong) {
    return { running: true, pid: pong.pid, port: port2, url: `http://127.0.0.1:${port2}`, version: pong.version, startedAt: st?.pid === pong.pid ? st.startedAt : null, managedBy: st?.pid === pong.pid ? st.managedBy : null, stale: false };
  }
  return { running: false, pid: null, port: port2, url: `http://127.0.0.1:${port2}`, version: null, startedAt: null, managedBy: null, stale: !!st && !pidAlive(st.pid) };
}
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntilUp(port2, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await ping(port2, 800)) return true;
    await sleep(300);
  }
  return false;
}
async function startService(opts = {}) {
  const before2 = await serviceStatus();
  if (before2.running) return { started: false, already: true, status: before2, message: `RealMemory is already running at ${before2.url} (pid ${before2.pid}).` };
  if (before2.stale) (0, import_node_fs10.rmSync)(paths.state(), { force: true });
  ensureHome();
  const settings = loadSettings();
  if (!managerCommand("start")) {
    const log2 = (0, import_node_fs10.openSync)(paths.log(), "a");
    const child = (0, import_node_child_process2.spawn)(process.execPath, [binPath(), "serve", "--detached"], {
      detached: true,
      stdio: ["ignore", log2, log2],
      windowsHide: true,
      env: process.env
    });
    child.unref();
    (0, import_node_fs10.closeSync)(log2);
  }
  const up = await waitUntilUp(settings.port, opts.timeoutMs ?? 9e4);
  const status = await serviceStatus();
  return {
    started: up,
    already: false,
    status,
    message: up ? `RealMemory is running at ${status.url} (pid ${status.pid}).` : `RealMemory did not answer on port ${settings.port}. See the log: ${paths.log()}`
  };
}
async function stopService(opts = {}) {
  const st = await serviceStatus();
  if (!st.running || !st.pid) {
    if (st.stale) (0, import_node_fs10.rmSync)(paths.state(), { force: true });
    return { stopped: true, wasRunning: false, message: "RealMemory is not running." };
  }
  const pid = st.pid;
  if (!(st.managedBy === "systemd" && managerCommand("stop"))) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
    }
  }
  const end = Date.now() + (opts.timeoutMs ?? 1e4);
  while (Date.now() < end && pidAlive(pid)) await sleep(150);
  if (pidAlive(pid)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
    }
    await sleep(300);
  }
  if ((0, import_node_fs10.existsSync)(paths.state())) clearState(pid);
  return { stopped: !pidAlive(pid), wasRunning: true, message: pidAlive(pid) ? `Could not stop pid ${pid}.` : `Stopped RealMemory (pid ${pid}).` };
}
async function restartService() {
  const st = await serviceStatus();
  if (st.running && st.managedBy === "systemd" && managerCommand("restart")) {
    const up = await waitUntilUp(st.port, 9e4);
    return { started: up, message: up ? "Restarted RealMemory (systemd)." : "systemd restarted RealMemory but it is not answering yet." };
  }
  await stopService();
  const r = await startService();
  return { started: r.started, message: r.message };
}

// src/service/bridge.ts
var import_node_crypto8 = require("crypto");
var import_node_fs12 = require("fs");
var import_node_path10 = require("path");
var import_stdio2 = require("@modelcontextprotocol/sdk/server/stdio.js");
var import_streamableHttp = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

// src/service/auth.ts
var import_node_crypto7 = require("crypto");
var import_node_fs11 = require("fs");
function sha256(s) {
  return (0, import_node_crypto7.createHash)("sha256").update(s).digest("hex");
}
function localToken() {
  const p = paths.localToken();
  if ((0, import_node_fs11.existsSync)(p)) {
    const t2 = (0, import_node_fs11.readFileSync)(p, "utf8").trim();
    if (t2.length >= 32) return t2;
  }
  ensureHome();
  const t = `rml_${(0, import_node_crypto7.randomBytes)(32).toString("base64url")}`;
  (0, import_node_fs11.writeFileSync)(p, t + "\n", { mode: 384 });
  try {
    (0, import_node_fs11.chmodSync)(p, 384);
  } catch {
  }
  return t;
}
function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && (0, import_node_crypto7.timingSafeEqual)(x, y);
}
function createAccessToken(db, opts) {
  const token = `rmt_${(0, import_node_crypto7.randomBytes)(32).toString("base64url")}`;
  const id2 = `tok_${generateUlid().toLowerCase()}`;
  const now4 = (/* @__PURE__ */ new Date()).toISOString();
  const label = opts.label.trim().slice(0, 80) || "Agent connection";
  db.prepare(
    "INSERT INTO access_tokens (id, label, token_hash, project_id, profile_slug, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id2, label, sha256(token), opts.projectId ?? null, opts.profileSlug ?? null, now4);
  return {
    token,
    info: { id: id2, label, projectId: opts.projectId ?? null, profileSlug: opts.profileSlug ?? null, createdAt: now4, lastUsedAt: null, revokedAt: null }
  };
}
function listAccessTokens(db) {
  const rows = db.prepare("SELECT id, label, project_id, profile_slug, created_at, last_used_at, revoked_at FROM access_tokens ORDER BY created_at DESC").all();
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    projectId: r.project_id,
    profileSlug: r.profile_slug,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at
  }));
}
function revokeAccessToken(db, id2) {
  const r = db.prepare("UPDATE access_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run((/* @__PURE__ */ new Date()).toISOString(), id2);
  return r.changes > 0;
}
function verifyBearer(db, header, allowLocal) {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!m) return null;
  const token = m[1];
  if (allowLocal && token.startsWith("rml_") && safeEqual(token, localToken())) return { kind: "local" };
  if (!token.startsWith("rmt_")) return null;
  const row = db.prepare("SELECT id, label, project_id, profile_slug, revoked_at FROM access_tokens WHERE token_hash = ?").get(sha256(token));
  if (!row || row.revoked_at) return null;
  db.prepare("UPDATE access_tokens SET last_used_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), row.id);
  return { kind: "token", tokenId: row.id, label: row.label, projectId: row.project_id, profileSlug: row.profile_slug };
}

// src/service/bridge.ts
init_projects();
var log = (msg) => process.stderr.write(`[realmemory mcp] ${msg}
`);
function findProjectRoot(start) {
  let cur = (0, import_node_path10.resolve)(start);
  let gitRoot = null;
  for (let i = 0; i < 40; i++) {
    const marker = readMarker(cur);
    if (marker) return { root: cur, marker };
    if (!gitRoot && (0, import_node_fs12.existsSync)((0, import_node_path10.join)(cur, ".git"))) gitRoot = cur;
    const up = (0, import_node_path10.dirname)(cur);
    if (up === cur) break;
    cur = up;
  }
  return { root: gitRoot ?? (0, import_node_path10.resolve)(start), marker: null };
}
function bridgeUrl(base, opts, local) {
  const cwd = opts.cwd ?? process.cwd();
  const { root, marker } = findProjectRoot(cwd);
  const project = opts.project ?? process.env.REALMEMORY_PROJECT ?? marker?.projectId;
  const profile = opts.profile ?? process.env.REALMEMORY_PROFILE ?? marker?.defaultProfile;
  const url = new URL(`${base.replace(/\/+$/, "")}/mcp${project ? `/${encodeURIComponent(project)}` : ""}`);
  if (profile) url.searchParams.set("profile", profile);
  if (!project) {
    const remote = readGitRemote(root);
    const norm = remote ? normalizeGitRemote(remote) : null;
    if (norm) url.searchParams.set("remote", norm);
    if (local) url.searchParams.set("path", root);
  }
  return url;
}
async function runBridge(opts = {}) {
  const settings = loadSettings();
  const local = !opts.remote;
  let base;
  let token;
  if (local) {
    base = `http://127.0.0.1:${settings.port}`;
    token = localToken();
    const autoStart = opts.autoStart ?? settings.bridgeAutoStart;
    if (!await ping(settings.port)) {
      if (!autoStart) {
        log(`RealMemory is not running. Start it with: realmemory start`);
      } else {
        log("RealMemory is not running; starting it");
        const r = await startService();
        log(r.message);
      }
    }
  } else {
    base = opts.remote;
    const envName = opts.tokenEnv ?? "REALMEMORY_TOKEN";
    token = process.env[envName] ?? "";
    if (!token) {
      log(`Set ${envName} to a connection token created in the RealMemory app (Connect).`);
      process.exit(2);
    }
  }
  const url = bridgeUrl(base, opts, local);
  url.searchParams.set("run", (0, import_node_crypto8.randomUUID)());
  log(`relaying to ${url.origin}${url.pathname}`);
  const stdio = new import_stdio2.StdioServerTransport();
  let http;
  let initMsg = null;
  let initialized = null;
  let replaying = null;
  let seq = 0;
  const makeHttp = (onMsg) => {
    const t = new import_streamableHttp.StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    t.onmessage = onMsg;
    t.onerror = (e) => log(`connection error: ${e.message}`);
    return t;
  };
  const forward = (m) => void stdio.send(m).catch(() => void 0);
  http = makeHttp(forward);
  await http.start();
  const reconnect = async () => {
    if (!initMsg) return;
    try {
      await http.close();
    } catch {
    }
    if (local && !await ping(settings.port)) {
      if (opts.autoStart ?? settings.bridgeAutoStart) await startService();
    }
    const replayId = `realmemory-reinit-${++seq}`;
    await new Promise((done, fail) => {
      const t = makeHttp((m) => {
        if ("id" in m && m.id === replayId) {
          t.onmessage = forward;
          done();
          return;
        }
        forward(m);
      });
      http = t;
      t.start().then(() => t.send({ ...initMsg, id: replayId })).catch(fail);
      setTimeout(() => fail(new Error("timed out re-initializing")), 3e4).unref();
    });
    if (initialized) await http.send(initialized);
    log("reconnected to RealMemory with a new session");
  };
  const send2 = async (m) => {
    if ("method" in m && m.method === "initialize") initMsg = m;
    if ("method" in m && m.method === "notifications/initialized") initialized = m;
    if (replaying) await replaying.catch(() => void 0);
    try {
      await http.send(m);
    } catch (e) {
      const code = e.code;
      const msg = e instanceof Error ? e.message : String(e);
      const lost = code === 404 || /ECONNREFUSED|fetch failed|Session not found|socket hang up/i.test(msg);
      if (lost && initMsg && !("method" in m && m.method === "initialize")) {
        replaying = reconnect();
        try {
          await replaying;
        } finally {
          replaying = null;
        }
        await http.send(m);
        return;
      }
      log(`request failed: ${msg}`);
      if ("id" in m && m.id !== void 0 && "method" in m) {
        forward({ jsonrpc: "2.0", id: m.id, error: { code: -32e3, message: `RealMemory is unreachable: ${msg}. Ask the user to run \`realmemory start\`.` } });
      }
    }
  };
  stdio.onmessage = (m) => void send2(m);
  stdio.onclose = () => {
    void http.terminateSession().catch(() => void 0);
    void http.close().finally(() => process.exit(0));
  };
  await stdio.start();
  process.stdin.on("end", () => stdio.onclose?.());
}

// src/service/daemon.ts
var import_node_http3 = require("http");
var import_node_https = require("https");
var import_node_fs16 = require("fs");
var import_node_os8 = require("os");
var import_node_path15 = require("path");
var import_node_child_process3 = require("child_process");

// src/service/mcp-http.ts
var import_node_crypto9 = require("crypto");
var import_server3 = require("@modelcontextprotocol/sdk/server/index.js");
var import_streamableHttp2 = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
var import_types2 = require("@modelcontextprotocol/sdk/types.js");

// src/service/agent-tools.ts
var import_zod2 = require("zod");
init_lifecycle();

// src/reflex.ts
var REFLEX_WEIGHT_FLOOR = 0.3;
var REFLEX_RULE_CAP = 100;
var PREFERENCES_CAP = 10;
var SEARCH_LIMIT = 200;
var NOTE_MAX_LENGTH = 120;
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
var BLOCK_CONFIDENCE_FLOOR = 0.5;
var REWRITE_CONFIDENCE_FLOOR = 0.3;
var BLOCK_SALIENCE_FLOOR = 0.8;
var REWRITE_SALIENCE_FLOOR = 0.5;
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

// src/service/deliveries.ts
var DELIVERING_TOOLS = /* @__PURE__ */ new Set(["get_context", "recall", "check_action", "search", "get_memory"]);
var Delivery = class {
  /** Memory ids by part, in the order the agent read them. */
  memories = {};
  /** The saved recall behind the answer, with the question and the scores. */
  traceId = null;
  /** Note memories whose text is in the answer. */
  show(part, ids) {
    for (const id2 of ids) (this.memories[part] ??= []).push(id2);
  }
};
function recordDelivery(db, tool, session, callId, given) {
  db.prepare(
    `INSERT INTO deliveries (id, tool, session_id, run, call_id, project_id, profile_slug, client, trace_id, memories, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateUlid(),
    tool,
    session.id,
    session.run ?? null,
    callId,
    session.projectId,
    session.profileSlug,
    session.client,
    given.traceId,
    JSON.stringify(given.memories),
    (/* @__PURE__ */ new Date()).toISOString()
  );
}

// src/service/agent-tools.ts
init_projects();
var SERVER_INSTRUCTIONS = `RealMemory is the long-term memory for this project, shared by every agent that works on it.
Workflow:
1. At the start of each task call get_context with a one-line description of the task. It returns the project, your role, the rules in force and the memories relevant to the task.
2. Call recall before you rely on an assumption about this project (how to build, deploy, test, who decided what).
3. Call check_action before risky or irreversible commands (deploys, deletes, migrations, force pushes).
4. Call report as things happen: kind=discovery (a fact about the project), correction (you or the user fixed a wrong belief; pass supersedes with the id of the old memory, or of every one that says the old thing), decision, preference (how the user wants things done), lesson (what worked or failed), procedure (how to do a recurring task). Call report with kind=checkpoint before you finish or hand off.
Write each report as a self-contained sentence someone else could act on. Never include secrets, tokens or passwords.
In a folder that is not a project here you get only the memories that apply everywhere. If the work belongs to a project in list_projects, call select_project.`;
function zodToInputSchema2(schema) {
  const json = import_zod2.z.toJSONSchema(schema, { io: "input" });
  delete json.$schema;
  if (json.type !== "object") return { type: "object", properties: {} };
  return json;
}
var memoryTypes = [
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note"
];
var REPORT_KINDS = {
  discovery: { type: "codebase_fact", category: "discovery", confidence: 0.6 },
  decision: { type: "codebase_fact", category: "decision", confidence: 0.75 },
  correction: { type: "lesson_learned", category: "correction", confidence: 0.8 },
  preference: { type: "user_preference", category: "preference", confidence: 0.8 },
  lesson: { type: "lesson_learned", category: "lesson", confidence: 0.65 },
  procedure: { type: "task_pattern", category: "procedure", confidence: 0.65 },
  checkpoint: { type: "session_summary", category: "checkpoint", confidence: 0.55 }
};
var STANDING = /* @__PURE__ */ new Set(["correction", "safety", "cost"]);
var MAX_CORRECTIONS = 15;
var PREFERENCES_ROOM = 12e3;
var MAX_PATTERNS = 5;
var COPIES_SHOWN = 5;
var COPY_CHARS = 1e3;
var MAX_BELIEFS = 6;
var MAX_LEARNED = 8;
var getContextSchema = import_zod2.z.object({
  task: import_zod2.z.string().optional().describe("One line: what you are about to work on. Used to pull the relevant memories."),
  limit: import_zod2.z.number().int().min(1).max(20).optional().default(8)
});
var recallSchema2 = import_zod2.z.object({
  query: import_zod2.z.string().describe("What you want to know, in plain words."),
  limit: import_zod2.z.number().int().min(1).max(20).optional().default(6),
  types: import_zod2.z.array(import_zod2.z.enum(memoryTypes)).optional(),
  scope: import_zod2.z.enum(["project", "global", "all"]).optional().default("all")
});
var reportSchema = import_zod2.z.object({
  kind: import_zod2.z.enum(["discovery", "decision", "correction", "preference", "lesson", "procedure", "checkpoint"]),
  content: import_zod2.z.string().min(3).describe("A self-contained statement someone else could act on. If it applies beyond this one file, state the general rule first, then the example."),
  tags: import_zod2.z.array(import_zod2.z.string()).optional().default([]),
  ref: import_zod2.z.string().optional().describe("Where it came from: a file path, PR, issue, commit or URL."),
  supersedes: import_zod2.z.union([import_zod2.z.string(), import_zod2.z.array(import_zod2.z.string()).max(20)]).optional().describe("Id of the memory this corrects or replaces, or a list of ids when several say the old thing. Each is weakened and linked as contradicted."),
  command: import_zod2.z.string().optional().describe("For lessons/corrections about a shell command: the command substring check_action should match."),
  filePath: import_zod2.z.string().optional().describe("For lessons/corrections about a file: the path substring check_action should match."),
  severity: import_zod2.z.enum(["info", "safety", "cost"]).optional().default("info").describe("safety or cost lets check_action block the matching command."),
  scope: import_zod2.z.enum(["project", "global"]).optional().default("project").describe("global only for things true in every project (user preferences)."),
  explains: import_zod2.z.object({
    question: import_zod2.z.string().describe("The id from the question, such as q3."),
    oneOff: import_zod2.z.boolean().optional().describe("true when it was a slip or a bug in a throwaway script."),
    command: import_zod2.z.string().optional().describe("The shortest command that goes wrong."),
    has: import_zod2.z.array(import_zod2.z.string()).optional().describe("Text that must also be in it for this to happen, as it was typed."),
    without: import_zod2.z.array(import_zod2.z.string()).optional().describe("Options, text or an earlier command that prevent it."),
    here: import_zod2.z.union([import_zod2.z.boolean(), import_zod2.z.string()]).optional().describe("true if it only happens in this folder, or the folder above that it happens in."),
    fix: import_zod2.z.string().optional().describe("What to do instead, in one sentence."),
    example: import_zod2.z.string().optional().describe("A command that works.")
  }).optional().describe("Only to answer a question from RealMemory's brain. content is then the why, in one sentence.")
});
var checkActionSchema = import_zod2.z.object({
  action: import_zod2.z.string().describe("What you are about to do, in plain words."),
  tool: import_zod2.z.string().optional().default("bash").describe("bash, read, edit, write, deploy, ..."),
  command: import_zod2.z.string().optional().describe("The exact shell command, if any."),
  filePath: import_zod2.z.string().optional()
});
var selectProjectSchema = import_zod2.z.object({
  project: import_zod2.z.string().describe("Project id (prj_...), slug, or name from list_projects."),
  profile: import_zod2.z.string().optional().describe("Agent profile slug. Defaults to the project's first profile.")
});
var searchSchema2 = import_zod2.z.object({
  types: import_zod2.z.array(import_zod2.z.enum(memoryTypes)).optional(),
  tags: import_zod2.z.array(import_zod2.z.string()).optional(),
  category: import_zod2.z.string().optional(),
  scope: import_zod2.z.enum(["project", "global", "all"]).optional().default("all"),
  sortBy: import_zod2.z.enum(["weight", "created", "updated", "confidence"]).optional().default("weight"),
  limit: import_zod2.z.number().int().min(1).max(50).optional().default(20),
  offset: import_zod2.z.number().int().min(0).optional().default(0)
});
var idSchema = import_zod2.z.object({ id: import_zod2.z.string() });
var relateSchema2 = import_zod2.z.object({
  sourceId: import_zod2.z.string(),
  targetId: import_zod2.z.string(),
  type: import_zod2.z.enum(["reinforces", "contradicts", "extends", "exception_to", "derived_from"]),
  reason: import_zod2.z.string().optional()
});
var reinforceSchema = import_zod2.z.object({ id: import_zod2.z.string(), reason: import_zod2.z.string().optional() });
var archiveSchema = import_zod2.z.object({ id: import_zod2.z.string(), reason: import_zod2.z.string().describe("Why it should stop surfacing.") });
function short(m, extra = "", max = 500) {
  const text = m.content.length > max ? `${m.content.slice(0, max - 3)}...` : m.content;
  return `- [${m.id}] (${m.type}${m.scope === "global" ? ", global" : ""}${extra}) ${text.replace(/\s+/g, " ")}`;
}
function supersededBy(db, ids) {
  if (!ids.length) return /* @__PURE__ */ new Map();
  const rows = db.prepare(
    `SELECT r.target_id AS old, r.source_id AS new FROM relationships r
       JOIN memories m ON m.id = r.source_id AND m.status = 'active'
       WHERE r.type = 'contradicts' AND r.target_id IN (${ids.map(() => "?").join(", ")})
       ORDER BY r.created_at ASC`
  ).all(...ids);
  return new Map(rows.map((x) => [x.old, x.new]));
}
function ruleCodes(db, ids) {
  if (!ids.length) return /* @__PURE__ */ new Map();
  const rows = db.prepare(`SELECT memory_id, code, kind FROM knowledge WHERE status = 'active' AND memory_id IN (${ids.map(() => "?").join(", ")})`).all(...ids);
  return new Map(rows.map((x) => [x.memory_id, `${x.kind === EXPLANATION ? "knowledge" : "rule"} ${x.code}`]));
}
function recalled(db, entries, showScore = false) {
  const old = supersededBy(db, entries.map((e) => e.id));
  const rules = ruleCodes(db, entries.map((e) => e.id));
  return [...entries.filter((e) => !old.has(e.id)), ...entries.filter((e) => old.has(e.id))].map(
    (e) => short(
      { id: e.id, type: e.type, content: e.content, weight: e.weight, scope: e.scope },
      `${rules.has(e.id) ? `, ${rules.get(e.id)}` : ""}${showScore && e.score !== void 0 ? `, score ${e.score}` : ""}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}`
    )
  );
}
function linked(db, entries) {
  const old = supersededBy(db, entries.map((e) => e.id));
  return entries.map((e) => `  - linked (${e.relationship ?? "related"}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
}
function profileBlock(profile) {
  if (!profile) return ["No agent profile is set for this project. Work as a careful general-purpose engineer."];
  const lines = [`Profile: ${profile.name} (\`${profile.slug}\`)`];
  if (profile.role) lines.push(`Role: ${profile.role}`);
  if (profile.principles.length) lines.push("Principles:", ...profile.principles.map((p) => `- ${p}`));
  if (profile.preferences.length) lines.push("Working preferences:", ...profile.preferences.map((p) => `- ${p}`));
  return lines;
}
var outside = (s) => `${s.folder ? "This folder is not a project in RealMemory yet" : "No project is selected"}, so you get only what applies everywhere. To give a folder its own memory, the user can add it in the RealMemory app (Projects > Add a project). If the work belongs to a project in list_projects, call select_project.`;
function createAgentTools(root, opts = {}) {
  const db = () => root.connection();
  const requireProject = (s) => {
    if (!s.projectId) {
      throw new Error("Saving needs a project, and none is selected. Ask the user to add this folder in the RealMemory app (Projects > Add a project). If the work belongs to a project in list_projects, call select_project.");
    }
    const project = getProject(db(), s.projectId);
    if (!project) throw new Error(`Project ${s.projectId} is not known to this brain. Call list_projects.`);
    return { project, store: root.forProject(project.id), profile: getProfile(db(), project.id, s.profileSlug) };
  };
  const reading = (s) => {
    const limited = s.principal.kind === "token" && s.principal.projectId !== null;
    return s.projectId || limited ? requireProject(s) : { project: null, store: root.forNoProject(), profile: null };
  };
  const visible = (s, ref) => {
    const id2 = /^K-\d+$/i.test(ref) && getKnowledge(db(), ref.toUpperCase())?.memoryId || ref;
    const m = readAnyMemory(root, id2);
    const row = db().prepare("SELECT project_id FROM memories WHERE id = ?").get(id2);
    const mayRead = s.projectId ? row?.project_id === null || row?.project_id === s.projectId : m?.scope === "global";
    if (!m || !mayRead) throw new Error(`Memory ${id2} not found ${s.projectId ? "in this project" : "among the memories that apply everywhere"}.`);
    return m;
  };
  const witnessOf = async (s, callId) => {
    const conversation = callId ? await opts.learning?.conversationOf(s) : null;
    return { session: s.run ?? s.id, ...callId ? { call: callId } : {}, ...conversation ? { conversation } : {} };
  };
  const actor = (s) => `agent:${s.profileSlug ?? "agent"}${s.client ? `@${s.client}` : ""}`;
  const settled = async (s, by) => {
    try {
      if (by?.call && !by.conversation && opts.learning?.places(s)) return [];
      const { believed } = await settleKnowledge(root);
      return believed.length ? [`Enough separate sessions are now behind ${believed.join(", ")}, so agents get it as knowledge.`] : [];
    } catch {
      return [];
    }
  };
  return [
    {
      name: "get_context",
      description: "Start here. Returns this project's summary, your role and working preferences, the rules in force, recent decisions and checkpoints, and the memories relevant to your task.",
      inputSchema: zodToInputSchema2(getContextSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = getContextSchema.parse(args);
        const { project, store, profile } = reading(s);
        const out = project ? [`# ${project.name} (\`${project.id}\`)`] : ["# No project", outside(s)];
        if (project?.purpose) out.push(project.purpose);
        if (project) out.push("", "## You", ...profileBlock(profile));
        const listed = /* @__PURE__ */ new Set();
        const list = (part, m, extra = "", max) => {
          listed.add(m.id);
          given.show(part, [m.id]);
          out.push(short(m, extra, max));
        };
        const withoutOutdated = (ms) => {
          const old = supersededBy(db(), ms.map((m) => m.id));
          return ms.filter((m) => !old.has(m.id));
        };
        const asked = store.askedFor();
        const lessons = await store.search({ types: ["lesson_learned"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: 200 });
        const corrections = withoutOutdated(lessons.memories.filter((m) => STANDING.has(m.category ?? "") && !asked.has(m.id))).slice(0, MAX_CORRECTIONS);
        if (corrections.length) {
          out.push("", "## Corrections in force", "Earlier work was rejected or had to be fixed because of these. They apply to new work too, also where the code at hand does not show them yet. The user's own instructions win if they conflict.");
          for (const m of corrections) list("corrections", m);
        }
        const everywhere = db().prepare("SELECT 1 FROM memories WHERE id = ? AND scope = 'global'");
        const rules = beliefs(db(), project?.id ?? null).filter((k) => project || everywhere.get(k.memoryId)).slice(0, MAX_BELIEFS);
        const reachable = project ? db().prepare("SELECT id FROM memories WHERE status = 'active' AND (project_id IS NULL OR project_id = ?)").all(project.id) : db().prepare("SELECT id FROM memories WHERE status = 'active' AND scope = 'global'").all();
        const wishes = await Promise.all(reachable.filter((r) => asked.has(r.id)).map(async (r) => (await store.get(r.id, false)).memory));
        const prefs = withoutOutdated(wishes).sort((a, b) => b.weight - a.weight);
        if (prefs.length) {
          out.push("", "## What the user asked for", "In force until the user changes it. Before you ask the user something, see whether this or the project's purpose already answers it.");
          let room = PREFERENCES_ROOM;
          let left = 0;
          for (const m of prefs) {
            if (m.content.length > room) left++;
            else {
              room -= m.content.length;
              list("preferences", m, "", PREFERENCES_ROOM);
            }
          }
          if (left) out.push(`- ${left} more did not fit here. Read them with search, types ["user_preference"].`);
        }
        const found = (await store.search({ types: ["task_pattern"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_PATTERNS + 50 })).memories;
        const isRule = ruleCodes(db(), found.map((m) => m.id));
        const patterns = withoutOutdated(found.filter((m) => !isRule.has(m.id))).slice(0, MAX_PATTERNS);
        const say = (k, what) => {
          listed.add(k.memoryId);
          given.show("rules", [k.memoryId]);
          const seen = k.standing.sessions >= k.standing.needed ? `from ${k.standing.sessions} sessions` : "confirmed by the user";
          out.push(short({ id: k.memoryId, type: "task_pattern", content: ruleText(k), weight: 1, scope: k.projectId ? "project" : "global" }, `, ${what} ${k.code}, ${seen}`, 900));
        };
        const known = rules.filter((k) => k.kind === EXPLANATION);
        if (known.length) {
          out.push("", "## Knowledge", "Worked out by putting several sessions together: why things go the way they do here. If you find that one no longer holds, report a correction that supersedes it.");
          for (const k of known) say(k, "knowledge");
        }
        const older = rules.filter((k) => k.kind !== EXPLANATION);
        if (older.length || patterns.length) {
          out.push("", "## Rules and ways of working");
          for (const k of older) say(k, "rule");
          for (const m of patterns) list("ways", m);
        }
        const learned = withoutOutdated((await store.search({ category: "learned", scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_LEARNED })).memories);
        if (learned.length) {
          out.push("", "## Mistakes earlier sessions kept making", "The brain noticed these by itself. check_action knows more of them.");
          for (const m of learned) out.push(short(m, "", 320));
          given.show("mistakes", learned.map((m) => m.id));
        }
        store.markUsed([...listed]);
        const recent = await store.search({ types: ["session_summary", "codebase_fact"], scope: "project", sortBy: "created", sortOrder: "desc", limit: 12 });
        const notable = withoutOutdated(recent.memories).filter((m) => m.type === "session_summary" || m.category === "decision" || m.category === "correction").slice(0, 5);
        if (notable.length) {
          out.push("", "## Recent decisions and checkpoints");
          for (const m of notable) list("recent", m, `, ${m.createdAt.slice(0, 10)}`);
        }
        if (p.task && p.task.trim()) {
          const trace = await runRecallTrace(store, { query: p.task, scope: "all", limit: p.limit + listed.size, origin: actor(s) });
          const fresh = trace.selected.filter((e) => !listed.has(e.id)).slice(0, p.limit);
          const near = trace.related.filter((x) => !listed.has(x.id)).slice(0, 4);
          given.traceId = trace.id;
          given.show("relevant", fresh.map((e) => e.id));
          given.show("linked", near.map((e) => e.id));
          out.push("", `## Relevant to: ${p.task.trim()}`);
          if (fresh.length === 0) out.push(listed.size ? "Nothing beyond the memories above." : "Nothing stored matches this task yet.");
          out.push(...recalled(db(), fresh));
          out.push(...linked(db(), near));
        } else {
          const top = await store.search({ scope: project ? "project" : "all", sortBy: "weight", sortOrder: "desc", limit: p.limit });
          if (top.memories.length) {
            out.push("", project ? "## Most important project memories" : "## Most important memories");
            const rest = withoutOutdated(top.memories).filter((x) => !listed.has(x.id));
            for (const m of rest) out.push(short(m));
            given.show("important", rest.map((m) => m.id));
          }
        }
        if (project) {
          const total = db().prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id).c;
          out.push("", `${total} active memories in this project. Use recall for anything specific, and report what you learn.`);
        } else out.push("", `${reachable.length} active memories apply everywhere. Use recall for anything specific.`);
        return out.join("\n");
      }
    },
    {
      name: "recall",
      description: "Search this project's memory (and global memories) for anything relevant to a question. Semantic plus keyword, follows links between memories.",
      inputSchema: zodToInputSchema2(recallSchema2),
      handler: async (args, s, given = new Delivery()) => {
        const p = recallSchema2.parse(args);
        const { project, store } = reading(s);
        const trace = await runRecallTrace(store, { query: p.query, scope: p.scope, limit: p.limit, types: p.types, origin: actor(s) });
        given.traceId = trace.id;
        if (!trace.selected.length) return `No memories match "${p.query}". ${project ? "If you find the answer, report it." : outside(s)}`;
        const near = trace.related.slice(0, 5);
        given.show("relevant", trace.selected.map((e) => e.id));
        given.show("linked", near.map((e) => e.id));
        const out = recalled(db(), trace.selected, true);
        out.push(...linked(db(), near));
        if (!project) out.push("", outside(s));
        return out.join("\n");
      }
    },
    {
      name: "report",
      description: "Record what you learned so future agents know it: discovery, decision, correction (pass supersedes), preference, lesson, procedure, or checkpoint (a short summary of where the work stands before you stop). Duplicates reinforce the existing memory.",
      inputSchema: zodToInputSchema2(reportSchema),
      handler: async (args, s, given = new Delivery(), callId) => {
        const p = reportSchema.parse(args);
        if (p.explains) {
          const { question, ...explanation } = p.explains;
          return opts.learning ? opts.learning.answer(s, question, { ...explanation, why: p.content }) : "Learning from sessions is off, so there is no open question.";
        }
        const { project, store } = requireProject(s);
        const kind = REPORT_KINDS[p.kind];
        const category = p.severity !== "info" && kind.type === "lesson_learned" ? p.severity : kind.category;
        const metadata = { reportKind: p.kind, reportedBy: s.profileSlug, client: s.client, via: s.via };
        if (p.command) metadata.command = p.command;
        if (p.filePath) metadata.filePath = p.filePath;
        const ids = [p.supersedes ?? []].flat().flatMap((x) => x.match(/[\w-]+/g) ?? []);
        const superseded = [...new Map(ids.map((id2) => visible(s, id2)).map((m2) => [m2.id, m2])).values()];
        const refType = p.ref ? /^https?:/.test(p.ref) ? "url" : /^#?\d+$/.test(p.ref) ? "pr" : /^[0-9a-f]{7,40}$/.test(p.ref) ? "commit" : "file" : void 0;
        const by = await witnessOf(s, callId);
        const before2 = new Set(db().prepare("SELECT id FROM memories").all().map((x) => x.id));
        const m = await storeMemory(
          store,
          {
            content: p.content.trim().slice(0, 4e3),
            type: kind.type,
            scope: p.scope,
            category,
            tags: [.../* @__PURE__ */ new Set([...p.tags.map(String), `report:${p.kind}`])].slice(0, 20),
            confidence: kind.confidence,
            source: { project: project.id, ...by, ...p.ref ? { ref: p.ref, refType } : {} },
            metadata
          },
          `report:${p.kind}`,
          actor(s)
        );
        const lines = [`${before2.has(m.id) ? "Already known, so reinforced instead of adding" : "Recorded"} ${p.kind} as [${m.id}] (${m.type}) in ${project.name}.`];
        const old = superseded.filter((x) => x.id !== m.id);
        const askedBefore = db().prepare("SELECT 1 FROM relationships WHERE source_id = ? AND type = 'contradicts'").get(m.id) !== void 0;
        for (const x of old) {
          if (x.status !== "active") {
            lines.push(`The superseded memory [${x.id}] was already out of use.`);
            continue;
          }
          await deweightMemory(store, x.id, `superseded by ${m.id}`, actor(s));
          try {
            await relateMemories(store, m.id, x.id, "contradicts", `correction by ${actor(s)}`, actor(s));
          } catch {
          }
          lines.push(`Weakened the superseded memory [${x.id}] and linked it as contradicted.`);
        }
        if (old.length < superseded.length) {
          lines.push(
            old.length ? `[${m.id}] itself was left as it is: the new text states the same thing.` : "Nothing was corrected: the new text states the same thing as the memory it should replace. Report again and say what is different."
          );
        }
        lines.push(...await settled(s, by));
        const near = old.length && !askedBefore ? store.nearest(old.map((x) => x.id), COPIES_SHOWN, [m.id]) : [];
        if (near.length) {
          given.show("nearest", near.map((x) => x.id));
          const rules = ruleCodes(db(), near.map((x) => x.id));
          lines.push(
            "",
            "Does any of these still say the old thing? Correct it too.",
            ...near.map((x) => short(x, rules.has(x.id) ? `, ${rules.get(x.id)}` : "", COPY_CHARS)),
            "If so, call report again with the same content and its id in supersedes; several ids are fine. If one is only partly wrong, correct it on its own and repeat what is still true in it. Leave the rest as they are."
          );
        }
        if (p.command || p.filePath) lines.push("check_action will now surface this when a matching action comes up.");
        return lines.join("\n");
      }
    },
    {
      name: "check_action",
      description: "Before a risky or irreversible action, ask whether stored lessons, corrections or preferences say anything about it. Returns allow, warn or block with the memories behind it.",
      inputSchema: zodToInputSchema2(checkActionSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = checkActionSchema.parse(args);
        const { project, store } = reading(s);
        const cache = await buildReflexCache(store);
        const oldRules = supersededBy(db(), cache.rules.map((x) => x.memoryId));
        cache.rules = cache.rules.filter((x) => !oldRules.has(x.memoryId));
        const callArgs = {};
        if (p.command) callArgs.command = p.command;
        if (p.filePath) callArgs.filePath = p.filePath;
        const tool = p.tool === "edit" || p.tool === "write" ? "read" : p.tool;
        const rule = matchCall(cache, { tool, args: callArgs });
        const decision = decideAction(rule, opts.inhibition?.() ?? "block");
        const out = [];
        if (rule && decision !== "none") {
          out.push(`${decision === "block" ? "BLOCK" : "WARN"}: [${rule.memoryId}] ${rule.note}`);
          given.show("warned", [rule.memoryId]);
          if (decision === "block") out.push("Do not run this as written. Tell the user what memory blocked it; they can override.");
        }
        const noticed = await opts.learning?.check(s, { tool: p.tool, command: p.command, filePath: p.filePath }) ?? [];
        for (const w of noticed) out.push(`WARN, learned from earlier failures: ${w.text}`);
        given.show("warned", noticed.flatMap((w) => w.memoryId ?? []));
        const query = [p.action, p.command, p.filePath].filter(Boolean).join(" ");
        const related = await store.recall({ query, scope: "all", limit: 2, types: ["lesson_learned", "user_preference", "task_pattern"], withoutCategory: "learned", rankBy: "relevance", traverse: false });
        const oldRelated = supersededBy(db(), related.map((x) => x.memory.id));
        const extra = related.filter((r) => r.memory.id !== rule?.memoryId && !oldRelated.has(r.memory.id));
        if (extra.length) {
          out.push(rule || noticed.length ? "Also consider:" : "No hard rule matched. Related lessons and preferences:");
          for (const r of extra) out.push(short(r.memory));
          given.show("considered", extra.map((r) => r.memory.id));
        }
        if (!out.length) return `ALLOW: nothing stored about this action. ${project ? "If it teaches you something, report it." : outside(s)}`;
        if ((!rule || decision === "none") && !noticed.length) out.unshift("ALLOW (with notes):");
        if (!project) out.push("", outside(s));
        return out.join("\n");
      }
    },
    {
      name: "list_projects",
      description: "List the projects in this brain with their agent profiles. Use with select_project when no project is selected.",
      inputSchema: zodToInputSchema2(import_zod2.z.object({})),
      handler: async (_args, s) => {
        const limit = s.principal.kind === "token" ? s.principal.projectId : null;
        const rows = listProjects(db()).filter((p) => !limit || p.id === limit);
        if (!rows.length) return "No projects yet. The user can add one in the RealMemory app (Projects > Add a project).";
        return rows.map((p) => `- ${p.name} \`${p.id}\` (${p.kind}, ${p.memories} memories)${p.id === s.projectId ? " <- selected" : ""}
  profiles: ${p.profiles.map((f) => f.slug).join(", ") || "none"}${p.purpose ? `
  ${p.purpose.slice(0, 200)}` : ""}`).join("\n");
      }
    },
    {
      name: "select_project",
      description: "Bind this connection to a project and agent profile (needed when the connection URL did not name one).",
      inputSchema: zodToInputSchema2(selectProjectSchema),
      handler: async (args, s) => {
        const p = selectProjectSchema.parse(args);
        let project = getProject(db(), p.project);
        if (!project) project = listProjects(db()).find((x) => x.name.toLowerCase() === p.project.toLowerCase()) ?? null;
        if (!project) throw new Error(`No project matches "${p.project}". Call list_projects.`);
        if (s.principal.kind === "token" && s.principal.projectId && s.principal.projectId !== project.id) {
          throw new Error("This connection token is limited to another project.");
        }
        const profile = getProfile(db(), project.id, p.profile ?? null);
        if (p.profile && !profile) throw new Error(`Project ${project.name} has no profile "${p.profile}".`);
        s.projectId = project.id;
        s.profileSlug = profile?.slug ?? null;
        return `Selected ${project.name} (\`${project.id}\`)${profile ? ` as ${profile.name} (\`${profile.slug}\`)` : ""}. Call get_context next.`;
      }
    },
    {
      name: "search",
      description: "Filtered listing of memories (by type, tags, category, date order) when you need a deterministic list rather than relevance.",
      inputSchema: zodToInputSchema2(searchSchema2),
      handler: async (args, s, given = new Delivery()) => {
        const p = searchSchema2.parse(args);
        const { store } = reading(s);
        const r = await store.search({ ...p, types: p.types, sortOrder: "desc" });
        if (!r.memories.length) return "No memories match.";
        given.show("listed", r.memories.map((m) => m.id));
        return [`${r.total} match; showing ${r.memories.length} from ${r.offset}.`, ...r.memories.map((m) => short(m, `, w ${m.weight.toFixed(2)}`))].join("\n");
      }
    },
    {
      name: "get_memory",
      description: "Read one memory in full by id, with its links.",
      inputSchema: zodToInputSchema2(idSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = idSchema.parse(args);
        reading(s);
        const full = await root.get(visible(s, p.id).id, true);
        given.show("opened", [full.memory.id]);
        return JSON.stringify(full, (key, value) => key === "embedding" ? void 0 : value, 2);
      }
    },
    {
      name: "relate",
      description: "Link two memories: reinforces, contradicts, extends, exception_to, derived_from.",
      inputSchema: zodToInputSchema2(relateSchema2),
      handler: async (args, s) => {
        const p = relateSchema2.parse(args);
        const { store } = requireProject(s);
        const source = visible(s, p.sourceId).id;
        const target = visible(s, p.targetId).id;
        await relateMemories(store, source, target, p.type, p.reason ?? `linked by ${actor(s)}`, actor(s));
        return [`Linked [${source}] ${p.type} [${target}].`, ...await settled(s)].join("\n");
      }
    },
    {
      name: "reinforce",
      description: "Confirm a memory proved right again (raises its weight). Use instead of reporting the same thing twice.",
      inputSchema: zodToInputSchema2(reinforceSchema),
      handler: async (args, s, _given, callId) => {
        const p = reinforceSchema.parse(args);
        const { store } = requireProject(s);
        const by = await witnessOf(s, callId);
        const m = await reinforceMemory(store, visible(s, p.id).id, p.reason ?? `confirmed by ${actor(s)}`, actor(s), by);
        return [`Reinforced [${m.id}]; weight is now ${m.weight.toFixed(2)}.`, ...await settled(s, by)].join("\n");
      }
    },
    {
      name: "archive",
      description: "Stop a memory from surfacing because it is wrong or obsolete (reversible in the app). Prefer report kind=correction with supersedes when there is a replacement.",
      inputSchema: zodToInputSchema2(archiveSchema),
      handler: async (args, s) => {
        const p = archiveSchema.parse(args);
        const { store } = requireProject(s);
        const { id: id2 } = visible(s, p.id);
        archiveMemory(store, id2, p.reason, actor(s));
        return [`Archived [${id2}]. It can be restored in the RealMemory app.`, ...await settled(s)].join("\n");
      }
    }
  ];
}

// src/service/mcp-http.ts
init_projects();

// src/service/agents.ts
var UNNAMED = "unnamed";
function agentKey(client) {
  return (client ?? "").replace(/\s+v?\d[\w.-]*$/, "").trim().toLowerCase() || UNNAMED;
}
function listAgents(db, open2, unplugged) {
  const by = /* @__PURE__ */ new Map();
  const of = (key) => {
    let a = by.get(key);
    if (!a) by.set(key, a = { key, open: open2.get(key) ?? 0, sessions: 0, starts: [], calls: 0, firstSeen: null, lastSeen: null, lastTool: null, projectIds: [], remote: false, unplugged: unplugged.includes(key) });
    return a;
  };
  const rows = db.prepare("SELECT client, project_id, via, started_at, last_seen_at, calls, last_tool FROM agent_sessions ORDER BY last_seen_at DESC").all();
  for (const r of rows) {
    const a = of(agentKey(r.client));
    a.sessions++;
    a.starts.push(Math.floor(Date.parse(r.started_at) / 1e3));
    a.calls += r.calls;
    a.lastSeen ??= r.last_seen_at;
    a.lastTool ??= r.last_tool;
    if (!a.firstSeen || r.started_at < a.firstSeen) a.firstSeen = r.started_at;
    if (r.project_id && !a.projectIds.includes(r.project_id)) a.projectIds.push(r.project_id);
    if (r.via === "remote") a.remote = true;
  }
  for (const key of unplugged) of(key);
  return [...by.values()];
}
var UNPLUGGED_ANSWER = "RealMemory is unplugged for this agent: the user disconnected it in the RealMemory app. Nothing was read and nothing was saved. Carry on without memory. Try again when the next task starts, or when the user says it is plugged back in.";

// src/service/mcp-http.ts
var MAX_MCP_BODY = 1024 * 1024;
function sendJson2(res, status, body, extra = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store", ...extra });
  res.end(json);
}
function rpcError(res, status, message) {
  sendJson2(res, status, { jsonrpc: "2.0", error: { code: -32e3, message }, id: null }, status === 401 ? { "WWW-Authenticate": 'Bearer realm="realmemory"' } : {});
}
function readJson(req) {
  return new Promise((resolve7, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_MCP_BODY) {
        reject(new Error("Body too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve7(text ? JSON.parse(text) : void 0);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on("error", reject);
  });
}
var LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
var McpHttpService = class {
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.tools = createAgentTools(root, opts);
  }
  root;
  opts;
  sessions = /* @__PURE__ */ new Map();
  tools;
  /** Number of open MCP sessions. */
  get openSessions() {
    return this.sessions.size;
  }
  /** How many sessions each agent has open now, by `agentKey`. */
  openByAgent() {
    const out = /* @__PURE__ */ new Map();
    for (const { session } of this.sessions.values()) {
      const key = agentKey(session.client);
      out.set(key, (out.get(key) ?? 0) + 1);
    }
    return out;
  }
  /** True when the path is one this service answers. */
  static matches(pathname) {
    return pathname === "/mcp" || pathname.startsWith("/mcp/");
  }
  /**
   * Handle an MCP request. `via` says which listener it came in on: on the
   * local listener only loopback Host names are accepted and the local token
   * works; on the remote listener only connection tokens work.
   */
  async handle(req, res, via) {
    const url = new URL(req.url ?? "/mcp", "http://127.0.0.1");
    if (via === "local") {
      if (!LOOPBACK_HOST.test(req.headers.host ?? "")) return rpcError(res, 421, "Host not allowed on the local listener.");
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return rpcError(res, 403, "Browser origins may not use MCP.");
    } else if (req.headers.origin) {
      return rpcError(res, 403, "Browser origins may not use MCP.");
    }
    const db = this.root.connection();
    const principal = verifyBearer(db, req.headers.authorization, via === "local");
    if (!principal) return rpcError(res, 401, "Missing, wrong or revoked token. Create a connection in the RealMemory app (Connect).");
    let body;
    if (req.method === "POST") {
      try {
        body = await readJson(req);
      } catch (e) {
        return rpcError(res, 400, e instanceof Error ? e.message : "Bad JSON.");
      }
    }
    const sid = req.headers["mcp-session-id"];
    if (typeof sid === "string" && sid) {
      const live = this.sessions.get(sid);
      if (!live) return rpcError(res, 404, "Session not found. Reconnect.");
      if (!samePrincipal(live.session.principal, principal)) return rpcError(res, 403, "This session belongs to another token.");
      db.prepare("UPDATE agent_sessions SET last_seen_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), sid);
      await live.transport.handleRequest(req, res, body);
      return;
    }
    if (req.method !== "POST" || !(0, import_types2.isInitializeRequest)(body)) {
      return rpcError(res, 400, "No session. Start with an initialize request.");
    }
    const pathProject = decodeURIComponent(url.pathname.slice("/mcp".length).replace(/^\/+/, "").split("/")[0] ?? "");
    const wanted = pathProject || url.searchParams.get("project") || (principal.kind === "token" ? principal.projectId : null) || null;
    let projectId = null;
    const path = via === "local" ? url.searchParams.get("path") : null;
    if (!wanted) {
      const remote = url.searchParams.get("remote");
      const hit = remote && getProject(db, `git:${remote}`) || path && getProject(db, `path:${path}`) || null;
      if (hit) projectId = hit.id;
    }
    if (wanted) {
      const project = getProject(db, wanted);
      if (!project) return rpcError(res, 404, `Unknown project "${wanted}".`);
      projectId = project.id;
    }
    if (principal.kind === "token" && principal.projectId && projectId && projectId !== principal.projectId) {
      return rpcError(res, 403, "This connection token is limited to another project.");
    }
    const profileWanted = url.searchParams.get("profile") || (principal.kind === "token" ? principal.profileSlug : null);
    const profile = projectId ? getProfile(db, projectId, profileWanted) : null;
    if (projectId && profileWanted && !profile) return rpcError(res, 404, `Unknown agent profile "${profileWanted}".`);
    const run2 = url.searchParams.get("run");
    const session = {
      id: "",
      run: run2 && /^[\w-]{8,64}$/.test(run2) ? run2 : null,
      via,
      principal,
      projectId,
      profileSlug: profile?.slug ?? null,
      client: null,
      folder: path
    };
    const server = this.buildServer(session);
    const transport = new import_streamableHttp2.StreamableHTTPServerTransport({
      sessionIdGenerator: () => (0, import_node_crypto9.randomUUID)(),
      onsessioninitialized: (id2) => {
        session.id = id2;
        this.sessions.set(id2, { session, transport, server });
        const t = (/* @__PURE__ */ new Date()).toISOString();
        db.prepare(
          "INSERT OR REPLACE INTO agent_sessions (id, project_id, profile_slug, client, token_id, via, started_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(id2, session.projectId, session.profileSlug, null, principal.kind === "token" ? principal.tokenId : null, via, t, t);
      }
    });
    transport.onclose = () => {
      if (session.id && this.sessions.delete(session.id)) {
        db.prepare("UPDATE agent_sessions SET ended_at = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), session.id);
      }
    };
    server.oninitialized = () => {
      const info = server.getClientVersion();
      session.client = info ? `${info.name}${info.version ? ` ${info.version}` : ""}`.slice(0, 80) : null;
      if (session.id) db.prepare("UPDATE agent_sessions SET client = ? WHERE id = ?").run(session.client, session.id);
    };
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }
  buildServer(session) {
    const server = new import_server3.Server({ name: "realmemory", version: VERSION }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
    server.setRequestHandler(import_types2.ListToolsRequestSchema, async () => ({
      tools: this.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))
    }));
    server.setRequestHandler(import_types2.CallToolRequestSchema, async (request2) => {
      const tool = this.tools.find((t) => t.name === request2.params.name);
      if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${request2.params.name}` }], isError: true };
      if (this.opts.unplugged?.().includes(agentKey(session.client))) return { content: [{ type: "text", text: UNPLUGGED_ANSWER }], isError: true };
      try {
        const input = request2.params.arguments ?? {};
        const callId = callIdOf(request2.params._meta);
        const given = new Delivery();
        const answer = await tool.handler(input, session, given, callId);
        if (DELIVERING_TOOLS.has(tool.name) || Object.keys(given.memories).length > 0) {
          try {
            recordDelivery(this.root.connection(), tool.name, session, callId, given);
          } catch {
          }
        }
        const question = await this.opts.learning?.question(session, tool.name, callId).catch(() => null);
        const text = question ? `${answer}

${question}` : answer;
        if (session.id) {
          const now4 = (/* @__PURE__ */ new Date()).toISOString();
          this.root.connection().prepare(
            "UPDATE agent_sessions SET calls = calls + 1, last_seen_at = ?, first_call_at = COALESCE(first_call_at, ?), last_tool = ?, project_id = ?, profile_slug = ? WHERE id = ?"
          ).run(now4, now4, tool.name, session.projectId, session.profileSlug, session.id);
        }
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
    return server;
  }
  /** Close every open session (service shutdown). */
  async closeAll() {
    for (const live of [...this.sessions.values()]) {
      try {
        await live.transport.close();
      } catch {
      }
    }
    this.sessions.clear();
  }
};
function callIdOf(meta) {
  const id2 = meta?.["claudecode/toolUseId"];
  return typeof id2 === "string" ? id2 : null;
}
function samePrincipal(a, b) {
  if (a.kind !== b.kind) return false;
  return a.kind === "local" || b.kind === "token" && a.tokenId === b.tokenId;
}

// src/service/learning.ts
var import_node_fs14 = require("fs");
var import_node_path13 = require("path");

// src/learning/errors.ts
var SHELL = /^(?:\(eval\)|\/?(?:[\w./-]*\/)?(?:zsh|bash|sh|dash)|zsh)(?::\s*(?:line )?\d+)?:\s*(?:\d+:\s*)?(?:line \d+:\s*)?(.+)$/;
var BUILTIN = /^(source|\.|cd|export|read|eval|trap|unset|declare): /;
var EXCEPTION = /^(?:\w+\.)*(\w*(?:Error|Exception|Interrupt|Warning|Exit|NotFound|Timeout))(?: \[(\w+)\])?: (.+)$/;
var FATAL = /^(?:\[?(?:error|fatal|err!?|failed|failure|panic)\]?:|npm (?:ERR!|error)|error(?:\[[\w-]+\]| TS\d+)?:|E: |GraphQL: |HTTP \d{3}\b|✘ \[ERROR\]|X )\s*(.+)$/i;
var SHOUTED = /^(?:ERROR|FATAL)[: ]\s*(.{6,})$/;
var ASSERTION = /^(?:AssertionError|expect\w*\b|FAIL\b|✖|×)/;
var SAYS_SO = /^(?:unknown (?:json field|flag|option|command|argument|subcommand|shorthand flag)|unrecognized (?:argument|option)|invalid (?:argument|option|value|flag|choice)|no such (?:file|command|option|tool|container|service)|command not found|could not |cannot |can't |unable to |failed to |permission denied|access denied|file does not exist|string to replace not found|file has not been read|not a git repository|you must |missing (?:required|script)|expected an? \w+ but got|required (?:flag|option|argument)|connection (?:refused|timed out)|[\w.]{3,40}: (?:timeout \d+|net::err_)|enoent\b|eacces\b|eaddrinuse\b|(?:output|input) does not match|the following (?:arguments|required))/i;
var JSON_ERROR = /^\{.{0,120}"(?:error|errors|_tag|code|status)".*?"message"\s*:\s*"((?:[^"\\]|\\.){6,300})"/;
var COMPLAINT = /no such|not found|cannot|can't|could not|couldn't|unable|invalid|unknown|unrecognized|illegal|denied|not permitted|refused|failed|failure|error|usage|used in|must |missing|required|unexpected|syntax|not a |not in |does ?n[o']t|did not|is not|already|too (?:many|few|long|large)|out of|timed? ?out|unsupported|expected|bad |fatal|attempt to|is a directory|no \w+ found|\(HTTP [45]\d\d\)|no matches|ambiguous|conflict|exceed/i;
var CHECKERS = /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|lint|typecheck|type-check|check|build|verify|ci:)|(?:npx |bunx |pnpm exec )?(?:vitest|jest|mocha|playwright test|tsc|eslint|biome|prettier|pytest|ruff|mypy|vite build|next (?:build|lint))\b|node --test|cargo (?:test|check|clippy|build)|go (?:test|vet|build)|make\b|pytest|terraform (?:plan|validate))/;
var SETUP = /cannot find (?:module|package)|no module named|err_module_not_found|command not found|not found: |unknown (?:option|flag|argument|command)|no such file|enoent|eacces|permission denied|eaddrinuse|address already in use|not installed|missing script|invalid name|could not determine executable|no test files|dubious ownership|out of memory|enospc|no space left/i;
var LOOKERS = new Set("ls cat head tail wc grep egrep rg sed awk stat file du find diff cmp less more jq tree readlink realpath md5sum sha256sum nl".split(" "));
var NOT_THERE = /no such file|cannot (?:access|open|find)|does not exist|not found|enoent|no module named|unknown revision|not a valid/i;
var CODE_BUG = /^(?:Key|Type|Attribute|Index|Name|Value|Reference|Syntax|Range|ZeroDivision|UnboundLocal|Indentation|JSONDecode|Unicode\w*|Assertion)Error\b/;
var isNotThere = (cause) => NOT_THERE.test(cause);
function kindOf(text, program) {
  if (program && LOOKERS.has(program) && NOT_THERE.test(text)) return "look";
  return CODE_BUG.test(text) ? "code" : "tool";
}
var KILLED = /* @__PURE__ */ new Set([124, 129, 130, 137, 143, 144]);
function maskCause(line, command) {
  let subject = null;
  const keep2 = (s2) => {
    const t = s2.trim().replace(/[:,]+$/, "");
    if (!subject && t && t.length <= 60 && !/^[\d\s.:]+$/.test(t)) subject = t;
  };
  let s = line.replace(/\u001b\[[0-9;]*m/g, "").replace(/^([\w.+@-]{2,40}): ((?:command )?not found)$/i, "command not found: $1").replace(/https?:\/\/[^\s"')]+/g, "<url>").replace(/\[(?:secret|id|ip|email|query)\]/g, "<x>").replace(/'([^']{1,200})'|"([^"]{1,200})"|`([^`]{1,200})`|\u201c([^\u201d]{1,200})\u201d|\u2018([^\u2019]{1,200})\u2019/g, (_m, a, b, c, d, e) => {
    keep2(a ?? b ?? c ?? d ?? e);
    return "<x>";
  }).replace(/(?:~|\.{1,2})?(?:\/[\w.@~+\-[\]()%:]+)+\/?/g, (m) => {
    if (m.length > 1) keep2(m.replace(/:\d+(?::\d+)?$/, ""));
    return "<path>";
  }).replace(/\b[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|json|py|sh|md|sql|ya?ml|toml|css|html|log|txt|png|jsonl|lock)\b(?::\d+)*/g, (m) => {
    keep2(m);
    return "<file>";
  }).replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, "<hash>").replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const tail2 = /^(.*?(?:not found|no such file or directory|unknown \w+(?: \w+)?|no matches found|unrecognized \w+|invalid \w+))(?::| -*)\s*([^<].{0,80})$/i.exec(s);
  if (tail2 && command.includes(tail2[2].replace(/[.,]$/, "").split(" ")[0])) {
    keep2(tail2[2]);
    s = `${tail2[1]}: <${tail2[2].trim().includes(" ") ? "words" : "word"}>`;
  }
  return { cause: s.slice(0, 160), subject };
}
var isCode = (line) => /[,;{([]$/.test(line);
var plain = (line) => line.replace(/^<tool_use_error>/, "").replace(/<\/tool_use_error>$/, "").replace(/^Error: (?=<|\w+Error\b)/, "");
var isProgram = (name, programs) => programs.has(name) || programs.has(name.replace(/(?:-\w*\d[\w.]*|[\d.]+)$/, ""));
var NAMED = /^([\w.+-]{2,30}): (?:error: |fatal: )?(.+)$/;
function mayComplain(line) {
  const text = plain(line.replace(/\u001b\[[0-9;]*m/g, "").trim());
  if (text.length < 6 || text.length > 600 || isCode(text)) return false;
  const shell = SHELL.exec(text);
  if (shell && COMPLAINT.test(shell[1])) return true;
  if (EXCEPTION.test(text) || FATAL.test(text) || SHOUTED.test(text) || SAYS_SO.test(text) || JSON_ERROR.test(text)) return true;
  const named = NAMED.exec(text);
  return Boolean(named && COMPLAINT.test(named[2]));
}
function mayAdvise(line) {
  return line.length <= 300 && ADVICE.test(line.trim());
}
function errorLines(output, command, programs, failedTool = false) {
  const found = [];
  const seen = /* @__PURE__ */ new Set();
  const all = output.split("\n").map((l) => l.replace(/\u001b\[[0-9;]*m/g, "").trim());
  let at = 0;
  const add = (text, program) => {
    const { cause, subject } = maskCause(text, command);
    if (cause.length < 6 || seen.has(cause) || found.length >= 8) return;
    seen.add(cause);
    found.push({ text: text.slice(0, 240), cause, program, subject, advice: findAdvice(all, at, command), kind: kindOf(text, program) });
  };
  for (at = 0; at < all.length; at++) {
    const line = all[at];
    if (line.length < 6 || line.length > 600 || isCode(line)) continue;
    const text = plain(line);
    const shell = SHELL.exec(text);
    if (shell && COMPLAINT.test(shell[1])) {
      const own = BUILTIN.exec(shell[1])?.[1].replace(/^\.$/, "source");
      add(shell[1], own && programs.has(own) ? own : "shell");
      continue;
    }
    const exception = EXCEPTION.exec(text);
    if (exception && !/Warning$/.test(exception[1])) {
      add(`${exception[1]}: ${exception[3]}`, null);
      continue;
    }
    const named = NAMED.exec(text);
    if (named && isProgram(named[1], programs) && COMPLAINT.test(named[2])) {
      add(`${named[1]}: ${named[2]}`, named[1]);
      continue;
    }
    const fatal = FATAL.exec(text);
    if (fatal && fatal[1].length > 5 || SHOUTED.test(text)) {
      add(text, null);
      continue;
    }
    const json = JSON_ERROR.exec(text);
    if (json) add(json[1], null);
    else if (SAYS_SO.test(text)) add(text, null);
  }
  if (!found.length && failedTool) {
    at = all.findIndex((l) => l.length >= 6);
    if (at >= 0) add(plain(all[at]).slice(0, 300), null);
  }
  return found;
}
var ADVICE = /^(?:to (?:add|fix|allow|resolve|use|install|run)\b.{5,}|(?:please )?(?:use|try|run|install|add|set|pass|specify) (?![-(=]).{8,}|did you mean\b.{4,}|(?:hint|next step): .{8,}|.*\bis not available\b.{0,30}[\u2014-].{8,}|.*\b(?:try|run|use|replaced by) [`'"].{4,})/i;
function findAdvice(lines, from, command) {
  for (let i = from; i < Math.min(lines.length, from + 5); i++) {
    const l = lines[i].replace(/^<tool_use_error>|<\/tool_use_error>$/g, "").replace(/^Error: /, "");
    if (l.length > 300 || !ADVICE.test(l) || command.includes(l)) continue;
    const next = l.endsWith(":") ? lines.slice(i + 1, i + 3).find((x) => x.length > 0) : void 0;
    if (l.endsWith(":") && (!next || mayComplain(next))) continue;
    const text = (next ? `${l} ${next}` : l).replace(/(?:~|\.{1,2})?(?:\/[\w.@~+-]+){2,}\/?/g, "<path>").replace(/https?:\/\/\S+/g, "<url>");
    return text.slice(0, 220);
  }
  return null;
}
function checkerRan(steps) {
  return steps.some((s) => CHECKERS.test([s.program, ...s.args.filter((a) => !a.startsWith("-")).slice(0, 2)].join(" ")) || s.program === "node" && s.args.includes("--test"));
}
function judge(action, steps, lines) {
  if (action.report === "blocked" || action.report === "declined") return "refused";
  const crashed = /^Traceback \(most recent call last\)/m.test(action.output) && steps.some((s) => /^python/.test(s.program) && !s.args.includes("pytest"));
  const found = lines.length > 0 && (lines.every((l) => ASSERTION.test(l.text)) || checkerRan(steps) && !crashed && !lines.some((l) => SETUP.test(l.text)));
  if (action.report === "ok") {
    if (action.hiddenFailure) return lines.length ? "mistake" : "unsure";
    return lines.every((l) => l.kind === "look") ? "worked" : found ? "finding" : "unsure";
  }
  if (action.benign) return "noise";
  if (action.exitCode && KILLED.has(action.exitCode)) return "noise";
  if (action.command === void 0) return "mistake";
  if (lines.every((l) => l.kind === "look")) return checkerRan(steps) ? "finding" : "noise";
  if (found) return "finding";
  return "mistake";
}

// src/learning/experience.ts
var DAY = 864e5;
var Experience = class {
  /** How fast old experience counts for less. */
  constructor(halfLifeDays = 7) {
    this.halfLifeDays = halfLifeDays;
  }
  halfLifeDays;
  actions = [];
  names = [];
  ids = /* @__PURE__ */ new Map();
  stepAction = [];
  stepFacts = [];
  /** The same without free words, which only matter when an error names one. */
  stepTraits = [];
  stepText = [];
  byFact = [];
  byCause = /* @__PURE__ */ new Map();
  bySession = /* @__PURE__ */ new Map();
  byThread = /* @__PURE__ */ new Map();
  /** Steps of actions that worked, by conversation and kind of step. */
  worked = /* @__PURE__ */ new Map();
  rates = /* @__PURE__ */ new Map();
  all = { n: 0, bad: 0 };
  factId(name) {
    return this.ids.get(name);
  }
  factName(id2) {
    return this.names[id2];
  }
  /** The id of a fact, also when no step has had it yet. */
  intern(name) {
    let id2 = this.ids.get(name);
    if (id2 === void 0) {
      id2 = this.names.length;
      this.ids.set(name, id2);
      this.names.push(name);
      this.byFact.push([]);
    }
    return id2;
  }
  /** Remember an action. Returns its index. */
  add(action, steps) {
    const index = this.actions.length;
    const firstStep = this.stepAction.length;
    for (const s of steps) {
      const facts = new Int32Array(s.facts.size);
      let k = 0;
      for (const f of s.facts) facts[k++] = this.intern(f);
      facts.sort();
      const step = this.stepAction.length;
      this.stepAction.push(index);
      this.stepFacts.push(facts);
      this.stepText.push(s.text);
      this.stepTraits.push(facts.filter((f) => !this.names[f].startsWith("word:")));
      for (const f of facts) this.byFact[f].push(step);
      const bad = action.verdict === "mistake" ? 1 : 0;
      this.all.n++;
      this.all.bad += bad;
      for (const run2 of s.runs) {
        const r = this.rates.get(run2) ?? { n: 0, bad: 0 };
        r.n++;
        r.bad += bad;
        this.rates.set(run2, r);
      }
    }
    this.actions.push({ ...action, firstStep, lastStep: this.stepAction.length });
    if (action.verdict !== "mistake" && action.verdict !== "refused" && action.causes.length === 0) {
      const own = this.worked.get(action.thread) ?? this.worked.set(action.thread, /* @__PURE__ */ new Map()).get(action.thread);
      for (let i = 0; i < steps.length; i++) {
        for (const run2 of steps[i].runs) {
          const id2 = this.ids.get(run2);
          (own.get(id2) ?? own.set(id2, []).get(id2)).push(firstStep + i);
        }
      }
    }
    for (const c of action.causes) this.causeList(c).push(index);
    (this.bySession.get(action.session) ?? this.bySession.set(action.session, []).get(action.session)).push(index);
    (this.byThread.get(action.thread) ?? this.byThread.set(action.thread, []).get(action.thread)).push(index);
    return index;
  }
  causeList(cause) {
    return this.byCause.get(cause) ?? this.byCause.set(cause, []).get(cause);
  }
  withCause(cause) {
    return this.byCause.get(cause) ?? [];
  }
  inSession(session) {
    return this.bySession.get(session) ?? [];
  }
  inThread(thread) {
    return this.byThread.get(thread) ?? [];
  }
  /** What the same conversation did after an action. */
  after(action) {
    const all = this.inThread(this.actions[action].thread);
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (all[mid] <= action) lo = mid + 1;
      else hi = mid;
    }
    return all.slice(lo, lo + 60);
  }
  /** Steps of this kind that worked in a conversation. */
  workedIn(thread, run2) {
    return this.worked.get(thread)?.get(run2) ?? [];
  }
  stepsWith(fact) {
    return this.byFact[fact] ?? [];
  }
  /** Share of recent actions with a step like this. */
  actionShare(fact) {
    const seen = /* @__PURE__ */ new Set();
    const steps = this.stepsWith(fact);
    const from = Math.max(0, this.actions.length - 8e3);
    for (let i = steps.length - 1; i >= 0 && this.stepAction[steps[i]] >= from; i--) seen.add(this.stepAction[steps[i]]);
    return seen.size / Math.max(1, this.actions.length - from);
  }
  /** Share of sessions that ever did this. */
  sessionShare(fact) {
    const seen = /* @__PURE__ */ new Set();
    for (const s of this.stepsWith(fact)) seen.add(this.actions[this.stepAction[s]].session);
    return seen.size / Math.max(1, this.bySession.size);
  }
  actionOf(step) {
    return this.stepAction[step];
  }
  factsOf(step) {
    return this.stepFacts[step];
  }
  /** What a step was given, masked by the sense and cut short. */
  textOf(step) {
    return this.stepText[step];
  }
  /** Facts of a step other than its free words. */
  traitsOf(step) {
    return this.stepTraits[step];
  }
  /** Its errors were thrown away, so nobody can say whether it worked. */
  isMuted(step) {
    const muted = this.factId("shape:hidden error output");
    return muted !== void 0 && this.has(step, muted);
  }
  has(step, fact) {
    const f = this.stepFacts[step];
    let lo = 0;
    let hi = f.length - 1;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      if (f[mid] === fact) return true;
      if (f[mid] < fact) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }
  /** How much an action still counts at `now`. */
  weight(action, now4) {
    return 0.5 ** (Math.max(0, now4 - this.actions[action].at) / DAY / this.halfLifeDays);
  }
  /**
   * How likely this action is to fail, from how often its kinds of step really
   * did. A new kind of step starts from the average of everything seen.
   */
  expectedFailure(steps) {
    const base = (this.all.bad + 0.2) / (this.all.n + 10);
    let worst = steps.length ? 0 : base;
    for (const s of steps) {
      let rate = base;
      for (const run2 of s.runs) {
        const r = this.rates.get(run2);
        if (r) rate = (r.bad + rate * 10) / (r.n + 10);
      }
      worst = Math.max(worst, rate);
    }
    return worst;
  }
  /** 0 when the outcome was fully expected, near 1 when nobody saw it coming. */
  surprise(steps, verdict) {
    const p = this.expectedFailure(steps);
    return verdict === "mistake" ? 1 - p : p;
  }
};

// src/learning/shell.ts
var WRAPPERS = {
  sudo: 0,
  env: 0,
  nohup: 0,
  time: 0,
  command: 0,
  exec: 0,
  xargs: 0,
  nice: 0,
  stdbuf: 0,
  builtin: 0,
  setsid: 0,
  timeout: 1
};
var KEYWORDS = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "esac", "in"]);
var MAX_STEPS = 60;
function tokenize2(src) {
  const tokens = [];
  let nested = [];
  const pending = [];
  let i = 0;
  let cur = "";
  let started = false;
  let quoted2 = false;
  let glob = false;
  const push = () => {
    if (started) tokens.push({ text: cur, kind: "word", quoted: quoted2, glob, ...nested.length ? { nested } : {} });
    nested = [];
    cur = "";
    started = quoted2 = glob = false;
  };
  const substitution = (from) => {
    let depth = 1;
    let j3 = from;
    let q2 = "";
    for (; j3 < src.length && depth > 0; j3++) {
      const c = src[j3];
      if (q2) {
        if (c === "\\" && q2 === '"') j3++;
        else if (c === q2) q2 = "";
      } else if (c === "'" || c === '"') q2 = c;
      else if (c === "\\") j3++;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    nested.push(src.slice(from, j3 - 1));
    return j3;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") {
      push();
      i++;
      for (const h of pending.splice(0)) {
        const rest = src.slice(i);
        const end = new RegExp(`^[\\t ]*${h.delimiter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\t ]*$`, "m").exec(rest);
        h.token.heredoc = end ? rest.slice(0, end.index) : rest;
        i += end ? end.index + end[0].length : rest.length;
        if (src[i] === "\n") i++;
      }
      tokens.push({ text: ";", kind: "op", quoted: false, glob: false });
      continue;
    }
    if (c === " " || c === "	" || c === "\r") {
      push();
      i++;
      continue;
    }
    if (c === "#" && !started) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\\") {
      if (src[i + 1] === "\n") i += 2;
      else {
        cur += src[i + 1] ?? "";
        started = true;
        i += 2;
      }
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end === -1 ? src.length : end;
      cur += src.slice(i + 1, stop);
      started = quoted2 = true;
      i = stop + 1;
      continue;
    }
    if (c === '"') {
      started = quoted2 = true;
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length) {
          cur += src[i + 1];
          i += 2;
        } else if (src[i] === "$" && src[i + 1] === "(" && src[i + 2] !== "(") {
          i = substitution(i + 2);
          cur += "$()";
        } else cur += src[i++];
      }
      i++;
      continue;
    }
    if (c === "$" && src[i + 1] === "(") {
      if (src[i + 2] === "(") {
        const end = src.indexOf("))", i);
        i = end === -1 ? src.length : end + 2;
        cur += "0";
      } else {
        i = substitution(i + 2);
        cur += "$()";
      }
      started = true;
      continue;
    }
    if (c === "`") {
      const end = src.indexOf("`", i + 1);
      const stop = end === -1 ? src.length : end;
      nested.push(src.slice(i + 1, stop));
      cur += "$()";
      started = true;
      i = stop + 1;
      continue;
    }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      push();
      const m = /^<<-?\s*(?:'([^']+)'|"([^"]+)"|\\?([\w.-]+))/.exec(src.slice(i));
      if (m) {
        const token = [...tokens].reverse().find((t) => t.kind === "word") ?? tokens[tokens.length - 1];
        if (token) pending.push({ delimiter: m[1] ?? m[2] ?? m[3], token });
        i += m[0].length;
        continue;
      }
    }
    if (c === ">" || c === "<") {
      if (/^\d$/.test(cur) && !quoted2) {
        cur = "";
        started = false;
      }
      push();
      const last = tokens[tokens.length - 1];
      if (last?.kind === "word" && /^(?:>>?\s*\/dev\/null|>&-)/.test(src.slice(i)) && (src[i - 1] === "2" || src[i - 1] === "&" || /^>\s*\/dev\/null\s+2>&1/.test(src.slice(i)))) last.silenced = true;
      const m = /^(?:<<<|[<>]&\d|[<>]&-|[<>]+[|&]?)\s*/.exec(src.slice(i));
      i += m[0].length;
      if (!/&(\d|-)\s*$/.test(m[0])) {
        const t = /^(?:"(?:\\.|[^"])*"|'[^']*'|[^\s;|&()<>])+/.exec(src.slice(i));
        if (t) {
          i += t[0].length;
          if (last?.kind === "word" && m[0].startsWith(">")) last.target ??= t[0].replace(/^["']|["']$/g, "");
        }
      }
      continue;
    }
    if (c === "&" && src[i + 1] === ">") {
      push();
      i += 1;
      continue;
    }
    if (c === ";" || c === "|" || c === "&" || c === "(" || c === ")") {
      push();
      const two = src.slice(i, i + 2);
      const op = two === "&&" || two === "||" || two === ";;" || two === "|&" ? two : c;
      tokens.push({ text: op, kind: "op", quoted: false, glob: false });
      i += op.length;
      continue;
    }
    if (c === "*" || c === "?" || c === "[" && started) glob = true;
    cur += c;
    started = true;
    i++;
  }
  push();
  return tokens;
}
function joinPath(base, path, home = null) {
  let p = path;
  if (p === "~" || p.startsWith("~/")) p = (home ?? "~") + p.slice(1);
  if (!p.startsWith("/") && !p.startsWith("~")) {
    if (!base) return null;
    p = `${base}/${p}`;
  }
  const out = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && out.length) out.pop();
    else out.push(part);
  }
  return (p.startsWith("~") ? "" : "/") + out.join("/");
}
function expand(text, vars, folder) {
  let ok = true;
  const out = text.replace(/\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)|\$\(\)/g, (m, a, fallback, b) => {
    const name = a ?? b;
    if (name === "PWD" && folder) return folder;
    if (name === "HOME") return "~";
    const v = name ? vars.get(name) ?? fallback : void 0;
    if (v === void 0 || v.includes("$")) {
      ok = false;
      return m;
    }
    return v;
  });
  return ok ? out : null;
}
function braces(t) {
  const m = t.quoted ? null : /^([^{}]*)\{([^{}$]*,[^{}$]*)\}([^{}]*)$/.exec(t.text);
  return m ? m[2].split(",").slice(0, 12).map((x) => ({ ...t, text: m[1] + x + m[3] })) : [t];
}
function shellSteps(command, folder, home = null) {
  const steps = [];
  const shorthand = new Set([...command.matchAll(/\$\{?(\w+)/g)].map((m) => m[1]));
  const written = /* @__PURE__ */ new Map();
  const inner = (s) => ({ vars: new Map(s.vars), exported: [...s.exported], functions: new Map(s.functions) });
  const walk2 = (tokens, start, scope, depth) => {
    if (depth > 4) return start;
    const { vars, exported, functions } = scope;
    let at = start;
    const saved = [];
    let words3 = [];
    const flush = () => {
      const w = words3;
      words3 = [];
      if (steps.length >= MAX_STEPS) return;
      for (const t of w) for (const n of t.nested ?? []) walk2(tokenize2(n), at, inner(scope), depth + 1);
      const heredoc = w.map((t) => t.heredoc ?? "").join("");
      const target = w.find((t) => t.target)?.target;
      const goesTo = target ? joinPath(at, expand(target, vars, at) ?? "$", home) : null;
      if (heredoc && goesTo && !goesTo.includes("$")) written.set(goesTo, heredoc);
      let k = 0;
      const env = [];
      while (k < w.length && !w[k].quoted && KEYWORDS.has(w[k].text)) k++;
      if (/^(?:for|case|select|function)$/.test(w[k]?.text ?? "")) return;
      const readAssignments = (into) => {
        for (; k < w.length; k++) {
          const m = /^([A-Za-z_]\w*)\+?=([\s\S]*)$/.exec(w[k].text);
          if (!m) break;
          into.push(/^[A-Za-z][A-Za-z.-]{1,40}$/.test(m[2]) ? `${m[1]}=${m[2]}` : m[1]);
          vars.set(m[1], expand(m[2], vars, at) ?? m[2]);
        }
      };
      readAssignments(env);
      if (k >= w.length) return;
      if (/^(?:export|declare|local)$/.test(w[k].text)) {
        k++;
        while (k < w.length) {
          const before2 = k;
          readAssignments(exported);
          if (k === before2) k++;
        }
        return;
      }
      const wrappers = [];
      for (; ; ) {
        const name = w[k]?.text.replace(/^.*\//, "");
        if (name === void 0 || !Object.hasOwn(WRAPPERS, name) || k + 1 >= w.length) break;
        wrappers.push(name);
        k++;
        while (k < w.length && w[k].text.startsWith("-")) k += /^-[InPLsS]$/.test(w[k].text) ? 2 : 1;
        for (let n = WRAPPERS[name]; n > 0 && k < w.length; n--) k++;
        readAssignments(env);
      }
      if (k >= w.length) return;
      let head = w[k].text.replace(/^\$\{\w+:-([\w.-]+)\}$/, "$1");
      let rest = w.slice(k + 1);
      const body = functions.get(head);
      if (body) {
        const own = inner(scope);
        own.functions.delete(head);
        own.exported.push(...env);
        const filled = body.flatMap((t) => /^\$[@*]$/.test(t.text) ? rest : [{ ...t, text: t.text.replace(/\$(\d)/g, (m, n) => rest[Number(n) - 1]?.text ?? m) }]);
        at = walk2(filled, at, own, depth + 1);
        return;
      }
      let fromVariable = false;
      const ref = !w[k].glob && /^\$\{?(\w+)\}?$/.exec(head);
      if (ref) {
        const value = vars.get(ref[1]);
        if (value) {
          const parts = value.trim().split(/\s+/);
          fromVariable = parts.length > 1 && !w[k].quoted;
          head = parts[0];
          rest = [...parts.slice(1).map((text) => ({ text, kind: "word", quoted: true, glob: false })), ...rest];
        }
      }
      const program = head === "." ? "source" : head.replace(/^.*\//, "");
      if (!program || KEYWORDS.has(program)) return;
      if (program === "cd" || program === "pushd") {
        const to = rest.find((t) => !t.text.startsWith("-"));
        const path = to ? expand(to.text, vars, at) : "~";
        at = path === null ? null : joinPath(at, path, home);
      }
      let here = at;
      let argsFromVariable = false;
      rest = rest.flatMap((t) => {
        const name = t.quoted ? null : /^\$\{?(\w+)\}?$/.exec(t.text);
        const parts = name && vars.get(name[1])?.trim().split(/\s+/) || [];
        if (parts.length < 2) return braces(t);
        argsFromVariable = true;
        return parts.map((text) => ({ ...t, text, quoted: true }));
      });
      const args = rest.map((t) => expand(t.text, vars, at) ?? t.text);
      const dir = program === "git" ? args.indexOf("-C") : -1;
      if (dir >= 0 && args[dir + 1]) here = args[dir + 1].includes("$") ? null : joinPath(at, args[dir + 1], home);
      const code = /^(?:python[\d.]*|node|bash|sh|zsh|ruby|perl|deno|bun)$/.test(program) ? args.findIndex((a) => /^-(?:[a-z]*c|e|p|-eval)$/.test(a)) : -1;
      const file = args.map((a) => a.startsWith("-") ? null : joinPath(at, a, home)).find((p) => p && written.has(p));
      steps.push({
        program,
        args,
        globs: rest.some((t) => t.glob && !t.quoted),
        fromVariable,
        argsFromVariable,
        env: [.../* @__PURE__ */ new Set([...exported, ...env])].filter((e) => !shorthand.has(e.split("=")[0])),
        folder: here,
        wrappers,
        programFolder: head.includes("/") ? head.slice(0, head.lastIndexOf("/")) || "/" : null,
        silenced: w.some((t) => t.silenced),
        script: heredoc || (code >= 0 ? args[code + 1] ?? "" : file ? written.get(file) : "")
      });
      if (/^(?:bash|sh|zsh)$/.test(program) && code >= 0 && args[code + 1]) {
        const own = inner(scope);
        own.exported.push(...env);
        walk2(tokenize2(args[code + 1]), at, own, depth + 1);
      }
    };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.kind === "word") {
        words3.push(t);
        continue;
      }
      if (t.text === "(" && words3.length === 1 && tokens[i + 1]?.text === ")") {
        let open2 = i + 2;
        while (tokens[open2]?.kind === "op" && tokens[open2].text === ";") open2++;
        if (tokens[open2]?.text === "{") {
          let depthOf = 1;
          let end = open2 + 1;
          for (; end < tokens.length && depthOf > 0; end++) {
            if (tokens[end].quoted || tokens[end].kind !== "word") continue;
            if (tokens[end].text === "{") depthOf++;
            else if (tokens[end].text === "}") depthOf--;
          }
          functions.set(words3[0].text, tokens.slice(open2 + 1, end - 1));
          words3 = [];
          i = end - 1;
          continue;
        }
      }
      flush();
      if (t.text === "(") saved.push(at);
      if (t.text === ")" && saved.length) at = saved.pop();
    }
    flush();
    return at;
  };
  walk2(tokenize2(command), folder, { vars: /* @__PURE__ */ new Map(), exported: [], functions: /* @__PURE__ */ new Map() }, 0);
  return steps;
}

// src/learning/features.ts
var MAX_TEXT = 800;
var flat = (text) => text.replace(/\s+/g, " ").trim();
var EVERYDAY = new Set(
  "ls cat head tail grep egrep rg sed awk find echo printf cd pwd wc sort uniq cut tr which type test [ : source sleep true false date ps env export set unset read jq tee xargs dirname basename stat file du df mkdir cp mv rm ln touch chmod chown umask mktemp wait kill pkill pgrep diff cmp tar gzip zstd readlink realpath seq nproc uptime free id whoami uname break continue exit shift trap eval alias local return done for while printf column tac nl paste comm md5sum sha256sum base64 xxd ss command .".split(" ")
);
var LOADS = /* @__PURE__ */ new Set(["source", "alias"]);
var MAX_EARLIER = 8;
var WORD = /^[a-z][a-z0-9:_-]{1,24}$/;
var NO_SUBCOMMAND = new Set(
  "source ls cat head tail grep egrep rg sed awk find python python3 node bash sh zsh echo printf cp mv rm mkdir ln wc sort uniq cut tr diff cmp test which chmod chown touch stat du df sleep kill pkill pgrep jq tee xargs curl wget tar basename dirname date".split(" ")
);
var INLINE = /* @__PURE__ */ new Set(["python", "python3", "node", "bash", "sh", "zsh", "ruby", "perl"]);
var OWN_SHORTHAND = /^(?:\w{1,2}|(?!(?:https?|no|all)_proxy|npm_config)[a-z]\w*|PATH|HOME|PWD|TMPDIR|LANG|LC_\w+)(?:=|$)/;
var EXTENSION = /\.([a-z][a-z0-9]{0,5})$/i;
function describe(step, earlier) {
  const facts = /* @__PURE__ */ new Set();
  const plain3 = step.args.filter((a) => a && !a.startsWith("-"));
  const runs = [`run:${step.program}`];
  if (!NO_SUBCOMMAND.has(step.program)) {
    const subs = [];
    let valued = false;
    for (const a of step.args) {
      if (subs.length === 2) break;
      if (a.startsWith("-")) {
        valued = subs.length === 0 && /^-[A-Za-z]$/.test(a);
        continue;
      }
      if (valued) {
        valued = false;
        continue;
      }
      if (!WORD.test(a)) break;
      subs.push(a);
    }
    if (subs[0]) runs.push(`run:${step.program} ${subs[0]}`);
    if (subs[1]) runs.push(`run:${step.program} ${subs[0]} ${subs[1]}`);
  }
  for (const r of runs) facts.add(r);
  for (let i = 0; i < step.args.length; i++) {
    const a = step.args[i];
    if (!a.startsWith("-") || a === "-" || a === "--") continue;
    if (/^-\d+$/.test(a)) {
      facts.add("option:-#");
      continue;
    }
    if (INLINE.has(step.program) && /^-[ce]$/.test(a)) continue;
    const name = a.startsWith("--") ? a.split("=")[0] : a.slice(0, 12);
    facts.add(`option:${name}`);
    const setting = /^([A-Za-z][\w.-]{2,40})=/.exec(step.args[i + 1] ?? "");
    if (setting && a.length === 2) facts.add(`option:${name} ${setting[1]}`);
  }
  for (const e of step.env.slice(-12)) if (!OWN_SHORTHAND.test(e)) facts.add(`env:${e}`);
  for (const w of step.wrappers) facts.add(`through:${w}`);
  if (step.fromVariable) facts.add("shape:command kept in a variable");
  if (step.argsFromVariable) facts.add("shape:several arguments kept in one variable");
  if (step.globs) facts.add("shape:unquoted wildcard");
  if (step.globs || plain3.filter((a) => !/^\d+$/.test(a)).length > 1) facts.add("shape:several arguments");
  if (NO_SUBCOMMAND.has(step.program) && plain3[0] && /^\w[\w.-]*$/.test(plain3[0]) && /[a-z]/i.test(plain3[0])) facts.add("shape:file named without a folder");
  if (step.script) facts.add("shape:inline script");
  if (step.silenced) facts.add("shape:hidden error output");
  if (step.programFolder) facts.add(`from:${step.programFolder}`);
  if (step.folder && plain3.some((a) => a.startsWith("/") && !a.startsWith(`${step.folder}/`) && EXTENSION.test(a))) facts.add("shape:file from another folder");
  for (const a of plain3.slice(0, 12)) {
    const ext = EXTENSION.exec(a);
    if (ext) facts.add(`file:.${ext[1].toLowerCase()}`);
  }
  for (const e of earlier) if (!runs.includes(`run:${e}`)) facts.add(`after:${e}`);
  if (step.folder) addFolders(facts, step.folder);
  const words3 = /* @__PURE__ */ new Set();
  for (const w of `${step.args.join(" ")} ${step.script}`.match(/[A-Za-z_@][\w.@/-]{1,60}/g) ?? []) {
    if (words3.size >= 120) break;
    words3.add(w.replace(/[./-]+$/, ""));
  }
  for (const w of words3) facts.add(`word:${w}`);
  return { runs, facts, text: flat(`${step.args.join(" ")} ${step.script}`).slice(0, MAX_TEXT) };
}
var EVERYWHERE = /^\/(?:home|Users|root|tmp|var|private|mnt|(?:home|Users)\/[^/]+)$/;
function addFolders(facts, folder) {
  let at = "";
  for (const part of folder.split("/").filter(Boolean).slice(0, 7)) {
    at += `/${part}`;
    if (!EVERYWHERE.test(at)) facts.add(`in:${at}`);
  }
}
function describeAction(action) {
  if (action.command !== void 0) {
    const steps = shellSteps(action.command, action.folder);
    const earlier = /* @__PURE__ */ new Set();
    const described = steps.map((step) => {
      const d = describe(step, earlier);
      if (earlier.size < MAX_EARLIER && (LOADS.has(step.program) || !EVERYDAY.has(step.program))) earlier.add(d.runs[Math.min(1, d.runs.length - 1)].slice(4));
      return d;
    });
    return { steps, described };
  }
  const facts = /* @__PURE__ */ new Set([`run:${action.tool}`]);
  if (action.folder) addFolders(facts, action.folder);
  if (action.filePath) {
    const ext = EXTENSION.exec(action.filePath);
    if (ext) facts.add(`file:.${ext[1].toLowerCase()}`);
    facts.add(`word:${action.filePath}`);
  }
  return { steps: [], described: [{ runs: [`run:${action.tool}`], facts, text: action.filePath ?? "" }] };
}

// src/learning/redact.ts
var RULES = [
  [/-----BEGIN[\s\S]*?-----END[^-]*-----/g, "[secret]"],
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, "[secret]"],
  // Known token prefixes.
  [/\b(?:sk|pk|rk|whsec|ghp|gho|ghs|ghu|ghr|github_pat|glpat|xox[abeprs]|rmt|re|npm|vcp|hf|shpat|dop_v1|sbp|sntrys)[_-][A-Za-z0-9_-]{12,}/g, "[secret]"],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g, "[secret]"],
  [/\bAIza[\w-]{20,}/g, "[secret]"],
  // user:password@host
  [/:\/\/[^/\s:@]+:[^/\s@]+@/g, "://[secret]@"],
  // Query strings carry signatures and tokens.
  [/(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>]+/g, "$1?[query]"],
  [/\b(authorization|proxy-authorization)(["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s"',;]+/gi, "$1$2[secret]"],
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [secret]"],
  // Anything assigned to a name that sounds secret. Shell references ($X) stay.
  [
    /((?:[A-Za-z0-9]+[_-])*(?:passw(?:or)?d|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key|credentials?)(?:[_-][A-Za-z0-9]+)*)(["']?\s*[:=]\s*["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/gi,
    "$1$2[secret]"
  ],
  // Settings such as SHOP_ANON_KEY=, whatever their value looks like.
  [/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|PASS|PWD|DSN|SALT|PIN))(["']?\s*[:=]\s*["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/g, "$1$2[secret]"],
  [/(--(?:password|passwd|token|secret|api-key|apikey|key)[ =]["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/gi, "$1[secret]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  [/\b(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]"],
  [/\b(?:cus|acct|pi|ch|sub|in|price|prod|evt|txn|cs|seti|pm)_[A-Za-z0-9]{8,}/g, "[id]"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]"]
];
function entropy(s) {
  const n = /* @__PURE__ */ new Map();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= k / s.length * Math.log2(k / s.length);
  return h;
}
function looksRandom(s) {
  if (/^[0-9a-f]+$/i.test(s)) return s.length >= 32;
  const digits = (s.match(/\d/g) ?? []).length;
  if (digits < 2 || !/[a-z]/i.test(s)) return false;
  const words3 = s.split(/[-_.+=]/).filter((w) => w.length > 0);
  if (words3.every((w) => /^[A-Za-z]+$|^\d{1,8}$|^v?\d+[a-z]?$/.test(w) || w.length <= 6)) return false;
  return s.length >= 20 && entropy(s) > 3.4;
}
function redactLog(text) {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to);
  out = out.split(/([\w-]+["']?\s*[:=]\s*["']?\[secret\])/).map((part, i) => i % 2 ? part : scrubSecrets(part).replaceAll("[REDACTED]", "[secret]")).join("");
  return out.replace(/[A-Za-z0-9+=_-]{20,}/g, (s) => looksRandom(s) ? "[secret]" : s);
}

// src/learning/triggers.ts
var MAX_STEPS_PER_RUN = 5e3;
var MAX_PRESENT = 2;
var MAX_ABSENT = 3;
var PRIOR_RIGHT = 1;
var PRIOR_WRONG = 1;
var MIN_SPARED = 2;
var MIN_CLEARER = 0.03;
var NEVER_A_CAUSE = /^(?:after:|env:|shape:hidden error output)/;
var ADDABLE = /^(?:option|env|through|from|after):/;
var BELONGS_TO = [
  [/^GIT_/, /^(?:git|gh|glab)$/],
  [/^(?:PYTHON|PIP_|UV_|VIRTUAL_ENV)/, /^(?:python|pip|uv|pytest|poetry)/],
  [/^(?:NODE|NPM)_/i, /^(?:node|npm|npx|pnpm|yarn|bun|tsx?|tsc|vitest|jest|next|vite)$/],
  [/^(?:GH|GITHUB)_/, /^gh$/],
  [/^DOCKER_/, /^docker/],
  [/^KUBE/, /^(?:kubectl|helm)$/],
  [/^(?:CARGO|RUST)/, /^(?:cargo|rustc)$/]
];
var madeFor = (setting, program) => BELONGS_TO.some(([name, tool]) => name.test(setting) && tool.test(program));
var concerns = (setting, program) => BELONGS_TO.every(([name, tool]) => !name.test(setting) || tool.test(program));
function usable(name, o) {
  if (name.startsWith("word:")) return o.subjects.has(name.slice(5));
  if (o.beforeStart && name.startsWith("option:")) return false;
  if (name === "option:-#" && !o.aboutOptions) return false;
  if (name.startsWith("env:") && !concerns(name.slice(4), o.program)) return false;
  return !name.startsWith("run:");
}
function matches(exp, step, t) {
  return exp.has(step, t.run) && t.present.every((f) => exp.has(step, f)) && !t.absent.some((f) => exp.has(step, f)) && fitsText(exp.textOf(step), t);
}
var fitsText = (text, t) => !(t.has?.some((x) => !text.includes(x)) || t.lacks?.some((x) => text.includes(x)));
function wouldMatch(exp, step, t) {
  const has = (f) => step.facts.has(exp.factName(f));
  return has(t.run) && t.present.every(has) && !t.absent.some(has) && fitsText(step.text, t);
}
function findTrigger(exp, o) {
  const failures = o.failures.filter(o.inScope);
  const failed = new Set(failures);
  const sessionsOf = (actions) => new Set([...actions].map((a) => exp.actions[a].session)).size;
  if (sessionsOf(failures) < o.minSessions) return null;
  const runs = /* @__PURE__ */ new Map();
  for (const a of failures) {
    const { firstStep, lastStep } = exp.actions[a];
    for (let s = firstStep; s < lastStep; s++) {
      for (const f of exp.traitsOf(s)) if (exp.factName(f).startsWith("run:")) (runs.get(f) ?? runs.set(f, /* @__PURE__ */ new Set()).get(f)).add(a);
    }
  }
  const programOf2 = (run2) => exp.factName(run2).slice(4).split(" ")[0];
  const blame = /* @__PURE__ */ new Map();
  for (const [run2, actions] of runs) {
    const name = exp.factName(run2).slice(4);
    if (name.includes(" ") || o.skip.has(name)) continue;
    if (o.namedProgram ? name !== o.namedProgram : EVERYDAY.has(name)) continue;
    const share = actions.size / failures.length;
    const usual = exp.actionShare(run2);
    const lift = share / Math.max(usual, 2e-3);
    if (sessionsOf(actions) >= o.minSessions && (lift >= 1.5 || o.namedProgram)) blame.set(name, share * Math.log(lift + 1));
  }
  const suspects = new Set([...blame.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n));
  const doing = [...runs.keys()].filter((run2) => exp.factName(run2).split(" ")[1] === o.verb);
  const candidates = [...runs.entries()].filter(([run2]) => !doing.length || doing.includes(run2)).filter(([run2]) => suspects.has(programOf2(run2))).map(([run2, actions]) => ({ run: run2, sessions: sessionsOf(actions), blame: blame.get(programOf2(run2)) })).filter((c) => c.sessions >= o.minSessions).sort((a, b) => b.sessions - a.sessions).slice(0, 10);
  const mostBlamed = Math.max(0, ...blame.values());
  let best = null;
  let bestScore = 0;
  for (const c of candidates) {
    const t = refine(exp, c.run, failed, o);
    if (!t || t.sessions < o.minSessions) continue;
    const general = 1 - 0.07 * (exp.factName(c.run).split(" ").length - 1) - 0.05 * (t.present.length + t.absent.length);
    const score = t.precision * Math.sqrt(t.sessions) * (c.blame / mostBlamed) * general;
    if (score > bestScore + 1e-9) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}
function attempts(groups) {
  const failedBefore = /* @__PURE__ */ new Map();
  const knows = /* @__PURE__ */ new Set();
  const out = [];
  for (const g of groups) {
    if (knows.has(g.thread)) continue;
    const before2 = failedBefore.get(g.thread) ?? failedBefore.set(g.thread, []).get(g.thread);
    const a = { ...g, first: before2.length === 0, share: g.weight };
    out.push(a);
    if (g.failed) {
      before2.push(a);
      for (const b of before2) b.share = b.weight / before2.length;
    } else {
      if (before2.length) a.share = g.weight / 2;
      knows.add(g.thread);
    }
  }
  return out;
}
var sharesOf = (gs) => {
  let right = 0;
  let wrong = 0;
  for (const g of gs) if (g.failed) right += g.share;
  else wrong += g.share;
  return { right, wrong };
};
var belief = (t) => (t.right + PRIOR_RIGHT) / (t.right + t.wrong + PRIOR_RIGHT + PRIOR_WRONG);
var failingSessions = (gs) => new Set(gs.filter((g) => g.failed).map((g) => g.session)).size;
function gather(exp, run2, failed, o) {
  const steps = exp.stepsWith(run2);
  const groups = /* @__PURE__ */ new Map();
  let taken = 0;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    const a = exp.actionOf(step);
    const isFailed = failed.has(a);
    if (!isFailed && taken > MAX_STEPS_PER_RUN) continue;
    if (!o.inScope(a)) continue;
    if (!isFailed && exp.isMuted(step)) continue;
    const info = exp.actions[a];
    if (!isFailed && (info.verdict === "refused" || info.verdict === "mistake")) continue;
    taken++;
    const g = groups.get(a);
    if (g) g.steps.push(step);
    else groups.set(a, { action: a, failed: isFailed, weight: exp.weight(a, o.now), session: info.session, thread: info.thread, steps: [step] });
  }
  return [...groups.values()].sort((a, b) => a.action - b.action);
}
function measure(exp, c, failures, o) {
  const groups = gather(exp, c.run, new Set(failures), o).map((g) => ({ ...g, steps: g.steps.filter((s) => matches(exp, s, c)) }));
  return scored(exp, c, attempts(groups.filter((g) => g.steps.length > 0)));
}
function refine(exp, run2, failed, o) {
  const everything = gather(exp, run2, failed, o);
  let all = everything;
  let live = attempts(all);
  const words3 = [...o.subjects].map((w) => exp.factId(`word:${w}`)).filter((f) => f !== void 0);
  const present = [];
  const absent = [];
  const scope = { ...o, program: exp.factName(run2).slice(4).split(" ")[0] };
  const enough = Math.min(o.minSessions, failingSessions(live));
  for (const w of words3) {
    const kept = all.map((g) => ({ ...g, steps: g.steps.filter((s) => exp.has(s, w)) })).filter((g) => g.steps.length > 0);
    const named = attempts(kept);
    if (failingSessions(named) < Math.max(enough, failingSessions(live) * 0.6)) continue;
    present.push(w);
    all = kept;
    live = named;
  }
  let now4 = sharesOf(live);
  while (now4.wrong > 0.25) {
    const withFact = /* @__PURE__ */ new Map();
    const without = /* @__PURE__ */ new Map();
    for (const g of live) {
      const some = /* @__PURE__ */ new Set();
      const every = /* @__PURE__ */ new Map();
      const count = (f) => {
        some.add(f);
        every.set(f, (every.get(f) ?? 0) + 1);
      };
      for (const s of g.steps) {
        for (const f of exp.traitsOf(s)) count(f);
        for (const f of words3) if (exp.has(s, f)) count(f);
      }
      const side = g.failed ? "right" : "wrong";
      for (const f of some) {
        const w = withFact.get(f) ?? withFact.set(f, { right: 0, wrong: 0, worked: 0 }).get(f);
        w[side] += g.share;
        if (!g.failed) w.worked++;
        if (every.get(f) === g.steps.length || exp.factName(f).startsWith("after:")) {
          const u = without.get(f) ?? without.set(f, { right: 0, wrong: 0, worked: 0 }).get(f);
          u[side] += g.share;
          if (!g.failed) u.worked++;
        }
      }
    }
    const gain = (after) => after.right * (Math.log(belief(after)) - Math.log(belief(now4)));
    const wrongs = live.filter((g) => !g.failed).length;
    const picks = [];
    const offer = (fact, keep2, after) => {
      if (belief(after) - belief(now4) < MIN_CLEARER) return;
      picks.push({ fact, keep: keep2, gain: gain(after) + Math.min(exp.factName(fact).length, 60) / 1e3 });
    };
    for (const [f, w] of withFact) {
      const name = exp.factName(f);
      if (!usable(name, scope)) continue;
      if (present.length < MAX_PRESENT && w.right >= now4.right * (name.startsWith("option:") ? 0.8 : 0.6) && !NEVER_A_CAUSE.test(name) && wrongs - w.worked >= MIN_SPARED) {
        offer(f, true, w);
      }
      const u = without.get(f);
      if (u && absent.length < MAX_ABSENT && ADDABLE.test(name) && !name.startsWith("after:") && u.worked >= MIN_SPARED) {
        const after = { right: now4.right - u.right, wrong: now4.wrong - u.wrong };
        if (after.right >= now4.right * 0.85) offer(f, false, after);
      }
    }
    const next = picks.filter((p) => p.gain > 0.35).sort((a, b) => b.gain - a.gain).slice(0, 6).map((p) => {
      const kept = all.map((g) => ({ ...g, steps: g.steps.filter((s) => exp.has(s, p.fact) === p.keep) })).filter((g) => g.steps.length > 0);
      return { ...p, kept, live: attempts(kept) };
    }).find((p) => failingSessions(p.live) >= enough);
    if (!next) break;
    (next.keep ? present : absent).push(next.fact);
    all = next.kept;
    live = next.live;
    now4 = sharesOf(live);
  }
  const fit = (p, n) => attempts(everything.map((g) => ({ ...g, steps: g.steps.filter((s) => p.every((f) => exp.has(s, f)) && !n.some((f) => exp.has(s, f))) })).filter((g) => g.steps.length > 0));
  for (const list of [absent, present]) {
    for (const f of [...list]) {
      if (present.length + absent.length < 2) break;
      if (words3.includes(f)) continue;
      const rest = fit(present.filter((x) => x !== f), absent.filter((x) => x !== f));
      const then = sharesOf(rest);
      if (belief(then) < belief(now4) - 0.01) continue;
      list.splice(list.indexOf(f), 1);
      live = rest;
      now4 = then;
    }
  }
  return scored(exp, { run: run2, present, absent }, live);
}
function scored(exp, c, live) {
  const first = live.filter((g) => g.first);
  const score = { right: 0, wrong: 0 };
  const byProject = /* @__PURE__ */ new Map();
  for (const g of first) {
    const project = exp.actions[g.action].project;
    const p = byProject.get(project) ?? byProject.set(project, { right: 0, wrong: 0 }).get(project);
    p[g.failed ? "right" : "wrong"] += g.weight;
    score[g.failed ? "right" : "wrong"] += g.weight;
  }
  return {
    run: c.run,
    present: c.present,
    absent: c.absent,
    has: c.has,
    lacks: c.lacks,
    byProject,
    precision: belief(score),
    right: first.filter((g) => g.failed).length,
    wrong: first.filter((g) => !g.failed).length,
    sessions: failingSessions(live)
  };
}

// src/learning/explain.ts
var MAX_TEXT2 = 220;
var MAX_CONDITIONS = 4;
var LOOK_AHEAD = 15;
var LOOK_AHEAD_MS = 45 * 6e4;
var WORDS = /[A-Za-z_@][\w.@/-]{1,60}/g;
var clean = (text) => redactLog((text ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()).slice(0, MAX_TEXT2).trim();
var plain2 = (command) => command.replace(/<[\w -]+>/g, "X").replace(/(?<=\s)\[[\w -]+\](?=\s|$)/g, "X");
var wordsOf = (text) => (text.match(WORDS) ?? []).map((w) => w.replace(/[./-]+$/, ""));
var EXACT = /^(?:option|env|through|from|after|file):/;
var quoted = (token) => flat(redactLog(token)).replace(/^(['"`])(.*)\1$/, "$2").slice(0, 80);
var factNamed = (token, names2) => names2.find((n) => EXACT.test(n) && n.slice(n.indexOf(":") + 1) === token.replace(/=$/, ""));
function conditionOf(exp, action, e) {
  const said = describeAction({ tool: "bash", command: plain2(e.command ?? ""), folder: null }).described;
  const step = said.filter((s) => !EVERYDAY.has(s.runs[0].slice(4))).pop() ?? said.pop();
  if (!step) return "Say which command goes wrong.";
  const { firstStep, lastStep } = exp.actions[action];
  const failing = [];
  let run2 = "";
  for (const r of [...step.runs].reverse()) {
    if (failing.length) break;
    run2 = r;
    for (let s = firstStep; s < lastStep; s++) if (exp.has(s, exp.intern(r))) failing.push(s);
  }
  if (!failing.length) return `The command that failed did not run \`${run2.slice(4)}\`.`;
  const options = [...step.facts].filter((f) => f.startsWith("option:") && !f.includes(" ")).map((f) => f.slice(7));
  const wanted = [.../* @__PURE__ */ new Set([...options, ...(e.has ?? []).map(quoted)])].filter(Boolean).slice(0, MAX_CONDITIONS);
  const unwanted = (e.without ?? []).map(quoted).filter(Boolean).slice(0, MAX_CONDITIONS);
  let problem = "";
  for (const s of failing) {
    problem = "";
    const names2 = [...exp.factsOf(s)].map((f) => exp.factName(f));
    const c = { run: exp.intern(run2), present: [], absent: [], has: [], lacks: [] };
    for (const token of wanted) {
      const fact = factNamed(token, names2);
      if (fact) c.present.push(exp.intern(fact));
      else if (exp.textOf(s).includes(token)) c.has.push(token);
      else problem = `The command that failed did not contain \`${token}\`.`;
    }
    for (const token of unwanted) {
      if (factNamed(token, names2) || exp.textOf(s).includes(token)) problem = `The command that failed already had \`${token}\`.`;
      else if (/^--?[\w-]+=?$/.test(token)) c.absent.push(exp.intern(`option:${token.replace(/=$/, "")}`));
      else {
        c.lacks.push(token);
        if (/^[A-Z][A-Z0-9_]+=?$/.test(token)) c.absent.push(exp.intern(`env:${token.replace(/=$/, "")}`));
        else if (/^[a-z][\w.-]*(?: |$)/.test(token)) c.absent.push(exp.intern(`after:${token.split(" ")[0]}`));
      }
    }
    if (e.here && !problem) {
      const folders = names2.filter((n) => n.startsWith("in:")).sort((a, b) => b.length - a.length);
      const folder = typeof e.here === "string" ? folders.find((f) => f === `in:${quoted(String(e.here)).replace(/\/+$/, "")}`) : folders[0];
      if (folder) c.present.push(exp.intern(folder));
      else problem = folders.length && typeof e.here === "string" ? `It ran in \`${folders[0].slice(3)}\`, not below \`${quoted(e.here)}\`.` : "It is not known in which folder it ran.";
    }
    if (!problem) return c;
  }
  return problem;
}
function remedyOf(exp, condition, example) {
  if (!example) return null;
  const steps = describeAction({ tool: "bash", command: plain2(example), folder: null }).described;
  const program = exp.factName(condition.run).slice(4).split(" ")[0];
  const same = steps.filter((s) => s.runs[0] === `run:${program}`).pop();
  const step = same ?? steps.filter((s) => !EVERYDAY.has(s.runs[0].slice(4))).pop();
  if (!step) return null;
  const present = [...step.facts].filter((f) => f.startsWith("option:")).map((f) => exp.intern(f));
  return { run: exp.intern(step.runs[step.runs.length - 1]), present, absent: [] };
}
function proofOf(exp, told, failures, causes) {
  const worked = /* @__PURE__ */ new Set();
  const failed = /* @__PURE__ */ new Set();
  const { remedy } = told;
  if (!remedy) return { worked: 0, failed: 0 };
  const follows = (s) => matches(exp, s, remedy) && !matches(exp, s, told);
  for (const a of failures) {
    const info = exp.actions[a];
    if (worked.has(info.thread)) continue;
    let looked = 0;
    for (const b of exp.after(a)) {
      const next = exp.actions[b];
      if (++looked > LOOK_AHEAD || next.at - info.at > LOOK_AHEAD_MS) break;
      let has = false;
      for (let s = next.firstStep; s < next.lastStep && !has; s++) has = follows(s) && !exp.isMuted(s);
      if (!has) continue;
      if (next.causes.some((c) => causes.has(c))) failed.add(info.thread);
      else if (next.verdict === "worked" || next.verdict === "noise") {
        worked.add(info.thread);
        break;
      }
    }
  }
  return { worked: worked.size, failed: failed.size };
}
function isPrivate(exp, told) {
  const names2 = [...[...told.present, ...told.absent].map((f) => exp.factName(f)).map((n) => n.slice(n.indexOf(":") + 1)), ...told.has ?? [], ...told.lacks ?? []];
  for (const w of new Set([told.why, told.fix, told.example, ...names2].flatMap(wordsOf))) {
    const fact = exp.factId(`word:${w}`);
    const steps = fact === void 0 ? [] : exp.stepsWith(fact);
    if (!steps.length) {
      if (/[/@_\d]|\w\.\w|[a-z][A-Z]/.test(w) && !told.example.includes(w)) return true;
      continue;
    }
    const first = exp.actions[exp.actionOf(steps[0])].project;
    if (first === told.project && steps.every((s) => exp.actions[exp.actionOf(s)].project === first)) return true;
  }
  return false;
}

// src/learning/fixes.ts
var UNKNOWN_FIX = { kind: "unknown", facts: [], sessions: 0 };
var LOOKS = /^run:\S+(?: \S+)? (?:view|list|ls|status|show|get|diff|log|info|describe|search|check|checks|rev-parse|version|help)$/;
var LOOK_AHEAD2 = 15;
var LOOK_AHEAD_MS2 = 45 * 6e4;
var DROPPABLE = /^(?:option|env|through|from|shape):(?!hidden error output)/;
var SHAPES_THAT_FAIL = /* @__PURE__ */ new Set(["shape:command kept in a variable", "shape:several arguments kept in one variable", "shape:file from another folder", "shape:unquoted wildcard", "shape:file named without a folder", "shape:several arguments"]);
function recoveries(exp, failures, trigger, causes) {
  const found = [];
  const after = /* @__PURE__ */ new Map();
  const seen = /* @__PURE__ */ new Set();
  for (const a of failures) {
    const info = exp.actions[a];
    if (seen.has(info.session)) continue;
    const later = [];
    for (const b of exp.inSession(info.session)) {
      if (b <= a) continue;
      if (later.length >= LOOK_AHEAD2 || exp.actions[b].at - info.at > LOOK_AHEAD_MS2) break;
      later.push(b);
    }
    after.set(info.session, [...after.get(info.session) ?? [], ...later]);
    for (const b of later) {
      const next = exp.actions[b];
      if (next.verdict !== "worked" && next.verdict !== "noise") continue;
      if (next.causes.some((c) => causes.has(c))) continue;
      let step = -1;
      for (let s = next.firstStep; s < next.lastStep; s++) if (exp.has(s, trigger.run)) step = s;
      if (step < 0) continue;
      found.push({ session: info.session, failed: a, worked: b, step });
      seen.add(info.session);
      break;
    }
  }
  return { found, after };
}
function findFix(exp, failures, trigger, causes, advice, said = { rejected: null, isMissing: false }) {
  const { found, after } = recoveries(exp, failures, trigger, causes);
  const added = /* @__PURE__ */ new Map();
  const dropped = /* @__PURE__ */ new Map();
  const unchanged = [];
  for (const r of found) {
    const before2 = /* @__PURE__ */ new Set();
    const info = exp.actions[r.failed];
    for (let s = info.firstStep; s < info.lastStep; s++) {
      if (matches(exp, s, trigger)) for (const f of exp.factsOf(s)) before2.add(f);
    }
    let changed = false;
    const now4 = exp.factsOf(r.step);
    for (const f of now4) {
      const name = exp.factName(f);
      if (before2.has(f) || !ADDABLE.test(name)) continue;
      changed = true;
      (added.get(name) ?? added.set(name, /* @__PURE__ */ new Set()).get(name)).add(r.session);
    }
    for (const f of before2) {
      const name = exp.factName(f);
      if (!DROPPABLE.test(name) || exp.has(r.step, f)) continue;
      (dropped.get(name) ?? dropped.set(name, /* @__PURE__ */ new Set()).get(name)).add(r.session);
    }
    if (!changed) unchanged.push(r);
  }
  const rejected = trigger.present.map((f) => exp.factName(f)).find((n) => said.rejected !== null && (n === `word:${said.rejected}` || n === `option:${said.rejected}`));
  if (rejected) return { kind: "without", facts: [rejected], sessions: dropped.get(rejected)?.size ?? 0 };
  const instead = () => findInstead(exp, failures, trigger, causes, after);
  if (said.isMissing) {
    const other = instead();
    if (other) return other;
  }
  const program = exp.factName(trigger.run).slice(4).split(" ")[0];
  const meant = (n) => n.startsWith("option:") || n.startsWith("env:") && madeFor(n.slice(4), program);
  const contrast = trigger.absent.map((f) => exp.factName(f)).filter((n) => (added.get(n)?.size ?? 0) >= 2 || meant(n) && howOftenFails(exp, trigger, n, causes).agents >= 3);
  const enough = Math.max(2, Math.ceil(found.length * 0.3));
  const strong = [...added.entries()].map(([name, s]) => ({ name, sessions: s.size, fails: howOftenFails(exp, trigger, name, causes) })).filter((x) => x.sessions >= enough && x.fails.failed <= x.fails.total * 0.1).sort((a, b) => b.sessions - a.sessions || b.name.length - a.name.length).slice(0, 1).map((x) => x.name);
  const withFacts = (names2) => ({ kind: "with", facts: names2, sessions: Math.max(0, ...names2.map((n) => added.get(n)?.size ?? 0)) });
  if (contrast.length) {
    const fix = withFacts([.../* @__PURE__ */ new Set([...contrast, ...strong])]);
    if (fix.sessions > 0) return fix;
  }
  const culprits = trigger.present.map((f) => exp.factName(f)).filter((n) => DROPPABLE.test(n) && ((dropped.get(n)?.size ?? 0) >= 2 || SHAPES_THAT_FAIL.has(n)));
  if (culprits.length) return { kind: "without", facts: culprits.slice(0, 1), sessions: dropped.get(culprits[0])?.size ?? 0 };
  if (strong.length) return withFacts(strong);
  const usual = usuallyFollows(exp, trigger, causes);
  if (unchanged.length >= 2) {
    const between = /* @__PURE__ */ new Map();
    for (const r of unchanged) {
      for (const a of exp.inSession(r.session)) {
        if (a <= r.failed || a > r.worked) continue;
        for (let s = exp.actions[a].firstStep; s < (a === r.worked ? r.step : exp.actions[a].lastStep); s++) addRun(exp, s, between, r.session);
      }
    }
    if (isCommand(exp.factName(trigger.run))) {
      for (const name of between.keys()) if (!isCommand(name)) between.delete(name);
    }
    const step = standsOut(exp, between, unchanged.length, trigger, usual);
    if (step) return { kind: "first", facts: [step.name], sessions: step.sessions };
  }
  if (advice) return { kind: "advice", facts: [advice], sessions: 0 };
  return instead() ?? UNKNOWN_FIX;
}
function findInstead(exp, failures, trigger, causes, after) {
  const program = exp.factName(trigger.run).split(" ")[0];
  const words3 = (step) => [...exp.factsOf(step)].filter((f) => exp.factName(f).startsWith("word:"));
  const workedOn = /* @__PURE__ */ new Map();
  for (const a of failures) {
    const { session, firstStep, lastStep } = exp.actions[a];
    const own = workedOn.get(session) ?? workedOn.set(session, /* @__PURE__ */ new Set()).get(session);
    for (let s = firstStep; s < lastStep; s++) if (matches(exp, s, trigger)) for (const f of words3(s)) own.add(f);
  }
  const switched = /* @__PURE__ */ new Map();
  for (const [session, actions] of after) {
    for (const a of actions.slice(0, 6)) {
      if (exp.actions[a].verdict !== "worked") continue;
      for (let s = exp.actions[a].firstStep; s < exp.actions[a].lastStep; s++) {
        const same = exp.has(s, exp.factId(program)) || words3(s).filter((f) => workedOn.get(session)?.has(f)).length >= 2;
        if (same) addRun(exp, s, switched, session);
      }
    }
  }
  const other = standsOut(exp, switched, after.size, trigger, usuallyFollows(exp, trigger, causes));
  return other && { kind: "instead", facts: [other.name], sessions: other.sessions };
}
var isCommand = (run2) => !/^run:(?:[A-Z]|mcp__)/.test(run2);
function addRun(exp, step, into, session) {
  const runs = [...exp.factsOf(step)].map((f) => exp.factName(f)).filter((n) => n.startsWith("run:"));
  if (!runs.length) return;
  const program = runs.reduce((a, b) => a.length < b.length ? a : b).slice(4);
  if (EVERYDAY.has(program)) return;
  for (const r of runs) (into.get(r) ?? into.set(r, /* @__PURE__ */ new Set()).get(r)).add(session);
}
function usuallyFollows(exp, trigger, causes) {
  const seen = /* @__PURE__ */ new Map();
  const threads = /* @__PURE__ */ new Set();
  const steps = exp.stepsWith(trigger.run);
  for (let i = steps.length - 1; i >= 0 && threads.size < 60; i--) {
    const a = exp.actionOf(steps[i]);
    const { thread, verdict, causes: own } = exp.actions[a];
    if (threads.has(thread) || verdict !== "worked" || own.some((c) => causes.has(c))) continue;
    threads.add(thread);
    const all = exp.inThread(thread);
    const from = all.indexOf(a);
    for (const b of all.slice(from, from + 7)) for (let s = exp.actions[b].firstStep; s < exp.actions[b].lastStep; s++) addRun(exp, s, seen, thread);
  }
  if (threads.size < 8) return (name) => Math.max(exp.sessionShare(exp.factId(name)), 0.01);
  return (name) => ((seen.get(name)?.size ?? 0) + 0.5) / (threads.size + 1);
}
function standsOut(exp, seen, sessions, trigger, usual) {
  const own = exp.factName(trigger.run);
  const changes = !LOOKS.test(own);
  let best = null;
  for (const [name, s] of seen) {
    if (s.size < 3 || s.size < sessions * 0.5 || `${own} `.startsWith(`${name} `) || `${name} `.startsWith(`${own} `)) continue;
    if (s.size / sessions < 2 * usual(name)) continue;
    if (changes && LOOKS.test(name)) continue;
    if (!best || s.size > best.sessions || s.size === best.sessions && name.length > best.name.length) best = { name, sessions: s.size };
  }
  return best;
}
function howOftenFails(exp, trigger, name, causes) {
  const id2 = exp.factId(name);
  const agents = /* @__PURE__ */ new Set();
  let failed = 0;
  let total = 0;
  const run2 = id2 === void 0 ? [] : exp.stepsWith(trigger.run);
  for (let i = run2.length - 1; i >= 0 && total < 400; i--) {
    if (!exp.has(run2[i], id2)) continue;
    total++;
    const a = exp.actions[exp.actionOf(run2[i])];
    if (a.causes.some((c) => causes.has(c))) failed++;
    else agents.add(a.thread);
  }
  return { failed, total, agents: agents.size };
}

// src/learning/places.ts
var RUNNERS = new Set("python python3 node bash sh zsh source".split(" "));
var PATTERN_FIRST = new Set("grep egrep rg sed awk jq".split(" "));
var MAKERS = new Set("mkdir touch cp mv tee ln".split(" "));
var PASSING = /^\/(?:tmp|var\/tmp|dev|proc|run)(?:\/|$)/;
var PLAIN_PATH = /^[\w.@~+/-]{2,200}$/;
var DAY2 = 864e5;
var FORGET_AFTER = 30 * DAY2;
var SEARCH_LENGTH = 8;
var lastName = (path) => path.split("/").filter(Boolean).pop() ?? path;
function inFull(path, folder) {
  if (path.startsWith("~")) return path;
  if (!path.startsWith("/") && !folder) return null;
  const parts = [];
  for (const p of (path.startsWith("/") ? path : `${folder}/${path}`).split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return `/${parts.join("/")}`;
}
function locate(typed, folder, action) {
  const home = /^\/(?:home|Users)\/[^/]+|^\/root/.exec(action.folder ?? "")?.[0];
  const full = inFull(home ? typed.replace(/^~(?=\/)/, home) : typed, folder);
  if (!full || full === "/" || PASSING.test(full)) return null;
  const root = action.folder;
  if (root && full === root) return null;
  const own = root && full.startsWith(`${root}/`) ? `./${full.slice(root.length + 1)}` : null;
  const path = own ?? full.replace(/^\/(?:home|Users)\/[^/]+(?=\/)/, "~");
  return { key: own ? `${action.project} ${own}` : path, path, names: [typed.replace(/\/$/, ""), full] };
}
function looksOf(action, steps) {
  const out = /* @__PURE__ */ new Map();
  const add = (typed, folder, muted) => {
    const l = PLAIN_PATH.test(typed) && !/^\d+$/.test(typed) ? locate(typed, folder, action) : null;
    if (l && !out.has(l.key)) out.set(l.key, { ...l, muted });
  };
  if (action.command === void 0) {
    if (action.filePath && /^(?:read|view)/i.test(action.tool)) add(action.filePath, action.folder, false);
    return [...out.values()];
  }
  const made = madeBy(action, steps);
  for (const s of steps) {
    const looks = LOOKERS.has(s.program) || s.program === "cd";
    if (!looks && !RUNNERS.has(s.program)) continue;
    let args = s.program === "find" ? s.args.slice(0, Math.max(0, s.args.findIndex((a) => a.startsWith("-")))) : s.args.filter((a) => a && !a.startsWith("-"));
    if (RUNNERS.has(s.program)) args = s.script && !args[0]?.includes("/") ? [] : args.slice(0, 1);
    else if (PATTERN_FIRST.has(s.program)) args = args.slice(1).filter((a) => /\/|\.\w{1,8}$/.test(a));
    for (const a of args.slice(0, 20)) add(a, s.program === "cd" ? action.folder ?? null : s.folder, s.silenced);
  }
  for (const key of made) out.delete(key);
  return [...out.values()];
}
function madeBy(action, steps) {
  const out = [];
  const add = (typed, folder) => {
    const l = PLAIN_PATH.test(typed) ? locate(typed, folder, action) : null;
    if (l) out.push(l.key);
  };
  if (action.command === void 0) {
    if (action.filePath && !/^(?:read|view)/i.test(action.tool)) add(action.filePath, action.folder);
    return out;
  }
  for (const s of steps) if (MAKERS.has(s.program)) {
    for (const a of s.args) if (!a.startsWith("-")) add(a, s.folder);
  }
  for (const m of action.command.matchAll(/>\s*["']?([\w.@~+/-]{2,200})/g)) add(m[1], action.folder);
  return out;
}
var Places = class {
  places = /* @__PURE__ */ new Map();
  byId = /* @__PURE__ */ new Map();
  /** What each conversation was just looking for. */
  searching = /* @__PURE__ */ new Map();
  serial = 0;
  /** The place behind a lesson id, if it is still missing. */
  get(id2) {
    return this.places.get(this.byId.get(id2) ?? "");
  }
  all() {
    return [...this.places.values()];
  }
  /** What an action is about to look for in vain, as far as anyone knows. */
  missing(looks, project, now4) {
    const out = [];
    for (const l of looks) {
      const p = this.places.get(l.key);
      if (l.muted || !p || !isKnown(p) || now4 - p.misses[p.misses.length - 1].at > FORGET_AFTER) continue;
      const projects = new Set(p.misses.map((m) => m.project));
      if (projects.size > 1 || projects.has(project)) out.push(p);
    }
    return out;
  }
  /** Learn from how an action's looks turned out. Returns the places it missed. */
  observe(action, steps, thread) {
    if (action.report === "blocked" || action.report === "declined") return [];
    const looks = looksOf(action, steps);
    const complaints = action.output.split("\n").filter((l) => l.length < 600 && isNotThere(l));
    const missed = [];
    let unclear = false;
    const isMissing = (l) => complaints.some((c) => l.names.some((n) => names(c, n))) || action.command === void 0 && action.report === "failed" && complaints.length > 0;
    const gone = looks.filter(isMissing);
    if (complaints.length && !gone.length) unclear = true;
    const search = this.searching.get(thread) ?? [];
    for (const l of gone) {
      const p = this.places.get(l.key) ?? this.start(l);
      p.misses.push({ action: action.id, session: action.session, project: action.project, at: action.endedAt });
      if (p.misses.length > 200) p.misses.splice(1, 1);
      missed.push(p);
      search.push({ key: l.key, left: SEARCH_LENGTH });
    }
    if (action.report === "ok" && !unclear) {
      for (const l of looks) if (!l.muted && !gone.includes(l)) this.found(l, search, action.session);
    }
    if (action.report === "ok") for (const key of madeBy(action, steps)) this.forget(key);
    this.searching.set(thread, search.filter((s) => s.left-- > 0));
    return missed;
  }
  start(l) {
    const p = { id: `p${this.serial++}`, path: l.path, misses: [], foundAt: /* @__PURE__ */ new Map(), right: 0 };
    this.places.set(l.key, p);
    this.byId.set(p.id, l.key);
    return p;
  }
  found(l, search, session) {
    for (const s of search) {
      const p = this.places.get(s.key);
      if (p && s.key !== l.key && lastName(p.path) === lastName(l.path)) (p.foundAt.get(l.path) ?? p.foundAt.set(l.path, /* @__PURE__ */ new Set()).get(l.path)).add(session);
    }
    this.forget(l.key);
  }
  forget(key) {
    const p = this.places.get(key);
    if (!p) return;
    this.places.delete(key);
    this.byId.delete(p.id);
  }
};
var isKnown = (p) => p.misses.some((m) => m.session !== p.misses[0].session);
function names(complaint, path) {
  const at = complaint.lastIndexOf(path);
  if (at < 0) return false;
  return !/[\w/.-]/.test(complaint[at - 1] ?? " ") && !/[\w/-]/.test(complaint[at + path.length] ?? " ");
}
var bestFind = (p) => [...p.foundAt].filter(([path, sessions]) => sessions.size > 1 || /\w\.\w+$/.test(path)).sort((a, b) => b[1].size - a[1].size)[0];
function sayPlace(p) {
  const best = bestFind(p);
  const where = best ? `Agents then found it at \`${best[0]}\`${best[1].size > 1 ? ` (in ${best[1].size} sessions)` : ""}.` : "Nobody has found it since: leave it out, or search for it by name first.";
  return `\`${p.path}\` is not there. ${where} Looked for ${p.misses.length} times in ${new Set(p.misses.map((m) => m.session)).size} sessions.`;
}

// src/learning/questions.ts
var MOVED_ON_AFTER = 5;
var FORGOTTEN_MS = 60 * 6e4;
var BETWEEN_MS = 20 * 6e4;
var Questions = class {
  constructor(experience) {
    this.experience = experience;
  }
  experience;
  waiting = /* @__PURE__ */ new Map();
  open = /* @__PURE__ */ new Map();
  lastAsked = /* @__PURE__ */ new Map();
  /** Sessions a cause must have hit before it is worth asking about again. */
  notBefore = /* @__PURE__ */ new Map();
  serial = 0;
  wonder(p) {
    const { thread } = this.experience.actions[p.action];
    const isNew = (w) => !w.causes.some((c) => p.causes.some((d) => d.cause === c.cause));
    const list = (this.waiting.get(thread) ?? []).filter((w) => isNew(w) && p.at - w.at < FORGOTTEN_MS);
    this.waiting.set(thread, [...list, p]);
  }
  /** The most useful question for this conversation now, if there is one. */
  next(thread, now4, worth) {
    const list = this.waiting.get(thread);
    if (!list || now4 - (this.lastAsked.get(thread) ?? -Infinity) < BETWEEN_MS) return null;
    let best = null;
    for (const puzzle2 of list) {
      if (now4 - puzzle2.at >= FORGOTTEN_MS || !this.hasMovedOn(puzzle2) || this.isAsked(puzzle2, now4)) continue;
      const w = worth(puzzle2);
      if (w && w.sessions >= (this.notBefore.get(w.cause) ?? 0) && w.sessions > (best?.sessions ?? 0)) best = { puzzle: puzzle2, ...w };
    }
    if (!best) return null;
    const { puzzle, cause, sessions } = best;
    this.waiting.set(thread, list.filter((p) => p !== puzzle && now4 - p.at < FORGOTTEN_MS));
    this.lastAsked.set(thread, now4);
    this.notBefore.set(cause, sessions + 1);
    const error = (puzzle.causes.find((c) => c.cause === cause) ?? puzzle.causes[0]).error;
    const q2 = { ...puzzle, cause, error, id: `q${++this.serial}`, askedAt: now4, misfits: 0, guess: null };
    this.open.set(q2.id, q2);
    return q2;
  }
  /** A question that was answered before a restart. */
  reopen(puzzle, cause, error, guess, now4) {
    const q2 = { ...puzzle, cause, error, id: `q${++this.serial}`, askedAt: now4, misfits: 0, guess };
    this.open.set(q2.id, q2);
    return q2;
  }
  isAsked(p, now4) {
    for (const q2 of this.open.values()) if (p.causes.some((c) => c.cause === q2.cause) && now4 - q2.askedAt < FORGOTTEN_MS) return true;
    return false;
  }
  /** Whether the conversation got past the failure: the same thing worked, or it went on with other things. */
  hasMovedOn(p) {
    const exp = this.experience;
    const { thread, firstStep, lastStep } = exp.actions[p.action];
    if (exp.after(p.action).length >= MOVED_ON_AFTER) return true;
    for (let s = firstStep; s < lastStep; s++) {
      for (const f of exp.traitsOf(s)) {
        const name = exp.factName(f);
        if (name.startsWith("run:") && !EVERYDAY.has(name.slice(4)) && exp.workedIn(thread, f).some((w) => w >= lastStep)) return true;
      }
    }
    return false;
  }
  get(id2) {
    return this.open.get(id2);
  }
  /** Done with it. `enough` means: do not ask anyone until twice as many sessions hit it. */
  close(q2, sessions, enough) {
    this.open.delete(q2.id);
    if (enough) for (const c of q2.causes) this.notBefore.set(c.cause, Math.max(4, sessions * 2));
  }
};
function sayQuestion(q2, seen, guess, explained) {
  return [
    `You ran into something that ${seen.sessions - 1} earlier session${seen.sessions === 2 ? "" : "s"} ran into as well, and it is not clear yet what sets it off.`,
    `Command: ${q2.command}`,
    `Error: ${q2.error}`,
    ...guess ? [`Best guess so far: ${guess}`, "If that has the right moment, leave out command, has, without and here."] : [],
    ...explained.map((e) => `Explained before, but it does not cover this: ${e}`),
    "If you know by now, explain it for the next agent:",
    "- command: the shortest command that goes wrong, such as `acme ship --fast`",
    "- has: text that must also be in it for this to happen, as it was typed",
    "- without: options, text or an earlier command that prevent it",
    "- here: true if it only happens in this folder, or the path of the folder above that it happens in",
    "- why: one sentence",
    "- fix: what to do instead, one sentence",
    "- example: a command that works",
    "If it was a slip or a bug in a throwaway script, answer oneOff. Leave out names, paths and values that only mean something in this project."
  ].join("\n");
}

// src/learning/wording.ts
function writeLesson(l, exp) {
  let what = l.subject ? l.causes[0].replace(/<(?:x|word|words)>/, l.subject) : l.causes[0];
  const saysHow = l.fix.kind === "advice" && sameWords(what, l.fix.facts[0]);
  if (saysHow) what = l.fix.facts[0];
  if (!l.trigger) return `Failed with "${what}". Not yet clear when it happens.`;
  const run2 = `\`${exp.factName(l.trigger.run).slice(4)}\``;
  const text = (t) => `with \`${t}\` in it`;
  const when = [...l.trigger.present.map((f) => sayFact(exp.factName(f), true)), ...(l.trigger.has ?? []).map(text)];
  const lacks = l.trigger.lacks ?? [];
  const said = (f) => lacks.some((t) => t.split(/[ =]/)[0] === f.slice(f.indexOf(":") + 1));
  const unless = [...l.trigger.absent.map((f) => exp.factName(f)).filter((f) => !said(f)).map((f) => sayFact(f, true)), ...lacks.map(text)];
  const cond = `${when.length ? ` ${when.join(" and ")}` : ""}${unless.length ? `, unless it runs ${unless.join(" or ")}` : ""}`;
  const seen = `Seen ${l.evidence.length} times in ${l.sessions} sessions.`;
  return [`${run2}${cond} fails: "${bare(what)}".`, l.why && sentence(l.why), !saysHow && sayFix(l, exp), seen].filter(Boolean).join(" ");
}
var bare = (text) => text.replace(/\.$/, "");
function sameWords(a, b) {
  const words3 = (s) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const [x, y] = [words3(a), words3(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both >= 4 && both >= Math.min(x.size, y.size) * 0.8;
}
var sentence = (text) => /[.!?]$/.test(text) ? text : `${text}.`;
function sayFix(l, exp) {
  const { fix } = l;
  const worked = fix.sessions > 1 ? ` (worked in ${fix.sessions} sessions)` : "";
  const run2 = l.trigger ? exp.factName(l.trigger.run).slice(4) : "";
  switch (fix.kind) {
    case "with": {
      const first = fix.facts.filter((f) => f.startsWith("after:")).map((f) => `\`${f.slice(6)}\``);
      const with_ = fix.facts.filter((f) => !f.startsWith("after:")).map((f) => sayFact(f, true));
      return `What works: ${[...with_.length ? [`run it ${with_.join(" or ")}`] : [], ...first.length ? [`run ${first.join(" or ")} first`] : []].join(", or ")}${worked}.`;
    }
    case "without":
      return `What works: ${WITHOUT[fix.facts[0]] ?? `run it without ${sayFact(fix.facts[0], false)}`}${worked}.`;
    case "first":
      return `What works: run \`${fix.facts[0].slice(4)}\` first, then repeat it${worked}.`;
    case "instead":
      return `Agents then used \`${fix.facts[0].slice(4)}\` instead of \`${run2}\`${worked}.`;
    case "told": {
      const [what, example] = fix.facts;
      const how = `${sentence(what)}${example ? ` Example: \`${example}\`.` : ""}`;
      return fix.sessions ? `What works: ${how} Seen to work in ${fix.sessions} session${fix.sessions > 1 ? "s" : ""}.` : `An agent's advice, not proven yet: ${how}`;
    }
    case "advice":
      return `The tool itself says: "${bare(fix.facts[0])}".`;
    default:
      return "The fix is not known yet.";
  }
}
var WITHOUT = {
  "shape:command kept in a variable": "write the command out, or use a function instead of a variable",
  "shape:several arguments kept in one variable": "write the arguments out where they are used",
  "shape:file from another folder": "keep the file inside the project folder and run it from there",
  "shape:unquoted wildcard": "put quotes around the wildcard",
  "shape:several arguments": "run it once per argument",
  "shape:file named without a folder": "say which folder the file is in, such as `./name`",
  "shape:inline script": "put the script in a file and run that"
};
function sayFact(fact, preposition) {
  const at = fact.indexOf(":");
  const kind = fact.slice(0, at);
  const value = fact.slice(at + 1);
  const p = preposition ? "with " : "";
  switch (kind) {
    case "option":
      return value === "-#" ? `${p}a number as option (like \`-1\`)` : `${p}\`${value}\``;
    case "after":
      return `after \`${value}\``;
    case "env":
      return `${p}\`${value}\` set`;
    case "from":
      return `${preposition ? "from " : ""}\`${value}\``;
    case "through":
      return `${preposition ? "through " : ""}\`${value}\``;
    case "shape":
      return value.startsWith("command kept") ? preposition ? "from a variable that holds several words" : value : `${p}${/^[aeiou]/.test(value) ? "an " : /^(?:several|hidden)/.test(value) ? "" : "a "}${value}`;
    case "in":
      return `${preposition ? "in " : ""}\`${value}\``;
    case "file":
      return `${p}a \`${value}\` file`;
    case "word":
      return `${p}\`${value}\``;
    default:
      return `${p}${value}`;
  }
}

// src/learning/learner.ts
var VIEWERS = new Set("cat head tail grep egrep rg sed awk less more jq echo printf wc sort uniq cut tr find ls cd".split(" "));
var MAX_TRIGGERS = 5;
var MAX_MISSED = 3;
var HOPELESS = 0.75;
var Learner = class {
  experience = new Experience();
  places = new Places();
  questions = new Questions(this.experience);
  causes = [];
  bySpecific = /* @__PURE__ */ new Map();
  byForm = /* @__PURE__ */ new Map();
  rules = /* @__PURE__ */ new Map();
  states = /* @__PURE__ */ new Map();
  byRun = /* @__PURE__ */ new Map();
  spoken = /* @__PURE__ */ new Map();
  /** Places each action looked for in vain. */
  missedBy = /* @__PURE__ */ new Map();
  /** What each conversation has been told already: cause and when. */
  told = /* @__PURE__ */ new Map();
  speakAt;
  maxWarnings;
  remindAfterMs;
  constructor(options = {}) {
    this.speakAt = options.speakAt ?? 0.5;
    this.maxWarnings = options.maxWarnings ?? 2;
    this.remindAfterMs = (options.remindAfterMinutes ?? 60) * 6e4;
  }
  /** All lessons, strongest first. Two wordings of one mistake show once. */
  lessons() {
    const out = [];
    const order = [...this.rules.values()].map((r) => r.lesson).sort((a, b) => rank(b) - rank(a));
    for (const l of order) if (l.stage !== "confirmed" || !out.some((o) => o.stage === "confirmed" && sameFailures(o, l))) out.push(l);
    return [...out, ...this.places.all().map(asLesson).sort((a, b) => rank(b) - rank(a))];
  }
  lesson(id2) {
    const place = this.places.get(id2);
    return place ? asLesson(place) : this.rules.get(id2)?.lesson;
  }
  /** What past sessions have to say about an action that is about to run. */
  advise(action) {
    const { shown, said, missing } = this.match(action);
    if (shown.length || missing.length) {
      const thread = action.thread ?? action.session;
      this.spoken.set(action.id, [...shown.map((h) => h.rule.lesson.id), ...missing.map((p) => p.id)]);
      const told = this.told.get(thread) ?? this.told.set(thread, /* @__PURE__ */ new Map()).get(thread);
      for (const c of [...said, ...missing.map((p) => p.id)]) told.set(c, action.startedAt);
    }
    return asWarnings(shown, missing);
  }
  /** The same, for somebody who only asks. It is not remembered as said, nor judged by what happens next. */
  check(action) {
    const { shown, missing } = this.match(action);
    return asWarnings(shown, missing);
  }
  match(action) {
    const { steps, described } = describeAction(action);
    const thread = action.thread ?? action.session;
    const hits = [];
    const seen = /* @__PURE__ */ new Set();
    for (const step of described) {
      for (const run2 of step.runs) {
        for (const rule of this.byRun.get(run2) ?? []) {
          if (seen.has(rule) || !rule.lesson.trigger || !wouldMatch(this.experience, step, rule.lesson.trigger)) continue;
          if (!this.speaks(rule, action.project, thread, action.startedAt)) continue;
          seen.add(rule);
          hits.push({ rule, confidence: rule.lesson.trigger.precision });
        }
      }
    }
    hits.sort((a, b) => rank(b.rule.lesson) - rank(a.rule.lesson));
    const shown = [];
    const said = [];
    for (const h of hits) {
      const repeats = shown.some((s) => sameFailures(s.rule.lesson, h.rule.lesson));
      if (!repeats && shown.length < this.maxWarnings) shown.push(h);
      if (repeats || shown.includes(h)) said.push(h.rule.cause);
    }
    const missing = this.places.missing(looksOf(action, steps), action.project, action.startedAt).filter((p) => !this.wasTold(thread, p.id, action.startedAt)).slice(0, this.maxWarnings - shown.length);
    return { shown, said, missing };
  }
  /** Whether the agent has this in its conversation now, until that grows long. */
  wasTold(thread, what, now4) {
    const at = this.told.get(thread)?.get(what);
    return at !== void 0 && now4 - at < this.remindAfterMs;
  }
  speaks(rule, project, thread, now4) {
    const { lesson } = rule;
    if (lesson.stage !== "confirmed" || !lesson.trigger) return false;
    if (lesson.project !== null && lesson.project !== project) return false;
    if (this.wasTold(thread, rule.cause, now4)) return false;
    const here = lesson.trigger.byProject.get(project);
    if (here && here.wrong >= 1.5 && here.right < here.wrong) return false;
    return !this.workedFor(thread, lesson.trigger);
  }
  workedFor(thread, trigger) {
    return this.experience.workedIn(thread, trigger.run).some((s) => !this.experience.isMuted(s) && matches(this.experience, s, trigger));
  }
  /** Whether an action threw away the errors of every step a lesson is about. */
  isUnknown(action, trigger) {
    const { firstStep, lastStep } = this.experience.actions[action];
    let some = false;
    for (let s = firstStep; s < lastStep; s++) {
      if (!matches(this.experience, s, trigger)) continue;
      if (!this.experience.isMuted(s)) return false;
      some = true;
    }
    return some;
  }
  triggerMatches(action, trigger) {
    const { firstStep, lastStep } = this.experience.actions[action];
    for (let s = firstStep; s < lastStep; s++) if (matches(this.experience, s, trigger)) return true;
    return false;
  }
  /** Learn from a finished action. */
  observe(action) {
    const { steps, described } = describeAction(action);
    const programs = new Set(steps.map((s) => s.program));
    const lines = action.report === "blocked" || action.report === "declined" ? [] : errorLines(action.output, action.command ?? "", programs, action.report === "failed" && action.command === void 0);
    const verdict = judge(action, steps, lines);
    const surprise = this.experience.surprise(described, verdict);
    const causes = /* @__PURE__ */ new Set();
    const printed = /* @__PURE__ */ new Map();
    if (verdict === "mistake" || verdict === "unsure") {
      for (const l of lines) if (l.kind === "tool") for (const c of this.causesOf(l).map((id2) => this.causes[id2].joined)) {
        causes.add(c);
        if (!printed.has(c)) printed.set(c, l.text);
        const advice = this.causes[c].advice;
        if (l.advice) advice.set(l.advice, (advice.get(l.advice) ?? 0) + 1);
      }
      const names2 = programs.size ? programs : /* @__PURE__ */ new Set([action.tool]);
      if (verdict === "mistake") {
        for (const c of causes) {
          const cause = this.causes[c];
          cause.failures++;
          for (const p of names2) cause.programs.set(p, (cause.programs.get(p) ?? 0) + 1);
        }
      } else {
        for (const c of [...causes]) if (!this.couldBeFrom(this.causes[c], names2)) causes.delete(c);
      }
    }
    const repeat = verdict === "mistake" && this.isRepeat(causes, action.session);
    const index = this.experience.add(
      { id: action.id, session: action.session, thread: action.thread ?? action.session, project: action.project, at: action.endedAt, verdict, causes: [...causes] },
      described
    );
    const spoken = this.spoken.get(action.id) ?? [];
    this.settleWarnings(action, causes, index);
    const missed = this.places.observe(action, steps, action.thread ?? action.session);
    if (missed.length) this.missedBy.set(action.id, missed.map((p) => p.id));
    for (const p of missed) if (spoken.includes(p.id)) p.right++;
    const learned = missed.filter(isKnown).map((p) => p.id);
    for (const c of causes) {
      if (this.causes[c].joined === c && this.causes[c].failures > 0 && this.saysMore(c, index)) learned.push(...this.learn(c, action.endedAt));
    }
    if (verdict === "mistake" && printed.size) {
      this.questions.wonder({ action: index, causes: [...printed].map(([cause, error]) => ({ cause, error: error.slice(0, 240) })), command: flat(action.command ?? action.tool).slice(0, 300), at: action.endedAt });
    }
    return { verdict, hidden: verdict === "unsure" && [...causes].some((c) => this.causes[c].failures > 0), surprise, causedBy: [...this.lessonsFor(this.experience.actions[index].causes), ...missed.map((p) => p.id)], learned, repeat: repeat || missed.some((p) => p.misses[0].session !== action.session) };
  }
  /** Whether another session failed this way before. "Not found: X" repeats only when it was X again. */
  isRepeat(causes, session) {
    for (const id2 of causes) {
      const cause = this.causes[id2];
      if (cause.subject === null && [...cause.special].some((c) => causes.has(this.causes[c].joined))) continue;
      if (this.failuresOf(cause).some((a) => this.experience.actions[a].session !== session)) return true;
    }
    return false;
  }
  /**
   * What to ask the agent in this conversation, if anything. Only about its own
   * failure, only when others had it too, and only while the brain cannot
   * explain it.
   */
  ask(thread, now4) {
    const q2 = this.questions.next(thread, now4, (p) => this.worthAsking(p));
    if (!q2) return null;
    const cause = this.causes[this.causes[q2.cause].joined];
    const seen = this.failuresOf(cause);
    const guess = [...this.rules.values()].find((r) => r.cause === cause.id && r.lesson.stage === "confirmed" && this.triggerMatches(q2.action, r.lesson.trigger));
    if (guess) q2.guess = { run: guess.lesson.trigger.run, present: guess.lesson.trigger.present, absent: guess.lesson.trigger.absent };
    const explained = [...this.rules.values()].filter((r) => r.cause === cause.id && r !== guess && r.lesson.why !== null && r.lesson.stage === "confirmed" && [null, this.experience.actions[q2.action].project].includes(r.lesson.project)).map((r) => r.lesson.text);
    return { id: q2.id, thread, action: this.experience.actions[q2.action].id, error: q2.error, cause: cause.id, text: sayQuestion(q2, { times: seen.length, sessions: this.sessionsOf(seen) }, guess?.lesson.text ?? null, explained) };
  }
  /** Which cause of a failure to ask about and how many sessions it has cost, if anything is unclear. */
  worthAsking(p) {
    const own = new Set(p.causes.map((c) => this.causes[c.cause].joined));
    for (const r of this.rules.values()) {
      const { stage, trigger, fix, why } = r.lesson;
      if (own.has(r.cause) && stage === "confirmed" && trigger && (why !== null || isSolved(fix)) && this.triggerMatches(p.action, trigger)) return null;
    }
    let best = null;
    for (const id2 of own) {
      const cause = this.causes[id2];
      const sessions = this.sessionsOf(this.failuresOf(cause));
      const isGeneral = cause.subject === null && [...cause.special].some((c) => own.has(this.causes[c].joined));
      if (sessions < (isGeneral ? 3 : 2)) continue;
      const order = isGeneral ? 0 : sessions;
      if (!best || order > best.order) best = { cause: id2, sessions, order };
    }
    return best;
  }
  /**
   * Take an agent's answer. It becomes a lesson only when its condition fits
   * the failure and not what usually works; the fix stays "advice" until a
   * session shows it working.
   */
  explain(questionId, e, now4) {
    const q2 = this.questions.get(questionId);
    if (!q2) return { accepted: false, reason: "That question is closed." };
    const cause = this.causes[this.causes[q2.cause].joined];
    const all = this.failuresOf(cause);
    if (e.oneOff) {
      this.questions.close(q2, this.sessionsOf(all), true);
      return { accepted: true };
    }
    const misfit = (reason) => {
      const again = ++q2.misfits < 2;
      if (!again) this.questions.close(q2, this.sessionsOf(all), true);
      return { accepted: false, reason, again };
    };
    const [why, fix, example] = [clean(e.why), clean(e.fix), clean(e.example)];
    if (!why && !fix) return misfit("Say why it goes wrong or what to do instead.");
    const condition = !e.command && q2.guess ? q2.guess : conditionOf(this.experience, q2.action, e);
    if (typeof condition === "string") return misfit(condition);
    const { project } = this.experience.actions[q2.action];
    const told = { ...condition, id: `a${q2.id.slice(1)}`, project, why, fix, example, remedy: remedyOf(this.experience, condition, example) };
    const { trigger } = this.scope(told, all, now4);
    if (trigger.precision < this.speakAt) {
      return misfit(`That also fits what ${trigger.wrong} other${trigger.wrong === 1 ? " agent" : " agents"} ran without this error. Add what is different about the one that failed.`);
    }
    this.questions.close(q2, this.sessionsOf(all), false);
    cause.told.push(told);
    this.learn(cause.id, now4);
    return { accepted: true, lessonId: told.id };
  }
  /** What to keep of an answer to a question that is still open. */
  keep(questionId, explanation) {
    const q2 = this.questions.get(questionId);
    if (!q2) return null;
    const name = (f) => this.experience.factName(f);
    const guess = q2.guess && { run: name(q2.guess.run), present: q2.guess.present.map(name), absent: q2.guess.absent.map(name) };
    return { action: this.experience.actions[q2.action].id, error: q2.error, explanation, guess };
  }
  /** Learn a kept answer again. False when the failure it is about is no longer known. */
  relearn(kept, now4) {
    const action = this.experience.actions.findIndex((a) => a.id === kept.action);
    if (action < 0) return false;
    const { causes } = this.experience.actions[action];
    const own = causes.map((c) => this.causes[this.causes[c].joined]);
    const cause = own.find((c) => c.subject !== null && kept.error.includes(c.subject)) ?? own[0];
    if (!cause) return false;
    const fact = (n) => this.experience.intern(n);
    const guess = kept.guess && { run: fact(kept.guess.run), present: kept.guess.present.map(fact), absent: kept.guess.absent.map(fact) };
    const q2 = this.questions.reopen({ action, causes: [{ cause: cause.id, error: kept.error }], command: "", at: now4 }, cause.id, kept.error, guess, now4);
    return this.explain(q2.id, kept.explanation, now4).accepted;
  }
  failuresOf(cause) {
    return [...new Set(cause.members.flatMap((m) => this.experience.withCause(m)))].sort((a, b) => a - b);
  }
  sessionsOf(actions) {
    return new Set(actions.map((a) => this.experience.actions[a].session)).size;
  }
  /** Which failures an explanation covers, in which project it holds, and how well. */
  scope(told, failures, now4) {
    const exp = this.experience;
    const fits = failures.filter((a) => this.triggerMatches(a, told));
    const from = new Set(fits.map((a) => exp.actions[a].project));
    const project = from.size === 1 ? [...from][0] : isPrivate(exp, told) ? told.project : null;
    const inScope = (a) => project === null || exp.actions[a].project === project;
    const covered = fits.filter(inScope);
    return { covered, project, trigger: measure(exp, told, covered, { inScope, now: now4 }) };
  }
  /**
   * Whether one more failure can change a lesson. An agent that fails the same
   * way for the tenth time tells nothing new; another agent does.
   */
  saysMore(causeId, action) {
    const cause = this.causes[causeId];
    const { thread } = this.experience.actions[action];
    const isNew = !cause.threads.has(thread);
    cause.threads.add(thread);
    cause.hits++;
    return isNew || cause.hits <= 8 || cause.hits % 25 === 0;
  }
  /** Lessons about any of these causes. */
  lessonsFor(causes) {
    const set = new Set(causes.map((c) => this.causes[c].joined));
    return [...this.rules.values()].filter((r) => set.has(r.cause)).map((r) => r.lesson.id);
  }
  /**
   * A success that shows a known error is a hidden failure, unless the command
   * only printed a file or log that contains it.
   */
  couldBeFrom(cause, programs) {
    if (cause.failures === 0) return ![...programs].every((p) => VIEWERS.has(p));
    return [...programs].some((p) => !VIEWERS.has(p) && (cause.programs.get(p) ?? 0) >= cause.failures * 0.4);
  }
  /** The general cause of a line and, when it names something, the specific one. */
  causesOf(line) {
    const out = [this.generalCause(line)];
    const { about } = this.causes[out[0]];
    if (line.subject && about.size < 50) about.add(line.subject);
    if (line.subject && /^[^\s/]{2,}$/.test(line.subject)) {
      const key = `${line.cause}\0${line.subject}`;
      let id2 = this.bySpecific.get(key);
      if (id2 === void 0) {
        id2 = this.newCause(line, line.subject);
        this.bySpecific.set(key, id2);
      } else this.count(id2, line.cause);
      this.causes[out[0]].special.add(id2);
      out.push(id2);
    }
    return out;
  }
  generalCause(line) {
    const known = this.byForm.get(line.cause);
    if (known !== void 0) {
      this.count(known, line.cause);
      return known;
    }
    const tokens = causeTokens(line.cause);
    let best = -1;
    let bestScore = 0.75;
    for (const c of this.causes) {
      if (c.subject !== null) continue;
      const score = similarity(tokens, c.tokens);
      if (score > bestScore) best = c.id, bestScore = score;
    }
    const id2 = best >= 0 ? best : this.newCause(line, null);
    this.byForm.set(line.cause, id2);
    if (best >= 0) this.count(id2, line.cause);
    return id2;
  }
  newCause(line, subject) {
    const id2 = this.causes.length;
    this.causes.push({
      id: id2,
      forms: /* @__PURE__ */ new Map([[line.cause, 1]]),
      tokens: causeTokens(line.cause),
      subject,
      programs: /* @__PURE__ */ new Map(),
      failures: 0,
      advice: /* @__PURE__ */ new Map(),
      named: line.program,
      about: /* @__PURE__ */ new Set(),
      threads: /* @__PURE__ */ new Set(),
      hits: 0,
      special: /* @__PURE__ */ new Set(),
      members: [id2],
      joined: id2,
      told: []
    });
    return id2;
  }
  count(id2, form) {
    const f = this.causes[this.causes[id2].joined].forms;
    f.set(form, (f.get(form) ?? 0) + 1);
  }
  /** Warnings meet reality: being wrong weakens a lesson, being right restores it. */
  settleWarnings(action, causes, index) {
    const spoken = new Set(this.spoken.get(action.id));
    this.spoken.delete(action.id);
    for (const id2 of spoken) {
      const rule = this.rules.get(id2);
      if (!rule) continue;
      const { state } = rule;
      if (causes.has(rule.cause)) {
        rule.lesson.right = ++state.right;
        state.missed = 0;
      } else if (rule.lesson.trigger && this.isUnknown(index, rule.lesson.trigger)) {
        continue;
      } else {
        rule.lesson.wrong = ++state.wrong;
        state.missed++;
        this.learn(rule.cause, action.endedAt);
      }
    }
    for (const rule of this.rules.values()) {
      if (rule.state.missed >= MAX_MISSED && !spoken.has(rule.lesson.id) && causes.has(rule.cause) && rule.lesson.trigger && this.triggerMatches(index, rule.lesson.trigger)) rule.state.missed = MAX_MISSED - 1;
    }
  }
  /** Rebuild the lessons about one cause from everything seen so far. */
  learn(causeId, now4) {
    const cause = this.causes[causeId];
    const exp = this.experience;
    const same = new Set(cause.members);
    const all = this.failuresOf(cause);
    const sessions = new Set(all.map((a) => exp.actions[a].session));
    const projects = new Set(all.map((a) => exp.actions[a].project));
    const project = projects.size === 1 ? [...projects][0] : null;
    const advice = mostCommon(cause.advice, 2);
    const base = {
      project,
      causes: [...cause.forms.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 4),
      subject: cause.subject,
      why: null
    };
    const isMissing = /command not found: <word>/.test(base.causes[0]);
    const rejected = /\b(?:unknown|unrecognized|invalid|illegal|unsupported|unexpected)\b/i.test(base.causes[0]) ? cause.subject : null;
    const changed = [];
    const had = new Set([...this.rules.values()].filter((r) => r.cause === causeId && r.lesson.why === null).map((r) => r.lesson.id));
    const seed = `c${causeId}`;
    const noteOnly = () => {
      for (const id2 of had) if (id2 !== seed) this.drop(id2);
      this.put(seed, causeId, { ...base, stage: "tentative", trigger: null, fix: UNKNOWN_FIX, evidence: all, sessions: sessions.size });
      return [seed];
    };
    if (sessions.size < 2) return noteOnly();
    let left = all;
    for (const t of cause.members.flatMap((m) => this.causes[m].told)) {
      const { covered, project: home, trigger } = this.scope(t, all, now4);
      const known = this.states.get(t.id);
      const seen = this.sessionsOf(covered);
      const speaks = seen >= 2 && trigger.precision >= this.speakAt && (known?.missed ?? 0) < MAX_MISSED;
      const proof = proofOf(exp, t, covered, same);
      const refuted = !t.fix || proof.failed >= 2 && proof.failed >= proof.worked;
      this.put(t.id, causeId, {
        ...base,
        project: home,
        why: t.why,
        stage: speaks ? "confirmed" : known?.confirmed ? "quiet" : "tentative",
        trigger,
        fix: refuted ? UNKNOWN_FIX : { kind: "told", facts: [t.fix, t.example], sessions: proof.worked },
        evidence: covered,
        sessions: seen
      });
      if (!speaks) continue;
      changed.push(t.id);
      const gone = new Set(covered);
      left = left.filter((a) => !gone.has(a));
    }
    const explained = changed.length;
    if (explained && this.sessionsOf(left) < 3) {
      for (const id2 of had) this.drop(id2);
      return changed;
    }
    const about = new Set([...cause.about].map((s) => s.replace(/^.*\//, "")));
    const varied = cause.subject === null && about.size >= 2 && isNotThere(base.causes[0]);
    if (cause.subject === null && isNotThere(base.causes[0]) && !base.causes[0].includes("<words>") && cause.about.size >= 3 && cause.about.size >= Math.min(all.length, 50) * 0.3) return noteOnly();
    if ([...cause.special].some((c) => exp.withCause(c).length >= all.length * (varied ? 0.5 : 0.8))) {
      for (const id2 of had) this.drop(id2);
      return changed;
    }
    const skip = /* @__PURE__ */ new Set();
    const subjects = new Set(cause.subject ? [cause.subject] : about.size === 1 ? about : []);
    const verb = /(?:failed|unable) to (\w+)|(?:could not|cannot|can't) (\w+)/i.exec([...cause.forms.keys()][0])?.slice(1).find(Boolean) ?? null;
    for (let n = 0; n < MAX_TRIGGERS; n++) {
      const trigger = findTrigger(exp, {
        failures: left,
        inScope: (a) => project === null || exp.actions[a].project === project,
        now: now4,
        subjects,
        // What is left over after the main pattern needs more to go on.
        minSessions: n + explained === 0 ? 2 : 3,
        namedProgram: cause.named === "shell" ? null : cause.named,
        beforeStart: cause.named === "shell",
        verb,
        aboutOptions: /\b(?:option|argument|usage|flag)/i.test(base.causes[0]),
        skip
      });
      if (!trigger) {
        if (!changed.length) return noteOnly();
        break;
      }
      const program = exp.factName(trigger.run).slice(4).split(" ")[0];
      let id2 = `${seed}:${program}`;
      for (let k = 2; changed.includes(id2); k++) id2 = `${seed}:${program}.${k}`;
      const covered = left.filter((a) => this.triggerMatches(a, trigger));
      const known = this.states.get(id2);
      const before2 = known?.confirmed;
      const vague = varied && !trigger.present.length && !trigger.absent.length;
      const fix = findFix(exp, covered, trigger, same, advice, { rejected, isMissing });
      const hopeless = trigger.precision >= HOPELESS && trigger.sessions >= 3;
      const empty = !hopeless && fix.kind === "unknown" && !isMissing && exp.factName(trigger.run) === `run:${program}` && !trigger.present.length && !trigger.absent.length;
      const speaks = !vague && !empty && trigger.precision >= this.speakAt && (known?.missed ?? 0) < MAX_MISSED;
      if (!speaks) skip.add(program);
      if (!speaks && !before2 && changed.length) continue;
      const from = new Set(covered.map((a) => exp.actions[a].project));
      this.put(id2, causeId, {
        ...base,
        project: from.size === 1 ? [...from][0] : null,
        stage: speaks ? "confirmed" : before2 ? "quiet" : "tentative",
        trigger,
        fix: speaks || before2 ? fix : UNKNOWN_FIX,
        evidence: covered,
        sessions: trigger.sessions
      });
      changed.push(id2);
      const gone = new Set(covered);
      left = left.filter((a) => !gone.has(a));
    }
    for (const id2 of had) if (!changed.includes(id2)) this.drop(id2);
    const twin = this.twinOf(causeId);
    return twin === null ? changed : this.join(Math.min(causeId, twin), Math.max(causeId, twin), now4);
  }
  /** Another cause that strikes under exactly the same condition. */
  twinOf(causeId) {
    const own = [...this.rules.values()].filter((r) => r.cause === causeId && r.lesson.why === null);
    const mine = new Set(own.map((r) => this.condition(r)).filter((c) => c !== null));
    if (!mine.size || this.causes[causeId].subject !== null) return null;
    for (const r of this.rules.values()) {
      if (r.cause === causeId || r.lesson.why !== null || this.causes[r.cause].subject !== null || this.causes[r.cause].named !== this.causes[causeId].named) continue;
      const theirs = this.condition(r);
      if (theirs !== null && mine.has(theirs)) return r.cause;
    }
    return null;
  }
  /** What sets a lesson off, apart from where: program and telling facts. */
  condition(rule) {
    const t = rule.lesson.trigger;
    const telling = (t?.present ?? []).map((f) => this.experience.factName(f)).filter((n) => !n.startsWith("in:"));
    return telling.length ? `${this.experience.factName(t.run).split(" ")[0]} ${telling.sort().join(" ")}` : null;
  }
  /** Two wordings of one mistake become one cause, with all the evidence. */
  join(into, from, now4) {
    const a = this.causes[into];
    const b = this.causes[from];
    for (const m of b.members) this.causes[m].joined = into;
    a.members.push(...b.members);
    a.failures += b.failures;
    for (const key of ["forms", "programs", "advice"]) for (const [k, n] of b[key]) a[key].set(k, (a[key].get(k) ?? 0) + n);
    for (const r of [...this.rules.values()]) if (r.cause === from) this.drop(r.lesson.id);
    return this.learn(into, now4);
  }
  put(id2, cause, l) {
    const state = this.states.get(id2) ?? this.states.set(id2, { right: 0, wrong: 0, missed: 0, confirmed: false }).get(id2);
    if (l.stage === "confirmed") state.confirmed = true;
    this.unindex(id2);
    const lesson = {
      ...l,
      id: id2,
      evidence: l.evidence.map((a) => this.experience.actions[a].id),
      text: "",
      right: state.right,
      wrong: state.wrong
    };
    lesson.text = writeLesson(lesson, this.experience);
    const rule = { lesson, cause, state };
    this.rules.set(id2, rule);
    if (lesson.trigger && lesson.stage === "confirmed") {
      const run2 = this.experience.factName(lesson.trigger.run);
      (this.byRun.get(run2) ?? this.byRun.set(run2, []).get(run2)).push(rule);
    }
  }
  drop(id2) {
    this.unindex(id2);
    this.rules.delete(id2);
  }
  unindex(id2) {
    const old = this.rules.get(id2);
    if (!old?.lesson.trigger) return;
    const run2 = this.experience.factName(old.lesson.trigger.run);
    const list = this.byRun.get(run2);
    if (list) this.byRun.set(run2, list.filter((r) => r !== old));
  }
  /** Whether an action's output showed the cause a lesson is about. */
  showsCause(actionId, lessonId) {
    if (this.missedBy.get(actionId)?.includes(lessonId)) return true;
    const rule = this.rules.get(lessonId);
    const a = this.experience.actions.find((x) => x.id === actionId);
    return Boolean(rule && a?.causes.some((c) => this.causes[c].joined === rule.cause));
  }
};
var asWarnings = (shown, missing) => [
  ...shown.map((h) => ({ lessonId: h.rule.lesson.id, text: h.rule.lesson.text, confidence: h.confidence })),
  ...missing.map((p) => ({ lessonId: p.id, text: sayPlace(p), confidence: placeBelief(p) }))
];
var placeBelief = (p) => (p.misses.length + 1) / (p.misses.length + 2);
function asLesson(p) {
  const projects = new Set(p.misses.map((m) => m.project));
  const found = bestFind(p);
  return {
    id: p.id,
    stage: isKnown(p) ? "confirmed" : "tentative",
    project: projects.size === 1 ? [...projects][0] : null,
    causes: ["it is not there"],
    subject: p.path,
    trigger: null,
    why: null,
    fix: found ? { kind: "instead", facts: [found[0]], sessions: found[1].size } : UNKNOWN_FIX,
    text: sayPlace(p),
    evidence: p.misses.map((m) => m.action),
    sessions: new Set(p.misses.map((m) => m.session)).size,
    right: p.right,
    wrong: 0
  };
}
var isSolved = (fix) => (fix.kind === "with" || fix.kind === "without") && fix.sessions >= 3;
function rank(l) {
  return (l.stage === "confirmed" ? 1e3 : 0) + (l.why !== null ? 500 : 0) + l.sessions + (l.trigger?.precision ?? 0) + (l.subject ? 0.1 : 0);
}
function sameFailures(a, b) {
  const small = a.evidence.length < b.evidence.length ? a : b;
  const large = new Set((small === a ? b : a).evidence);
  return small.evidence.filter((id2) => large.has(id2)).length >= small.evidence.length * 0.6;
}
function causeTokens(cause) {
  return new Set(cause.toLowerCase().match(/[a-z]{2,}/g) ?? []);
}
function similarity(a, b) {
  let both = 0;
  for (const t of a) if (b.has(t)) both++;
  const small = Math.min(a.size, b.size);
  const jaccard = both / (a.size + b.size - both || 1);
  return small >= 5 && both === small ? 0.95 : jaccard;
}
function mostCommon(counts, min) {
  let best = null;
  let n = min - 1;
  for (const [k, v] of counts) if (v > n) best = k, n = v;
  return best;
}

// src/learning/readers/shared.ts
function keepOutput(output, failed) {
  if (failed) {
    return redactLog(output.length < 6e3 ? output : `${output.slice(0, 3e3)}
${output.slice(-3e3)}`);
  }
  const lines = [];
  let last = -10;
  output.split("\n").forEach((l, i) => {
    if (mayComplain(l)) {
      lines.push(l.trim().slice(0, 300));
      last = i;
    } else if (i - last <= 4 && (mayAdvise(l) || lines[lines.length - 1]?.endsWith(":"))) lines.push(l.trim().slice(0, 300));
  });
  const kept = lines.length > 16 ? [...lines.slice(0, 8), ...lines.slice(-8)] : lines;
  return kept.length ? redactLog(kept.join("\n")) : "";
}
function keepReason(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return redactLog(lines.slice(0, 3).map((l) => l.slice(0, 300)).join("\n"));
}
function keepCommand(command) {
  return redactLog(command.length < 8e3 ? command : command.slice(0, 8e3));
}
function asText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c) => c && typeof c === "object" && typeof c.text === "string" ? c.text : "").join(" ");
}

// src/learning/readers/claude-code.ts
var CALLERS = 2e3;
var ClaudeCodeReader = class {
  constructor(projectOf) {
    this.projectOf = projectOf;
  }
  projectOf;
  open = /* @__PURE__ */ new Map();
  done = /* @__PURE__ */ new Set();
  /** Who made the latest calls to connected tools, by the id of the call. */
  callers = /* @__PURE__ */ new Map();
  /** Feed one line. Returns the actions it completed. */
  push(line) {
    if (!line.includes('"tool_')) return [];
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      return [];
    }
    const content = d.message?.content;
    if (!Array.isArray(content)) return [];
    const at = Date.parse(d.timestamp ?? "");
    const out = [];
    for (const b of content) {
      if (!b || typeof b !== "object") continue;
      if (b.type === "tool_use" && b.id && !this.done.has(b.id) && !this.open.has(b.id)) {
        const input = b.input ?? {};
        const folder = typeof d.cwd === "string" ? d.cwd : null;
        this.open.set(b.id, {
          id: b.id,
          agent: "claude-code",
          session: String(d.sessionId ?? ""),
          thread: String(d.agentId ?? d.sessionId ?? ""),
          project: folder ? this.projectOf(folder) : "",
          folder,
          tool: b.name === "Bash" ? "bash" : String(b.name),
          command: b.name === "Bash" ? keepCommand(String(input.command ?? "")) : void 0,
          filePath: typeof input.file_path === "string" ? input.file_path : void 0,
          startedAt: at
        });
        if (String(b.name).startsWith("mcp__")) {
          this.callers.set(b.id, { conversation: String(d.sessionId ?? ""), thread: String(d.agentId ?? d.sessionId ?? "") });
          if (this.callers.size > CALLERS) this.callers.delete(this.callers.keys().next().value);
        }
      } else if (b.type === "tool_result" && this.open.has(b.tool_use_id)) {
        const call = this.open.get(b.tool_use_id);
        this.open.delete(b.tool_use_id);
        this.done.add(b.tool_use_id);
        const text = asText(b.content);
        const extra = d.toolUseResult && typeof d.toolUseResult === "object" ? d.toolUseResult : {};
        const report = b.is_error ? whyRefused(text) : "ok";
        const code = /^Exit code (\d+)/.exec(text);
        const isPrivate2 = call.tool.startsWith("mcp__");
        out.push({
          ...call,
          endedAt: Number.isFinite(at) ? at : call.startedAt,
          report,
          exitCode: code ? Number(code[1]) : report === "ok" ? 0 : null,
          benign: Boolean(extra.returnCodeInterpretation),
          hiddenFailure: extra.hiddenRunFailure === "other",
          output: isPrivate2 ? report === "failed" ? keepReason(text) : "" : keepOutput(text.replace(/^Exit code \d+\n?/, ""), report === "failed")
        });
      }
    }
    return out;
  }
  /**
   * Who made this call to a connected tool. Claude Code writes a call to its log
   * only when it is over, so this is not known while the call runs.
   */
  caller(callId) {
    return this.callers.get(callId) ?? null;
  }
};
function whyRefused(text) {
  const head = text.slice(0, 300);
  if (/PreToolUse|denied by a built-in|safety check denied|denied by the .{0,40}classifier|hook (?:blocked|error)/i.test(head)) return "blocked";
  if (/doesn't want|user rejected|rejected by the user|interrupted/i.test(head)) return "declined";
  return "failed";
}

// src/service/learning.ts
init_lifecycle();

// src/service/journal.ts
var import_node_fs13 = require("fs");
var import_node_path11 = require("path");
var import_node_readline = require("readline");
var Journal = class {
  constructor(dir) {
    this.dir = dir;
  }
  dir;
  file(at) {
    return (0, import_node_path11.join)(this.dir, `${new Date(at).toISOString().slice(0, 7)}.jsonl`);
  }
  months() {
    return (0, import_node_fs13.existsSync)(this.dir) ? (0, import_node_fs13.readdirSync)(this.dir).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort() : [];
  }
  append(entries) {
    if (!entries.length) return;
    (0, import_node_fs13.mkdirSync)(this.dir, { recursive: true, mode: 448 });
    const byFile = /* @__PURE__ */ new Map();
    for (const e of entries) {
      const f = this.file(e.at);
      (byFile.get(f) ?? byFile.set(f, []).get(f)).push(JSON.stringify(e));
    }
    for (const [f, lines] of byFile) (0, import_node_fs13.appendFileSync)(f, `${lines.join("\n")}
`, { mode: 384 });
  }
  /** Everything still kept, oldest first. A damaged line is skipped. */
  async *entries() {
    for (const f of this.months()) {
      for await (const line of (0, import_node_readline.createInterface)({ input: (0, import_node_fs13.createReadStream)((0, import_node_path11.join)(this.dir, f)), crlfDelay: Infinity })) {
        if (!line) continue;
        try {
          yield JSON.parse(line);
        } catch {
        }
      }
    }
  }
  state() {
    try {
      const s = JSON.parse((0, import_node_fs13.readFileSync)((0, import_node_path11.join)(this.dir, "state.json"), "utf8"));
      return { offsets: s.offsets ?? {}, liveSince: s.liveSince ?? null };
    } catch {
      return { offsets: {}, liveSince: null };
    }
  }
  saveState(s) {
    (0, import_node_fs13.mkdirSync)(this.dir, { recursive: true, mode: 448 });
    const f = (0, import_node_path11.join)(this.dir, "state.json");
    (0, import_node_fs13.writeFileSync)(`${f}.tmp`, JSON.stringify(s), { mode: 384 });
    (0, import_node_fs13.renameSync)(`${f}.tmp`, f);
    (0, import_node_fs13.chmodSync)(f, 384);
  }
  /** Drop whole months that ended before this moment. */
  trim(before2) {
    const oldest = new Date(before2).toISOString().slice(0, 7);
    for (const f of this.months()) if (f.slice(0, 7) < oldest) (0, import_node_fs13.rmSync)((0, import_node_path11.join)(this.dir, f));
  }
  erase() {
    for (const f of [...this.months(), "state.json"]) (0, import_node_fs13.rmSync)((0, import_node_path11.join)(this.dir, f), { force: true });
  }
};

// src/service/learning.ts
init_projects();

// src/service/session-logs.ts
var import_promises = require("fs/promises");
var import_node_os7 = require("os");
var import_node_path12 = require("path");
var CHUNK = 1024 * 1024;
function claudeLogsDir() {
  return (0, import_node_path12.join)(process.env.CLAUDE_CONFIG_DIR || (0, import_node_path12.join)((0, import_node_os7.homedir)(), ".claude"), "projects");
}
var SessionLogs = class {
  constructor(dir, offsets = {}) {
    this.dir = dir;
    this.offsets = offsets;
  }
  dir;
  offsets;
  /** Every log file, oldest change first. */
  async files() {
    const out = [];
    const walk2 = async (dir) => {
      const entries = await (0, import_promises.readdir)(dir, { withFileTypes: true }).catch(() => []);
      await Promise.all(
        entries.map(async (e) => {
          const path = (0, import_node_path12.join)(dir, e.name);
          if (e.isDirectory()) return walk2(path);
          if (!e.isFile() || !e.name.endsWith(".jsonl")) return;
          const s = await (0, import_promises.stat)(path).catch(() => null);
          if (s) out.push({ path, size: s.size, changedAt: s.mtimeMs });
        })
      );
    };
    await walk2(this.dir);
    return out.sort((a, b) => a.changedAt - b.changedAt);
  }
  /**
   * Read what was added since last time. A line without its end stays for the
   * next round. Files last changed before `since` are marked as read, unopened.
   */
  async read(onLine, since = 0, onFile) {
    const files = await this.files();
    const here = new Set(files.map((f) => f.path));
    let changed = false;
    for (const path of Object.keys(this.offsets)) {
      if (!here.has(path)) {
        delete this.offsets[path];
        changed = true;
      }
    }
    let done = 0;
    for (const f of files) {
      const from = this.offsets[f.path] ?? 0;
      if (f.changedAt < since && this.offsets[f.path] === void 0) this.offsets[f.path] = f.size;
      else if (f.size !== from) this.offsets[f.path] = await this.readFile(f.path, f.size < from ? 0 : from, onLine).catch(() => from);
      changed ||= this.offsets[f.path] !== from;
      onFile?.(++done, files.length);
    }
    return changed;
  }
  async readFile(path, from, onLine) {
    const file = await (0, import_promises.open)(path, "r");
    try {
      let at = from;
      let rest = [];
      let restSize = 0;
      for (; ; ) {
        const { buffer, bytesRead } = await file.read(Buffer.allocUnsafe(CHUNK), 0, CHUNK, at + restSize);
        if (!bytesRead) return at;
        let chunk = buffer.subarray(0, bytesRead);
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10)) {
          const line = rest.length ? Buffer.concat([...rest, chunk.subarray(0, end)]) : chunk.subarray(0, end);
          at += line.length + 1;
          rest = [];
          restSize = 0;
          onLine(line.toString("utf8"));
          chunk = chunk.subarray(end + 1);
        }
        if (chunk.length) {
          rest.push(chunk);
          restSize += chunk.length;
        }
      }
    } finally {
      await file.close();
    }
  }
};

// src/service/learning.ts
var EVERY_MS = 5e3;
var SLICE_MS = 20;
var DAY3 = 864e5;
var KEEP_DAYS = 90;
var TOGETHER_MS = 5 * 6e4;
var ACTOR = "brain";
var WITNESSING = /^mcp__.*__(report|reinforce)$/;
var SLACK_MS = 50;
var COUNTS = / (?:Seen|Looked for) \d+ times in \d+ sessions\.$/;
var LearningService = class {
  constructor(root, options = {}) {
    this.root = root;
    this.now = options.now ?? Date.now;
    this.journal = new Journal(options.journalDir ?? (0, import_node_path13.join)(realmemoryHome(), "experience"));
    this.logs = new SessionLogs(options.logsDir ?? claudeLogsDir());
  }
  root;
  learner = new Learner();
  reader = this.newReader();
  logs;
  journal;
  now;
  state = "off";
  progress = null;
  error = null;
  timer = null;
  /** Counts starts and stops, so work from before a stop ends quietly. */
  round = 0;
  queue = Promise.resolve();
  liveSince = null;
  live = { actions: 0, mistakes: 0, repeats: 0, caught: 0, right: 0, wrong: 0, told: 0 };
  known = /* @__PURE__ */ new Set();
  sessions = /* @__PURE__ */ new Set();
  /** Project keys seen, each with a name for the app. */
  projects = /* @__PURE__ */ new Map();
  folders = /* @__PURE__ */ new Map();
  traces = /* @__PURE__ */ new Map();
  confirmedAt = /* @__PURE__ */ new Map();
  links = /* @__PURE__ */ new Map();
  forgotten = [];
  reported = [];
  questions = /* @__PURE__ */ new Map();
  /** The conversation behind each connection, and the calls its log has not shown yet. */
  connections = /* @__PURE__ */ new Map();
  /** When each conversation, and each subagent in it, last did something. */
  active = /* @__PURE__ */ new Map();
  /** Reports and confirmations in the logs, by the id of the call. */
  witnessed = /* @__PURE__ */ new Map();
  /** Calls by agents whose session it reads, and how many it could place in their conversation. */
  calls = { all: 0, placed: 0 };
  answered = 0;
  newReader() {
    return new ClaudeCodeReader((folder) => folder);
  }
  // ------------------------------------------------------------- on and off
  /** Start to learn. Returns at once; status tells how far it is. */
  start() {
    if (this.state !== "off") return;
    const round2 = ++this.round;
    this.state = "starting";
    this.error = null;
    void this.inTurn(async () => {
      try {
        await this.wakeUp(round2);
        if (round2 !== this.round) return;
        this.state = "watching";
        this.progress = null;
        this.timer = setInterval(() => void this.poll(), EVERY_MS);
        this.timer.unref();
      } catch (e) {
        if (round2 !== this.round) return;
        this.error = e instanceof Error ? e.message : String(e);
        this.state = "off";
        console.error(`[realmemory] learning stopped: ${this.error}`);
      }
    });
  }
  /** Stop reading. What it learned stays. */
  async stop() {
    this.round++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.state = "off";
    this.progress = null;
    await this.queue;
    this.reset();
  }
  /** Delete everything the brain kept of what agents did. Its lessons stay as memories. */
  async erase() {
    const wasOn = this.state !== "off";
    await this.stop();
    this.journal.erase();
    if (wasOn) {
      const logs = new SessionLogs(this.logs.dir);
      for (const f of await logs.files()) logs.offsets[f.path] = f.size;
      this.journal.saveState({ offsets: logs.offsets, liveSince: this.now() });
      this.start();
    }
  }
  reset() {
    this.learner = new Learner();
    this.reader = this.newReader();
    this.logs = new SessionLogs(this.logs.dir);
    Object.assign(this.live, { actions: 0, mistakes: 0, repeats: 0, caught: 0, right: 0, wrong: 0, told: 0 });
    for (const c of [this.known, this.sessions, this.projects, this.folders, this.traces, this.confirmedAt, this.links, this.questions, this.connections, this.active, this.witnessed]) c.clear();
    this.forgotten.length = 0;
    this.reported.length = 0;
    this.answered = 0;
    this.liveSince = null;
  }
  /** One thing at a time. */
  inTurn(work) {
    const next = this.queue.then(work);
    this.queue = next.catch(() => void 0);
    return next;
  }
  // ---------------------------------------------------------------- waking up
  async wakeUp(round2) {
    this.journal.trim(this.now() - KEEP_DAYS * DAY3);
    const breathe = pacer();
    const state = this.journal.state();
    this.liveSince = state.liveSince;
    const isFirst = state.liveSince === null;
    let done = 0;
    if (!isFirst) {
      this.progress = { step: "Remembering", done: 0, of: 0 };
      for await (const e of this.journal.entries()) {
        this.relive(e);
        this.progress.done = ++done;
        await breathe();
        if (round2 !== this.round) return;
      }
      this.logs = new SessionLogs(this.logs.dir, state.offsets);
    } else {
      this.journal.erase();
      await this.readHistory(round2, breathe);
      if (round2 !== this.round) return;
    }
    this.findLinks();
    this.retire();
    await this.save();
    await this.placeEvidence();
    if (isFirst) {
      this.liveSince = this.now();
      this.journal.saveState({ offsets: this.logs.offsets, liveSince: this.liveSince });
    }
  }
  /** The first time, learn from the sessions already on this machine, in the order they happened. */
  async readHistory(round2, breathe) {
    const actions = [];
    this.progress = { step: "Reading earlier sessions", done: 0, of: 0 };
    await this.logs.read(
      (line) => {
        for (const a of this.reader.push(line)) if (Number.isFinite(a.startedAt)) actions.push(a);
      },
      this.now() - KEEP_DAYS * DAY3,
      (n, of) => this.progress = { step: "Reading earlier sessions", done: n, of }
    );
    const key = keysFor([...new Set(actions.map((a) => a.project))], (f) => this.keyOf(f));
    actions.sort((a, b) => a.endedAt - b.endedAt);
    this.progress = { step: "Learning from them", done: 0, of: actions.length };
    let batch = [];
    for (const a of actions) {
      if (round2 !== this.round) return;
      this.progress.done++;
      if (this.known.has(a.id)) continue;
      const action = { ...a, project: key.get(a.project) };
      this.goThrough(action);
      batch.push({ t: "action", at: a.endedAt, action });
      if (batch.length >= 500) {
        this.journal.append(batch);
        batch = [];
      }
      await breathe();
    }
    this.journal.append(batch);
  }
  /** Go through something again that was already kept. */
  relive(e) {
    if (e.t === "action") {
      if (this.known.has(e.action.id)) return;
      this.goThrough(e.action);
      if (e.live) this.count(e.live);
    } else if (e.t === "answer") {
      if (this.learner.relearn(e.answer, e.at) && !e.answer.explanation.oneOff) this.noteConfirmed(e.at);
      this.answered++;
    } else if (e.t === "forget") this.forgotten.push(new Set(e.evidence));
    else this.reported.push(e);
  }
  // ------------------------------------------------------------------ living
  /** Expect, see what happened, learn. */
  goThrough(a) {
    this.known.add(a.id);
    this.sessions.add(a.session);
    if (WITNESSING.test(a.tool)) this.witnessed.set(a.id, { session: a.session, startedAt: a.startedAt, endedAt: a.endedAt });
    if (!this.projects.has(a.project)) this.projects.set(a.project, nameOf(a.project));
    const ready = this.learner.advise(a).filter((w) => !this.isForgotten(w.lessonId) && (this.confirmedAt.get(w.lessonId) ?? Infinity) < a.startedAt);
    const seen = this.learner.observe(a);
    const right = ready.filter((w) => this.learner.showsCause(a.id, w.lessonId)).length;
    if (seen.verdict === "mistake" || seen.causedBy.length) {
      this.traces.set(a.id, { at: a.endedAt, session: a.session, project: a.project, command: oneLine(a.command ?? `${a.tool} ${a.filePath ?? ""}`, 240), error: firstError(a.output) });
    }
    if (seen.learned.length) this.noteConfirmed(a.endedAt, seen.learned);
    return {
      result: { mistake: seen.verdict === "mistake", repeat: seen.repeat, warned: ready.length, right, wrong: seen.verdict === "worked" ? ready.length - right : 0 },
      surprise: seen.surprise,
      learned: seen.learned
    };
  }
  noteConfirmed(at, ids = this.learner.lessons().map((l) => l.id)) {
    for (const id2 of ids) if (this.learner.lesson(id2)?.stage === "confirmed" && !this.confirmedAt.has(id2)) this.confirmedAt.set(id2, at);
  }
  count(r) {
    this.live.actions++;
    if (r.mistake) this.live.mistakes++;
    if (r.repeat) this.live.repeats++;
    if (r.repeat && r.right) this.live.caught++;
    this.live.right += r.right;
    this.live.wrong += r.wrong;
  }
  /** Look for new things in the logs. */
  poll() {
    return this.inTurn(async () => {
      if (this.state !== "watching") return;
      try {
        await this.look();
        this.error = null;
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        console.error(`[realmemory] learning: ${this.error}`);
      }
    });
  }
  async look() {
    const found = [];
    const moved = await this.logs.read((line) => {
      for (const a of this.reader.push(line)) if (Number.isFinite(a.startedAt) && !this.known.has(a.id)) found.push(a);
    });
    const entries = [];
    const events = [];
    for (const a of found.sort((x, y) => x.endedAt - y.endedAt)) {
      const action = { ...a, project: this.keyOf(a.project) };
      const { result, surprise } = this.goThrough(action);
      this.count(result);
      this.noteActive(a);
      entries.push({ t: "action", at: a.endedAt, action, live: result });
      if (result.mistake) {
        const payload = { tool: programOf(action), willSucceed: true, actualSuccess: false, surprise, bin: surprise >= 0.7 ? "high" : surprise >= 0.4 ? "medium" : "low", repeat: result.repeat, foreseen: result.right > 0 };
        events.push({ kind: "predict.resolved", payload, emittedAt: new Date(a.endedAt).toISOString(), sessionId: a.session });
      }
    }
    this.journal.append(entries);
    if (moved) this.journal.saveState({ offsets: this.logs.offsets, liveSince: this.liveSince });
    await this.root.insertBrainEvents(events);
    if (found.length) await this.save();
    else this.letGo();
    if (found.some((a) => WITNESSING.test(a.tool))) await this.placeEvidence();
  }
  // ------------------------------------------------- whose word a memory is
  /**
   * Note with each report and confirmation which conversation it came from. An
   * agent that reconnects looks like another session to us, and two of those
   * must not pass for two witnesses. New ones are found by the id of the call.
   * Ones from before that was kept are placed by time, when exactly one
   * conversation was reporting at that moment.
   */
  async placeEvidence() {
    const db = this.root.connection();
    const rows = db.prepare(
      `SELECT 'memory' AS kind, id AS key, created_at AS at, json_extract(source, '$.call') AS call, json_extract(source, '$.conversation') AS conversation,
                CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.client') END AS client
           FROM memories WHERE CASE WHEN json_valid(source) THEN json_extract(source, '$.session') END IS NOT NULL
         UNION ALL
         SELECT 'event', seq, recorded_at, json_extract(detail, '$.call'), json_extract(detail, '$.conversation'), substr(actor, instr(actor, '@') + 1)
           FROM memory_events WHERE action = 'reinforce' AND json_extract(detail, '$.session') IS NOT NULL`
    ).all();
    const write = {
      memory: db.prepare("UPDATE memories SET source = json_set(source, '$.conversation', ?) WHERE id = ?"),
      event: db.prepare("UPDATE memory_events SET detail = json_set(detail, '$.conversation', ?) WHERE seq = ?")
    };
    let placed = 0;
    for (const r of rows) {
      const conversation = r.call ? this.witnessed.get(r.call)?.session : !r.conversation && /^claude/i.test(r.client ?? "") ? this.reportingAt(Date.parse(r.at)) : null;
      if (!conversation || conversation === r.conversation) continue;
      write[r.kind].run(conversation, r.key);
      placed++;
    }
    if (placed) await settleKnowledge(this.root);
  }
  /** The conversation that was reporting at this moment. Null when none was, or more than one. */
  reportingAt(at) {
    const then = /* @__PURE__ */ new Set();
    for (const w of this.witnessed.values()) if (w.startedAt - SLACK_MS <= at && at <= w.endedAt + SLACK_MS) then.add(w.session);
    return then.size === 1 ? [...then][0] : null;
  }
  /** Whether the log of this agent is read here, so what it reports can be placed in its conversation. */
  places(session) {
    return this.state === "watching" && session.via === "local" && /^claude/i.test(session.client ?? "");
  }
  /** The conversation behind a connection, from its earlier calls: a log shows a call only when it is over. */
  async conversationOf(session) {
    if (!this.places(session)) return null;
    await this.poll();
    return this.behind(session.id).conversation;
  }
  // ---------------------------------------------------------------- projects
  /**
   * The project a folder belongs to: its git remote, so every checkout and
   * worktree is one project, else a folder this brain knows, else its own root.
   */
  keyOf(folder) {
    const known = this.folders.get(folder);
    if (known) return known;
    let key = null;
    if (folder.startsWith("/") || /^[A-Za-z]:/.test(folder)) {
      const url = (0, import_node_fs14.existsSync)(folder) ? readGitRemote(folder) : null;
      const remote = url ? normalizeGitRemote(url) : null;
      if (remote) key = `git:${remote}`;
      for (let d = folder; !key && (0, import_node_path13.dirname)(d) !== d; d = (0, import_node_path13.dirname)(d)) {
        if (getProject(this.root.connection(), `path:${d}`)) key = `path:${d}`;
        else if ((0, import_node_fs14.existsSync)((0, import_node_path13.join)(d, ".git"))) key = `folder:${d}`;
      }
    }
    key ??= `folder:${folder || "unknown"}`;
    this.folders.set(folder, key);
    return key;
  }
  projectOf(key) {
    const p = key.startsWith("folder:") ? null : getProject(this.root.connection(), key);
    return p ? { id: p.id, name: p.name } : null;
  }
  // ------------------------------------------------------ lessons as memories
  isForgotten(lessonId) {
    const l = this.learner.lesson(lessonId);
    return !!l && this.forgotten.some((f) => overlap2(l.evidence, f) >= 0.5);
  }
  /** After a start: which memory says which lesson. Lessons get new ids, what they came from stays. */
  findLinks() {
    const memories = this.lessonMemories();
    for (const l of this.learner.lessons()) this.findLink(l, memories);
  }
  /** Every memory that says what the brain learned, also archived ones, active ones first. */
  lessonMemories() {
    const rows = this.root.connection().prepare(`SELECT id, metadata FROM memories WHERE metadata LIKE '%"learnedBy":"brain"%' ORDER BY status, updated_at DESC`).all();
    return [...rows.map((r) => ({ memoryId: r.id, isReported: false, evidence: evidenceIn(r.metadata) })), ...this.reported.map((r) => ({ ...r, isReported: true }))];
  }
  findLink(l, memories) {
    const taken = new Set([...this.links.values()].map((x) => x.memoryId));
    const best = memories.filter((m) => !taken.has(m.memoryId)).map((m) => ({ m, share: overlap2(m.evidence, new Set(l.evidence)) })).sort((a, b) => b.share - a.share)[0];
    if (!best || best.share < 0.5) return void 0;
    const link = { memoryId: best.m.memoryId, isReported: best.m.isReported, saved: "" };
    this.links.set(l.id, link);
    return link;
  }
  /**
   * After a start: archive memories the brain made and would not make again. It
   * goes through what happened anew each time, so a better reading of the same
   * failures can leave a memory without a lesson. One whose failures are too
   * old to still be kept stays, and so does one somebody stood up for.
   */
  retire() {
    const db = this.root.connection();
    const linked2 = new Set([...this.links.values()].map((x) => x.memoryId));
    const rows = db.prepare(`SELECT id, metadata FROM memories WHERE status = 'active' AND metadata LIKE '%"learnedBy":"brain"%'`).all();
    for (const r of rows) {
      const evidence = evidenceIn(r.metadata);
      if (linked2.has(r.id) || !evidence.length || !evidence.every((id2) => this.known.has(id2))) continue;
      this.withdraw(r.id, "Going through the same failures again, the brain no longer draws this lesson from them.");
    }
  }
  /** Archive a memory the brain made and no longer stands behind, unless somebody else does. */
  withdraw(memoryId, reason) {
    if (readAnyMemory(this.root, memoryId)?.status !== "active") return;
    const others = this.root.connection().prepare("SELECT 1 FROM memory_events WHERE memory_id = ? AND action IN ('restore', 'reinforce', 'update') AND actor NOT IN (?, 'system') LIMIT 1");
    if (!others.get(memoryId, ACTOR)) archiveMemory(this.root, memoryId, reason, ACTOR);
  }
  /** Let go of lessons somebody archived, deleted or corrected, and of those that are gone. Returns the memories those had. */
  letGo() {
    const left = [];
    for (const [id2, link] of this.links) {
      const lesson = this.learner.lesson(id2);
      if (this.wasRejected(link.memoryId)) {
        this.links.delete(id2);
        if (lesson) this.neverAgain(lesson);
      } else if (!lesson) {
        this.links.delete(id2);
        if (!link.isReported) left.push(link.memoryId);
      }
    }
    return left;
  }
  neverAgain(lesson) {
    this.forgotten.push(new Set(lesson.evidence));
    this.journal.append([{ t: "forget", at: this.now(), evidence: lesson.evidence }]);
  }
  /**
   * Somebody does not want this lesson. The brain never comes back with it, and
   * the memory it made is archived. Ids change when the service restarts, so
   * the text has to match too.
   */
  forget(lessonId, text) {
    return this.inTurn(async () => {
      const lesson = this.learner.lesson(lessonId);
      if (!lesson || lesson.text.replace(COUNTS, "") !== text || this.isForgotten(lessonId)) return false;
      const link = this.links.get(lessonId);
      this.links.delete(lessonId);
      this.neverAgain(lesson);
      if (link && !link.isReported && readAnyMemory(this.root, link.memoryId)?.status === "active") archiveMemory(this.root, link.memoryId, "You told the brain to forget this lesson.");
      return true;
    });
  }
  /** Bring the memories in line with what the brain believes now. */
  async save() {
    const db = this.root.connection();
    const left = this.letGo();
    let memories;
    const lessons = this.learner.lessons();
    const ids = new Set(lessons.map((l) => l.id));
    for (const l of lessons) {
      if (this.isForgotten(l.id)) continue;
      if (l.stage === "tentative") {
        const unsure = this.links.get(l.id);
        if (unsure && !unsure.isReported) this.withdraw(unsure.memoryId, "The brain is no longer sure when this happens. It comes back when that is clear.");
        continue;
      }
      const link = this.links.get(l.id) ?? this.inherit(l, ids) ?? this.findLink(l, memories ??= this.lessonMemories());
      if (link && !link.saved && this.wasRejected(link.memoryId)) {
        this.links.delete(l.id);
        this.neverAgain(l);
        continue;
      }
      const text = l.text.replace(COUNTS, "");
      const isBare = l.trigger === null && l.subject !== null && l.fix.kind === "unknown" && l.why === null;
      const saved = `${isBare ? "bare" : l.stage} ${l.project} ${l.evidence.length} ${l.right} ${l.wrong} ${text}`;
      if (link?.saved === saved) continue;
      if (link) {
        const before3 = readAnyMemory(this.root, link.memoryId);
        link.saved = saved;
        if (link.isReported) continue;
        const isGlobal = l.project === null;
        if (isGlobal === (before3.scope === "global")) {
          if (!isBare) await this.update(l, text, before3);
          else if (before3.status === "active" && this.lastSwitch(before3.id)?.action !== "restore") archiveMemory(this.root, before3.id, "It says what is missing but not where to find it. check_action still warns about it.", ACTOR);
          continue;
        }
        archiveMemory(this.root, before3.id, isGlobal ? "It turned out to hold in other projects too." : "It turned out to hold in one project only.", ACTOR);
        this.links.delete(l.id);
      }
      if (l.stage !== "confirmed" || isBare) continue;
      const home = l.project === null ? null : this.projectOf(l.project);
      if (l.project !== null && !home) continue;
      const before2 = db.prepare("SELECT MAX(rowid) AS n FROM memories").get().n ?? 0;
      const m = await storeMemory(
        home ? this.root.forProject(home.id) : this.root,
        {
          content: text,
          type: "lesson_learned",
          scope: home ? "project" : "global",
          category: "learned",
          tags: ["learned", programIn(text)].filter(Boolean),
          confidence: belief2(l),
          source: home ? { project: home.id } : {},
          metadata: this.numbers(l)
        },
        `noticed in ${l.sessions} sessions`,
        ACTOR
      );
      const isNew = db.prepare("SELECT rowid AS n FROM memories WHERE id = ?").get(m.id).n > before2;
      const isOwn = isNew || m.metadata.learnedBy === ACTOR;
      if ([...this.links.values()].some((x) => x.memoryId === m.id)) continue;
      this.links.set(l.id, { memoryId: m.id, isReported: !isOwn, saved });
      if (!isOwn) this.journal.append([{ t: "known", at: this.now(), evidence: l.evidence, memoryId: m.id }]);
      if (isNew) await this.root.insertBrainEvents([{ kind: "encode.stored", payload: { memoryId: m.id, type: "lesson_learned", tool: programIn(text) }, emittedAt: new Date(this.now()).toISOString() }]);
    }
    const linked2 = new Set([...this.links.values()].map((x) => x.memoryId));
    for (const id2 of left) if (!linked2.has(id2)) this.withdraw(id2, "It no longer holds, by what happened since.");
  }
  /** The same mistake got a better wording: the memory goes with it. */
  inherit(l, current) {
    for (const [id2, link] of this.links) {
      if (current.has(id2) || overlap2(this.learner.lesson(id2).evidence, new Set(l.evidence)) < 0.6) continue;
      this.links.delete(id2);
      this.links.set(l.id, link);
      return link;
    }
    return void 0;
  }
  async update(l, text, before2) {
    if (l.stage === "quiet") {
      if (before2.status === "active") archiveMemory(this.root, before2.id, `Its warnings were wrong ${l.wrong} times. It comes back when it proves right again.`, ACTOR);
      return;
    }
    const hadLess = evidenceCount(before2.metadata) < l.evidence.length;
    if (before2.status !== "active") {
      if (!hadLess && this.lastSwitch(before2.id)?.actor !== ACTOR) return;
      restoreMemory(this.root, before2.id, hadLess ? "It happened again." : "It proved right again.", ACTOR);
    }
    if (!hadLess && before2.metadata.seenIn && before2.content === text && before2.metadata.right === l.right && before2.metadata.wrong === l.wrong) return;
    const m = await this.root.update(before2.id, { content: text, metadata: this.numbers(l), confidence: belief2(l), reinforce: hadLess });
    if (hadLess || before2.content !== text) {
      recordEvent(this.root.connection(), m.id, before2.content === text ? "reinforce" : "update", `happened ${l.evidence.length} times in ${l.sessions} sessions`, before2.content === text ? {} : { before: before2.content, after: m.content }, ACTOR);
      await this.root.insertBrainEvents([{ kind: "encode.reinforced", payload: { memoryId: m.id }, emittedAt: new Date(this.now()).toISOString() }]);
    }
  }
  /** What a lesson rests on, kept with its memory. `seenIn` are the sessions that made the mistake, so knowledge made from it knows its witnesses. */
  numbers(l) {
    const seenIn = [...new Set(l.evidence.flatMap((id2) => this.traces.get(id2)?.session ?? []))].slice(-40);
    return { learnedBy: ACTOR, learnedFrom: l.evidence.slice(-40), seenIn, times: l.evidence.length, sessions: l.sessions, right: l.right, wrong: l.wrong };
  }
  /** Whether somebody archived, deleted or corrected this memory. Fading or merging is not somebody. */
  wasRejected(memoryId) {
    const db = this.root.connection();
    const row = db.prepare("SELECT status FROM memories WHERE id = ?").get(memoryId);
    if (!row) return true;
    if (row.status !== "active") {
      const last = this.lastSwitch(memoryId);
      return last?.action === "archive" && last.actor !== ACTOR && last.actor !== "system";
    }
    return !!db.prepare("SELECT 1 FROM relationships r JOIN memories m ON m.id = r.source_id AND m.status = 'active' WHERE r.type = 'contradicts' AND r.target_id = ? LIMIT 1").get(memoryId);
  }
  lastSwitch(memoryId) {
    return this.root.connection().prepare("SELECT action, actor FROM memory_events WHERE memory_id = ? AND action IN ('archive', 'restore') ORDER BY seq DESC LIMIT 1").get(memoryId);
  }
  // ------------------------------------------------------- talking to agents
  /** What experience says about an action an agent asks about, and the memory that holds each lesson. */
  async check(session, action) {
    if (this.state !== "watching") return [];
    const key = session.folder ? this.keyOf(session.folder) : session.projectId && this.keyFor(session.projectId);
    const warnings = this.learner.check({ id: "check", tool: action.tool, command: action.command, filePath: action.filePath, folder: session.folder ?? null, session: `check:${session.id}`, project: key || "unknown", startedAt: this.now() }).filter((w) => !this.isForgotten(w.lessonId));
    if (!warnings.length) return [];
    this.live.told += warnings.length;
    await this.root.insertBrainEvents(
      warnings.map((w) => ({ kind: "reflex.fire", payload: { memoryId: this.links.get(w.lessonId)?.memoryId, tool: programOf(action), note: w.text, action: "warn" }, emittedAt: new Date(this.now()).toISOString(), sessionId: session.id }))
    );
    return warnings.map((w) => ({ text: w.text, memoryId: this.links.get(w.lessonId)?.memoryId }));
  }
  keyFor(projectId) {
    for (const key of this.projects.keys()) if (this.projectOf(key)?.id === projectId) return key;
    return null;
  }
  /**
   * A question for the agent that is calling a tool right now, about a failure
   * in its own conversation. Null when there is none or it is not clear which
   * conversation is calling.
   *
   * `callId` is the id Claude Code gives the call. Its log shows that id only
   * after the call, so a connection is placed by its earlier calls. Someone who
   * asks for the context is just starting, so has nothing to explain.
   */
  async question(session, tool, callId) {
    if (!this.places(session)) return null;
    await this.poll();
    const thread = this.whoCalls(session.id, callId);
    this.calls.all++;
    if (thread) this.calls.placed++;
    const q2 = thread && tool !== "get_context" && this.learner.ask(thread, this.now());
    if (!q2) return null;
    this.questions.set(q2.id, session.id);
    await this.root.insertBrainEvents([{ kind: "learn.asked", payload: { note: oneLine(q2.error, 160) }, emittedAt: new Date(this.now()).toISOString(), sessionId: session.id }]);
    return [
      "---",
      "A question from RealMemory's brain. Answer it only if you know; it takes one call and helps the next agent.",
      q2.text,
      `To answer, call report with kind "lesson", content = the why in one sentence, and explains = { question: "${q2.id}", command, has, without, here, fix, example } or { question: "${q2.id}", oneOff: true }.`
    ].join("\n");
  }
  /** The one that acts behind a connection. Null while more than one does: a subagent shares the connection. */
  whoCalls(connection, callId) {
    const known = this.behind(connection);
    if (callId) known.waiting = [...known.waiting, callId].slice(-20);
    const [last, other] = [...this.active.get(known.conversation ?? "") ?? []].sort(([, a], [, b]) => b - a);
    return last && !(other && last[1] - other[1] < TOGETHER_MS) ? last[0] : null;
  }
  /** What is known of a connection, with the calls its log shows by now. */
  behind(connection) {
    const known = this.connections.get(connection) ?? { conversation: null, waiting: [] };
    this.connections.set(connection, known);
    if (this.connections.size > 200) this.connections.delete(this.connections.keys().next().value);
    known.waiting = known.waiting.filter((id2) => {
      const caller = this.reader.caller(id2);
      if (caller) known.conversation = caller.conversation;
      return !caller;
    });
    return known;
  }
  noteActive(a) {
    const threads = this.active.get(a.session) ?? /* @__PURE__ */ new Map();
    this.active.delete(a.session);
    this.active.set(a.session, threads.set(a.thread ?? a.session, a.endedAt));
    if (this.active.size > 200) this.active.delete(this.active.keys().next().value);
  }
  /** An agent's answer. Returns what to tell it. */
  answer(session, questionId, explanation) {
    return this.inTurn(async () => {
      if (this.questions.get(questionId) !== session.id) return "That question is closed. Nothing was saved. If it is worth knowing, report it as a lesson.";
      const kept = this.learner.keep(questionId, masked(explanation));
      const reply = this.learner.explain(questionId, masked(explanation), this.now());
      if (!reply.accepted) return `Not taken: ${reply.reason}${reply.again ? " Try once more if you can." : ""}`;
      this.questions.delete(questionId);
      this.answered++;
      if (kept) this.journal.append([{ t: "answer", at: this.now(), answer: kept }]);
      if (!reply.lessonId) return "Thanks. It will not ask about this again soon.";
      this.noteConfirmed(this.now(), [reply.lessonId]);
      await this.save();
      const l = this.learner.lesson(reply.lessonId);
      const memory = this.links.get(reply.lessonId)?.memoryId;
      return `Thanks. The next agent gets this warning${memory ? ` [${memory}]` : ""}: ${l?.text ?? ""}`;
    });
  }
  // --------------------------------------------------------------- the app
  status() {
    const iso = (t) => t === null ? null : new Date(t).toISOString();
    const lessons = this.learner.lessons().filter((l) => l.stage !== "tentative" && !this.isForgotten(l.id)).map((l) => {
      const seen = l.evidence.map((id2) => this.traces.get(id2)).filter((t) => !!t);
      return {
        id: l.id,
        stage: l.stage,
        text: l.text.replace(COUNTS, ""),
        project: l.project === null ? null : this.projectOf(l.project) ?? { id: null, name: this.projects.get(l.project) ?? "" },
        times: l.evidence.length,
        sessions: l.sessions,
        right: l.right,
        wrong: l.wrong,
        explained: l.why !== null,
        memoryId: this.links.get(l.id)?.memoryId ?? null,
        lastSeen: iso(seen.length ? Math.max(...seen.map((t) => t.at)) : null),
        evidence: seen.slice(-5).reverse().map((t) => ({ at: iso(t.at), project: this.projectOf(t.project)?.name ?? this.projects.get(t.project) ?? "", command: t.command, error: t.error }))
      };
    });
    return {
      state: this.state,
      progress: this.progress,
      error: this.error,
      source: this.logs.dir,
      actionsKept: this.known.size,
      sessions: this.sessions.size,
      live: { since: iso(this.liveSince), ...this.live },
      questions: { asked: this.questions.size + this.answered, answered: this.answered },
      calls: { ...this.calls },
      lessons
    };
  }
};
function pacer() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise((r) => setImmediate(r));
    since = performance.now();
  };
}
function keysFor(folders, keyOf) {
  const out = new Map(folders.map((f) => [f, keyOf(f)]));
  const near = /* @__PURE__ */ new Map();
  for (const [f, key] of out) if (key.startsWith("git:")) (near.get((0, import_node_path13.dirname)(f)) ?? near.set((0, import_node_path13.dirname)(f), /* @__PURE__ */ new Set()).get((0, import_node_path13.dirname)(f))).add(key);
  for (const f of folders) {
    if (out.get(f).startsWith("git:") || (0, import_node_fs14.existsSync)(f)) continue;
    for (let d = f; (0, import_node_path13.dirname)(d) !== d && !(0, import_node_fs14.existsSync)(d); d = (0, import_node_path13.dirname)(d)) {
      const keys = near.get((0, import_node_path13.dirname)(d));
      if (keys?.size === 1) out.set(f, [...keys][0]);
    }
  }
  return out;
}
var oneLine = (s, max) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}\u2026` : t;
};
var firstError = (output) => oneLine(output.split("\n").find((l) => /error|fail|not found|no such|denied|invalid|unknown|cannot|can't/i.test(l)) ?? output, 240);
var nameOf = (key) => key.split(/[:/\\]/).filter(Boolean).pop() ?? key;
var programOf = (a) => a.command ? /^(?:\w+=\S*\s+)*([\w./-]+)/.exec(a.command.trim())?.[1]?.split("/").pop() ?? a.tool : a.tool;
var programIn = (text) => /^`([\w.-]+)/.exec(text)?.[1] ?? "";
var overlap2 = (a, b) => a.filter((x) => b.has(x)).length / Math.max(1, Math.min(a.length, b.size));
var evidenceCount = (metadata) => Number(metadata.times ?? 0);
function evidenceIn(metadata) {
  try {
    const m = JSON.parse(metadata);
    return Array.isArray(m.learnedFrom) ? m.learnedFrom.map(String) : [];
  } catch {
    return [];
  }
}
var belief2 = (l) => Number((Math.min(0.9, 0.5 + 0.05 * l.sessions) * ((l.right + 2) / (l.right + l.wrong + 2))).toFixed(2));
function masked(e) {
  const { oneOff, command, has, without, here, why, fix, example } = e;
  const mask = (v) => v === void 0 ? void 0 : redactLog(v.slice(0, 1e3));
  return { oneOff, command: mask(command), has: has?.map((v) => mask(v)), without: without?.map((v) => mask(v)), here: typeof here === "string" ? mask(here) : here, why: mask(why), fix: mask(fix), example: mask(example) };
}

// src/service/maintenance.ts
init_projects();
var MAINTENANCE_META_KEY = "service:maintenance:last";
async function runMaintenance(root, opts = {}) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const errors = [];
  let embedded = 0;
  let decayed = false;
  let duplicatesMerged = 0;
  let rulesFormed = 0;
  let telemetryTrimmed = 0;
  try {
    embedded = await root.embedMissing();
  } catch (e) {
    errors.push(`embeddings: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    await root.decay();
    decayed = true;
  } catch (e) {
    errors.push(`decay: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    duplicatesMerged = await root.dedupPass();
  } catch (e) {
    errors.push(`dedup: ${e instanceof Error ? e.message : String(e)}`);
  }
  const projects = listProjects(root.connection());
  if (root.settings.brain?.schemaFormation !== false) {
    try {
      rulesFormed = await formRules(root, projects.map((p) => p.id), { useModel: opts.useModel === true });
    } catch (e) {
      errors.push(`forming rules: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    await settleKnowledge(root);
  } catch (e) {
    errors.push(`rules: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    telemetryTrimmed = await root.capBrainEvents(root.settings.brain?.eventRetention ?? 5e4);
  } catch (e) {
    errors.push(`telemetry: ${e instanceof Error ? e.message : String(e)}`);
  }
  const report = {
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    embedded,
    decayed,
    duplicatesMerged,
    rulesFormed,
    telemetryTrimmed,
    projects: projects.length,
    errors
  };
  try {
    await root.setMeta(MAINTENANCE_META_KEY, JSON.stringify(report));
  } catch {
  }
  return report;
}
function scheduleFirstMaintenance(root, enabled, { useModel = () => false, delayMs = 3e4 } = {}) {
  const timer = setTimeout(() => {
    void (enabled() ? runMaintenance(root, { useModel: useModel() }) : root.embedMissing()).catch(() => void 0);
  }, delayMs);
  timer.unref();
  return timer;
}
async function lastMaintenance(root) {
  const raw = await root.getMeta(MAINTENANCE_META_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// src/service/daemon.ts
init_projects();

// src/service/onboarding.ts
var import_node_fs15 = require("fs");
var import_node_path14 = require("path");
var import_node_crypto10 = require("crypto");
init_lifecycle();
init_projects();
var SKIP_DIRS = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".nuxt",
  "coverage",
  ".cache",
  ".realmemory",
  ".turbo",
  ".idea",
  ".vscode",
  ".gradle",
  "bin",
  "obj",
  ".terraform",
  ".pytest_cache"
]);
var MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod", "pom.xml", "build.gradle", "build.gradle.kts", "Gemfile", "composer.json", "Makefile", "deno.json", "mix.exs"];
var INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md", "SOUL.md", "GEMINI.md", ".cursorrules", ".windsurfrules", ".github/copilot-instructions.md"];
var DOC_EXT = /* @__PURE__ */ new Set([".md", ".mdx", ".markdown", ".txt", ".rst", ".adoc"]);
var LANG_BY_EXT = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".py": "Python",
  ".rs": "Rust",
  ".go": "Go",
  ".java": "Java",
  ".kt": "Kotlin",
  ".rb": "Ruby",
  ".php": "PHP",
  ".cs": "C#",
  ".cpp": "C++",
  ".c": "C",
  ".h": "C",
  ".swift": "Swift",
  ".scala": "Scala",
  ".ex": "Elixir",
  ".tf": "Terraform",
  ".sh": "Shell",
  ".sql": "SQL",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".md": "Markdown",
  ".mdx": "Markdown"
};
var MAX_WALK = 6e3;
var MAX_FILE_BYTES = 256 * 1024;
function walk(root) {
  const files = [];
  let truncated = false;
  const stack = [{ dir: root, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    let entries;
    try {
      entries = (0, import_node_fs15.readdirSync)(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (files.length >= MAX_WALK) {
        truncated = true;
        break;
      }
      const full = (0, import_node_path14.join)(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith(".") && e.name !== ".github" && e.name !== ".cursor") continue;
        if (depth < 8) stack.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile()) {
        files.push((0, import_node_path14.relative)(root, full));
      }
    }
  }
  return { files: files.sort(), truncated };
}
function readText(path) {
  try {
    const st = (0, import_node_fs15.statSync)(path);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
    const buf = (0, import_node_fs15.readFileSync)(path);
    if (buf.includes(0)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}
function firstParagraph(md) {
  const lines = stripManaged(md).split(/\r?\n/).map((l) => l.trim());
  const out = [];
  for (const l of lines) {
    if (!l) {
      if (out.length) break;
      continue;
    }
    if (/^(#|!\[|\[!\[|<|```|\||---|===)/.test(l)) {
      if (out.length) break;
      continue;
    }
    out.push(l.replace(/\*\*|__|`/g, ""));
  }
  return out.join(" ").slice(0, 600);
}
function scanSource(store, path) {
  const detection = detectFolder(store.connection(), path);
  if (!detection.exists || !detection.isDirectory) {
    throw new Error(detection.exists ? "That path is a file. Choose a folder." : "That folder does not exist on the machine running RealMemory.");
  }
  const root = detection.path;
  const { files, truncated } = walk(root);
  const langs = /* @__PURE__ */ new Map();
  const top = /* @__PURE__ */ new Map();
  for (const f of files) {
    const lang = LANG_BY_EXT[(0, import_node_path14.extname)(f).toLowerCase()];
    if (lang) langs.set(lang, (langs.get(lang) ?? 0) + 1);
    const seg = f.split(/[\\/]/);
    const key = seg[0];
    const t = top.get(key) ?? { files: 0, dir: seg.length > 1 };
    t.files++;
    top.set(key, t);
  }
  const manifests = MANIFESTS.filter((m) => (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, m)));
  const readme = files.find((f) => /^readme(\.(md|mdx|markdown|txt|rst))?$/i.test(f)) ?? null;
  const docs = files.filter((f) => DOC_EXT.has((0, import_node_path14.extname)(f).toLowerCase()) && f !== readme && !INSTRUCTION_FILES.includes(f) && !/^(changelog|license|code_of_conduct)/i.test((0, import_node_path14.basename)(f))).slice(0, 400);
  const instructionFiles = [...INSTRUCTION_FILES, ...files.filter((f) => f.startsWith(".cursor/rules/"))].filter((f, i, a) => a.indexOf(f) === i && (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, f))).map((f) => {
    const text = readText((0, import_node_path14.join)(root, f)) ?? "";
    return { path: f, bytes: Buffer.byteLength(text), hasManagedBlock: text.includes(BLOCK_BEGIN) };
  });
  const mdCount = files.filter((f) => DOC_EXT.has((0, import_node_path14.extname)(f).toLowerCase())).length;
  const suggestedKind = manifests.length > 0 || (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, ".git")) ? mdCount > files.length * 0.7 && manifests.length === 0 ? "knowledge-base" : "codebase" : mdCount > files.length * 0.5 ? "knowledge-base" : "directory";
  let suggestedPurpose = "";
  try {
    const pkg = JSON.parse((0, import_node_fs15.readFileSync)((0, import_node_path14.join)(root, "package.json"), "utf8"));
    if (pkg.description) suggestedPurpose = pkg.description;
  } catch {
  }
  if (!suggestedPurpose && readme) suggestedPurpose = firstParagraph(readText((0, import_node_path14.join)(root, readme)) ?? "");
  return {
    detection,
    suggestedName: detection.project?.name ?? detection.marker?.name ?? defaultProjectName(root),
    suggestedPurpose: detection.project?.purpose || suggestedPurpose,
    suggestedKind: detection.project?.kind ?? suggestedKind,
    fileCount: files.length,
    truncated,
    languages: [...langs.entries()].map(([name, n]) => ({ name, files: n })).sort((a, b) => b.files - a.files).slice(0, 8),
    topLevel: [...top.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.files - a.files).slice(0, 20),
    manifests,
    readme,
    docs,
    instructionFiles
  };
}
var DEFAULT_INGEST = {
  readme: true,
  docs: true,
  instructions: true,
  manifests: true,
  layout: true,
  attachLegacy: true,
  useModel: false,
  maxDocs: 40
};
function clip(s, n) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}\u2026` : t;
}
function markdownSections(md) {
  const out = [];
  let cur = { heading: "", body: [] };
  let fence = false;
  for (const raw of stripManaged(md).split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) {
      fence = !fence;
      cur.body.push(raw);
      continue;
    }
    const h = !fence && /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(raw);
    if (h) {
      if (cur.heading || cur.body.join("").trim()) out.push({ heading: cur.heading, body: cur.body.join("\n").trim() });
      cur = { heading: h[2].replace(/[`*_]/g, ""), body: [] };
    } else if (!/^\s*(\[!\[|!\[|<img|<\/?div|<p align)/i.test(raw)) {
      cur.body.push(raw);
    }
  }
  if (cur.heading || cur.body.join("").trim()) out.push({ heading: cur.heading, body: cur.body.join("\n").trim() });
  return out.filter((s) => s.body.replace(/\s/g, "").length > 20);
}
function manifestFacts(root) {
  const out = [];
  const pkgText = readText((0, import_node_path14.join)(root, "package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText);
      const pm = (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, "pnpm-lock.yaml")) ? "pnpm" : (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, "yarn.lock")) ? "yarn" : (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, "bun.lockb")) || (0, import_node_fs15.existsSync)((0, import_node_path14.join)(root, "bun.lock")) ? "bun" : "npm";
      const run2 = (s) => pm === "npm" ? s === "test" || s === "start" ? `npm ${s}` : `npm run ${s}` : `${pm} ${s}`;
      const scripts = Object.entries(pkg.scripts ?? {}).filter(([k]) => /^(test|build|lint|typecheck|dev|start|check|format)(:|$)/.test(k)).slice(0, 10);
      if (scripts.length) {
        out.push({
          type: "task_pattern",
          category: "procedure",
          content: `Project commands (${pm}, from package.json): ${scripts.map(([k, v]) => `\`${run2(k)}\` runs ${clip(v, 80)}`).join("; ")}.`,
          ref: "package.json",
          tags: ["commands", "onboarding"],
          confidence: 0.75
        });
      }
      const deps = { ...pkg.dependencies ?? {}, ...pkg.devDependencies ?? {} };
      const notable = ["next", "react", "vue", "svelte", "express", "fastify", "vite", "vitest", "jest", "typescript", "tailwindcss", "prisma", "@supabase/supabase-js", "electron", "playwright", "@playwright/test", "better-sqlite3", "@modelcontextprotocol/sdk", "zod"].filter((d) => d in deps);
      if (notable.length || pkg.engines?.node) {
        out.push({
          type: "codebase_fact",
          category: "stack",
          content: `Stack (package.json): ${notable.map((d) => `${d}${deps[d] ? ` ${deps[d]}` : ""}`).join(", ")}${pkg.engines?.node ? `; Node ${pkg.engines.node}` : ""}.`,
          ref: "package.json",
          tags: ["stack", "onboarding"],
          confidence: 0.7
        });
      }
    } catch {
    }
  }
  const py = readText((0, import_node_path14.join)(root, "pyproject.toml"));
  if (py) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(py)?.[1];
    const tools = ["pytest", "ruff", "black", "mypy", "poetry", "hatch", "uv", "django", "fastapi", "flask"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(py));
    out.push({ type: "codebase_fact", category: "stack", content: `Python project${name ? ` "${name}"` : ""} (pyproject.toml)${tools.length ? ` using ${tools.join(", ")}` : ""}.`, ref: "pyproject.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  }
  const cargo = readText((0, import_node_path14.join)(root, "Cargo.toml"));
  if (cargo) out.push({ type: "codebase_fact", category: "stack", content: `Rust crate "${/^name\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? (0, import_node_path14.basename)(root)}" (Cargo.toml). Build with \`cargo build\`, test with \`cargo test\`.`, ref: "Cargo.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  const gomod = readText((0, import_node_path14.join)(root, "go.mod"));
  if (gomod) out.push({ type: "codebase_fact", category: "stack", content: `Go module ${/^module\s+(\S+)/m.exec(gomod)?.[1] ?? ""} (go.mod). Test with \`go test ./...\`.`, ref: "go.mod", tags: ["stack", "onboarding"], confidence: 0.7 });
  const make = readText((0, import_node_path14.join)(root, "Makefile"));
  if (make) {
    const targets = [...make.matchAll(/^([A-Za-z0-9_.-]+):(?!=)/gm)].map((m) => m[1]).filter((t) => !t.startsWith(".")).slice(0, 12);
    if (targets.length) out.push({ type: "task_pattern", category: "procedure", content: `Makefile targets: ${targets.map((t) => `\`make ${t}\``).join(", ")}.`, ref: "Makefile", tags: ["commands", "onboarding"], confidence: 0.65 });
  }
  return out;
}
var RULE_LINE = /\b(always|never|must|don't|do not|prefer|avoid|only|required?)\b/i;
function instructionFacts(root, scan) {
  const out = [];
  for (const f of scan.instructionFiles) {
    const text = readText((0, import_node_path14.join)(root, f.path));
    if (!text) continue;
    let rules = 0;
    for (const sec of markdownSections(text)) {
      for (const line of sec.body.split(/\r?\n/)) {
        const m = /^\s*(?:[-*+]|\d+\.)\s+(.+)$/.exec(line);
        if (!m || !RULE_LINE.test(m[1]) || m[1].length < 15 || rules >= 25) continue;
        out.push({
          type: "task_pattern",
          category: "instruction",
          content: clip(`${sec.heading ? `${sec.heading}: ` : ""}${m[1].replace(/\*\*|__/g, "")}`, 400),
          ref: f.path,
          tags: ["instructions", "onboarding"],
          confidence: 0.7
        });
        rules++;
      }
    }
    if (rules === 0) {
      const p = firstParagraph(text);
      if (p) out.push({ type: "codebase_fact", category: "instruction", content: clip(`${f.path}: ${p}`, 500), ref: f.path, tags: ["instructions", "onboarding"], confidence: 0.6 });
    }
  }
  return out;
}
function docFacts(root, scan, opts, kind) {
  const out = [];
  if (opts.readme && scan.readme) {
    const text = readText((0, import_node_path14.join)(root, scan.readme)) ?? "";
    const sections = markdownSections(text).filter((s) => !/^(license|contributing|credits|acknowledg)/i.test(s.heading)).slice(0, 10);
    for (const s of sections) {
      out.push({
        type: "codebase_fact",
        category: "readme",
        content: clip(`README${s.heading ? ` \u2014 ${s.heading}` : ""}: ${s.body.replace(/```[\s\S]*?```/g, (m) => m.replace(/\n/g, " "))}`, 700),
        ref: scan.readme,
        tags: ["readme", "onboarding"],
        confidence: 0.6
      });
    }
  }
  if (opts.docs) {
    const perDoc = kind === "knowledge-base" ? 4 : 1;
    for (const d of scan.docs.slice(0, Math.max(0, opts.maxDocs))) {
      const text = readText((0, import_node_path14.join)(root, d));
      if (!text) continue;
      const sections = markdownSections(text);
      if (!sections.length) continue;
      const title = sections[0].heading || (0, import_node_path14.basename)(d, (0, import_node_path14.extname)(d));
      for (const s of sections.slice(0, perDoc)) {
        out.push({
          type: kind === "knowledge-base" ? "codebase_fact" : "contextual_note",
          category: "doc",
          content: clip(`${d} \u2014 ${s.heading && s.heading !== title ? `${title} / ${s.heading}` : title}: ${s.body}`, 600),
          ref: d,
          tags: ["docs", "onboarding"],
          confidence: 0.5
        });
      }
    }
  }
  return out;
}
function layoutFact(scan) {
  if (!scan.topLevel.length) return [];
  const parts = scan.topLevel.filter((t) => t.dir).slice(0, 12).map((t) => `${t.name}/ (${t.files} files)`);
  const langs = scan.languages.filter((l) => l.name !== "Markdown").slice(0, 5).map((l) => `${l.name} ${l.files}`);
  return [
    {
      type: "codebase_fact",
      category: "layout",
      content: `Layout: ${parts.join(", ") || "flat folder"}${langs.length ? `. Files by language: ${langs.join(", ")}` : ""}${scan.truncated ? " (large tree, sampled)" : ""}.`,
      tags: ["layout", "onboarding"],
      confidence: 0.6
    }
  ];
}
async function modelFacts(root, scan, provider, purpose) {
  const pieces = [`Project purpose: ${purpose}`];
  if (scan.readme) pieces.push(`README:
${(readText((0, import_node_path14.join)(root, scan.readme)) ?? "").slice(0, 7e3)}`);
  const pkg = readText((0, import_node_path14.join)(root, "package.json"));
  if (pkg) pieces.push(`package.json:
${pkg.slice(0, 2500)}`);
  pieces.push(`Docs: ${scan.docs.slice(0, 60).join(", ")}`);
  pieces.push(`Top-level: ${scan.topLevel.map((t) => t.name).join(", ")}`);
  const prompt = [
    "You are onboarding a coding agent to a project. From the material below, extract at most 12 durable, specific facts an agent needs:",
    "how to build/test/run, architecture, conventions, gotchas, who/what it is for. Skip generic advice.",
    'Return ONLY a JSON array of objects {"content": string, "type": one of "codebase_fact"|"task_pattern"|"lesson_learned"|"user_preference", "confidence": 0..1, "tags": string[]}.',
    "Each content must be one self-contained sentence. Never include secrets.",
    "",
    pieces.join("\n\n").slice(0, 14e3)
  ].join("\n");
  const text = await callSummaryProvider(provider, prompt);
  return parseSummarizationResponse(text).filter((m) => m.type !== "session_summary").slice(0, 12).map((m) => ({ type: m.type, category: "model-summary", content: clip(m.content, 500), confidence: Math.min(0.7, m.confidence), tags: [...m.tags.slice(0, 5), "onboarding", "model"] }));
}
function getIngestJob(store, id2) {
  const r = store.connection().prepare("SELECT * FROM ingest_jobs WHERE id = ?").get(id2);
  if (!r) return null;
  return {
    id: r.id,
    projectId: r.project_id,
    status: r.status,
    progress: JSON.parse(r.progress ?? "{}"),
    result: JSON.parse(r.result ?? "{}"),
    error: r.error,
    createdAt: r.created_at,
    finishedAt: r.finished_at
  };
}
function defaultProfile(kind, name) {
  const principles = [
    "Verify before you say something works: run the tests or check the real system, and say so when you could not.",
    "Prefer small, reversible changes. Ask before anything destructive or irreversible.",
    "Keep the project's memory current: report discoveries, corrections and decisions as they happen."
  ];
  if (kind === "knowledge-base") {
    return { slug: "librarian", name: "Librarian", role: `You help maintain ${name} and answer questions from it. You cite the document you used and flag gaps or contradictions.`, principles, preferences: ["Cite the source file for every answer.", "Lead with the answer; keep it short."] };
  }
  if (kind === "directory") {
    return { slug: "assistant", name: "Assistant", role: `You help with the files in ${name}. You explain what you change and keep the folder tidy.`, principles, preferences: ["Lead with the result; keep updates short."] };
  }
  return {
    slug: "maintainer",
    name: "Maintainer",
    role: `You are a senior engineer working on ${name}. You make focused, verified changes and keep the project's memory current for the next agent.`,
    principles,
    preferences: ["Lead with the result; keep updates short.", "Run the test suite before you commit.", "One concern per commit or pull request."]
  };
}
function startOnboarding(root, req, provider) {
  const db = root.connection();
  const scan = scanSource(root, req.path);
  const abs = scan.detection.path;
  let project = req.projectId ? getProject(db, req.projectId) : scan.detection.project;
  if (req.projectId && !project) throw new Error("That project no longer exists.");
  if (project) {
    project = updateProject(db, project.id, { name: req.name, kind: req.kind, purpose: req.purpose, rootPath: abs, gitRemote: scan.detection.gitRemote ?? project.gitRemote });
  } else {
    project = createProject(db, { name: req.name || scan.suggestedName, kind: req.kind, purpose: req.purpose, rootPath: abs, gitRemote: scan.detection.gitRemote });
  }
  addAlias(db, `path:${abs}`, project.id, "path");
  const profile = upsertProfile(db, project.id, req.profile);
  const jobId = `ing_${(0, import_node_crypto10.randomBytes)(6).toString("hex")}`;
  const progress = { step: "Starting", done: 0, total: 0, stored: 0, reinforced: 0, attached: 0, warnings: [] };
  db.prepare("INSERT INTO ingest_jobs (id, project_id, status, options, progress, created_at) VALUES (?, ?, 'running', ?, ?, ?)").run(
    jobId,
    project.id,
    JSON.stringify({ ...req.ingest, path: abs }),
    JSON.stringify(progress),
    (/* @__PURE__ */ new Date()).toISOString()
  );
  const save = () => db.prepare("UPDATE ingest_jobs SET progress = ? WHERE id = ?").run(JSON.stringify(progress), jobId);
  const p = project;
  void (async () => {
    const store = root.forProject(p.id);
    try {
      if (req.ingest.attachLegacy && scan.detection.legacyMemoryCount > 0) {
        progress.step = "Attaching existing memories from this folder";
        save();
        progress.attached = attachLegacyMemories(db, scan.detection.legacyIds, p.id);
      }
      progress.step = "Reading the source";
      save();
      const drafts = [];
      if (req.purpose.trim()) drafts.push({ type: "codebase_fact", category: "purpose", content: clip(`${p.name} purpose: ${req.purpose}`, 800), tags: ["purpose", "onboarding"], confidence: 0.8 });
      for (const pref of req.profile.preferences) {
        if (pref.trim()) drafts.push({ type: "user_preference", category: "preference", content: clip(pref, 400), tags: [`profile:${profile.slug}`, "onboarding"], confidence: 0.75 });
      }
      if (req.ingest.manifests) drafts.push(...manifestFacts(abs));
      if (req.ingest.layout) drafts.push(...layoutFact(scan));
      if (req.ingest.instructions) drafts.push(...instructionFacts(abs, scan));
      drafts.push(...docFacts(abs, scan, req.ingest, req.kind));
      if (req.ingest.useModel) {
        if (!provider) progress.warnings.push("No processing model is configured, so the model summary was skipped. Add one in Settings.");
        else {
          progress.step = "Asking the processing model for a summary";
          save();
          try {
            drafts.push(...await modelFacts(abs, scan, provider, req.purpose));
          } catch (e) {
            progress.warnings.push(`Model summary failed: ${e instanceof Error ? e.message : String(e)}. The rest was ingested.`);
          }
        }
      }
      progress.total = drafts.length;
      progress.step = "Storing memories";
      save();
      for (const d of drafts) {
        try {
          const before2 = db.prepare("SELECT COUNT(*) AS c FROM memories").get().c;
          const { ref, ...input } = d;
          await storeMemory(
            store,
            { ...input, scope: "project", source: { project: p.id, ...ref ? { ref, refType: "file" } : {} }, metadata: { onboarding: jobId } },
            "onboarding",
            "onboarding"
          );
          const after = db.prepare("SELECT COUNT(*) AS c FROM memories").get().c;
          if (after > before2) progress.stored++;
          else progress.reinforced++;
        } catch (e) {
          progress.warnings.push(`Skipped one item from ${d.ref ?? d.category}: ${e instanceof Error ? e.message : String(e)}`);
        }
        progress.done++;
        if (progress.done % 5 === 0) save();
      }
      progress.step = "Done";
      db.prepare("UPDATE ingest_jobs SET status = 'completed', progress = ?, result = ?, finished_at = ? WHERE id = ?").run(
        JSON.stringify(progress),
        JSON.stringify({ projectId: p.id, stored: progress.stored, reinforced: progress.reinforced, attached: progress.attached }),
        (/* @__PURE__ */ new Date()).toISOString(),
        jobId
      );
    } catch (e) {
      progress.step = "Failed";
      db.prepare("UPDATE ingest_jobs SET status = 'failed', progress = ?, error = ?, finished_at = ? WHERE id = ?").run(
        JSON.stringify(progress),
        e instanceof Error ? e.message : String(e),
        (/* @__PURE__ */ new Date()).toISOString(),
        jobId
      );
    }
  })();
  return { project, profile, jobId };
}
var BLOCK_BEGIN = "<!-- realmemory:begin -->";
var BLOCK_END = "<!-- realmemory:end -->";
function stripManaged(text) {
  const a = text.indexOf(BLOCK_BEGIN);
  const b = text.indexOf(BLOCK_END);
  if (a === -1 || b === -1 || b < a) return text;
  return text.slice(0, a) + text.slice(b + BLOCK_END.length);
}
function mergeManagedBlock(existing, block, header = "") {
  const wrapped = `${BLOCK_BEGIN}
${block.trim()}
${BLOCK_END}`;
  if (existing === null || existing.trim() === "") return `${header ? `${header.trim()}

` : ""}${wrapped}
`;
  const a = existing.indexOf(BLOCK_BEGIN);
  const b = existing.indexOf(BLOCK_END);
  if (a !== -1 && b !== -1 && b > a) return existing.slice(0, a) + wrapped + existing.slice(b + BLOCK_END.length);
  return `${existing.replace(/\s*$/, "")}

${wrapped}
`;
}
async function keyFacts(store) {
  const r = await store.search({ scope: "project", types: ["task_pattern", "codebase_fact"], category: void 0, sortBy: "weight", sortOrder: "desc", limit: 40 });
  const pick = (cat) => r.memories.find((m) => m.category === cat)?.content;
  return [pick("stack"), pick("procedure")].filter((x) => !!x).map((s) => clip(s, 300));
}
async function previewInstructionFiles(root, projectId, profileSlug, brain) {
  const db = root.connection();
  const project = getProject(db, projectId);
  if (!project) throw new Error("Project not found.");
  if (!project.rootHint) throw new Error("This project has no folder on this machine.");
  const { getProfile: getProfile2 } = await Promise.resolve().then(() => (init_projects(), projects_exports));
  const profile = getProfile2(db, project.id, profileSlug);
  const facts = await keyFacts(root.forProject(project.id));
  const dir = project.rootHint;
  const purpose = project.purpose.trim() ? clip(project.purpose, 600) : `A ${project.kind.replace("-", " ")}.`;
  const agentsBlock = [
    `## ${project.name}`,
    "",
    purpose,
    ...facts.length ? ["", ...facts.map((f) => `- ${f}`)] : [],
    "",
    "## Memory: RealMemory",
    "",
    "What agents learn about this project lives in RealMemory, not in this file.",
    "",
    `- Brain: ${brain.brainName} (\`${brain.brainId}\`)`,
    `- Project: \`${project.id}\` (also in \`.realmemory/project.json\`)`,
    `- Agent profile: \`${profile?.slug ?? "maintainer"}\`. Your role and working style are in SOUL.md.`,
    "- MCP server: `realmemory`. To connect an agent, open the RealMemory app > Connect, or run `realmemory connect` here.",
    "",
    "Workflow:",
    "1. Start each task with `get_context`, passing a one-line description of the task.",
    "2. Call `recall` before you rely on an assumption about this project.",
    "3. Call `check_action` before risky or irreversible commands.",
    "4. Call `report` as you learn: `discovery`, `decision`, `correction` (with `supersedes`), `preference`, `lesson`, `procedure`. Before you stop, report a `checkpoint`.",
    "5. Keep this file short. New knowledge goes to RealMemory.",
    "",
    "If the `realmemory` tools are missing, tell the user. RealMemory may be stopped (`realmemory start`) or this agent is not connected yet."
  ].join("\n");
  const soulBlock = [
    `## Who you are on ${project.name}`,
    "",
    profile?.role || "A careful engineer who keeps the project's memory current.",
    ...profile?.principles.length ? ["", "## Principles", "", ...profile.principles.map((p) => `- ${p}`)] : [],
    ...profile?.preferences.length ? ["", "## Working preferences", "", ...profile.preferences.map((p) => `- ${p}`)] : [],
    "",
    "## Memory",
    "",
    `You remember this project through RealMemory (project \`${project.id}\`, profile \`${profile?.slug ?? "maintainer"}\`). Treat what \`get_context\` and \`recall\` return as experience from earlier sessions. When it is wrong, correct it with \`report\` kind \`correction\` instead of working around it. Write every report for the next agent: specific, self-contained, no secrets.`
  ].join("\n");
  const claudeBlock = ["Claude Code reads CLAUDE.md, not AGENTS.md. These imports load the shared project instructions:", "", "@AGENTS.md", "@SOUL.md"].join("\n");
  const files = [];
  const add = (name, block, header) => {
    const path = (0, import_node_path14.join)(dir, name);
    const current = (0, import_node_fs15.existsSync)(path) ? (0, import_node_fs15.readFileSync)(path, "utf8") : null;
    files.push({ name, path, exists: current !== null, current, block, proposed: mergeManagedBlock(current, block, header) });
  };
  add("AGENTS.md", agentsBlock, "# AGENTS.md");
  add("SOUL.md", soulBlock, "# SOUL.md");
  add("CLAUDE.md", claudeBlock, "# CLAUDE.md");
  return { root: dir, files };
}
function writeInstructionFiles(root, projectId, files, brain, defaultProfile2) {
  const project = getProject(root.connection(), projectId);
  if (!project?.rootHint) throw new Error("This project has no folder on this machine.");
  const dir = (0, import_node_path14.resolve)(project.rootHint);
  const allowed = /* @__PURE__ */ new Set(["AGENTS.md", "SOUL.md", "CLAUDE.md"]);
  const written = [];
  const backups = [];
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  for (const f of files) {
    if (!allowed.has(f.name)) throw new Error(`Refusing to write ${f.name}.`);
    if (typeof f.content !== "string" || f.content.length > 2e5) throw new Error(`${f.name} is empty or too large.`);
    const path = (0, import_node_path14.join)(dir, f.name);
    if ((0, import_node_fs15.existsSync)(path)) {
      const old = (0, import_node_fs15.readFileSync)(path, "utf8");
      if (old === f.content) continue;
      const bdir = (0, import_node_path14.join)(realmemoryHome(), "backups", project.id);
      (0, import_node_fs15.mkdirSync)(bdir, { recursive: true });
      const b = (0, import_node_path14.join)(bdir, `${f.name}.${stamp}`);
      (0, import_node_fs15.copyFileSync)(path, b);
      backups.push(b);
    }
    (0, import_node_fs15.writeFileSync)(path, f.content);
    written.push(path);
  }
  const existing = readMarker(dir);
  const marker = writeMarker(dir, { projectId: project.id, name: project.name, brainId: brain.brainId, brainName: brain.brainName, defaultProfile: defaultProfile2 ?? existing?.defaultProfile });
  return { written, backups, marker };
}
var PROJECT_KINDS = ["codebase", "knowledge-base", "directory"];

// src/service/daemon.ts
function sendJson3(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store" });
  res.end(json);
}
var str2 = (v) => typeof v === "string" ? v : "";
var strList = (v) => Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : [];
function lanAddresses() {
  const out = [];
  for (const list of Object.values((0, import_node_os8.networkInterfaces)())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) out.push(a.address);
  }
  return out;
}
async function runService(opts = {}) {
  let settings = loadOrInitSettings();
  const port2 = opts.port ?? settings.port;
  const prev = readState();
  if (prev && prev.pid !== process.pid && pidAlive(prev.pid) && await ping(prev.port)) {
    throw new Error(`RealMemory is already running (pid ${prev.pid}) at http://127.0.0.1:${prev.port}.`);
  }
  const root = new MemoryStore(storeConfigFrom(settings));
  await root.init();
  const allowedHosts = root.settings.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;
  localToken();
  const inhibition = () => root.settings.brain?.inhibition ?? "block";
  const learning = new LearningService(root);
  const mcp = new McpHttpService(root, { inhibition, learning, unplugged: () => settings.unpluggedAgents });
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  let restartRequired = [];
  let remoteServer = null;
  let remoteState = { listening: false, error: null, url: null };
  let maintenanceTimer = null;
  const brain = () => ({ brainId: settings.brainId, brainName: settings.brainName });
  const remoteBase = () => {
    if (!settings.remote.enabled) return null;
    if (settings.remote.publicUrl) return settings.remote.publicUrl;
    const proto = settings.remote.tlsCert && settings.remote.tlsKey ? "https" : "http";
    const host = settings.remote.host === "0.0.0.0" || settings.remote.host === "::" ? lanAddresses()[0] ?? "127.0.0.1" : settings.remote.host;
    return `${proto}://${host}:${settings.remote.port}`;
  };
  const startRemote = async () => {
    if (remoteServer) {
      await new Promise((r) => remoteServer.close(() => r()));
      remoteServer = null;
    }
    remoteState = { listening: false, error: null, url: null };
    if (!settings.remote.enabled) return;
    const handler = (req, res) => {
      const url = new URL(req.url ?? "/", "http://remote");
      if (url.pathname === "/healthz") return sendJson3(res, 200, { ok: true, service: "realmemory" });
      if (McpHttpService.matches(url.pathname)) {
        mcp.handle(req, res, "remote").catch((e) => sendJson3(res, 500, { error: e instanceof Error ? e.message : String(e) }));
        return;
      }
      sendJson3(res, 404, { error: "Only /mcp is served on the remote listener. The app is available on the machine running RealMemory." });
    };
    let srv;
    try {
      srv = settings.remote.tlsCert && settings.remote.tlsKey ? (0, import_node_https.createServer)({ cert: (0, import_node_fs16.readFileSync)(settings.remote.tlsCert), key: (0, import_node_fs16.readFileSync)(settings.remote.tlsKey) }, handler) : (0, import_node_http3.createServer)(handler);
    } catch (e) {
      remoteState.error = `TLS files could not be read: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    await new Promise((resolveListen) => {
      srv.once("error", (err) => {
        remoteState.error = err.code === "EADDRINUSE" ? `Port ${settings.remote.port} is in use.` : err.message;
        resolveListen();
      });
      srv.listen(settings.remote.port, settings.remote.host, () => {
        remoteServer = srv;
        remoteState = { listening: true, error: null, url: remoteBase() };
        console.error(`[realmemory] remote MCP listening on ${settings.remote.host}:${settings.remote.port}${settings.remote.tlsCert ? " (TLS)" : " (plain HTTP: use a VPN, SSH tunnel or TLS)"}`);
        resolveListen();
      });
    });
  };
  const scheduleMaintenance = () => {
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    maintenanceTimer = null;
    if (!settings.maintenance.enabled) return;
    maintenanceTimer = setInterval(() => void runMaintenance(root, { useModel: settings.maintenance.useModel }).catch(() => void 0), settings.maintenance.intervalHours * 36e5);
    maintenanceTimer.unref();
  };
  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.error("[realmemory] service stopping");
    if (maintenanceTimer) clearInterval(maintenanceTimer);
    await Promise.race([learning.stop(), new Promise((r) => setTimeout(r, 2e3))]).catch(() => void 0);
    try {
      await mcp.closeAll();
    } catch {
    }
    try {
      remoteServer?.close();
      http.close();
    } catch {
    }
    clearState(process.pid);
    try {
      await root.close();
    } catch {
    }
    process.exit(code);
  };
  const serviceRead = async (pathname, url, res) => {
    const db = root.connection();
    if (pathname === "/api/service/status") {
      const memories = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active'").get().c;
      sendJson3(res, 200, {
        running: true,
        pid: process.pid,
        version: VERSION,
        startedAt,
        uptimeSeconds: Math.round(process.uptime()),
        port: port2,
        url: `http://127.0.0.1:${port2}`,
        managedBy: opts.managedBy ?? "foreground",
        brain: brain(),
        storagePath: settings.storagePath,
        memories,
        projects: listProjects(db).length,
        openSessions: mcp.openSessions,
        remote: { ...settings.remote, tlsKey: settings.remote.tlsKey ? "set" : void 0, ...remoteState, base: remoteBase(), lan: lanAddresses() },
        autostart: autostartStatus(),
        maintenance: { ...settings.maintenance, last: await lastMaintenance(root) },
        restartRequired,
        files: { home: (0, import_node_path15.dirname)(paths.settings()), settings: paths.settings(), log: paths.log(), bin: binPath() },
        host: (0, import_node_os8.hostname)(),
        platform: (0, import_node_os8.platform)(),
        node: process.version,
        commands: { start: `node ${binPath()} start`, stop: `node ${binPath()} stop`, status: `node ${binPath()} status` }
      });
      return true;
    }
    if (pathname === "/api/service/settings") {
      sendJson3(res, 200, { settings: publicSettings(settings), restartRequired });
      return true;
    }
    if (pathname === "/api/service/projects") {
      sendJson3(res, 200, { projects: listProjects(db), kinds: PROJECT_KINDS, defaultIngest: DEFAULT_INGEST });
      return true;
    }
    const pm = pathname.match(/^\/api\/service\/projects\/([A-Za-z0-9_-]+)$/);
    if (pm) {
      const project = getProject(db, pm[1]);
      if (!project) return sendJson3(res, 404, { error: "Project not found." }), true;
      const sessions = db.prepare("SELECT * FROM agent_sessions WHERE project_id = ? ORDER BY last_seen_at DESC LIMIT 20").all(project.id);
      const jobs = db.prepare("SELECT id, status, progress, error, created_at, finished_at FROM ingest_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 5").all(project.id);
      const memories = db.prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id).c;
      const recent = db.prepare("SELECT id, content, type, created_at, metadata FROM memories WHERE status = 'active' AND project_id = ? ORDER BY created_at DESC LIMIT 12").all(project.id).map((r) => {
        let meta = {};
        try {
          meta = JSON.parse(String(r.metadata ?? "{}"));
        } catch {
        }
        return { id: r.id, content: r.content, type: r.type, createdAt: r.created_at, reportKind: meta.reportKind ?? null, client: meta.client ?? null };
      });
      sendJson3(res, 200, { project, profiles: listProfiles(db, project.id), memories, sessions, jobs, recent, defaultProfile: defaultProfile(project.kind, project.name) });
      return true;
    }
    const jm = pathname.match(/^\/api\/service\/ingest\/([A-Za-z0-9_-]+)$/);
    if (jm) {
      const job = getIngestJob(root, jm[1]);
      sendJson3(res, job ? 200 : 404, job ?? { error: "Job not found." });
      return true;
    }
    if (pathname === "/api/service/tokens") {
      sendJson3(res, 200, { tokens: listAccessTokens(db) });
      return true;
    }
    if (pathname === "/api/service/learning") {
      sendJson3(res, 200, { enabled: settings.learning.readSessionLogs, ...learning.status() });
      return true;
    }
    if (pathname === "/api/service/sessions") {
      sendJson3(res, 200, { sessions: db.prepare("SELECT * FROM agent_sessions ORDER BY last_seen_at DESC LIMIT 50").all(), open: mcp.openSessions });
      return true;
    }
    if (pathname === "/api/service/agents") {
      sendJson3(res, 200, { agents: listAgents(db, mcp.openByAgent(), settings.unpluggedAgents) });
      return true;
    }
    if (pathname === "/api/service/connect") {
      const projectId = url.searchParams.get("project") ?? "";
      const project = projectId ? getProject(db, projectId) : null;
      const profile = url.searchParams.get("profile") || null;
      const pin = url.searchParams.get("pin") === "1";
      const base = remoteBase();
      sendJson3(res, 200, {
        local: localSnippets({ projectId: project?.id, profile: profile ?? void 0, pin }),
        remote: base && project ? remoteSnippets({ baseUrl: base, projectId: project.id, profile }) : null,
        remoteEnabled: settings.remote.enabled,
        remoteBase: base,
        remoteListening: remoteState.listening,
        remoteError: remoteState.error
      });
      return true;
    }
    if (pathname === "/api/service/fs") {
      const p = (0, import_node_path15.resolve)(url.searchParams.get("path") || (0, import_node_os8.homedir)());
      try {
        const entries = (0, import_node_fs16.readdirSync)(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name).sort((a, b) => a.localeCompare(b)).slice(0, 500);
        const markers = { git: (0, import_node_fs16.existsSync)((0, import_node_path15.join)(p, ".git")), realmemory: (0, import_node_fs16.existsSync)((0, import_node_path15.join)(p, ".realmemory", "project.json")) };
        sendJson3(res, 200, { path: p, parent: (0, import_node_path15.dirname)(p) === p ? null : (0, import_node_path15.dirname)(p), entries, markers });
      } catch (e) {
        sendJson3(res, 400, { error: e instanceof Error ? e.message : String(e) });
      }
      return true;
    }
    return false;
  };
  const serviceCommand = async (name, b) => {
    const db = root.connection();
    switch (name) {
      case "service-scan":
        return scanSource(root, str2(b.path).trim() || ".");
      case "service-onboard": {
        const kind = PROJECT_KINDS.includes(str2(b.kind)) ? str2(b.kind) : "codebase";
        const prof = b.profile ?? {};
        const ingest = { ...DEFAULT_INGEST, ...b.ingest ?? {} };
        ingest.maxDocs = Math.min(200, Math.max(0, Number(ingest.maxDocs) || 0));
        const name2 = str2(b.name).trim();
        const defaults = defaultProfile(kind, name2 || "this project");
        const r = startOnboarding(
          root,
          {
            path: str2(b.path),
            name: name2,
            kind,
            purpose: str2(b.purpose),
            ingest,
            projectId: str2(b.projectId) || null,
            profile: {
              slug: str2(prof.slug) || defaults.slug,
              name: str2(prof.name) || defaults.name,
              role: str2(prof.role) || defaults.role,
              principles: Array.isArray(prof.principles) ? strList(prof.principles) : defaults.principles,
              preferences: Array.isArray(prof.preferences) ? strList(prof.preferences) : defaults.preferences
            }
          },
          processingProvider(settings)
        );
        return r;
      }
      case "service-preview-files":
        return previewInstructionFiles(root, str2(b.projectId), str2(b.profile) || null, brain());
      case "service-write-files": {
        const files = Array.isArray(b.files) ? b.files.map((f) => ({ name: str2(f.name), content: str2(f.content) })) : [];
        return writeInstructionFiles(root, str2(b.projectId), files, brain(), str2(b.profile) || null);
      }
      case "service-project-update":
        return updateProject(db, str2(b.projectId), { name: str2(b.name) || void 0, purpose: typeof b.purpose === "string" ? b.purpose : void 0, kind: PROJECT_KINDS.includes(str2(b.kind)) ? str2(b.kind) : void 0 });
      case "service-profile-save":
        if (!getProject(db, str2(b.projectId))) throw new Error("Project not found.");
        return upsertProfile(db, str2(b.projectId), { slug: str2(b.slug) || void 0, name: str2(b.name), role: str2(b.role), principles: strList(b.principles), preferences: strList(b.preferences) });
      case "service-settings": {
        const next = applySettingsPatch(settings, b.patch ?? {});
        const embedChanged = JSON.stringify(next.embedding) !== JSON.stringify(settings.embedding);
        const remoteChanged = JSON.stringify(next.remote) !== JSON.stringify(settings.remote);
        saveSettings(next);
        settings = next;
        root.patchConfig({ summaryProvider: processingProvider(settings) });
        if (embedChanged && !restartRequired.includes("embedding")) restartRequired = [...restartRequired, "embedding"];
        if (remoteChanged) await startRemote();
        scheduleMaintenance();
        if (settings.learning.readSessionLogs) learning.start();
        else await learning.stop();
        return { settings: publicSettings(settings), restartRequired, remote: remoteState };
      }
      case "service-test-model": {
        const provider = processingProvider(settings);
        if (!provider) throw new Error("No processing model is configured (choose a provider, model and key first).");
        const t0 = Date.now();
        const text = await callSummaryProvider(provider, 'Reply with exactly this JSON and nothing else: {"ok": true}');
        return { ok: true, ms: Date.now() - t0, sample: text.slice(0, 200), model: provider.model };
      }
      case "service-agent-plug": {
        const key = str2(b.agent).trim().toLowerCase();
        if (!key || key.length > 80) throw new Error("Name the agent.");
        const others = settings.unpluggedAgents.filter((k) => k !== key);
        settings = { ...settings, unpluggedAgents: b.plugged === false ? [...others, key] : others };
        saveSettings(settings);
        return { agent: key, plugged: b.plugged !== false };
      }
      case "service-token-create": {
        const projectId = str2(b.projectId) || null;
        if (projectId && !getProject(db, projectId)) throw new Error("Project not found.");
        const r = createAccessToken(db, { label: str2(b.label), projectId, profileSlug: str2(b.profile) || null });
        const base = remoteBase();
        return { ...r, remote: base && projectId ? remoteSnippets({ baseUrl: base, projectId, profile: str2(b.profile) || null }) : null, remoteBase: base };
      }
      case "service-token-revoke":
        return { revoked: revokeAccessToken(db, str2(b.id)) };
      case "service-learning-erase":
        await learning.erase();
        return { erased: true };
      case "service-learning-forget":
        if (!await learning.forget(str2(b.id), str2(b.text))) throw new Error("This lesson changed or is gone. Look at the list again.");
        return { forgotten: true };
      case "service-maintenance-run":
        return runMaintenance(root, { useModel: settings.maintenance.useModel });
      case "service-autostart":
        return b.enabled === true ? enableAutostart(process.execPath, binPath()) : disableAutostart();
      case "service-restart": {
        const child = (0, import_node_child_process3.spawn)(process.execPath, [binPath(), "restart"], { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
        child.unref();
        return { restarting: true };
      }
      case "service-stop":
        setTimeout(() => void shutdown(0), 250);
        return { stopping: true, startCommand: `node ${binPath()} start` };
      default:
        return void 0;
    }
  };
  const extraHandler = async (req, res, url) => {
    const pathname = url.pathname;
    if (McpHttpService.matches(pathname)) {
      await mcp.handle(req, res, "local");
      return true;
    }
    if (pathname === "/api/service/ping") {
      if (!hostAllowed(req, allowedHosts)) return sendJson3(res, 421, { error: "Host not allowed." }), true;
      sendJson3(res, 200, { ok: true, pid: process.pid, version: VERSION, brainId: settings.brainId });
      return true;
    }
    if (pathname.startsWith("/api/service/")) {
      if (!hostAllowed(req, allowedHosts)) return sendJson3(res, 421, { error: "Host not allowed." }), true;
      if (req.method !== "GET") return sendJson3(res, 405, { error: "Method Not Allowed" }), true;
      const site = req.headers["sec-fetch-site"];
      if (site && site !== "same-origin" && site !== "none") return sendJson3(res, 403, { error: "Cross-site request refused." }), true;
      try {
        if (await serviceRead(pathname, url, res)) return true;
      } catch (e) {
        sendJson3(res, 400, { error: e instanceof Error ? e.message : String(e) });
        return true;
      }
      sendJson3(res, 404, { error: "Not Found" });
      return true;
    }
    if (pathname.startsWith("/api/command/service-")) {
      const refused = commandGuard(req, allowedHosts);
      if (refused) return sendJson3(res, 403, { error: refused }), true;
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        return sendJson3(res, 400, { error: e instanceof Error ? e.message : String(e) }), true;
      }
      try {
        const out = await serviceCommand(pathname.slice("/api/command/".length), body);
        if (out === void 0) sendJson3(res, 404, { error: "Unknown command." });
        else sendJson3(res, 200, out);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        sendJson3(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
      }
      return true;
    }
    return false;
  };
  const http = await new Promise((resolveListen, reject) => {
    const srv = startBrowserServer(root, {
      port: port2,
      ownLifecycle: false,
      allowedHosts,
      extraHandler,
      onError: (err) => reject(err.code === "EADDRINUSE" ? new Error(`Port ${port2} is in use. Is another RealMemory (or an agent's old built-in UI) running? Stop it, or change "port" in ${paths.settings()}.`) : err),
      onListening: () => resolveListen(srv)
    });
  }).catch(async (e) => {
    await root.close();
    throw e;
  });
  writeState({ pid: process.pid, port: port2, url: `http://127.0.0.1:${port2}`, version: VERSION, startedAt, brainId: settings.brainId, managedBy: opts.managedBy ?? "foreground" });
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));
  if (process.platform !== "win32") process.on("SIGHUP", () => void shutdown(0));
  await startRemote();
  scheduleMaintenance();
  scheduleFirstMaintenance(root, () => settings.maintenance.enabled, { useModel: () => settings.maintenance.useModel });
  if (settings.learning.readSessionLogs) learning.start();
  console.error(`[realmemory] service ${VERSION} ready: app and MCP at http://127.0.0.1:${port2} (brain ${settings.brainName}, store ${settings.storagePath})`);
}

// src/service/cli.ts
init_projects();
var SUBCOMMANDS = /* @__PURE__ */ new Set(["serve", "start", "stop", "restart", "status", "enable", "disable", "logs", "open", "mcp", "connect", "token", "projects", "help", "version"]);
var HELP = `RealMemory ${VERSION}: long-term memory for coding agents.

Service
  realmemory start            Start the service in the background
  realmemory stop             Stop it
  realmemory restart          Stop, then start
  realmemory status [--json]  Is it running, where, and is automatic start on
  realmemory enable           Start automatically when you log in
  realmemory disable          Turn automatic start off (does not stop it)
  realmemory logs [-n 50]     Show the service log
  realmemory open             Start if needed and open the app in your browser
  realmemory serve            Run in the foreground (what start, systemd and launchd run)

Agents
  realmemory mcp [--project ID] [--profile SLUG]
                              stdio MCP bridge for agents on this machine (starts the service if needed)
  realmemory mcp --remote URL [--token-env VAR]
                              stdio bridge to a brain on another machine
  realmemory connect [--client NAME] [--remote URL]
                              Print connection settings for the project in this folder
  realmemory projects         List projects in this brain
  realmemory token create --label NAME [--project ID] [--profile SLUG]
  realmemory token list | token revoke ID

The app runs at http://127.0.0.1:9333 while the service is up. Settings and logs: ${paths.settings().replace(/settings\.json$/, "")}
`;
function flag(args, name) {
  const i = args.indexOf(name);
  if (i !== -1 && i + 1 < args.length) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : void 0;
}
function openBrowser(url) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    (0, import_node_child_process4.spawn)(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch {
  }
}
function tail(file, lines) {
  if (!(0, import_node_fs17.existsSync)(file)) return "(no log yet)";
  const size = (0, import_node_fs17.statSync)(file).size;
  const len = Math.min(size, 256 * 1024);
  const fd = (0, import_node_fs17.openSync)(file, "r");
  const buf = Buffer.alloc(len);
  (0, import_node_fs17.readSync)(fd, buf, 0, len, size - len);
  (0, import_node_fs17.closeSync)(fd);
  return buf.toString("utf8").split(/\r?\n/).slice(-lines - 1).join("\n");
}
async function withStore(fn) {
  const store = new MemoryStore({ ...storeConfigFrom(loadSettings()), embeddingModel: null });
  await store.init();
  try {
    return await fn(store);
  } finally {
    await store.close();
  }
}
async function runCli(argv) {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "help":
      process.stdout.write(HELP);
      return 0;
    case "version":
      process.stdout.write(`${VERSION}
`);
      return 0;
    case "serve": {
      const managedBy = process.env.INVOCATION_ID ? "systemd" : process.env.XPC_SERVICE_NAME === "io.realhax.realmemory" ? "launchd" : args.includes("--detached") ? "detached" : "foreground";
      const port2 = flag(args, "--port");
      await runService({ managedBy, port: port2 ? Number(port2) : void 0 });
      return -1;
    }
    case "start": {
      const r = await startService();
      console.log(r.message);
      if (r.started || r.already) console.log(`App: ${r.status.url}`);
      return r.started || r.already ? 0 : 1;
    }
    case "stop": {
      const r = await stopService();
      console.log(r.message);
      if (r.wasRunning) console.log(`Start it again with: realmemory start   (or: node ${binPath()} start)`);
      return r.stopped ? 0 : 1;
    }
    case "restart": {
      const r = await restartService();
      console.log(r.message);
      return r.started ? 0 : 1;
    }
    case "status": {
      const st = await serviceStatus();
      const auto = autostartStatus();
      if (args.includes("--json")) {
        console.log(JSON.stringify({ ...st, autostart: auto, settings: paths.settings(), log: paths.log() }, null, 2));
      } else {
        console.log(st.running ? `running   ${st.url}  pid ${st.pid}  version ${st.version}${st.managedBy ? `  (${st.managedBy})` : ""}` : `stopped${st.stale ? " (cleaned up a stale state file)" : ""}. Start with: realmemory start`);
        console.log(`autostart ${auto.enabled ? "on" : "off"} (${auto.method})`);
        console.log(`settings  ${paths.settings()}`);
        console.log(`log       ${paths.log()}`);
      }
      return st.running ? 0 : 3;
    }
    case "enable": {
      const s = enableAutostart(process.execPath, binPath());
      console.log(`Automatic start is ${s.enabled ? "on" : "still off"} (${s.method}${s.file ? `: ${s.file}` : ""}).`);
      console.log(s.note);
      return s.enabled ? 0 : 1;
    }
    case "disable": {
      const s = disableAutostart();
      console.log(`Automatic start is ${s.enabled ? "still on" : "off"} (${s.method}). The running service was not stopped.`);
      return s.enabled ? 1 : 0;
    }
    case "logs":
      console.log(tail(paths.log(), Number(flag(args, "-n") ?? 60)));
      return 0;
    case "open": {
      const r = await startService();
      if (!r.started && !r.already) {
        console.error(r.message);
        return 1;
      }
      console.log(`Opening ${r.status.url}`);
      openBrowser(r.status.url);
      return 0;
    }
    case "mcp":
      await runBridge({
        project: flag(args, "--project"),
        profile: flag(args, "--profile"),
        remote: flag(args, "--remote"),
        tokenEnv: flag(args, "--token-env"),
        autoStart: args.includes("--no-autostart") ? false : void 0
      });
      return -1;
    case "connect": {
      const client = flag(args, "--client");
      const remote = flag(args, "--remote");
      const { marker } = findProjectRoot(process.cwd());
      const projectId = flag(args, "--project") ?? marker?.projectId;
      const profile = flag(args, "--profile") ?? marker?.defaultProfile;
      const snippets = remote && projectId ? remoteSnippets({ baseUrl: remote, projectId, profile }) : localSnippets({ projectId, profile });
      if (!projectId) console.log("No .realmemory/project.json here, so these settings let the agent pick a project with select_project. Onboard the folder in the app to pin it.\n");
      for (const s of snippets.filter((x) => !client || x.client === client)) {
        console.log(`## ${s.label}  (${s.where})
${s.code}
${s.instructions}
`);
      }
      return 0;
    }
    case "projects":
      return withStore((store) => {
        const rows = listProjects(store.connection());
        if (!rows.length) console.log("No projects yet. Onboard one in the app.");
        for (const p of rows) console.log(`${p.id}  ${p.name}  (${p.kind}, ${p.memories} memories)  profiles: ${p.profiles.map((f) => f.slug).join(", ") || "-"}`);
        return 0;
      });
    case "token": {
      const sub2 = args[0];
      return withStore((store) => {
        const db = store.connection();
        if (sub2 === "create") {
          const projectId = flag(args, "--project") ?? null;
          if (projectId && !getProject(db, projectId)) {
            console.error(`Unknown project ${projectId}`);
            return 1;
          }
          const r = createAccessToken(db, { label: flag(args, "--label") ?? "CLI token", projectId: projectId ? getProject(db, projectId).id : null, profileSlug: flag(args, "--profile") ?? null });
          console.log(`${r.token}

Shown once. Token id ${r.info.id}. Revoke with: realmemory token revoke ${r.info.id}`);
          return 0;
        }
        if (sub2 === "revoke" && args[1]) {
          const ok = revokeAccessToken(db, args[1]);
          console.log(ok ? `Revoked ${args[1]}.` : `No active token ${args[1]}.`);
          return ok ? 0 : 1;
        }
        for (const t of listAccessTokens(db)) console.log(`${t.id}  ${t.label}  project ${t.projectId ?? "any"}  ${t.revokedAt ? "revoked" : `last used ${t.lastUsedAt ?? "never"}`}`);
        return 0;
      });
    }
    default:
      process.stdout.write(HELP);
      return 1;
  }
}

// src/bin.ts
function parseArgs(argv) {
  let ui2 = false;
  let port2 = 9333;
  let noBrowser2 = false;
  let doctor2 = false;
  let resetSelf2 = null;
  for (const a of argv.slice(2)) {
    if (a === "--ui") {
      ui2 = true;
    } else if (a.startsWith("--ui=")) {
      ui2 = true;
      const p = Number.parseInt(a.slice(5), 10);
      if (!Number.isNaN(p)) port2 = p;
    } else if (a.startsWith("--port=")) {
      const p = Number.parseInt(a.slice(7), 10);
      if (!Number.isNaN(p)) port2 = p;
    } else if (a === "--no-browser") {
      noBrowser2 = true;
    } else if (a === "--doctor") {
      doctor2 = true;
    }
  }
  resetSelf2 = parseResetScope(argv);
  return { ui: ui2, port: port2, noBrowser: noBrowser2, doctor: doctor2, resetSelf: resetSelf2 };
}
var sub = process.argv[2];
var isSubcommand = !!sub && SUBCOMMANDS.has(sub);
var { ui, port, noBrowser, doctor, resetSelf } = isSubcommand ? { ui: false, port: 9333, noBrowser: false, doctor: false, resetSelf: null } : parseArgs(process.argv);
if (isSubcommand) {
  runCli(process.argv.slice(2)).then((code) => {
    if (code >= 0) process.exit(code);
  }).catch((err) => {
    console.error(`realmemory ${sub}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
} else if (resetSelf) {
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(async () => {
    const scope = resetSelf;
    let report = [];
    if (scope === "traits" || scope === "all") {
      const before2 = await store.getMeta(TRAITS_META_KEY);
      const after = await resetTraits(store);
      report.push(
        `traits: reset to baseline ${JSON.stringify(after)}` + (before2 ? ` (was ${before2})` : " (was baseline \u2014 no-op)")
      );
      try {
        await store.store({
          content: `I reset my trait vector to baseline (${scope}). ${before2 ? "Previous traits were drifted." : "No prior drift existed."}`,
          type: "self_model",
          scope: "project",
          confidence: 0.7,
          tags: ["self-episode", "reset-self", scope],
          metadata: {
            category: "commitment",
            scope,
            before: before2 ?? null,
            after,
            source: "reset-self"
          }
        });
      } catch {
      }
    }
    if (scope === "affect" || scope === "all") {
      try {
        const before2 = await store.getMeta("affect:v1");
        await resetAffect(store);
        report.push(
          `affect: reset to empty${before2 ? ` (was ${before2.length} bytes)` : " (was empty \u2014 no-op)"}`
        );
      } catch {
        report.push("affect: reset attempted (non-fatal)");
      }
    }
    if (scope === "identity" || scope === "all") {
      try {
        const archived = await store.archiveByType("self_model");
        report.push(
          `identity: archived ${archived} self_model memories`
        );
      } catch {
        report.push("identity: reset attempted (store method missing \u2014 non-fatal)");
      }
    }
    for (const line of report) {
      console.log(`[realmemory reset-self] ${line}`);
    }
    return store.close();
  }).then(() => {
    process.exit(0);
  }).catch((err) => {
    console.error(
      `realmemory reset-self: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (doctor) {
  let exitCode = 0;
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(() => printDoctorTable(store)).then((code) => {
    exitCode = code;
    return store.close();
  }).then(() => {
    process.exit(exitCode);
  }).catch((err) => {
    console.error(
      `realmemory doctor: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (ui) {
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(() => startBrowserServer(store, { port, allowedHosts: config.allowedHosts })).catch((err) => {
    console.error("[realmemory] UI server failed to start:", err);
    process.exit(1);
  });
} else if (noBrowser) {
  startMcpServer(
    { ...loadConfig(), autoStartBrowser: false },
    { ownLifecycle: true }
  ).catch((err) => {
    console.error("[realmemory] MCP server failed to start:", err);
    process.exit(1);
  });
} else {
  startMcpServer(void 0, { ownLifecycle: true }).catch((err) => {
    console.error("[realmemory] MCP server failed to start:", err);
    process.exit(1);
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  parseArgs
});
