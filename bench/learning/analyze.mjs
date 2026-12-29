// Computes every number in the report from sessions.jsonl. No other input.
import { readFileSync } from "node:fs";
import * as festival from "./festival.mjs";
import * as parcels from "./tasks.mjs";

const CHANGED = { ...parcels.CHANGED, ...festival.CHANGED };

const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").map((l) => JSON.parse(l));
const arms = ["amnesia", "before", "after"].filter((a) => rows.some((r) => r.arm === a));
const reps = [...new Set(rows.map((r) => r.rep))].sort((a, b) => a - b);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const pct = (x) => (Number.isNaN(x) ? "n/a" : `${(100 * x).toFixed(1)}%`);
const p3 = (x) => x.toFixed(4);

/** First-try results as { task, rule, ok } for the checks that `keep` accepts. */
const checks = (arm, rep, phase, keep = () => true) =>
  rows
    .filter((r) => r.arm === arm && r.rep === rep && phase.split("+").includes(r.phase))
    .flatMap((r) => r.rules.map((rule, i) => ({ task: r.task, rule, ok: r.first[i] ? 1 : 0 })))
    .filter(keep);
const isChanged = (c) => c.rule in CHANGED;

/** Exact two-sided sign-flip test. The unit is a replicate: one independent brain. */
function signFlip(d) {
  const obs = Math.abs(mean(d));
  let hit = 0;
  for (let m = 0; m < 2 ** d.length; m++) {
    if (Math.abs(mean(d.map((x, i) => ((m >> i) & 1 ? -x : x)))) >= obs - 1e-12) hit++;
  }
  return hit / 2 ** d.length;
}

/** 95% interval resampling replicates and tasks together, seeded. */
function interval(a, b, phase, keep) {
  let x = 0x9e3779b9;
  const rnd = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 2 ** 32;
  };
  const pick = (l) => l.map(() => l[Math.floor(rnd() * l.length)]);
  const cell = new Map();
  for (const arm of [a, b])
    for (const rep of reps)
      for (const c of checks(arm, rep, phase, keep)) {
        const k = `${arm}|${rep}|${c.task}`;
        cell.set(k, [...(cell.get(k) ?? []), c.ok]);
      }
  const tasks = [...new Set([...cell.keys()].map((k) => k.split("|")[2]))];
  const ds = [];
  for (let i = 0; i < 5000; i++) {
    const rs = pick(reps);
    const ts = pick(tasks);
    const of = (arm) => mean(rs.flatMap((r) => ts.flatMap((t) => cell.get(`${arm}|${r}|${t}`) ?? [])));
    ds.push(of(b) - of(a));
  }
  ds.sort((p, q) => p - q);
  return [ds[125], ds[4874]];
}

function compare(title, a, b, phase, keep) {
  if (!arms.includes(a) || !arms.includes(b)) return;
  const of = (arm) => reps.map((r) => mean(checks(arm, r, phase, keep).map((c) => c.ok)));
  const A = of(a);
  const B = of(b);
  const [lo, hi] = interval(a, b, phase, keep);
  const d = B.map((v, i) => v - A[i]);
  const better = d.filter((v) => v > 0).length;
  console.log(title);
  console.log(`  ${a} ${pct(mean(A))}  ->  ${b} ${pct(mean(B))}   gain ${pct(mean(d))} [${pct(lo)}, ${pct(hi)}]   p = ${p3(signFlip(d))}   better in ${better}/${reps.length} replicates`);
}

const spent = rows.reduce((s, r) => s + r.cost, 0);
console.log(`${rows.length} sessions, ${reps.length} replicates per arm, ${rows.filter((r) => r.broken).length} broken, $${spent.toFixed(2)}\n`);
compare("H1 learning: rules followed first try on held-out tasks", "amnesia", "after", "test");
compare("H3 changing its mind: changed rules, held-out tasks", "before", "after", "test-changed", isChanged);
compare("H4 not forgetting: untouched rules after the change", "amnesia", "after", "test-changed", (c) => !isChanged(c));
compare("H5 the release: all held-out checks", "before", "after", "test+test-changed");
console.log("\nSecondary");
compare("changed rules against no retention", "amnesia", "after", "test-changed", isChanged);
compare("learning in the previous release", "amnesia", "before", "test");
compare("learning, previous release against this one", "before", "after", "test");

console.log("\nH2 improving with experience: first-try rate the 1st and 2nd time a rule comes up in training");
const gain = {};
for (const arm of arms) {
  const byRep = reps.map((rep) => {
    const seen = {};
    const at = [[], []];
    const mine = rows.filter((r) => r.arm === arm && r.rep === rep && r.phase === "train").sort((a, b) => a.order - b.order);
    for (const r of mine)
      r.rules.forEach((rule, i) => {
        const n = seen[rule] ?? 0;
        seen[rule] = n + 1;
        at[n]?.push(r.first[i] ? 1 : 0);
      });
    return at.map(mean);
  });
  gain[arm] = byRep.map(([x, y]) => y - x);
  console.log(`  ${arm.padEnd(8)} 1st ${pct(mean(byRep.map((x) => x[0])))}   2nd ${pct(mean(byRep.map((x) => x[1])))}`);
}
if (gain.after && gain.amnesia) {
  const d = gain.after.map((x, i) => x - gain.amnesia[i]);
  console.log(`  after minus amnesia: gain ${pct(mean(d))}, p = ${p3(signFlip(d))}`);
}

console.log("\nLearning curve: first-try rate by training session");
for (const arm of arms) {
  const at = (o) => rows.filter((r) => r.arm === arm && r.phase === "train" && r.order === o).flatMap((r) => r.first.map(Number));
  console.log(`  ${arm.padEnd(8)} ${Array.from({ length: 8 }, (_, o) => pct(mean(at(o))).padStart(6)).join(" ")}`);
}

console.log("\nHeld-out tasks fully right first try");
for (const phase of ["test", "test-changed"]) {
  const whole = (a) => pct(mean(rows.filter((r) => r.arm === a && r.phase === phase).map((r) => (r.first.every(Boolean) ? 1 : 0))));
  console.log(`  ${phase.padEnd(13)} ${arms.map((a) => `${a} ${whole(a)}`).join("   ")}`);
}

console.log("\nBy rule, held-out first try (test | test-changed)");
for (const rule of [...new Set(rows.flatMap((r) => r.rules))].sort()) {
  const of = (a, ph) => pct(mean(reps.flatMap((r) => checks(a, r, ph, (c) => c.rule === rule).map((c) => c.ok))));
  console.log(`  ${rule.padEnd(9)} ${arms.map((a) => `${a} ${of(a, "test")} | ${of(a, "test-changed")}`).join("    ")}`);
}

console.log("\nCost of a held-out session");
for (const a of arms) {
  const t = rows.filter((r) => r.arm === a && r.phase === "test");
  console.log(`  ${a.padEnd(8)} $${mean(t.map((r) => r.cost)).toFixed(4)}   ${mean(t.map((r) => r.outputTokens)).toFixed(0)} output tokens   ${mean(t.map((r) => r.tools.length)).toFixed(1)} tool calls`);
}
