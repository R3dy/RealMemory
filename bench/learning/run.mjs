// Learning experiment: real agents, fresh process per session, one brain per
// replicate. See README.md for the protocol.
import { execFile, spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { seedBrain } from "./seed.mjs";
import * as festival from "./festival.mjs";
import * as parcels from "./tasks.mjs";
import { feedback, passes } from "./tasks.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({
  options: {
    out: { type: "string" },
    before: { type: "string" }, // checkout of the release to compare with (src/, dist/, node_modules/)
    after: { type: "string", default: join(here, "..", "..") },
    arms: { type: "string", default: "amnesia,before,after" },
    reps: { type: "string", default: "6" },
    first: { type: "string", default: "1" },
    jobs: { type: "string", default: "6" },
    model: { type: "string", default: "claude-haiku-5-5" },
    "model-cache": { type: "string", default: join(homedir(), ".opencode", "realmemory") },
    port: { type: "string", default: "21400" },
    suite: { type: "string", default: "parcels" },
    smoke: { type: "boolean", default: false },
  },
});
if (!args.out) throw new Error("Usage: node bench/learning/run.mjs --out <dir> --before <checkout>");
const suite = { parcels, festival }[args.suite];
if (!suite) throw new Error("--suite must be parcels or festival");
const { CHANGE, TEST, TEST_CHANGED, TRAIN } = suite;
const out = resolve(args.out);
const results = join(out, "sessions.jsonl");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// At most `jobs` sessions at a time across all replicates.
let free = Number(args.jobs);
const waiting = [];
const slot = async (fn) => {
  if (free > 0) free--;
  else await new Promise((r) => waiting.push(r));
  try {
    return await fn();
  } finally {
    if (waiting.length) waiting.shift()();
    else free++;
  }
};

let nextPort = Number(args.port);
async function startBrain(dist, home) {
  const port = nextPort++;
  const settings = { version: 1, brainId: "brn_bench", brainName: "bench brain", storagePath: join(home, "data.db"), port, remote: { enabled: false }, embedding: { mode: "local", model: "Xenova/all-MiniLM-L6-v2" }, processing: { provider: "none", model: "" }, maintenance: { enabled: true, intervalHours: 4 }, bridgeAutoStart: false };
  writeFileSync(join(home, "settings.json"), JSON.stringify(settings));
  const env = { ...process.env, REALMEMORY_HOME: home };
  const child = spawn(process.execPath, [join(dist, "bin.js"), "serve", "--port", String(port)], { env, stdio: "ignore" });
  const gone = new Promise((r) => child.on("exit", r));
  for (let i = 0; ; i++) {
    const ok = await fetch(`http://127.0.0.1:${port}/`).then((r) => r.status < 500, () => false);
    if (ok) break;
    if (i > 240 || child.exitCode !== null) throw new Error(`RealMemory did not start on ${port}`);
    await sleep(250);
  }
  return async () => {
    child.kill("SIGTERM");
    const t = setTimeout(() => child.kill("SIGKILL"), 10_000);
    await gone;
    clearTimeout(t);
  };
}

function grade(project, task) {
  const file = join(project, task.file);
  if (!existsSync(file)) return Promise.resolve(task.checks.map(() => ({ threw: true, message: `${task.file} does not exist` })));
  return new Promise((ok) => {
    // The agent's code runs with read access to the checkout and nothing else.
    const argv = ["--permission", `--allow-fs-read=${project}`, `--allow-fs-read=${here}`, join(here, "grade.mjs"), file, task.fn, JSON.stringify(task.checks.map((c) => c.args))];
    execFile(process.execPath, argv, { timeout: 15_000, env: {} }, (err, stdout) => {
      const at = stdout.lastIndexOf("@@");
      ok(at === -1 ? task.checks.map(() => ({ threw: true, message: `could not run: ${String(err).slice(0, 200)}` })) : JSON.parse(stdout.slice(at + 2)));
    });
  });
}

/** One agent session. `reply` gets the first turn's results and returns the reviewer's message, or null to end. */
async function agent({ project, home, dist, projectId, prompt, onTurn, log }) {
  const mcp = { mcpServers: { realmemory: { command: process.execPath, args: [join(dist, "bin.js"), "mcp", "--project", projectId], env: { REALMEMORY_HOME: home } } } };
  // No user settings, hooks, skills, plugins, other MCP servers or Claude
  // auto memory: RealMemory is the only thing that outlives a session.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|AI_AGENT|REALMEMORY)/.test(k)));
  Object.assign(env, { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" });
  const child = spawn("claude", ["-p", "--model", args.model, "--setting-sources", "project", "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp), "--tools", "Read,Write,Edit,Glob,Grep", "--allowedTools", "mcp__realmemory", "--permission-mode", "acceptEdits", "--disable-slash-commands", "--no-session-persistence", "--max-budget-usd", "1", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], { cwd: project, env, stdio: ["pipe", "pipe", "pipe"] });
  const say = (text) => child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
  const s = { tools: [], cost: 0, turns: 0, error: null, mcp: null, outputTokens: 0 };
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const timer = setTimeout(() => { s.error = "timeout"; child.kill("SIGKILL"); }, 600_000);
  const exited = new Promise((r) => child.on("exit", r));
  let turn = 0;
  say(prompt);
  for await (const line of createInterface({ input: child.stdout })) {
    appendFileSync(log, line + "\n");
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.type === "system" && m.subtype === "init") s.mcp = m.mcp_servers?.map((x) => `${x.name}:${x.status}`).join(",");
    if (m.type === "assistant") for (const c of m.message.content) if (c.type === "tool_use") s.tools.push({ turn, name: c.name, input: c.name.startsWith("mcp__") ? c.input : undefined });
    if (m.type === "result") {
      s.cost = m.total_cost_usd ?? s.cost;
      s.turns += m.num_turns ?? 0;
      s.outputTokens += m.usage?.output_tokens ?? 0;
      if (m.is_error) s.error = String(m.result ?? m.subtype).slice(0, 300);
      const next = m.is_error ? null : await onTurn(turn);
      turn++;
      if (next) { appendFileSync(log, JSON.stringify({ type: "reviewer", text: next }) + "\n"); say(next); }
      else child.stdin.end();
    }
  }
  await exited;
  clearTimeout(timer);
  if (turn === 0 && !s.error) s.error = `no result: ${stderr.slice(0, 300)}`;
  return s;
}

const prompt = (task) => `${task.prompt}\nFollow this project's conventions. You cannot run code here; CI runs the tests when you finish.`;

async function session({ arm, rep, phase, order, task, state, learn }) {
  const name = `${arm}-${rep}-${phase}-${task.id}`;
  if (finished.has(name)) return; // resuming an interrupted run
  const dist = join(resolve(arm === "before" ? args.before : args.after), "dist");
  for (let attempt = 1; ; attempt++) {
    const work = join(out, "work", name);
    rmSync(work, { recursive: true, force: true });
    const home = join(work, "home");
    const project = join(work, suite.name);
    // Amnesia: the same service and tools on the untouched starting brain.
    cpSync(arm === "amnesia" ? join(out, "seed", "home") : state, home, { recursive: true });
    cpSync(join(out, "seed", suite.name), project, { recursive: true });
    const log = join(out, "transcripts", `${name}.jsonl`);
    rmSync(log, { force: true });
    const graded = [];
    const stop = await startBrain(dist, home);
    let s;
    try {
      s = await agent({
        project, home, dist, projectId, prompt: prompt(task), log,
        onTurn: async (turn) => {
          const r = await grade(project, task);
          graded.push({ results: r, pass: task.checks.map((c, i) => passes(c, r[i])) });
          return learn && turn === 0 ? feedback(task, r, phase === "change", suite.RULES, suite.CHANGED) : null;
        },
      });
    } finally {
      await stop();
    }
    const broken = s.error || !/realmemory:connected/.test(s.mcp ?? "") || graded.length < (learn ? 2 : 1);
    // An outage is not an attempt: wait until the API answers, then redo it.
    const offline = /reach the API|EAI_AGAIN|ECONN|ENOTFOUND|fetch failed/i.test(s.error ?? "");
    if (offline || (s.error === "timeout" && !(await online()))) {
      appendFileSync(join(out, "retries.jsonl"), JSON.stringify({ name, outage: true, error: s.error }) + "\n");
      while (!(await online())) await sleep(15_000);
      attempt--;
      continue;
    }
    if (broken && attempt < 3) {
      appendFileSync(join(out, "retries.jsonl"), JSON.stringify({ name, attempt, error: s.error, mcp: s.mcp, graded: graded.length }) + "\n");
      await sleep(5000);
      continue;
    }
    // Commit what the session left in its brain, then record it.
    if (learn && arm !== "amnesia" && !broken) {
      rmSync(state, { recursive: true, force: true });
      cpSync(home, state, { recursive: true });
    }
    const row = { name, arm, rep, phase, order, task: task.id, rules: task.checks.map((c) => c.rule), first: graded[0]?.pass ?? task.checks.map(() => false), final: graded.at(-1)?.pass ?? null, results: graded[0]?.results, broken: broken || false, ...s };
    appendFileSync(results, JSON.stringify(row) + "\n");
    rmSync(work, { recursive: true, force: true });
    console.log(`${new Date().toISOString().slice(11, 19)} ${name.padEnd(26)} first ${row.first.map((x) => (x ? "+" : "-")).join("")}  $${s.cost.toFixed(3)}${broken ? "  BROKEN " + s.error : ""}`);
    return;
  }
}

const online = () => fetch("https://api.anthropic.com/", { signal: AbortSignal.timeout(10_000) }).then(() => true, () => false);

/** Same training order in every arm of a replicate, different between replicates. */
function shuffled(list, seed) {
  const a = [...list];
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const j = x % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function replicate(arm, rep) {
  const base = join(out, "brains", `${arm}-${rep}`);
  const state = join(base, "now");
  if (!existsSync(state)) cpSync(join(out, "seed", "home"), state, { recursive: true });
  const learnAll = async (phase, tasks) => {
    for (const [order, task] of tasks.entries()) await slot(() => session({ arm, rep, phase, order, task, state, learn: true }));
    const snap = join(base, phase);
    if (!existsSync(snap)) cpSync(state, snap, { recursive: true });
    return snap;
  };
  const testAll = (phase, tasks, snap) => Promise.all(tasks.map((task, order) => slot(() => session({ arm, rep, phase, order, task, state: snap, learn: false }))));
  const n = args.smoke ? 1 : undefined;
  const trained = await learnAll("train", shuffled(TRAIN, rep).slice(0, n));
  const test = testAll("test", TEST.slice(0, n), trained);
  const changed = await learnAll("change", shuffled(CHANGE, rep).slice(0, n));
  await Promise.all([test, testAll("test-changed", TEST_CHANGED.slice(0, n), changed)]);
}

mkdirSync(join(out, "transcripts"), { recursive: true });
const finished = new Map(existsSync(results) ? readFileSync(results, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.name, r]) : []);
const seedInfo = join(out, "seed", "info.json");
if (!existsSync(seedInfo)) {
  const info = await seedBrain({ src: join(resolve(args.before ?? args.after), "src"), home: join(out, "seed", "home"), project: join(out, "seed", suite.name), modelCache: args["model-cache"], suite });
  writeFileSync(seedInfo, JSON.stringify({ ...info, model: args.model, suite: args.suite }));
}
const { projectId } = JSON.parse(readFileSync(seedInfo, "utf8"));
const jobs = [];
for (let r = Number(args.first); r < Number(args.first) + Number(args.reps); r++) for (const arm of args.arms.split(",")) jobs.push(replicate(arm, r));
await Promise.all(jobs);
