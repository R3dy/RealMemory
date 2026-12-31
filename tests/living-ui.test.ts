/**
 * The moving pictures in the app stand for something. These tests hold them to
 * it: what varies comes from the memory and not from chance, a colour means one
 * kind of memory, a colony holds the memories it is named after, and old events
 * are not shown as news.
 */
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import type { Memory } from "../ui/src/lib/data";
import { seeded } from "../ui/src/components/stage/kit";
import { hash } from "../ui/src/lib/hash";
import { TYPE_COLOR } from "../ui/src/lib/memory-model";
import { planetColors, planetFill } from "../ui/src/lib/planets";
import { TONE_COLOR, toneOf } from "../ui/src/lib/tones";
import { along, growCell } from "../ui/src/lib/nerve-cell";
import { packCircles } from "../ui/src/lib/pack";
import { layoutTissue } from "../ui/src/lib/tissue-layout";
import { newsIn } from "../ui/src/lib/live-events";

const id = (n: number) => `01MEMORY${String(n).padStart(18, "0")}`;
const apart = (a: { x: number; y: number; r: number }, b: { x: number; y: number; r: number }) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;

describe("what a picture varies", () => {
  const ids = Array.from({ length: 200 }, (_, i) => id(i));

  it("comes from the memory itself, so it is the same on every visit", () => {
    expect(ids.map(hash)).toEqual(ids.map(hash));
    const a = seeded(hash(id(3)));
    const b = seeded(hash(id(3)));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("differs between memories that were saved together", () => {
    expect(new Set(ids.map(hash)).size).toBe(ids.length);
    const first = ids.map((x) => seeded(hash(x))());
    for (const v of first) expect(v >= 0 && v < 1).toBe(true);
    expect(Math.min(...first)).toBeLessThan(0.1);
    expect(Math.max(...first)).toBeGreaterThan(0.9);
  });
});

describe("colours", () => {
  it("give every kind of memory the colour of its group", () => {
    expect(["session_summary", "contextual_note"].map(toneOf)).toEqual([0, 0]);
    expect(["codebase_fact", "user_preference", "self_model"].map(toneOf)).toEqual([1, 1, 1]);
    expect(["task_pattern", "lesson_learned"].map(toneOf)).toEqual([2, 2]);
    expect(new Set(TONE_COLOR).size).toBe(3);
  });

  it("never use the red that means just recalled for a kind of memory", () => {
    for (const c of [...TONE_COLOR, ...Object.values(TYPE_COLOR)]) expect(c.toLowerCase()).not.toBe("#fa2f4c");
  });

  it("give a project the same planet in the sky and in the list", () => {
    const [dark, mid, light] = planetColors("shop").map((c) => `#${c.toString(16).padStart(6, "0")}`);
    for (const c of [dark, mid, light]) expect(planetFill("shop")).toContain(c);
    expect(new Set(["shop", "docs", "api", "ops", "web", "app", "lab", "cli"].map((n) => planetColors(n)[1])).size).toBeGreaterThan(2);
  });
});

describe("without 3D graphics", () => {
  it("every picture has a still one to show instead", () => {
    const pieces = readdirSync(fileURLToPath(new URL("../ui/src/components/stage/pieces", import.meta.url))).map((f) => f.replace(".ts", "")).filter((f) => f !== "planet-look");
    expect(pieces.length).toBeGreaterThan(0);
    for (const p of pieces) expect(existsSync(fileURLToPath(new URL(`../ui/public/studio/still/${p}.webp`, import.meta.url))), p).toBe(true);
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
