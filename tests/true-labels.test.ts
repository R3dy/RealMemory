/**
 * What the app says must be what the store does. Each test takes a messy brain
 * (projects written three ways, memories with no project, archived ones, a
 * store that reports no metrics) and checks the words and numbers a person
 * would read. See "Words on screen must be true" in AGENTS.md.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import type { GraphEdge, Memory } from "../ui/src/lib/data";
import { EDGES, MEMORIES, getDataSourceInfo, getMetrics, getProjectName, initDataSource, normalizeMemory, resetToDemo } from "../ui/src/lib/data";
import { NO_PROJECT, ProjectNames, countProjects, projectLabel, projectOf, reachOf } from "../ui/src/lib/projects";
import { mapScope } from "../ui/src/lib/map-groups";
import { layoutTissue } from "../ui/src/lib/tissue-layout";
import { claim, type LabelBox } from "../ui/src/lib/label-boxes";
import { dotAt, layoutKnowledge } from "../ui/src/lib/knowledge-layout";
import { demoRules } from "../ui/src/studio/demo";
import { clientName, describeActivity, whoDid, type ActivityItem } from "../ui/src/lib/activity";
import { archiveLine, daysUntilArchive, halfLifeDays, projectedWeight, setDecay, strengthOf } from "../ui/src/lib/memory-model";
import { learningScore, rightOften, splitLesson } from "../ui/src/lib/lesson";
import { describeEvent } from "../ui/src/lib/live-events";
import { writeLesson } from "../src/learning/wording";
import { sayPlace } from "../src/learning/places";
import { computeRecencyFactor } from "../src/weighting";

const SHOP = "prj_0123456789ab";
const names = new ProjectNames([{ id: SHOP, name: "storefront" }]);

function memory(id: string, over: Partial<Memory> = {}): Memory {
  return {
    id,
    content: `memory ${id}`,
    type: "codebase_fact",
    scope: "project",
    tags: [],
    weight: 0.5,
    confidence: 0.8,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    accessCount: 0,
    reinforcementCount: 0,
    metadata: {},
    status: "active",
    ...over,
  };
}

/** One project written as an id, in lower case and in mixed case, plus memories nobody gave a project. */
const messy = [
  memory("by-id", { projectId: SHOP, source: { project: SHOP } }),
  memory("lower", { projectId: null, source: { project: "storefront" }, type: "lesson_learned" }),
  memory("mixed", { projectId: null, source: { project: "StoreFront" } }),
  memory("topic-only", { projectId: null, domain: "aws" }),
  memory("unknown-id", { projectId: null, source: { project: "prj_ffffffffffff" }, domain: "aws" }),
  memory("other", { projectId: null, source: { project: "billing" } }),
  memory("gone", { projectId: null, source: { project: "billing" }, status: "archived" }),
].map((m) => ({ ...m, project: projectOf(m, names) }));

describe("projects are named, once each", () => {
  it("reads every spelling of a project as the same one", () => {
    expect(messy.slice(0, 3).map((m) => m.project)).toEqual(["storefront", "storefront", "storefront"]);
  });

  it("says a memory has no project instead of showing its topic or a raw id", () => {
    expect(messy.slice(3, 5).map((m) => projectLabel(m))).toEqual([NO_PROJECT, NO_PROJECT]);
    expect(JSON.stringify(messy.map((m) => projectLabel(m)))).not.toContain("prj_");
  });

  it("counts active memories, biggest first, no project last", () => {
    expect(countProjects(messy)).toEqual([
      { name: "storefront", count: 3 },
      { name: "billing", count: 1 },
      { name: "", count: 2 },
    ]);
  });

  it("says who gets a memory by its project id, which is what recall goes by", () => {
    expect(reachOf(messy[0])).toBe("Used only in storefront");
    // recorded in the project, but every agent gets it
    expect(reachOf(messy[1])).toBe("Used in every project");
  });
});

describe("the map", () => {
  const edges: GraphEdge[] = [
    { id: "e1", source: "by-id", target: "lower", type: "reinforces", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: "e2", source: "by-id", target: "other", type: "reinforces", createdAt: "2026-01-01T00:00:00.000Z" },
  ];

  it("shows all projects as one group each", () => {
    const all = mapScope({ memories: messy, edges }, null);
    expect(all.groupedBy).toBe("project");
    expect([...new Set(all.memories.map(all.groupOf))].sort()).toEqual([NO_PROJECT, "billing", "storefront"]);
  });

  it("narrows to a project you can name, and keeps the others in the picker", () => {
    const one = mapScope({ memories: messy, edges }, "storefront");
    expect(one.memories.map((m) => m.id)).toEqual(["by-id", "lower", "mixed"]);
    expect(one.edges.map((e) => e.id)).toEqual(["e1"]);
    expect(one.groupedBy).toBe("kind");
    expect(one.projects.map((p) => p.name)).toEqual(["storefront", "billing", ""]);
    expect(mapScope({ memories: messy, edges }, "").memories.map((m) => m.id)).toEqual(["topic-only", "unknown-id"]);
  });

  it("puts the number of active memories on a label, as the picker does", () => {
    const { groupOf } = mapScope({ memories: messy, edges }, null);
    expect(layoutTissue(messy, groupOf).colonies.find((c) => c.name === "billing")?.count).toBe(1);
  });

  it("draws a label only where no other one sits", () => {
    const taken: LabelBox[] = [];
    expect(claim(taken, { x: 0, y: 0, w: 100, h: 20 })).toBe(true);
    expect(claim(taken, { x: 90, y: 10, w: 100, h: 20 })).toBe(false);
    expect(claim(taken, { x: 0, y: 40, w: 100, h: 20 })).toBe(true);
    expect(taken).toHaveLength(2);
  });
});

describe("forecasts", () => {
  afterEach(() => setDecay({ days: 90, archiveBelow: 0.05 }));

  it("fade a memory the way the store does", () => {
    for (const setting of [30, 90]) {
      setDecay({ days: setting, archiveBelow: 0.05 });
      for (const days of [1, 21, 30, 90]) {
        const now = new Date("2026-06-01T00:00:00.000Z");
        const saved = new Date(now.getTime() - days * 86_400_000).toISOString();
        expect(projectedWeight(1, days)).toBeCloseTo(computeRecencyFactor(saved, setting, now), 10);
      }
      expect(projectedWeight(1, halfLifeDays())).toBeCloseTo(0.5, 10);
    }
  });

  it("name the day a memory reaches the archive line", () => {
    const left = daysUntilArchive({ id: "m1", weight: 0.6, status: "active", type: "lesson_learned" })!;
    expect(projectedWeight(0.6, left)).toBeCloseTo(archiveLine(), 10);
    expect(daysUntilArchive({ id: "m1", weight: 0.6, status: "archived", type: "lesson_learned" })).toBeNull();
    // what the user asked for has no such day
    expect(daysUntilArchive({ id: "m1", weight: 0.1, status: "active", type: "user_preference" })).toBeNull();
    // the store names them, and a correction that replaced a preference is one
    setDecay({ ageless: ["m2"] });
    expect(daysUntilArchive({ id: "m2", weight: 0.1, status: "active", type: "lesson_learned" })).toBeNull();
    expect(daysUntilArchive({ id: "m1", weight: 0.1, status: "active", type: "lesson_learned" })).not.toBeNull();
  });

  it("call a new, unused memory medium or weak, never fading", () => {
    expect([0.9, 0.4, 0.1].map((weight) => strengthOf({ weight, status: "active" }))).toEqual(["strong", "medium", "weak"]);
  });
});

describe("activity", () => {
  const item = (over: Partial<ActivityItem>): ActivityItem => ({ id: "e:1", at: "2026-01-01T00:00:00.000Z", kind: "store", actor: "ui", projectId: null, memoryIds: [], count: 1, text: null, ...over });

  it("names who did it", () => {
    expect(whoDid("ui")).toBe("You, in this app");
    expect(whoDid("agent:maintainer@claude-code 2.1.4")).toBe("Claude Code");
    // What Codex, Cursor and an agent nobody has heard of send.
    expect(["codex-mcp-client 0.177.4", "cursor-vscode 1.0.0", "my-tool v3"].map(clientName)).toEqual(["Codex", "Cursor", "my-tool"]);
    expect(whoDid("agent")).toBe("An agent");
    expect(clientName(null)).toBe("An agent");
  });

  it("says that a memory wore off, and never that somebody archived it", () => {
    const faded = describeActivity(item({ kind: "fade", actor: "system", count: 3, text: "Not used for 200 days" }), () => undefined);
    expect(faded).toEqual({ verb: "Faded", text: "Archived 3 memories nobody used", detail: null });
    expect(whoDid("system")).toBe("RealMemory");
  });

  it("says when a recall found nothing", () => {
    expect(describeActivity(item({ kind: "recall", count: 0, text: "how do we deploy" }), () => undefined)).toEqual({ verb: "Recalled", text: "Found nothing that matched", detail: "how do we deploy" });
  });
});

describe("a live store", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetToDemo();
  });

  const serve = (routes: Record<string, unknown>) => {
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("fetch", async (url: string) => {
      const hit = Object.entries(routes).find(([path]) => String(url).includes(path));
      return { ok: !!hit, status: hit ? 200 : 404, json: async () => hit?.[1] };
    });
  };

  it("never shows the demo's numbers as its own", async () => {
    expect(getMetrics().length).toBeGreaterThan(0); // the demo has some
    serve({ "/api/graph": { nodes: [memory("a", { projectId: SHOP, source: { project: SHOP } })], edges: [], total: 2500, decay: { days: 60, archiveBelow: 0.1 } }, "/api/service/projects": { projects: [{ id: SHOP, name: "storefront" }] }, "/api/metrics": [] });
    const info = await initDataSource("http://127.0.0.1:9");
    expect(info.mode).toBe("live");
    await new Promise((r) => setTimeout(r, 0));
    expect(getMetrics()).toEqual([]);
    expect(MEMORIES.map((m) => m.project)).toEqual(["storefront"]);
    expect(getProjectName(SHOP)).toBe("storefront");
    // more are stored than were loaded, and the forecast uses the store's own settings
    expect(getDataSourceInfo().total).toBe(2500);
    expect(archiveLine()).toBe(0.1);
    setDecay({ days: 90, archiveBelow: 0.05 });
  });

  it("stays live when it is empty", async () => {
    serve({ "/api/graph": { nodes: [], edges: [] }, "/api/service/projects": { projects: [] } });
    expect((await initDataSource("http://127.0.0.1:9")).mode).toBe("live");
    expect(MEMORIES).toEqual([]);
  });

  it("does not invent a recall for a memory that has no count", () => {
    expect(normalizeMemory({ id: "a", content: "x", type: "codebase_fact" })?.accessCount).toBe(0);
  });
});

describe("the Knowledge map", () => {
  const dots = (n: number, topics: number, every = 1) =>
    Array.from({ length: n }, (_, i) => ({ id: `m${i}`, topic: i % every ? "big" : `t${i % topics}`, createdAt: new Date(1_700_000_000_000 + i * 1000).toISOString() }));
  const rule = (i: number, layer: "belief" | "doubt" | "hunch", rests: string[]) => ({ key: `k${i}`, layer, code: `K-${i}`, title: `rule ${i}`, sessions: 2, rests });

  const cases = {
    "an empty store": { nodes: [], memories: [] },
    "memories and no rules": { nodes: [], memories: dots(12, 2) },
    "one topic with everything": { nodes: [rule(1, "belief", ["m0", "m3"])], memories: dots(700, 1) },
    "many small topics": { nodes: [rule(1, "doubt", ["m0"]), rule(2, "hunch", ["m41", "m83"])], memories: dots(530, 42) },
    "more rules than fit in a row": { nodes: Array.from({ length: 40 }, (_, i) => rule(i, i % 2 ? "belief" : "hunch", [`m${i % 5}`])), memories: dots(300, 9, 3) },
    "a rule whose memories are gone": { nodes: [rule(1, "hunch", ["deleted"])], memories: dots(5, 2) },
    "a big store": { nodes: Array.from({ length: 60 }, (_, i) => rule(i, "belief", [`m${i * 40}`])), memories: dots(3000, 20) },
  };

  for (const width of [280, 358, 726, 1100])
    for (const [name, { nodes, memories }] of Object.entries(cases))
      it(`shows every rule and memory once, inside ${width}px, without overlap: ${name}`, () => {
        const map = layoutKnowledge(nodes, memories, width);
        expect(map.nodes.map((n) => n.key).sort()).toEqual(nodes.map((n) => n.key).sort());
        expect(map.dots.size).toBe(memories.length);
        expect(map.topics.reduce((n, t) => n + t.count, 0)).toBe(memories.length);
        for (const l of map.layers) expect(l.count).toBe(nodes.filter((n) => n.layer === l.layer).length);

        const spots = [...map.dots.values()];
        expect(new Set(spots.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)).size).toBe(memories.length);
        for (const p of spots) {
          expect(p.x - map.dotRadius).toBeGreaterThanOrEqual(0);
          expect(p.x + map.dotRadius).toBeLessThanOrEqual(width);
          expect(p.y).toBeLessThan(map.height);
        }
        for (const [i, a] of map.nodes.entries()) {
          expect(a.x - a.r).toBeGreaterThanOrEqual(0);
          expect(a.x + a.r).toBeLessThanOrEqual(width);
          expect(a.y + a.r).toBeLessThan(map.memoriesY);
          for (const b of map.nodes.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
        }
        // a topic's name never lands on another topic's dots
        for (const t of map.topics) {
          const under = spots.filter((p) => p.x >= t.x && p.x <= t.x + t.width && p.y > t.labelY - 12 && p.y < t.labelY + 20);
          expect(under).toEqual([]);
        }
      });

  it("finds the memory under a finger, and nothing in empty space", () => {
    const map = layoutKnowledge([], dots(20, 2), 358);
    const [id, p] = [...map.dots][7];
    expect(dotAt(map, p.x + 2, p.y - 1, 16)).toBe(id);
    expect(dotAt(map, p.x, p.y + 400, 16)).toBeNull();
  });
});

describe("what the demo knows", () => {
  it("follow from the demo's own memories, with one of each kind to show", () => {
    const rules = demoRules(MEMORIES, EDGES);
    expect(rules.map((k) => k.standing?.stand)).toEqual(["belief", "belief", "doubt", "hunch"]);
    const ids = new Set(MEMORIES.map((m) => m.id));
    for (const k of rules) {
      expect(k.sourceIds.every((id) => ids.has(id))).toBe(true);
      const sessions = new Set(k.sourceIds.map((id) => MEMORIES.find((m) => m.id === id)?.source?.session)).size;
      expect(k.standing?.sessions).toBe(sessions);
      expect(k.standing?.against.length ?? 0).toBe(k.standing?.stand === "doubt" ? 1 : 0);
      // like the real one: it connects different memories, and one of them says the cause
      expect(new Set(k.evidence.filter((e) => e.role === "supports").map((e) => e.memoryId)).size).toBeGreaterThanOrEqual(2);
      const cause = k.evidence.find((e) => e.role === "cause")!;
      expect(MEMORIES.find((m) => m.id === cause.memoryId)?.content).toContain(cause.note);
    }
  });
});

describe("a lesson taken apart", () => {
  // The learner writes the sentences, so a change of wording there fails here.
  const NAMES = ["cmd:deploy app", "option:--force"];
  const exp = { factName: (id: number) => NAMES[id] } as unknown as Parameters<typeof writeLesson>[1];
  const lesson = (fix: { kind: string; facts?: string[]; sessions?: number }, more: Record<string, unknown> = {}) =>
    splitLesson(
      writeLesson(
        { causes: ['no "target" given'], subject: null, project: null, why: null, sessions: 3, evidence: ["a", "b", "c", "d"], trigger: { run: 0, present: [1], absent: [] }, fix: { facts: [], sessions: 0, ...fix }, ...more } as unknown as Parameters<typeof writeLesson>[0],
        exp,
      ),
    );

  it("keeps the command, the error and the fix apart", () => {
    expect(lesson({ kind: "first", facts: ["cmd:build app"], sessions: 2 })).toEqual({ what: "`deploy app` with `--force`", error: 'no "target" given', why: null, fix: "Run `build app` first, then repeat it.", proof: "worked", worked: 2 });
    expect(lesson({ kind: "instead", facts: ["cmd:ship app"], sessions: 3 })).toMatchObject({ fix: "Use `ship app` instead of `deploy app`.", proof: "used", worked: 3 });
  });

  it("does not call advice proven", () => {
    expect(lesson({ kind: "told", facts: ["name a target", "deploy app web"] })).toMatchObject({ fix: "Name a target. Example: `deploy app web`.", proof: "advice", worked: 0 });
    expect(lesson({ kind: "told", facts: ["name a target"], sessions: 2 }, { why: "It has two targets" })).toMatchObject({ why: "It has two targets.", fix: "Name a target.", proof: "worked", worked: 2 });
    expect(lesson({ kind: "advice", facts: ["Pass a target."] })).toMatchObject({ fix: "Pass a target", proof: "tool" });
  });

  it("says nobody knows the fix only when that is so", () => {
    expect(lesson({ kind: "none" })).toMatchObject({ fix: null, proof: "none" });
    // Here the error itself is the advice, so the learner writes it once.
    const said = "Pass the target name with the deploy command";
    expect(lesson({ kind: "advice", facts: [said] }, { causes: [said] })).toMatchObject({ error: said, fix: "Do what the error says", proof: "tool" });
  });

  it("takes a missing file apart too", () => {
    const misses = [1, 2, 3].map((n) => ({ action: `a${n}`, session: `s${n}`, project: "p", at: n }));
    const place = (foundAt: Map<string, Set<string>>) => splitLesson(sayPlace({ id: "x", path: "src/old.ts", misses, foundAt, right: 0 }));
    expect(place(new Map([["src/new.ts", new Set(["s1", "s2"])]]))).toMatchObject({ what: "`src/old.ts`", error: "It is not there", fix: "It is at `src/new.ts`.", proof: "worked", worked: 2 });
    expect(place(new Map())).toMatchObject({ fix: "Leave it out, or search for it by name first.", proof: "none" });
  });

  it("leaves a text in other words whole", () => {
    expect(splitLesson("Always name a target.")).toMatchObject({ what: "Always name a target.", error: null, fix: null });
  });
});

describe("how well learning does", () => {
  const live = { actions: 1200, mistakes: 30, repeats: 20, caught: 12, right: 3, wrong: 1, told: 0 };

  it("shows nothing that rests on the count of repeats, which is too high", () => {
    const none = { ...live, repeats: 0, caught: 0 };
    expect(learningScore(live)).toEqual(learningScore(none));
    expect(learningScore(live).map((g) => g.value)).toEqual([30, 75]);
  });

  it("does not call a lesson that fit a warning: no agent was told here", () => {
    const words = learningScore(live).map((g) => `${g.label} ${g.note}`).join(" ");
    expect(words).not.toMatch(/warn|before|again|prevent/i);
    expect(learningScore(live)[1]).toMatchObject({ label: "lessons right", note: "3 of 4 times one fit an action" });
  });

  it("says a failure looks like another one, not that it is the same mistake", () => {
    const said = (p: object) => describeEvent({ seq: 1, kind: "predict.resolved", payload: { tool: "git", actualSuccess: false, ...p } } as unknown as Parameters<typeof describeEvent>[0], () => undefined).text;
    expect(said({ repeat: true, foreseen: false })).toBe("git failed. It looks like a failure from another session.");
    expect(said({ repeat: true, foreseen: true })).toBe("git failed. A lesson said it would.");
    expect(said({ repeat: false, foreseen: false })).toBe("git failed. No other session failed like this.");
  });

  it("says so when there is nothing to go by yet", () => {
    expect(learningScore({ actions: 0, mistakes: 0, right: 0, wrong: 0 }).map((g) => g.share)).toEqual([null, null]);
    expect(rightOften(1, 0)).toBe("1 of 1 time");
  });
});
