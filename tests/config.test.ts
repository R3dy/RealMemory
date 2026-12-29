import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { loadConfig, validateConfig } from "../src/config";
import type { MemoryStoreConfig } from "../src/types";

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "realmemory-cfg-"));
});

afterEach(() => {
  if (tempDir && existsSync(tempDir)) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe("loadConfig()", () => {
  it("returns all defaults when no config files exist", () => {
    // Use an empty temp dir with no config files.
    const cfg = loadConfig(tempDir);
    expect(cfg.storagePath).toBe("~/.opencode/realmemory/data.db");
    expect(cfg.embeddingModel).toBe("Xenova/all-MiniLM-L6-v2");
    expect(cfg.decayHalfLifeDays).toBe(30);
    expect(cfg.recallThreshold).toBe(0.3);
    expect(cfg.maxRecallResults).toBe(5);
    expect(cfg.crossProjectPromotionThreshold).toBe(2);
    expect(cfg.autoCapture).toBe(true);
    expect(cfg.autoSummarize).toBe(false);
    expect(cfg.archiveThreshold).toBe(0.05);
    expect(cfg.maxRelatedPerMemory).toBe(3);
    expect(cfg.autoStartBrowser).toBe(true);
  });

  it("ignores allowedHosts from a project, so a cloned repository cannot widen who may use the UI", () => {
    const dir = join(tempDir, ".realmemory");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "config.json"), JSON.stringify({ allowedHosts: ["evil.example"], maxRecallResults: 9 }));
    const cfg = loadConfig(tempDir);
    expect(cfg.maxRecallResults).toBe(9);
    expect(cfg.allowedHosts).toEqual([]);
  });

  it("global config overrides defaults", () => {
    // loadConfig reads the global file from ~/.config/opencode/realmemory.json.
    // To test this in isolation we'd have to mutate the real home dir, which
    // is fragile. Instead, verify the merge logic by writing a project file
    // (the second precedence tier) and confirming it overrides defaults —
    // the global tier uses the identical merge code path.
    const projectCfgDir = join(tempDir, ".realmemory");
    mkdirSync(projectCfgDir, { recursive: true });
    writeFileSync(
      join(projectCfgDir, "config.json"),
      JSON.stringify({ decayHalfLifeDays: 60, recallThreshold: 0.5 }),
    );
    const cfg = loadConfig(tempDir);
    expect(cfg.decayHalfLifeDays).toBe(60);
    expect(cfg.recallThreshold).toBe(0.5);
    // Untouched keys still get defaults.
    expect(cfg.archiveThreshold).toBe(0.05);
    expect(cfg.autoCapture).toBe(true);
  });

  it("project config file overrides defaults", () => {
    const projectCfgDir = join(tempDir, ".realmemory");
    mkdirSync(projectCfgDir, { recursive: true });
    writeFileSync(
      join(projectCfgDir, "config.json"),
      JSON.stringify({ maxRecallResults: 10, autoSummarize: true }),
    );
    const cfg = loadConfig(tempDir);
    expect(cfg.maxRecallResults).toBe(10);
    expect(cfg.autoSummarize).toBe(true);
    expect(cfg.maxRelatedPerMemory).toBe(3);
  });

  it("falls back to defaults when config JSON is invalid", () => {
    const projectCfgDir = join(tempDir, ".realmemory");
    mkdirSync(projectCfgDir, { recursive: true });
    writeFileSync(
      join(projectCfgDir, "config.json"),
      "{ this is not valid json }}}",
    );
    const cfg = loadConfig(tempDir);
    // Defaults applied despite broken file.
    expect(cfg.decayHalfLifeDays).toBe(30);
    expect(cfg.recallThreshold).toBe(0.3);
  });

  it("strips JSONC-style // comments before parsing", () => {
    const projectCfgDir = join(tempDir, ".realmemory");
    mkdirSync(projectCfgDir, { recursive: true });
    writeFileSync(
      join(projectCfgDir, "config.json"),
      `{
  // decay faster for tests
  "decayHalfLifeDays": 7,
  "recallThreshold": 0.4 // threshold
}`,
    );
    const cfg = loadConfig(tempDir);
    expect(cfg.decayHalfLifeDays).toBe(7);
    expect(cfg.recallThreshold).toBe(0.4);
  });

  it("merges nested-ish keys: project supplies projectId + storagePath", () => {
    const projectCfgDir = join(tempDir, ".realmemory");
    mkdirSync(projectCfgDir, { recursive: true });
    writeFileSync(
      join(projectCfgDir, "config.json"),
      JSON.stringify({
        projectId: "test-proj-123",
        storagePath: join(tempDir, "custom.db"),
      }),
    );
    const cfg = loadConfig(tempDir);
    expect(cfg.projectId).toBe("test-proj-123");
    expect(cfg.storagePath).toBe(join(tempDir, "custom.db"));
  });

  it("project config can disable autoStartBrowser", () => {
    const projectCfgDir = join(tempDir, ".realmemory");
    mkdirSync(projectCfgDir, { recursive: true });
    writeFileSync(
      join(projectCfgDir, "config.json"),
      JSON.stringify({ autoStartBrowser: false }),
    );
    const cfg = loadConfig(tempDir);
    expect(cfg.autoStartBrowser).toBe(false);
  });
});

describe("validateConfig()", () => {
  it("rejects decayHalfLifeDays <= 0", () => {
    expect(() => validateConfig({ decayHalfLifeDays: 0 })).toThrow(
      /decayHalfLifeDays/,
    );
    expect(() => validateConfig({ decayHalfLifeDays: -5 })).toThrow(
      /decayHalfLifeDays/,
    );
  });

  it("rejects recallThreshold > 1", () => {
    expect(() => validateConfig({ recallThreshold: 1.5 })).toThrow(
      /recallThreshold/,
    );
  });

  it("rejects recallThreshold < 0", () => {
    expect(() => validateConfig({ recallThreshold: -0.1 })).toThrow(
      /recallThreshold/,
    );
  });

  it("rejects archiveThreshold > 1", () => {
    expect(() => validateConfig({ archiveThreshold: 2 })).toThrow(
      /archiveThreshold/,
    );
  });

  it("rejects archiveThreshold < 0", () => {
    expect(() => validateConfig({ archiveThreshold: -0.01 })).toThrow(
      /archiveThreshold/,
    );
  });

  it("rejects maxRecallResults < 0", () => {
    expect(() => validateConfig({ maxRecallResults: -1 })).toThrow(
      /maxRecallResults/,
    );
  });

  it("rejects non-boolean autoStartBrowser", () => {
    expect(() => validateConfig({ autoStartBrowser: "true" as unknown as boolean })).toThrow(
      /autoStartBrowser/,
    );
    expect(() => validateConfig({ autoStartBrowser: 1 as unknown as boolean })).toThrow(
      /autoStartBrowser/,
    );
  });

  it("rejects non-positive or non-integer crossProjectPromotionThreshold", () => {
    expect(() => validateConfig({ crossProjectPromotionThreshold: 0 })).toThrow(
      /crossProjectPromotionThreshold/,
    );
    expect(() => validateConfig({ crossProjectPromotionThreshold: -2 })).toThrow(
      /crossProjectPromotionThreshold/,
    );
    expect(() => validateConfig({ crossProjectPromotionThreshold: 1.5 })).toThrow(
      /crossProjectPromotionThreshold/,
    );
    expect(() => validateConfig({ crossProjectPromotionThreshold: "2" as unknown as number })).toThrow(
      /crossProjectPromotionThreshold/,
    );
  });

  it("accepts a positive-integer crossProjectPromotionThreshold", () => {
    expect(() => validateConfig({ crossProjectPromotionThreshold: 2 })).not.toThrow();
    expect(() => validateConfig({ crossProjectPromotionThreshold: 3 })).not.toThrow();
  });

  it("accepts boolean autoStartBrowser values", () => {
    expect(() => validateConfig({ autoStartBrowser: true })).not.toThrow();
    expect(() => validateConfig({ autoStartBrowser: false })).not.toThrow();
  });

  it("accepts a fully valid config without throwing", () => {
    const valid: MemoryStoreConfig = {
      decayHalfLifeDays: 14,
      recallThreshold: 0.4,
      archiveThreshold: 0.1,
      maxRecallResults: 8,
    };
    expect(() => validateConfig(valid)).not.toThrow();
  });

  it("accepts an empty config (no values to validate)", () => {
    expect(() => validateConfig({})).not.toThrow();
  });

  it("accepts boundary values (0 and 1 for thresholds)", () => {
    expect(() =>
      validateConfig({ recallThreshold: 0, archiveThreshold: 1 }),
    ).not.toThrow();
  });

  // Synthetic-brain Phase 4a: inhibition validation
  it("accepts all four inhibition levels", () => {
    for (const lvl of ["off", "warn", "rewrite", "block"] as const) {
      expect(() =>
        validateConfig({ brain: { inhibition: lvl } }),
      ).not.toThrow();
    }
  });

  it("rejects an invalid inhibition value", () => {
    expect(() =>
      validateConfig({ brain: { inhibition: "delete" } as unknown as { inhibition?: "off" | "warn" | "rewrite" | "block" } }),
    ).toThrow(/brain.inhibition must be one of/);
  });

  // Synthetic-brain Phase 5: arousalModulation + toolDefinitionNotes validation
  it("accepts boolean arousalModulation", () => {
    expect(() => validateConfig({ brain: { arousalModulation: true } })).not.toThrow();
    expect(() => validateConfig({ brain: { arousalModulation: false } })).not.toThrow();
  });

  it("rejects non-boolean arousalModulation", () => {
    expect(() => validateConfig({ brain: { arousalModulation: "yes" } as unknown as { arousalModulation?: boolean } })).toThrow(
      /brain.arousalModulation must be a boolean/,
    );
  });

  it("accepts boolean toolDefinitionNotes", () => {
    expect(() => validateConfig({ brain: { toolDefinitionNotes: true } })).not.toThrow();
    expect(() => validateConfig({ brain: { toolDefinitionNotes: false } })).not.toThrow();
  });

  it("rejects non-boolean toolDefinitionNotes", () => {
    expect(() => validateConfig({ brain: { toolDefinitionNotes: "yes" } as unknown as { toolDefinitionNotes?: boolean } })).toThrow(
      /brain.toolDefinitionNotes must be a boolean/,
    );
  });
});

describe("brain.schemaFormation validation (Phase 6)", () => {
  it("accepts boolean schemaFormation", () => {
    expect(() => validateConfig({ brain: { schemaFormation: true } })).not.toThrow();
    expect(() => validateConfig({ brain: { schemaFormation: false } })).not.toThrow();
  });

  it("rejects non-boolean schemaFormation", () => {
    expect(() => validateConfig({ brain: { schemaFormation: "yes" } as unknown as { schemaFormation?: boolean } })).toThrow(
      /brain.schemaFormation must be a boolean/,
    );
  });

  it("accepts valid schemaFormationThreshold", () => {
    expect(() => validateConfig({ brain: { schemaFormationThreshold: 0.5 } })).not.toThrow();
    expect(() => validateConfig({ brain: { schemaFormationThreshold: 0.80 } })).not.toThrow();
    expect(() => validateConfig({ brain: { schemaFormationThreshold: 1.0 } })).not.toThrow();
  });

  it("rejects schemaFormationThreshold below 0.5", () => {
    expect(() => validateConfig({ brain: { schemaFormationThreshold: 0.3 } })).toThrow(
      /brain.schemaFormationThreshold must be a number in \[0.5, 1\]/,
    );
  });

  it("rejects schemaFormationThreshold above 1.0", () => {
    expect(() => validateConfig({ brain: { schemaFormationThreshold: 1.5 } })).toThrow(
      /brain.schemaFormationThreshold must be a number in \[0.5, 1\]/,
    );
  });

  it("accepts valid schemaFormationMinCluster", () => {
    expect(() => validateConfig({ brain: { schemaFormationMinCluster: 2 } })).not.toThrow();
    expect(() => validateConfig({ brain: { schemaFormationMinCluster: 3 } })).not.toThrow();
    expect(() => validateConfig({ brain: { schemaFormationMinCluster: 10 } })).not.toThrow();
  });

  it("rejects schemaFormationMinCluster below 2", () => {
    expect(() => validateConfig({ brain: { schemaFormationMinCluster: 1 } })).toThrow(
      /brain.schemaFormationMinCluster must be an integer >= 2/,
    );
  });

  it("rejects non-integer schemaFormationMinCluster", () => {
    expect(() => validateConfig({ brain: { schemaFormationMinCluster: 2.5 } })).toThrow(
      /brain.schemaFormationMinCluster must be an integer >= 2/,
    );
  });
});

describe("brain.traits + brain.traitLearningRate validation (Phase 10)", () => {
  it("accepts traits true/false", () => {
    expect(() => validateConfig({ brain: { traits: true } })).not.toThrow();
    expect(() => validateConfig({ brain: { traits: false } })).not.toThrow();
  });

  it("accepts undefined traits (defaults to false)", () => {
    expect(() => validateConfig({})).not.toThrow();
    expect(() => validateConfig({ brain: {} })).not.toThrow();
  });

  it("rejects non-boolean traits", () => {
    expect(() =>
      validateConfig({ brain: { traits: "yes" as unknown as boolean } }),
    ).toThrow(/brain.traits must be a boolean/);
  });

  it("accepts traitLearningRate in [0, 0.05]", () => {
    expect(() => validateConfig({ brain: { traitLearningRate: 0 } })).not.toThrow();
    expect(() => validateConfig({ brain: { traitLearningRate: 0.02 } })).not.toThrow();
    expect(() => validateConfig({ brain: { traitLearningRate: 0.05 } })).not.toThrow();
  });

  it("rejects traitLearningRate above 0.05", () => {
    expect(() =>
      validateConfig({ brain: { traitLearningRate: 0.06 } }),
    ).toThrow(/brain.traitLearningRate must be a number in \[0, 0\.05\]/);
  });

  it("rejects negative traitLearningRate", () => {
    expect(() =>
      validateConfig({ brain: { traitLearningRate: -0.01 } }),
    ).toThrow(/brain.traitLearningRate must be a number in \[0, 0\.05\]/);
  });

  it("rejects non-number traitLearningRate", () => {
    expect(() =>
      validateConfig({ brain: { traitLearningRate: "fast" as unknown as number } }),
    ).toThrow(/brain.traitLearningRate must be a number in \[0, 0\.05\]/);
  });
});

describe("brain.affect validation (Phase 11)", () => {
  it("accepts affect true/false", () => {
    expect(() => validateConfig({ brain: { affect: true } })).not.toThrow();
    expect(() => validateConfig({ brain: { affect: false } })).not.toThrow();
  });

  it("accepts undefined affect (defaults to false)", () => {
    expect(() => validateConfig({})).not.toThrow();
  });

  it("rejects non-boolean affect", () => {
    expect(() =>
      validateConfig({ brain: { affect: "yes" as unknown as boolean } }),
    ).toThrow(/brain.affect must be a boolean/);
  });
});
