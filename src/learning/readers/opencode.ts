import type { AgentAction } from "../action";
import { asPath, keepCommand, keepOutput, keepReason } from "./shared";

/**
 * Reads one stored message part of OpenCode (`part.data` in its database).
 *
 * A thin sense: OpenCode saves a tool call and its result together, so there is
 * nothing to pair. Returns null for anything that is not a finished tool call.
 *
 * @param session the conversation it belongs to and the folder that was opened in.
 */
export function readOpenCodePart(data: string, session: { id: string; folder: string | null }, projectOf: (folder: string) => string): AgentAction | null {
  if (!data.includes('"tool"')) return null;
  let d: Record<string, any>;
  try {
    d = JSON.parse(data);
  } catch {
    return null;
  }
  const state = d.state;
  if (d.type !== "tool" || !d.callID || (state?.status !== "completed" && state?.status !== "error")) return null;
  const input = (state.input ?? {}) as Record<string, unknown>;
  const isShell = d.tool === "bash";
  const text = String((state.status === "error" ? state.error : state.output) ?? "");
  const exit = typeof state.metadata?.exit === "number" ? state.metadata.exit : null;
  const report = isShell ? shellReport(state.status, text, exit) : state.status === "completed" ? "ok" : REFUSED.test(text) ? "declined" : "failed";
  const typed = typeof input.workdir === "string" && input.workdir ? asPath(input.workdir) : null;
  const folder = typed && !typed.startsWith("/") && session.folder ? `${session.folder}/${typed}`.replace(/\/(?:\.\/|\.$)/g, "/").replace(/\/$/, "") : (typed ?? session.folder);
  return {
    id: String(d.callID),
    agent: "opencode",
    session: session.id,
    thread: session.id,
    project: folder ? projectOf(folder) : "",
    folder,
    tool: String(d.tool),
    command: isShell ? keepCommand(String(input.command ?? "")) : undefined,
    filePath: typeof input.filePath === "string" ? input.filePath : undefined,
    startedAt: Number(state.time?.start),
    endedAt: Number(state.time?.end ?? state.time?.start),
    report,
    exitCode: exit,
    // Other tools' answers can hold anything, so only the reason of a failure is kept.
    output: isShell ? keepOutput(text, report === "failed") : report === "failed" ? keepReason(text) : "",
  };
}

const REFUSED = /rejected permission|user (?:rejected|dismissed)|prevents you from using|aborted/i;

/**
 * A command that ran is always "completed", whatever its exit code. "error"
 * means it never ran: a person or a guard stopped it. Without an exit code it
 * was cut short, and nobody knows how it would have ended.
 */
function shellReport(status: string, text: string, exit: number | null): AgentAction["report"] {
  if (status === "error") return REFUSED.test(text) ? "declined" : "blocked";
  if (exit === null) return "declined";
  return exit === 0 ? "ok" : "failed";
}
