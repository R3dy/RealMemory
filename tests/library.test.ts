import { describe, it, expect } from "vitest";
import type { Memory } from "../ui/src/lib/data";
import {
  DEFAULT_VIEW,
  buildRows,
  excerpt,
  kindChoices,
  pageNumbers,
  paginate,
  projectOf,
  queryLibrary,
  searchTerms,
  type LibraryView,
} from "../ui/src/lib/library";

const names = new Map([["prj_0123456789ab", "storefront"]]);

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

const run = (memories: Memory[], view: Partial<LibraryView> = {}) => queryLibrary(buildRows(memories, names), { ...DEFAULT_VIEW, ...view });
const ids = (r: ReturnType<typeof run>) => r.list.map((x) => x.m.id);

describe("Memories page: project names", () => {
  it("shows the name behind a project id, and older plain names as they are", () => {
    expect(projectOf({ source: { project: "prj_0123456789ab" } }, names)).toBe("storefront");
    expect(projectOf({ source: { project: "billing" }, domain: "aws" }, names)).toBe("billing");
  });

  it("never shows a raw project id", () => {
    expect(projectOf({ source: { project: "prj_ffffffffffff" }, domain: "aws" }, names)).toBe("aws");
    expect(projectOf({ source: { project: "prj_ffffffffffff" } }, names)).toBe("");
    expect(projectOf({}, names)).toBe("");
  });

  it("groups old and new memories of one project under one filter", () => {
    const r = run([memory("a", { source: { project: "prj_0123456789ab" } }), memory("b", { source: { project: "storefront" } }), memory("c")]);
    expect(r.projects).toEqual([
      { name: "storefront", count: 2 },
      { name: "", count: 1 },
    ]);
    expect(ids(run([memory("a"), memory("b", { source: { project: "storefront" } })], { project: "" }))).toEqual(["a"]);
  });
});

describe("Memories page: search and filters", () => {
  const all = [
    memory("a", { content: "The API listens on port 9333", type: "lesson_learned", weight: 0.9 }),
    memory("b", { content: "Port numbers live in config", tags: ["api"], weight: 0.1 }),
    memory("c", { content: "Unrelated", weight: 0.5 }),
  ];

  it("needs every word, in any order, across text, tags and project", () => {
    expect(ids(run(all, { q: "port api" })).sort()).toEqual(["a", "b"]);
    expect(ids(run(all, { q: "  PORT   9333 " }))).toEqual(["a"]);
    expect(ids(run(all, { q: "port nowhere" }))).toEqual([]);
  });

  it("counts what each choice would show, given the other filters", () => {
    const r = run(all, { q: "port", strength: "strong" });
    expect(ids(r)).toEqual(["a"]);
    // the strength counts ignore the chosen strength but respect the search
    expect(r.strengths).toEqual({ all: 2, strong: 1, stable: 0, fading: 1, archived: 0 });
    expect([...r.kinds]).toEqual([["lesson_learned", 1]]);
  });

  it("keeps a chosen kind in the menu when nothing matches it any more", () => {
    const r = run(all, { q: "unrelated", kinds: ["lesson_learned"] });
    expect(r.list).toEqual([]);
    expect(kindChoices(r.kinds, ["lesson_learned"]).map((c) => [c.value, c.count])).toEqual([
      ["lesson_learned", 0],
      ["codebase_fact", 1],
    ]);
  });
});

describe("Memories page: order", () => {
  it("sorts archived last by strength in both directions", () => {
    const all = [memory("low", { weight: 0.1 }), memory("gone", { weight: 0.01, status: "archived" }), memory("high", { weight: 0.9 })];
    expect(ids(run(all, { sort: { col: "strength", dir: "desc" } }))).toEqual(["high", "low", "gone"]);
    expect(ids(run(all, { sort: { col: "strength", dir: "asc" } }))).toEqual(["low", "high", "gone"]);
  });

  it("sorts memories without a project last in both directions", () => {
    const all = [memory("none"), memory("z", { source: { project: "zeta" } }), memory("a", { source: { project: "alpha" } })];
    expect(ids(run(all, { sort: { col: "project", dir: "asc" } }))).toEqual(["a", "z", "none"]);
    expect(ids(run(all, { sort: { col: "project", dir: "desc" } }))).toEqual(["z", "a", "none"]);
  });

  it("puts every memory on exactly one page, whatever order they arrive in", () => {
    // all tied on the sort column, so only the tie-break decides
    const all = Array.from({ length: 60 }, (_, i) => memory(`m${String(i).padStart(2, "0")}`));
    const pages = (input: Memory[]) => {
      const { list } = run(input, { sort: { col: "used", dir: "desc" } });
      return [1, 2, 3].map((p) => {
        const { start, end } = paginate(list.length, p, 25);
        return list.slice(start, end).map((r) => r.m.id);
      });
    };
    const forward = pages(all);
    expect(forward.map((p) => p.length)).toEqual([25, 25, 10]);
    expect(new Set(forward.flat()).size).toBe(60);
    expect(pages([...all].reverse())).toEqual(forward);
  });
});

describe("Memories page: paging", () => {
  it("clamps the page when a filter shrinks the list", () => {
    expect(paginate(486, 20, 25)).toEqual({ page: 20, pages: 20, start: 475, end: 486 });
    expect(paginate(30, 20, 25)).toEqual({ page: 2, pages: 2, start: 25, end: 30 });
    expect(paginate(0, 3, 25)).toEqual({ page: 1, pages: 1, start: 0, end: 0 });
    expect(paginate(10, Number.NaN, 25).page).toBe(1);
  });

  it("always offers the first and last page, and a steady number of buttons", () => {
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(1, 20)).toEqual([1, 2, 3, 4, 5, "gap", 20]);
    expect(pageNumbers(10, 20)).toEqual([1, "gap", 9, 10, 11, "gap", 20]);
    expect(pageNumbers(20, 20)).toEqual([1, "gap", 16, 17, 18, 19, 20]);
    for (let p = 1; p <= 20; p++) {
      const n = pageNumbers(p, 20);
      expect(n).toHaveLength(7);
      expect(n).toContain(p);
    }
  });
});

describe("Memories page: excerpts", () => {
  it("shows the text from the start unless the match is far in", () => {
    const long = `${"filler words ".repeat(30)}the needle is here`;
    expect(excerpt(long, [])).toBe(long);
    expect(excerpt("a needle up front", searchTerms("needle"))).toBe("a needle up front");
    const cut = excerpt(long, searchTerms("NEEDLE"));
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.indexOf("needle")).toBeLessThan(60);
  });
});
