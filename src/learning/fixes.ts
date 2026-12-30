import type { Experience } from "./experience";
import { EVERYDAY } from "./features";
import { ADDABLE, madeFor, matches, type Trigger } from "./triggers";

/** What to do instead, and how well that is known. */
export interface Fix {
  kind: "with" | "without" | "first" | "instead" | "advice" | "told" | "unknown";
  /** The facts it is about, the tool's own words for "advice", or what an agent said and its example for "told". */
  facts: string[];
  /** Sessions in which this worked after the failure. */
  sessions: number;
}

export const UNKNOWN_FIX: Fix = { kind: "unknown", facts: [], sessions: 0 };

/** `gh pr view`, `git status`: steps that only look. */
const LOOKS = /^run:\S+(?: \S+)? (?:view|list|ls|status|show|get|diff|log|info|describe|search|check|checks|rev-parse|version|help)$/;
const LOOK_AHEAD = 15;
const LOOK_AHEAD_MS = 45 * 60_000;
/** Things it can leave out. */
const DROPPABLE = /^(?:option|env|through|from|shape):(?!hidden error output)/;
/** Shapes that go wrong by themselves, so the contrast alone is enough. */
const SHAPES_THAT_FAIL = new Set(["shape:command kept in a variable", "shape:several arguments kept in one variable", "shape:file from another folder", "shape:unquoted wildcard", "shape:file named without a folder", "shape:several arguments"]);

/** What the error itself gives away about the way out. */
export interface Said {
  /** Something it does not accept ("unknown field X"): leave that out. */
  rejected: string | null;
  /** The program is not installed, so no option can help: use another. */
  isMissing: boolean;
}

interface Recovery {
  session: string;
  failed: number;
  worked: number;
  /** The matching step of the working action. */
  step: number;
}

/** The first later action in the same session that did the same kind of thing and worked. */
function recoveries(exp: Experience, failures: number[], trigger: Trigger, causes: Set<number>): { found: Recovery[]; after: Map<string, number[]> } {
  const found: Recovery[] = [];
  const after = new Map<string, number[]>();
  const seen = new Set<string>();
  for (const a of failures) {
    const info = exp.actions[a];
    if (seen.has(info.session)) continue;
    const later: number[] = [];
    for (const b of exp.inSession(info.session)) {
      if (b <= a) continue;
      if (later.length >= LOOK_AHEAD || exp.actions[b].at - info.at > LOOK_AHEAD_MS) break;
      later.push(b);
    }
    after.set(info.session, [...(after.get(info.session) ?? []), ...later]);
    for (const b of later) {
      const next = exp.actions[b];
      if (next.verdict !== "worked" && next.verdict !== "noise") continue;
      if (next.causes.some((c) => causes.has(c))) continue;
      let step = -1;
      for (let s = next.firstStep; s < next.lastStep; s++) if (exp.has(s, trigger.run)) step = s;
      if (step < 0) continue;
      found.push({ session: info.session, failed: a, worked: b, step });
      seen.add(info.session);
      break;
    }
  }
  return { found, after };
}

/**
 * Work out what made the difference, from what agents did next.
 *
 * A change only counts when it shows up after the failure in at least two
 * sessions, or when working steps of this kind generally have it. Otherwise the
 * honest answer is that the fix is not known.
 */
export function findFix(exp: Experience, failures: number[], trigger: Trigger, causes: Set<number>, advice: string | null, said: Said = { rejected: null, isMissing: false }): Fix {
  const { found, after } = recoveries(exp, failures, trigger, causes);
  const added = new Map<string, Set<string>>();
  const dropped = new Map<string, Set<string>>();
  const unchanged: Recovery[] = [];
  for (const r of found) {
    const before = new Set<number>();
    const info = exp.actions[r.failed];
    for (let s = info.firstStep; s < info.lastStep; s++) {
      if (matches(exp, s, trigger)) for (const f of exp.factsOf(s)) before.add(f);
    }
    let changed = false;
    const now = exp.factsOf(r.step);
    for (const f of now) {
      const name = exp.factName(f);
      if (before.has(f) || !ADDABLE.test(name)) continue;
      changed = true;
      (added.get(name) ?? added.set(name, new Set()).get(name)!).add(r.session);
    }
    for (const f of before) {
      const name = exp.factName(f);
      if (!DROPPABLE.test(name) || exp.has(r.step, f)) continue;
      (dropped.get(name) ?? dropped.set(name, new Set()).get(name)!).add(r.session);
    }
    if (!changed) unchanged.push(r);
  }

  const rejected = trigger.present.map((f) => exp.factName(f)).find((n) => said.rejected !== null && (n === `word:${said.rejected}` || n === `option:${said.rejected}`));
  if (rejected) return { kind: "without", facts: [rejected], sessions: dropped.get(rejected)?.size ?? 0 };
  const instead = () => findInstead(exp, failures, trigger, causes, after);
  if (said.isMissing) {
    const other = instead();
    if (other) return other;
  }

  // Working steps of this kind have it, failing ones do not: the clearest sign.
  // Other settings and earlier steps are often there for another reason, so they
  // only count when agents really added them after failing.
  const program = exp.factName(trigger.run).slice(4).split(" ")[0];
  const meant = (n: string) => n.startsWith("option:") || (n.startsWith("env:") && madeFor(n.slice(4), program));
  const contrast = trigger.absent
    .map((f) => exp.factName(f))
    .filter((n) => (added.get(n)?.size ?? 0) >= 2 || (meant(n) && howOftenFails(exp, trigger, n, causes).agents >= 3));
  const enough = Math.max(2, Math.ceil(found.length * 0.3));
  const strong = [...added.entries()]
    .map(([name, s]) => ({ name, sessions: s.size, fails: howOftenFails(exp, trigger, name, causes) }))
    .filter((x) => x.sessions >= enough && x.fails.failed <= x.fails.total * 0.1)
    .sort((a, b) => b.sessions - a.sessions || b.name.length - a.name.length)
    .slice(0, 1)
    .map((x) => x.name);
  const withFacts = (names: string[]): Fix => ({ kind: "with", facts: names, sessions: Math.max(0, ...names.map((n) => added.get(n)?.size ?? 0)) });
  if (contrast.length) {
    const fix = withFacts([...new Set([...contrast, ...strong])]);
    // Commands that work often have something these lack. It is the way out only when somebody took it.
    if (fix.sessions > 0) return fix;
  }

  // The other way round: failing steps have it and those that work do not.
  const culprits = trigger.present.map((f) => exp.factName(f)).filter((n) => DROPPABLE.test(n) && ((dropped.get(n)?.size ?? 0) >= 2 || SHAPES_THAT_FAIL.has(n)));
  if (culprits.length) return { kind: "without", facts: culprits.slice(0, 1), sessions: dropped.get(culprits[0])?.size ?? 0 };
  if (strong.length) return withFacts(strong);

  const usual = usuallyFollows(exp, trigger, causes);
  // The same thing worked later without a change: something in between helped.
  if (unchanged.length >= 2) {
    const between = new Map<string, Set<string>>();
    for (const r of unchanged) {
      for (const a of exp.inSession(r.session)) {
        if (a <= r.failed || a > r.worked) continue;
        for (let s = exp.actions[a].firstStep; s < (a === r.worked ? r.step : exp.actions[a].lastStep); s++) addRun(exp, s, between, r.session);
      }
    }
    // Opening a file or asking a connected tool does not repair a shell command.
    if (isCommand(exp.factName(trigger.run))) for (const name of between.keys()) if (!isCommand(name)) between.delete(name);
    const step = standsOut(exp, between, unchanged.length, trigger, usual);
    if (step) return { kind: "first", facts: [step.name], sessions: step.sessions };
  }

  if (advice) return { kind: "advice", facts: [advice], sessions: 0 };
  return instead() ?? UNKNOWN_FIX;
}

/**
 * What agents switched to: the same program used another way, or another one
 * given the same things to work on.
 */
function findInstead(exp: Experience, failures: number[], trigger: Trigger, causes: Set<number>, after: Map<string, number[]>): Fix | null {
  const program = exp.factName(trigger.run).split(" ")[0];
  const words = (step: number) => [...exp.factsOf(step)].filter((f) => exp.factName(f).startsWith("word:"));
  const workedOn = new Map<string, Set<number>>();
  for (const a of failures) {
    const { session, firstStep, lastStep } = exp.actions[a];
    const own = workedOn.get(session) ?? workedOn.set(session, new Set()).get(session)!;
    for (let s = firstStep; s < lastStep; s++) if (matches(exp, s, trigger)) for (const f of words(s)) own.add(f);
  }
  const switched = new Map<string, Set<string>>();
  for (const [session, actions] of after) {
    for (const a of actions.slice(0, 6)) {
      if (exp.actions[a].verdict !== "worked") continue;
      for (let s = exp.actions[a].firstStep; s < exp.actions[a].lastStep; s++) {
        const same = exp.has(s, exp.factId(program)!) || words(s).filter((f) => workedOn.get(session)?.has(f)).length >= 2;
        if (same) addRun(exp, s, switched, session);
      }
    }
  }
  const other = standsOut(exp, switched, after.size, trigger, usuallyFollows(exp, trigger, causes));
  return other && { kind: "instead", facts: [other.name], sessions: other.sessions };
}

/** Shell programs are written small; an agent's own tools are `Read` or `mcp__...`. */
const isCommand = (run: string) => !/^run:(?:[A-Z]|mcp__)/.test(run);

function addRun(exp: Experience, step: number, into: Map<string, Set<string>>, session: string): void {
  const runs = [...exp.factsOf(step)].map((f) => exp.factName(f)).filter((n) => n.startsWith("run:"));
  if (!runs.length) return;
  const program = runs.reduce((a, b) => (a.length < b.length ? a : b)).slice(4);
  if (EVERYDAY.has(program)) return;
  for (const r of runs) (into.get(r) ?? into.set(r, new Set()).get(r)!).add(session);
}

/** How often each kind of step follows one of these that worked. */
function usuallyFollows(exp: Experience, trigger: Trigger, causes: Set<number>): (name: string) => number {
  const seen = new Map<string, Set<string>>();
  const threads = new Set<string>();
  const steps = exp.stepsWith(trigger.run);
  for (let i = steps.length - 1; i >= 0 && threads.size < 60; i--) {
    const a = exp.actionOf(steps[i]);
    const { thread, verdict, causes: own } = exp.actions[a];
    if (threads.has(thread) || verdict !== "worked" || own.some((c) => causes.has(c))) continue;
    threads.add(thread);
    const all = exp.inThread(thread);
    const from = all.indexOf(a);
    for (const b of all.slice(from, from + 7)) for (let s = exp.actions[b].firstStep; s < exp.actions[b].lastStep; s++) addRun(exp, s, seen, thread);
  }
  // With too few to compare with, take how common the step is anywhere.
  if (threads.size < 8) return (name) => Math.max(exp.sessionShare(exp.factId(name)!), 0.01);
  return (name) => ((seen.get(name)?.size ?? 0) + 0.5) / (threads.size + 1);
}

/** A step that follows these failures far more often than it follows the same thing working. */
function standsOut(exp: Experience, seen: Map<string, Set<string>>, sessions: number, trigger: Trigger, usual: (name: string) => number): { name: string; sessions: number } | null {
  const own = exp.factName(trigger.run);
  const changes = !LOOKS.test(own);
  let best: { name: string; sessions: number } | null = null;
  for (const [name, s] of seen) {
    if (s.size < 3 || s.size < sessions * 0.5 || `${own} `.startsWith(`${name} `) || `${name} `.startsWith(`${own} `)) continue;
    if (s.size / sessions < 2 * usual(name)) continue;
    // Looking at something is how agents check a change, not how they make it.
    if (changes && LOOKS.test(name)) continue;
    if (!best || s.size > best.sessions || (s.size === best.sessions && name.length > best.name.length)) best = { name, sessions: s.size };
  }
  return best;
}

/** How often steps of this kind that have a fact still fail this way, and for how many agents they worked. */
function howOftenFails(exp: Experience, trigger: Trigger, name: string, causes: Set<number>): { failed: number; total: number; agents: number } {
  const id = exp.factId(name);
  const agents = new Set<string>();
  let failed = 0;
  let total = 0;
  const run = id === undefined ? [] : exp.stepsWith(trigger.run);
  for (let i = run.length - 1; i >= 0 && total < 400; i--) {
    if (!exp.has(run[i], id!)) continue;
    total++;
    const a = exp.actions[exp.actionOf(run[i])];
    if (a.causes.some((c) => causes.has(c))) failed++;
    else agents.add(a.thread);
  }
  return { failed, total, agents: agents.size };
}
