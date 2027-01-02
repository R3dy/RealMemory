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
import { BRAIN_FILE, parseAnatomy, roadFrom, THREAD_GROUPS } from "../ui/src/lib/brain-anatomy";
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
  it("is asked for by its version, so a browser never reuses a kept copy of an older one", () => {
    const head = JSON.parse(raw.subarray(8, 8 + raw.readUInt32LE(4)).toString()) as { version: number };
    expect(new URL(BRAIN_FILE, "http://x/").searchParams.get("v")).toBe(String(head.version));
  });

  it("holds threads in every group, each joined from end to end", () => {
    const n = anatomy.points.length / 3;
    expect(n).toBeGreaterThan(50_000);
    for (const part of [anatomy.along, anatomy.kind, anatomy.seed]) expect(part.length).toBe(n);
    expect(new Set(anatomy.kind).size).toBe(THREAD_GROUPS.length);
    expect(anatomy.points.every((v) => Math.abs(v) < 140)).toBe(true);
    // A line joins two neighbours of one thread, never the end of one to the start of the next.
    for (let l = 0; l < anatomy.lines.length; l += 2) {
      const [a, b] = [anatomy.lines[l]!, anatomy.lines[l + 1]!];
      if (b !== a + 1 || anatomy.along[b]! <= anatomy.along[a]!) throw new Error(`line ${l / 2} joins ${a} and ${b}`);
    }
    const ends = anatomy.along.filter((v) => v === 1).length;
    expect(anatomy.lines.length / 2).toBe(n - ends);
  });

  it("holds a cover that hides what lies behind, and places for every kind of memory", () => {
    const n = anatomy.cover.points.length / 3;
    expect(anatomy.cover.faces.every((v) => v < n)).toBe(true);
    for (const spots of Object.values(anatomy.anchors)) expect(spots.length).toBeGreaterThan(300);
  });

  it("puts every place on a thread", () => {
    const key = (p: Float32Array, i: number) => at(p, i).map((v) => v.toFixed(2)).join();
    const threads = new Set<string>();
    for (let i = 0; i < anatomy.points.length / 3; i++) threads.add(key(anatomy.points, i));
    for (const spots of Object.values(anatomy.anchors)) for (let i = 0; i < spots.length / 3; i++) expect(threads.has(key(spots, i))).toBe(true);
  });

  it("leads from every place to the front of the brain", () => {
    for (const spots of Object.values(anatomy.anchors)) {
      for (let i = 0; i < spots.length / 3; i += 37) {
        const way = roadFrom(at(spots, i), anatomy.roads);
        const end = way[way.length - 1]!;
        // The front is on the left of the scene.
        expect(end[0]).toBeLessThan(-60);
        for (let k = 2; k < way.length; k++) expect(gap(way[k - 1]!, way[k]!)).toBeLessThan(20);
      }
    }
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
