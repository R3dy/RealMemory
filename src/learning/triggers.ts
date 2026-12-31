import type { Experience } from "./experience";
import { EVERYDAY, type DescribedStep } from "./features";

/** A kind of step plus what must or must not be there, as fact ids. */
export interface Condition {
  /** The step, as a `run:` fact id. */
  run: number;
  present: number[];
  absent: number[];
  /** Exact text it was given, or must not have been. Only an agent can come up with these. */
  has?: string[];
  lacks?: string[];
}

/** "When does this go wrong?", and how often that was true. */
export interface Trigger extends Condition {
  /** How often an agent's first try at this failed this way, recent tries counting more. */
  precision: number;
  /** Agents whose first try failed this way. */
  right: number;
  /** Agents whose first try worked. */
  wrong: number;
  /** Sessions in which it failed this way. */
  sessions: number;
  /** The same counts per project, to stay out of places where it is not true. */
  byProject: Map<string, { right: number; wrong: number }>;
}

export interface TriggerOptions {
  /** Actions in which this cause was seen, by index. */
  failures: number[];
  /** Whether an action belongs to where the lesson applies. */
  inScope: (action: number) => boolean;
  now: number;
  /** Facts of the cause itself ("PIL") that may be used as a condition. */
  subjects: Set<string>;
  /** Enough of these must be covered. */
  minSessions: number;
  /** The program that named itself in the error, if it did. */
  namedProgram: string | null;
  /** The shell complained before the program started, so its options cannot matter. */
  beforeStart: boolean;
  /** What the error says could not be done ("failed to push"), if it does. */
  verb: string | null;
  /** The error is about how the program was called, not about what it found. */
  aboutOptions: boolean;
  /** Programs already looked at without finding a pattern. */
  skip: Set<string>;
}

const MAX_STEPS_PER_RUN = 5000;
const MAX_PRESENT = 2;
const MAX_ABSENT = 3;
/** Belief before any evidence: one right, one wrong. */
const PRIOR_RIGHT = 1;
const PRIOR_WRONG = 1;
/** A condition must explain at least this many agents who got it right. */
const MIN_SPARED = 2;
/** And make the lesson right this much more often. */
const MIN_CLEARER = 0.03;

/** Hiding errors, a setting or an earlier step in the same command rarely makes something fail. */
const NEVER_A_CAUSE = /^(?:after:|env:|shape:hidden error output)/;

/** Things an agent can add on purpose. Only these can be what a failing step lacked. */
export const ADDABLE = /^(?:option|env|through|from|after):/;

/** Settings named after a tool only matter to that tool: GIT_DIR means nothing to python. */
const BELONGS_TO: [RegExp, RegExp][] = [
  [/^GIT_/, /^(?:git|gh|glab)$/],
  [/^(?:PYTHON|PIP_|UV_|VIRTUAL_ENV)/, /^(?:python|pip|uv|pytest|poetry)/],
  [/^(?:NODE|NPM)_/i, /^(?:node|npm|npx|pnpm|yarn|bun|tsx?|tsc|vitest|jest|next|vite)$/],
  [/^(?:GH|GITHUB)_/, /^gh$/],
  [/^DOCKER_/, /^docker/],
  [/^KUBE/, /^(?:kubectl|helm)$/],
  [/^(?:CARGO|RUST)/, /^(?:cargo|rustc)$/],
];
/** A setting made for this very tool, such as PYTHONPATH for python3. */
export const madeFor = (setting: string, program: string) => BELONGS_TO.some(([name, tool]) => name.test(setting) && tool.test(program));
const concerns = (setting: string, program: string) => BELONGS_TO.every(([name, tool]) => !name.test(setting) || tool.test(program));

/** Facts that may narrow a trigger. Free words only when the error named them. */
function usable(name: string, o: TriggerOptions & { program: string }): boolean {
  if (name.startsWith("word:")) return o.subjects.has(name.slice(5));
  if (o.beforeStart && name.startsWith("option:")) return false;
  // `git log -3` and `git log -5` fail alike: a count is rarely the reason.
  if (name === "option:-#" && !o.aboutOptions) return false;
  if (name.startsWith("env:") && !concerns(name.slice(4), o.program)) return false;
  return !name.startsWith("run:");
}

/** Does a step match a trigger? */
export function matches(exp: Experience, step: number, t: Condition): boolean {
  return exp.has(step, t.run) && t.present.every((f) => exp.has(step, f)) && !t.absent.some((f) => exp.has(step, f)) && fitsText(exp.textOf(step), t);
}

const fitsText = (text: string, t: Condition) => !(t.has?.some((x) => !text.includes(x)) || t.lacks?.some((x) => text.includes(x)));

/** Same check for a step that has not run yet. */
export function wouldMatch(exp: Experience, step: DescribedStep, t: Condition): boolean {
  const has = (f: number) => step.facts.has(exp.factName(f));
  return has(t.run) && t.present.every(has) && !t.absent.some(has) && fitsText(step.text, t);
}

interface Group {
  action: number;
  failed: boolean;
  weight: number;
  session: string;
  thread: string;
  steps: number[];
}

interface Tally {
  right: number;
  wrong: number;
  /** Agents who got it right, whatever their weight. */
  worked: number;
}

/** What an agent did before it first got this right. */
interface Attempt extends Group {
  /** The agent's first try, the one a warning would have come before. */
  first: boolean;
  /** Its say in the search for conditions. One agent counts once, however often it retried. */
  share: number;
}

/**
 * Find what failing steps share and working steps do not.
 *
 * Starts from each kind of step present in the failures, then adds the one
 * condition at a time that separates failures from everything else best. The
 * result is scored against all of the remembered experience, so a pattern that
 * would have cried wolf in the past never gets to speak.
 */
export function findTrigger(exp: Experience, o: TriggerOptions): Trigger | null {
  const failures = o.failures.filter(o.inScope);
  const failed = new Set(failures);
  const sessionsOf = (actions: Iterable<number>) => new Set([...actions].map((a) => exp.actions[a].session)).size;
  if (sessionsOf(failures) < o.minSessions) return null;

  // Every kind of step that occurs in enough of the failing sessions.
  const runs = new Map<number, Set<number>>();
  for (const a of failures) {
    const { firstStep, lastStep } = exp.actions[a];
    for (let s = firstStep; s < lastStep; s++) {
      for (const f of exp.traitsOf(s)) if (exp.factName(f).startsWith("run:")) (runs.get(f) ?? runs.set(f, new Set()).get(f)!).add(a);
    }
  }
  // Which program is to blame: named by the error, or far more common in these
  // failures than in the rest of what agents do.
  const programOf = (run: number) => exp.factName(run).slice(4).split(" ")[0];
  const blame = new Map<string, number>();
  for (const [run, actions] of runs) {
    const name = exp.factName(run).slice(4);
    if (name.includes(" ") || o.skip.has(name)) continue;
    if (o.namedProgram ? name !== o.namedProgram : EVERYDAY.has(name)) continue;
    const share = actions.size / failures.length;
    const usual = exp.actionShare(run);
    const lift = share / Math.max(usual, 0.002);
    if (sessionsOf(actions) >= o.minSessions && (lift >= 1.5 || o.namedProgram)) blame.set(name, share * Math.log(lift + 1));
  }
  const suspects = new Set([...blame.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n));
  const doing = [...runs.keys()].filter((run) => exp.factName(run).split(" ")[1] === o.verb);
  const candidates = [...runs.entries()]
    .filter(([run]) => !doing.length || doing.includes(run))
    .filter(([run]) => suspects.has(programOf(run)))
    .map(([run, actions]) => ({ run, sessions: sessionsOf(actions), blame: blame.get(programOf(run))! }))
    .filter((c) => c.sessions >= o.minSessions)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 10);
  const mostBlamed = Math.max(0, ...blame.values());

  let best: Trigger | null = null;
  let bestScore = 0;
  for (const c of candidates) {
    const t = refine(exp, c.run, failed, o);
    if (!t || t.sessions < o.minSessions) continue;
    // Between equals, the more general statement wins.
    const general = 1 - 0.07 * (exp.factName(c.run).split(" ").length - 1) - 0.05 * (t.present.length + t.absent.length);
    const score = t.precision * Math.sqrt(t.sessions) * (c.blame / mostBlamed) * general;
    if (score > bestScore + 1e-9) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Only what an agent did before it first got this right counts. After that it
 * knows how, and a warning would be neither needed nor given.
 */
function attempts(groups: Group[]): Attempt[] {
  const failedBefore = new Map<string, Attempt[]>();
  const knows = new Set<string>();
  const out: Attempt[] = [];
  for (const g of groups) {
    if (knows.has(g.thread)) continue;
    const before = failedBefore.get(g.thread) ?? failedBefore.set(g.thread, []).get(g.thread)!;
    const a: Attempt = { ...g, first: before.length === 0, share: g.weight };
    out.push(a);
    if (g.failed) {
      before.push(a);
      for (const b of before) b.share = b.weight / before.length;
    } else {
      // What worked after failing shows the way out, but was no false alarm.
      if (before.length) a.share = g.weight / 2;
      knows.add(g.thread);
    }
  }
  return out;
}

const sharesOf = (gs: Attempt[]) => {
  let right = 0;
  let wrong = 0;
  for (const g of gs) if (g.failed) right += g.share;
    else wrong += g.share;
  return { right, wrong };
};
const belief = (t: { right: number; wrong: number }) => (t.right + PRIOR_RIGHT) / (t.right + t.wrong + PRIOR_RIGHT + PRIOR_WRONG);
const failingSessions = (gs: Attempt[]) => new Set(gs.filter((g) => g.failed).map((g) => g.session)).size;

/** Every remembered action with this kind of step that says something about it, in order. */
function gather(exp: Experience, run: number, failed: Set<number>, o: Pick<TriggerOptions, "inScope" | "now">): Group[] {
  const steps = exp.stepsWith(run);
  const groups = new Map<number, Group>();
  let taken = 0;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    const a = exp.actionOf(step);
    const isFailed = failed.has(a);
    if (!isFailed && taken > MAX_STEPS_PER_RUN) continue;
    if (!o.inScope(a)) continue;
    if (!isFailed && exp.isMuted(step)) continue;
    const info = exp.actions[a];
    // It never ran, or something else broke first: this says nothing either way.
    if (!isFailed && (info.verdict === "refused" || info.verdict === "mistake")) continue;
    taken++;
    const g = groups.get(a);
    if (g) g.steps.push(step);
    else groups.set(a, { action: a, failed: isFailed, weight: exp.weight(a, o.now), session: info.session, thread: info.thread, steps: [step] });
  }
  return [...groups.values()].sort((a, b) => a.action - b.action);
}

/** Score a condition somebody else came up with against everything remembered. */
export function measure(exp: Experience, c: Condition, failures: number[], o: Pick<TriggerOptions, "inScope" | "now">): Trigger {
  const groups = gather(exp, c.run, new Set(failures), o).map((g) => ({ ...g, steps: g.steps.filter((s) => matches(exp, s, c)) }));
  return scored(exp, c, attempts(groups.filter((g) => g.steps.length > 0)));
}

function refine(exp: Experience, run: number, failed: Set<number>, o: TriggerOptions): Trigger | null {
  const everything = gather(exp, run, failed, o);
  let all = everything;
  let live = attempts(all);
  const words = [...o.subjects].map((w) => exp.factId(`word:${w}`)).filter((f) => f !== undefined);
  const present: number[] = [];
  const absent: number[] = [];
  const scope = { ...o, program: exp.factName(run).slice(4).split(" ")[0] };
  const enough = Math.min(o.minSessions, failingSessions(live));
  // The error names something ("No module named X") and the failing steps
  // mention it: that is the first condition to look at.
  for (const w of words) {
    const kept = all.map((g) => ({ ...g, steps: g.steps.filter((s) => exp.has(s, w)) })).filter((g) => g.steps.length > 0);
    const named = attempts(kept);
    if (failingSessions(named) < Math.max(enough, failingSessions(live) * 0.6)) continue;
    present.push(w);
    all = kept;
    live = named;
  }
  let now = sharesOf(live);
  while (now.wrong > 0.25) {
    // Count, per fact, the failing and working actions that keep a matching step.
    const withFact = new Map<number, Tally>();
    const without = new Map<number, Tally>();
    for (const g of live) {
      const some = new Set<number>();
      const every = new Map<number, number>();
      const count = (f: number) => {
        some.add(f);
        every.set(f, (every.get(f) ?? 0) + 1);
      };
      for (const s of g.steps) {
        for (const f of exp.traitsOf(s)) count(f);
        for (const f of words) if (exp.has(s, f)) count(f);
      }
      const side = g.failed ? "right" : "wrong";
      for (const f of some) {
        const w = withFact.get(f) ?? withFact.set(f, { right: 0, wrong: 0, worked: 0 }).get(f)!;
        w[side] += g.share;
        if (!g.failed) w.worked++;
        // "without f" loses this action only when all its steps have f. An
        // earlier step counts for the whole action: the first one never has any.
        if (every.get(f) === g.steps.length || exp.factName(f).startsWith("after:")) {
          const u = without.get(f) ?? without.set(f, { right: 0, wrong: 0, worked: 0 }).get(f)!;
          u[side] += g.share;
          if (!g.failed) u.worked++;
        }
      }
    }
    const gain = (after: { right: number; wrong: number }) => after.right * (Math.log(belief(after)) - Math.log(belief(now)));
    const wrongs = live.filter((g) => !g.failed).length;
    const picks: { fact: number; keep: boolean; gain: number }[] = [];
    const offer = (fact: number, keep: boolean, after: { right: number; wrong: number }) => {
      if (belief(after) - belief(now) < MIN_CLEARER) return;
      // Between two facts that say the same, take the more telling name.
      picks.push({ fact, keep, gain: gain(after) + Math.min(exp.factName(fact).length, 60) / 1000 });
    };
    for (const [f, w] of withFact) {
      const name = exp.factName(f);
      if (!usable(name, scope)) continue;
      if (present.length < MAX_PRESENT && w.right >= now.right * (name.startsWith("option:") ? 0.8 : 0.6) && !NEVER_A_CAUSE.test(name) && wrongs - w.worked >= MIN_SPARED) {
        offer(f, true, w);
      }
      const u = without.get(f);
      if (u && absent.length < MAX_ABSENT && ADDABLE.test(name) && !name.startsWith("after:") && u.worked >= MIN_SPARED) {
        const after = { right: now.right - u.right, wrong: now.wrong - u.wrong };
        if (after.right >= now.right * 0.85) offer(f, false, after);
      }
    }
    // The best condition that does not lean on a single session.
    const next = picks
      .filter((p) => p.gain > 0.35)
      .sort((a, b) => b.gain - a.gain)
      .slice(0, 6)
      .map((p) => {
        const kept = all.map((g) => ({ ...g, steps: g.steps.filter((s) => exp.has(s, p.fact) === p.keep) })).filter((g) => g.steps.length > 0);
        return { ...p, kept, live: attempts(kept) };
      })
      .find((p) => failingSessions(p.live) >= enough);
    if (!next) break;
    (next.keep ? present : absent).push(next.fact);
    all = next.kept;
    live = next.live;
    now = sharesOf(live);
  }
  // A later condition can make an earlier one pointless. Fewer say it better.
  const fit = (p: number[], n: number[]) =>
    attempts(everything.map((g) => ({ ...g, steps: g.steps.filter((s) => p.every((f) => exp.has(s, f)) && !n.some((f) => exp.has(s, f))) })).filter((g) => g.steps.length > 0));
  for (const list of [absent, present]) {
    for (const f of [...list]) {
      if (present.length + absent.length < 2) break;
      if (words.includes(f)) continue;
      const rest = fit(present.filter((x) => x !== f), absent.filter((x) => x !== f));
      const then = sharesOf(rest);
      if (belief(then) < belief(now) - 0.01) continue;
      list.splice(list.indexOf(f), 1);
      live = rest;
      now = then;
    }
  }
  return scored(exp, { run, present, absent }, live);
}

/** Scored the way it would have been used: one warning, before the first try. */
function scored(exp: Experience, c: Condition, live: Attempt[]): Trigger {
  const first = live.filter((g) => g.first);
  const score = { right: 0, wrong: 0 };
  const byProject = new Map<string, { right: number; wrong: number }>();
  for (const g of first) {
    const project = exp.actions[g.action].project;
    const p = byProject.get(project) ?? byProject.set(project, { right: 0, wrong: 0 }).get(project)!;
    p[g.failed ? "right" : "wrong"] += g.weight;
    score[g.failed ? "right" : "wrong"] += g.weight;
  }
  return {
    run: c.run,
    present: c.present,
    absent: c.absent,
    has: c.has,
    lacks: c.lacks,
    byProject,
    precision: belief(score),
    right: first.filter((g) => g.failed).length,
    wrong: first.filter((g) => !g.failed).length,
    sessions: failingSessions(live),
  };
}
