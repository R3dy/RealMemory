import type { AgentAction } from "../action";
import { asText, keepCommand, keepOutput, keepReason } from "./shared";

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
  /** What connected tools were asked, only while they run. */
  private readonly asked = new Map<string, string>();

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
        if (String(b.name).startsWith("mcp__")) this.asked.set(b.id, inOrder(input));
      } else if (b.type === "tool_result" && this.open.has(b.tool_use_id)) {
        const call = this.open.get(b.tool_use_id)!;
        this.open.delete(b.tool_use_id);
        this.asked.delete(b.tool_use_id);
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

  /** The conversation that is calling this connected tool with this input right now. */
  caller(tool: string, input: Record<string, unknown>): string | null {
    const wanted = inOrder(input);
    const hits = [...this.asked].filter(([id, given]) => given === wanted && this.open.get(id)!.tool.endsWith(`__${tool}`));
    const threads = new Set(hits.map(([id]) => this.open.get(id)!.thread!));
    // Two conversations asking the same at once cannot be told apart.
    return threads.size === 1 ? [...threads][0] : null;
  }
}

/** The same input reads the same, whatever order it was written in. */
function inOrder(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
}

/** An error result can be a real failure, a guard that said no, or a person. */
function whyRefused(text: string): AgentAction["report"] {
  const head = text.slice(0, 300);
  if (/PreToolUse|denied by a built-in|safety check denied|denied by the .{0,40}classifier|hook (?:blocked|error)/i.test(head)) return "blocked";
  if (/doesn't want|user rejected|rejected by the user|interrupted/i.test(head)) return "declined";
  return "failed";
}
