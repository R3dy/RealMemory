/**
 * What an agent learns must survive: corrections, lessons another project
 * already knows, and knowledge that stays in use. Each case here was a real
 * loss, reproduced through the agent tools before it was fixed.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { MemoryStore } from "../src/store";
import { addsNothing, containsStatement } from "../src/lexical";
import { createAgentTools } from "../src/service/agent-tools";
import { createProject } from "../src/service/projects";

/** An embedding that calls everything the same, the worst case for duplicate detection. */
vi.mock("../src/embeddings", () => ({
  createEmbeddingProvider: async () => ({ model: "same", dimensions: 2, embed: async () => new Float32Array([1, 0]) }),
}));

let dir: string;
let root: MemoryStore;
let a: string;
let b: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "realmemory-learning-"));
  root = new MemoryStore({ storagePath: join(dir, "m.db"), embeddingModel: "same", browseAllProjects: true });
  await root.init();
  a = createProject(root.connection(), { name: "A" }).id;
  b = createProject(root.connection(), { name: "B" }).id;
});
afterEach(async () => {
  await root.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (project: string, name: string, args: Record<string, unknown>) =>
  createAgentTools(root)
    .find((t) => t.name === name)!
    .handler(args, { id: "s1", via: "local", principal: { kind: "local" }, projectId: project, profileSlug: null, client: "test" });
const idIn = (text: string) => /\[([0-9A-Z]{26})\]/.exec(text)![1];
const status = (id: string) => (root.connection().prepare("SELECT status FROM memories WHERE id = ?").get(id) as { status: string }).status;

describe("corrections", () => {
  it.each([
    ["The staging API listens on port 3000.", "The staging API listens on port 4000."],
    ["Run migrations before the deploy.", "Run migrations after the deploy."],
    ["Store amounts as integer cents.", "Never store amounts as integer cents."],
    ["Install packages with npm.", "Install packages with pnpm."],
    ["Use tabs, not spaces.", "Use spaces, not tabs."],
  ])("keeps the new fact and marks the old one outdated: %s -> %s", async (wrong, right) => {
    const old = idIn(await call(a, "report", { kind: "lesson", content: wrong }));
    const reply = await call(a, "report", { kind: "correction", content: right, supersedes: old });
    const next = idIn(reply);
    expect(next).not.toBe(old);
    expect(reply).toContain("Recorded correction");
    const lines = (await call(a, "recall", { query: wrong })).split("\n");
    expect(lines[0]).toContain(right);
    expect(lines.find((l) => l.includes(`[${old}]`))).toContain(`OUTDATED: replaced by ${next}`);
  });

  it("says so when a correction changes nothing", async () => {
    const old = idIn(await call(a, "report", { kind: "lesson", content: "The API listens on port 3000." }));
    const reply = await call(a, "report", { kind: "correction", content: "the API listens on port 3000", supersedes: old });
    expect(reply).not.toContain("Recorded");
    expect(reply).toContain("Nothing was corrected");
  });

  it("drops a superseded preference from the rules in force and stops enforcing a superseded rule", async () => {
    const pref = idIn(await call(a, "report", { kind: "preference", content: "Write commit messages in German." }));
    await call(a, "report", { kind: "preference", content: "Write commit messages in English.", supersedes: pref });
    const ctx = await call(a, "get_context", {});
    expect(ctx).toContain("## What the user asked for");
    const rules = ctx.slice(ctx.indexOf("## What the user asked for"));
    expect(rules).toContain("English");
    expect(rules).not.toContain("German");

    const rule = idIn(await call(a, "report", { kind: "lesson", content: "Never run make publish, it bills the account.", command: "make publish", severity: "cost" }));
    expect(await call(a, "check_action", { action: "publish", command: "make publish" })).toMatch(/^(BLOCK|WARN)/);
    await call(a, "report", { kind: "correction", content: "Running make publish is free since the plan change.", supersedes: rule });
    expect(await call(a, "check_action", { action: "publish", command: "make publish" })).toMatch(/^ALLOW/);
  });
});

describe("corrections that reach every copy", () => {
  const QUESTION = "Does any of these still say the old thing?";
  const shown = (reply: string) => [...reply.slice(reply.indexOf(QUESTION)).matchAll(/^- \[([0-9A-Z]{26})\]/gm)].map((m) => m[1]);
  const confidence = (id: string) => (root.connection().prepare("SELECT confidence FROM memories WHERE id = ?").get(id) as { confidence: number }).confidence;
  const learn = async (project: string, content: string) => idIn(await call(project, "report", { kind: "discovery", content }));
  const point = (id: string, x: number, y: number) =>
    root.connection().prepare("UPDATE memories SET embedding = ? WHERE id = ?").run(Buffer.from(new Float32Array([x, y]).buffer), id);

  it("shows the five closest to the old memory and asks once; the answer corrects the copies and nothing else", async () => {
    const old = await learn(a, "The worker runs as a systemd unit.");
    const copy = await learn(a, "Update the worker with git pull, then restart its systemd unit.");
    const second = await learn(a, "Logs of the worker are in journalctl, because it is a systemd unit.");
    const others: string[] = [];
    for (let i = 0; i < 5; i++) others.push(await learn(a, `Queue number ${i} is read by one worker.`));
    const elsewhere = await learn(b, "The worker of B runs as a systemd unit too.");
    point(old, 1, 0);
    point(copy, 1, 0.1);
    point(second, 1, 0.2);
    others.forEach((id, i) => point(id, 1, 1 + i));

    const fix = { kind: "correction", content: "The worker is started by hand. It has no systemd unit." };
    const reply = await call(a, "report", { ...fix, supersedes: old });
    const right = idIn(reply);
    expect(reply).toContain(QUESTION);
    expect(shown(reply)).toEqual([copy, second, ...others.slice(0, 3)]);
    expect(reply).not.toContain(elsewhere);

    const before = others.map(confidence);
    const answer = await call(a, "report", { ...fix, supersedes: [copy, second] });
    expect(idIn(answer)).toBe(right);
    for (const id of [copy, second]) expect(answer).toContain(`Weakened the superseded memory [${id}] and linked it as contradicted.`);
    expect(answer).not.toContain(QUESTION);
    expect(others.map(confidence)).toEqual(before);
    const lines = (await call(a, "recall", { query: "how does the worker run", limit: 20 })).split("\n");
    for (const id of [old, copy, second]) expect(lines.find((l) => l.includes(`[${id}]`))).toContain(`OUTDATED: replaced by ${right}`);
  });

  it("takes several ids at once, also as text, and asks about what is left", async () => {
    const one = await learn(a, "Backups run at two.");
    const two = await learn(a, "The nightly backup starts at two.");
    const three = await learn(a, "Do not deploy at two, the backup runs then.");
    const reply = await call(a, "report", { kind: "correction", content: "Backups run at four.", supersedes: `["${one}", "${two}"]` });
    expect(reply).toContain(`[${one}] and linked`);
    expect(reply).toContain(`[${two}] and linked`);
    expect(shown(reply)).toEqual([three]);
  });

  it("saves and weakens nothing when one of the ids is wrong", async () => {
    const one = await learn(a, "Backups run at two.");
    const was = confidence(one);
    await expect(call(a, "report", { kind: "correction", content: "Backups run at four.", supersedes: [one, "01ARZ3NDEKTSV4RRFFQ69G5FAV"] })).rejects.toThrow("not found");
    expect(confidence(one)).toBe(was);
    expect((root.connection().prepare("SELECT COUNT(*) AS c FROM memories").get() as { c: number }).c).toBe(1);
  });

  it("shows what replaced a close memory, not the corrected one: the same mistake can have moved on", async () => {
    const old = await learn(a, "The worker runs as a systemd unit.");
    const done = await learn(a, "The worker runs from branch one, as a systemd unit.");
    const far = await learn(a, "Invoices are sent on Monday.");
    const heir = idIn(await call(a, "report", { kind: "correction", content: "Long story about the release. The worker, a systemd unit, now runs from branch two.", supersedes: done }));
    point(old, 1, 0);
    point(done, 1, 0.1);
    point(far, 1, 1);
    point(heir, 0, 1);
    const reply = await call(a, "report", { kind: "correction", content: "The worker is started by hand. It has no systemd unit.", supersedes: old });
    expect(shown(reply)).toEqual([heir, far]);
  });

  it("goes by words when there are no embeddings", async () => {
    const old = await learn(a, "The cache lives in Redis.");
    await learn(a, "Invoices are sent on Monday.");
    const copy = await learn(a, "Flush Redis to empty the cache.");
    await learn(b, "B keeps its cache in Redis.");
    root.connection().exec("UPDATE memories SET embedding = NULL");
    expect(root.forProject(a).nearest([old], 5).map((m) => m.id)).toEqual([copy]);
  });

  it("does not ask when nothing was corrected or nothing is close", async () => {
    const old = idIn(await call(a, "report", { kind: "lesson", content: "The API listens on port 3000." }));
    expect(await call(a, "report", { kind: "correction", content: "the API listens on port 3000", supersedes: old })).not.toContain(QUESTION);
    expect(await call(a, "report", { kind: "correction", content: "The API listens on port 4000.", supersedes: old })).not.toContain(QUESTION);
  });
});

describe("get_context", () => {
  it("puts corrections first whatever the task, lists nothing twice, and keeps them alive while the project is active", async () => {
    const rule = idIn(await call(a, "report", { kind: "correction", content: "Functions return { rows, n }, never a bare array." }));
    for (let i = 0; i < 12; i++) await call(a, "report", { kind: "checkpoint", content: `Built screen number ${i} of the admin app.` });
    const ctx = await call(a, "get_context", { task: "build screen 13 of the admin app" });
    expect(ctx.indexOf("## Corrections in force")).toBeGreaterThan(-1);
    expect(ctx.indexOf(rule)).toBeLessThan(ctx.indexOf("## Recent"));
    const ids = [...ctx.matchAll(/^- \[([0-9A-Z]{26})\]/gm)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);

    const row = () => root.connection().prepare("SELECT last_used_at, access_count FROM memories WHERE id = ?").get(rule) as { last_used_at: string | null; access_count: number };
    expect(row().last_used_at).not.toBeNull();
  });

  it("does not list a superseded correction", async () => {
    const old = idIn(await call(a, "report", { kind: "correction", content: "Money is in mills." }));
    await call(a, "report", { kind: "correction", content: "Money is in ten-thousandths of a dollar.", supersedes: old });
    const ctx = await call(a, "get_context", {});
    expect(ctx).toContain("ten-thousandths");
    expect(ctx).not.toContain("Money is in mills");
  });
});

describe("projects", () => {
  it("keeps a lesson in this project even when another project already knows it", async () => {
    const lesson = { kind: "lesson", content: "Tests need a running Redis." };
    const inA = idIn(await call(a, "report", lesson));
    const inB = idIn(await call(b, "report", lesson));
    expect(inB).not.toBe(inA);
    expect(await call(b, "recall", { query: "tests" })).toContain("Redis");
    expect(idIn(await call(b, "report", lesson))).toBe(inB);
  });
});

describe("time", () => {
  const age = (id: string, days: number) => {
    const shift = (c: string) => `${c} = strftime('%Y-%m-%dT%H:%M:%fZ', ${c}, '-${days} days')`;
    root.connection().prepare(`UPDATE memories SET ${shift("created_at")}, ${shift("last_used_at")} WHERE id = ?`).run(id);
  };

  it("keeps knowledge that stays in use for a year and archives what is never used", async () => {
    const used = idIn(await call(a, "report", { kind: "correction", content: "Deploys go through the canary region first." }));
    const idle = idIn(await call(b, "report", { kind: "correction", content: "The logo is an SVG." }));
    for (let month = 0; month < 12; month++) {
      age(used, 30);
      age(idle, 30);
      await root.decay();
      await call(a, "recall", { query: "deploys" });
    }
    expect(status(used)).toBe("active");
    expect(status(idle)).toBe("archived");
  });
});

describe("say it once", () => {
  const age = (id: string, days: number) => root.connection().prepare(`UPDATE memories SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '-${days} days'), last_used_at = NULL WHERE id = ?`).run(id);

  it("still gives an agent what the user said years ago and nobody ever recalled", async () => {
    const id = idIn(await call(a, "report", { kind: "preference", scope: "global", content: "Never deploy on a Friday." }));
    age(id, 1000);
    await root.decay();
    expect(status(id)).toBe("active");
    expect(await call(b, "get_context", { task: "Rename a CSS class" })).toContain("Never deploy on a Friday.");
  });

  it("gives every session all of it, in full, however new or weak", async () => {
    const said = Array.from({ length: 30 }, (_, i) => `Preference ${"abcdefghijklmnopqrstuvwxyzABCD"[i]}${i}: name the file part${i} after topic${i}.`);
    for (const content of said) await root.forProject(null).store({ content, type: "user_preference", scope: "global", confidence: 0.2 });
    const long = `When you write a report: ${"say what was tested and how. ".repeat(30)}End with the open points.`;
    await root.forProject(null).store({ content: long, type: "user_preference", scope: "global", confidence: 0.1 });
    const ctx = await call(b, "get_context", { task: "Rename a CSS class" });
    for (const content of said) expect(ctx).toContain(content);
    expect(ctx).toContain("End with the open points.");
  });

  it("says so when there is more than fits, and where to read the rest", async () => {
    for (let n = 0; n < 5; n++) await root.forProject(null).store({ content: `House style ${n}: ${`word${n} `.repeat(500)}`, type: "user_preference", scope: "global" });
    expect(await call(a, "get_context", {})).toMatch(/- [1-9] more did not fit here/);
  });

  it("drops a preference the user replaced", async () => {
    const old = idIn(await call(a, "report", { kind: "preference", content: "Use tabs in every file." }));
    await call(a, "report", { kind: "preference", content: "Use two spaces in every file.", supersedes: old });
    const ctx = await call(a, "get_context", {});
    expect(ctx).toContain("two spaces");
    expect(ctx).not.toContain("Use tabs");
  });

  it("never lets a replaced wish come back because its replacement wore off", async () => {
    const old = idIn(await call(a, "report", { kind: "preference", content: "Write the changelog in German." }));
    const second = idIn(await call(a, "report", { kind: "correction", content: "The changelog is written in French.", supersedes: old }));
    const last = idIn(await call(a, "report", { kind: "correction", content: "Changelog language: Dutch, for all entries.", supersedes: second }));
    const other = idIn(await call(a, "report", { kind: "correction", content: "The API listens on port 3000." }));
    for (const id of [old, second, last, other]) age(id, 1000);
    await root.decay();
    expect(status(other)).toBe("archived");
    expect(status(last)).toBe("active");
    const ctx = await call(a, "get_context", {});
    expect(ctx).toContain("Dutch");
    expect(ctx).not.toMatch(/German|French/);
  });

  it("keeps one project's wishes out of another's", async () => {
    await call(a, "report", { kind: "preference", content: "Name branches after the ticket." });
    expect(await call(a, "get_context", {})).toContain("Name branches after the ticket.");
    expect(await call(b, "get_context", {})).not.toContain("Name branches after the ticket.");
  });
});

describe("maintenance", () => {
  it("never merges a statement into its opposite, and keeps the fuller of two overlapping ones", async () => {
    const store = root.forProject(a);
    const yes = await store.store({ content: "store money amounts as integer cents in the ledger.", type: "lesson_learned" });
    const no = await store.store({ content: "Never store money amounts as integer cents in the ledger.", type: "lesson_learned" });
    expect(await root.dedupPass()).toBe(0);
    expect([status(yes.id), status(no.id)]).toEqual(["active", "active"]);

    const part = await store.store({ content: "Release from the main branch only.", type: "task_pattern", confidence: 0.9 });
    const full = await store.store({ content: "Release from the main branch only. Tag the commit with v and the version.", type: "task_pattern", confidence: 0.4 });
    expect(await root.dedupPass()).toBe(1);
    expect([status(part.id), status(full.id)]).toEqual(["archived", "active"]);
  });
});

describe("lexical checks", () => {
  it("treats filler, casing, punctuation and plurals as the same statement", () => {
    expect(addsNothing("The tests need Redis!", "Tests need a Redis")).toBe(true);
    expect(addsNothing("we should use the tabs", "Use tabs")).toBe(true);
  });
  it("treats dropped conditions, new words and swapped order as different", () => {
    expect(addsNothing("Deploy on Fridays", "Deploy except on Fridays")).toBe(false);
    expect(addsNothing("Retry up to 5 times", "Retry up to 3 times")).toBe(false);
    expect(addsNothing("Prefer spaces over tabs", "Prefer tabs over spaces")).toBe(false);
    expect(addsNothing("Don't squash merges", "Squash merges")).toBe(false);
  });
  it("only counts whole contained sentences", () => {
    expect(containsStatement("Never deploy on a Friday evening.", "deploy on a Friday evening.")).toBe(false);
    expect(containsStatement("Check CI. Deploy on a Friday evening. Log it.", "deploy on a friday evening.")).toBe(true);
  });
});
