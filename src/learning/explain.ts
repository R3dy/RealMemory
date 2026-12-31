import type { Experience } from "./experience";
import { describeAction, EVERYDAY, flat } from "./features";
import { redactLog } from "./redact";
import { matches, type Condition } from "./triggers";

/**
 * What an agent says about a failure the brain noticed, and how far that holds.
 *
 * Counting what failing and working commands share finds a missing option, but
 * not the reason behind a failure. The agent that hit it usually knows. Its
 * answer is a claim like any other: the condition has to fit what was seen, and
 * the fix has to be seen working before the brain says that it works.
 */

/** An agent's answer to a question about its own failure. */
export interface Explanation {
  /** It was a slip or a bug in a throwaway script. There is nothing to learn. */
  oneOff?: boolean;
  /** The command that goes wrong, as short as it can be: `acme ship --fast`. */
  command?: string;
  /** Text that must also be in it for this to happen, as it was typed. */
  has?: string[];
  /** Text, a setting or an earlier command that prevents it. */
  without?: string[];
  /** It only happens in the folder it ran in, or anywhere below the folder named. */
  here?: boolean | string;
  /** Why it goes wrong. */
  why?: string;
  /** What to do instead. */
  fix?: string;
  /** The command that works. This is how the brain can check the fix. */
  example?: string;
}

/** A checked and masked explanation, kept with the cause it is about. */
export interface Told extends Condition {
  /** The project of the agent that explained it. */
  project: string;
  why: string;
  fix: string;
  example: string;
  /** What a step looks like that follows the fix. Null when it cannot be recognized. */
  remedy: Condition | null;
}

const MAX_TEXT = 220;
const MAX_CONDITIONS = 4;
const LOOK_AHEAD = 15;
const LOOK_AHEAD_MS = 45 * 60_000;
const WORDS = /[A-Za-z_@][\w.@/-]{1,60}/g;

/** One line, masked and short. It came from an agent, so it is never trusted as is. */
export const clean = (text: string | undefined) =>
  redactLog((text ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim())
    .slice(0, MAX_TEXT)
    .trim();

/** `<number>` and `[name]` stand for anything; to a shell they are something else. */
const plain = (command: string) => command.replace(/<[\w -]+>/g, "X").replace(/(?<=\s)\[[\w -]+\](?=\s|$)/g, "X");

const wordsOf = (text: string) => (text.match(WORDS) ?? []).map((w) => w.replace(/[./-]+$/, ""));

const EXACT = /^(?:option|env|through|from|after|file):/;
/** A piece of a command as an agent quotes it. */
const quoted = (token: string) => flat(redactLog(token)).replace(/^(['"`])(.*)\1$/, "$2").slice(0, 80);

/** Options, settings and wrappers a token names exactly, among those a step has. */
const factNamed = (token: string, names: string[]) => names.find((n) => EXACT.test(n) && n.slice(n.indexOf(":") + 1) === token.replace(/=$/, ""));

/**
 * Turn "when does this happen" into something that can be checked, or say why
 * that is not possible. It must at least fit the failure it is about.
 */
export function conditionOf(exp: Experience, action: number, e: Explanation): Condition | string {
  const said = describeAction({ tool: "bash", command: plain(e.command ?? ""), folder: null }).described;
  const step = said.filter((s) => !EVERYDAY.has(s.runs[0].slice(4))).pop() ?? said.pop();
  if (!step) return "Say which command goes wrong.";
  const { firstStep, lastStep } = exp.actions[action];
  const failing: number[] = [];
  let run = "";
  // `git -C <folder> push` and "git push origin main" are both about `git push`.
  for (const r of [...step.runs].reverse()) {
    if (failing.length) break;
    run = r;
    for (let s = firstStep; s < lastStep; s++) if (exp.has(s, exp.intern(r))) failing.push(s);
  }
  if (!failing.length) return `The command that failed did not run \`${run.slice(4)}\`.`;
  const options = [...step.facts].filter((f) => f.startsWith("option:") && !f.includes(" ")).map((f) => f.slice(7));
  const wanted = [...new Set([...options, ...(e.has ?? []).map(quoted)])].filter(Boolean).slice(0, MAX_CONDITIONS);
  const unwanted = (e.without ?? []).map(quoted).filter(Boolean).slice(0, MAX_CONDITIONS);
  let problem = "";
  for (const s of failing) {
    problem = "";
    const names = [...exp.factsOf(s)].map((f) => exp.factName(f));
    const c: Condition & { has: string[]; lacks: string[] } = { run: exp.intern(run), present: [], absent: [], has: [], lacks: [] };
    for (const token of wanted) {
      const fact = factNamed(token, names);
      if (fact) c.present.push(exp.intern(fact));
      else if (exp.textOf(s).includes(token)) c.has.push(token);
      else problem = `The command that failed did not contain \`${token}\`.`;
    }
    for (const token of unwanted) {
      if (factNamed(token, names) || exp.textOf(s).includes(token)) problem = `The command that failed already had \`${token}\`.`;
      else if (/^--?[\w-]+=?$/.test(token)) c.absent.push(exp.intern(`option:${token.replace(/=$/, "")}`));
      else {
        c.lacks.push(token);
        // "after starting ssh-agent", "with NODE_PATH set": said before the program, not to it.
        if (/^[A-Z][A-Z0-9_]+=?$/.test(token)) c.absent.push(exp.intern(`env:${token.replace(/=$/, "")}`));
        else if (/^[a-z][\w.-]*(?: |$)/.test(token)) c.absent.push(exp.intern(`after:${token.split(" ")[0]}`));
      }
    }
    if (e.here && !problem) {
      const folders = names.filter((n) => n.startsWith("in:")).sort((a, b) => b.length - a.length);
      const folder = typeof e.here === "string" ? folders.find((f) => f === `in:${quoted(String(e.here)).replace(/\/+$/, "")}`) : folders[0];
      if (folder) c.present.push(exp.intern(folder));
      else problem = folders.length && typeof e.here === "string" ? `It ran in \`${folders[0].slice(3)}\`, not below \`${quoted(e.here)}\`.` : "It is not known in which folder it ran.";
    }
    if (!problem) return c;
  }
  return problem;
}

/** What a step that follows the fix looks like, read from the example. */
export function remedyOf(exp: Experience, condition: Condition, example: string): Condition | null {
  if (!example) return null;
  const steps = describeAction({ tool: "bash", command: plain(example), folder: null }).described;
  const program = exp.factName(condition.run).slice(4).split(" ")[0];
  const same = steps.filter((s) => s.runs[0] === `run:${program}`).pop();
  const step = same ?? steps.filter((s) => !EVERYDAY.has(s.runs[0].slice(4))).pop();
  // Anyone runs `ls` sooner or later, so seeing it would prove nothing.
  if (!step) return null;
  const present = [...step.facts].filter((f) => f.startsWith("option:")).map((f) => exp.intern(f));
  return { run: exp.intern(step.runs[step.runs.length - 1]), present, absent: [] };
}

/**
 * In how many sessions the fix was seen to work after this failure, and in how
 * many it was followed and the same thing still went wrong.
 */
export function proofOf(exp: Experience, told: Told, failures: number[], causes: Set<number>): { worked: number; failed: number } {
  const worked = new Set<string>();
  const failed = new Set<string>();
  const { remedy } = told;
  if (!remedy) return { worked: 0, failed: 0 };
  const follows = (s: number) => matches(exp, s, remedy) && !matches(exp, s, told);
  for (const a of failures) {
    const info = exp.actions[a];
    if (worked.has(info.thread)) continue;
    let looked = 0;
    for (const b of exp.after(a)) {
      const next = exp.actions[b];
      if (++looked > LOOK_AHEAD || next.at - info.at > LOOK_AHEAD_MS) break;
      let has = false;
      for (let s = next.firstStep; s < next.lastStep && !has; s++) has = follows(s) && !exp.isMuted(s);
      if (!has) continue;
      if (next.causes.some((c) => causes.has(c))) failed.add(info.thread);
      else if (next.verdict === "worked" || next.verdict === "noise") {
        worked.add(info.thread);
        break;
      }
    }
  }
  return { worked: worked.size, failed: failed.size };
}

/**
 * Whether an explanation uses a word only one project has ever used. Then it
 * may be a name from that project, and the lesson has to stay there.
 */
export function isPrivate(exp: Experience, told: Told): boolean {
  const names = [...[...told.present, ...told.absent].map((f) => exp.factName(f)).map((n) => n.slice(n.indexOf(":") + 1)), ...(told.has ?? []), ...(told.lacks ?? [])];
  for (const w of new Set([told.why, told.fix, told.example, ...names].flatMap(wordsOf))) {
    const fact = exp.factId(`word:${w}`);
    const steps = fact === undefined ? [] : exp.stepsWith(fact);
    if (!steps.length) {
      // Never seen in a command: harmless when it is an ordinary word.
      if (/[/@_\d]|\w\.\w|[a-z][A-Z]/.test(w) && !told.example.includes(w)) return true;
      continue;
    }
    const first = exp.actions[exp.actionOf(steps[0])].project;
    if (first === told.project && steps.every((s) => exp.actions[exp.actionOf(s)].project === first)) return true;
  }
  return false;
}
