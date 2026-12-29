// Replays masked actions through the learning core in time order and scores its
// warnings with the referee.
//
//   node bench/replay/run.mjs <actions.jsonl> <studied|unseen> [private report.json]
/* global console, performance, process */
import { readFileSync, writeFileSync } from "node:fs";
import { loadCore } from "./load.mjs";
import { repeatFailures, score } from "./referee.mjs";

const [file, mode, out] = process.argv.slice(2);
const DELAY_MS = 2 * 60_000;
const { learner: mod } = await loadCore({ learner: "learning/learner.ts" });
const actions = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const learner = new mod.Learner(JSON.parse(process.env.LEARNER ?? "{}"));

const queue = [
  ...actions.map((a) => ({ at: a.startedAt, start: true, a })),
  ...actions.map((a) => ({ at: a.endedAt + DELAY_MS, start: false, a })),
].sort((x, y) => x.at - y.at || Number(x.start) - Number(y.start));

const warnings = [];
const shown = new Map();
const everSpoke = new Map();
const verdicts = {};
const surprise = { worked: [0, 0], mistake: [0, 0] };
let sameSession = 0;
let leaks = 0;
const byId = new Map(actions.map((a) => [a.id, a]));
const began = Date.now();
let slowest = 0;
for (const { start, a } of queue) {
  if (start) {
    const t = performance.now();
    const got = learner.advise(a);
    slowest = Math.max(slowest, performance.now() - t);
    if (!got.length) continue;
    shown.set(
      a.id,
      got.map((w) => {
        const l = learner.lesson(w.lessonId);
        everSpoke.set(w.lessonId, { ...l, trigger: undefined });
        // Shown in a project although everything it was learned from is another's.
        if (!l.evidence.some((id) => byId.get(id).project === a.project) && new Set(l.evidence.map((id) => byId.get(id).project)).size === 1) leaks++;
        const others = new Set(l.evidence.map((id) => byId.get(id).session).filter((s) => s !== a.session));
        return { ...w, otherSessions: others.size };
      }),
    );
  } else {
    const seen = learner.observe(a);
    verdicts[`${a.report}/${seen.verdict}`] = (verdicts[`${a.report}/${seen.verdict}`] ?? 0) + 1;
    if (surprise[seen.verdict]) (surprise[seen.verdict][0] += seen.surprise), surprise[seen.verdict][1]++;
    for (const w of shown.get(a.id) ?? []) {
      // What the session itself could remember earns nothing.
      if (w.otherSessions === 0) sameSession++;
      else warnings.push({ eventId: a.id, lessonId: w.lessonId, text: w.text, sameCause: learner.showsCause(a.id, w.lessonId) });
    }
  }
}
const events = actions.map((a) => ({ ...a, outcome: a.report }));
const repeats = repeatFailures(events, mode);
const result = score(events, warnings, repeats);
const lessons = learner.lessons();
const kept = lessons.filter((l) => l.stage === "confirmed" || everSpoke.has(l.id));
console.log(result);
console.log({
  verdicts,
  averageSurprise: Object.fromEntries(Object.entries(surprise).map(([k, [s, n]]) => [k, +(s / Math.max(1, n)).toFixed(3)])),
  lessonsKept: kept.length,
  quiet: lessons.filter((l) => l.stage === "quiet").length,
  tentative: lessons.filter((l) => l.stage === "tentative").length,
  droppedSameSession: sameSession,
  shownInWrongProject: leaks,
  slowestAdviceMs: +slowest.toFixed(2),
  seconds: Math.round((Date.now() - began) / 1000),
});
if (out) {
  writeFileSync(out, JSON.stringify({ result, kept: kept.map((l) => ({ ...l, trigger: undefined })), warnings, repeats: [...repeats] }, null, 1), { mode: 0o600 });
}
