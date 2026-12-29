import type { AgentAction } from "../action";
import { asPath, keepCommand, keepOutput } from "./shared";

/**
 * Reads Codex session logs (`~/.codex/sessions/**\/*.jsonl`), one reader per
 * file. Codex writes a completed item for every command, with its exit code.
 */
export class CodexReader {
  private session = "";
  private thread = "";
  private readonly done = new Set<string>();

  /**
   * @param rootOf top-level session of a session id, given its parent's id.
   */
  constructor(
    private readonly projectOf: (folder: string) => string,
    private readonly rootOf: (session: string, parent: string | null) => string,
  ) {}

  /** Feed one line. Returns the actions it completed. */
  push(line: string): AgentAction[] {
    const isMeta = !this.session && line.includes('"session_meta"');
    if (!isMeta && !line.includes('"CommandExecution"')) return [];
    let d: Record<string, any>;
    try {
      d = JSON.parse(line);
    } catch {
      return [];
    }
    if (isMeta && d.type === "session_meta") {
      const p = d.payload ?? {};
      const parent = p.source?.subagent?.thread_spawn?.parent_thread_id ?? p.forked_from_id ?? null;
      this.thread = String(p.id ?? "");
      this.session = this.rootOf(String(p.id ?? ""), parent);
      return [];
    }
    const item = d.payload?.item;
    if (d.payload?.type !== "item_completed" || item?.type !== "CommandExecution" || this.done.has(item.id)) return [];
    this.done.add(item.id);
    const argv = item.command;
    const command = Array.isArray(argv) ? (argv.length === 3 && /^-l?c$/.test(argv[1]) ? argv[2] : argv.join(" ")) : String(argv ?? "");
    const endedAt = Date.parse(d.timestamp ?? "");
    const took = (item.duration?.secs ?? 0) * 1000 + (item.duration?.nanos ?? 0) / 1e6;
    const code = typeof item.exit_code === "number" ? item.exit_code : null;
    const failed = code !== null && code !== 0;
    const folder = typeof item.cwd === "string" ? asPath(item.cwd) : null;
    return [
      {
        id: String(item.id),
        agent: "codex",
        session: this.session,
        thread: this.thread,
        project: folder ? this.projectOf(folder) : "",
        folder,
        tool: "bash",
        command: keepCommand(command),
        startedAt: endedAt - took,
        endedAt,
        report: failed ? "failed" : "ok",
        exitCode: code,
        output: keepOutput(String(item.aggregated_output ?? ""), failed),
      },
    ];
  }
}
