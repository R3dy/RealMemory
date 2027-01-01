import { generateUlid } from "../db/ulid";
import type { DbConnection } from "../db/connection";
import type { AgentSession } from "./agent-tools";

/**
 * Why a memory was in an answer: the section of `get_context` it stood in, how
 * `recall` or `check_action` came to it, that the agent picked it itself, or
 * that it stands close to one the agent just corrected.
 */
export type DeliveryPart =
  | "corrections"
  | "preferences"
  | "rules"
  | "ways"
  | "mistakes"
  | "recent"
  | "relevant"
  | "important"
  | "linked"
  | "warned"
  | "considered"
  | "listed"
  | "opened"
  | "nearest";

/** The tools agents read memories with. An empty answer from one of them is worth knowing too. */
export const DELIVERING_TOOLS: ReadonlySet<string> = new Set(["get_context", "recall", "check_action", "search", "get_memory"]);

/** What one answer to an agent holds. A tool fills it in while it writes the answer. */
export class Delivery {
  /** Memory ids by part, in the order the agent read them. */
  readonly memories: Partial<Record<DeliveryPart, string[]>> = {};
  /** The saved recall behind the answer, with the question and the scores. */
  traceId: string | null = null;

  /** Note memories whose text is in the answer. */
  show(part: DeliveryPart, ids: Iterable<string>): void {
    for (const id of ids) (this.memories[part] ??= []).push(id);
  }
}

/**
 * Keep which memories an agent was shown. Recall traces can't tell: they have
 * no session, and `get_context` ranks more memories than it shows.
 *
 * `callId` is the id the agent's own tool gave this call. Its session log has
 * the same one, which is how a delivery can be matched, exactly and down to the
 * subagent, with what happened next.
 */
export function recordDelivery(db: DbConnection, tool: string, session: AgentSession, callId: string | null, given: Delivery): void {
  db.prepare(
    `INSERT INTO deliveries (id, tool, session_id, run, call_id, project_id, profile_slug, client, trace_id, memories, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    new Date().toISOString(),
  );
}
