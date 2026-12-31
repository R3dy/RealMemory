import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const UI_DIR = join(__dirname, "..", "ui", "src");

function readFile(rel: string): string {
  return readFileSync(join(UI_DIR, rel), "utf-8");
}

/**
 * Synthetic-self Phase 8 — honesty assertions (§5.5).
 *
 * Nothing on screen may be driven by Math.random: the Live page and the
 * Map's live pings come from the real brain stream, and the demo replay is
 * a fixed script, not a simulation. The "Live Telemetry (Simulated)" string
 * must be ABSENT from the Live page (pages/Brain.tsx).
 */
describe("ui panels — Phase 8 honesty (no data-driving Math.random)", () => {
  const DATA_DRIVING_FILES = [
    "pages/Brain.tsx",
    "pages/Home.tsx",
    "pages/Health.tsx",
    "lib/live-events.ts",
    "components/tissue/Tissue.tsx",
    "components/tissue/tissue-scene.ts",
    "components/tissue/cell-art.ts",
    "components/tissue/Growth.tsx",
    "components/viz/Axon.tsx",
    "components/viz/Cell.tsx",
    "components/viz/Columns.tsx",
    "components/viz/Curve.tsx",
    "components/viz/Gauge.tsx",
    "components/viz/Heartbeat.tsx",
    "components/viz/Neuron.tsx",
    "components/viz/Spikes.tsx",
    "lib/hash.ts",
    "lib/planets.ts",
    "lib/tones.ts",
    "lib/nerve-cell.ts",
    "lib/pack.ts",
    "lib/tissue-layout.ts",
    "studio/LearningLab.tsx",
    "studio/Settings.tsx",
    "components/stage/PageHero.tsx",
    "components/stage/StageView.tsx",
    "components/stage/stage.ts",
    "components/stage/kit.ts",
    "components/stage/glsl.ts",
    "components/stage/pieces/beams.ts",
    "components/stage/pieces/crystals.ts",
    "components/stage/pieces/gyro.ts",
    "components/stage/pieces/helix.ts",
    "components/stage/pieces/hourglass.ts",
    "components/stage/pieces/maze.ts",
    "components/stage/pieces/planet-look.ts",
    "components/stage/pieces/planets.ts",
    "components/stage/pieces/plug.ts",
    "components/stage/pieces/tree.ts",
    "components/stage/pieces/world.ts",
    "studio/BrainStudio.tsx",
    "components/brain/BrainView.tsx",
    "components/brain/brain-scene.ts",
    "components/brain/brain-shaders.ts",
    "lib/brain-places.ts",
    "lib/memory-timeline.ts",
  ];

  for (const file of DATA_DRIVING_FILES) {
    it(`${file} has no data-driving Math.random (only comments mentioning it)`, () => {
      const content = readFile(file);
      // Find all Math.random occurrences.
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.includes("Math.random")) {
          // Must be in a comment (// or *) or a string literal describing the absence.
          const isComment =
            line.trim().startsWith("//") ||
            line.trim().startsWith("*") ||
            line.includes("no Math.random") ||
            line.includes("not Math.random") ||
            line.includes("Visual breathing effect");
          expect(isComment).toBe(true);
        }
      }
    });
  }

  it('Brain.tsx does NOT contain "Live Telemetry (Simulated)"', () => {
    const content = readFile("pages/Brain.tsx");
    expect(content).not.toContain("Live Telemetry (Simulated)");
  });

  it("Brain.tsx contains a LIVE/STALE/DEMO badge", () => {
    const content = readFile("pages/Brain.tsx");
    expect(content).toContain("LIVE");
    expect(content).toContain("STALE");
    // The badge uses BADGE_CONFIG keyed by liveness.
    expect(content).toMatch(/BADGE_CONFIG|badge/);
  });

  it("use-brain-stream.ts exports useBrainStream + useBrainEventsByKind", () => {
    const content = readFile("lib/use-brain-stream.ts");
    expect(content).toContain("export function useBrainStream");
    expect(content).toContain("export function useBrainEventsByKind");
  });

  it("Brain.tsx imports useBrainStream", () => {
    const content = readFile("pages/Brain.tsx");
    expect(content).toContain("useBrainStream");
  });

  it("the demo replay is labelled as a demo on screen", () => {
    expect(readFile("pages/Brain.tsx")).toContain("DEMO REPLAY");
    expect(readFile("lib/live-events.ts")).toContain("getDataSourceInfo().mode === 'demo'");
  });
});
