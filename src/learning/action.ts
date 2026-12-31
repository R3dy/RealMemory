/**
 * One thing an agent did, in the form every sense hands to the learning core.
 *
 * A sense (a session log reader, or later a hook) only translates. It never
 * decides whether something was a mistake, so every agent is judged alike.
 */
export interface AgentAction {
  /** The tool call id. Resumed sessions copy history, so this de-duplicates. */
  id: string;
  /** Which agent tool did it, e.g. "claude-code" or "codex". */
  agent: string;
  /** The top-level session. A subagent's actions carry its parent's id. */
  session: string;
  /** The conversation it happened in. A subagent has its own and remembers only that. */
  thread?: string;
  /** Stable project identity. */
  project: string;
  /** Working folder, when known. */
  folder: string | null;
  /** "bash" for shell commands, otherwise the tool's own name. */
  tool: string;
  command?: string;
  filePath?: string;
  /** Epoch milliseconds. */
  startedAt: number;
  endedAt: number;
  /** What the log itself says happened. */
  report: "ok" | "failed" | "blocked" | "declined";
  exitCode?: number | null;
  /** The agent tool says this non-zero exit is normal (an empty search). */
  benign?: boolean;
  /** The agent tool says a part failed although the exit code is zero. */
  hiddenFailure?: boolean;
  /** What the action printed. May be shortened. Redacted by the sense. */
  output: string;
}
