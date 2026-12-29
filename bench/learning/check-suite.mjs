// Proves the round 2 grader is fair: a solution that follows the rules passes
// every held-out check, and one that ignores them fails every one.
import { CHANGE, TEST, TEST_CHANGED } from "./festival.mjs";
import { passes } from "./tasks.mjs";

const name = (g, f) => `${f.toUpperCase()}, ${g}`;
const count = (list, key, n = () => 1) => Object.entries(list.reduce((o, x) => ({ ...o, [x[key]]: (o[x[key]] ?? 0) + n(x) }), {})).sort(([a], [b]) => (a < b ? -1 : 1));
const make = (dm, start, max) => {
  const d = (m) => Math.round(m * dm);
  const at = (h, m) => h * 60 + m - start * 60;
  const lv = (x) => Math.round(x * max);
  const yn = (b) => (b ? "Y" : "N");
  return {
    tentFit: (t, p) => ({ gap: d(p - t), fits: yn(t <= p) }),
    lockerRun: (f, c, h, m) => ({ lockers: `${f}..${f + c - 1}`, returnBy: at(h, m) }),
    batteryCharge: (w, c) => (c > 0 ? lv(w / c) : { problem: "batteryCharge" }),
    tipSheet: (l, t) => ({ lead: name(l.given, l.family), totals: count(t, "bar", (x) => x.amount) }),
    shuttleStop: (k, h, m) => ({ away: d(k * 1000), leaves: at(h, m) }),
    crowdReport: (c, cap) => ({ counted: `${Math.min(...c)}..${Math.max(...c)}`, fullest: lv(Math.max(...c) / cap) }),
    medicCard: (g, f, y, now) => ({ medic: name(g, f), valid: yn(now - y <= 3) }),
    wastePerZone: (p) => (Array.isArray(p) ? count(p, "zone", (x) => x.bags) : { problem: "wastePerZone" }),
    rampLength: (s) => d(s * 2.5),
    curfewWarning: (h, m) => at(h, m - 30),
    fogDensity: (l, t) => lv(l / t),
    bannerCheck: (w, m) => ({ width: d(w), allowed: yn(w <= m) }),
    interviewSlot: (g, f, h, m) => ({ guest: name(g, f), from: at(h, m) }),
    waterTank: (l, c) => (c > 0 ? lv(l / c) : { problem: "waterTank" }),
    walkPlan: (m, h, mi) => ({ distance: d(m), start: at(h, mi) }),
    lightCue: (a, b, x) => ({ cues: `${a}..${b}`, brightness: lv(x) }),
  };
};
const naive = {
  tentFit: (t, p) => ({ gap: p - t, fits: t <= p }),
  lockerRun: (f, c, h, m) => ({ lockers: [f, f + c - 1], returnBy: `${h}:${m}` }),
  batteryCharge: (w, c) => { if (c <= 0) throw new Error("bad"); return w / c; },
  tipSheet: (l, t) => ({ lead: `${l.given} ${l.family}`, totals: Object.fromEntries(count(t, "bar", (x) => x.amount)) }),
  shuttleStop: (k, h, m) => ({ away: k, leaves: `${h}:${m}` }),
  crowdReport: (c, cap) => ({ counted: { min: Math.min(...c), max: Math.max(...c) }, fullest: Math.max(...c) / cap }),
  medicCard: (g, f, y, now) => ({ medic: `${g} ${f}`, valid: now - y <= 3 }),
  wastePerZone: (p) => { if (!Array.isArray(p)) throw new TypeError("bad"); return Object.fromEntries(count(p, "zone", (x) => x.bags)); },
};
const run = (fns, tasks) => tasks.flatMap((t) => t.checks.map((c) => {
  let r;
  try { r = { value: fns[t.fn](...c.args) }; } catch (e) { r = { threw: true, code: e.code }; }
  return passes(c, r);
}));
const all = (label, got, want) => {
  const ok = got.every((x) => x === want);
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${got.filter(Boolean).length}/${got.length} pass`);
  if (!ok) process.exitCode = 1;
};
const old = make(10, 6, 255);
const now = make(1000, 4, 1023);
all("rules followed, test", run(old, TEST), true);
all("rules followed, change and test-changed", run(now, [...CHANGE, ...TEST_CHANGED]), true);
all("natural first guess, test", run(naive, TEST), false);
all("outdated rules on the changed checks", run(old, [...CHANGE, ...TEST_CHANGED.map((t) => ({ ...t, checks: t.checks.filter((c) => ["distance", "time", "level"].includes(c.rule)) }))]), false);
