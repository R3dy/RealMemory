/**
 * What agents and people did with this memory, newest first: recalls, saves,
 * confirmations, corrections, archives. Built from the records every client
 * leaves (recall traces, the audit log, agent sessions), so it works for any
 * agent that connects, not only for the OpenCode plugin's event stream.
 */

import type { DbConnection } from "./db/connection";
import { trueActor } from "./lifecycle";

export interface ActivityItem {
  /** Stable across polls: `t:<trace id>` or `e:<seq of the newest event>`. */
  id: string;
  at: string;
  /** `recall`, or the audit log's action (`store`, `reinforce`, `archive`, ...). */
  kind: string;
  /** `agent:<profile>@<client>`, `ui`, `onboarding` or `system`. */
  actor: string;
  /** Set for recalls. For the rest, the memory itself says its project. */
  projectId: string | null;
  /** The memories involved, at most {@link MAX_IDS}. */
  memoryIds: string[];
  /** How many memories (recalls: returned; the rest: how many this line stands for). */
  count: number;
  /** The question asked, or the reason given. */
  text: string | null;
}

export interface ActivityWeek {
  recalls: number;
  added: number;
  confirmed: number;
  sessions: number;
}

export interface Activity {
  items: ActivityItem[];
  week: ActivityWeek;
  /** Agent sessions used in the last 15 minutes. */
  activeNow: Array<{ client: string | null; projectId: string | null; lastSeenAt: string }>;
}

const MAX_IDS = 20;
/** Automatic runs write many rows at once; rows this close together are one line. */
const SAME_RUN_MS = 60_000;
/** A report saves a memory and links it in one step. */
const SAME_SAVE_MS = 5_000;
const BULK_ACTORS = new Set(["onboarding", "system", "brain"]);

/** The latest activity plus totals for the last seven days. Reads only. */
export function readActivity(db: DbConnection, limit = 60, now = Date.now()): Activity {
  const recalls = (
    db.prepare("SELECT id, query, project_id, origin, selected, created_at FROM recall_traces ORDER BY created_at DESC LIMIT ?").all(limit) as Array<Record<string, string | null>>
  ).map((r): ActivityItem => {
    const ids = selectedIds(r.selected);
    const origin = r.origin ?? "ui";
    return { id: `t:${r.id}`, at: String(r.created_at), kind: "recall", actor: origin, projectId: r.project_id, memoryIds: ids.slice(0, MAX_IDS), count: ids.length, text: r.query };
  });

  // Onboarding can write hundreds of rows in one go, so read past the limit before folding them.
  const rows = db
    .prepare("SELECT seq, memory_id, action, reason, actor, detail, recorded_at FROM memory_events ORDER BY seq DESC LIMIT ?")
    .all(Math.max(1000, limit * 10)) as Array<Record<string, string | number | null>>;
  const changes: ActivityItem[] = [];
  const savedAt = new Map(rows.filter((r) => r.action === "store").map((r) => [String(r.memory_id), Date.parse(String(r.recorded_at))]));
  for (const r of rows) {
    // a link is logged on both of its memories, and one made while saving is part of that save
    if (r.action === "relate" && (/"direction":"incoming"/.test(String(r.detail)) || Math.abs((savedAt.get(String(r.memory_id)) ?? 0) - Date.parse(String(r.recorded_at))) < SAME_SAVE_MS)) continue;
    const actor = trueActor(String(r.actor ?? "ui"), String(r.action), r.reason as string | null);
    const at = String(r.recorded_at);
    const last = changes[changes.length - 1];
    if (last && BULK_ACTORS.has(actor) && last.actor === actor && last.kind === r.action && Date.parse(last.at) - Date.parse(at) < SAME_RUN_MS) {
      last.count++;
      if (last.memoryIds.length < MAX_IDS) last.memoryIds.push(String(r.memory_id));
      continue;
    }
    if (changes.length >= limit) break;
    changes.push({ id: `e:${r.seq}`, at, kind: String(r.action), actor, projectId: null, memoryIds: [String(r.memory_id)], count: 1, text: r.reason as string | null });
  }

  const since = new Date(now - 7 * 86_400_000).toISOString();
  const count = (sql: string) => Number((db.prepare(sql).get(since) as { c: number }).c);
  return {
    items: [...recalls, ...changes].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)).slice(0, limit),
    week: {
      recalls: count("SELECT COUNT(*) AS c FROM recall_traces WHERE origin <> 'ui' AND created_at >= ?"),
      added: count("SELECT COUNT(*) AS c FROM memories WHERE created_at >= ?"),
      confirmed: count("SELECT COUNT(*) AS c FROM memory_events WHERE action = 'reinforce' AND recorded_at >= ?"),
      sessions: count("SELECT COUNT(*) AS c FROM agent_sessions WHERE calls > 0 AND last_seen_at >= ?"),
    },
    activeNow: (
      db
        .prepare("SELECT client, project_id, last_seen_at FROM agent_sessions WHERE ended_at IS NULL AND calls > 0 AND last_seen_at >= ? ORDER BY last_seen_at DESC")
        .all(new Date(now - 15 * 60_000).toISOString()) as Array<Record<string, string | null>>
    ).map((s) => ({ client: s.client, projectId: s.project_id, lastSeenAt: String(s.last_seen_at) })),
  };
}

function selectedIds(json: string | null): string[] {
  try {
    return (JSON.parse(json ?? "[]") as Array<{ id?: string }>).flatMap((e) => (e.id ? [e.id] : []));
  } catch {
    return [];
  }
}
