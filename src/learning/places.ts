import type { AgentAction } from "./action";
import { isNotThere, LOOKERS } from "./errors";
import type { ShellStep } from "./shell";

/** Something an action looks at: a file or folder it did not make itself. */
export interface Look {
  key: string;
  /** How a lesson names it: `./docs/plan.md` inside the project, else in full. */
  path: string;
  /** What the agent typed, and the same in full. Errors name one of the two. */
  names: string[];
  /** Its errors were thrown away, so the output cannot say. */
  muted: boolean;
}

/** A place where something was looked for and not found. */
export interface Place {
  id: string;
  path: string;
  /** Every miss since it was last seen, oldest first. */
  misses: { action: string; session: string; project: string; at: number }[];
  /** Where agents then found something with the same name, and in which sessions. */
  foundAt: Map<string, Set<string>>;
  /** Warnings that were right. After a wrong one the place is forgotten. */
  right: number;
}

/** Programs that run a file given to them. */
const RUNNERS = new Set("python python3 node bash sh zsh source".split(" "));
/** Their first word is a pattern or a small program, not a file. */
const PATTERN_FIRST = new Set("grep egrep rg sed awk jq".split(" "));
const MAKERS = new Set("mkdir touch cp mv tee ln".split(" "));
/** Comes and goes with every run, so its absence means nothing tomorrow. */
const PASSING = /^\/(?:tmp|var\/tmp|dev|proc|run)(?:\/|$)/;
const PLAIN_PATH = /^[\w.@~+/-]{2,200}$/;
const DAY = 86_400_000;
/** After this long, nobody can say whether it is still missing. */
const FORGET_AFTER = 30 * DAY;
/** How many actions later finding the same name still counts as the answer. */
const SEARCH_LENGTH = 8;

const lastName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

function inFull(path: string, folder: string | null): string | null {
  if (path.startsWith("~")) return path;
  if (!path.startsWith("/") && !folder) return null;
  const parts: string[] = [];
  for (const p of (path.startsWith("/") ? path : `${folder}/${path}`).split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return `/${parts.join("/")}`;
}

/** Name a file so that every worktree of a project calls it the same. */
function locate(typed: string, folder: string | null, action: Pick<AgentAction, "folder" | "project">): Omit<Look, "muted"> | null {
  // The shell writes `~` out before a program sees it, so errors show it in full.
  const home = /^\/(?:home|Users)\/[^/]+|^\/root/.exec(action.folder ?? "")?.[0];
  const full = inFull(home ? typed.replace(/^~(?=\/)/, home) : typed, folder);
  if (!full || full === "/" || PASSING.test(full)) return null;
  const root = action.folder;
  if (root && full === root) return null;
  const own = root && full.startsWith(`${root}/`) ? `./${full.slice(root.length + 1)}` : null;
  const path = own ?? full.replace(/^\/(?:home|Users)\/[^/]+(?=\/)/, "~");
  return { key: own ? `${action.project} ${own}` : path, path, names: [typed.replace(/\/$/, ""), full] };
}

/** Everything an action is about to look at. */
export function looksOf(action: Pick<AgentAction, "command" | "folder" | "project" | "tool" | "filePath">, steps: ShellStep[]): Look[] {
  const out = new Map<string, Look>();
  const add = (typed: string, folder: string | null, muted: boolean) => {
    const l = PLAIN_PATH.test(typed) && !/^\d+$/.test(typed) ? locate(typed, folder, action) : null;
    if (l && !out.has(l.key)) out.set(l.key, { ...l, muted });
  };
  if (action.command === undefined) {
    if (action.filePath && /^(?:read|view)/i.test(action.tool)) add(action.filePath, action.folder, false);
    return [...out.values()];
  }
  const made = madeBy(action, steps);
  for (const s of steps) {
    const looks = LOOKERS.has(s.program) || s.program === "cd";
    if (!looks && !RUNNERS.has(s.program)) continue;
    let args = s.program === "find" ? s.args.slice(0, Math.max(0, s.args.findIndex((a) => a.startsWith("-")))) : s.args.filter((a) => a && !a.startsWith("-"));
    if (RUNNERS.has(s.program)) args = s.script && !args[0]?.includes("/") ? [] : args.slice(0, 1);
    else if (PATTERN_FIRST.has(s.program)) args = args.slice(1).filter((a) => /\/|\.\w{1,8}$/.test(a));
    for (const a of args.slice(0, 20)) add(a, s.program === "cd" ? (action.folder ?? null) : s.folder, s.silenced);
  }
  for (const key of made) out.delete(key);
  return [...out.values()];
}

/** What an action puts in place, so that it is there from now on. */
export function madeBy(action: Pick<AgentAction, "command" | "folder" | "project" | "tool" | "filePath">, steps: ShellStep[]): string[] {
  const out: string[] = [];
  const add = (typed: string, folder: string | null) => {
    const l = PLAIN_PATH.test(typed) ? locate(typed, folder, action) : null;
    if (l) out.push(l.key);
  };
  if (action.command === undefined) {
    if (action.filePath && !/^(?:read|view)/i.test(action.tool)) add(action.filePath, action.folder);
    return out;
  }
  for (const s of steps) if (MAKERS.has(s.program)) for (const a of s.args) if (!a.startsWith("-")) add(a, s.folder);
  for (const m of action.command.matchAll(/>\s*["']?([\w.@~+/-]{2,200})/g)) add(m[1], action.folder);
  return out;
}

/**
 * Remembers what is not where agents look for it.
 *
 * One session looking in the wrong place is an answer, not a mistake. When the
 * next session looks in the same wrong place, it is worth saying. The last look
 * counts most: once something is found, everything said about it is forgotten.
 */
export class Places {
  private readonly places = new Map<string, Place>();
  private readonly byId = new Map<string, string>();
  /** What each conversation was just looking for. */
  private readonly searching = new Map<string, { key: string; left: number }[]>();
  private serial = 0;

  /** The place behind a lesson id, if it is still missing. */
  get(id: string): Place | undefined {
    return this.places.get(this.byId.get(id) ?? "");
  }

  all(): Place[] {
    return [...this.places.values()];
  }

  /** What an action is about to look for in vain, as far as anyone knows. */
  missing(looks: Look[], project: string, now: number): Place[] {
    const out: Place[] = [];
    for (const l of looks) {
      const p = this.places.get(l.key);
      // Throwing errors away on purpose is asking whether it is there.
      if (l.muted || !p || !isKnown(p) || now - p.misses[p.misses.length - 1].at > FORGET_AFTER) continue;
      const projects = new Set(p.misses.map((m) => m.project));
      if (projects.size > 1 || projects.has(project)) out.push(p);
    }
    return out;
  }

  /** Learn from how an action's looks turned out. Returns the places it missed. */
  observe(action: AgentAction, steps: ShellStep[], thread: string): Place[] {
    if (action.report === "blocked" || action.report === "declined") return [];
    const looks = looksOf(action, steps);
    const complaints = action.output.split("\n").filter((l) => l.length < 600 && isNotThere(l));
    const missed: Place[] = [];
    let unclear = false;
    const isMissing = (l: Look) => complaints.some((c) => l.names.some((n) => names(c, n))) || (action.command === undefined && action.report === "failed" && complaints.length > 0);
    const gone = looks.filter(isMissing);
    // Something was not there, but the output does not say which.
    if (complaints.length && !gone.length) unclear = true;
    const search = this.searching.get(thread) ?? [];
    for (const l of gone) {
      const p = this.places.get(l.key) ?? this.start(l);
      p.misses.push({ action: action.id, session: action.session, project: action.project, at: action.endedAt });
      if (p.misses.length > 200) p.misses.splice(1, 1);
      missed.push(p);
      search.push({ key: l.key, left: SEARCH_LENGTH });
    }
    if (action.report === "ok" && !unclear) {
      for (const l of looks) if (!l.muted && !gone.includes(l)) this.found(l, search, action.session);
    }
    if (action.report === "ok") for (const key of madeBy(action, steps)) this.forget(key);
    this.searching.set(thread, search.filter((s) => s.left-- > 0));
    return missed;
  }

  private start(l: Look): Place {
    const p: Place = { id: `p${this.serial++}`, path: l.path, misses: [], foundAt: new Map(), right: 0 };
    this.places.set(l.key, p);
    this.byId.set(p.id, l.key);
    return p;
  }

  private found(l: Look, search: { key: string }[], session: string): void {
    for (const s of search) {
      const p = this.places.get(s.key);
      if (p && s.key !== l.key && lastName(p.path) === lastName(l.path)) (p.foundAt.get(l.path) ?? p.foundAt.set(l.path, new Set()).get(l.path)!).add(session);
    }
    this.forget(l.key);
  }

  private forget(key: string): void {
    const p = this.places.get(key);
    if (!p) return;
    this.places.delete(key);
    this.byId.delete(p.id);
  }
}

/** Two sessions missed it, and nobody has seen it since. */
export const isKnown = (p: Place) => p.misses.some((m) => m.session !== p.misses[0].session);

/** Whether a complaint names exactly this path. */
function names(complaint: string, path: string): boolean {
  const at = complaint.lastIndexOf(path);
  if (at < 0) return false;
  return !/[\w/.-]/.test(complaint[at - 1] ?? " ") && !/[\w/-]/.test(complaint[at + path.length] ?? " ");
}

/** Where to look instead. Many folders are called `node`, so a bare name needs two sessions. */
export const bestFind = (p: Place) => [...p.foundAt].filter(([path, sessions]) => sessions.size > 1 || /\w\.\w+$/.test(path)).sort((a, b) => b[1].size - a[1].size)[0];

/** Say it in a sentence an agent can act on. */
export function sayPlace(p: Place): string {
  const best = bestFind(p);
  const where = best ? `Agents then found it at \`${best[0]}\`${best[1].size > 1 ? ` (in ${best[1].size} sessions)` : ""}.` : "Nobody has found it since: leave it out, or search for it by name first.";
  return `\`${p.path}\` is not there. ${where} Looked for ${p.misses.length} times in ${new Set(p.misses.map((m) => m.session)).size} sessions.`;
}
