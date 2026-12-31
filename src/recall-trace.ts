/**
 * Recall traces: run a recall through the real MemoryStore ranking and keep
 * an inspectable record of it — the query, the eligible scope, each
 * candidate's ranking components (relevance and stored weight), the selected
 * records, the relationships traversed, and the exact context text the agent
 * would receive.
 *
 * A trace is a record of one execution. Replaying a stored trace never
 * re-runs recall; running a new trace does, with recall's normal side effects
 * (selected memories get access_count + 1 and their weight recomputed), which
 * the trace records too.
 */

import { generateUlid } from "./db/ulid";
import type { DbConnection } from "./db/connection";
import { formatRecallResults } from "./recall-format";
import type { MemoryStore } from "./store";
import type { MemoryType, RecallTraceCollector } from "./types";

export interface TraceRequest {
  query: string;
  scope?: "project" | "global" | "all";
  limit?: number;
  domain?: string;
  types?: MemoryType[];
  origin?: string;
}

export interface TraceEntry {
  id: string;
  content: string;
  type: string;
  scope: string;
  domain: string | null;
  relevance?: number;
  weight: number;
  score?: number;
  matchedBy?: string;
  rank?: number;
  via?: string;
  relationship?: string;
  direction?: string;
}

export interface RecallTrace {
  id: string;
  query: string;
  scope: string;
  projectId: string | null;
  origin: string;
  mode: string;
  eligibleCount: number;
  threshold: number | null;
  limit: number | null;
  candidates: TraceEntry[];
  selected: TraceEntry[];
  related: TraceEntry[];
  context: string;
  sideEffects: Record<string, unknown>;
  createdAt: string;
}

export async function runRecallTrace(store: MemoryStore, req: TraceRequest): Promise<RecallTrace> {
  const query = String(req.query ?? "").trim();
  if (!query) throw new Error("A query is required to trace a recall.");
  const scope = req.scope ?? "all";
  const collector: RecallTraceCollector = {};
  const results = await store.recall({
    query: query.slice(0, 2000),
    scope,
    limit: req.limit,
    domain: req.domain,
    types: req.types,
    traverse: true,
    trace: collector,
  });

  const db = store.connection();
  const lookup = db.prepare("SELECT id, content, type, scope, domain, weight FROM memories WHERE id = ?");
  const candidates: TraceEntry[] = (collector.candidates ?? []).map((c, i) => {
    const row = lookup.get(c.id) as Record<string, unknown> | undefined;
    return {
      id: c.id,
      content: String(row?.content ?? ""),
      type: String(row?.type ?? ""),
      scope: String(row?.scope ?? ""),
      domain: (row?.domain as string | null) ?? null,
      relevance: round(c.relevance),
      weight: round(c.weight),
      score: round(c.score),
      matchedBy: c.matchedBy,
      rank: i + 1,
    };
  });
  const selected: TraceEntry[] = results.map((r, i) => {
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
      rank: i + 1,
    };
  });

  // which relationship brought each related memory in
  const edgeStmt = db.prepare(
    "SELECT type, source_id, target_id FROM relationships WHERE (source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?) LIMIT 1",
  );
  const related: TraceEntry[] = [];
  for (const r of results) {
    for (const rel of r.related) {
      const e = edgeStmt.get(r.memory.id, rel.id, rel.id, r.memory.id) as Record<string, string> | undefined;
      related.push({
        id: rel.id,
        content: rel.content,
        type: rel.type,
        scope: rel.scope,
        domain: rel.domain ?? null,
        weight: round(rel.weight),
        via: r.memory.id,
        relationship: e?.type,
        direction: e ? (e.source_id === r.memory.id ? "outgoing" : "incoming") : undefined,
      });
    }
  }

  const trace: RecallTrace = {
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
      note: "Recall increments access_count and recomputes weight for each selected memory.",
    },
    createdAt: new Date().toISOString(),
  };
  saveTrace(db, trace);
  return trace;
}

function round(n: number): number {
  return Number(n.toFixed(4));
}

function saveTrace(db: DbConnection, t: RecallTrace): void {
  db.prepare(
    `INSERT INTO recall_traces (id, query, scope, project_id, origin, mode, eligible_count, threshold, limit_n, candidates, selected, related, context, side_effects, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    t.createdAt,
  );
}

function rowToTrace(r: Record<string, unknown>): RecallTrace {
  const j = <T>(v: unknown, d: T): T => {
    try {
      return JSON.parse(String(v)) as T;
    } catch {
      return d;
    }
  };
  return {
    id: String(r.id),
    query: String(r.query),
    scope: String(r.scope),
    projectId: (r.project_id as string | null) ?? null,
    origin: String(r.origin),
    mode: String(r.mode),
    eligibleCount: Number(r.eligible_count),
    threshold: r.threshold === null ? null : Number(r.threshold),
    limit: r.limit_n === null ? null : Number(r.limit_n),
    candidates: j(r.candidates, []),
    selected: j(r.selected, []),
    related: j(r.related, []),
    context: String(r.context ?? ""),
    sideEffects: j(r.side_effects, {}),
    createdAt: String(r.created_at),
  };
}

export function listTraces(db: DbConnection, limit = 50): RecallTrace[] {
  return (db.prepare("SELECT * FROM recall_traces ORDER BY created_at DESC LIMIT ?").all(limit) as Array<Record<string, unknown>>).map(rowToTrace);
}

export function getTrace(db: DbConnection, id: string): RecallTrace | null {
  const r = db.prepare("SELECT * FROM recall_traces WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return r ? rowToTrace(r) : null;
}
