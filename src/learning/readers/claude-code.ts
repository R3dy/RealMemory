import type { AgentAction } from "../action";
import { asText, keepCommand, keepOutput, keepReason } from "./shared";

/** A conversation, and the one in it that acts: itself or one of its subagents. */
export interface Caller {
  conversation: string;
  thread: string;
}

/** Calls to connected tools it remembers the caller of. */
const CALLERS = 2000;

/**
 * Reads Claude Code's session logs (`~/.claude/projects/<folder>/*.jsonl` and
 * the `subagents` below them) line by line.
 *
 * A thin sense: it pairs each tool call with its result and passes on what the
 * log says. Subagent lines already carry the parent's session id.
 */
export class ClaudeCodeReader {
  private readonly open = new Map<string, Omit<AgentAction, "endedAt" | "report" | "output">>();
  private readonly done = new Set<string>();
  /** Who made the latest calls to connected tools, by the id of the call. */
  private readonly callers = new Map<string, Caller>();

  constructor(private readonly projectOf: (folder: string) => string) {}

  /** Feed one line. Returns the actions it completed. */
  push(line: string): AgentAction[] {
    if (!line.includes('"tool_')) return [];
    let d: Record<string, any>;
    try {
      d = JSON.parse(line);
    } catch {
      return [];
    }
    const content = d.message?.content;
    if (!Array.isArray(content)) return [];
    const at = Date.parse(d.timestamp ?? "");
    const out: AgentAction[] = [];
    for (const b of content) {
      if (!b || typeof b !== "object") continue;
      if (b.type === "tool_use" && b.id && !this.done.has(b.id) && !this.open.has(b.id)) {
        const input = (b.input ?? {}) as Record<string, unknown>;
        const folder = typeof d.cwd === "string" ? d.cwd : null;
        this.open.set(b.id, {
          id: b.id,
          agent: "claude-code",
          session: String(d.sessionId ?? ""),
          thread: String(d.agentId ?? d.sessionId ?? ""),
          project: folder ? this.projectOf(folder) : "",
          folder,
          tool: b.name === "Bash" ? "bash" : String(b.name),
          command: b.name === "Bash" ? keepCommand(String(input.command ?? "")) : undefined,
          filePath: typeof input.file_path === "string" ? input.file_path : undefined,
          startedAt: at,
        });
        if (String(b.name).startsWith("mcp__")) {
          this.callers.set(b.id, { conversation: String(d.sessionId ?? ""), thread: String(d.agentId ?? d.sessionId ?? "") });
          if (this.callers.size > CALLERS) this.callers.delete(this.callers.keys().next().value!);
        }
      } else if (b.type === "tool_result" && this.open.has(b.tool_use_id)) {
        const call = this.open.get(b.tool_use_id)!;
        this.open.delete(b.tool_use_id);
        this.done.add(b.tool_use_id);
        const text = asText(b.content);
        const extra = d.toolUseResult && typeof d.toolUseResult === "object" ? d.toolUseResult : {};
        const report = b.is_error ? whyRefused(text) : "ok";
        const code = /^Exit code (\d+)/.exec(text);
        // Other tools' answers can hold anything, so only the reason of a failure is kept.
        const isPrivate = call.tool.startsWith("mcp__");
        out.push({
          ...call,
          endedAt: Number.isFinite(at) ? at : call.startedAt,
          report,
          exitCode: code ? Number(code[1]) : report === "ok" ? 0 : null,
          benign: Boolean(extra.returnCodeInterpretation),
          hiddenFailure: extra.hiddenRunFailure === "other",
          output: isPrivate ? (report === "failed" ? keepReason(text) : "") : keepOutput(text.replace(/^Exit code \d+\n?/, ""), report === "failed"),
        });
      }
    }
    return out;
  }

  /**
   * Who made this call to a connected tool. Claude Code writes a call to its log
   * only when it is over, so this is not known while the call runs.
   */
  caller(callId: string): Caller | null {
    return this.callers.get(callId) ?? null;
  }
}

/** An error result can be a real failure, a guard that said no, or a person. */
function whyRefused(text: string): AgentAction["report"] {
  const head = text.slice(0, 300);
  if (/PreToolUse|denied by a built-in|safety check denied|denied by the .{0,40}classifier|hook (?:blocked|error)/i.test(head)) return "blocked";
  if (/doesn't want|user rejected|rejected by the user|interrupted/i.test(head)) return "declined";
  return "failed";
}
