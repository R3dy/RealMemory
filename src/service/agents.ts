import type { DbConnection } from "../db/connection";

/** What clients that give no name are called. */
export const UNNAMED = "unnamed";

/** One agent program, whatever its version: `claude-code 2.1.358` and `claude-code 2.2` are both `claude-code`. */
export function agentKey(client: string | null | undefined): string {
  return (client ?? "").replace(/\s+v?\d[\w.-]*$/, "").trim().toLowerCase() || UNNAMED;
}

/** An agent program that connected to this brain at least once, or that the user unplugged. */
export interface AgentInfo {
  key: string;
  /** Sessions open right now. */
  open: number;
  sessions: number;
  /** When each of those sessions began, in seconds since 1970, latest seen first. */
  starts: number[];
  calls: number;
  firstSeen: string | null;
  lastSeen: string | null;
  lastTool: string | null;
  /** Projects it worked in, latest first. */
  projectIds: string[];
  /** Any of its sessions came from another computer. */
  remote: boolean;
  /** The user pulled its plug: it gets no memories and saves none. */
  unplugged: boolean;
}

interface Row {
  client: string | null;
  project_id: string | null;
  via: string;
  started_at: string;
  last_seen_at: string;
  calls: number;
  last_tool: string | null;
}

/** Every agent this brain knows, the most recently seen first. */
export function listAgents(db: DbConnection, open: ReadonlyMap<string, number>, unplugged: readonly string[]): AgentInfo[] {
  const by = new Map<string, AgentInfo>();
  const of = (key: string): AgentInfo => {
    let a = by.get(key);
    if (!a) by.set(key, (a = { key, open: open.get(key) ?? 0, sessions: 0, starts: [], calls: 0, firstSeen: null, lastSeen: null, lastTool: null, projectIds: [], remote: false, unplugged: unplugged.includes(key) }));
    return a;
  };
  const rows = db.prepare("SELECT client, project_id, via, started_at, last_seen_at, calls, last_tool FROM agent_sessions ORDER BY last_seen_at DESC").all() as unknown as Row[];
  for (const r of rows) {
    const a = of(agentKey(r.client));
    a.sessions++;
    a.starts.push(Math.floor(Date.parse(r.started_at) / 1000));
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

/** What an unplugged agent hears instead of an answer. */
export const UNPLUGGED_ANSWER =
  "RealMemory is unplugged for this agent: the user disconnected it in the RealMemory app. Nothing was read and nothing was saved. Carry on without memory. Try again when the next task starts, or when the user says it is plugged back in.";
