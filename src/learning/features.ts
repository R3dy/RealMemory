import type { AgentAction } from "./action";
import { shellSteps, type ShellStep } from "./shell";

/**
 * Describes one step of an action as a set of plain facts, so the core can ask
 * which facts failing steps share and working steps do not.
 *
 * Every fact is general: which program, which options, what shape, which
 * folder. None of them knows about a particular mistake.
 */

/** A step and the facts about it. Facts are `kind:value` strings. */
export interface DescribedStep {
  /** `run:` facts from general to specific: "git", "git log". */
  runs: string[];
  facts: Set<string>;
  /** What it was given, quotes removed and cut short, for conditions that name exact text. */
  text: string;
}

const MAX_TEXT = 800;
/** One spelling of the space between words. */
export const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Everyday tools for looking around and moving files. They put their own name
 * in front of a complaint, so when an error does not name them they only
 * happened to be in the same command, and running one is never the fix.
 */
export const EVERYDAY = new Set(
  "ls cat head tail grep egrep rg sed awk find echo printf cd pwd wc sort uniq cut tr which type test [ : source sleep true false date ps env export set unset read jq tee xargs dirname basename stat file du df mkdir cp mv rm ln touch chmod chown umask mktemp wait kill pkill pgrep diff cmp tar gzip zstd readlink realpath seq nproc uptime free id whoami uname break continue exit shift trap eval alias local return done for while printf column tac nl paste comm md5sum sha256sum base64 xxd ss command .".split(" "),
);
/** Everyday tools that change what the next step runs with. */
const LOADS = new Set(["source", "alias"]);
const MAX_EARLIER = 8;

const WORD = /^[a-z][a-z0-9:_-]{1,24}$/;
/** Programs whose first word is a file or pattern, not a subcommand. */
const NO_SUBCOMMAND = new Set(
  "source ls cat head tail grep egrep rg sed awk find python python3 node bash sh zsh echo printf cp mv rm mkdir ln wc sort uniq cut tr diff cmp test which chmod chown touch stat du df sleep kill pkill pgrep jq tee xargs curl wget tar basename dirname date".split(" "),
);
const INLINE = new Set(["python", "python3", "node", "bash", "sh", "zsh", "ruby", "perl"]);
/** Names an agent makes up to type less, and those that are always set. Programs read capitals. */
const OWN_SHORTHAND = /^(?:\w{1,2}|(?!(?:https?|no|all)_proxy|npm_config)[a-z]\w*|PATH|HOME|PWD|TMPDIR|LANG|LC_\w+)(?:=|$)/;
const EXTENSION = /\.([a-z][a-z0-9]{0,5})$/i;

function describe(step: ShellStep, earlier: Set<string>): DescribedStep {
  const facts = new Set<string>();
  const plain = step.args.filter((a) => a && !a.startsWith("-"));
  const runs = [`run:${step.program}`];
  if (!NO_SUBCOMMAND.has(step.program)) {
    const subs: string[] = [];
    // Skip the value of a leading option ("git -C <dir> log").
    let valued = false;
    for (const a of step.args) {
      if (subs.length === 2) break;
      if (a.startsWith("-")) {
        valued = subs.length === 0 && /^-[A-Za-z]$/.test(a);
        continue;
      }
      if (valued) {
        valued = false;
        continue;
      }
      if (!WORD.test(a)) break;
      subs.push(a);
    }
    if (subs[0]) runs.push(`run:${step.program} ${subs[0]}`);
    if (subs[1]) runs.push(`run:${step.program} ${subs[0]} ${subs[1]}`);
  }
  for (const r of runs) facts.add(r);
  for (let i = 0; i < step.args.length; i++) {
    const a = step.args[i];
    if (!a.startsWith("-") || a === "-" || a === "--") continue;
    if (/^-\d+$/.test(a)) {
      facts.add("option:-#");
      continue;
    }
    // Already said by "inline script".
    if (INLINE.has(step.program) && /^-[ce]$/.test(a)) continue;
    const name = a.startsWith("--") ? a.split("=")[0] : a.slice(0, 12);
    facts.add(`option:${name}`);
    // `-c safe.directory=*`: the setting's name says more than "-c".
    const setting = /^([A-Za-z][\w.-]{2,40})=/.exec(step.args[i + 1] ?? "");
    if (setting && a.length === 2) facts.add(`option:${name} ${setting[1]}`);
  }
  for (const e of step.env.slice(-12)) if (!OWN_SHORTHAND.test(e)) facts.add(`env:${e}`);
  for (const w of step.wrappers) facts.add(`through:${w}`);
  if (step.fromVariable) facts.add("shape:command kept in a variable");
  if (step.argsFromVariable) facts.add("shape:several arguments kept in one variable");
  if (step.globs) facts.add("shape:unquoted wildcard");
  if (step.globs || plain.filter((a) => !/^\d+$/.test(a)).length > 1) facts.add("shape:several arguments");
  if (NO_SUBCOMMAND.has(step.program) && plain[0] && /^\w[\w.-]*$/.test(plain[0]) && /[a-z]/i.test(plain[0])) facts.add("shape:file named without a folder");
  if (step.script) facts.add("shape:inline script");
  if (step.silenced) facts.add("shape:hidden error output");
  if (step.programFolder) facts.add(`from:${step.programFolder}`);
  if (step.folder && plain.some((a) => a.startsWith("/") && !a.startsWith(`${step.folder}/`) && EXTENSION.test(a))) facts.add("shape:file from another folder");
  for (const a of plain.slice(0, 12)) {
    const ext = EXTENSION.exec(a);
    if (ext) facts.add(`file:.${ext[1].toLowerCase()}`);
  }
  for (const e of earlier) if (!runs.includes(`run:${e}`)) facts.add(`after:${e}`);
  if (step.folder) addFolders(facts, step.folder);
  const words = new Set<string>();
  for (const w of `${step.args.join(" ")} ${step.script}`.match(/[A-Za-z_@][\w.@/-]{1,60}/g) ?? []) {
    if (words.size >= 120) break;
    words.add(w.replace(/[./-]+$/, ""));
  }
  for (const w of words) facts.add(`word:${w}`);
  return { runs, facts, text: flat(`${step.args.join(" ")} ${step.script}`).slice(0, MAX_TEXT) };
}

/** Folders nearly everything is in say nothing about why something failed. */
const EVERYWHERE = /^\/(?:home|Users|root|tmp|var|private|mnt|(?:home|Users)\/[^/]+)$/;

function addFolders(facts: Set<string>, folder: string): void {
  let at = "";
  for (const part of folder.split("/").filter(Boolean).slice(0, 7)) {
    at += `/${part}`;
    if (!EVERYWHERE.test(at)) facts.add(`in:${at}`);
  }
}

/** Describe every step of an action. Tools other than the shell are one step. */
export function describeAction(action: Pick<AgentAction, "tool" | "command" | "folder" | "filePath">): { steps: ShellStep[]; described: DescribedStep[] } {
  if (action.command !== undefined) {
    const steps = shellSteps(action.command, action.folder);
    const earlier = new Set<string>();
    const described = steps.map((step) => {
      const d = describe(step, earlier);
      if (earlier.size < MAX_EARLIER && (LOADS.has(step.program) || !EVERYDAY.has(step.program))) earlier.add(d.runs[Math.min(1, d.runs.length - 1)].slice(4));
      return d;
    });
    return { steps, described };
  }
  const facts = new Set<string>([`run:${action.tool}`]);
  if (action.folder) addFolders(facts, action.folder);
  if (action.filePath) {
    const ext = EXTENSION.exec(action.filePath);
    if (ext) facts.add(`file:.${ext[1].toLowerCase()}`);
    facts.add(`word:${action.filePath}`);
  }
  return { steps: [], described: [{ runs: [`run:${action.tool}`], facts, text: action.filePath ?? "" }] };
}
