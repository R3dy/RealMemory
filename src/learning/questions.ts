import type { Experience } from "./experience";
import { EVERYDAY } from "./features";
import type { Condition } from "./triggers";

/** Something the brain wants to know from the agent that just went through it. */
export interface Question {
  id: string;
  /** The conversation it is for. Nobody else is asked about it. */
  thread: string;
  /** The tool call that failed. */
  action: string;
  /** The error it is about, as printed. */
  error: string;
  /** The cause it is about, to tell questions about one thing from others. */
  cause: number;
  /** What to show the agent. */
  text: string;
}

/** A failure somebody could explain. */
export interface Puzzle {
  /** Index of the failed action in the experience. */
  action: number;
  /** The causes it showed, each with the line that says so, masked and cut short. */
  causes: { cause: number; error: string }[];
  command: string;
  at: number;
}

export interface OpenQuestion extends Puzzle {
  id: string;
  /** The one of its causes to ask about. */
  cause: number;
  error: string;
  askedAt: number;
  /** Answers so far that did not fit what was seen. */
  misfits: number;
  /** When the brain thinks it happens. An agent can say that this is right. */
  guess: Condition | null;
}

/** An agent that has moved on has usually found out what was wrong. */
const MOVED_ON_AFTER = 5;
/** Later than this it may have forgotten. */
const FORGOTTEN_MS = 60 * 60_000;
/** At most one question per conversation in this time. */
const BETWEEN_MS = 20 * 60_000;

/** Keeps track of what to ask whom, so that nobody is asked much or twice. */
export class Questions {
  private readonly waiting = new Map<string, Puzzle[]>();
  private readonly open = new Map<string, OpenQuestion>();
  private readonly lastAsked = new Map<string, number>();
  /** Sessions a cause must have hit before it is worth asking about again. */
  private readonly notBefore = new Map<number, number>();
  private serial = 0;

  constructor(private readonly experience: Experience) {}

  wonder(p: Puzzle): void {
    const { thread } = this.experience.actions[p.action];
    const isNew = (w: Puzzle) => !w.causes.some((c) => p.causes.some((d) => d.cause === c.cause));
    const list = (this.waiting.get(thread) ?? []).filter((w) => isNew(w) && p.at - w.at < FORGOTTEN_MS);
    this.waiting.set(thread, [...list, p]);
  }

  /** The most useful question for this conversation now, if there is one. */
  next(thread: string, now: number, worth: (p: Puzzle) => { cause: number; sessions: number } | null): OpenQuestion | null {
    const list = this.waiting.get(thread);
    if (!list || now - (this.lastAsked.get(thread) ?? -Infinity) < BETWEEN_MS) return null;
    let best: { puzzle: Puzzle; cause: number; sessions: number } | null = null;
    for (const puzzle of list) {
      if (now - puzzle.at >= FORGOTTEN_MS || !this.hasMovedOn(puzzle) || this.isAsked(puzzle, now)) continue;
      const w = worth(puzzle);
      if (w && w.sessions >= (this.notBefore.get(w.cause) ?? 0) && w.sessions > (best?.sessions ?? 0)) best = { puzzle, ...w };
    }
    if (!best) return null;
    const { puzzle, cause, sessions } = best;
    this.waiting.set(thread, list.filter((p) => p !== puzzle && now - p.at < FORGOTTEN_MS));
    this.lastAsked.set(thread, now);
    // Unanswered, it is asked again when another session runs into it.
    this.notBefore.set(cause, sessions + 1);
    const error = (puzzle.causes.find((c) => c.cause === cause) ?? puzzle.causes[0]).error;
    const q: OpenQuestion = { ...puzzle, cause, error, id: `q${++this.serial}`, askedAt: now, misfits: 0, guess: null };
    this.open.set(q.id, q);
    return q;
  }

  /** A question that was answered before a restart. */
  reopen(puzzle: Puzzle, cause: number, error: string, guess: Condition | null, now: number): OpenQuestion {
    const q: OpenQuestion = { ...puzzle, cause, error, id: `q${++this.serial}`, askedAt: now, misfits: 0, guess };
    this.open.set(q.id, q);
    return q;
  }

  private isAsked(p: Puzzle, now: number): boolean {
    for (const q of this.open.values()) if (p.causes.some((c) => c.cause === q.cause) && now - q.askedAt < FORGOTTEN_MS) return true;
    return false;
  }

  /** Whether the conversation got past the failure: the same thing worked, or it went on with other things. */
  private hasMovedOn(p: Puzzle): boolean {
    const exp = this.experience;
    const { thread, firstStep, lastStep } = exp.actions[p.action];
    if (exp.after(p.action).length >= MOVED_ON_AFTER) return true;
    for (let s = firstStep; s < lastStep; s++) {
      for (const f of exp.traitsOf(s)) {
        const name = exp.factName(f);
        if (name.startsWith("run:") && !EVERYDAY.has(name.slice(4)) && exp.workedIn(thread, f).some((w) => w >= lastStep)) return true;
      }
    }
    return false;
  }

  get(id: string): OpenQuestion | undefined {
    return this.open.get(id);
  }

  /** Done with it. `enough` means: do not ask anyone until twice as many sessions hit it. */
  close(q: OpenQuestion, sessions: number, enough: boolean): void {
    this.open.delete(q.id);
    if (enough) for (const c of q.causes) this.notBefore.set(c.cause, Math.max(4, sessions * 2));
  }
}

/** The question as the agent reads it. */
export function sayQuestion(q: OpenQuestion, seen: { times: number; sessions: number }, guess: string | null, explained: string[]): string {
  return [
    `You ran into something that ${seen.sessions - 1} earlier session${seen.sessions === 2 ? "" : "s"} ran into as well, and it is not clear yet what sets it off.`,
    `Command: ${q.command}`,
    `Error: ${q.error}`,
    ...(guess ? [`Best guess so far: ${guess}`, "If that has the right moment, leave out command, has, without and here."] : []),
    ...explained.map((e) => `Explained before, but it does not cover this: ${e}`),
    "If you know by now, explain it for the next agent:",
    "- command: the shortest command that goes wrong, such as `acme ship --fast`",
    "- has: text that must also be in it for this to happen, as it was typed",
    "- without: options, text or an earlier command that prevent it",
    "- here: true if it only happens in this folder, or the path of the folder above that it happens in",
    "- why: one sentence",
    "- fix: what to do instead, one sentence",
    "- example: a command that works",
    "If it was a slip or a bug in a throwaway script, answer oneOff. Leave out names, paths and values that only mean something in this project.",
  ].join("\n");
}
