import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** How far each log file has been read, in bytes. */
export type Offsets = Record<string, number>;

const CHUNK = 1024 * 1024;

/** Where Claude Code keeps its session logs on this machine. */
export function claudeLogsDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
}

/**
 * Follows a folder of JSONL session logs. It only reads: it opens the files
 * another tool writes, remembers how far it got, and hands over complete lines.
 */
export class SessionLogs {
  constructor(
    readonly dir: string,
    readonly offsets: Offsets = {},
  ) {}

  /** Every log file, oldest change first. */
  async files(): Promise<{ path: string; size: number; changedAt: number }[]> {
    const out: { path: string; size: number; changedAt: number }[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      await Promise.all(
        entries.map(async (e) => {
          const path = join(dir, e.name);
          if (e.isDirectory()) return walk(path);
          if (!e.isFile() || !e.name.endsWith(".jsonl")) return;
          const s = await stat(path).catch(() => null);
          if (s) out.push({ path, size: s.size, changedAt: s.mtimeMs });
        }),
      );
    };
    await walk(this.dir);
    return out.sort((a, b) => a.changedAt - b.changedAt);
  }

  /**
   * Read what was added since last time. A line without its end stays for the
   * next round. Files last changed before `since` are marked as read, unopened.
   */
  async read(onLine: (line: string) => void, since = 0, onFile?: (done: number, of: number) => void): Promise<boolean> {
    const files = await this.files();
    const here = new Set(files.map((f) => f.path));
    let changed = false;
    for (const path of Object.keys(this.offsets)) {
      if (!here.has(path)) {
        delete this.offsets[path];
        changed = true;
      }
    }
    let done = 0;
    for (const f of files) {
      const from = this.offsets[f.path] ?? 0;
      if (f.changedAt < since && this.offsets[f.path] === undefined) this.offsets[f.path] = f.size;
      // Shorter than before: it was replaced.
      else if (f.size !== from) this.offsets[f.path] = await this.readFile(f.path, f.size < from ? 0 : from, onLine).catch(() => from);
      changed ||= this.offsets[f.path] !== from;
      onFile?.(++done, files.length);
    }
    return changed;
  }

  private async readFile(path: string, from: number, onLine: (line: string) => void): Promise<number> {
    const file = await open(path, "r");
    try {
      let at = from;
      let rest: Buffer[] = [];
      let restSize = 0;
      for (;;) {
        const { buffer, bytesRead } = await file.read(Buffer.allocUnsafe(CHUNK), 0, CHUNK, at + restSize);
        if (!bytesRead) return at;
        let chunk = buffer.subarray(0, bytesRead);
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10)) {
          const line = rest.length ? Buffer.concat([...rest, chunk.subarray(0, end)]) : chunk.subarray(0, end);
          at += line.length + 1;
          rest = [];
          restSize = 0;
          onLine(line.toString("utf8"));
          chunk = chunk.subarray(end + 1);
        }
        if (chunk.length) {
          rest.push(chunk);
          restSize += chunk.length;
        }
      }
    } finally {
      await file.close();
    }
  }
}
