import type { AgentAction } from "./action";
import type { ShellStep } from "./shell";

/**
 * Tells mistakes from everything else, and names what went wrong.
 *
 * A keyword search for "error" is wrong most of the time: agents print logs,
 * code and search results all day. A line only counts here when it has the shape
 * a program uses to complain, at the start of the line.
 */

/** One complaint a program printed. */
export interface ErrorLine {
  /** The line, trimmed and capped. */
  text: string;
  /** The line with everything that changes between two runs masked. */
  cause: string;
  /** The program that names itself in front ("tail: ..."), if any. */
  program: string | null;
  /** The specific thing it complains about ("psql", "PIL"), if short. */
  subject: string | null;
  /** What the tool itself suggests, right next to the complaint. */
  advice: string | null;
  /**
   * "tool": something about how a tool was used, which can be learned from.
   * "code": a bug inside a script, which is as different each time as the script.
   * "look": a look at a file that was not there, which is an answer.
   */
  kind: "tool" | "code" | "look";
}

/** What an action's outcome means for learning. */
export type Verdict =
  /** It did what it should. */
  | "worked"
  /** Something went wrong that could have been avoided. */
  | "mistake"
  /** A test, type check or lint did its job and found something. */
  | "finding"
  /** Non-zero, but nothing went wrong: empty search, difference found, pending, killed. */
  | "noise"
  /** A guard or a person stopped it. */
  | "refused"
  /** Reported as fine, but the output looks like something failed. */
  | "unsure";

const SHELL = /^(?:\(eval\)|\/?(?:[\w./-]*\/)?(?:zsh|bash|sh|dash)|zsh)(?::\s*(?:line )?\d+)?:\s*(?:\d+:\s*)?(?:line \d+:\s*)?(.+)$/;
/** What the shell runs itself, so a complaint in its name is about that step. */
const BUILTIN = /^(source|\.|cd|export|read|eval|trap|unset|declare): /;
const EXCEPTION = /^(?:\w+\.)*(\w*(?:Error|Exception|Interrupt|Warning|Exit|NotFound|Timeout))(?: \[(\w+)\])?: (.+)$/;
const FATAL = /^(?:\[?(?:error|fatal|err!?|failed|failure|panic)\]?:|npm (?:ERR!|error)|error(?:\[[\w-]+\]| TS\d+)?:|E: |GraphQL: |HTTP \d{3}\b|✘ \[ERROR\]|X )\s*(.+)$/i;
const SHOUTED = /^(?:ERROR|FATAL)[: ]\s*(.{6,})$/;
/** A test or check that did its job. */
const ASSERTION = /^(?:AssertionError|expect\w*\b|FAIL\b|✖|×)/;
const SAYS_SO =
  /^(?:unknown (?:json field|flag|option|command|argument|subcommand|shorthand flag)|unrecognized (?:argument|option)|invalid (?:argument|option|value|flag|choice)|no such (?:file|command|option|tool|container|service)|command not found|could not |cannot |can't |unable to |failed to |permission denied|access denied|file does not exist|string to replace not found|file has not been read|not a git repository|you must |missing (?:required|script)|expected an? \w+ but got|required (?:flag|option|argument)|connection (?:refused|timed out)|[\w.]{3,40}: (?:timeout \d+|net::err_)|enoent\b|eacces\b|eaddrinuse\b|(?:output|input) does not match|the following (?:arguments|required))/i;
/** An API or CLI that answers in JSON: `{"error":{"message":"..."}}`. */
const JSON_ERROR = /^\{.{0,120}"(?:error|errors|_tag|code|status)".*?"message"\s*:\s*"((?:[^"\\]|\\.){6,300})"/;
const COMPLAINT =
  /no such|not found|cannot|can't|could not|couldn't|unable|invalid|unknown|unrecognized|illegal|denied|not permitted|refused|failed|failure|error|usage|used in|must |missing|required|unexpected|syntax|not a |not in |does ?n[o']t|did not|is not|already|too (?:many|few|long|large)|out of|timed? ?out|unsupported|expected|bad |fatal|attempt to|is a directory|no \w+ found|\(HTTP [45]\d\d\)|no matches|ambiguous|conflict|exceed/i;

/** Programs whose failure is usually their answer, not a mistake. */
const CHECKERS =
  /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|lint|typecheck|type-check|check|build|verify|ci:)|(?:npx |bunx |pnpm exec )?(?:vitest|jest|mocha|playwright test|tsc|eslint|biome|prettier|pytest|ruff|mypy|vite build|next (?:build|lint))\b|node --test|cargo (?:test|check|clippy|build)|go (?:test|vet|build)|make\b|pytest|terraform (?:plan|validate))/;
/** Complaints that are about the setup, so even a checker's failure is a mistake. */
const SETUP =
  /cannot find (?:module|package)|no module named|err_module_not_found|command not found|not found: |unknown (?:option|flag|argument|command)|no such file|enoent|eacces|permission denied|eaddrinuse|address already in use|not installed|missing script|invalid name|could not determine executable|no test files|dubious ownership|out of memory|enospc|no space left/i;

/** Programs that only look at files. */
export const LOOKERS = new Set("ls cat head tail wc grep egrep rg sed awk stat file du find diff cmp less more jq tree readlink realpath md5sum sha256sum nl".split(" "));
const NOT_THERE = /no such file|cannot (?:access|open|find)|does not exist|not found|enoent|no module named|unknown revision|not a valid/i;
const CODE_BUG = /^(?:Key|Type|Attribute|Index|Name|Value|Reference|Syntax|Range|ZeroDivision|UnboundLocal|Indentation|JSONDecode|Unicode\w*|Assertion)Error\b/;

/** Whether a cause says that something was not there. */
export const isNotThere = (cause: string) => NOT_THERE.test(cause);

function kindOf(text: string, program: string | null): ErrorLine["kind"] {
  if (program && LOOKERS.has(program) && NOT_THERE.test(text)) return "look";
  return CODE_BUG.test(text) ? "code" : "tool";
}

const KILLED = new Set([124, 129, 130, 137, 143, 144]);

/** Mask what differs between two runs of the same mistake. */
export function maskCause(line: string, command: string): { cause: string; subject: string | null } {
  let subject: string | null = null;
  const keep = (s: string) => {
    const t = s.trim().replace(/[:,]+$/, "");
    if (!subject && t && t.length <= 60 && !/^[\d\s.:]+$/.test(t)) subject = t;
  };
  let s = line
    .replace(/\u001b\[[0-9;]*m/g, "")
    // "psql: command not found" and "command not found: psql" are one thing.
    .replace(/^([\w.+@-]{2,40}): ((?:command )?not found)$/i, "command not found: $1")
    .replace(/https?:\/\/[^\s"')]+/g, "<url>")
    .replace(/\[(?:secret|id|ip|email|query)\]/g, "<x>")
    .replace(/'([^']{1,200})'|"([^"]{1,200})"|`([^`]{1,200})`|\u201c([^\u201d]{1,200})\u201d|\u2018([^\u2019]{1,200})\u2019/g, (_m, a, b, c, d, e) => {
      keep(a ?? b ?? c ?? d ?? e);
      return "<x>";
    })
    .replace(/(?:~|\.{1,2})?(?:\/[\w.@~+\-[\]()%:]+)+\/?/g, (m) => {
      if (m.length > 1) keep(m.replace(/:\d+(?::\d+)?$/, ""));
      return "<path>";
    })
    .replace(/\b[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|json|py|sh|md|sql|ya?ml|toml|css|html|log|txt|png|jsonl|lock)\b(?::\d+)*/g, (m) => {
      keep(m);
      return "<file>";
    })
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, "<hash>")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim();
  // "command not found: psql": the tail repeats what the agent typed.
  const tail = /^(.*?(?:not found|no such file or directory|unknown \w+(?: \w+)?|no matches found|unrecognized \w+|invalid \w+))(?::| -*)\s*([^<].{0,80})$/i.exec(s);
  if (tail && command.includes(tail[2].replace(/[.,]$/, "").split(" ")[0])) {
    keep(tail[2]);
    s = `${tail[1]}: <${tail[2].trim().includes(" ") ? "words" : "word"}>`;
  }
  return { cause: s.slice(0, 160), subject };
}

/** `error: "Not found",` is a line of code, not a complaint. */
const isCode = (line: string) => /[,;{([]$/.test(line);

/** Decoration some tools put in front of the message itself. */
const plain = (line: string) => line.replace(/^<tool_use_error>/, "").replace(/<\/tool_use_error>$/, "").replace(/^Error: (?=<|\w+Error\b)/, "");

/** `montage-im6.q16:` is montage. */
const isProgram = (name: string, programs: Set<string>) => programs.has(name) || programs.has(name.replace(/(?:-\w*\d[\w.]*|[\d.]+)$/, ""));

const NAMED = /^([\w.+-]{2,30}): (?:error: |fatal: )?(.+)$/;

/**
 * Whether a line has the shape of a complaint, before knowing which programs
 * ran. Senses use it to keep telling lines and drop the rest of the output.
 */
export function mayComplain(line: string): boolean {
  const text = plain(line.replace(/\u001b\[[0-9;]*m/g, "").trim());
  if (text.length < 6 || text.length > 600 || isCode(text)) return false;
  const shell = SHELL.exec(text);
  if (shell && COMPLAINT.test(shell[1])) return true;
  if (EXCEPTION.test(text) || FATAL.test(text) || SHOUTED.test(text) || SAYS_SO.test(text) || JSON_ERROR.test(text)) return true;
  const named = NAMED.exec(text);
  return Boolean(named && COMPLAINT.test(named[2]));
}

/** Whether a line reads like the tool's own suggestion. */
export function mayAdvise(line: string): boolean {
  return line.length <= 300 && ADVICE.test(line.trim());
}

/** Find the complaints in what an action printed. */
export function errorLines(output: string, command: string, programs: Set<string>, failedTool = false): ErrorLine[] {
  const found: ErrorLine[] = [];
  const seen = new Set<string>();
  const all = output.split("\n").map((l) => l.replace(/\u001b\[[0-9;]*m/g, "").trim());
  let at = 0;
  const add = (text: string, program: string | null) => {
    const { cause, subject } = maskCause(text, command);
    if (cause.length < 6 || seen.has(cause) || found.length >= 8) return;
    seen.add(cause);
    found.push({ text: text.slice(0, 240), cause, program, subject, advice: findAdvice(all, at, command), kind: kindOf(text, program) });
  };
  for (at = 0; at < all.length; at++) {
    const line = all[at];
    if (line.length < 6 || line.length > 600 || isCode(line)) continue;
    const text = plain(line);
    const shell = SHELL.exec(text);
    if (shell && COMPLAINT.test(shell[1])) {
      const own = BUILTIN.exec(shell[1])?.[1].replace(/^\.$/, "source");
      add(shell[1], own && programs.has(own) ? own : "shell");
      continue;
    }
    const exception = EXCEPTION.exec(text);
    if (exception && !/Warning$/.test(exception[1])) {
      add(`${exception[1]}: ${exception[3]}`, null);
      continue;
    }
    // "tail: option used in invalid context": the program names itself.
    const named = NAMED.exec(text);
    if (named && isProgram(named[1], programs) && COMPLAINT.test(named[2])) {
      add(`${named[1]}: ${named[2]}`, named[1]);
      continue;
    }
    const fatal = FATAL.exec(text);
    if ((fatal && fatal[1].length > 5) || SHOUTED.test(text)) {
      add(text, null);
      continue;
    }
    const json = JSON_ERROR.exec(text);
    if (json) add(json[1], null);
    else if (SAYS_SO.test(text)) add(text, null);
  }
  // A failed tool that is not the shell answers with nothing but the reason.
  if (!found.length && failedTool) {
    at = all.findIndex((l) => l.length >= 6);
    if (at >= 0) add(plain(all[at]).slice(0, 300), null);
  }
  return found;
}

const ADVICE =
  /^(?:to (?:add|fix|allow|resolve|use|install|run)\b.{5,}|(?:please )?(?:use|try|run|install|add|set|pass|specify) (?![-(=]).{8,}|did you mean\b.{4,}|(?:hint|next step): .{8,}|.*\bis not available\b.{0,30}[\u2014-].{8,}|.*\b(?:try|run|use|replaced by) [`'"].{4,})/i;

/** The tool's own suggestion on the complaint's line or just below it. */
function findAdvice(lines: string[], from: number, command: string): string | null {
  for (let i = from; i < Math.min(lines.length, from + 5); i++) {
    const l = lines[i].replace(/^<tool_use_error>|<\/tool_use_error>$/g, "").replace(/^Error: /, "");
    // What the agent typed itself is not the tool talking.
    if (l.length > 300 || !ADVICE.test(l) || command.includes(l)) continue;
    // "To add an exception, call:" is followed by the command itself.
    const next = l.endsWith(":") ? lines.slice(i + 1, i + 3).find((x) => x.length > 0) : undefined;
    if (l.endsWith(":") && (!next || mayComplain(next))) continue;
    const text = (next ? `${l} ${next}` : l).replace(/(?:~|\.{1,2})?(?:\/[\w.@~+-]+){2,}\/?/g, "<path>").replace(/https?:\/\/\S+/g, "<url>");
    return text.slice(0, 220);
  }
  return null;
}

/** The programs in a command, with their first words, for matching checkers. */
function checkerRan(steps: ShellStep[]): boolean {
  return steps.some((s) => CHECKERS.test([s.program, ...s.args.filter((a) => !a.startsWith("-")).slice(0, 2)].join(" ")) || (s.program === "node" && s.args.includes("--test")));
}

/**
 * Decide what an outcome means. `lines` are the complaints found in its output.
 */
export function judge(action: AgentAction, steps: ShellStep[], lines: ErrorLine[]): Verdict {
  if (action.report === "blocked" || action.report === "declined") return "refused";
  // A script that crashed next to the tests is not something the tests found.
  const crashed = /^Traceback \(most recent call last\)/m.test(action.output) && steps.some((s) => /^python/.test(s.program) && !s.args.includes("pytest"));
  const found = lines.length > 0 && (lines.every((l) => ASSERTION.test(l.text)) || (checkerRan(steps) && !crashed && !lines.some((l) => SETUP.test(l.text))));
  if (action.report === "ok") {
    if (action.hiddenFailure) return lines.length ? "mistake" : "unsure";
    return lines.every((l) => l.kind === "look") ? "worked" : found ? "finding" : "unsure";
  }
  if (action.benign) return "noise";
  if (action.exitCode && KILLED.has(action.exitCode)) return "noise";
  // Only a shell's exit code is ambiguous. Other tools say plainly that they failed.
  if (action.command === undefined) return "mistake";
  if (lines.every((l) => l.kind === "look")) return checkerRan(steps) ? "finding" : "noise";
  if (found) return "finding";
  return "mistake";
}
