/**
 * The learning core: from raw agent actions to lessons that warn in time.
 * Every example here is invented.
 */
import { describe, it, expect } from "vitest";
import type { AgentAction } from "../src/learning/action";
import { errorLines, judge, maskCause, mayComplain } from "../src/learning/errors";
import { describeAction } from "../src/learning/features";
import { Learner } from "../src/learning/learner";
import { ClaudeCodeReader } from "../src/learning/readers/claude-code";
import { CodexReader } from "../src/learning/readers/codex";
import { readOpenCodePart } from "../src/learning/readers/opencode";
import { redactLog } from "../src/learning/redact";
import { shellSteps } from "../src/learning/shell";

const MINUTE = 60_000;
let clock = Date.parse("2026-03-02T09:00:00Z");
let serial = 0;

/** One shell command in an invented project. Time moves on by itself. */
function did(session: string, command: string, output = "", over: Partial<AgentAction> = {}): AgentAction {
  clock += MINUTE;
  return {
    id: `call-${++serial}`,
    agent: "test-agent",
    session,
    project: "git:example.test/acme/shop",
    folder: "/home/sam/shop",
    tool: "bash",
    command,
    startedAt: clock,
    endedAt: clock + 1000,
    report: output ? "failed" : "ok",
    exitCode: output ? 1 : 0,
    output,
    ...over,
  };
}
const steps = (command: string, folder = "/home/sam/shop") => shellSteps(command, folder);
const verdict = (a: AgentAction) => {
  const s = a.command === undefined ? [] : steps(a.command);
  return judge(a, s, errorLines(a.output, a.command ?? "", new Set(s.map((x) => x.program)), a.command === undefined && a.report === "failed"));
};
const warn = (l: Learner, session: string, command: string, over: Partial<AgentAction> = {}) => l.advise(did(session, command, "", over));

const NO_FIELD = "Unknown JSON field: \"shipDate\"";
/** Everyday work that goes fine, so there is something to compare with. */
function background(l: Learner, sessions = 6) {
  for (let i = 0; i < sessions; i++) {
    for (const c of ["ls -la", "git status --short", "node build.js", "acme order list --json id", "cat notes.md"]) l.observe(did(`calm-${i}`, c));
  }
}

describe("reading shell commands", () => {
  it("splits a chain into steps with their folder", () => {
    const s = steps("cd /srv/app && git status | head -3; (cd /tmp && ls); pwd");
    expect(s.map((x) => [x.program, x.folder])).toEqual([
      ["cd", "/srv/app"],
      ["git", "/srv/app"],
      ["head", "/srv/app"],
      ["cd", "/tmp"],
      ["ls", "/tmp"],
      ["pwd", "/srv/app"],
    ]);
  });

  it("sees through wrappers, variables, exports and functions", () => {
    const [node] = steps("MODE=fast timeout 60 node -e 'run()' 2>/dev/null");
    expect(node).toMatchObject({ program: "node", wrappers: ["timeout"], env: ["MODE=fast"], script: "run()", silenced: true });
    const [viaVar] = steps('G="git -C /srv/app"; $G log').filter((x) => x.program === "git");
    expect(viaVar).toMatchObject({ fromVariable: true, folder: "/srv/app" });
    const [viaArgs] = steps('OPTS="--store main --lang en"; acme $OPTS order list').filter((x) => x.program === "acme");
    expect(viaArgs).toMatchObject({ args: ["--store", "main", "--lang", "en", "order", "list"], argsFromVariable: true, fromVariable: false });
    expect(steps('ONE=main; acme --store $ONE; acme "$TWO"').every((x) => !x.argsFromVariable)).toBe(true);
    const viaFunction = steps('g(){ git -c color.ui=never "$@"; }; g fetch -q');
    expect(viaFunction).toHaveLength(1);
    expect(viaFunction[0]).toMatchObject({ program: "git", args: ["-c", "color.ui=never", "fetch", "-q"], fromVariable: false });
  });

  it("knows the content of a script the same command wrote", () => {
    const s = steps("cat > /tmp/probe.mjs <<'EOF'\nimport shop from 'shop-kit';\nEOF\nnode /tmp/probe.mjs");
    expect(s.at(-1)).toMatchObject({ program: "node", script: "import shop from 'shop-kit';\n" });
    expect(describeAction({ tool: "bash", command: "node /tmp/x.mjs", folder: "/home/sam/shop" }).described[0].facts).toContain("shape:file from another folder");
  });

  it("hands a program the words that braces stand for, and leaves out names made up to type less", () => {
    expect(steps("tail -2 logs/{api,web}.log")[0].args).toEqual(["-2", "logs/api.log", "logs/web.log"]);
    expect(steps("echo '{a,b}'")[0].args).toEqual(["{a,b}"]);
    const facts = (c: string) => describeAction({ tool: "bash", command: c, folder: "/home/sam/shop" }).described.at(-1)!.facts;
    const f = facts("export W=/srv/x repo=/srv/y SHOP_MODE=test; cd $W; acme run");
    expect([...f].filter((x) => x.startsWith("env:"))).toEqual(["env:SHOP_MODE=test"]);
    expect(facts("source vars").has("shape:file named without a folder")).toBe(true);
    expect(facts(". ./vars").has("shape:file named without a folder")).toBe(false);
  });

  it("survives commands it cannot make sense of", () => {
    for (const c of ["", "((", "echo 'open", 'echo "open', "cat <<EOF", "a() {", "$(", "| | &&", "x".repeat(20_000)]) expect(() => steps(c)).not.toThrow();
  });
});

describe("masking logs", () => {
  it("removes secrets and personal data but keeps paths", () => {
    const planted = [
      "ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4",
      ["sk_live", "4eC39HqLyjWDarjtT1zdp7dc"].join("_"),
      "AKIAIOSFODNN7EXAMPLE",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
      "hunter2hunter2",
      "sam@example.test",
      "203.0.113.9",
      "Zk3vQ9xT7bLmP2wR8sYd4HfN",
    ];
    const [gh, stripe, aws, jwt, pass, mail, ip, random] = planted;
    const text = `export GH=${gh} S=${stripe}\naws ${aws}\nAuthorization: Bearer ${jwt}\nDB_PASSWORD=${pass} psql postgres://app:${pass}@db.example.test/shop\n${mail} from ${ip}\nid ${random}\nsee /home/sam/shop/src/cart/total.test.ts`;
    const out = redactLog(text);
    for (const p of planted) expect(out).not.toContain(p);
    expect(out).toContain("/home/sam/shop/src/cart/total.test.ts");
    expect(redactLog(out)).toBe(out);
    // A key made of plain words is still a key. Names that only refer to one stay.
    expect(redactLog("SHOP_ANON_KEY=correct-horse-battery node a.js; echo $SHOP_ANON_KEY")).toBe("SHOP_ANON_KEY=[secret] node a.js; echo $SHOP_ANON_KEY");
  });
});

describe("telling mistakes from everything else", () => {
  it("calls a real error a mistake", () => {
    expect(verdict(did("s", "git push", "fatal: The current branch has no upstream branch.", { exitCode: 128 }))).toBe("mistake");
    expect(verdict(did("s", "node a.mjs", "Error: ENOENT: no such file or directory, open 'a.json'"))).toBe("mistake");
    expect(verdict(did("s", "", "File has not been read yet.", { tool: "Edit", command: undefined, exitCode: null }))).toBe("mistake");
  });

  it("does not learn from empty searches, killed commands or pending checks", () => {
    expect(verdict(did("s", "grep -r nothing src", "", { report: "failed", exitCode: 1 }))).toBe("noise");
    expect(verdict(did("s", "sleep 900", "Error: aborted", { exitCode: 143 }))).toBe("noise");
    expect(verdict(did("s", "gh pr checks 4", "build  pending", { exitCode: 8 }))).toBe("noise");
    expect(verdict(did("s", "diff a b", "1c1", { benign: true }))).toBe("noise");
  });

  it("leaves tests that found something alone, unless they could not run", () => {
    expect(verdict(did("s", "npx vitest run", "AssertionError: expected 1 to be 2"))).toBe("finding");
    expect(verdict(did("s", "npm test", "Error: Cannot find module 'shop-kit'"))).toBe("mistake");
    expect(verdict(did("s", "npx tsc --noEmit; python3 sum.py", "Traceback (most recent call last):\nKeyError: 'total'"))).toBe("mistake");
  });

  it("does not take a hook or a person saying no for a mistake", () => {
    expect(verdict(did("s", "rm -rf build", "denied", { report: "blocked" }))).toBe("refused");
    expect(verdict(did("s", "rm -rf build", "error: rejected", { report: "declined" }))).toBe("refused");
  });

  it("ignores code and prose that merely mention errors", () => {
    for (const l of ['  error: "The order failed",', "const { data, error } = await load();", "The build failed last week.", "error ? <Alert /> : null"]) expect(mayComplain(l.trim())).toBe(false);
    expect(mayComplain("bash: line 3: acme: command not found")).toBe(true);
  });

  it("takes a look at a file that is not there for an answer", () => {
    expect(verdict(did("s", "cat notes/todo.md", "cat: notes/todo.md: No such file or directory"))).toBe("noise");
    expect(verdict(did("s", "ls /srv/x; pwd", "ls: cannot access '/srv/x': No such file or directory", { report: "ok", exitCode: 0 }))).toBe("worked");
    expect(verdict(did("s", "acme deploy", "acme: config.yml: No such file or directory"))).toBe("mistake");
  });

  it("only takes advice from the tool, not from what the agent typed", () => {
    const own = errorLines("acme: unknown option --fast\nrun `acme run` slowly", "acme run --fast # run `acme run` slowly", new Set(["acme"]));
    expect(own[0].advice).toBeNull();
    const [e] = errorLines("fatal: the vault is locked\nTo add a key, call:\n\nacme vault open", "acme sync", new Set(["acme"]));
    expect(e.advice).toBe("To add a key, call: acme vault open");
    const [cut] = errorLines("fatal: the vault is locked\nTo add a key, call:\nfatal: the vault is locked", "acme sync", new Set(["acme"]));
    expect(cut.advice).toBeNull();
  });

  it("gives one mistake one name, whatever the path, number or shell", () => {
    const name = (l: string, c = "acme run") => maskCause(l, c).cause;
    expect(name("fatal: cannot open '/home/a/x' at 12")).toBe(name("fatal: cannot open '/srv/b/y' at 9"));
    expect(name("command not found: acme")).toBe(name("acme: command not found"));
  });
});

describe("learning", () => {
  it("stays quiet after one session, speaks after two, and says what works", () => {
    const l = new Learner();
    background(l);
    l.observe(did("one", "acme order view 7 --json id,shipDate", NO_FIELD));
    l.observe(did("one", "acme order view 7 --json id"));
    expect(l.lessons()[0].stage).toBe("tentative");
    expect(warn(l, "two", "acme order view 8 --json shipDate")).toEqual([]);

    l.observe(did("two", "acme order view 8 --json shipDate,id", NO_FIELD));
    l.observe(did("two", "acme order view 8 --json id"));
    const [w] = warn(l, "three", "cd web && acme order view 9 --json shipDate");
    expect(w.text).toContain("Unknown JSON field");
    expect(w.text).toContain("without `shipDate`");
    expect(warn(l, "four", "acme order view 9 --json id")).toEqual([]);
    const lesson = l.lesson(w.lessonId)!;
    expect(lesson.stage).toBe("confirmed");
    expect(lesson.evidence).toHaveLength(2);
  });

  it("finds the option that makes the difference", () => {
    const l = new Learner();
    background(l);
    const locked = "fatal: refusing to read an unowned catalog";
    for (const s of ["a", "b", "c"]) {
      l.observe(did(s, "catalog sync --all", locked));
      l.observe(did(s, "catalog sync --all --trust-owner"));
    }
    for (const s of ["d", "e"]) l.observe(did(s, "catalog sync --trust-owner"));
    const [w] = warn(l, "f", "timeout 60 catalog sync");
    expect(w.text).toContain("run it with `--trust-owner`");
    expect(warn(l, "g", "catalog sync --trust-owner")).toEqual([]);
  });

  it("finds the step that has to come first", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b", "c", "d"]) {
      l.observe(did(s, "shopctl deploy", "Error: no session, cannot deploy"));
      l.observe(did(s, "shopctl login"));
      l.observe(did(s, "shopctl deploy"));
    }
    const [w] = warn(l, "e", "shopctl deploy");
    expect(w.text).toContain("run `shopctl login` first");
  });

  it("recognises the same mistake in another worktree, with other arguments", () => {
    const l = new Learner();
    background(l);
    for (const [s, dir] of [["a", "/home/sam/wt-cart"], ["b", "/home/sam/wt-menu"]]) l.observe(did(s, `cd ${dir} && acme order view 3 --json shipDate`, NO_FIELD, { folder: dir }));
    expect(warn(l, "c", "acme order list --limit 5 --json total,shipDate | head", { folder: "/home/sam/wt-new" })).toHaveLength(1);
  });

  it("notices a failure hidden behind a pipe, but not one that was only printed", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b"]) l.observe(did(s, "acme order view 1 --json shipDate", NO_FIELD));
    expect(l.observe(did("c", "acme order view 1 --json shipDate | head", NO_FIELD, { report: "ok", exitCode: 0 })).hidden).toBe(true);
    expect(l.observe(did("d", "cat build.log", NO_FIELD, { report: "ok", exitCode: 0 })).hidden).toBe(false);
  });

  it("is surprised by the unusual and not by the usual", () => {
    const l = new Learner();
    for (let i = 0; i < 40; i++) l.observe(did(`s${i}`, "acme order list"));
    expect(l.observe(did("x", "acme order list")).surprise).toBeLessThan(0.1);
    expect(l.observe(did("x", "acme order list", "Error: cannot reach the shop")).surprise).toBeGreaterThan(0.9);
    for (let i = 0; i < 40; i++) l.observe(did(`f${i}`, "flaky probe", "Error: cannot reach the probe"));
    expect(l.observe(did("y", "flaky probe", "Error: cannot reach the probe")).surprise).toBeLessThan(0.4);
  });

  it("tells an agent once, and a subagent again", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b"]) l.observe(did(s, "acme order view 1 --json shipDate", NO_FIELD));
    const say = (thread: string) => warn(l, "c", "acme order view 2 --json shipDate", { thread }).length;
    expect([say("main"), say("main"), say("helper")]).toEqual([1, 0, 1]);
  });

  it("goes quiet after being wrong, and comes back when proved right", () => {
    const l = new Learner();
    background(l);
    const slow = "Error: cannot lock the ledger";
    // The program works. Closing is what fails, so the lesson has a moment.
    for (const s of ["a", "b", "c", "d", "e", "f"]) {
      l.observe(did(s, "ledger list"));
      l.observe(did(s, "ledger close", slow));
    }
    const next = (session: string, output = "") => {
      const a = did(session, "ledger close", output);
      const spoke = l.advise(a).length > 0;
      l.observe(a);
      return spoke;
    };
    expect([next("g"), next("h"), next("i")]).toEqual([true, true, true]);
    expect(next("j")).toBe(false);
    expect(l.lessons().find((x) => x.causes[0].includes("ledger"))?.stage).toBe("quiet");
    next("k", slow);
    next("l", slow);
    next("m", slow);
    expect(next("n", slow)).toBe(true);
  });

  it("keeps a lesson inside its project until a second project hits it", () => {
    const l = new Learner();
    background(l);
    const other = { project: "git:example.test/acme/blog", folder: "/home/sam/blog" };
    for (const s of ["a", "b", "c"]) l.observe(did(s, "acme order view 1 --json shipDate", NO_FIELD));
    expect(warn(l, "d", "acme order view 1 --json shipDate")).toHaveLength(1);
    expect(warn(l, "e", "acme order view 1 --json shipDate", other)).toEqual([]);
    l.observe(did("e", "acme order view 1 --json shipDate", NO_FIELD, other));
    expect(warn(l, "f", "acme order view 1 --json shipDate", other)).toHaveLength(1);
  });

  it("makes no lesson of files that were not there or bugs in throwaway scripts", () => {
    const l = new Learner();
    background(l);
    for (const [i, s] of ["a", "b", "c", "d", "e"].entries()) {
      l.observe(did(s, `cat part-${i}.md`, `cat: part-${i}.md: No such file or directory`));
      l.observe(did(s, `node tools/step${i}.mjs`, `Error: Cannot find module '/home/sam/shop/tools/step${i}.mjs'`));
      l.observe(did(s, `python3 - <<'PY'\nprint(row['k${i}'])\nPY`, `KeyError: 'k${i}'`));
    }
    expect(l.lessons().filter((x) => x.stage === "confirmed")).toEqual([]);
  });

  it("keeps a condition found in one project out of others that share only the error", () => {
    const l = new Learner();
    const blog = { project: "git:example.test/acme/blog", folder: "/home/sam/blog" };
    background(l);
    // The same words from two tools, each used in one project.
    for (const s of ["a", "b", "c"]) l.observe(did(s, "acme order list", "Error: no active account selected"));
    for (const s of ["d", "e", "f"]) l.observe(did(s, "bolt deploy", "Error: no active account selected", blog));
    const from = (text: string) => l.lessons().find((x) => x.stage === "confirmed" && x.text.includes(text));
    expect(from("`acme")?.project).toBe("git:example.test/acme/shop");
    expect(from("`bolt")?.project).toBe(blog.project);
    expect(warn(l, "g", "acme order list")).toHaveLength(1);
    expect(warn(l, "h", "acme order list", blog)).toEqual([]);
  });

  it("blames the variable that kept several arguments, not what else was different", () => {
    const l = new Learner();
    background(l);
    const kept = (rest: string) => `OPTS="--store main --lang en"; acme $OPTS order ${rest}`;
    for (const s of ["a", "b"]) {
      l.observe(did(s, kept("track --parcel 7"), "acme: unknown command '--store main --lang en'"));
      l.observe(did(s, "export ACME_STORE=main; acme order track --parcel 7"));
    }
    expect(warn(l, "c", kept("list"))[0].text).toMatch(/with several arguments kept in one variable fails.*What works: write the arguments out/);
    expect(warn(l, "c", "acme --store main order track --parcel 7")).toEqual([]);
  });

  it("says that a file is not there once two sessions looked for it, whatever they looked with", () => {
    const l = new Learner();
    const gone = (c: string, p: string) => `${c}: ${p}: No such file or directory`;
    l.observe(did("a", "cat docs/plan.md", gone("cat", "docs/plan.md")));
    expect(warn(l, "b", "cat docs/plan.md")).toEqual([]);
    // Another worktree, another program, the full path, and the exit code of a later step.
    const other = { folder: "/home/sam/shop-two" };
    l.observe(did("b", "head -5 /home/sam/shop-two/docs/plan.md; ls", gone("head", "/home/sam/shop-two/docs/plan.md"), { ...other, report: "ok", exitCode: 0 }));
    l.observe(did("b", "cat docs/archive/plan.md", "", other));
    const [w] = warn(l, "c", "sed -n '1,20p' docs/plan.md | wc -l");
    expect(w.text).toContain("`./docs/plan.md` is not there. Agents then found it at `./docs/archive/plan.md`");
    const missed = did("c", "sed -n '1,20p' docs/plan.md", "sed: can't read docs/plan.md: No such file or directory");
    l.observe(missed);
    expect(l.showsCause(missed.id, w.lessonId)).toBe(true);
    // Another project has its own docs, a probe expects it, and what the command makes itself will be there.
    expect(warn(l, "d", "cat docs/plan.md", { project: "git:example.test/acme/blog" })).toEqual([]);
    expect(warn(l, "d", "cat docs/plan.md 2>/dev/null")).toEqual([]);
    expect(warn(l, "d", "echo hi > docs/plan.md; cat docs/plan.md")).toEqual([]);
    expect(warn(l, "d", "cat docs/plan.md docs/other.md")).toHaveLength(1);
    // Typed with `~`, answered in full.
    for (const s of ["e", "f"]) l.observe(did(s, "ls ~/tools/bin", "ls: cannot access '/home/sam/tools/bin': No such file or directory"));
    expect(warn(l, "g", "ls /home/sam/tools/bin")[0].text).toContain("`~/tools/bin` is not there");
  });

  it("forgets that a file was missing as soon as it is there", () => {
    for (const back of [(l: Learner) => l.observe(did("c", "cat notes/todo.txt")), (l: Learner) => l.observe(did("c", "", "", { tool: "Write", command: undefined, filePath: "/home/sam/shop/notes/todo.txt" }))]) {
      const l = new Learner();
      for (const s of ["a", "b"]) l.observe(did(s, "cat notes/todo.txt", "cat: notes/todo.txt: No such file or directory"));
      expect(l.lessons().filter((x) => x.stage === "confirmed")).toHaveLength(1);
      back(l);
      expect(warn(l, "d", "cat notes/todo.txt")).toEqual([]);
      expect(l.lessons()).toEqual([]);
    }
  });

  it("says nothing lasting about files that come and go", () => {
    const l = new Learner();
    for (const s of ["a", "b", "c"]) l.observe(did(s, "tail -3 /tmp/run.log", "tail: cannot open '/tmp/run.log' for reading: No such file or directory"));
    expect(warn(l, "d", "tail -3 /tmp/run.log")).toEqual([]);
  });

  it("names the program to use when one is not installed", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b", "c", "d"]) {
      l.observe(did(s, `shopctl report sales.csv week${s}.csv`, "bash: line 1: shopctl: command not found"));
      l.observe(did(s, `shopctl3 report sales.csv week${s}.csv`));
    }
    const [w] = warn(l, "e", "shopctl report sales.csv other.csv");
    expect(w.text).toContain("`shopctl3");
  });

  it("passes on what a tool says about its own replacement", () => {
    const l = new Learner();
    background(l);
    const old = { tool: "mcp__shop__find_order", command: undefined, report: "failed" as const, exitCode: null };
    for (const s of ["a", "b"]) l.observe(did(s, "", "Deprecated: `find_order` has been replaced by `search_orders`.", old));
    const [w] = l.advise(did("c", "", "", { ...old, output: "" }));
    expect(w.text).toContain("replaced by `search_orders`");
  });

  it("does not offer looking at something in place of changing it", () => {
    const l = new Learner();
    background(l);
    for (let i = 0; i < 4; i++) l.observe(did(`calm-${i}`, "acme order list"));
    for (const s of ["a", "b", "c", "d"]) {
      l.observe(did(s, "acme order edit 7 --note late", "GraphQL: notes are retired"));
      l.observe(did(s, "acme order view 7 --note"));
    }
    const lesson = l.lessons().find((x) => x.stage === "confirmed")!;
    expect(lesson.fix.kind).toBe("unknown");
  });

  it("draws nothing from a command that threw its errors away", () => {
    const l = new Learner();
    background(l);
    const NO = "acme: cannot merge several files";
    for (const s of ["a", "b", "c"]) l.observe(did(s, "acme merge a.csv b.csv", NO));
    const [w] = warn(l, "d", "acme merge x.csv y.csv");
    expect(w).toBeDefined();
    for (let i = 0; i < 5; i++) {
      const a = did(`quiet-${i}`, "acme merge x.csv y.csv 2>/dev/null");
      expect(l.advise(a)).toHaveLength(1);
      l.observe(a);
    }
    expect(l.lesson(w.lessonId)).toMatchObject({ stage: "confirmed", wrong: 0 });
  });

  it("never blames the innocent command next to it", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b", "c"]) l.observe(did(s, "cd web && ls && acme order view 1 --json shipDate", NO_FIELD));
    expect(warn(l, "d", "cd web && ls")).toEqual([]);
  });
});

describe("masking a setting", () => {
  it("keeps its name, so it is still clear which program ran", () => {
    for (const [name, program] of [["PGPASSWORD", "psql"], ["MYSQL_PWD", "mysql"]]) {
      const masked = redactLog(`${name}=hunter22 ${program} -h localhost`);
      expect(masked).toBe(`${name}=[secret] ${program} -h localhost`);
      expect(redactLog(masked)).toBe(masked);
      expect(steps(masked)[0].program).toBe(program);
    }
    expect(redactLog("password: hunter22, password: hunter23")).not.toMatch(/hunter/);
  });
});

describe("asking the agent that was there", () => {
  const LIST = 'jq: error (at <stdin>:0): Cannot index array with string "orders"';
  const ANSWER = { command: "jq", has: [".orders"], why: "The shop answers with a plain list", fix: "Use .[] on the answer", example: "jq '.[].id'" };
  /** One session that asks for `.orders`, fails, finds out and goes on. */
  const stumble = (l: Learner, session: string, over: Partial<AgentAction> = {}) => {
    const failed = did(session, "curl -s http://shop.test/api/orders | jq '.orders | length'", LIST, over);
    l.observe(failed);
    l.observe(did(session, "curl -s http://shop.test/api/orders | jq '.[].id'", "", over));
    return failed;
  };
  const twice = () => {
    const l = new Learner();
    background(l);
    for (let i = 0; i < 4; i++) l.observe(did(`reader-${i}`, "cat order.json | jq '.id'"));
    stumble(l, "a");
    const failed = stumble(l, "b");
    return { l, failed };
  };

  it("asks only about a repeat, only the agent that had it, and only once", () => {
    const l = new Learner();
    background(l);
    stumble(l, "a");
    expect(l.ask("a", clock)).toBeNull();
    const failed = did("b", "curl -s http://shop.test/api/orders | jq '.orders | length'", LIST);
    l.observe(failed);
    // It is still working on it.
    expect(l.ask("b", clock)).toBeNull();
    l.observe(did("b", "curl -s http://shop.test/api/orders | jq '.[].id'"));
    expect(l.ask("c", clock)).toBeNull();
    const q = l.ask("b", clock)!;
    expect(q).toMatchObject({ thread: "b", action: failed.id });
    expect(q.text).toContain("Cannot index array");
    expect(l.ask("b", clock)).toBeNull();
    expect(l.ask("b", clock + 30 * MINUTE)).toBeNull();
  });

  it("warns the next agent with what it was told, and says whether the fix was seen to work", () => {
    const { l } = twice();
    const reply = l.explain(l.ask("b", clock)!.id, ANSWER, clock);
    expect(reply.accepted).toBe(true);
    const [w] = warn(l, "c", "curl -s http://shop.test/api/orders | jq '.orders[0]'");
    expect(w.lessonId).toBe(reply.lessonId);
    expect(w.text).toContain("The shop answers with a plain list. What works: Use .[] on the answer.");
    expect(w.text).toContain("Seen to work in 2 sessions");
    expect(warn(l, "c", "curl -s http://shop.test/api/orders | jq '.[0]'")).toEqual([]);
    // Now it can explain it, so nobody else is asked.
    stumble(l, "d");
    expect(l.ask("d", clock)).toBeNull();
  });

  it("calls a fix nobody was seen to follow advice, not proven", () => {
    const { l } = twice();
    l.explain(l.ask("b", clock)!.id, { ...ANSWER, example: "shopctl orders --count" }, clock);
    expect(warn(l, "c", "jq '.orders' out.json")[0].text).toContain("An agent's advice, not proven yet: Use .[] on the answer.");
  });

  it("turns down an answer that does not fit what happened", () => {
    const { l } = twice();
    const q = l.ask("b", clock)!;
    const wrong = l.explain(q.id, { ...ANSWER, has: [".refunds"] }, clock);
    expect(wrong).toMatchObject({ accepted: false, again: true });
    expect(wrong.reason).toContain("did not contain `.refunds`");
    // Too broad: other agents run jq all day without this error.
    const broad = l.explain(q.id, { ...ANSWER, has: [] }, clock);
    expect(broad).toMatchObject({ accepted: false, again: false });
    expect(broad.reason).toContain("ran without this error");
    expect(l.explain(q.id, ANSWER, clock)).toMatchObject({ accepted: false });
    expect(warn(l, "c", "jq '.orders' out.json")[0]?.text ?? "").not.toContain("plain list");
  });

  it("keeps a lesson that says neither when nor what to do to itself, and asks", () => {
    const l = new Learner();
    background(l);
    const REFUSED = "ssh: connect to host shop.test port 22: Connection refused";
    for (const s of ["a", "b"]) {
      l.observe(did(s, "ssh shop.test uptime", REFUSED));
      for (let i = 0; i < 5; i++) l.observe(did(s, "node build.js"));
    }
    expect(warn(l, "c", "ssh depot.test uptime")).toEqual([]);
    const q = l.ask("b", clock)!;
    l.explain(q.id, { command: "ssh", has: ["shop.test"], why: "That host only listens on port 2222", fix: "Name the port", example: "ssh -p 2222 shop.test" }, clock);
    expect(warn(l, "c", "ssh shop.test uptime")[0].text).toContain("port 2222");
    expect(warn(l, "c", "ssh depot.test uptime")).toEqual([]);
  });

  it("warns by name alone only while the program hardly ever works", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b", "c", "d"]) l.observe(did(s, "depot sync", "Error: licence expired"));
    expect(warn(l, "e", "depot sync")).toHaveLength(1);
    for (const s of ["e", "f"]) {
      const works = did(s, "depot sync");
      l.advise(works);
      l.observe(works);
    }
    expect(warn(l, "g", "depot sync")).toEqual([]);
  });

  it("still knows after a restart what an agent explained", () => {
    const REFUSED = "ssh: connect to host shop.test port 22: Connection refused";
    const live = () => {
      const l = new Learner();
      background(l);
      for (const s of ["a", "b"]) {
        l.observe({ ...did(s, "ssh shop.test uptime", REFUSED), id: `ssh-${s}` });
        for (let i = 0; i < 5; i++) l.observe(did(s, "node build.js"));
      }
      return l;
    };
    const before = live();
    const q = before.ask("b", clock)!;
    const answer = { command: "ssh", has: ["shop.test"], why: "That host only listens on port 2222", fix: "Name the port", example: "ssh -p 2222 shop.test" };
    const kept = JSON.parse(JSON.stringify(before.keep(q.id, answer)));
    const after = live();
    expect(warn(after, "c", "ssh shop.test uptime")).toEqual([]);
    expect(after.relearn(kept, clock)).toBe(true);
    expect(warn(after, "c", "ssh shop.test uptime")[0].text).toContain("port 2222");
    expect(new Learner().relearn(kept, clock)).toBe(false);
  });

  it("does not call opening a file the repair of a shell command", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b", "c", "d"]) {
      l.observe(did(s, "shot crop cover.png", "Error: no display server"));
      l.observe({ ...did(s, ""), tool: "Read", command: undefined, filePath: "/home/sam/shop/cover.png" });
      l.observe(did(s, "shot crop cover.png"));
    }
    expect(l.lessons().map((x) => x.text).join(" ")).not.toContain("`Read`");
  });

  it("quotes an error that says what to do only once", () => {
    const l = new Learner();
    background(l);
    const HELP = "Error: this depot is locked for cleaning. Run `depot unlock` on the host once, then try again.";
    for (const s of ["a", "b", "c"]) l.observe(did(s, "depot sync --all", HELP));
    const [w] = warn(l, "d", "depot sync --all");
    expect(w.text.match(/locked for cleaning/g)).toHaveLength(1);
    expect(w.text).not.toContain('.".');
  });

  it("answers a check without counting it as said", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b", "c"]) l.observe(did(s, "acme order view 1 --json shipDate", NO_FIELD));
    const planned = did("d", "acme order view 1 --json shipDate");
    expect(l.check(planned)).toHaveLength(1);
    expect(l.check(planned)).toHaveLength(1);
    expect(l.advise(planned)).toHaveLength(1);
    expect(l.advise({ ...planned, id: "again" })).toEqual([]);
  });

  it("knows a repeat from a first time", () => {
    const l = new Learner();
    background(l);
    const seen = (s: string, c: string) => l.observe(did(s, c, NO_FIELD)).repeat;
    expect(seen("a", "acme order view 1 --json shipDate")).toBe(false);
    expect(seen("a", "acme order view 1 --json shipDate")).toBe(false);
    expect(seen("b", "acme order view 2 --json shipDate")).toBe(true);
  });

  it("lets the agent confirm what the brain guessed", () => {
    const l = new Learner();
    background(l);
    for (const s of ["a", "b"]) {
      l.observe(did(s, "acme order view --json shipDate", NO_FIELD));
      for (let i = 0; i < 5; i++) l.observe(did(s, "node build.js"));
    }
    const q = l.ask("b", clock)!;
    expect(q.text).toContain("Best guess so far");
    expect(l.explain(q.id, { why: "Orders have no such field", fix: "Ask for shippedAt" }, clock).accepted).toBe(true);
    expect(warn(l, "c", "acme order view --json shipDate")[0].text).toContain("Ask for shippedAt");
    expect(warn(l, "c", "acme order view --json id")).toEqual([]);
  });

  it("stops asking about slips", () => {
    const { l } = twice();
    expect(l.explain(l.ask("b", clock)!.id, { oneOff: true }, clock)).toEqual({ accepted: true });
    stumble(l, "d");
    expect(l.ask("d", clock)).toBeNull();
    stumble(l, "e");
    expect(l.ask("e", clock)).not.toBeNull();
  });

  it("goes quiet when an explanation keeps being wrong", () => {
    const { l } = twice();
    const id = l.explain(l.ask("b", clock)!.id, ANSWER, clock).lessonId!;
    for (const s of ["c", "d", "e"]) {
      const fine = did(s, "jq '.orders | length' fine.json");
      const warned = l.advise(fine).some((w) => w.lessonId === id);
      if (s === "c") expect(warned).toBe(true);
      l.observe(fine);
    }
    expect(warn(l, "f", "jq '.orders | length' fine.json").some((w) => w.lessonId === id)).toBe(false);
  });

  it("masks what it is told and keeps names from one project there", () => {
    const { l } = twice();
    const other = { project: "git:example.test/acme/depot", folder: "/home/sam/depot" };
    stumble(l, "z", other);
    const secret = "sk-" + "a1B2c3D4e5F6g7H8i9J0";
    l.explain(l.ask("b", clock)!.id, { ...ANSWER, why: `The blue_heron service answers with a list (key ${secret})` }, clock);
    const text = warn(l, "c", "jq '.orders' out.json")[0].text;
    expect(text).toContain("blue_heron");
    expect(text).not.toContain(secret);
    expect(warn(l, "y", "jq '.orders' out.json", other).some((w) => w.text.includes("blue_heron"))).toBe(false);
  });

  it("understands conditions about the folder and an earlier step", () => {
    const l = new Learner();
    background(l);
    const NO_AGENT = "Could not open a connection to your authentication agent.";
    for (const s of ["a", "b"]) {
      l.observe(did(s, "ssh-add ~/.ssh/shop", NO_AGENT, { folder: `/home/sam/${s}` }));
      l.observe(did(s, "eval $(ssh-agent -s) && ssh-add ~/.ssh/shop"));
    }
    l.explain(l.ask("b", clock)!.id, { command: "ssh-add", without: ["ssh-agent -s"], why: "No agent runs yet", fix: "Start one first", example: "eval $(ssh-agent -s) && ssh-add ~/.ssh/shop" }, clock);
    expect(warn(l, "c", "ssh-add ~/.ssh/depot")[0].text).toContain("Seen to work in 2 sessions");
    expect(warn(l, "d", "eval $(ssh-agent -s) && ssh-add ~/.ssh/depot")).toEqual([]);

    const NO_REPO = "fatal: not a git repository (or any of the parent directories): .git";
    const drop = { folder: "/home/sam/drop" };
    for (const s of ["e", "f"]) {
      l.observe(did(s, "git status", NO_REPO, drop));
      for (let i = 0; i < 5; i++) l.observe(did(s, "node build.js", "", drop));
    }
    l.explain(l.ask("f", clock)!.id, { command: "git", here: true, why: "This folder is only a drop box", fix: "Do not use git here" }, clock);
    expect(warn(l, "g", "git log", drop)[0].text).toContain("only a drop box");
    expect(warn(l, "h", "git log")).toEqual([]);

    // The same in every folder below one: the agent can say so.
    const m = new Learner();
    background(m);
    for (const s of ["a", "b"]) {
      const over = { folder: `/home/sam/drops/${s}` };
      m.observe(did(s, "git status", NO_REPO, over));
      for (let i = 0; i < 5; i++) m.observe(did(s, "node build.js", "", over));
    }
    const q = m.ask("b", clock)!;
    expect(m.explain(q.id, { command: "git", here: "/home/sam/other", why: "x", fix: "y" }, clock).reason).toContain("not below");
    m.explain(q.id, { command: "git", here: "/home/sam/drops/", why: "Drop boxes are no repositories", fix: "Do not use git here" }, clock);
    expect(warn(m, "c", "git log", { folder: "/home/sam/drops/c" })[0].text).toContain("no repositories");
  });
});

describe("reading session logs", () => {
  const call = (id: string, input: object, extra: object = {}) =>
    JSON.stringify({ sessionId: "s1", cwd: "/home/sam/shop", timestamp: "2026-03-02T09:00:00Z", message: { content: [{ type: "tool_use", id, name: "Bash", input }] }, ...extra });
  const result = (id: string, content: string, is_error = false, toolUseResult: unknown = {}) =>
    JSON.stringify({ sessionId: "s1", timestamp: "2026-03-02T09:00:05Z", toolUseResult, message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });

  it("pairs Claude Code calls with their results", () => {
    const r = new ClaudeCodeReader((f) => `project-of:${f}`);
    expect(r.push(call("t1", { command: "acme run" }))).toEqual([]);
    const [a] = r.push(result("t1", "Exit code 2\nError: cannot run", true));
    expect(a).toMatchObject({ id: "t1", session: "s1", thread: "s1", project: "project-of:/home/sam/shop", report: "failed", exitCode: 2, output: "Error: cannot run" });
    // A resumed session repeats its history.
    r.push(call("t1", { command: "acme run" }));
    expect(r.push(result("t1", "Exit code 2\nError: cannot run", true))).toEqual([]);
    r.push(call("t2", { command: "ls" }, { agentId: "helper" }));
    expect(r.push(result("t2", "a.txt\nb.txt"))[0]).toMatchObject({ session: "s1", thread: "helper", report: "ok", output: "" });
    r.push(call("t3", { command: "rm -r x" }));
    expect(r.push(result("t3", "PreToolUse hook error: not allowed", true))[0].report).toBe("blocked");
    r.push(call("t9", { command: "acme wipe" }));
    expect(r.push(result("t9", "Permission for this action was denied by the Claude Code auto mode classifier.", true))[0].report).toBe("blocked");
    // A connected tool's answer stays private; why it failed does not.
    const mcp = (id: string) => call(id, {}).replace('"Bash"', '"mcp__shop__find_order"');
    r.push(mcp("t4"));
    expect(r.push(result("t4", "Order 7 for sam@example.test"))[0]).toMatchObject({ report: "ok", output: "" });
    r.push(mcp("t5"));
    expect(r.push(result("t5", "Deprecated: `find_order` has been replaced by `search_orders`.\nAsk sam@example.test", true))[0].output).toBe(
      "Deprecated: `find_order` has been replaced by `search_orders`.\nAsk [email]",
    );
    expect(r.push("not json \"tool_")).toEqual([]);
  });

  it("reads what OpenCode stored", () => {
    const part = (over: Record<string, unknown>, state: Record<string, unknown>) =>
      JSON.stringify({ type: "tool", callID: "c1", tool: "bash", ...over, state: { status: "completed", input: { command: "acme ship", workdir: "/home/sam/shop/api" }, output: "unknown flag: --fast", metadata: { exit: 2 }, time: { start: 1000, end: 2500 }, ...state } });
    const read = (data: string) => readOpenCodePart(data, { id: "s1", folder: "/home/sam/shop" }, (f) => `project of ${f}`);
    expect(read(part({}, {}))).toMatchObject({ id: "c1", session: "s1", tool: "bash", command: "acme ship", folder: "/home/sam/shop/api", project: "project of /home/sam/shop/api", report: "failed", exitCode: 2, startedAt: 1000, endedAt: 2500, output: "unknown flag: --fast" });
    expect(read(part({}, { input: { command: "ls", workdir: "api" } }))?.folder).toBe("/home/sam/shop/api");
    expect(read(part({}, { input: { command: "ls" }, metadata: { exit: 0 }, output: "a.txt" }))).toMatchObject({ folder: "/home/sam/shop", report: "ok", output: "" });
    // Cut short, refused by a person, stopped by a guard: none of them is a failure of the command.
    expect(read(part({}, { metadata: { exit: null } }))?.report).toBe("declined");
    expect(read(part({}, { status: "error", error: "The user rejected permission to use this specific tool call." }))?.report).toBe("declined");
    expect(read(part({}, { status: "error", error: "Not on a Friday." }))?.report).toBe("blocked");
    const edit = read(part({ tool: "edit" }, { status: "error", input: { filePath: "/home/sam/shop/a.ts" }, error: "Could not find oldString in the file." }));
    expect(edit).toMatchObject({ tool: "edit", command: undefined, filePath: "/home/sam/shop/a.ts", report: "failed", output: "Could not find oldString in the file." });
    expect(read(part({ tool: "read" }, { input: { filePath: "/home/sam/shop/a.ts" }, output: "private text" }))?.output).toBe("");
    for (const other of ["not json \"tool\"", JSON.stringify({ type: "text", text: "tool" }), part({}, { status: "running" })]) expect(read(other)).toBeNull();
  });

  it("reads Codex commands and joins helpers to their parent", () => {
    const r = new CodexReader((f) => f, (id, parent) => parent ?? id);
    r.push(JSON.stringify({ type: "session_meta", payload: { id: "child", source: { subagent: { thread_spawn: { parent_thread_id: "top" } } } } }));
    const item = { id: "c1", type: "CommandExecution", command: ["/bin/bash", "-lc", "acme run"], cwd: "/home/sam/shop", exit_code: 127, aggregated_output: "bash: line 1: acme: command not found", duration: { secs: 2, nanos: 0 } };
    const line = JSON.stringify({ type: "event_msg", timestamp: "2026-03-02T09:00:05Z", payload: { type: "item_completed", item } });
    const [a] = r.push(line);
    expect(a).toMatchObject({ session: "top", thread: "child", command: "acme run", report: "failed", exitCode: 127 });
    expect(a.endedAt - a.startedAt).toBe(2000);
    expect(r.push(line)).toEqual([]);
    // Newer versions write the folder as a file address.
    const [b] = r.push(line.replace('"c1"', '"c2"').replace('"/home/sam/shop"', '"file:///home/sam/my%20shop"'));
    expect(b).toMatchObject({ folder: "/home/sam/my shop", project: "/home/sam/my shop" });
  });
});
