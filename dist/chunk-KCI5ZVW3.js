import {
  recordEvent
} from "./chunk-S6RQV67O.js";
import {
  deriveProjectId
} from "./chunk-HMI4AK3R.js";

// src/service/projects.ts
import { createHash, randomBytes } from "crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, statSync } from "fs";
import { basename, join, resolve, dirname } from "path";
var MARKER_RELATIVE = join(".realmemory", "project.json");
function now() {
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
  let cur = resolve(dir);
  for (let i = 0; i < 40; i++) {
    const g = join(cur, ".git");
    if (existsSync(g)) {
      try {
        if (statSync(g).isDirectory()) return g;
        const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(g, "utf8"));
        if (m) {
          const wt = resolve(cur, m[1].trim());
          const common = join(wt, "commondir");
          if (existsSync(common)) return resolve(wt, readFileSync(common, "utf8").trim());
          return wt;
        }
      } catch {
        return null;
      }
    }
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return null;
}
function readGitRemote(dir) {
  const g = gitDir(dir);
  if (!g) return null;
  try {
    const cfg = readFileSync(join(g, "config"), "utf8");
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
  const abs = resolve(dir);
  out.add(deriveProjectId(abs));
  out.add(deriveProjectId(abs + "/"));
  out.add(deriveProjectId(dir));
  try {
    const real = realpathSync(abs);
    out.add(deriveProjectId(real));
  } catch {
  }
  return [...out];
}
function readMarker(dir) {
  const p = join(dir, MARKER_RELATIVE);
  if (!existsSync(p)) return null;
  try {
    const m = JSON.parse(readFileSync(p, "utf8"));
    return typeof m.projectId === "string" && /^prj_[a-z0-9]+$/.test(m.projectId) ? m : null;
  } catch {
    return null;
  }
}
function writeMarker(dir, marker) {
  const p = join(dir, MARKER_RELATIVE);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(marker, null, 2) + "\n");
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
  db.prepare("INSERT OR IGNORE INTO project_aliases (alias, project_id, kind, created_at) VALUES (?, ?, ?, ?)").run(alias, projectId, kind, now());
}
function createProject(db, input) {
  const id = `prj_${randomBytes(6).toString("hex")}`;
  const t = now();
  const name = input.name.trim().slice(0, 120) || "Untitled project";
  const remote = input.gitRemote ? normalizeGitRemote(input.gitRemote) : null;
  db.prepare(
    "INSERT INTO projects (id, name, slug, kind, purpose, root_hint, git_remote, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(id, name, slugify(name), input.kind ?? "codebase", (input.purpose ?? "").slice(0, 4e3), input.rootPath ?? null, remote, t, t);
  if (remote) addAlias(db, `git:${remote}`, id, "git-remote");
  return getProject(db, id);
}
function updateProject(db, id, patch) {
  const p = getProject(db, id);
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
    now(),
    p.id
  );
  if (remote) addAlias(db, `git:${remote}`, p.id, "git-remote");
  return getProject(db, p.id);
}
function detectFolder(db, path) {
  const abs = resolve(path);
  const exists = existsSync(abs);
  const isDirectory = exists && statSync(abs).isDirectory();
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
  const t = now();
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
      `apf_${randomBytes(6).toString("hex")}`,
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
  return createHash("sha256").update(resolve(p)).digest("hex").slice(0, 8);
}
function defaultProjectName(dir) {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (pkg.name && typeof pkg.name === "string") return pkg.name.replace(/^@[^/]+\//, "");
  } catch {
  }
  return basename(resolve(dir));
}

export {
  MARKER_RELATIVE,
  slugify,
  normalizeGitRemote,
  readGitRemote,
  legacyPathIds,
  readMarker,
  writeMarker,
  getProject,
  listProjects,
  addAlias,
  createProject,
  updateProject,
  detectFolder,
  attachLegacyMemories,
  listProfiles,
  getProfile,
  upsertProfile,
  pathFingerprint,
  defaultProjectName
};
