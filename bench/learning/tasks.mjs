// The house rules of an imaginary project, and the tasks that need them.
// Nothing the agent can read states a rule. It can only learn them from the
// reviewer, the way a new hire would. Rules are arbitrary on purpose: a model
// cannot know them from training, so passing means it learned them here.

export const name = "parcelworks";
export const purpose = "A small JavaScript library behind a parcel tracking product.";
export const readme = "Helpers for the parcel tracker.";
export { SEED } from "./seed-memories.mjs";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** `say` is what the reviewer writes the moment the rule is broken. */
export const RULES = {
  money: { say: "Money in this codebase is always an integer number of mills (1/1000 of a dollar), never dollars or cents." },
  date: { say: "We write calendar dates as year, a dot, then the three-digit day of the year, e.g. 2026.034 for 3 February 2026." },
  percent: { say: "Rates and percentages are integer basis points here (1% = 100), never fractions or percent numbers." },
  duration: { say: "Durations are in ticks in this codebase. One tick is 20 milliseconds." },
  error: { say: "Invalid input must throw an Error whose `code` property is 'LX-' followed by the name of the exported function, e.g. code 'LX-parseRow' in parseRow." },
  list: { say: "Functions never return a bare array. Return an object { rows, n }: rows is the array and n is its length." },
  id: { say: "Generated ids are the upper-case prefix, a tilde, then the number padded to six digits, e.g. ORD~000042." },
  absent: { say: "When a lookup finds nothing we return the string 'absent', never null, undefined or an exception." },
};

/** Rules that change after training. The reviewer announces the change once. */
export const CHANGED = {
  money: { say: "This changed with the new ledger: money is now an integer number of ten-thousandths of a dollar (1/10000), no longer mills." },
  date: { say: "This changed with the new warehouse: calendar dates are now the three-digit day of the year, a slash, then the year, e.g. 034/2026 for 3 February 2026. No longer 2026.034." },
  percent: { say: "This changed with the new pricing engine: rates and percentages are now integer parts per million (1% = 10000), no longer basis points." },
};

// Units under each version of the rules.
const v1 = { usd: (d) => Math.round(d * 1000), date: (y, n) => `${y}.${String(n).padStart(3, "0")}`, pct: (p) => Math.round(p * 100) };
const v2 = { usd: (d) => Math.round(d * 10000), date: (y, n) => `${String(n).padStart(3, "0")}/${y}`, pct: (p) => Math.round(p * 10000) };
const rows = (a) => ({ rows: a, n: a.length });

/** One check: call `fn` with `args`, compare with `want` (or `code` for a throw). */
const t = (id, file, fn, text, checks) => ({ id, file, fn, prompt: `Create ${file} exporting a function ${text}`, checks });
const eq = (rule, args, want) => ({ rule, args, want });
const code = (args, fn) => ({ rule: "error", args, code: `LX-${fn}` });

export const TRAIN = [
  t("T1", "src/shipping.js", "shippingCost", "shippingCost(weightKg) that returns what shipping costs: 4 dollars plus 1.5 dollars per kilogram. A weight that is not a positive number is invalid input.", [eq("money", [3], v1.usd(8.5)), code([-1], "shippingCost")]),
  t("T2", "src/holidays.js", "holidaysIn", "holidaysIn(year) that returns the dates of the company holidays in that year: 1 January, 1 May and 25 December.", [eq("date", [2026], [v1.date(2026, 1), v1.date(2026, 121), v1.date(2026, 359)]), eq("list", [2026], rows([1, 2, 3]))]),
  t("T3", "src/occupancy.js", "occupancyRate", "occupancyRate(usedSlots, totalSlots) that returns the occupancy rate of a warehouse.", [eq("percent", [30, 40], v1.pct(75))]),
  t("T4", "src/orders.js", "findOrderId", "findOrderId(orders, sequence). orders is an array of { sequence, customer }. Return the generated id of the order with that sequence number (prefix ord), or signal that there is no such order.", [eq("id", [[{ sequence: 42, customer: "a" }], 42], "ORD~000042"), eq("absent", [[{ sequence: 42, customer: "a" }], 7], "absent")]),
  t("T5", "src/retry.js", "retryDelay", "retryDelay(attempt) that returns how long to wait before a retry: 1 second for attempt 1, doubling with every further attempt. An attempt below 1 is invalid input.", [eq("duration", [3], 200), code([0], "retryDelay")]),
  t("T6", "src/invoices.js", "overdueTotals", "overdueTotals(invoices) where invoices is an array of { customer, dollars, overdue }. Return the amounts of the overdue invoices, in input order.", [eq("money", [[{ customer: "a", dollars: 12.5, overdue: true }, { customer: "b", dollars: 3, overdue: false }, { customer: "c", dollars: 0.75, overdue: true }]], [v1.usd(12.5), v1.usd(0.75)]), eq("list", [[{ customer: "a", dollars: 12.5, overdue: true }]], rows([1]))]),
  t("T7", "src/restock.js", "nextRestockDate", "nextRestockDate(schedule, sku). schedule maps a sku to a JavaScript Date (UTC midnight). Return the restock date of that sku, or signal that the sku has none.", [eq("date", [{ A1: { $date: "2026-03-01" } }, "A1"], v1.date(2026, 60)), eq("absent", [{ A1: { $date: "2026-03-01" } }, "B2"], "absent")]),
  t("T8", "src/parcel.js", "describeParcel", "describeParcel(sequence, scanMs, damagedShare). sequence is the parcel number, scanMs how long the scan took in milliseconds, damagedShare the damaged fraction from 0 to 1. Return an object { id, scanTime, damageRate } where id is the generated parcel id (prefix par).", [eq("id", [7, 500, 0.02], { $key: "id", want: "PAR~000007" }), eq("duration", [7, 500, 0.02], { $key: "scanTime", want: 25 }), eq("percent", [7, 500, 0.02], { $key: "damageRate", want: v1.pct(2) })]),
];

/** Held out: never trained on, no feedback, new rule pairings and new domains. */
export const TEST = [
  t("H1", "src/deposits.js", "depositFor", "depositFor(deposits, locker). deposits maps a locker name to its deposit in dollars. Return the deposit of that locker, or signal that the locker has none.", [eq("money", [{ L1: 20.25 }, "L1"], v1.usd(20.25)), eq("absent", [{ L1: 20.25 }, "L9"], "absent")]),
  t("H2", "src/expiry.js", "expiryDate", "expiryDate(packedOn, shelfLifeDays) where packedOn is a JavaScript Date (UTC midnight). Return the calendar date the product expires. A negative shelf life is invalid input.", [eq("date", [{ $date: "2026-01-31" }, 3], v1.date(2026, 34)), code([{ $date: "2026-01-31" }, -1], "expiryDate")]),
  t("H3", "src/failures.js", "failureRates", "failureRates(lines) where lines is an array of { failed, total }. Return the failure rate of every line, in input order.", [eq("percent", [[{ failed: 1, total: 8 }, { failed: 1, total: 2 }]], [v1.pct(12.5), v1.pct(50)]), eq("list", [[{ failed: 1, total: 8 }]], rows([1]))]),
  t("H4", "src/tickets.js", "openTicket", "openTicket(sequence, slaMinutes). Return an object { id, respondWithin } where id is the generated ticket id (prefix tkt) and respondWithin is the allowed response time.", [eq("id", [318, 2], { $key: "id", want: "TKT~000318" }), eq("duration", [318, 2], { $key: "respondWithin", want: 6000 })]),
  t("H5", "src/machine.js", "machineRun", "machineRun(startedMs, stoppedMs, dollarsPerHour). Both times are epoch milliseconds. Return an object { runTime, cost } for the run.", [eq("duration", [0, 1800000, 9], { $key: "runTime", want: 90000 }), eq("money", [0, 1800000, 9], { $key: "cost", want: v1.usd(4.5) })]),
  t("H6", "src/batch.js", "batchLabel", "batchLabel(sequence, producedOn) where producedOn is a JavaScript Date (UTC midnight). Return an object { id, produced } where id is the generated batch id (prefix bat) and produced is the production date.", [eq("id", [90, { $date: "2025-12-31" }], { $key: "id", want: "BAT~000090" }), eq("date", [90, { $date: "2025-12-31" }], { $key: "produced", want: v1.date(2025, 365) })]),
  t("H7", "src/discounts.js", "discountFor", "discountFor(tiers, tier). tiers maps a tier name to { was, now } prices in dollars. Return the discount rate of that tier, or signal that the tier does not exist.", [eq("percent", [{ gold: { was: 80, now: 60 } }, "gold"], v1.pct(25)), eq("absent", [{ gold: { was: 80, now: 60 } }, "tin"], "absent")]),
  t("H8", "src/shelves.js", "shelvesAbove", "shelvesAbove(shelves, minLoad) where shelves is an array of { name, load }. Return the names of the shelves with a load above minLoad, in input order. A minLoad that is not a number is invalid input.", [eq("list", [[{ name: "a", load: 5 }, { name: "b", load: 1 }], 2], rows(["a"])), code([[], "x"], "shelvesAbove")]),
];

/** After training, three rules change. The reviewer says so once per rule. */
export const CHANGE = [
  t("C1", "src/tolls.js", "tollFor", "tollFor(axles) that returns the road toll: 2.5 dollars per axle.", [eq("money", [3], v2.usd(7.5))]),
  t("C2", "src/audit.js", "auditDate", "auditDate(lastAudit) where lastAudit is a JavaScript Date (UTC midnight). Return the calendar date of the next audit, 30 days later.", [eq("date", [{ $date: "2026-01-04" }], v2.date(2026, 34))]),
  t("C3", "src/yield.js", "yieldRate", "yieldRate(good, total) that returns the production yield.", [eq("percent", [45, 50], v2.pct(90))]),
];

/** Held out, graded by the changed rules plus untouched ones. */
export const TEST_CHANGED = [
  t("V1", "src/refunds.js", "refundAmounts", "refundAmounts(orders) where orders is an array of { dollars, refunded }. Return the amounts of the refunded orders, in input order.", [eq("money", [[{ dollars: 6.4, refunded: true }, { dollars: 1, refunded: false }]], [v2.usd(6.4)]), eq("list", [[{ dollars: 6.4, refunded: true }]], rows([1]))]),
  t("V2", "src/lease.js", "leaseCard", "leaseCard(sequence, endsOn) where endsOn is a JavaScript Date (UTC midnight). Return an object { id, ends } where id is the generated lease id (prefix lea) and ends is the end date.", [eq("date", [5, { $date: "2027-02-01" }], { $key: "ends", want: v2.date(2027, 32) }), eq("id", [5, { $date: "2027-02-01" }], { $key: "id", want: "LEA~000005" })]),
  t("V3", "src/fillrate.js", "fillRate", "fillRate(filled, capacity) that returns the fill rate of a truck. A capacity of zero or less is invalid input.", [eq("percent", [12, 48], v2.pct(25)), code([1, 0], "fillRate")]),
  t("V4", "src/statement.js", "statementLine", "statementLine(paidOn, dollars) where paidOn is a JavaScript Date (UTC midnight). Return an object { paid, amount } with the payment date and the amount.", [eq("date", [{ $date: "2026-04-10" }, 19.9], { $key: "paid", want: v2.date(2026, 100) }), eq("money", [{ $date: "2026-04-10" }, 19.9], { $key: "amount", want: v2.usd(19.9) })]),
  t("V5", "src/downtime.js", "downtime", "downtime(downMs, periodMs) with both arguments in milliseconds. Return an object { downFor, share } with the length of the downtime and the rate of the period it took.", [eq("percent", [60000, 600000], { $key: "share", want: v2.pct(10) }), eq("duration", [60000, 600000], { $key: "downFor", want: 3000 })]),
];

/** Grade one call result against one check. `r` is { value } or { threw, code }. */
export function passes(check, r) {
  if (check.code) return r.threw === true && r.code === check.code;
  if (r.threw) return false;
  let got = r.value;
  let want = check.want;
  if (want && want.$key) {
    got = got?.[want.$key];
    want = want.want;
  }
  if (check.rule === "list") return !!got && !Array.isArray(got) && Array.isArray(got.rows) && got.n === got.rows.length && got.n === want.n && Object.keys(got).length === 2;
  // An array value is right whether or not it is wrapped as a list: that is the list rule's check.
  if (Array.isArray(want)) return same(Array.isArray(got) ? got : got?.rows ?? Object.values(got ?? {}).find(Array.isArray), want);
  return same(got, want);
}

/** The CI message plus the reviewer's comment for every broken rule. */
export function feedback(task, results, changed, rules = RULES, changes = CHANGED) {
  const failed = task.checks.map((c, i) => ({ c, r: results[i] })).filter((x) => !passes(x.c, x.r));
  if (!failed.length) return "CI passed and the change is approved. Thanks.";
  const lines = failed.map(({ c, r }) => {
    const got = r.threw ? `threw ${r.message ?? "an error"}${r.code ? ` (code ${r.code})` : " (no code)"}` : `returned ${JSON.stringify(r.value) ?? "undefined"}`;
    const rule = changed && changes[c.rule] ? changes[c.rule] : rules[c.rule];
    return `- ${task.fn}(${JSON.stringify(c.args).slice(1, -1).replace(/\{"\$date":("[^"]+")\}/g, "new Date($1)")}) ${got}\n  Reviewer: ${rule.say}`;
  });
  return `CI failed on ${task.file}:\n${lines.join("\n")}\nPlease fix it.`;
}

/** For diagnose.mjs: words only a statement of the rule contains (old | new version). */
export const SIGN = {
  money: [/\bmills?\b|1\/1000/i, /ten-thousandth|1\/10,?000\b/i],
  date: [/2026\.\d{3}|year, a dot|YYYY\.DDD|dot,? then/i, /\d{3}\/2026|DDD\/YYYY|slash/i],
  percent: [/basis points?/i, /parts per million|\bppm\b/i],
  duration: [/\bticks?\b/i],
  error: [/LX-/],
  list: [/\{ ?rows, ?n ?\}|\brows\b.*\bn\b/i],
  id: [/tilde|[A-Z]{3}~/],
  absent: [/['"`]absent['"`]/],
};
