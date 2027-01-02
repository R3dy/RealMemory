import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { MemoryStore } from "../store";
import type { AgentAction } from "../learning/action";
import type { Explanation } from "../learning/explain";
import { Learner, type Lesson, type Stage } from "../learning/learner";
import { ClaudeCodeReader } from "../learning/readers/claude-code";
import { redactLog } from "../learning/redact";
import { settleKnowledge } from "../knowledge";
import { archiveMemory, readAnyMemory, recordEvent, restoreMemory, storeMemory } from "../lifecycle";
import type { AgentSession } from "./agent-tools";
import { Journal, type Entry, type LiveResult } from "./journal";
import { realmemoryHome } from "./paths";
import { getProject, normalizeGitRemote, readGitRemote } from "./projects";
import { claudeLogsDir, SessionLogs } from "./session-logs";

const EVERY_MS = 5_000;
/** Work at most this long before letting requests through. */
const SLICE_MS = 20;
const DAY = 86_400_000;
/** What agents did longer ago than this is dropped, with the evidence it held. */
const KEEP_DAYS = 90;
/** Two that did something within this time of each other are working side by side. */
const TOGETHER_MS = 5 * 60_000;
const ACTOR = "brain";
/** Our tools that leave evidence behind a rule. */
const WITNESSING = /^mcp__.*__(report|reinforce)$/;
/** How far a memory's time may lie outside the call that stored it, in the log's own clock. */
const SLACK_MS = 50;
/** The numbers at the end of a lesson change all the time. They are kept beside its text. */
const COUNTS = / (?:Seen|Looked for) \d+ times in \d+ sessions\.$/;

/** Where the brain stands, for the app. */
export type LearningState = "off" | "starting" | "watching";

/** One failure a lesson was learned from. */
export interface Evidence {
  at: string;
  project: string;
  command: string;
  error: string;
}

/** A lesson as the app shows it. */
export interface LearnedLesson {
  id: string;
  stage: Stage;
  text: string;
  /** Null when it holds everywhere. */
  project: { id: string | null; name: string } | null;
  times: number;
  sessions: number;
  right: number;
  wrong: number;
  /** An agent said why. */
  explained: boolean;
  memoryId: string | null;
  lastSeen: string | null;
  evidence: Evidence[];
}

/** What the brain has seen since it started to watch live. */
export interface LiveTotals {
  since: string | null;
  actions: number;
  mistakes: number;
  /**
   * Failures that look like one from another session. Too high: different
   * mistakes can have the same wording. Good for tests, not to show to people.
   */
  repeats: number;
  /** Those of `repeats` that a lesson had foreseen. No agent need have seen it. */
  caught: number;
  /** Times a lesson fit an action that then failed as it says, and times that action worked. */
  right: number;
  wrong: number;
  /** Warnings and answers that reached an agent. */
  told: number;
}

export interface LearningStatus {
  state: LearningState;
  progress: { step: string; done: number; of: number } | null;
  error: string | null;
  source: string;
  actionsKept: number;
  sessions: number;
  live: LiveTotals;
  questions: { asked: number; answered: number };
  calls: { all: number; placed: number };
  lessons: LearnedLesson[];
}

interface Link {
  memoryId: string;
  /** The words are an agent's own. The brain only stands behind them. */
  isReported: boolean;
  saved: string;
}

/** A memory that says a lesson, and the failures it came from. */
interface LessonMemory {
  memoryId: string;
  isReported: boolean;
  evidence: string[];
}

/** A failure, short enough to show. */
interface Trace {
  at: number;
  session: string;
  project: string;
  command: string;
  error: string;
}

export interface LearningOptions {
  logsDir?: string;
  journalDir?: string;
  now?: () => number;
}

/**
 * The synthetic brain at work in the service.
 *
 * It follows the session logs agents already leave behind, lets the learning
 * core expect, be surprised and learn, keeps confirmed lessons as ordinary
 * memories, and asks the agent that was there when it cannot explain a
 * failure. Everything is masked before it is kept, and nothing leaves this
 * machine. Agents need no plugin or hook for this.
 */
export class LearningService {
  private learner = new Learner();
  private reader = this.newReader();
  private logs: SessionLogs;
  private readonly journal: Journal;
  private readonly now: () => number;
  private state: LearningState = "off";
  private progress: LearningStatus["progress"] = null;
  private error: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** Counts starts and stops, so work from before a stop ends quietly. */
  private round = 0;
  private queue: Promise<unknown> = Promise.resolve();

  private liveSince: number | null = null;
  private readonly live = { actions: 0, mistakes: 0, repeats: 0, caught: 0, right: 0, wrong: 0, told: 0 };
  private readonly known = new Set<string>();
  private readonly sessions = new Set<string>();
  /** Project keys seen, each with a name for the app. */
  private readonly projects = new Map<string, string>();
  private readonly folders = new Map<string, string>();
  private readonly traces = new Map<string, Trace>();
  private readonly confirmedAt = new Map<string, number>();
  private readonly links = new Map<string, Link>();
  private readonly forgotten: Set<string>[] = [];
  private readonly reported: { evidence: string[]; memoryId: string }[] = [];
  private readonly questions = new Map<string, string>();
  /** The conversation behind each connection, and the calls its log has not shown yet. */
  private readonly connections = new Map<string, { conversation: string | null; waiting: string[] }>();
  /** When each conversation, and each subagent in it, last did something. */
  private readonly active = new Map<string, Map<string, number>>();
  /** Reports and confirmations in the logs, by the id of the call. */
  private readonly witnessed = new Map<string, Pick<AgentAction, "session" | "startedAt" | "endedAt">>();
  /** Calls by agents whose session it reads, and how many it could place in their conversation. */
  private readonly calls = { all: 0, placed: 0 };
  private answered = 0;

  constructor(
    private readonly root: MemoryStore,
    options: LearningOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.journal = new Journal(options.journalDir ?? join(realmemoryHome(), "experience"));
    this.logs = new SessionLogs(options.logsDir ?? claudeLogsDir());
  }

  private newReader(): ClaudeCodeReader {
    return new ClaudeCodeReader((folder) => folder);
  }

  // ------------------------------------------------------------- on and off

  /** Start to learn. Returns at once; status tells how far it is. */
  start(): void {
    if (this.state !== "off") return;
    const round = ++this.round;
    this.state = "starting";
    this.error = null;
    void this.inTurn(async () => {
      try {
        await this.wakeUp(round);
        if (round !== this.round) return;
        this.state = "watching";
        this.progress = null;
        this.timer = setInterval(() => void this.poll(), EVERY_MS);
        this.timer.unref();
      } catch (e) {
        if (round !== this.round) return;
        this.error = e instanceof Error ? e.message : String(e);
        this.state = "off";
        console.error(`[realmemory] learning stopped: ${this.error}`);
      }
    });
  }

  /** Stop reading. What it learned stays. */
  async stop(): Promise<void> {
    this.round++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.state = "off";
    this.progress = null;
    await this.queue;
    this.reset();
  }

  /** Delete everything the brain kept of what agents did. Its lessons stay as memories. */
  async erase(): Promise<void> {
    const wasOn = this.state !== "off";
    await this.stop();
    this.journal.erase();
    if (wasOn) {
      // Deleted is deleted: do not read the same logs again.
      const logs = new SessionLogs(this.logs.dir);
      for (const f of await logs.files()) logs.offsets[f.path] = f.size;
      this.journal.saveState({ offsets: logs.offsets, liveSince: this.now() });
      this.start();
    }
  }

  private reset(): void {
    this.learner = new Learner();
    this.reader = this.newReader();
    this.logs = new SessionLogs(this.logs.dir);
    Object.assign(this.live, { actions: 0, mistakes: 0, repeats: 0, caught: 0, right: 0, wrong: 0, told: 0 });
    for (const c of [this.known, this.sessions, this.projects, this.folders, this.traces, this.confirmedAt, this.links, this.questions, this.connections, this.active, this.witnessed]) c.clear();
    this.forgotten.length = 0;
    this.reported.length = 0;
    this.answered = 0;
    this.liveSince = null;
  }

  /** One thing at a time. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  // ---------------------------------------------------------------- waking up

  private async wakeUp(round: number): Promise<void> {
    this.journal.trim(this.now() - KEEP_DAYS * DAY);
    const breathe = pacer();
    const state = this.journal.state();
    this.liveSince = state.liveSince;
    const isFirst = state.liveSince === null;
    let done = 0;
    if (!isFirst) {
      this.progress = { step: "Remembering", done: 0, of: 0 };
      for await (const e of this.journal.entries()) {
        this.relive(e);
        this.progress.done = ++done;
        await breathe();
        if (round !== this.round) return;
      }
      this.logs = new SessionLogs(this.logs.dir, state.offsets);
    } else {
      // Started over halfway: begin again with a clean slate.
      this.journal.erase();
      await this.readHistory(round, breathe);
      if (round !== this.round) return;
    }
    this.findLinks();
    this.retire();
    await this.save();
    await this.placeEvidence();
    if (isFirst) {
      this.liveSince = this.now();
      this.journal.saveState({ offsets: this.logs.offsets, liveSince: this.liveSince });
    }
  }

  /** The first time, learn from the sessions already on this machine, in the order they happened. */
  private async readHistory(round: number, breathe: () => Promise<void>): Promise<void> {
    const actions: AgentAction[] = [];
    this.progress = { step: "Reading earlier sessions", done: 0, of: 0 };
    await this.logs.read(
      (line) => {
        for (const a of this.reader.push(line)) if (Number.isFinite(a.startedAt)) actions.push(a);
      },
      this.now() - KEEP_DAYS * DAY,
      (n, of) => (this.progress = { step: "Reading earlier sessions", done: n, of }),
    );
    const key = keysFor([...new Set(actions.map((a) => a.project))], (f) => this.keyOf(f));
    actions.sort((a, b) => a.endedAt - b.endedAt);
    this.progress = { step: "Learning from them", done: 0, of: actions.length };
    let batch: Entry[] = [];
    for (const a of actions) {
      if (round !== this.round) return;
      this.progress.done++;
      if (this.known.has(a.id)) continue;
      const action = { ...a, project: key.get(a.project)! };
      this.goThrough(action);
      batch.push({ t: "action", at: a.endedAt, action });
      if (batch.length >= 500) {
        this.journal.append(batch);
        batch = [];
      }
      await breathe();
    }
    this.journal.append(batch);
  }

  /** Go through something again that was already kept. */
  private relive(e: Entry): void {
    if (e.t === "action") {
      if (this.known.has(e.action.id)) return;
      this.goThrough(e.action);
      if (e.live) this.count(e.live);
    } else if (e.t === "answer") {
      if (this.learner.relearn(e.answer, e.at) && !e.answer.explanation.oneOff) this.noteConfirmed(e.at);
      this.answered++;
    } else if (e.t === "forget") this.forgotten.push(new Set(e.evidence));
    else this.reported.push(e);
  }

  // ------------------------------------------------------------------ living

  /** Expect, see what happened, learn. */
  private goThrough(a: AgentAction): { result: LiveResult; surprise: number; learned: string[] } {
    this.known.add(a.id);
    this.sessions.add(a.session);
    if (WITNESSING.test(a.tool)) this.witnessed.set(a.id, { session: a.session, startedAt: a.startedAt, endedAt: a.endedAt });
    if (!this.projects.has(a.project)) this.projects.set(a.project, nameOf(a.project));
    const ready = this.learner.advise(a).filter((w) => !this.isForgotten(w.lessonId) && (this.confirmedAt.get(w.lessonId) ?? Infinity) < a.startedAt);
    const seen = this.learner.observe(a);
    const right = ready.filter((w) => this.learner.showsCause(a.id, w.lessonId)).length;
    if (seen.verdict === "mistake" || seen.causedBy.length) {
      this.traces.set(a.id, { at: a.endedAt, session: a.session, project: a.project, command: oneLine(a.command ?? `${a.tool} ${a.filePath ?? ""}`, 240), error: firstError(a.output) });
    }
    if (seen.learned.length) this.noteConfirmed(a.endedAt, seen.learned);
    return {
      result: { mistake: seen.verdict === "mistake", repeat: seen.repeat, warned: ready.length, right, wrong: seen.verdict === "worked" ? ready.length - right : 0 },
      surprise: seen.surprise,
      learned: seen.learned,
    };
  }

  private noteConfirmed(at: number, ids = this.learner.lessons().map((l) => l.id)): void {
    for (const id of ids) if (this.learner.lesson(id)?.stage === "confirmed" && !this.confirmedAt.has(id)) this.confirmedAt.set(id, at);
  }

  private count(r: LiveResult): void {
    this.live.actions++;
    if (r.mistake) this.live.mistakes++;
    if (r.repeat) this.live.repeats++;
    if (r.repeat && r.right) this.live.caught++;
    this.live.right += r.right;
    this.live.wrong += r.wrong;
  }

  /** Look for new things in the logs. */
  poll(): Promise<void> {
    return this.inTurn(async () => {
      if (this.state !== "watching") return;
      try {
        await this.look();
        this.error = null;
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        console.error(`[realmemory] learning: ${this.error}`);
      }
    });
  }

  private async look(): Promise<void> {
    const found: AgentAction[] = [];
    const moved = await this.logs.read((line) => {
      for (const a of this.reader.push(line)) if (Number.isFinite(a.startedAt) && !this.known.has(a.id)) found.push(a);
    });
    const entries: Entry[] = [];
    const events: { kind: string; payload: Record<string, unknown>; emittedAt: string; sessionId?: string }[] = [];
    for (const a of found.sort((x, y) => x.endedAt - y.endedAt)) {
      const action = { ...a, project: this.keyOf(a.project) };
      const { result, surprise } = this.goThrough(action);
      this.count(result);
      this.noteActive(a);
      entries.push({ t: "action", at: a.endedAt, action, live: result });
      if (result.mistake) {
        const payload = { tool: programOf(action), willSucceed: true, actualSuccess: false, surprise, bin: surprise >= 0.7 ? "high" : surprise >= 0.4 ? "medium" : "low", repeat: result.repeat, foreseen: result.right > 0 };
        events.push({ kind: "predict.resolved", payload, emittedAt: new Date(a.endedAt).toISOString(), sessionId: a.session });
      }
    }
    this.journal.append(entries);
    if (moved) this.journal.saveState({ offsets: this.logs.offsets, liveSince: this.liveSince });
    await this.root.insertBrainEvents(events);
    if (found.length) await this.save();
    else this.letGo();
    if (found.some((a) => WITNESSING.test(a.tool))) await this.placeEvidence();
  }

  // ------------------------------------------------- whose word a memory is

  /**
   * Note with each report and confirmation which conversation it came from. An
   * agent that reconnects looks like another session to us, and two of those
   * must not pass for two witnesses. New ones are found by the id of the call.
   * Ones from before that was kept are placed by time, when exactly one
   * conversation was reporting at that moment.
   */
  private async placeEvidence(): Promise<void> {
    const db = this.root.connection();
    const rows = db
      .prepare(
        `SELECT 'memory' AS kind, id AS key, created_at AS at, json_extract(source, '$.call') AS call, json_extract(source, '$.conversation') AS conversation,
                CASE WHEN json_valid(metadata) THEN json_extract(metadata, '$.client') END AS client
           FROM memories WHERE CASE WHEN json_valid(source) THEN json_extract(source, '$.session') END IS NOT NULL
         UNION ALL
         SELECT 'event', seq, recorded_at, json_extract(detail, '$.call'), json_extract(detail, '$.conversation'), substr(actor, instr(actor, '@') + 1)
           FROM memory_events WHERE action = 'reinforce' AND json_extract(detail, '$.session') IS NOT NULL`,
      )
      .all() as { kind: "memory" | "event"; key: string | number; at: string; call: string | null; conversation: string | null; client: string | null }[];
    const write = {
      memory: db.prepare("UPDATE memories SET source = json_set(source, '$.conversation', ?) WHERE id = ?"),
      event: db.prepare("UPDATE memory_events SET detail = json_set(detail, '$.conversation', ?) WHERE seq = ?"),
    };
    let placed = 0;
    for (const r of rows) {
      const conversation = r.call ? this.witnessed.get(r.call)?.session : !r.conversation && /^claude/i.test(r.client ?? "") ? this.reportingAt(Date.parse(r.at)) : null;
      if (!conversation || conversation === r.conversation) continue;
      write[r.kind].run(conversation, r.key);
      placed++;
    }
    if (placed) await settleKnowledge(this.root);
  }

  /** The conversation that was reporting at this moment. Null when none was, or more than one. */
  private reportingAt(at: number): string | null {
    const then = new Set<string>();
    for (const w of this.witnessed.values()) if (w.startedAt - SLACK_MS <= at && at <= w.endedAt + SLACK_MS) then.add(w.session);
    return then.size === 1 ? [...then][0] : null;
  }

  /** Whether the log of this agent is read here, so what it reports can be placed in its conversation. */
  places(session: AgentSession): boolean {
    return this.state === "watching" && session.via === "local" && /^claude/i.test(session.client ?? "");
  }

  /** The conversation behind a connection, from its earlier calls: a log shows a call only when it is over. */
  async conversationOf(session: AgentSession): Promise<string | null> {
    if (!this.places(session)) return null;
    await this.poll();
    return this.behind(session.id).conversation;
  }

  // ---------------------------------------------------------------- projects

  /**
   * The project a folder belongs to: its git remote, so every checkout and
   * worktree is one project, else a folder this brain knows, else its own root.
   */
  private keyOf(folder: string): string {
    const known = this.folders.get(folder);
    if (known) return known;
    let key: string | null = null;
    if (folder.startsWith("/") || /^[A-Za-z]:/.test(folder)) {
      const url = existsSync(folder) ? readGitRemote(folder) : null;
      const remote = url ? normalizeGitRemote(url) : null;
      if (remote) key = `git:${remote}`;
      for (let d = folder; !key && dirname(d) !== d; d = dirname(d)) {
        if (getProject(this.root.connection(), `path:${d}`)) key = `path:${d}`;
        else if (existsSync(join(d, ".git"))) key = `folder:${d}`;
      }
    }
    key ??= `folder:${folder || "unknown"}`;
    this.folders.set(folder, key);
    return key;
  }

  private projectOf(key: string): { id: string; name: string } | null {
    const p = key.startsWith("folder:") ? null : getProject(this.root.connection(), key);
    return p ? { id: p.id, name: p.name } : null;
  }

  // ------------------------------------------------------ lessons as memories

  private isForgotten(lessonId: string): boolean {
    const l = this.learner.lesson(lessonId);
    return !!l && this.forgotten.some((f) => overlap(l.evidence, f) >= 0.5);
  }

  /** After a start: which memory says which lesson. Lessons get new ids, what they came from stays. */
  private findLinks(): void {
    const memories = this.lessonMemories();
    for (const l of this.learner.lessons()) this.findLink(l, memories);
  }

  /** Every memory that says what the brain learned, also archived ones, active ones first. */
  private lessonMemories(): LessonMemory[] {
    const rows = this.root
      .connection()
      .prepare("SELECT id, metadata FROM memories WHERE metadata LIKE '%\"learnedBy\":\"brain\"%' ORDER BY status, updated_at DESC")
      .all() as { id: string; metadata: string }[];
    return [...rows.map((r) => ({ memoryId: r.id, isReported: false, evidence: evidenceIn(r.metadata) })), ...this.reported.map((r) => ({ ...r, isReported: true }))];
  }

  private findLink(l: Lesson, memories: LessonMemory[]): Link | undefined {
    const taken = new Set([...this.links.values()].map((x) => x.memoryId));
    const best = memories
      .filter((m) => !taken.has(m.memoryId))
      .map((m) => ({ m, share: overlap(m.evidence, new Set(l.evidence)) }))
      .sort((a, b) => b.share - a.share)[0];
    if (!best || best.share < 0.5) return undefined;
    const link = { memoryId: best.m.memoryId, isReported: best.m.isReported, saved: "" };
    this.links.set(l.id, link);
    return link;
  }

  /**
   * After a start: archive memories the brain made and would not make again. It
   * goes through what happened anew each time, so a better reading of the same
   * failures can leave a memory without a lesson. One whose failures are too
   * old to still be kept stays, and so does one somebody stood up for.
   */
  private retire(): void {
    const db = this.root.connection();
    const linked = new Set([...this.links.values()].map((x) => x.memoryId));
    const rows = db.prepare("SELECT id, metadata FROM memories WHERE status = 'active' AND metadata LIKE '%\"learnedBy\":\"brain\"%'").all() as { id: string; metadata: string }[];
    for (const r of rows) {
      const evidence = evidenceIn(r.metadata);
      if (linked.has(r.id) || !evidence.length || !evidence.every((id) => this.known.has(id))) continue;
      this.withdraw(r.id, "Going through the same failures again, the brain no longer draws this lesson from them.");
    }
  }

  /** Archive a memory the brain made and no longer stands behind, unless somebody else does. */
  private withdraw(memoryId: string, reason: string): void {
    if (readAnyMemory(this.root, memoryId)?.status !== "active") return;
    const others = this.root.connection().prepare("SELECT 1 FROM memory_events WHERE memory_id = ? AND action IN ('restore', 'reinforce', 'update') AND actor NOT IN (?, 'system') LIMIT 1");
    if (!others.get(memoryId, ACTOR)) archiveMemory(this.root, memoryId, reason, ACTOR);
  }

  /** Let go of lessons somebody archived, deleted or corrected, and of those that are gone. Returns the memories those had. */
  private letGo(): string[] {
    const left: string[] = [];
    for (const [id, link] of this.links) {
      const lesson = this.learner.lesson(id);
      if (this.wasRejected(link.memoryId)) {
        // A person or an agent knows better. Do not come back with it.
        this.links.delete(id);
        if (lesson) this.neverAgain(lesson);
      } else if (!lesson) {
        this.links.delete(id);
        if (!link.isReported) left.push(link.memoryId);
      }
    }
    return left;
  }

  private neverAgain(lesson: Lesson): void {
    this.forgotten.push(new Set(lesson.evidence));
    this.journal.append([{ t: "forget", at: this.now(), evidence: lesson.evidence }]);
  }

  /**
   * Somebody does not want this lesson. The brain never comes back with it, and
   * the memory it made is archived. Ids change when the service restarts, so
   * the text has to match too.
   */
  forget(lessonId: string, text: string): Promise<boolean> {
    return this.inTurn(async () => {
      const lesson = this.learner.lesson(lessonId);
      if (!lesson || lesson.text.replace(COUNTS, "") !== text || this.isForgotten(lessonId)) return false;
      const link = this.links.get(lessonId);
      this.links.delete(lessonId);
      this.neverAgain(lesson);
      if (link && !link.isReported && readAnyMemory(this.root, link.memoryId)?.status === "active") archiveMemory(this.root, link.memoryId, "You told the brain to forget this lesson.");
      return true;
    });
  }

  /** Bring the memories in line with what the brain believes now. */
  private async save(): Promise<void> {
    const db = this.root.connection();
    const left = this.letGo();
    let memories: LessonMemory[] | undefined;
    const lessons = this.learner.lessons();
    const ids = new Set(lessons.map((l) => l.id));
    for (const l of lessons) {
      if (this.isForgotten(l.id)) continue;
      if (l.stage === "tentative") {
        const unsure = this.links.get(l.id);
        if (unsure && !unsure.isReported) this.withdraw(unsure.memoryId, "The brain is no longer sure when this happens. It comes back when that is clear.");
        continue;
      }
      const link = this.links.get(l.id) ?? this.inherit(l, ids) ?? this.findLink(l, (memories ??= this.lessonMemories()));
      if (link && !link.saved && this.wasRejected(link.memoryId)) {
        this.links.delete(l.id);
        this.neverAgain(l);
        continue;
      }
      const text = l.text.replace(COUNTS, "");
      // That something is missing, and nothing more, is worth a warning on the way there but no memory.
      const isBare = l.trigger === null && l.subject !== null && l.fix.kind === "unknown" && l.why === null;
      const saved = `${isBare ? "bare" : l.stage} ${l.project} ${l.evidence.length} ${l.right} ${l.wrong} ${text}`;
      if (link?.saved === saved) continue;
      if (link) {
        const before = readAnyMemory(this.root, link.memoryId)!;
        link.saved = saved;
        if (link.isReported) continue;
        const isGlobal = l.project === null;
        if (isGlobal === (before.scope === "global")) {
          if (!isBare) await this.update(l, text, before);
          else if (before.status === "active" && this.lastSwitch(before.id)?.action !== "restore") archiveMemory(this.root, before.id, "It says what is missing but not where to find it. check_action still warns about it.", ACTOR);
          continue;
        }
        archiveMemory(this.root, before.id, isGlobal ? "It turned out to hold in other projects too." : "It turned out to hold in one project only.", ACTOR);
        this.links.delete(l.id);
      }
      if (l.stage !== "confirmed" || isBare) continue;
      const home = l.project === null ? null : this.projectOf(l.project);
      // A folder this brain was never told about has nowhere to keep a memory.
      if (l.project !== null && !home) continue;
      const before = (db.prepare("SELECT MAX(rowid) AS n FROM memories").get() as { n: number | null }).n ?? 0;
      const m = await storeMemory(
        home ? this.root.forProject(home.id) : this.root,
        {
          content: text,
          type: "lesson_learned",
          scope: home ? "project" : "global",
          category: "learned",
          tags: ["learned", programIn(text)].filter(Boolean),
          confidence: belief(l),
          source: home ? { project: home.id } : {},
          metadata: this.numbers(l),
        },
        `noticed in ${l.sessions} sessions`,
        ACTOR,
      );
      const isNew = (db.prepare("SELECT rowid AS n FROM memories WHERE id = ?").get(m.id) as { n: number }).n > before;
      const isOwn = isNew || m.metadata.learnedBy === ACTOR;
      if ([...this.links.values()].some((x) => x.memoryId === m.id)) continue;
      this.links.set(l.id, { memoryId: m.id, isReported: !isOwn, saved });
      if (!isOwn) this.journal.append([{ t: "known", at: this.now(), evidence: l.evidence, memoryId: m.id }]);
      if (isNew) await this.root.insertBrainEvents([{ kind: "encode.stored", payload: { memoryId: m.id, type: "lesson_learned", tool: programIn(text) }, emittedAt: new Date(this.now()).toISOString() }]);
    }
    const linked = new Set([...this.links.values()].map((x) => x.memoryId));
    for (const id of left) if (!linked.has(id)) this.withdraw(id, "It no longer holds, by what happened since.");
  }

  /** The same mistake got a better wording: the memory goes with it. */
  private inherit(l: Lesson, current: Set<string>): Link | undefined {
    for (const [id, link] of this.links) {
      if (current.has(id) || overlap(this.learner.lesson(id)!.evidence, new Set(l.evidence)) < 0.6) continue;
      this.links.delete(id);
      this.links.set(l.id, link);
      return link;
    }
    return undefined;
  }

  private async update(l: Lesson, text: string, before: NonNullable<ReturnType<typeof readAnyMemory>>): Promise<void> {
    if (l.stage === "quiet") {
      if (before.status === "active") archiveMemory(this.root, before.id, `Its warnings were wrong ${l.wrong} times. It comes back when it proves right again.`, ACTOR);
      return;
    }
    const hadLess = evidenceCount(before.metadata) < l.evidence.length;
    if (before.status !== "active") {
      // What faded stays away until it happens again.
      if (!hadLess && this.lastSwitch(before.id)?.actor !== ACTOR) return;
      restoreMemory(this.root, before.id, hadLess ? "It happened again." : "It proved right again.", ACTOR);
    }
    if (!hadLess && before.metadata.seenIn && before.content === text && before.metadata.right === l.right && before.metadata.wrong === l.wrong) return;
    const m = await this.root.update(before.id, { content: text, metadata: this.numbers(l), confidence: belief(l), reinforce: hadLess });
    if (hadLess || before.content !== text) {
      recordEvent(this.root.connection(), m.id, before.content === text ? "reinforce" : "update", `happened ${l.evidence.length} times in ${l.sessions} sessions`, before.content === text ? {} : { before: before.content, after: m.content }, ACTOR);
      await this.root.insertBrainEvents([{ kind: "encode.reinforced", payload: { memoryId: m.id }, emittedAt: new Date(this.now()).toISOString() }]);
    }
  }

  /** What a lesson rests on, kept with its memory. `seenIn` are the sessions that made the mistake, so knowledge made from it knows its witnesses. */
  private numbers(l: Lesson): Record<string, unknown> {
    const seenIn = [...new Set(l.evidence.flatMap((id) => this.traces.get(id)?.session ?? []))].slice(-40);
    return { learnedBy: ACTOR, learnedFrom: l.evidence.slice(-40), seenIn, times: l.evidence.length, sessions: l.sessions, right: l.right, wrong: l.wrong };
  }

  /** Whether somebody archived, deleted or corrected this memory. Fading or merging is not somebody. */
  private wasRejected(memoryId: string): boolean {
    const db = this.root.connection();
    const row = db.prepare("SELECT status FROM memories WHERE id = ?").get(memoryId) as { status: string } | undefined;
    if (!row) return true;
    if (row.status !== "active") {
      const last = this.lastSwitch(memoryId);
      return last?.action === "archive" && last.actor !== ACTOR && last.actor !== "system";
    }
    return !!db.prepare("SELECT 1 FROM relationships r JOIN memories m ON m.id = r.source_id AND m.status = 'active' WHERE r.type = 'contradicts' AND r.target_id = ? LIMIT 1").get(memoryId);
  }

  private lastSwitch(memoryId: string): { action: string; actor: string } | undefined {
    return this.root.connection().prepare("SELECT action, actor FROM memory_events WHERE memory_id = ? AND action IN ('archive', 'restore') ORDER BY seq DESC LIMIT 1").get(memoryId) as { action: string; actor: string } | undefined;
  }

  // ------------------------------------------------------- talking to agents

  /** What experience says about an action an agent asks about, and the memory that holds each lesson. */
  async check(session: AgentSession, action: { tool: string; command?: string; filePath?: string }): Promise<Array<{ text: string; memoryId?: string }>> {
    if (this.state !== "watching") return [];
    // In a folder that is no project, that folder's own lessons and the ones true everywhere still count.
    const key = session.folder ? this.keyOf(session.folder) : session.projectId && this.keyFor(session.projectId);
    const warnings = this.learner
      .check({ id: "check", tool: action.tool, command: action.command, filePath: action.filePath, folder: session.folder ?? null, session: `check:${session.id}`, project: key || "unknown", startedAt: this.now() })
      .filter((w) => !this.isForgotten(w.lessonId));
    if (!warnings.length) return [];
    this.live.told += warnings.length;
    await this.root.insertBrainEvents(
      warnings.map((w) => ({ kind: "reflex.fire", payload: { memoryId: this.links.get(w.lessonId)?.memoryId, tool: programOf(action), note: w.text, action: "warn" }, emittedAt: new Date(this.now()).toISOString(), sessionId: session.id })),
    );
    return warnings.map((w) => ({ text: w.text, memoryId: this.links.get(w.lessonId)?.memoryId }));
  }

  private keyFor(projectId: string): string | null {
    for (const key of this.projects.keys()) if (this.projectOf(key)?.id === projectId) return key;
    return null;
  }

  /**
   * A question for the agent that is calling a tool right now, about a failure
   * in its own conversation. Null when there is none or it is not clear which
   * conversation is calling.
   *
   * `callId` is the id Claude Code gives the call. Its log shows that id only
   * after the call, so a connection is placed by its earlier calls. Someone who
   * asks for the context is just starting, so has nothing to explain.
   */
  async question(session: AgentSession, tool: string, callId: string | null): Promise<string | null> {
    if (!this.places(session)) return null;
    await this.poll();
    const thread = this.whoCalls(session.id, callId);
    this.calls.all++;
    if (thread) this.calls.placed++;
    const q = thread && tool !== "get_context" && this.learner.ask(thread, this.now());
    if (!q) return null;
    this.questions.set(q.id, session.id);
    await this.root.insertBrainEvents([{ kind: "learn.asked", payload: { note: oneLine(q.error, 160) }, emittedAt: new Date(this.now()).toISOString(), sessionId: session.id }]);
    return [
      "---",
      "A question from RealMemory's brain. Answer it only if you know; it takes one call and helps the next agent.",
      q.text,
      `To answer, call report with kind "lesson", content = the why in one sentence, and explains = { question: "${q.id}", command, has, without, here, fix, example } or { question: "${q.id}", oneOff: true }.`,
    ].join("\n");
  }

  /** The one that acts behind a connection. Null while more than one does: a subagent shares the connection. */
  private whoCalls(connection: string, callId: string | null): string | null {
    const known = this.behind(connection);
    if (callId) known.waiting = [...known.waiting, callId].slice(-20);
    const [last, other] = [...(this.active.get(known.conversation ?? "") ?? [])].sort(([, a], [, b]) => b - a);
    return last && !(other && last[1] - other[1] < TOGETHER_MS) ? last[0] : null;
  }

  /** What is known of a connection, with the calls its log shows by now. */
  private behind(connection: string): { conversation: string | null; waiting: string[] } {
    const known = this.connections.get(connection) ?? { conversation: null, waiting: [] };
    this.connections.set(connection, known);
    if (this.connections.size > 200) this.connections.delete(this.connections.keys().next().value!);
    known.waiting = known.waiting.filter((id) => {
      const caller = this.reader.caller(id);
      if (caller) known.conversation = caller.conversation;
      return !caller;
    });
    return known;
  }

  private noteActive(a: AgentAction): void {
    const threads = this.active.get(a.session) ?? new Map<string, number>();
    // Back in as the newest, so the one let go is the one that was quiet longest.
    this.active.delete(a.session);
    this.active.set(a.session, threads.set(a.thread ?? a.session, a.endedAt));
    if (this.active.size > 200) this.active.delete(this.active.keys().next().value!);
  }

  /** An agent's answer. Returns what to tell it. */
  answer(session: AgentSession, questionId: string, explanation: Explanation): Promise<string> {
    return this.inTurn(async () => {
      if (this.questions.get(questionId) !== session.id) return "That question is closed. Nothing was saved. If it is worth knowing, report it as a lesson.";
      const kept = this.learner.keep(questionId, masked(explanation));
      const reply = this.learner.explain(questionId, masked(explanation), this.now());
      if (!reply.accepted) return `Not taken: ${reply.reason}${reply.again ? " Try once more if you can." : ""}`;
      this.questions.delete(questionId);
      this.answered++;
      if (kept) this.journal.append([{ t: "answer", at: this.now(), answer: kept }]);
      if (!reply.lessonId) return "Thanks. It will not ask about this again soon.";
      this.noteConfirmed(this.now(), [reply.lessonId]);
      await this.save();
      const l = this.learner.lesson(reply.lessonId);
      const memory = this.links.get(reply.lessonId)?.memoryId;
      return `Thanks. The next agent gets this warning${memory ? ` [${memory}]` : ""}: ${l?.text ?? ""}`;
    });
  }

  // --------------------------------------------------------------- the app

  status(): LearningStatus {
    const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
    const lessons = this.learner
      .lessons()
      .filter((l) => l.stage !== "tentative" && !this.isForgotten(l.id))
      .map((l): LearnedLesson => {
        const seen = l.evidence.map((id) => this.traces.get(id)).filter((t): t is Trace => !!t);
        return {
          id: l.id,
          stage: l.stage,
          text: l.text.replace(COUNTS, ""),
          project: l.project === null ? null : (this.projectOf(l.project) ?? { id: null, name: this.projects.get(l.project) ?? "" }),
          times: l.evidence.length,
          sessions: l.sessions,
          right: l.right,
          wrong: l.wrong,
          explained: l.why !== null,
          memoryId: this.links.get(l.id)?.memoryId ?? null,
          lastSeen: iso(seen.length ? Math.max(...seen.map((t) => t.at)) : null),
          evidence: seen.slice(-5).reverse().map((t) => ({ at: iso(t.at)!, project: this.projectOf(t.project)?.name ?? this.projects.get(t.project) ?? "", command: t.command, error: t.error })),
        };
      });
    return {
      state: this.state,
      progress: this.progress,
      error: this.error,
      source: this.logs.dir,
      actionsKept: this.known.size,
      sessions: this.sessions.size,
      live: { since: iso(this.liveSince), ...this.live },
      questions: { asked: this.questions.size + this.answered, answered: this.answered },
      calls: { ...this.calls },
      lessons,
    };
  }
}

/** Lets other work through every few milliseconds. */
function pacer(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise<void>((r) => setImmediate(r));
    since = performance.now();
  };
}

/** Old worktrees are gone. One that is takes the project its neighbours share. */
function keysFor(folders: string[], keyOf: (folder: string) => string): Map<string, string> {
  const out = new Map(folders.map((f) => [f, keyOf(f)]));
  const near = new Map<string, Set<string>>();
  for (const [f, key] of out) if (key.startsWith("git:")) (near.get(dirname(f)) ?? near.set(dirname(f), new Set()).get(dirname(f))!).add(key);
  for (const f of folders) {
    if (out.get(f)!.startsWith("git:") || existsSync(f)) continue;
    for (let d = f; dirname(d) !== d && !existsSync(d); d = dirname(d)) {
      const keys = near.get(dirname(d));
      if (keys?.size === 1) out.set(f, [...keys][0]);
    }
  }
  return out;
}

const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const firstError = (output: string) => oneLine(output.split("\n").find((l) => /error|fail|not found|no such|denied|invalid|unknown|cannot|can't/i.test(l)) ?? output, 240);
const nameOf = (key: string) => key.split(/[:/\\]/).filter(Boolean).pop() ?? key;
const programOf = (a: { tool: string; command?: string }) => (a.command ? (/^(?:\w+=\S*\s+)*([\w./-]+)/.exec(a.command.trim())?.[1]?.split("/").pop() ?? a.tool) : a.tool);
const programIn = (text: string) => /^`([\w.-]+)/.exec(text)?.[1] ?? "";
const overlap = (a: string[], b: Set<string>) => a.filter((x) => b.has(x)).length / Math.max(1, Math.min(a.length, b.size));
const evidenceCount = (metadata: Record<string, unknown>) => Number(metadata.times ?? 0);

function evidenceIn(metadata: string): string[] {
  try {
    const m = JSON.parse(metadata) as { learnedFrom?: unknown };
    return Array.isArray(m.learnedFrom) ? m.learnedFrom.map(String) : [];
  } catch {
    return [];
  }
}

/** More sessions make a lesson surer, wrong warnings less. */
const belief = (l: Lesson) => Number((Math.min(0.9, 0.5 + 0.05 * l.sessions) * ((l.right + 2) / (l.right + l.wrong + 2))).toFixed(2));

/** Only the fields an answer has, with secrets masked, because it is kept. */
function masked(e: Explanation): Explanation {
  const { oneOff, command, has, without, here, why, fix, example } = e;
  const mask = (v: string | undefined) => (v === undefined ? undefined : redactLog(v.slice(0, 1000)));
  return { oneOff, command: mask(command), has: has?.map((v) => mask(v)!), without: without?.map((v) => mask(v)!), here: typeof here === "string" ? mask(here) : here, why: mask(why), fix: mask(fix), example: mask(example) };
}
