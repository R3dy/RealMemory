/**
 * The Overview page: one light per stored memory, inside a brain. These check
 * that where a light sits and what the timeline counts follow from the stored
 * memories, and that the shipped brain file is whole.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Memory } from "../ui/src/lib/data";
import { parseAnatomy } from "../ui/src/lib/brain-anatomy";
import { placeMemories } from "../ui/src/lib/brain-places";
import { timeSteps } from "../ui/src/lib/memory-timeline";
import { systemOf } from "../ui/src/studio/systems";

const packed = readFileSync(join(__dirname, "..", "ui", "public", "studio", "brain.bin"));
const raw = gunzipSync(packed);
const anatomy = parseAnatomy(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);

type Mem = Pick<Memory, "id" | "type" | "project">;
const many = (n: number, type: Memory["type"], project: string): Mem[] => Array.from({ length: n }, (_, i) => ({ id: `${project}-${type}-${String(i).padStart(4, "0")}`, type, project }));
const at = (p: Float32Array, i: number) => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!] as const;
const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const nearest = (p: readonly number[], spots: Float32Array) => {
  let best = Infinity;
  for (let i = 0; i < spots.length / 3; i++) best = Math.min(best, gap(p, at(spots, i)));
  return best;
};

describe("the brain file", () => {
  it("holds a closed surface, fibres and places for every kind of memory", () => {
    const n = anatomy.vertices.length / 3;
    expect(n).toBeGreaterThan(10_000);
    expect(anatomy.depth.length).toBe(n);
    expect(anatomy.faces.every((v) => v < n)).toBe(true);
    // Closed: every edge belongs to two faces, once in each direction. Simplifying
    // the mesh leaves a few folded slivers (0.13% of edges), too small to see.
    const edges = new Set<number>();
    let twice = 0;
    for (let f = 0; f < anatomy.faces.length; f += 3) {
      for (let k = 0; k < 3; k++) {
        const e = anatomy.faces[f + k]! * n + anatomy.faces[f + ((k + 1) % 3)]!;
        if (edges.has(e)) twice++;
        edges.add(e);
      }
    }
    let open = 0;
    for (const e of edges) if (!edges.has((e % n) * n + Math.floor(e / n))) open++;
    expect(twice / edges.size).toBeLessThan(0.003);
    expect(open).toBe(0);
    expect(anatomy.fibres.length % (anatomy.fibrePoints * 3)).toBe(0);
    for (const spots of Object.values(anatomy.anchors)) expect(spots.length).toBeGreaterThan(300);
  });

  it("refuses a file that is not ours", () => {
    expect(() => parseAnatomy(new ArrayBuffer(64))).toThrow("Not a brain file");
  });
});

describe("where memories sit", () => {
  const memories = [...many(30, "codebase_fact", "alpha"), ...many(12, "lesson_learned", "alpha"), ...many(9, "session_summary", "beta"), ...many(20, "user_preference", "beta")];

  it("puts every memory in the region of its kind", () => {
    const places = placeMemories(memories, anatomy.anchors);
    memories.forEach((m, i) => {
      expect(nearest(at(places, i), anatomy.anchors[systemOf(m.type)])).toBeLessThan(0.01);
    });
  });

  it("gives the same places for the same memories, whatever order they load in", () => {
    const back = [...memories].reverse();
    const a = placeMemories(memories, anatomy.anchors);
    const b = placeMemories(back, anatomy.anchors);
    memories.forEach((m, i) => expect(at(a, i)).toEqual(at(b, back.indexOf(m))));
  });

  it("never puts two memories on one spot, not even when a region is full", () => {
    const crowd = many(anatomy.anchors.episodic.length / 3 + 200, "session_summary", "alpha");
    const places = placeMemories(crowd, anatomy.anchors);
    expect(new Set(crowd.map((_, i) => at(places, i).map((v) => v.toFixed(3)).join())).size).toBe(crowd.length);
  });

  it("keeps a project together", () => {
    const two = [...many(40, "codebase_fact", "alpha"), ...many(40, "codebase_fact", "beta")];
    const places = placeMemories(two, anatomy.anchors);
    const mean = (from: number, to: number, x: number, y: number) => {
      let sum = 0;
      for (let i = from; i < to; i++) for (let j = x; j < y; j++) sum += gap(at(places, i), at(places, j));
      return sum / ((to - from) * (y - x));
    };
    expect(mean(0, 40, 0, 40)).toBeLessThan(mean(0, 40, 40, 80));
  });
});

describe("the timeline", () => {
  const now = Date.parse("2026-03-10T12:00:00Z");
  const saved = (iso: string) => ({ createdAt: iso });

  it("counts every memory once and ends now with all of them", () => {
    const steps = timeSteps([saved("2026-03-01T00:00:00Z"), saved("2026-03-05T00:00:00Z"), saved("2026-03-10T11:59:00Z")], 72, now);
    expect(steps).toHaveLength(72);
    expect(steps.reduce((s, x) => s + x.saved, 0)).toBe(3);
    expect(steps.at(-1)).toMatchObject({ end: now, total: 3 });
    expect(steps[0]!.saved).toBe(1);
  });

  it("uses hourly steps for a brain that is hours old", () => {
    const steps = timeSteps([saved("2026-03-10T10:30:00Z"), saved("2026-03-10T11:30:00Z")], 72, now);
    expect(steps[1]!.end - steps[0]!.end).toBe(3_600_000);
    expect(steps.slice(-2).map((s) => s.saved)).toEqual([1, 1]);
  });

  it("is empty for an empty brain", () => {
    expect(timeSteps([], 72, now)).toEqual([]);
  });
});
