import type { Verdict } from "./errors";
import type { DescribedStep } from "./features";

/** One remembered action. */
export interface Experienced {
  id: string;
  session: string;
  /** The conversation inside that session; a subagent only remembers its own. */
  thread: string;
  project: string;
  at: number;
  verdict: Verdict;
  /** Causes its output showed, whether or not it was reported as failed. */
  causes: number[];
  firstStep: number;
  lastStep: number;
}

const DAY = 86_400_000;

/**
 * What agents have done and how it went, indexed by fact.
 *
 * This is the base the brain predicts from: a kind of action that always works
 * should not surprise anyone by working, and one that fails half the time
 * should not surprise anyone by failing.
 */
export class Experience {
  readonly actions: Experienced[] = [];
  private readonly names: string[] = [];
  private readonly ids = new Map<string, number>();
  private readonly stepAction: number[] = [];
  private readonly stepFacts: Int32Array[] = [];
  /** The same without free words, which only matter when an error names one. */
  private readonly stepTraits: Int32Array[] = [];
  private readonly stepText: string[] = [];
  private readonly byFact: number[][] = [];
  private readonly byCause = new Map<number, number[]>();
  private readonly bySession = new Map<string, number[]>();
  private readonly byThread = new Map<string, number[]>();
  /** Steps of actions that worked, by conversation and kind of step. */
  private readonly worked = new Map<string, Map<number, number[]>>();
  private readonly rates = new Map<string, { n: number; bad: number }>();
  private readonly all = { n: 0, bad: 0 };

  /** How fast old experience counts for less. */
  constructor(private readonly halfLifeDays = 7) {}

  factId(name: string): number | undefined {
    return this.ids.get(name);
  }
  factName(id: number): string {
    return this.names[id];
  }

  /** The id of a fact, also when no step has had it yet. */
  intern(name: string): number {
    let id = this.ids.get(name);
    if (id === undefined) {
      id = this.names.length;
      this.ids.set(name, id);
      this.names.push(name);
      this.byFact.push([]);
    }
    return id;
  }

  /** Remember an action. Returns its index. */
  add(action: Omit<Experienced, "firstStep" | "lastStep">, steps: DescribedStep[]): number {
    const index = this.actions.length;
    const firstStep = this.stepAction.length;
    for (const s of steps) {
      const facts = new Int32Array(s.facts.size);
      let k = 0;
      for (const f of s.facts) facts[k++] = this.intern(f);
      facts.sort();
      const step = this.stepAction.length;
      this.stepAction.push(index);
      this.stepFacts.push(facts);
      this.stepText.push(s.text);
      this.stepTraits.push(facts.filter((f) => !this.names[f].startsWith("word:")));
      for (const f of facts) this.byFact[f].push(step);
      const bad = action.verdict === "mistake" ? 1 : 0;
      this.all.n++;
      this.all.bad += bad;
      for (const run of s.runs) {
        const r = this.rates.get(run) ?? { n: 0, bad: 0 };
        r.n++;
        r.bad += bad;
        this.rates.set(run, r);
      }
    }
    this.actions.push({ ...action, firstStep, lastStep: this.stepAction.length });
    if (action.verdict !== "mistake" && action.verdict !== "refused" && action.causes.length === 0) {
      const own = this.worked.get(action.thread) ?? this.worked.set(action.thread, new Map()).get(action.thread)!;
      for (let i = 0; i < steps.length; i++) {
        for (const run of steps[i].runs) {
          const id = this.ids.get(run)!;
          (own.get(id) ?? own.set(id, []).get(id)!).push(firstStep + i);
        }
      }
    }
    for (const c of action.causes) this.causeList(c).push(index);
    (this.bySession.get(action.session) ?? this.bySession.set(action.session, []).get(action.session)!).push(index);
    (this.byThread.get(action.thread) ?? this.byThread.set(action.thread, []).get(action.thread)!).push(index);
    return index;
  }

  private causeList(cause: number): number[] {
    return this.byCause.get(cause) ?? this.byCause.set(cause, []).get(cause)!;
  }

  withCause(cause: number): number[] {
    return this.byCause.get(cause) ?? [];
  }
  inSession(session: string): number[] {
    return this.bySession.get(session) ?? [];
  }
  inThread(thread: string): number[] {
    return this.byThread.get(thread) ?? [];
  }
  /** What the same conversation did after an action. */
  after(action: number): number[] {
    const all = this.inThread(this.actions[action].thread);
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (all[mid] <= action) lo = mid + 1;
      else hi = mid;
    }
    return all.slice(lo, lo + 60);
  }
  /** Steps of this kind that worked in a conversation. */
  workedIn(thread: string, run: number): number[] {
    return this.worked.get(thread)?.get(run) ?? [];
  }
  stepsWith(fact: number): number[] {
    return this.byFact[fact] ?? [];
  }
  /** Share of recent actions with a step like this. */
  actionShare(fact: number): number {
    const seen = new Set<number>();
    const steps = this.stepsWith(fact);
    const from = Math.max(0, this.actions.length - 8000);
    for (let i = steps.length - 1; i >= 0 && this.stepAction[steps[i]] >= from; i--) seen.add(this.stepAction[steps[i]]);
    return seen.size / Math.max(1, this.actions.length - from);
  }
  /** Share of sessions that ever did this. */
  sessionShare(fact: number): number {
    const seen = new Set<string>();
    for (const s of this.stepsWith(fact)) seen.add(this.actions[this.stepAction[s]].session);
    return seen.size / Math.max(1, this.bySession.size);
  }
  actionOf(step: number): number {
    return this.stepAction[step];
  }
  factsOf(step: number): Int32Array {
    return this.stepFacts[step];
  }
  /** What a step was given, masked by the sense and cut short. */
  textOf(step: number): string {
    return this.stepText[step];
  }
  /** Facts of a step other than its free words. */
  traitsOf(step: number): Int32Array {
    return this.stepTraits[step];
  }
  /** Its errors were thrown away, so nobody can say whether it worked. */
  isMuted(step: number): boolean {
    const muted = this.factId("shape:hidden error output");
    return muted !== undefined && this.has(step, muted);
  }
  has(step: number, fact: number): boolean {
    const f = this.stepFacts[step];
    let lo = 0;
    let hi = f.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (f[mid] === fact) return true;
      if (f[mid] < fact) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }
  /** How much an action still counts at `now`. */
  weight(action: number, now: number): number {
    return 0.5 ** (Math.max(0, now - this.actions[action].at) / DAY / this.halfLifeDays);
  }

  /**
   * How likely this action is to fail, from how often its kinds of step really
   * did. A new kind of step starts from the average of everything seen.
   */
  expectedFailure(steps: DescribedStep[]): number {
    const base = (this.all.bad + 0.2) / (this.all.n + 10);
    let worst = steps.length ? 0 : base;
    for (const s of steps) {
      let rate = base;
      for (const run of s.runs) {
        const r = this.rates.get(run);
        if (r) rate = (r.bad + rate * 10) / (r.n + 10);
      }
      worst = Math.max(worst, rate);
    }
    return worst;
  }

  /** 0 when the outcome was fully expected, near 1 when nobody saw it coming. */
  surprise(steps: DescribedStep[], verdict: Verdict): number {
    const p = this.expectedFailure(steps);
    return verdict === "mistake" ? 1 - p : p;
  }
}
