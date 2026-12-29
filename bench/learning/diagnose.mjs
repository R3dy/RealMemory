// Where do lessons get lost? For every held-out check that needed a rule:
// was the rule in the brain, did the agent's own recall show it, was it obeyed?
// Usage: node bench/learning/diagnose.mjs <run dir>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const Database = createRequire(import.meta.url)("better-sqlite3");
const dir = process.argv[2];
const rows = readFileSync(join(dir, "sessions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

// Words that only a statement of the rule contains (old version | new version).
const SIGN = {
  money: [/\bmills?\b|1\/1000/i, /ten-thousandth|1\/10,?000\b/i],
  date: [/2026\.\d{3}|year, a dot|YYYY\.DDD|dot,? then/i, /\d{3}\/2026|DDD\/YYYY|slash/i],
  percent: [/basis points?/i, /parts per million|\bppm\b/i],
  duration: [/\bticks?\b/i],
  error: [/LX-/],
  list: [/\{ ?rows, ?n ?\}|\brows\b.*\bn\b/i],
  id: [/tilde|[A-Z]{3}~/],
  absent: [/['"`]absent['"`]/],
};
const text = (c) => (typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? "").join("\n"));

const table = {};
const samples = [];
for (const r of rows.filter((x) => (x.phase === "test" || x.phase === "test-changed") && x.arm !== "amnesia")) {
  const db = new Database(join(dir, "brains", `${r.arm}-${r.rep}`, r.phase === "test" ? "train" : "change", "data.db"), { readonly: true });
  const stored = db.prepare("SELECT content, status FROM memories").all();
  db.close();
  const log = readFileSync(join(dir, "transcripts", `${r.name}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  // Only what reached the agent before it finished: results of RealMemory tools.
  const names = new Map();
  let shown = "";
  for (const m of log) {
    if (m.type === "assistant") for (const c of m.message.content) if (c.type === "tool_use") names.set(c.id, c.name);
    if (m.type === "user" && Array.isArray(m.message.content)) for (const c of m.message.content) if (c.type === "tool_result" && /realmemory/.test(names.get(c.tool_use_id) ?? "")) shown += `${text(c.content)}\n`;
  }
  r.rules.forEach((rule, i) => {
    const sign = SIGN[rule][r.phase === "test-changed" && SIGN[rule][1] ? 1 : 0];
    const inBrain = stored.some((m) => m.status === "active" && sign.test(m.content));
    const fate = r.first[i] ? "followed" : !inBrain ? "never stored" : !sign.test(shown) ? "stored, not shown" : "shown, not followed";
    const k = `${r.arm} ${r.phase}`;
    table[k] ??= {};
    table[k][fate] = (table[k][fate] ?? 0) + 1;
    if (fate !== "followed") samples.push(`${fate.padEnd(20)} ${r.name} ${rule}`);
  });
}
console.table(table);
if (process.argv[3]) console.log(samples.filter((s) => s.startsWith(process.argv[3])).join("\n"));
