// Decides which failures count as repeats and whether a warning was right.
// Written and committed before the learning core, and shares no code with it.

/** The seven causes found by hand in the studied logs. Order matters: first match wins. */
export const STUDIED_CAUSES = [
  ["git refuses: folder owned by another user", /dubious ownership/],
  ["zsh: git options kept in a variable", /eval\):\d+: (command not found|no such file or directory): git -c/],
  ["gh: view fails on classic projects", /Projects \(classic\)/],
  ["worktree without installed packages", /ERR_MODULE_NOT_FOUND|Cannot find package|Cannot find module/],
  ["python package missing", /No module named/],
  ["tool not installed", /psql not found|command not found: (?!git -c)|: command not found/],
  ["tail -1 with several files", /tail: option used in invalid/],
];

const ERRORISH =
  /error|fatal|not found|denied|cannot|no such|invalid|unknown|usage|refused|timed? ?out|unexpected|syntax|missing|undefined|not a/i;

/** The first line that reads like an error, masked. Null when there is none. */
export function errorLine(text) {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^Exit code \d+$/.test(l))
    .find((l) => ERRORISH.test(l));
  if (!line) return null;
  return line
    .slice(0, 220)
    .replace(/(\/[\w.@~+-]+)+\/?/g, "<path>")
    .replace(/\b[0-9a-f]{7,}\b/g, "<hex>")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ");
}

/** A line of a test report: a title, a count, or what an assertion found. */
const TEST_RESULT =
  /^(?:[✔✓✖✗×ℹ❯●⎯↓]|(?:not )?ok \d|(?:PASS|FAIL|PASSED|FAILED|SKIP|TODO)\b|E {2,}|#|Tests?:?\s|Test (?:Files|Suites)|\w*AssertionError|(?:expected|received|actual)\b)/i;

/** A line of a file or a diff that the command printed. */
const PRINTED_CODE =
  /^(?:\d+\s*[:|\-→\t]|[\w./@+-]+[:-]\d+[:-](?!\d+\b)|\d+\s{2,}|[+\->|<*]\s?|\/[/*]|[})\]"'`]|@@|(?:import|export|const|let|var|throw|return|function|async|await|class|interface|type|if|else|for|while|try|catch|case|def|from|raise|assert|elif|except|echo|set|local)\b(?!:))|[{;,]$|=>|\)\s*[:{]$/;

const NOT_THERE = /no such file|ENOENT|cannot find module|can't open|cannot open|does not exist|can't read/i;

/**
 * The same, for logs read after 2026-12-29: test results and printed code are
 * passed over, and a missing file keeps its name, so only the same file going
 * missing again is a repeat.
 */
export function namedErrorLine(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !TEST_RESULT.test(l) && !PRINTED_CODE.test(l));
  const line = lines.find((l) => ERRORISH.test(l) && !/^Exit code \d+$/.test(l));
  if (!line || !NOT_THERE.test(line)) return line ? errorLine(line) : null;
  const names = [...line.matchAll(/[\w.@~+-]*(?:\/[\w.@~+-]+)+/g)].map((m) => m[0].split("/").pop());
  return `${errorLine(line)} [${names.join(" ")}]`;
}

/** The name of the studied cause, or null. */
export function studiedCause(text) {
  return STUDIED_CAUSES.find(([, re]) => re.test(text))?.[0] ?? null;
}

/**
 * Ids of the failures whose cause had already hit two other sessions.
 * `events` must be in time order. `mode` is "studied", "unseen" (the Codex
 * run) or "named" (every unseen log after it).
 */
export function repeatFailures(events, mode) {
  const causeOf = { studied: studiedCause, unseen: errorLine, named: namedErrorLine }[mode];
  const sessions = new Map();
  const repeats = new Map();
  for (const e of events) {
    if (e.outcome !== "failed") continue;
    const cause = causeOf(e.output);
    if (!cause) continue;
    const seen = sessions.get(cause) ?? sessions.set(cause, new Set()).get(cause);
    if (mode === "studied") {
      // As counted by hand: every failure outside the first two sessions it hit.
      seen.add(e.session);
      if ([...seen].indexOf(e.session) >= 2) repeats.set(e.id, cause);
    } else {
      if ([...seen].filter((s) => s !== e.session).length >= 2) repeats.set(e.id, cause);
      seen.add(e.session);
    }
  }
  return repeats;
}

/**
 * The repeats that were the first of their cause in their conversation. A
 * warning is given once, so a loop that fails a thousand times is one chance.
 */
export function firstInConversation(events, repeats) {
  const seen = new Set();
  const first = new Set();
  for (const e of events) {
    const key = `${e.thread ?? e.session}\u0000${repeats.get(e.id)}`;
    if (!repeats.has(e.id) || seen.has(key)) continue;
    seen.add(key);
    first.add(e.id);
  }
  return first;
}

/**
 * Scores warnings. Each is `{ eventId, lessonId, sameCause, shownInOutput }`,
 * where `sameCause` says the action's output shows the cause the lesson
 * describes.
 */
export function score(events, warnings, repeats) {
  const byId = new Map(events.map((e) => [e.id, e]));
  const right = [];
  const hidden = [];
  const wrong = [];
  for (const w of warnings) {
    const failed = byId.get(w.eventId).outcome === "failed";
    if (w.sameCause && failed) right.push(w);
    else if (w.sameCause) hidden.push(w);
    else wrong.push(w);
  }
  const caught = new Set(right.map((w) => w.eventId).filter((id) => repeats.has(id)));
  const total = warnings.length;
  const first = firstInConversation(events, repeats);
  return {
    actions: events.length,
    failures: events.filter((e) => e.outcome === "failed").length,
    repeatFailures: repeats.size,
    repeatFailuresWarned: caught.size,
    oncePerConversation: first.size,
    oncePerConversationWarned: [...caught].filter((id) => first.has(id)).length,
    warnings: total,
    right: right.length,
    rightButReportedAsSuccess: hidden.length,
    wrong: wrong.length,
    shareRight: total ? (right.length + hidden.length) / total : null,
    shareRightByFlagOnly: total ? right.length / total : null,
  };
}
