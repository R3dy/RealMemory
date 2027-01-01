import type { AgentAction } from "./action";
import { errorLines, isNotThere, judge, type ErrorLine, type Verdict } from "./errors";
import { Experience } from "./experience";
import { clean, conditionOf, isPrivate, proofOf, remedyOf, type Explanation, type Told } from "./explain";
import { describeAction, flat } from "./features";
import { findFix, UNKNOWN_FIX, type Fix } from "./fixes";
import { bestFind, isKnown, looksOf, Places, sayPlace, type Place } from "./places";
import { Questions, sayQuestion, type Puzzle, type Question } from "./questions";
import { findTrigger, matches, measure, wouldMatch, type Condition, type Trigger } from "./triggers";
import { writeLesson } from "./wording";

/** Where a lesson stands. */
export type Stage =
  /** Seen in one session. Kept, never spoken. */
  | "tentative"
  /** Seen in two or more sessions and it can say when it applies. Speaks up. */
  | "confirmed"
  /** Was confirmed, then proved wrong too often. Silent until proved right. */
  | "quiet";

/** What went wrong, what to do instead, and when that applies. */
export interface Lesson {
  id: string;
  stage: Stage;
  /** The one project it belongs to, or null once a second project hit it. */
  project: string | null;
  /** The error in general form, most common wording first. */
  causes: string[];
  subject: string | null;
  trigger: Trigger | null;
  fix: Fix;
  /** The reason an agent gave when it was asked. Null when the brain worked it out alone. */
  why: string | null;
  text: string;
  /** Tool call ids of the failures it was learned from. */
  evidence: string[];
  sessions: number;
  /** How its warnings turned out. */
  right: number;
  wrong: number;
}

/** A lesson that applies to an action about to run. */
export interface Warning {
  lessonId: string;
  text: string;
  /** How likely the action is to fail this way. */
  confidence: number;
}

/** What came of an agent's answer. */
export interface Reply {
  accepted: boolean;
  /** Why not, in words for the agent. */
  reason?: string;
  /** Whether a better answer to the same question is welcome. */
  again?: boolean;
  lessonId?: string;
}

/** What the core made of one finished action. */
export interface Observation {
  verdict: Verdict;
  /** Reported as fine, but it showed an error the brain has seen fail before. */
  hidden: boolean;
  /** 0 fully expected, 1 nobody saw it coming. */
  surprise: number;
  /** Lessons whose cause this action's output showed. */
  causedBy: string[];
  /** Lessons it created or changed. */
  learned: string[];
  /** It looks like a failure from another session. Different mistakes can look the same. */
  repeat: boolean;
}

interface Cause {
  id: number;
  forms: Map<string, number>;
  tokens: Set<string>;
  subject: string | null;
  /** Programs that ran in its reported failures. */
  programs: Map<string, number>;
  failures: number;
  advice: Map<string, number>;
  /** The program that put its name in front of the complaint, or "shell". */
  named: string | null;
  /** The different things it was about, up to a point. */
  about: Set<string>;
  /** Conversations it hit, and how often. */
  threads: Set<string>;
  hits: number;
  /** The same complaint about one particular thing ("No module named PIL"). */
  special: Set<number>;
  /** This cause and others that turned out to be the same mistake in other words. */
  members: number[];
  /** The cause it was joined to, or itself. */
  joined: number;
  /** What agents said about it when asked. */
  told: (Told & { id: string })[];
}

/** What a lesson's warnings taught it. Outlives rewording of the lesson. */
interface RuleState {
  right: number;
  wrong: number;
  /** Wrong warnings since the last right one. */
  missed: number;
  confirmed: boolean;
}

interface Rule {
  lesson: Lesson;
  cause: number;
  state: RuleState;
}

interface Hit {
  rule: Rule;
  confidence: number;
}

/** An action that has not run yet. */
export type Planned = Pick<AgentAction, "id" | "tool" | "command" | "folder" | "filePath" | "session" | "thread" | "project" | "startedAt">;

/** An agent's answer in a form that outlives the question: enough to learn it again. */
export interface KeptAnswer {
  /** The tool call that failed and the line that said so. */
  action: string;
  error: string;
  explanation: Explanation;
  /** The brain's own idea of when it happens, as fact names, in case the agent only confirmed it. */
  guess: { run: string; present: string[]; absent: string[] } | null;
}

export interface LearnerOptions {
  /** A lesson speaks when at least this share of matching actions failed. */
  speakAt?: number;
  /** Warnings shown before one action. */
  maxWarnings?: number;
  /** How long one conversation is trusted to remember a warning. */
  remindAfterMinutes?: number;
}

const VIEWERS = new Set("cat head tail grep egrep rg sed awk less more jq echo printf wc sort uniq cut tr find ls cd".split(" "));
const MAX_TRIGGERS = 5;
/** Wrong this often in a row, a lesson goes quiet until it is proved right. */
const MAX_MISSED = 3;
/** A program that fails at least this often is worth a warning by its name alone. */
const HOPELESS = 0.75;

/**
 * The brain's learning core: watches what agents do and turns failures nobody
 * reported into lessons.
 *
 * It holds no agent-specific code and does no input or output. A sense hands it
 * finished actions; anything that wants advice asks before an action runs.
 */
export class Learner {
  readonly experience = new Experience();
  private readonly places = new Places();
  private readonly questions = new Questions(this.experience);
  private readonly causes: Cause[] = [];
  private readonly bySpecific = new Map<string, number>();
  private readonly byForm = new Map<string, number>();
  private readonly rules = new Map<string, Rule>();
  private readonly states = new Map<string, RuleState>();
  private readonly byRun = new Map<string, Rule[]>();
  private readonly spoken = new Map<string, string[]>();
  /** Places each action looked for in vain. */
  private readonly missedBy = new Map<string, string[]>();
  /** What each conversation has been told already: cause and when. */
  private readonly told = new Map<string, Map<number | string, number>>();
  private readonly speakAt: number;
  private readonly maxWarnings: number;
  private readonly remindAfterMs: number;

  constructor(options: LearnerOptions = {}) {
    this.speakAt = options.speakAt ?? 0.5;
    this.maxWarnings = options.maxWarnings ?? 2;
    this.remindAfterMs = (options.remindAfterMinutes ?? 60) * 60_000;
  }

  /** All lessons, strongest first. Two wordings of one mistake show once. */
  lessons(): Lesson[] {
    const out: Lesson[] = [];
    const order = [...this.rules.values()].map((r) => r.lesson).sort((a, b) => rank(b) - rank(a));
    for (const l of order) if (l.stage !== "confirmed" || !out.some((o) => o.stage === "confirmed" && sameFailures(o, l))) out.push(l);
    return [...out, ...this.places.all().map(asLesson).sort((a, b) => rank(b) - rank(a))];
  }

  lesson(id: string): Lesson | undefined {
    const place = this.places.get(id);
    return place ? asLesson(place) : this.rules.get(id)?.lesson;
  }

  /** What past sessions have to say about an action that is about to run. */
  advise(action: Planned): Warning[] {
    const { shown, said, missing } = this.match(action);
    if (shown.length || missing.length) {
      const thread = action.thread ?? action.session;
      this.spoken.set(action.id, [...shown.map((h) => h.rule.lesson.id), ...missing.map((p) => p.id)]);
      const told = this.told.get(thread) ?? this.told.set(thread, new Map()).get(thread)!;
      for (const c of [...said, ...missing.map((p) => p.id)]) told.set(c, action.startedAt);
    }
    return asWarnings(shown, missing);
  }

  /** The same, for somebody who only asks. It is not remembered as said, nor judged by what happens next. */
  check(action: Planned): Warning[] {
    const { shown, missing } = this.match(action);
    return asWarnings(shown, missing);
  }

  private match(action: Planned): { shown: Hit[]; said: number[]; missing: Place[] } {
    const { steps, described } = describeAction(action);
    const thread = action.thread ?? action.session;
    const hits: Hit[] = [];
    const seen = new Set<Rule>();
    for (const step of described) {
      for (const run of step.runs) {
        for (const rule of this.byRun.get(run) ?? []) {
          if (seen.has(rule) || !rule.lesson.trigger || !wouldMatch(this.experience, step, rule.lesson.trigger)) continue;
          if (!this.speaks(rule, action.project, thread, action.startedAt)) continue;
          seen.add(rule);
          hits.push({ rule, confidence: rule.lesson.trigger.precision });
        }
      }
    }
    hits.sort((a, b) => rank(b.rule.lesson) - rank(a.rule.lesson));
    const shown: Hit[] = [];
    const said: number[] = [];
    for (const h of hits) {
      const repeats = shown.some((s) => sameFailures(s.rule.lesson, h.rule.lesson));
      if (!repeats && shown.length < this.maxWarnings) shown.push(h);
      if (repeats || shown.includes(h)) said.push(h.rule.cause);
    }
    const missing = this.places
      .missing(looksOf(action, steps), action.project, action.startedAt)
      .filter((p) => !this.wasTold(thread, p.id, action.startedAt))
      .slice(0, this.maxWarnings - shown.length);
    return { shown, said, missing };
  }

  /** Whether the agent has this in its conversation now, until that grows long. */
  private wasTold(thread: string, what: number | string, now: number): boolean {
    const at = this.told.get(thread)?.get(what);
    return at !== undefined && now - at < this.remindAfterMs;
  }

  private speaks(rule: Rule, project: string, thread: string, now: number): boolean {
    const { lesson } = rule;
    if (lesson.stage !== "confirmed" || !lesson.trigger) return false;
    if (lesson.project !== null && lesson.project !== project) return false;
    if (this.wasTold(thread, rule.cause, now)) return false;
    // True elsewhere, but experience in this project says otherwise.
    const here = lesson.trigger.byProject.get(project);
    if (here && here.wrong >= 1.5 && here.right < here.wrong) return false;
    // Once this kind of step has worked for an agent, it knows how.
    return !this.workedFor(thread, lesson.trigger);
  }

  private workedFor(thread: string, trigger: Trigger): boolean {
    return this.experience.workedIn(thread, trigger.run).some((s) => !this.experience.isMuted(s) && matches(this.experience, s, trigger));
  }

  /** Whether an action threw away the errors of every step a lesson is about. */
  private isUnknown(action: number, trigger: Condition): boolean {
    const { firstStep, lastStep } = this.experience.actions[action];
    let some = false;
    for (let s = firstStep; s < lastStep; s++) {
      if (!matches(this.experience, s, trigger)) continue;
      if (!this.experience.isMuted(s)) return false;
      some = true;
    }
    return some;
  }

  private triggerMatches(action: number, trigger: Condition): boolean {
    const { firstStep, lastStep } = this.experience.actions[action];
    for (let s = firstStep; s < lastStep; s++) if (matches(this.experience, s, trigger)) return true;
    return false;
  }

  /** Learn from a finished action. */
  observe(action: AgentAction): Observation {
    const { steps, described } = describeAction(action);
    const programs = new Set(steps.map((s) => s.program));
    const lines = action.report === "blocked" || action.report === "declined" ? [] : errorLines(action.output, action.command ?? "", programs, action.report === "failed" && action.command === undefined);
    const verdict = judge(action, steps, lines);
    const surprise = this.experience.surprise(described, verdict);

    const causes = new Set<number>();
    const printed = new Map<number, string>();
    if (verdict === "mistake" || verdict === "unsure") {
      for (const l of lines) if (l.kind === "tool") for (const c of this.causesOf(l).map((id) => this.causes[id].joined)) {
        causes.add(c);
        if (!printed.has(c)) printed.set(c, l.text);
        const advice = this.causes[c].advice;
        if (l.advice) advice.set(l.advice, (advice.get(l.advice) ?? 0) + 1);
      }
      const names = programs.size ? programs : new Set([action.tool]);
      if (verdict === "mistake") {
        for (const c of causes) {
          const cause = this.causes[c];
          cause.failures++;
          for (const p of names) cause.programs.set(p, (cause.programs.get(p) ?? 0) + 1);
        }
      } else {
        for (const c of [...causes]) if (!this.couldBeFrom(this.causes[c], names)) causes.delete(c);
      }
    }
    const repeat = verdict === "mistake" && this.isRepeat(causes, action.session);
    const index = this.experience.add(
      { id: action.id, session: action.session, thread: action.thread ?? action.session, project: action.project, at: action.endedAt, verdict, causes: [...causes] },
      described,
    );

    const spoken = this.spoken.get(action.id) ?? [];
    this.settleWarnings(action, causes, index);
    const missed = this.places.observe(action, steps, action.thread ?? action.session);
    if (missed.length) this.missedBy.set(action.id, missed.map((p) => p.id));
    for (const p of missed) if (spoken.includes(p.id)) p.right++;
    const learned = missed.filter(isKnown).map((p) => p.id);
    for (const c of causes) {
      // Learning about one cause can join another one to it.
      if (this.causes[c].joined === c && this.causes[c].failures > 0 && this.saysMore(c, index)) learned.push(...this.learn(c, action.endedAt));
    }
    if (verdict === "mistake" && printed.size) {
      this.questions.wonder({ action: index, causes: [...printed].map(([cause, error]) => ({ cause, error: error.slice(0, 240) })), command: flat(action.command ?? action.tool).slice(0, 300), at: action.endedAt });
    }
    return { verdict, hidden: verdict === "unsure" && [...causes].some((c) => this.causes[c].failures > 0), surprise, causedBy: [...this.lessonsFor(this.experience.actions[index].causes), ...missed.map((p) => p.id)], learned, repeat: repeat || missed.some((p) => p.misses[0].session !== action.session) };
  }

  /** Whether another session failed this way before. "Not found: X" repeats only when it was X again. */
  private isRepeat(causes: Set<number>, session: string): boolean {
    for (const id of causes) {
      const cause = this.causes[id];
      if (cause.subject === null && [...cause.special].some((c) => causes.has(this.causes[c].joined))) continue;
      if (this.failuresOf(cause).some((a) => this.experience.actions[a].session !== session)) return true;
    }
    return false;
  }

  /**
   * What to ask the agent in this conversation, if anything. Only about its own
   * failure, only when others had it too, and only while the brain cannot
   * explain it.
   */
  ask(thread: string, now: number): Question | null {
    const q = this.questions.next(thread, now, (p) => this.worthAsking(p));
    if (!q) return null;
    const cause = this.causes[this.causes[q.cause].joined];
    const seen = this.failuresOf(cause);
    const guess = [...this.rules.values()].find((r) => r.cause === cause.id && r.lesson.stage === "confirmed" && this.triggerMatches(q.action, r.lesson.trigger!));
    if (guess) q.guess = { run: guess.lesson.trigger!.run, present: guess.lesson.trigger!.present, absent: guess.lesson.trigger!.absent };
    const explained = [...this.rules.values()].filter((r) => r.cause === cause.id && r !== guess && r.lesson.why !== null && r.lesson.stage === "confirmed" && [null, this.experience.actions[q.action].project].includes(r.lesson.project)).map((r) => r.lesson.text);
    return { id: q.id, thread, action: this.experience.actions[q.action].id, error: q.error, cause: cause.id, text: sayQuestion(q, { times: seen.length, sessions: this.sessionsOf(seen) }, guess?.lesson.text ?? null, explained) };
  }

  /** Which cause of a failure to ask about and how many sessions it has cost, if anything is unclear. */
  private worthAsking(p: Puzzle): { cause: number; sessions: number } | null {
    const own = new Set(p.causes.map((c) => this.causes[c.cause].joined));
    for (const r of this.rules.values()) {
      const { stage, trigger, fix, why } = r.lesson;
      if (own.has(r.cause) && stage === "confirmed" && trigger && (why !== null || isSolved(fix)) && this.triggerMatches(p.action, trigger)) return null;
    }
    let best: { cause: number; sessions: number; order: number } | null = null;
    for (const id of own) {
      const cause = this.causes[id];
      const sessions = this.sessionsOf(this.failuresOf(cause));
      // "Not found: X" is about X. With another X each time there is less in common.
      const isGeneral = cause.subject === null && [...cause.special].some((c) => own.has(this.causes[c].joined));
      if (sessions < (isGeneral ? 3 : 2)) continue;
      const order = isGeneral ? 0 : sessions;
      if (!best || order > best.order) best = { cause: id, sessions, order };
    }
    return best;
  }

  /**
   * Take an agent's answer. It becomes a lesson only when its condition fits
   * the failure and not what usually works; the fix stays "advice" until a
   * session shows it working.
   */
  explain(questionId: string, e: Explanation, now: number): Reply {
    const q = this.questions.get(questionId);
    if (!q) return { accepted: false, reason: "That question is closed." };
    const cause = this.causes[this.causes[q.cause].joined];
    const all = this.failuresOf(cause);
    if (e.oneOff) {
      this.questions.close(q, this.sessionsOf(all), true);
      return { accepted: true };
    }
    const misfit = (reason: string): Reply => {
      const again = ++q.misfits < 2;
      if (!again) this.questions.close(q, this.sessionsOf(all), true);
      return { accepted: false, reason, again };
    };
    const [why, fix, example] = [clean(e.why), clean(e.fix), clean(e.example)];
    if (!why && !fix) return misfit("Say why it goes wrong or what to do instead.");
    const condition = !e.command && q.guess ? q.guess : conditionOf(this.experience, q.action, e);
    if (typeof condition === "string") return misfit(condition);
    const { project } = this.experience.actions[q.action];
    const told = { ...condition, id: `a${q.id.slice(1)}`, project, why, fix, example, remedy: remedyOf(this.experience, condition, example) };
    const { trigger } = this.scope(told, all, now);
    if (trigger.precision < this.speakAt) {
      return misfit(`That also fits what ${trigger.wrong} other${trigger.wrong === 1 ? " agent" : " agents"} ran without this error. Add what is different about the one that failed.`);
    }
    this.questions.close(q, this.sessionsOf(all), false);
    cause.told.push(told);
    this.learn(cause.id, now);
    return { accepted: true, lessonId: told.id };
  }

  /** What to keep of an answer to a question that is still open. */
  keep(questionId: string, explanation: Explanation): KeptAnswer | null {
    const q = this.questions.get(questionId);
    if (!q) return null;
    const name = (f: number) => this.experience.factName(f);
    const guess = q.guess && { run: name(q.guess.run), present: q.guess.present.map(name), absent: q.guess.absent.map(name) };
    return { action: this.experience.actions[q.action].id, error: q.error, explanation, guess };
  }

  /** Learn a kept answer again. False when the failure it is about is no longer known. */
  relearn(kept: KeptAnswer, now: number): boolean {
    const action = this.experience.actions.findIndex((a) => a.id === kept.action);
    if (action < 0) return false;
    const { causes } = this.experience.actions[action];
    // The most specific cause that printed this line, like when it was asked.
    const own = causes.map((c) => this.causes[this.causes[c].joined]);
    const cause = own.find((c) => c.subject !== null && kept.error.includes(c.subject)) ?? own[0];
    if (!cause) return false;
    const fact = (n: string) => this.experience.intern(n);
    const guess = kept.guess && { run: fact(kept.guess.run), present: kept.guess.present.map(fact), absent: kept.guess.absent.map(fact) };
    const q = this.questions.reopen({ action, causes: [{ cause: cause.id, error: kept.error }], command: "", at: now }, cause.id, kept.error, guess, now);
    return this.explain(q.id, kept.explanation, now).accepted;
  }

  private failuresOf(cause: Cause): number[] {
    return [...new Set(cause.members.flatMap((m) => this.experience.withCause(m)))].sort((a, b) => a - b);
  }

  private sessionsOf(actions: number[]): number {
    return new Set(actions.map((a) => this.experience.actions[a].session)).size;
  }

  /** Which failures an explanation covers, in which project it holds, and how well. */
  private scope(told: Told, failures: number[], now: number): { covered: number[]; project: string | null; trigger: Trigger } {
    const exp = this.experience;
    const fits = failures.filter((a) => this.triggerMatches(a, told));
    const from = new Set(fits.map((a) => exp.actions[a].project));
    const project = from.size === 1 ? [...from][0] : isPrivate(exp, told) ? told.project : null;
    const inScope = (a: number) => project === null || exp.actions[a].project === project;
    const covered = fits.filter(inScope);
    return { covered, project, trigger: measure(exp, told, covered, { inScope, now }) };
  }

  /**
   * Whether one more failure can change a lesson. An agent that fails the same
   * way for the tenth time tells nothing new; another agent does.
   */
  private saysMore(causeId: number, action: number): boolean {
    const cause = this.causes[causeId];
    const { thread } = this.experience.actions[action];
    const isNew = !cause.threads.has(thread);
    cause.threads.add(thread);
    cause.hits++;
    return isNew || cause.hits <= 8 || cause.hits % 25 === 0;
  }

  /** Lessons about any of these causes. */
  private lessonsFor(causes: number[]): string[] {
    const set = new Set(causes.map((c) => this.causes[c].joined));
    return [...this.rules.values()].filter((r) => set.has(r.cause)).map((r) => r.lesson.id);
  }

  /**
   * A success that shows a known error is a hidden failure, unless the command
   * only printed a file or log that contains it.
   */
  private couldBeFrom(cause: Cause, programs: Set<string>): boolean {
    if (cause.failures === 0) return ![...programs].every((p) => VIEWERS.has(p));
    return [...programs].some((p) => !VIEWERS.has(p) && (cause.programs.get(p) ?? 0) >= cause.failures * 0.4);
  }

  /** The general cause of a line and, when it names something, the specific one. */
  private causesOf(line: ErrorLine): number[] {
    const out = [this.generalCause(line)];
    const { about } = this.causes[out[0]];
    if (line.subject && about.size < 50) about.add(line.subject);
    if (line.subject && /^[^\s/]{2,}$/.test(line.subject)) {
      const key = `${line.cause}\u0000${line.subject}`;
      let id = this.bySpecific.get(key);
      if (id === undefined) {
        id = this.newCause(line, line.subject);
        this.bySpecific.set(key, id);
      } else this.count(id, line.cause);
      this.causes[out[0]].special.add(id);
      out.push(id);
    }
    return out;
  }

  private generalCause(line: ErrorLine): number {
    const known = this.byForm.get(line.cause);
    if (known !== undefined) {
      this.count(known, line.cause);
      return known;
    }
    // The same complaint in slightly different words is the same cause.
    const tokens = causeTokens(line.cause);
    let best = -1;
    let bestScore = 0.75;
    for (const c of this.causes) {
      if (c.subject !== null) continue;
      const score = similarity(tokens, c.tokens);
      if (score > bestScore) (best = c.id), (bestScore = score);
    }
    const id = best >= 0 ? best : this.newCause(line, null);
    this.byForm.set(line.cause, id);
    if (best >= 0) this.count(id, line.cause);
    return id;
  }

  private newCause(line: ErrorLine, subject: string | null): number {
    const id = this.causes.length;
    this.causes.push({
      id,
      forms: new Map([[line.cause, 1]]),
      tokens: causeTokens(line.cause),
      subject,
      programs: new Map(),
      failures: 0,
      advice: new Map(),
      named: line.program,
      about: new Set(),
      threads: new Set(),
      hits: 0,
      special: new Set(),
      members: [id],
      joined: id,
      told: [],
    });
    return id;
  }

  private count(id: number, form: string): void {
    const f = this.causes[this.causes[id].joined].forms;
    f.set(form, (f.get(form) ?? 0) + 1);
  }

  /** Warnings meet reality: being wrong weakens a lesson, being right restores it. */
  private settleWarnings(action: AgentAction, causes: Set<number>, index: number): void {
    const spoken = new Set(this.spoken.get(action.id));
    this.spoken.delete(action.id);
    for (const id of spoken) {
      const rule = this.rules.get(id);
      if (!rule) continue;
      const { state } = rule;
      if (causes.has(rule.cause)) {
        rule.lesson.right = ++state.right;
        state.missed = 0;
      } else if (rule.lesson.trigger && this.isUnknown(index, rule.lesson.trigger)) {
        continue;
      } else {
        rule.lesson.wrong = ++state.wrong;
        state.missed++;
        this.learn(rule.cause, action.endedAt);
      }
    }
    // A quiet lesson that would have been right gets one more chance.
    for (const rule of this.rules.values()) {
      if (rule.state.missed >= MAX_MISSED && !spoken.has(rule.lesson.id) && causes.has(rule.cause) && rule.lesson.trigger && this.triggerMatches(index, rule.lesson.trigger)) rule.state.missed = MAX_MISSED - 1;
    }
  }

  /** Rebuild the lessons about one cause from everything seen so far. */
  private learn(causeId: number, now: number): string[] {
    const cause = this.causes[causeId];
    const exp = this.experience;
    const same = new Set(cause.members);
    const all = this.failuresOf(cause);
    const sessions = new Set(all.map((a) => exp.actions[a].session));
    const projects = new Set(all.map((a) => exp.actions[a].project));
    const project = projects.size === 1 ? [...projects][0] : null;
    const advice = mostCommon(cause.advice, 2);
    const base = {
      project,
      causes: [...cause.forms.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 4),
      subject: cause.subject,
      why: null,
    };
    const isMissing = /command not found: <word>/.test(base.causes[0]);
    const rejected = /\b(?:unknown|unrecognized|invalid|illegal|unsupported|unexpected)\b/i.test(base.causes[0]) ? cause.subject : null;
    const changed: string[] = [];
    const had = new Set([...this.rules.values()].filter((r) => r.cause === causeId && r.lesson.why === null).map((r) => r.lesson.id));
    const seed = `c${causeId}`;
    const noteOnly = () => {
      for (const id of had) if (id !== seed) this.drop(id);
      this.put(seed, causeId, { ...base, stage: "tentative", trigger: null, fix: UNKNOWN_FIX, evidence: all, sessions: sessions.size });
      return [seed];
    };
    if (sessions.size < 2) return noteOnly();
    // What agents explained comes first; the brain looks for a pattern in the rest.
    let left = all;
    for (const t of cause.members.flatMap((m) => this.causes[m].told)) {
      const { covered, project: home, trigger } = this.scope(t, all, now);
      const known = this.states.get(t.id);
      const seen = this.sessionsOf(covered);
      const speaks = seen >= 2 && trigger.precision >= this.speakAt && (known?.missed ?? 0) < MAX_MISSED;
      const proof = proofOf(exp, t, covered, same);
      const refuted = !t.fix || (proof.failed >= 2 && proof.failed >= proof.worked);
      this.put(t.id, causeId, {
        ...base,
        project: home,
        why: t.why,
        stage: speaks ? "confirmed" : known?.confirmed ? "quiet" : "tentative",
        trigger,
        fix: refuted ? UNKNOWN_FIX : { kind: "told", facts: [t.fix, t.example], sessions: proof.worked },
        evidence: covered,
        sessions: seen,
      });
      if (!speaks) continue;
      changed.push(t.id);
      const gone = new Set(covered);
      left = left.filter((a) => !gone.has(a));
    }
    const explained = changed.length;
    if (explained && this.sessionsOf(left) < 3) {
      for (const id of had) this.drop(id);
      return changed;
    }
    const about = new Set([...cause.about].map((s) => s.replace(/^.*\//, "")));
    // "X was not there", about many an X, needs to say when before it says anything.
    const varied = cause.subject === null && about.size >= 2 && isNotThere(base.causes[0]);
    // "X was not there", with another X each time, is no pattern. Each X has its own lesson.
    if (cause.subject === null && isNotThere(base.causes[0]) && !base.causes[0].includes("<words>") && cause.about.size >= 3 && cause.about.size >= Math.min(all.length, 50) * 0.3) return noteOnly();
    // Mostly about one particular thing: that lesson says it better.
    if ([...cause.special].some((c) => exp.withCause(c).length >= all.length * (varied ? 0.5 : 0.8))) {
      for (const id of had) this.drop(id);
      return changed;
    }
    const skip = new Set<string>();
    const subjects = new Set(cause.subject ? [cause.subject] : about.size === 1 ? about : []);
    const verb = /(?:failed|unable) to (\w+)|(?:could not|cannot|can't) (\w+)/i.exec([...cause.forms.keys()][0])?.slice(1).find(Boolean) ?? null;
    for (let n = 0; n < MAX_TRIGGERS; n++) {
      const trigger = findTrigger(exp, {
        failures: left,
        inScope: (a) => project === null || exp.actions[a].project === project,
        now,
        subjects,
        // What is left over after the main pattern needs more to go on.
        minSessions: n + explained === 0 ? 2 : 3,
        namedProgram: cause.named === "shell" ? null : cause.named,
        beforeStart: cause.named === "shell",
        verb,
        aboutOptions: /\b(?:option|argument|usage|flag)/i.test(base.causes[0]),
        skip,
      });
      if (!trigger) {
        if (!changed.length) return noteOnly();
        break;
      }
      const program = exp.factName(trigger.run).slice(4).split(" ")[0];
      let id = `${seed}:${program}`;
      for (let k = 2; changed.includes(id); k++) id = `${seed}:${program}.${k}`;
      const covered = left.filter((a) => this.triggerMatches(a, trigger));
      const known = this.states.get(id);
      const before = known?.confirmed;
      const vague = varied && !trigger.present.length && !trigger.absent.length;
      const fix = findFix(exp, covered, trigger, same, advice, { rejected, isMissing });
      // "ssh fails" helps nobody: no moment, no way out. That is a question, not a lesson,
      // unless it hardly ever works: then not trying it is the way out.
      const hopeless = trigger.precision >= HOPELESS && trigger.sessions >= 3;
      const empty = !hopeless && fix.kind === "unknown" && !isMissing && exp.factName(trigger.run) === `run:${program}` && !trigger.present.length && !trigger.absent.length;
      const speaks = !vague && !empty && trigger.precision >= this.speakAt && (known?.missed ?? 0) < MAX_MISSED;
      if (!speaks) skip.add(program);
      // A leftover without a clear pattern is not worth a lesson of its own.
      if (!speaks && !before && changed.length) continue;
      // The same error elsewhere does not make this condition true elsewhere.
      const from = new Set(covered.map((a) => exp.actions[a].project));
      this.put(id, causeId, {
        ...base,
        project: from.size === 1 ? [...from][0] : null,
        stage: speaks ? "confirmed" : before ? "quiet" : "tentative",
        trigger,
        fix: speaks || before ? fix : UNKNOWN_FIX,
        evidence: covered,
        sessions: trigger.sessions,
      });
      changed.push(id);
      const gone = new Set(covered);
      left = left.filter((a) => !gone.has(a));
    }
    for (const id of had) if (!changed.includes(id)) this.drop(id);
    const twin = this.twinOf(causeId);
    return twin === null ? changed : this.join(Math.min(causeId, twin), Math.max(causeId, twin), now);
  }

  /** Another cause that strikes under exactly the same condition. */
  private twinOf(causeId: number): number | null {
    const own = [...this.rules.values()].filter((r) => r.cause === causeId && r.lesson.why === null);
    const mine = new Set(own.map((r) => this.condition(r)).filter((c) => c !== null));
    if (!mine.size || this.causes[causeId].subject !== null) return null;
    for (const r of this.rules.values()) {
      if (r.cause === causeId || r.lesson.why !== null || this.causes[r.cause].subject !== null || this.causes[r.cause].named !== this.causes[causeId].named) continue;
      const theirs = this.condition(r);
      if (theirs !== null && mine.has(theirs)) return r.cause;
    }
    return null;
  }

  /** What sets a lesson off, apart from where: program and telling facts. */
  private condition(rule: Rule): string | null {
    const t = rule.lesson.trigger;
    const telling = (t?.present ?? []).map((f) => this.experience.factName(f)).filter((n) => !n.startsWith("in:"));
    return telling.length ? `${this.experience.factName(t!.run).split(" ")[0]} ${telling.sort().join(" ")}` : null;
  }

  /** Two wordings of one mistake become one cause, with all the evidence. */
  private join(into: number, from: number, now: number): string[] {
    const a = this.causes[into];
    const b = this.causes[from];
    for (const m of b.members) this.causes[m].joined = into;
    a.members.push(...b.members);
    a.failures += b.failures;
    for (const key of ["forms", "programs", "advice"] as const) for (const [k, n] of b[key]) a[key].set(k, (a[key].get(k) ?? 0) + n);
    for (const r of [...this.rules.values()]) if (r.cause === from) this.drop(r.lesson.id);
    return this.learn(into, now);
  }

  private put(id: string, cause: number, l: Omit<Lesson, "id" | "text" | "evidence" | "right" | "wrong"> & { evidence: number[] }): void {
    const state = this.states.get(id) ?? this.states.set(id, { right: 0, wrong: 0, missed: 0, confirmed: false }).get(id)!;
    if (l.stage === "confirmed") state.confirmed = true;
    this.unindex(id);
    const lesson: Lesson = {
      ...l,
      id,
      evidence: l.evidence.map((a) => this.experience.actions[a].id),
      text: "",
      right: state.right,
      wrong: state.wrong,
    };
    lesson.text = writeLesson(lesson, this.experience);
    const rule: Rule = { lesson, cause, state };
    this.rules.set(id, rule);
    if (lesson.trigger && lesson.stage === "confirmed") {
      const run = this.experience.factName(lesson.trigger.run);
      (this.byRun.get(run) ?? this.byRun.set(run, []).get(run)!).push(rule);
    }
  }

  private drop(id: string): void {
    this.unindex(id);
    this.rules.delete(id);
  }

  private unindex(id: string): void {
    const old = this.rules.get(id);
    if (!old?.lesson.trigger) return;
    const run = this.experience.factName(old.lesson.trigger.run);
    const list = this.byRun.get(run);
    if (list) this.byRun.set(run, list.filter((r) => r !== old));
  }

  /** Whether an action's output showed the cause a lesson is about. */
  showsCause(actionId: string, lessonId: string): boolean {
    if (this.missedBy.get(actionId)?.includes(lessonId)) return true;
    const rule = this.rules.get(lessonId);
    const a = this.experience.actions.find((x) => x.id === actionId);
    return Boolean(rule && a?.causes.some((c) => this.causes[c].joined === rule.cause));
  }
}

const asWarnings = (shown: Hit[], missing: Place[]): Warning[] => [
  ...shown.map((h) => ({ lessonId: h.rule.lesson.id, text: h.rule.lesson.text, confidence: h.confidence })),
  ...missing.map((p) => ({ lessonId: p.id, text: sayPlace(p), confidence: placeBelief(p) })),
];

const placeBelief = (p: Place) => (p.misses.length + 1) / (p.misses.length + 2);

/** Something that is not where agents look for it, told like any other lesson. */
function asLesson(p: Place): Lesson {
  const projects = new Set(p.misses.map((m) => m.project));
  const found = bestFind(p);
  return {
    id: p.id,
    stage: isKnown(p) ? "confirmed" : "tentative",
    project: projects.size === 1 ? [...projects][0] : null,
    causes: ["it is not there"],
    subject: p.path,
    trigger: null,
    why: null,
    fix: found ? { kind: "instead", facts: [found[0]], sessions: found[1].size } : UNKNOWN_FIX,
    text: sayPlace(p),
    evidence: p.misses.map((m) => m.action),
    sessions: new Set(p.misses.map((m) => m.session)).size,
    right: p.right,
    wrong: 0,
  };
}

/** Agents changed exactly this after failing, and it worked. What they merely ran in between proves little. */
const isSolved = (fix: Fix) => (fix.kind === "with" || fix.kind === "without") && fix.sessions >= 3;

function rank(l: Lesson): number {
  // What somebody who was there explained goes before what counting suggests.
  return (l.stage === "confirmed" ? 1000 : 0) + (l.why !== null ? 500 : 0) + l.sessions + (l.trigger?.precision ?? 0) + (l.subject ? 0.1 : 0);
}

/** Two lessons learned from mostly the same failures are one lesson. */
function sameFailures(a: Lesson, b: Lesson): boolean {
  const small = a.evidence.length < b.evidence.length ? a : b;
  const large = new Set((small === a ? b : a).evidence);
  return small.evidence.filter((id) => large.has(id)).length >= small.evidence.length * 0.6;
}

function causeTokens(cause: string): Set<string> {
  return new Set(cause.toLowerCase().match(/[a-z]{2,}/g) ?? []);
}

/** Word overlap; a short complaint inside a longer one counts as the same. */
function similarity(a: Set<string>, b: Set<string>): number {
  let both = 0;
  for (const t of a) if (b.has(t)) both++;
  const small = Math.min(a.size, b.size);
  const jaccard = both / (a.size + b.size - both || 1);
  return small >= 5 && both === small ? 0.95 : jaccard;
}

function mostCommon(counts: Map<string, number>, min: number): string | null {
  let best: string | null = null;
  let n = min - 1;
  for (const [k, v] of counts) if (v > n) (best = k), (n = v);
  return best;
}
