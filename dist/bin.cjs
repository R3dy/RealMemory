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
async function relateMemories(store, sourceId, targetId, type, reason, actor = "ui") {
  const db = store.connection();
  const rel = await store.relate(sourceId, targetId, type);
  const detail = { relationshipId: rel.id, type, sourceId, targetId };
  recordEvent(db, sourceId, "relate", reason?.trim() || null, { ...detail, direction: "outgoing" }, actor);
  recordEvent(db, targetId, "relate", reason?.trim() || null, { ...detail, direction: "incoming" }, actor);
  return rel;
}
async function reinforceMemory(store, id2, reason, actor = "ui") {
  const why = requireReason(reason);
  const prev = readAnyMemory(store, id2);
  if (!prev || prev.status !== "active") throw new MemoryNotFoundError(id2);
  const history = Array.isArray(prev.metadata.reinforced) ? prev.metadata.reinforced : [];
  const next = await store.update(id2, {
    reinforce: true,
    metadata: { reinforced: [...history, { date: nowIso(), context: why }] }
  });
  recordEvent(store.connection(), id2, "reinforce", why, { before: snapshot(prev), after: snapshot(next) }, actor);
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
var DEWEIGHT_FACTOR, MIN_CONFIDENCE, REMOVED;
var init_lifecycle = __esm({
  "src/lifecycle.ts"() {
    "use strict";
    init_errors();
    DEWEIGHT_FACTOR = 0.6;
    MIN_CONFIDENCE = 0.05;
    REMOVED = "[removed: source purged]";
  }
});

// src/project-id.ts
function deriveProjectId(cwd) {
  return (0, import_node_crypto2.createHash)("sha256").update(cwd).digest("hex").slice(0, 16);
}
var import_node_crypto2;
var init_project_id = __esm({
  "src/project-id.ts"() {
    "use strict";
    import_node_crypto2 = require("crypto");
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
  const id2 = `prj_${(0, import_node_crypto3.randomBytes)(6).toString("hex")}`;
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
  const clean = (a) => (a ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 30).map((s) => s.slice(0, 400));
  const existing = getProfile(db, projectId, slug);
  if (existing) {
    db.prepare("UPDATE agent_profiles SET name = ?, role = ?, principles = ?, preferences = ?, updated_at = ? WHERE id = ?").run(
      input.name.trim().slice(0, 80) || existing.name,
      input.role.trim().slice(0, 2e3),
      JSON.stringify(clean(input.principles)),
      JSON.stringify(clean(input.preferences)),
      t,
      existing.id
    );
  } else {
    db.prepare(
      "INSERT INTO agent_profiles (id, project_id, slug, name, role, principles, preferences, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      `apf_${(0, import_node_crypto3.randomBytes)(6).toString("hex")}`,
      projectId,
      slug,
      input.name.trim().slice(0, 80) || slug,
      input.role.trim().slice(0, 2e3),
      JSON.stringify(clean(input.principles)),
      JSON.stringify(clean(input.preferences)),
      t,
      t
    );
  }
  return getProfile(db, projectId, slug);
}
function pathFingerprint(p) {
  return (0, import_node_crypto3.createHash)("sha256").update((0, import_node_path4.resolve)(p)).digest("hex").slice(0, 8);
}
function defaultProjectName(dir) {
  try {
    const pkg = JSON.parse((0, import_node_fs4.readFileSync)((0, import_node_path4.join)(dir, "package.json"), "utf8"));
    if (pkg.name && typeof pkg.name === "string") return pkg.name.replace(/^@[^/]+\//, "");
  } catch {
  }
  return (0, import_node_path4.basename)((0, import_node_path4.resolve)(dir));
}
var import_node_crypto3, import_node_fs4, import_node_path4, MARKER_RELATIVE;
var init_projects = __esm({
  "src/service/projects.ts"() {
    "use strict";
    import_node_crypto3 = require("crypto");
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
var MIGRATIONS = {
  1: SCHEMA_V1,
  2: SCHEMA_V2,
  3: SCHEMA_V3,
  4: SCHEMA_V4,
  5: SCHEMA_V5,
  6: SCHEMA_V6,
  7: SCHEMA_V7,
  8: SCHEMA_V8,
  9: SCHEMA_V9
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
function computeRecencyFactor(createdAt, halfLifeDays, now4 = /* @__PURE__ */ new Date()) {
  const ageMs = now4.getTime() - new Date(createdAt).getTime();
  const ageDays = ageMs / (1e3 * 60 * 60 * 24);
  return Math.exp(-ageDays / halfLifeDays);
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
    const before = o.slice(0, at).trimEnd();
    const after = o.slice(at + i.length);
    const startsClean = before === "" || /[.!?:;]$/.test(before) || /\n\s*$/.test(o.slice(0, at));
    const endsClean = after.trim() === "" || /^\s*[.!?\n]/.test(after) || /[.!?]$/.test(i) && /^\s/.test(after);
    if (startsClean && endsClean) return true;
  }
  return false;
}

// src/config.ts
var import_node_fs = require("fs");
var import_node_path = require("path");
var import_node_os = require("os");
var DEFAULTS = {
  storagePath: "~/.opencode/realmemory/data.db",
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  decayHalfLifeDays: 30,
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
    const { dirname: dirname8, join: join13 } = await import("path");
    const { resolve: resolve7 } = await import("path");
    const { homedir: homedir8 } = await import("os");
    const raw = config.storagePath.startsWith("~") ? join13(homedir8(), config.storagePath.slice(1)) : resolve7(config.storagePath);
    env.cacheDir = dirname8(raw);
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
  constructor(config) {
    const loaded = config ?? loadConfig();
    validateConfig(loaded);
    this.config = {
      decayHalfLifeDays: 30,
      archiveThreshold: 0.05,
      ...loaded
    };
  }
  get decayHalfLifeDays() {
    return this.config.decayHalfLifeDays ?? 30;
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
        const matches2 = [];
        for (const row of rows) {
          const embedding = embeddingFromBuffer(row.embedding);
          if (!embedding) continue;
          const sim = cosineSimilarity(vec, embedding);
          if (sim >= threshold && addsNothing(content, row.content)) matches2.push({ row, sim });
        }
        matches2.sort((x, y) => y.sim - x.sim);
        return this.preferVisible(matches2.map((m) => m.row));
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
    const matches = candidates.filter(
      (c, i) => rawScores[i] / maxRaw >= DUPLICATE_KEYWORD_RELEVANCE && tokenOverlap(content, c.content) >= DUPLICATE_TOKEN_OVERLAP && addsNothing(content, c.content)
    );
    return this.preferVisible(matches);
  }
  /** The best match this project can already see, else the best match in another project. */
  preferVisible(matches) {
    const visible = matches.find((m) => m.project_id === null || m.project_id === (this.config.projectId ?? null));
    return visible ?? matches[0] ?? null;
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
    const scope = query.scope ?? "all";
    if (scope === "project") {
      const pid = this.config.projectId ?? null;
      where.push("project_id IS ?");
      params.push(pid);
    } else if (scope === "global") {
      where.push("project_id IS NULL");
    } else if (!this.browsesAllProjects) {
      const pid = this.config.projectId ?? null;
      where.push("(project_id IS ? OR project_id IS NULL)");
      params.push(pid);
    }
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
   * `relevance × storedWeight`, their `accessCount` is bumped and weight
   * recomputed, and one-hop related memories are attached when `traverse` is
   * true (default). Applies scope/type/tag filters and a relevance threshold.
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
  /**
   * Build the WHERE clause + params for the structured filters shared by
   * recall paths: status, scope, types, tags. Does NOT include the FTS MATCH.
   * `prefix` is applied to column names (e.g. "m.") to avoid ambiguity when
   * joining memories_fts and memories.
   */
  buildRecallFilter(query, prefix = "") {
    const where = [`${prefix}status = 'active'`];
    const params = [];
    const scope = query.scope ?? "all";
    if (scope === "project") {
      const pid = this.config.projectId ?? null;
      where.push(`${prefix}project_id IS ?`);
      params.push(pid);
    } else if (scope === "global") {
      where.push(`${prefix}project_id IS NULL`);
    } else if (!this.browsesAllProjects) {
      const pid = this.config.projectId ?? null;
      where.push(`(${prefix}project_id IS ? OR ${prefix}project_id IS NULL)`);
      params.push(pid);
    }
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
    const scored = [];
    for (const row of rows) {
      const embedding = embeddingFromBuffer(row.embedding);
      if (embedding) {
        const sim = cosineSimilarity(queryEmbedding, embedding);
        if (sim < threshold) continue;
        scored.push({ row, relevance: sim, matchedBy: "semantic" });
      } else if (keywordIds.has(row.id)) {
        const rel = 0.3;
        if (rel < threshold) continue;
        scored.push({ row, relevance: rel, matchedBy: "keyword" });
      }
    }
    scored.sort((a, b) => {
      const fa = a.relevance * a.row.weight;
      const fb = b.relevance * b.row.weight;
      return fb - fa;
    });
    if (query.trace) {
      query.trace.candidates = scored.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: c.relevance * c.row.weight,
        matchedBy: c.matchedBy
      }));
    }
    const top = scored.slice(0, limit);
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
    const scored = [];
    for (let i = 0; i < rows.length; i++) {
      const relevance = rawScores[i] / maxRaw;
      if (relevance < threshold) continue;
      scored.push({ row: rows[i], relevance, matchedBy: "keyword" });
    }
    scored.sort((a, b) => {
      const fa = a.relevance * a.row.weight;
      const fb = b.relevance * b.row.weight;
      return fb - fa;
    });
    if (query.trace) {
      query.trace.candidates = scored.slice(0, 25).map((c) => ({
        id: c.row.id,
        relevance: c.relevance,
        weight: c.row.weight,
        score: c.relevance * c.row.weight,
        matchedBy: c.matchedBy
      }));
    }
    const top = scored.slice(0, limit);
    if (top.length === 0) return [];
    return this.finalizeRecallResults(top, query.query, traverse, maxRelated);
  }
  /**
   * Shared post-processing: build RecallResult objects, bump access_count +
   * recompute weight, and optionally traverse one-hop relationships.
   */
  async finalizeRecallResults(scored, _queryText, traverse, maxRelated) {
    const db = this.requireDb();
    const now4 = (/* @__PURE__ */ new Date()).toISOString();
    const bumpStmt = db.prepare(
      "UPDATE memories SET access_count = access_count + 1, weight = ?, last_used_at = ?, updated_at = ? WHERE id = ?"
    );
    const results = [];
    const resultIds = /* @__PURE__ */ new Set();
    for (const { row, relevance, matchedBy } of scored) {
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
        score: relevance * row.weight,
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
    const outRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.target_id AND m.status = 'active'
         WHERE r.source_id = ?`
    ).all(memoryId);
    const inRows = db.prepare(
      `SELECT m.* FROM relationships r
         JOIN memories m ON m.id = r.source_id AND m.status = 'active'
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
    const scope = query.scope ?? "all";
    if (scope === "project") {
      const pid = this.config.projectId ?? null;
      where.push("project_id IS ?");
      params.push(pid);
    } else if (scope === "global") {
      where.push("project_id IS NULL");
    } else if (!this.browsesAllProjects) {
      const pid = this.config.projectId ?? null;
      where.push("(project_id IS ? OR project_id IS NULL)");
      params.push(pid);
    }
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
        "SELECT id, content, type, scope, weight, confidence, tags, domain, embedding, updated_at FROM memories WHERE status = 'active' AND type IN ('lesson_learned', 'contextual_note') ORDER BY updated_at DESC LIMIT 1000"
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
   * for ({@link askedFor}) has no age and is never archived here. Call this on a
   * timer in a long-lived app to keep the store from accumulating stale,
   * low-weight memories.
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
    const halfLifeDays = this.decayHalfLifeDays;
    const archiveStmt = db.prepare(
      `UPDATE memories SET status = 'archived', weight = ? WHERE id = ?`
    );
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
        { decayHalfLifeDays: halfLifeDays }
      );
      if (weight < archiveThreshold && !ageless) {
        archiveStmt.run(weight, row.id);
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
var import_node_crypto4 = require("crypto");
init_lifecycle();

// src/activity.ts
init_lifecycle();
var MAX_IDS = 20;
var SAME_RUN_MS = 6e4;
var SAME_SAVE_MS = 5e3;
var BULK_ACTORS = /* @__PURE__ */ new Set(["onboarding", "system"]);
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
function words2(s) {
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
  for (const r of group) for (const w of /* @__PURE__ */ new Set([...words2(r.content), ...j(r.tags, [])])) freq.set(w, (freq.get(w) ?? 0) + 1);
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
      const overlap2 = words2(r.content).filter((w) => terms.includes(w));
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
  const method = useModel ? `model:${providerName(store.settings.summaryProvider)}/${store.settings.summaryProvider.model}` : "heuristic";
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
  const clip2 = (s, n) => typeof s === "string" ? s.trim().slice(0, n) : void 0;
  db.prepare("UPDATE knowledge SET title = ?, when_text = ?, then_text = ?, steps = ?, updated_at = ? WHERE id = ?").run(
    clip2(patch.title, 120) || k.title,
    clip2(patch.when, 600) ?? k.when,
    clip2(patch.then, 1200) ?? k.then,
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
async function promoteKnowledge(root, id2, reason) {
  const db = root.connection();
  const k = getKnowledge(db, id2);
  if (!k) throw new MemoryStoreError(`Knowledge ${id2} not found.`);
  const store = k.scope === "project" && k.projectId && k.projectId !== root.projectId ? root.forProject(k.projectId) : root;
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
var import_node_fs3 = require("fs");
var import_node_crypto = require("crypto");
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
  const hash = (0, import_node_crypto.createHash)("sha256").update((0, import_node_fs3.readFileSync)(snapshotPath)).digest("hex");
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
      if (r.project_id && r.project_id !== store.projectId) return "belongs to another project";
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
init_projects();
var STUDIO_TOKEN = (0, import_node_crypto4.randomBytes)(24).toString("base64url");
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
  return a.length === b.length && (0, import_node_crypto4.timingSafeEqual)(a, b);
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
  const decay = { days: store.settings.decayHalfLifeDays ?? 30, archiveBelow: store.settings.archiveThreshold ?? 0.05, ageless: [...store.askedFor()] };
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
var import_node_fs15 = require("fs");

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
var import_node_crypto5 = require("crypto");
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
    brainId: `brn_${(0, import_node_crypto5.randomBytes)(6).toString("hex")}`,
    brainName: `${(0, import_node_os5.hostname)().split(".")[0] || "local"} brain`,
    storagePath: legacy.storagePath ?? "~/.opencode/realmemory/data.db",
    port: DEFAULT_PORT,
    remote: { enabled: false, host: "0.0.0.0", port: DEFAULT_REMOTE_PORT },
    embedding: embedModel === null || embedModel === "" ? { mode: "off", model: "Xenova/all-MiniLM-L6-v2" } : legacy.embeddingApiUrl && legacy.embeddingApiKey ? { mode: "remote", model: embedModel ?? "text-embedding-3-small", apiUrl: legacy.embeddingApiUrl, apiKey: legacy.embeddingApiKey } : { mode: "local", model: embedModel ?? "Xenova/all-MiniLM-L6-v2" },
    processing: sp ? { provider, model: sp.model, apiUrl: sp.apiUrl, apiKey: sp.apiKey } : { provider: "none", model: "" },
    maintenance: { enabled: true, intervalHours: legacy.compactingIntervalHours ?? 4 },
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
    if (m.intervalHours !== void 0) {
      const h = Number(m.intervalHours);
      if (!(h > 0 && h <= 168)) throw new Error("Maintenance interval must be between 0 and 168 hours.");
      next.maintenance.intervalHours = h;
    }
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
  const before = await serviceStatus();
  if (before.running) return { started: false, already: true, status: before, message: `RealMemory is already running at ${before.url} (pid ${before.pid}).` };
  if (before.stale) (0, import_node_fs10.rmSync)(paths.state(), { force: true });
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
var import_node_fs12 = require("fs");
var import_node_path10 = require("path");
var import_stdio2 = require("@modelcontextprotocol/sdk/server/stdio.js");
var import_streamableHttp = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

// src/service/auth.ts
var import_node_crypto6 = require("crypto");
var import_node_fs11 = require("fs");
function sha256(s) {
  return (0, import_node_crypto6.createHash)("sha256").update(s).digest("hex");
}
function localToken() {
  const p = paths.localToken();
  if ((0, import_node_fs11.existsSync)(p)) {
    const t2 = (0, import_node_fs11.readFileSync)(p, "utf8").trim();
    if (t2.length >= 32) return t2;
  }
  ensureHome();
  const t = `rml_${(0, import_node_crypto6.randomBytes)(32).toString("base64url")}`;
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
  return x.length === y.length && (0, import_node_crypto6.timingSafeEqual)(x, y);
}
function createAccessToken(db, opts) {
  const token = `rmt_${(0, import_node_crypto6.randomBytes)(32).toString("base64url")}`;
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
var import_node_fs14 = require("fs");
var import_node_os7 = require("os");
var import_node_path12 = require("path");
var import_node_child_process3 = require("child_process");

// src/service/mcp-http.ts
var import_node_crypto7 = require("crypto");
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

// src/service/agent-tools.ts
init_projects();
var SERVER_INSTRUCTIONS = `RealMemory is the long-term memory for this project, shared by every agent that works on it.
Workflow:
1. At the start of each task call get_context with a one-line description of the task. It returns the project, your role, the rules in force and the memories relevant to the task.
2. Call recall before you rely on an assumption about this project (how to build, deploy, test, who decided what).
3. Call check_action before risky or irreversible commands (deploys, deletes, migrations, force pushes).
4. Call report as things happen: kind=discovery (a fact about the project), correction (you or the user fixed a wrong belief; pass supersedes with the old memory id), decision, preference (how the user wants things done), lesson (what worked or failed), procedure (how to do a recurring task). Call report with kind=checkpoint before you finish or hand off.
Write each report as a self-contained sentence someone else could act on. Never include secrets, tokens or passwords.
If no project is selected, call list_projects and then select_project.`;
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
  supersedes: import_zod2.z.string().optional().describe("Id of a memory this corrects or replaces. It is weakened and linked as contradicted."),
  command: import_zod2.z.string().optional().describe("For lessons/corrections about a shell command: the command substring check_action should match."),
  filePath: import_zod2.z.string().optional().describe("For lessons/corrections about a file: the path substring check_action should match."),
  severity: import_zod2.z.enum(["info", "safety", "cost"]).optional().default("info").describe("safety or cost lets check_action block the matching command."),
  scope: import_zod2.z.enum(["project", "global"]).optional().default("project").describe("global only for things true in every project (user preferences).")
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
function recalled(db, entries, showScore = false) {
  const old = supersededBy(db, entries.map((e) => e.id));
  return [...entries.filter((e) => !old.has(e.id)), ...entries.filter((e) => old.has(e.id))].map(
    (e) => short(
      { id: e.id, type: e.type, content: e.content, weight: e.weight, scope: e.scope },
      `${showScore && e.score !== void 0 ? `, score ${e.score}` : ""}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}`
    )
  );
}
function profileBlock(profile) {
  if (!profile) return ["No agent profile is set for this project. Work as a careful general-purpose engineer."];
  const lines = [`Profile: ${profile.name} (\`${profile.slug}\`)`];
  if (profile.role) lines.push(`Role: ${profile.role}`);
  if (profile.principles.length) lines.push("Principles:", ...profile.principles.map((p) => `- ${p}`));
  if (profile.preferences.length) lines.push("Working preferences:", ...profile.preferences.map((p) => `- ${p}`));
  return lines;
}
function createAgentTools(root, opts = {}) {
  const db = () => root.connection();
  const requireProject = (s) => {
    if (!s.projectId) {
      throw new Error("No project is selected for this connection. Call list_projects, then select_project.");
    }
    const project = getProject(db(), s.projectId);
    if (!project) throw new Error(`Project ${s.projectId} is not known to this brain. Call list_projects.`);
    return { project, store: root.forProject(project.id), profile: getProfile(db(), project.id, s.profileSlug) };
  };
  const visible = (s, id2) => {
    const m = readAnyMemory(root, id2);
    const row = db().prepare("SELECT project_id FROM memories WHERE id = ?").get(id2);
    if (!m || !row || row.project_id !== null && row.project_id !== s.projectId) throw new Error(`Memory ${id2} not found in this project.`);
    return m;
  };
  const actor = (s) => `agent:${s.profileSlug ?? "agent"}${s.client ? `@${s.client}` : ""}`;
  return [
    {
      name: "get_context",
      description: "Start here. Returns this project's summary, your role and working preferences, the rules in force, recent decisions and checkpoints, and the memories relevant to your task.",
      inputSchema: zodToInputSchema2(getContextSchema),
      handler: async (args, s) => {
        const p = getContextSchema.parse(args);
        const { project, store, profile } = requireProject(s);
        const out = [`# ${project.name} (\`${project.id}\`)`];
        if (project.purpose) out.push(project.purpose);
        out.push("", "## You", ...profileBlock(profile));
        const listed = /* @__PURE__ */ new Set();
        const list = (m, extra = "", max) => {
          listed.add(m.id);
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
          out.push("", "## Corrections in force", "Earlier work here was rejected or had to be fixed because of these. They apply to new work too, also where the code at hand does not show them yet. The user's own instructions win if they conflict.");
          for (const m of corrections) list(m);
        }
        const rules = listKnowledge(db(), { status: "active" }).filter((k) => k.projectId === project.id || k.scope === "global");
        const reachable = db().prepare("SELECT id FROM memories WHERE status = 'active' AND (project_id IS NULL OR project_id = ?)").all(project.id);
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
              list(m, "", PREFERENCES_ROOM);
            }
          }
          if (left) out.push(`- ${left} more did not fit here. Read them with search, types ["user_preference"].`);
        }
        const patterns = withoutOutdated((await store.search({ types: ["task_pattern"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_PATTERNS })).memories);
        if (rules.length || patterns.length) {
          out.push("", "## Rules and ways of working");
          for (const k of rules.slice(0, 6)) out.push(`- [${k.code}] ${ruleText(k).replace(/\s+/g, " ")}`);
          for (const m of patterns) list(m);
        }
        store.markUsed([...listed]);
        const recent = await store.search({ types: ["session_summary", "codebase_fact"], scope: "project", sortBy: "created", sortOrder: "desc", limit: 12 });
        const notable = withoutOutdated(recent.memories).filter((m) => m.type === "session_summary" || m.category === "decision" || m.category === "correction").slice(0, 5);
        if (notable.length) {
          out.push("", "## Recent decisions and checkpoints");
          for (const m of notable) list(m, `, ${m.createdAt.slice(0, 10)}`);
        }
        if (p.task && p.task.trim()) {
          const trace = await runRecallTrace(store, { query: p.task, scope: "all", limit: p.limit + listed.size, origin: actor(s) });
          const fresh = trace.selected.filter((e) => !listed.has(e.id)).slice(0, p.limit);
          out.push("", `## Relevant to: ${p.task.trim()}`);
          if (fresh.length === 0) out.push(listed.size ? "Nothing beyond the memories above." : "Nothing stored matches this task yet.");
          out.push(...recalled(db(), fresh));
          for (const e of trace.related.filter((x) => !listed.has(x.id)).slice(0, 4)) out.push(`  - linked (${e.relationship ?? "related"}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
        } else {
          const top = await store.search({ scope: "project", sortBy: "weight", sortOrder: "desc", limit: p.limit });
          if (top.memories.length) {
            out.push("", "## Most important project memories");
            for (const m of withoutOutdated(top.memories).filter((x) => !listed.has(x.id))) out.push(short(m));
          }
        }
        const total = db().prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id).c;
        out.push("", `${total} active memories in this project. Use recall for anything specific, and report what you learn.`);
        return out.join("\n");
      }
    },
    {
      name: "recall",
      description: "Search this project's memory (and global memories) for anything relevant to a question. Semantic plus keyword, follows links between memories.",
      inputSchema: zodToInputSchema2(recallSchema2),
      handler: async (args, s) => {
        const p = recallSchema2.parse(args);
        const { store } = requireProject(s);
        const trace = await runRecallTrace(store, { query: p.query, scope: p.scope, limit: p.limit, types: p.types, origin: actor(s) });
        if (!trace.selected.length) return `No memories match "${p.query}". If you find the answer, report it.`;
        const out = recalled(db(), trace.selected, true);
        for (const e of trace.related.slice(0, 5)) out.push(`  - linked (${e.relationship ?? "related"}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
        return out.join("\n");
      }
    },
    {
      name: "report",
      description: "Record what you learned so future agents know it: discovery, decision, correction (pass supersedes), preference, lesson, procedure, or checkpoint (a short summary of where the work stands before you stop). Duplicates reinforce the existing memory.",
      inputSchema: zodToInputSchema2(reportSchema),
      handler: async (args, s) => {
        const p = reportSchema.parse(args);
        const { project, store } = requireProject(s);
        const kind = REPORT_KINDS[p.kind];
        const category = p.severity !== "info" && kind.type === "lesson_learned" ? p.severity : kind.category;
        const metadata = { reportKind: p.kind, reportedBy: s.profileSlug, client: s.client, via: s.via };
        if (p.command) metadata.command = p.command;
        if (p.filePath) metadata.filePath = p.filePath;
        let superseded = null;
        if (p.supersedes) superseded = visible(s, p.supersedes);
        const refType = p.ref ? /^https?:/.test(p.ref) ? "url" : /^#?\d+$/.test(p.ref) ? "pr" : /^[0-9a-f]{7,40}$/.test(p.ref) ? "commit" : "file" : void 0;
        const before = new Set(db().prepare("SELECT id FROM memories").all().map((x) => x.id));
        const m = await storeMemory(
          store,
          {
            content: p.content.trim().slice(0, 4e3),
            type: kind.type,
            scope: p.scope,
            category,
            tags: [.../* @__PURE__ */ new Set([...p.tags.map(String), `report:${p.kind}`])].slice(0, 20),
            confidence: kind.confidence,
            source: { project: project.id, session: s.id, ...p.ref ? { ref: p.ref, refType } : {} },
            metadata
          },
          `report:${p.kind}`,
          actor(s)
        );
        const lines = [`${before.has(m.id) ? "Already known, so reinforced instead of adding" : "Recorded"} ${p.kind} as [${m.id}] (${m.type}) in ${project.name}.`];
        if (superseded && superseded.id !== m.id) {
          try {
            await relateMemories(store, m.id, superseded.id, "contradicts", `correction by ${actor(s)}`, actor(s));
          } catch {
          }
          await deweightMemory(store, superseded.id, `superseded by ${m.id}`, actor(s));
          lines.push(`Weakened the superseded memory [${superseded.id}] and linked it as contradicted.`);
        }
        if (superseded && superseded.id === m.id) {
          lines.push("Nothing was corrected: the new text states the same thing as the memory it should replace. Report again and say what is different.");
        }
        if (p.command || p.filePath) lines.push("check_action will now surface this when a matching action comes up.");
        return lines.join("\n");
      }
    },
    {
      name: "check_action",
      description: "Before a risky or irreversible action, ask whether stored lessons, corrections or preferences say anything about it. Returns allow, warn or block with the memories behind it.",
      inputSchema: zodToInputSchema2(checkActionSchema),
      handler: async (args, s) => {
        const p = checkActionSchema.parse(args);
        const { store } = requireProject(s);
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
          if (decision === "block") out.push("Do not run this as written. Tell the user what memory blocked it; they can override.");
        }
        const query = [p.action, p.command, p.filePath].filter(Boolean).join(" ");
        const related = await store.recall({ query, scope: "all", limit: 4, types: ["lesson_learned", "user_preference", "task_pattern"], traverse: false });
        const oldRelated = supersededBy(db(), related.map((x) => x.memory.id));
        const extra = related.filter((r) => r.memory.id !== rule?.memoryId && !oldRelated.has(r.memory.id));
        if (extra.length) {
          out.push(rule ? "Also consider:" : "No hard rule matched. Related lessons and preferences:");
          for (const r of extra) out.push(short(r.memory));
        }
        if (!out.length) return "ALLOW: nothing stored about this action. If it teaches you something, report it.";
        if (!rule || decision === "none") out.unshift("ALLOW (with notes):");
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
        if (!rows.length) return "No projects yet. Onboard one in the RealMemory app (Projects > Onboard a project).";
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
      handler: async (args, s) => {
        const p = searchSchema2.parse(args);
        const { store } = requireProject(s);
        const r = await store.search({ ...p, types: p.types, sortOrder: "desc" });
        if (!r.memories.length) return "No memories match.";
        return [`${r.total} match; showing ${r.memories.length} from ${r.offset}.`, ...r.memories.map((m) => short(m, `, w ${m.weight.toFixed(2)}`))].join("\n");
      }
    },
    {
      name: "get_memory",
      description: "Read one memory in full by id, with its links.",
      inputSchema: zodToInputSchema2(idSchema),
      handler: async (args, s) => {
        const p = idSchema.parse(args);
        requireProject(s);
        visible(s, p.id);
        const full = await root.get(p.id, true);
        const { embedding: _e, ...rest } = full;
        return JSON.stringify(rest, null, 2);
      }
    },
    {
      name: "relate",
      description: "Link two memories: reinforces, contradicts, extends, exception_to, derived_from.",
      inputSchema: zodToInputSchema2(relateSchema2),
      handler: async (args, s) => {
        const p = relateSchema2.parse(args);
        const { store } = requireProject(s);
        visible(s, p.sourceId);
        visible(s, p.targetId);
        await relateMemories(store, p.sourceId, p.targetId, p.type, p.reason ?? `linked by ${actor(s)}`, actor(s));
        return `Linked [${p.sourceId}] ${p.type} [${p.targetId}].`;
      }
    },
    {
      name: "reinforce",
      description: "Confirm a memory proved right again (raises its weight). Use instead of reporting the same thing twice.",
      inputSchema: zodToInputSchema2(reinforceSchema),
      handler: async (args, s) => {
        const p = reinforceSchema.parse(args);
        const { store } = requireProject(s);
        visible(s, p.id);
        const m = await reinforceMemory(store, p.id, p.reason ?? `confirmed by ${actor(s)}`, actor(s));
        return `Reinforced [${m.id}]; weight is now ${m.weight.toFixed(2)}.`;
      }
    },
    {
      name: "archive",
      description: "Stop a memory from surfacing because it is wrong or obsolete (reversible in the app). Prefer report kind=correction with supersedes when there is a replacement.",
      inputSchema: zodToInputSchema2(archiveSchema),
      handler: async (args, s) => {
        const p = archiveSchema.parse(args);
        const { store } = requireProject(s);
        visible(s, p.id);
        archiveMemory(store, p.id, p.reason, actor(s));
        return `Archived [${p.id}]. It can be restored in the RealMemory app.`;
      }
    }
  ];
}

// src/service/mcp-http.ts
init_projects();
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
    this.tools = createAgentTools(root, opts);
  }
  root;
  sessions = /* @__PURE__ */ new Map();
  tools;
  /** Number of open MCP sessions. */
  get openSessions() {
    return this.sessions.size;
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
    if (!wanted) {
      const remote = url.searchParams.get("remote");
      const path = via === "local" ? url.searchParams.get("path") : null;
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
    const session = {
      id: "",
      via,
      principal,
      projectId,
      profileSlug: profile?.slug ?? null,
      client: null
    };
    const server = this.buildServer(session);
    const transport = new import_streamableHttp2.StreamableHTTPServerTransport({
      sessionIdGenerator: () => (0, import_node_crypto7.randomUUID)(),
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
      try {
        const text = await tool.handler(request2.params.arguments ?? {}, session);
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
function samePrincipal(a, b) {
  if (a.kind !== b.kind) return false;
  return a.kind === "local" || b.kind === "token" && a.tokenId === b.tokenId;
}

// src/consolidate.ts
function findClusters(candidates, threshold = 0.8, minCluster = 3) {
  const withEmbeddings = candidates.filter((c) => c.embedding !== null);
  if (withEmbeddings.length < minCluster) return [];
  const byType = /* @__PURE__ */ new Map();
  for (const c of withEmbeddings) {
    if (!byType.has(c.type)) byType.set(c.type, []);
    byType.get(c.type).push(c);
  }
  const clusters = [];
  for (const [, group] of byType) {
    if (group.length < minCluster) continue;
    const assigned = /* @__PURE__ */ new Set();
    for (let i = 0; i < group.length; i++) {
      if (assigned.has(group[i].id)) continue;
      const cluster = [group[i]];
      for (let j3 = 0; j3 < group.length; j3++) {
        if (i === j3) continue;
        if (assigned.has(group[j3].id)) continue;
        const sim = cosineSimilarity(
          group[i].embedding,
          group[j3].embedding
        );
        if (sim >= threshold) {
          cluster.push(group[j3]);
        }
      }
      if (cluster.length >= minCluster) {
        for (const m of cluster) assigned.add(m.id);
        const representative = cluster.reduce(
          (a, b) => a.weight >= b.weight ? a : b
        );
        clusters.push({ episodes: cluster, representative });
      }
    }
  }
  return clusters;
}
function synthesizeRule(cluster) {
  const episodes = cluster.episodes;
  const rep = cluster.representative;
  const allProject = episodes.every((e) => e.scope === "project");
  const scope = allProject ? "project" : "global";
  const tagIntersection = episodes.reduce((acc, e, idx) => {
    if (idx === 0) return new Set(e.tags);
    for (const t of acc) {
      if (!e.tags.includes(t)) acc.delete(t);
    }
    return acc;
  }, /* @__PURE__ */ new Set());
  const maxConfidence = Math.max(...episodes.map((e) => e.confidence));
  const confidence = Math.min(1, maxConfidence + 0.1 * (episodes.length - 1));
  return {
    content: rep.content,
    type: "task_pattern",
    scope,
    tags: Array.from(tagIntersection),
    domain: rep.domain ?? void 0,
    confidence,
    metadata: {
      synthesized: true,
      sourceEpisodeIds: episodes.map((e) => e.id),
      synthesizedAt: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
}
async function consolidatePass(store, config) {
  const brain = config.brain ?? {};
  const threshold = typeof brain.schemaFormationThreshold === "number" ? brain.schemaFormationThreshold : 0.8;
  const minCluster = typeof brain.schemaFormationMinCluster === "number" ? brain.schemaFormationMinCluster : 3;
  try {
    const candidates = await store.getConsolidationCandidates();
    if (candidates.length === 0) return 0;
    if (candidates.every((c) => c.embedding === null)) return 0;
    const clusters = findClusters(candidates, threshold, minCluster);
    if (clusters.length === 0) return 0;
    let rulesSynthesized = 0;
    for (const cluster of clusters) {
      try {
        const ruleInput = synthesizeRule(cluster);
        const rule = await store.store(ruleInput);
        for (const episode of cluster.episodes) {
          try {
            await store.relate(episode.id, rule.id, "derived_from");
          } catch {
          }
        }
        rulesSynthesized++;
      } catch {
      }
    }
    return rulesSynthesized;
  } catch {
    return 0;
  }
}

// src/service/maintenance.ts
init_projects();
var MAINTENANCE_META_KEY = "service:maintenance:last";
async function runMaintenance(root) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const errors = [];
  let decayed = false;
  let duplicatesMerged = 0;
  let rulesFormed = 0;
  let telemetryTrimmed = 0;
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
    for (const p of projects) {
      try {
        rulesFormed += await consolidatePass(root.forProject(p.id), root.settings);
      } catch (e) {
        errors.push(`consolidate ${p.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  try {
    telemetryTrimmed = await root.capBrainEvents(root.settings.brain?.eventRetention ?? 5e4);
  } catch (e) {
    errors.push(`telemetry: ${e instanceof Error ? e.message : String(e)}`);
  }
  const report = {
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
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
function scheduleFirstMaintenance(root, enabled, delayMs = 3e4) {
  const timer = setTimeout(() => {
    if (enabled()) void runMaintenance(root).catch(() => void 0);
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
var import_node_fs13 = require("fs");
var import_node_path11 = require("path");
var import_node_crypto8 = require("crypto");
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
      entries = (0, import_node_fs13.readdirSync)(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (files.length >= MAX_WALK) {
        truncated = true;
        break;
      }
      const full = (0, import_node_path11.join)(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith(".") && e.name !== ".github" && e.name !== ".cursor") continue;
        if (depth < 8) stack.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile()) {
        files.push((0, import_node_path11.relative)(root, full));
      }
    }
  }
  return { files: files.sort(), truncated };
}
function readText(path) {
  try {
    const st = (0, import_node_fs13.statSync)(path);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
    const buf = (0, import_node_fs13.readFileSync)(path);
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
    const lang = LANG_BY_EXT[(0, import_node_path11.extname)(f).toLowerCase()];
    if (lang) langs.set(lang, (langs.get(lang) ?? 0) + 1);
    const seg = f.split(/[\\/]/);
    const key = seg[0];
    const t = top.get(key) ?? { files: 0, dir: seg.length > 1 };
    t.files++;
    top.set(key, t);
  }
  const manifests = MANIFESTS.filter((m) => (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, m)));
  const readme = files.find((f) => /^readme(\.(md|mdx|markdown|txt|rst))?$/i.test(f)) ?? null;
  const docs = files.filter((f) => DOC_EXT.has((0, import_node_path11.extname)(f).toLowerCase()) && f !== readme && !INSTRUCTION_FILES.includes(f) && !/^(changelog|license|code_of_conduct)/i.test((0, import_node_path11.basename)(f))).slice(0, 400);
  const instructionFiles = [...INSTRUCTION_FILES, ...files.filter((f) => f.startsWith(".cursor/rules/"))].filter((f, i, a) => a.indexOf(f) === i && (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, f))).map((f) => {
    const text = readText((0, import_node_path11.join)(root, f)) ?? "";
    return { path: f, bytes: Buffer.byteLength(text), hasManagedBlock: text.includes(BLOCK_BEGIN) };
  });
  const mdCount = files.filter((f) => DOC_EXT.has((0, import_node_path11.extname)(f).toLowerCase())).length;
  const suggestedKind = manifests.length > 0 || (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, ".git")) ? mdCount > files.length * 0.7 && manifests.length === 0 ? "knowledge-base" : "codebase" : mdCount > files.length * 0.5 ? "knowledge-base" : "directory";
  let suggestedPurpose = "";
  try {
    const pkg = JSON.parse((0, import_node_fs13.readFileSync)((0, import_node_path11.join)(root, "package.json"), "utf8"));
    if (pkg.description) suggestedPurpose = pkg.description;
  } catch {
  }
  if (!suggestedPurpose && readme) suggestedPurpose = firstParagraph(readText((0, import_node_path11.join)(root, readme)) ?? "");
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
  const pkgText = readText((0, import_node_path11.join)(root, "package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText);
      const pm = (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, "pnpm-lock.yaml")) ? "pnpm" : (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, "yarn.lock")) ? "yarn" : (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, "bun.lockb")) || (0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, "bun.lock")) ? "bun" : "npm";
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
  const py = readText((0, import_node_path11.join)(root, "pyproject.toml"));
  if (py) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(py)?.[1];
    const tools = ["pytest", "ruff", "black", "mypy", "poetry", "hatch", "uv", "django", "fastapi", "flask"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(py));
    out.push({ type: "codebase_fact", category: "stack", content: `Python project${name ? ` "${name}"` : ""} (pyproject.toml)${tools.length ? ` using ${tools.join(", ")}` : ""}.`, ref: "pyproject.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  }
  const cargo = readText((0, import_node_path11.join)(root, "Cargo.toml"));
  if (cargo) out.push({ type: "codebase_fact", category: "stack", content: `Rust crate "${/^name\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? (0, import_node_path11.basename)(root)}" (Cargo.toml). Build with \`cargo build\`, test with \`cargo test\`.`, ref: "Cargo.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  const gomod = readText((0, import_node_path11.join)(root, "go.mod"));
  if (gomod) out.push({ type: "codebase_fact", category: "stack", content: `Go module ${/^module\s+(\S+)/m.exec(gomod)?.[1] ?? ""} (go.mod). Test with \`go test ./...\`.`, ref: "go.mod", tags: ["stack", "onboarding"], confidence: 0.7 });
  const make = readText((0, import_node_path11.join)(root, "Makefile"));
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
    const text = readText((0, import_node_path11.join)(root, f.path));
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
    const text = readText((0, import_node_path11.join)(root, scan.readme)) ?? "";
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
      const text = readText((0, import_node_path11.join)(root, d));
      if (!text) continue;
      const sections = markdownSections(text);
      if (!sections.length) continue;
      const title = sections[0].heading || (0, import_node_path11.basename)(d, (0, import_node_path11.extname)(d));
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
${(readText((0, import_node_path11.join)(root, scan.readme)) ?? "").slice(0, 7e3)}`);
  const pkg = readText((0, import_node_path11.join)(root, "package.json"));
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
  const jobId = `ing_${(0, import_node_crypto8.randomBytes)(6).toString("hex")}`;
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
          const before = db.prepare("SELECT COUNT(*) AS c FROM memories").get().c;
          const { ref, ...input } = d;
          await storeMemory(
            store,
            { ...input, scope: "project", source: { project: p.id, ...ref ? { ref, refType: "file" } : {} }, metadata: { onboarding: jobId } },
            "onboarding",
            "onboarding"
          );
          const after = db.prepare("SELECT COUNT(*) AS c FROM memories").get().c;
          if (after > before) progress.stored++;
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
    const path = (0, import_node_path11.join)(dir, name);
    const current = (0, import_node_fs13.existsSync)(path) ? (0, import_node_fs13.readFileSync)(path, "utf8") : null;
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
  const dir = (0, import_node_path11.resolve)(project.rootHint);
  const allowed = /* @__PURE__ */ new Set(["AGENTS.md", "SOUL.md", "CLAUDE.md"]);
  const written = [];
  const backups = [];
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  for (const f of files) {
    if (!allowed.has(f.name)) throw new Error(`Refusing to write ${f.name}.`);
    if (typeof f.content !== "string" || f.content.length > 2e5) throw new Error(`${f.name} is empty or too large.`);
    const path = (0, import_node_path11.join)(dir, f.name);
    if ((0, import_node_fs13.existsSync)(path)) {
      const old = (0, import_node_fs13.readFileSync)(path, "utf8");
      if (old === f.content) continue;
      const bdir = (0, import_node_path11.join)(realmemoryHome(), "backups", project.id);
      (0, import_node_fs13.mkdirSync)(bdir, { recursive: true });
      const b = (0, import_node_path11.join)(bdir, `${f.name}.${stamp}`);
      (0, import_node_fs13.copyFileSync)(path, b);
      backups.push(b);
    }
    (0, import_node_fs13.writeFileSync)(path, f.content);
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
  for (const list of Object.values((0, import_node_os7.networkInterfaces)())) {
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
  const mcp = new McpHttpService(root, { inhibition });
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
      srv = settings.remote.tlsCert && settings.remote.tlsKey ? (0, import_node_https.createServer)({ cert: (0, import_node_fs14.readFileSync)(settings.remote.tlsCert), key: (0, import_node_fs14.readFileSync)(settings.remote.tlsKey) }, handler) : (0, import_node_http3.createServer)(handler);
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
    maintenanceTimer = setInterval(() => void runMaintenance(root).catch(() => void 0), settings.maintenance.intervalHours * 36e5);
    maintenanceTimer.unref();
  };
  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.error("[realmemory] service stopping");
    if (maintenanceTimer) clearInterval(maintenanceTimer);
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
        files: { home: (0, import_node_path12.dirname)(paths.settings()), settings: paths.settings(), log: paths.log(), bin: binPath() },
        host: (0, import_node_os7.hostname)(),
        platform: (0, import_node_os7.platform)(),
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
    if (pathname === "/api/service/sessions") {
      sendJson3(res, 200, { sessions: db.prepare("SELECT * FROM agent_sessions ORDER BY last_seen_at DESC LIMIT 50").all(), open: mcp.openSessions });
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
      const p = (0, import_node_path12.resolve)(url.searchParams.get("path") || (0, import_node_os7.homedir)());
      try {
        const entries = (0, import_node_fs14.readdirSync)(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name).sort((a, b) => a.localeCompare(b)).slice(0, 500);
        const markers = { git: (0, import_node_fs14.existsSync)((0, import_node_path12.join)(p, ".git")), realmemory: (0, import_node_fs14.existsSync)((0, import_node_path12.join)(p, ".realmemory", "project.json")) };
        sendJson3(res, 200, { path: p, parent: (0, import_node_path12.dirname)(p) === p ? null : (0, import_node_path12.dirname)(p), entries, markers });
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
        return { settings: publicSettings(settings), restartRequired, remote: remoteState };
      }
      case "service-test-model": {
        const provider = processingProvider(settings);
        if (!provider) throw new Error("No processing model is configured (choose a provider, model and key first).");
        const t0 = Date.now();
        const text = await callSummaryProvider(provider, 'Reply with exactly this JSON and nothing else: {"ok": true}');
        return { ok: true, ms: Date.now() - t0, sample: text.slice(0, 200), model: provider.model };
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
      case "service-maintenance-run":
        return runMaintenance(root);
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
  scheduleFirstMaintenance(root, () => settings.maintenance.enabled);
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
  if (!(0, import_node_fs15.existsSync)(file)) return "(no log yet)";
  const size = (0, import_node_fs15.statSync)(file).size;
  const len = Math.min(size, 256 * 1024);
  const fd = (0, import_node_fs15.openSync)(file, "r");
  const buf = Buffer.alloc(len);
  (0, import_node_fs15.readSync)(fd, buf, 0, len, size - len);
  (0, import_node_fs15.closeSync)(fd);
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
      const before = await store.getMeta(TRAITS_META_KEY);
      const after = await resetTraits(store);
      report.push(
        `traits: reset to baseline ${JSON.stringify(after)}` + (before ? ` (was ${before})` : " (was baseline \u2014 no-op)")
      );
      try {
        await store.store({
          content: `I reset my trait vector to baseline (${scope}). ${before ? "Previous traits were drifted." : "No prior drift existed."}`,
          type: "self_model",
          scope: "project",
          confidence: 0.7,
          tags: ["self-episode", "reset-self", scope],
          metadata: {
            category: "commitment",
            scope,
            before: before ?? null,
            after,
            source: "reset-self"
          }
        });
      } catch {
      }
    }
    if (scope === "affect" || scope === "all") {
      try {
        const before = await store.getMeta("affect:v1");
        await resetAffect(store);
        report.push(
          `affect: reset to empty${before ? ` (was ${before.length} bytes)` : " (was empty \u2014 no-op)"}`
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
