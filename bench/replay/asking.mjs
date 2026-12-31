// Lets the brain ask during a replay. The agents in the logs are gone, so a
// stand-in answers for them, from only what that agent could know at the time.
//
// Private folder: `open.json` gets the questions nobody has answered yet,
// `answers.json` holds the answers: { "<key>": [first answer, second answer] }.
// A second answer is used when the brain turns the first one down.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** From the question to the lesson. */
const DELAY_MS = 2 * 60_000;
const short = (text, n) => (text ?? "").replace(/\s+/g, " ").slice(0, n);

export class Asking {
  /** `delivered` is the share of questions that reach an agent at all. */
  constructor(learner, actions, folder, delivered) {
    this.learner = learner;
    this.folder = folder;
    this.delivered = delivered;
    this.answers = existsSync(join(folder, "answers.json")) ? JSON.parse(readFileSync(join(folder, "answers.json"), "utf8")) : {};
    this.byId = new Map(actions.map((a) => [a.id, a]));
    this.byThread = new Map();
    for (const a of actions) (this.byThread.get(a.thread ?? a.session) ?? this.byThread.set(a.thread ?? a.session, []).get(a.thread ?? a.session)).push(a);
    this.due = [];
    this.open = [];
    this.replies = [];
    this.count = { asked: 0, notDelivered: 0, unanswered: 0, oneOff: 0, accepted: 0, turnedDown: 0 };
    this.perThread = new Map();
  }

  /** Called when a conversation does something: the moment it could be asked. */
  ask(action) {
    const thread = action.thread ?? action.session;
    const q = this.learner.ask(thread, action.startedAt);
    if (!q) return;
    this.count.asked++;
    this.perThread.set(thread, (this.perThread.get(thread) ?? 0) + 1);
    const key = createHash("sha256").update(`${q.action}\u0000${q.error}`).digest("hex").slice(0, 10);
    if (parseInt(key.slice(0, 6), 16) / 0xffffff > this.delivered) return void this.count.notDelivered++;
    const given = this.answers[key];
    if (given) return void this.due.push({ at: action.startedAt + DELAY_MS, q, key, given: [...given] });
    this.count.unanswered++;
    const failed = this.byId.get(q.action);
    const since = this.byThread.get(thread).filter((a) => a.startedAt > failed.startedAt && a.endedAt <= action.startedAt);
    this.open.push({
      key,
      cause: q.cause,
      text: q.text.split("\nIf you know by now")[0],
      printed: short(failed.output, 420),
      next: since.slice(0, 6).map((a) => `${a.report}: ${short(a.command ?? `${a.tool} ${a.filePath ?? ""}`, 170)}`),
    });
  }

  deliver(now) {
    while (this.due.length && this.due[0].at <= now) {
      const { q, key, given } = this.due.shift();
      let reply = null;
      for (const answer of given) {
        reply = this.learner.explain(q.id, answer, now);
        this.replies.push({ key, answer, reply });
        if (reply.accepted) {
          this.count[answer.oneOff ? "oneOff" : "accepted"]++;
          break;
        }
        this.count.turnedDown++;
        if (!reply.again) break;
      }
    }
  }

  finish() {
    writeFileSync(join(this.folder, "open.json"), JSON.stringify(this.open, null, 1), { mode: 0o600 });
    writeFileSync(join(this.folder, "replies.json"), JSON.stringify(this.replies, null, 1), { mode: 0o600 });
    return { ...this.count, conversationsAsked: this.perThread.size, mostInOneConversation: Math.max(0, ...this.perThread.values()) };
  }
}
