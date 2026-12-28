import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { ensureHome, paths } from "./paths";
import { generateUlid } from "../db/ulid";
import type { DbConnection } from "../db/connection";

/** Who an MCP request authenticated as. */
export type Principal =
  | { kind: "local" }
  | { kind: "token"; tokenId: string; label: string; projectId: string | null; profileSlug: string | null };

/** A connection token as listed in the app (never includes the secret). */
export interface AccessTokenInfo {
  id: string;
  label: string;
  projectId: string | null;
  profileSlug: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * The local token: a secret in `<home>/local-token` (mode 0600) that the CLI
 * and the stdio bridge on this machine present to the service. Created on
 * first use. Anything that can read your home folder can read it, which is
 * the same trust boundary as the SQLite store itself.
 */
export function localToken(): string {
  const p = paths.localToken();
  if (existsSync(p)) {
    const t = readFileSync(p, "utf8").trim();
    if (t.length >= 32) return t;
  }
  ensureHome();
  const t = `rml_${randomBytes(32).toString("base64url")}`;
  writeFileSync(p, t + "\n", { mode: 0o600 });
  try {
    chmodSync(p, 0o600);
  } catch {
    // Windows
  }
  return t;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Create a connection token for an agent (typically on another machine).
 * Returns the secret once; only its SHA-256 hash is stored. A token can be
 * limited to one project and preselect an agent profile.
 */
export function createAccessToken(
  db: DbConnection,
  opts: { label: string; projectId?: string | null; profileSlug?: string | null },
): { token: string; info: AccessTokenInfo } {
  const token = `rmt_${randomBytes(32).toString("base64url")}`;
  const id = `tok_${generateUlid().toLowerCase()}`;
  const now = new Date().toISOString();
  const label = opts.label.trim().slice(0, 80) || "Agent connection";
  db.prepare(
    "INSERT INTO access_tokens (id, label, token_hash, project_id, profile_slug, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, label, sha256(token), opts.projectId ?? null, opts.profileSlug ?? null, now);
  return {
    token,
    info: { id, label, projectId: opts.projectId ?? null, profileSlug: opts.profileSlug ?? null, createdAt: now, lastUsedAt: null, revokedAt: null },
  };
}

/** List connection tokens, newest first. */
export function listAccessTokens(db: DbConnection): AccessTokenInfo[] {
  const rows = db
    .prepare("SELECT id, label, project_id, profile_slug, created_at, last_used_at, revoked_at FROM access_tokens ORDER BY created_at DESC")
    .all() as Array<Record<string, string | null>>;
  return rows.map((r) => ({
    id: r.id as string,
    label: r.label as string,
    projectId: r.project_id,
    profileSlug: r.profile_slug,
    createdAt: r.created_at as string,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at,
  }));
}

/** Revoke a connection token. Open sessions using it are refused on their next request. */
export function revokeAccessToken(db: DbConnection, id: string): boolean {
  const r = db.prepare("UPDATE access_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(new Date().toISOString(), id);
  return r.changes > 0;
}

/**
 * Check a bearer token. `allowLocal` is false on the remote listener, so the
 * local token never works from another machine; only connection tokens do.
 */
export function verifyBearer(db: DbConnection, header: string | undefined, allowLocal: boolean): Principal | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!m) return null;
  const token = m[1];
  if (allowLocal && token.startsWith("rml_") && safeEqual(token, localToken())) return { kind: "local" };
  if (!token.startsWith("rmt_")) return null;
  const row = db
    .prepare("SELECT id, label, project_id, profile_slug, revoked_at FROM access_tokens WHERE token_hash = ?")
    .get(sha256(token)) as Record<string, string | null> | undefined;
  if (!row || row.revoked_at) return null;
  db.prepare("UPDATE access_tokens SET last_used_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  return { kind: "token", tokenId: row.id as string, label: row.label as string, projectId: row.project_id, profileSlug: row.profile_slug };
}
