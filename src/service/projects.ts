import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { basename, join, resolve, dirname } from "node:path";
import { deriveProjectId } from "../project-id";
import { recordEvent } from "../lifecycle";
import type { DbConnection } from "../db/connection";

/** A project as the service and the app see it. */
export interface Project {
  id: string;
  name: string;
  slug: string;
  kind: ProjectKind;
  purpose: string;
  rootHint: string | null;
  gitRemote: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProjectKind = "codebase" | "knowledge-base" | "directory";

/** An agent's role and working style on one project. */
export interface AgentProfile {
  id: string;
  projectId: string;
  slug: string;
  name: string;
  role: string;
  principles: string[];
  preferences: string[];
  createdAt: string;
  updatedAt: string;
}

/** The committable identity file written to `<project>/.realmemory/project.json`. */
export interface ProjectMarker {
  projectId: string;
  name: string;
  brainId: string;
  brainName: string;
  defaultProfile?: string;
}

export const MARKER_RELATIVE = join(".realmemory", "project.json");

function now(): string {
  return new Date().toISOString();
}

/** Lowercase, dash-separated slug (max 40 chars). */
export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "project"
  );
}

/**
 * Normalize a git remote so the HTTPS and SSH forms of the same repository
 * match: `git@github.com:R3dy/RealMemory.git` and
 * `https://github.com/R3dy/RealMemory` both become `github.com/r3dy/realmemory`.
 */
export function normalizeGitRemote(url: string): string | null {
  let s = url.trim();
  if (!s) return null;
  s = s.replace(/\.git\/?$/i, "").replace(/\/+$/, "");
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(s);
  if (scp) return `${scp[1]}/${scp[2]}`.toLowerCase();
  // Already normalized ("github.com/owner/repo"): keep it, so normalizing twice is harmless.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?\/[^\s]+$/i.test(s)) return s.toLowerCase();
  try {
    const u = new URL(s);
    if (u.protocol === "file:") return null;
    return `${u.hostname}${u.pathname}`.replace(/\/+$/, "").toLowerCase();
  } catch {
    return null;
  }
}

/** Find the `.git` directory for a checkout (handles worktrees' `.git` files). */
function gitDir(dir: string): string | null {
  let cur = resolve(dir);
  for (let i = 0; i < 40; i++) {
    const g = join(cur, ".git");
    if (existsSync(g)) {
      try {
        if (statSync(g).isDirectory()) return g;
        const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(g, "utf8"));
        if (m) {
          const wt = resolve(cur, m[1].trim());
          // A worktree's gitdir points at .git/worktrees/<name>; the config lives two levels up.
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

/** Read the origin remote URL from `.git/config` without running git. */
export function readGitRemote(dir: string): string | null {
  const g = gitDir(dir);
  if (!g) return null;
  try {
    const cfg = readFileSync(join(g, "config"), "utf8");
    const sections = cfg.split(/^\[/m);
    let first: string | null = null;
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

/** The path-hash ids older RealMemory versions derived for this folder. */
export function legacyPathIds(dir: string): string[] {
  const out = new Set<string>();
  const abs = resolve(dir);
  out.add(deriveProjectId(abs));
  out.add(deriveProjectId(abs + "/"));
  out.add(deriveProjectId(dir));
  try {
    const real = realpathSync(abs);
    out.add(deriveProjectId(real));
  } catch {
    // missing folder
  }
  return [...out];
}

/** Read `.realmemory/project.json` from a folder, if present and valid. */
export function readMarker(dir: string): ProjectMarker | null {
  const p = join(dir, MARKER_RELATIVE);
  if (!existsSync(p)) return null;
  try {
    const m = JSON.parse(readFileSync(p, "utf8")) as ProjectMarker;
    return typeof m.projectId === "string" && /^prj_[a-z0-9]+$/.test(m.projectId) ? m : null;
  } catch {
    return null;
  }
}

/** Write `.realmemory/project.json`. It holds no secrets and is meant to be committed. */
export function writeMarker(dir: string, marker: ProjectMarker): string {
  const p = join(dir, MARKER_RELATIVE);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(marker, null, 2) + "\n");
  return p;
}

function rowToProject(r: Record<string, unknown>): Project {
  return {
    id: r.id as string,
    name: r.name as string,
    slug: r.slug as string,
    kind: (r.kind as ProjectKind) ?? "codebase",
    purpose: (r.purpose as string) ?? "",
    rootHint: (r.root_hint as string | null) ?? null,
    gitRemote: (r.git_remote as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function rowToProfile(r: Record<string, unknown>): AgentProfile {
  const arr = (v: unknown) => {
    try {
      const x = JSON.parse(String(v ?? "[]"));
      return Array.isArray(x) ? x.map(String) : [];
    } catch {
      return [];
    }
  };
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    slug: r.slug as string,
    name: r.name as string,
    role: (r.role as string) ?? "",
    principles: arr(r.principles),
    preferences: arr(r.preferences),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

/** Look up a project by id, or by any alias (legacy path hash, git remote, path). */
export function getProject(db: DbConnection, idOrAlias: string): Project | null {
  const direct = db.prepare("SELECT * FROM projects WHERE id = ?").get(idOrAlias);
  if (direct) return rowToProject(direct);
  const alias = db.prepare("SELECT project_id FROM project_aliases WHERE alias = ?").get(idOrAlias) as { project_id: string } | undefined;
  if (alias) {
    const r = db.prepare("SELECT * FROM projects WHERE id = ?").get(alias.project_id);
    return r ? rowToProject(r) : null;
  }
  const bySlug = db.prepare("SELECT * FROM projects WHERE slug = ? ORDER BY created_at LIMIT 1").get(idOrAlias);
  return bySlug ? rowToProject(bySlug) : null;
}

/** All projects with memory counts and their profiles. */
export function listProjects(db: DbConnection): Array<Project & { memories: number; profiles: AgentProfile[]; lastActivity: string | null }> {
  const rows = db.prepare("SELECT * FROM projects ORDER BY updated_at DESC").all();
  return rows.map((r) => {
    const p = rowToProject(r);
    const c = db
      .prepare("SELECT COUNT(*) AS c, MAX(updated_at) AS last FROM memories WHERE status = 'active' AND project_id = ?")
      .get(p.id) as { c: number; last: string | null };
    return { ...p, memories: c.c, lastActivity: c.last, profiles: listProfiles(db, p.id) };
  });
}

/** Record another key that resolves to a project. Existing aliases are left alone. */
export function addAlias(db: DbConnection, alias: string, projectId: string, kind: string): void {
  db.prepare("INSERT OR IGNORE INTO project_aliases (alias, project_id, kind, created_at) VALUES (?, ?, ?, ?)").run(alias, projectId, kind, now());
}

/** Create a project with a new stable id. */
export function createProject(
  db: DbConnection,
  input: { name: string; kind?: ProjectKind; purpose?: string; rootPath?: string | null; gitRemote?: string | null },
): Project {
  const id = `prj_${randomBytes(6).toString("hex")}`;
  const t = now();
  const name = input.name.trim().slice(0, 120) || "Untitled project";
  const remote = input.gitRemote ? normalizeGitRemote(input.gitRemote) : null;
  db.prepare(
    "INSERT INTO projects (id, name, slug, kind, purpose, root_hint, git_remote, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, name, slugify(name), input.kind ?? "codebase", (input.purpose ?? "").slice(0, 4000), input.rootPath ?? null, remote, t, t);
  if (remote) addAlias(db, `git:${remote}`, id, "git-remote");
  return getProject(db, id)!;
}

/** Change a project's name, kind, purpose or remote. */
export function updateProject(db: DbConnection, id: string, patch: { name?: string; kind?: ProjectKind; purpose?: string; rootPath?: string; gitRemote?: string | null }): Project {
  const p = getProject(db, id);
  if (!p) throw new Error("Project not found.");
  const name = patch.name?.trim() ? patch.name.trim().slice(0, 120) : p.name;
  const remote = patch.gitRemote === undefined ? p.gitRemote : patch.gitRemote ? normalizeGitRemote(patch.gitRemote) : null;
  db.prepare("UPDATE projects SET name = ?, slug = ?, kind = ?, purpose = ?, root_hint = ?, git_remote = ?, updated_at = ? WHERE id = ?").run(
    name,
    slugify(name),
    patch.kind ?? p.kind,
    patch.purpose !== undefined ? patch.purpose.slice(0, 4000) : p.purpose,
    patch.rootPath ?? p.rootHint,
    remote,
    now(),
    p.id,
  );
  if (remote) addAlias(db, `git:${remote}`, p.id, "git-remote");
  return getProject(db, p.id)!;
}

/** What the service knows about a folder before onboarding it. */
export interface FolderDetection {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  marker: ProjectMarker | null;
  gitRemote: string | null;
  /** The project this folder already belongs to, and how it was matched. */
  project: Project | null;
  matchedBy: "marker" | "git-remote" | "legacy-path" | "path" | null;
  /** Memories older versions stored under this folder's path hash and not yet attached to a project. */
  legacyIds: string[];
  legacyMemoryCount: number;
}

/** Inspect a folder: does it already belong to a project, and does it have legacy memories? */
export function detectFolder(db: DbConnection, path: string): FolderDetection {
  const abs = resolve(path);
  const exists = existsSync(abs);
  const isDirectory = exists && statSync(abs).isDirectory();
  const marker = isDirectory ? readMarker(abs) : null;
  const remoteRaw = isDirectory ? readGitRemote(abs) : null;
  const remote = remoteRaw ? normalizeGitRemote(remoteRaw) : null;
  let project: Project | null = null;
  let matchedBy: FolderDetection["matchedBy"] = null;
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
  const legacyMemoryCount = (
    db.prepare(`SELECT COUNT(*) AS c FROM memories WHERE project_id IN (${placeholders})`).get(...ids) as { c: number }
  ).c;
  return { path: abs, exists, isDirectory, marker, gitRemote: remote, project, matchedBy, legacyIds: ids, legacyMemoryCount };
}

/**
 * Attach memories stored under legacy path-hash ids to a project. The ids
 * become aliases (so the OpenCode plugin keeps writing into the same
 * project), the rows' `project_id` is set to the stable id, and each change is
 * recorded in the lifecycle audit. Nothing is deleted.
 */
export function attachLegacyMemories(db: DbConnection, legacyIds: string[], projectId: string): number {
  if (legacyIds.length === 0) return 0;
  const placeholders = legacyIds.map(() => "?").join(",");
  const rows = db.prepare(`SELECT id, project_id FROM memories WHERE project_id IN (${placeholders})`).all(...legacyIds) as Array<{ id: string; project_id: string }>;
  for (const lid of legacyIds) addAlias(db, lid, projectId, "legacy-path-hash");
  db.prepare(`UPDATE memories SET project_id = ? WHERE project_id IN (${placeholders})`).run(projectId, ...legacyIds);
  db.prepare(`UPDATE knowledge SET project_id = ? WHERE project_id IN (${placeholders})`).run(projectId, ...legacyIds);
  for (const r of rows) {
    recordEvent(db, r.id, "attach_project", "Attached to a project during onboarding", { from: r.project_id, to: projectId }, "service");
  }
  return rows.length;
}

/** List a project's agent profiles. */
export function listProfiles(db: DbConnection, projectId: string): AgentProfile[] {
  return db.prepare("SELECT * FROM agent_profiles WHERE project_id = ? ORDER BY created_at").all(projectId).map(rowToProfile);
}

/** One profile by slug, or the project's first profile when slug is empty. */
export function getProfile(db: DbConnection, projectId: string, slug?: string | null): AgentProfile | null {
  const r = slug
    ? db.prepare("SELECT * FROM agent_profiles WHERE project_id = ? AND slug = ?").get(projectId, slug)
    : db.prepare("SELECT * FROM agent_profiles WHERE project_id = ? ORDER BY created_at LIMIT 1").get(projectId);
  return r ? rowToProfile(r) : null;
}

/** Create or update an agent profile (matched by project + slug). */
export function upsertProfile(
  db: DbConnection,
  projectId: string,
  input: { slug?: string; name: string; role: string; principles?: string[]; preferences?: string[] },
): AgentProfile {
  const slug = slugify(input.slug || input.name);
  const t = now();
  const clean = (a?: string[]) => (a ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 30).map((s) => s.slice(0, 400));
  const existing = getProfile(db, projectId, slug);
  if (existing) {
    db.prepare("UPDATE agent_profiles SET name = ?, role = ?, principles = ?, preferences = ?, updated_at = ? WHERE id = ?").run(
      input.name.trim().slice(0, 80) || existing.name,
      input.role.trim().slice(0, 2000),
      JSON.stringify(clean(input.principles)),
      JSON.stringify(clean(input.preferences)),
      t,
      existing.id,
    );
  } else {
    db.prepare(
      "INSERT INTO agent_profiles (id, project_id, slug, name, role, principles, preferences, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      `apf_${randomBytes(6).toString("hex")}`,
      projectId,
      slug,
      input.name.trim().slice(0, 80) || slug,
      input.role.trim().slice(0, 2000),
      JSON.stringify(clean(input.principles)),
      JSON.stringify(clean(input.preferences)),
      t,
      t,
    );
  }
  return getProfile(db, projectId, slug)!;
}

/** A short stable fingerprint for showing a path without the whole path. */
export function pathFingerprint(p: string): string {
  return createHash("sha256").update(resolve(p)).digest("hex").slice(0, 8);
}

/** Default project name for a folder: package name, else the folder name. */
export function defaultProjectName(dir: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string };
    if (pkg.name && typeof pkg.name === "string") return pkg.name.replace(/^@[^/]+\//, "");
  } catch {
    // no package.json
  }
  return basename(resolve(dir));
}
