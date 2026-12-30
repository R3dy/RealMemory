// Reads this machine's session logs through the real senses into one private
// file of masked actions, in time order. Prints counts only.
//
//   node bench/replay/extract.mjs <claude-code|codex|opencode> <private output file>
/* global console, process */
import { createReadStream, existsSync, globSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname } from "node:path";
import { createInterface } from "node:readline";
import Database from "better-sqlite3";
import { loadCore } from "./load.mjs";

const [agent, out] = process.argv.slice(2);
const core = await loadCore({
  claude: "learning/readers/claude-code.ts",
  codex: "learning/readers/codex.ts",
  opencode: "learning/readers/opencode.ts",
  projects: "service/projects.ts",
});

// A project is its git remote. Many worktrees in old logs are gone, so a
// missing folder takes the remote its neighbours share.
const remotes = new Map();
const remoteOf = (dir) => {
  if (!remotes.has(dir)) {
    const url = existsSync(dir) ? core.projects.readGitRemote(dir) : null;
    remotes.set(dir, url ? core.projects.normalizeGitRemote(url) : null);
  }
  return remotes.get(dir);
};
const folders = new Set();
const projectOf = (folder) => {
  folders.add(folder);
  return folder;
};

const pattern = agent === "codex" ? ".codex/sessions/**/*.jsonl" : ".claude/projects/**/*.jsonl";
const files = globSync(pattern, { cwd: homedir() }).map((f) => `${homedir()}/${f}`).sort();
const parents = new Map();
const rootOf = (id, parent) => {
  if (parent) parents.set(id, parent);
  return id;
};
const shared = new core.claude.ClaudeCodeReader(projectOf);
const actions = new Map();
const readFile = async (file) => {
  const reader = agent === "codex" ? new core.codex.CodexReader(projectOf, rootOf) : shared;
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    for (const a of reader.push(line)) if (!actions.has(a.id)) actions.set(a.id, a);
  }
};
/** OpenCode keeps everything in one database. Only shell commands are used here, like the count the pass mark was set on. */
const readDatabase = () => {
  const db = new Database(`${homedir()}/.local/share/opencode/opencode.db`, { readonly: true, fileMustExist: true });
  const sessions = new Map(db.prepare("SELECT id, parent_id, directory FROM session").all().map((s) => [s.id, s]));
  for (const s of sessions.values()) rootOf(s.id, s.parent_id);
  for (const row of db.prepare(`SELECT session_id, data FROM part WHERE data LIKE '%"tool":"bash"%'`).iterate()) {
    const a = core.opencode.readOpenCodePart(row.data, { id: row.session_id, folder: sessions.get(row.session_id)?.directory ?? null }, projectOf);
    if (a?.command !== undefined && !actions.has(a.id)) actions.set(a.id, a);
  }
  db.close();
};
if (agent === "opencode") readDatabase();
else for (const f of files) await readFile(f);

const neighbours = new Map();
for (const f of folders) {
  const r = remoteOf(f);
  if (r) neighbours.set(dirname(f), (neighbours.get(dirname(f)) ?? new Set()).add(r));
}
const project = (folder) => {
  if (!folder) return "none";
  const own = remoteOf(folder);
  if (own) return own;
  for (let d = folder; dirname(d) !== d; d = dirname(d)) {
    const near = neighbours.get(dirname(d));
    if (!existsSync(d) && near?.size === 1) return [...near][0];
  }
  return `folder:${basename(folder)}:${dirname(folder)}`;
};
const top = (id) => {
  const seen = new Set();
  while (parents.has(id) && !seen.has(id)) {
    seen.add(id);
    id = parents.get(id);
  }
  return id;
};
const list = [...actions.values()]
  .filter((a) => Number.isFinite(a.startedAt))
  .map((a) => ({ ...a, session: top(a.session), project: project(a.folder) }))
  .sort((a, b) => a.startedAt - b.startedAt);
writeFileSync(out, list.map((a) => JSON.stringify(a)).join("\n") + "\n", { mode: 0o600 });
const count = (k) => list.reduce((n, a) => ((n[a[k]] = (n[a[k]] ?? 0) + 1), n), {});
console.log({ files: files.length, actions: list.length, reports: count("report"), sessions: new Set(list.map((a) => a.session)).size, folders: folders.size, projects: new Set(list.map((a) => a.project)).size, hidden: list.filter((a) => a.hiddenFailure).length, benign: list.filter((a) => a.benign).length });
