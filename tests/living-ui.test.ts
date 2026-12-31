/**
 * The moving pictures in the app stand for something. These tests hold them to
 * it: a cell fires as often as its memory was recalled, a colony holds the
 * memories it is named after, and old events are not shown as news.
 */
import { describe, it, expect } from "vitest";
import type { Memory } from "../ui/src/lib/data";
import { NEVER, firingOf } from "../ui/src/lib/firing";
import { along, growCell } from "../ui/src/lib/nerve-cell";
import { packCircles } from "../ui/src/lib/pack";
import { layoutTissue } from "../ui/src/lib/tissue-layout";
import { newsIn } from "../ui/src/lib/live-events";

const id = (n: number) => `01MEMORY${String(n).padStart(18, "0")}`;
const apart = (a: { x: number; y: number; r: number }, b: { x: number; y: number; r: number }) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;

describe("firing", () => {
  it("never happens for a memory nobody recalled", () => {
    expect(firingOf(id(1), 0)).toEqual(NEVER);
    expect(firingOf(id(1), Number.NaN)).toEqual(NEVER);
  });

  it("comes more often the more often a memory was recalled", () => {
    const every = [1, 4, 16, 40].map((uses) => firingOf(id(1), uses).every);
    expect(every).toEqual([...every].sort((a, b) => b - a));
    expect(new Set(every).size).toBe(4);
  });

  it("keeps one rhythm per memory, and gives neighbours different moments", () => {
    expect(firingOf(id(7), 3)).toEqual(firingOf(id(7), 3));
    const starts = Array.from({ length: 50 }, (_, i) => firingOf(id(i), 3)).map((f) => f.offset / f.every);
    expect(Math.min(...starts)).toBeLessThan(0.15);
    expect(Math.max(...starts)).toBeGreaterThan(0.85);
    for (const s of starts) expect(s >= 0 && s <= 1).toBe(true);
  });
});

describe("nerve cell", () => {
  it("has one ending per link, stays the same for a memory, and fits its picture", () => {
    const cell = growCell(id(3), 340, 190, 5);
    expect(cell.ends).toHaveLength(5);
    expect(growCell(id(3), 340, 190, 5)).toEqual(cell);
    expect(growCell(id(4), 340, 190, 5)).not.toEqual(cell);
    for (const [x, y] of [...cell.dendrites.flatMap((d) => d.points), ...cell.ends.flat()]) {
      expect(y >= 0 && y <= 190).toBe(true);
      expect(x <= 340).toBe(true);
    }
  });

  it("carries an impulse from one end of a fibre to the other", () => {
    const line: [number, number][] = [[0, 0], [10, 0], [10, 10]];
    expect(along(line, 0)).toEqual([0, 0]);
    expect(along(line, 0.5)).toEqual([10, 0]);
    expect(along(line, 2)).toEqual([10, 10]);
  });
});

describe("packed circles", () => {
  it("never overlap and stay inside the width", () => {
    const { circles } = packCircles([60, 44, 30, 22, 22, 15, 15, 15, 15], 360, 5, 600);
    circles.forEach((c, i) => {
      expect(c.x - c.r).toBeGreaterThanOrEqual(0);
      expect(c.x + c.r).toBeLessThanOrEqual(360);
      circles.slice(i + 1).forEach((d) => expect(apart(c, d)).toBeGreaterThan(0));
    });
  });
});

describe("the map", () => {
  const memory = (n: number, project: string, over: Partial<Memory> = {}) => ({ id: id(n), project, weight: (n % 10) / 10, status: "active", ...over }) as Memory;
  const groupOf = (m: Memory) => m.project ?? "";
  // One very large project among small ones is what broke the packing.
  const memories = [
    ...Array.from({ length: 900 }, (_, i) => memory(i, "big")),
    ...Array.from({ length: 24 }, (_, i) => Array.from({ length: 1 + (i % 7) }, (_, k) => memory(2000 + i * 10 + k, `small-${i}`))).flat(),
  ];
  const map = layoutTissue(memories, groupOf, 0.7);

  it("draws every memory once, inside the colony it belongs to", () => {
    expect(new Set(map.cells.map((c) => c.id))).toEqual(new Set(memories.map((m) => m.id)));
    expect(map.cells).toHaveLength(memories.length);
    const project = new Map(memories.map((m) => [m.id, m.project]));
    for (const c of map.cells) {
      const colony = map.colonies[c.group];
      expect(colony.name).toBe(project.get(c.id));
      expect(Math.hypot(c.x - colony.x, c.y - colony.y)).toBeLessThan(colony.r);
    }
  });

  it("keeps colonies apart and fills the map it reports", () => {
    map.colonies.forEach((c, i) => map.colonies.slice(i + 1).forEach((d) => expect(apart(c, d)).toBeGreaterThan(0)));
    expect(Math.min(...map.colonies.map((c) => c.x - c.r))).toBeCloseTo(0);
    expect(Math.min(...map.colonies.map((c) => c.y - c.r))).toBeCloseTo(0);
    expect(map.width).toBeCloseTo(Math.max(...map.colonies.map((c) => c.x + c.r)));
  });

  it("puts the strongest memories in the middle and archived ones outside", () => {
    const list = [memory(1, "p", { weight: 0.2 }), memory(2, "p", { weight: 0.9 }), memory(3, "p", { weight: 1, status: "archived" }), ...Array.from({ length: 30 }, (_, i) => memory(50 + i, "p", { weight: 0.5 }))];
    const { cells, colonies } = layoutTissue(list, groupOf);
    const far = (n: number) => Math.hypot(cells.find((c) => c.id === id(n))!.x - colonies[0].x, cells.find((c) => c.id === id(n))!.y - colonies[0].y);
    expect(far(2)).toBeLessThan(far(1));
    expect(far(1)).toBeLessThan(far(3) + 12);
    expect(colonies[0].count).toBe(32);
  });

  it("copes with a brain that has nothing in it", () => {
    expect(layoutTissue([], groupOf)).toEqual({ cells: [], colonies: [], width: 0, height: 0 });
  });
});

describe("live events", () => {
  it("light the map only when they just happened", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    const event = (seq: number, at: string) => ({ seq, kind: "recall.sem", payload: {}, recordedAt: at });
    const events = [event(1, "2026-01-01T11:20:00Z"), event(2, "2026-01-01T11:59:55Z"), event(3, "not a date")];
    expect(newsIn(events, now).map((e) => e.seq)).toEqual([2]);
  });
});
