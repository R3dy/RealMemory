import { appendFileSync, chmodSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { AgentAction } from "../learning/action";
import type { KeptAnswer } from "../learning/learner";
import type { Offsets } from "./session-logs";

/** How an action turned out against what the brain expected, noted when it was read live. */
export interface LiveResult {
  mistake: boolean;
  /** It looks like a failure from another session. Different mistakes can look the same. */
  repeat: boolean;
  /** Warnings the brain had ready before the action started, and how they turned out. */
  warned: number;
  right: number;
  wrong: number;
}

/** One line of what the brain lived through. Everything in it is masked. */
export type Entry =
  | { t: "action"; at: number; action: AgentAction; live?: LiveResult }
  | { t: "answer"; at: number; answer: KeptAnswer }
  /** Somebody archived, deleted or corrected a lesson: failures it came from. */
  | { t: "forget"; at: number; evidence: string[] }
  /** A lesson an agent had already reported itself, and the memory that says it. */
  | { t: "known"; at: number; evidence: string[]; memoryId: string };

/** Where reading stands. */
export interface JournalState {
  offsets: Offsets;
  /** When the brain started to watch live. What it learned before that proves nothing. */
  liveSince: number | null;
}

/**
 * The brain's own memory of what happened: masked actions, answers and
 * decisions, one file per month, only readable by the owner. It is kept apart
 * from the memory database, so stored memories are never at risk from it, and
 * lessons can be learned again from it after a restart or an update.
 */
export class Journal {
  constructor(readonly dir: string) {}

  private file(at: number): string {
    return join(this.dir, `${new Date(at).toISOString().slice(0, 7)}.jsonl`);
  }

  private months(): string[] {
    return existsSync(this.dir) ? readdirSync(this.dir).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort() : [];
  }

  append(entries: Entry[]): void {
    if (!entries.length) return;
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const byFile = new Map<string, string[]>();
    for (const e of entries) {
      const f = this.file(e.at);
      (byFile.get(f) ?? byFile.set(f, []).get(f)!).push(JSON.stringify(e));
    }
    for (const [f, lines] of byFile) appendFileSync(f, `${lines.join("\n")}\n`, { mode: 0o600 });
  }

  /** Everything still kept, oldest first. A damaged line is skipped. */
  async *entries(): AsyncGenerator<Entry> {
    for (const f of this.months()) {
      for await (const line of createInterface({ input: createReadStream(join(this.dir, f)), crlfDelay: Infinity })) {
        if (!line) continue;
        try {
          yield JSON.parse(line) as Entry;
        } catch {
          // Cut off by a crash.
        }
      }
    }
  }

  state(): JournalState {
    try {
      const s = JSON.parse(readFileSync(join(this.dir, "state.json"), "utf8")) as Partial<JournalState>;
      return { offsets: s.offsets ?? {}, liveSince: s.liveSince ?? null };
    } catch {
      return { offsets: {}, liveSince: null };
    }
  }

  saveState(s: JournalState): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const f = join(this.dir, "state.json");
    writeFileSync(`${f}.tmp`, JSON.stringify(s), { mode: 0o600 });
    renameSync(`${f}.tmp`, f);
    chmodSync(f, 0o600);
  }

  /** Drop whole months that ended before this moment. */
  trim(before: number): void {
    const oldest = new Date(before).toISOString().slice(0, 7);
    for (const f of this.months()) if (f.slice(0, 7) < oldest) rmSync(join(this.dir, f));
  }

  erase(): void {
    for (const f of [...this.months(), "state.json"]) rmSync(join(this.dir, f), { force: true });
  }
}
