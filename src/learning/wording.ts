import type { Experience } from "./experience";
import type { Lesson } from "./learner";

/**
 * Turns a lesson into a sentence or two an agent can act on. Only facts in
 * general form are used, never the original command, so nothing private from one
 * project can surface in another.
 */
export function writeLesson(l: Pick<Lesson, "causes" | "subject" | "trigger" | "fix" | "sessions" | "evidence" | "project" | "why">, exp: Experience): string {
  let what = l.subject ? l.causes[0].replace(/<(?:x|word|words)>/, l.subject) : l.causes[0];
  // Some errors say what to do. Quote that once, in the tool's own words.
  const saysHow = l.fix.kind === "advice" && sameWords(what, l.fix.facts[0]);
  if (saysHow) what = l.fix.facts[0];
  if (!l.trigger) return `Failed with "${what}". Not yet clear when it happens.`;
  const run = `\`${exp.factName(l.trigger.run).slice(4)}\``;
  const text = (t: string) => `with \`${t}\` in it`;
  const when = [...l.trigger.present.map((f) => sayFact(exp.factName(f), true)), ...(l.trigger.has ?? []).map(text)];
  const lacks = l.trigger.lacks ?? [];
  // A setting or an earlier command an agent named is kept as fact and as text. Say it once.
  const said = (f: string) => lacks.some((t) => t.split(/[ =]/)[0] === f.slice(f.indexOf(":") + 1));
  const unless = [...l.trigger.absent.map((f) => exp.factName(f)).filter((f) => !said(f)).map((f) => sayFact(f, true)), ...lacks.map(text)];
  const cond = `${when.length ? ` ${when.join(" and ")}` : ""}${unless.length ? `, unless it runs ${unless.join(" or ")}` : ""}`;
  const seen = `Seen ${l.evidence.length} times in ${l.sessions} sessions.`;
  return [`${run}${cond} fails: "${bare(what)}".`, l.why && sentence(l.why), !saysHow && sayFix(l, exp), seen].filter(Boolean).join(" ");
}

/** A quote inside a sentence that has its own full stop. */
const bare = (text: string) => text.replace(/\.$/, "");

function sameWords(a: string, b: string): boolean {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const [x, y] = [words(a), words(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both >= 4 && both >= Math.min(x.size, y.size) * 0.8;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

function sayFix(l: Pick<Lesson, "fix" | "trigger">, exp: Experience): string {
  const { fix } = l;
  const worked = fix.sessions > 1 ? ` (worked in ${fix.sessions} sessions)` : "";
  const run = l.trigger ? exp.factName(l.trigger.run).slice(4) : "";
  switch (fix.kind) {
    case "with": {
      const first = fix.facts.filter((f) => f.startsWith("after:")).map((f) => `\`${f.slice(6)}\``);
      const with_ = fix.facts.filter((f) => !f.startsWith("after:")).map((f) => sayFact(f, true));
      return `What works: ${[...(with_.length ? [`run it ${with_.join(" or ")}`] : []), ...(first.length ? [`run ${first.join(" or ")} first`] : [])].join(", or ")}${worked}.`;
    }
    case "without":
      return `What works: ${WITHOUT[fix.facts[0]] ?? `run it without ${sayFact(fix.facts[0], false)}`}${worked}.`;
    case "first":
      return `What works: run \`${fix.facts[0].slice(4)}\` first, then repeat it${worked}.`;
    case "instead":
      return `Agents then used \`${fix.facts[0].slice(4)}\` instead of \`${run}\`${worked}.`;
    case "told": {
      const [what, example] = fix.facts;
      const how = `${sentence(what)}${example ? ` Example: \`${example}\`.` : ""}`;
      return fix.sessions ? `What works: ${how} Seen to work in ${fix.sessions} session${fix.sessions > 1 ? "s" : ""}.` : `An agent's advice, not proven yet: ${how}`;
    }
    case "advice":
      return `The tool itself says: "${bare(fix.facts[0])}".`;
    default:
      return "The fix is not known yet.";
  }
}

/** What to do instead of each shape. */
const WITHOUT: Record<string, string> = {
  "shape:command kept in a variable": "write the command out, or use a function instead of a variable",
  "shape:several arguments kept in one variable": "write the arguments out where they are used",
  "shape:file from another folder": "keep the file inside the project folder and run it from there",
  "shape:unquoted wildcard": "put quotes around the wildcard",
  "shape:several arguments": "run it once per argument",
  "shape:file named without a folder": "say which folder the file is in, such as `./name`",
  "shape:inline script": "put the script in a file and run that",
};

/** Say one fact in words. */
function sayFact(fact: string, preposition: boolean): string {
  const at = fact.indexOf(":");
  const kind = fact.slice(0, at);
  const value = fact.slice(at + 1);
  const p = preposition ? "with " : "";
  switch (kind) {
    case "option":
      return value === "-#" ? `${p}a number as option (like \`-1\`)` : `${p}\`${value}\``;
    case "after":
      return `after \`${value}\``;
    case "env":
      return `${p}\`${value}\` set`;
    case "from":
      return `${preposition ? "from " : ""}\`${value}\``;
    case "through":
      return `${preposition ? "through " : ""}\`${value}\``;
    case "shape":
      return value.startsWith("command kept") ? (preposition ? "from a variable that holds several words" : value) : `${p}${/^[aeiou]/.test(value) ? "an " : /^(?:several|hidden)/.test(value) ? "" : "a "}${value}`;
    case "in":
      return `${preposition ? "in " : ""}\`${value}\``;
    case "file":
      return `${p}a \`${value}\` file`;
    case "word":
      return `${p}\`${value}\``;
    default:
      return `${p}${value}`;
  }
}
