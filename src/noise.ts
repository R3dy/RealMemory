/**
 * Noise rows (synthetic-purpose Phase 15).
 *
 * Until v0.21 the plugin wrote several kinds of row that carry no information:
 * "it worked" lessons, `Read <file>` facts, and per-turn state dumps. Nothing
 * writes them any more, but existing databases are full of them. This module is
 * the single definition of what counts as one, shared by:
 *   - `compileRule` (a noise row must never become a reflex rule),
 *   - `getConsolidationCandidates` (or a permanent task_pattern),
 *   - `realmemory-mcp --clean-noise` (which archives them).
 *
 * Matching is on the exact old templates, anchored at the start of the content
 * and tied to the memory type (plus the old tag where one was always written).
 * A row whose text was edited by hand no longer matches and is left alone.
 *
 * Pure functions, no I/O.
 *
 * See `docs/architecture/synthetic-purpose.md` §12, Phase 15.
 */

import type { Memory } from "./types";

/** Which old template a noise row came from. */
export type NoiseKind =
  | "observed-success" // "expected success, observed success" lessons
  | "false-alarm" // a successful read/grep whose *content* contained "error:"
  | "file-read" // "Read package.json"
  | "tool-outcome" // "Tool outcome (bash): success — ls"
  | "tool-mix" // "I used bash successfully this session"
  | "reflex-state"; // "I have 26 reflex rules cached (arousal 0.20)."

/** One-line explanation per kind, for the `--clean-noise` report. */
export const NOISE_LABELS: Record<NoiseKind, string> = {
  "observed-success": '"it worked" lessons',
  "false-alarm": "false alarms (file text contained \"error:\")",
  "file-read": '"Read <file>" facts',
  "tool-outcome": '"Tool outcome" rows',
  "tool-mix": '"I used <tool>" rows',
  "reflex-state": '"I have N reflex rules" rows',
};

/** The memory fields the classifier reads. */
export type NoiseInput = Pick<Memory, "content" | "tags"> & { type: string };

// Consolidation copied episode text verbatim into `task_pattern` rows, so the
// lesson templates are matched in both types.
const LESSON_TYPES = new Set(["lesson_learned", "task_pattern"]);

/**
 * Classify a memory as noise, or return null when it is not.
 *
 * `false-alarm` covers read/grep/glob only. OpenCode does not call
 * `tool.execute.after` when one of these fails, so every "observed error" row
 * for them came from a successful call whose output merely contained "error:".
 */
export function classifyNoise(memory: NoiseInput): NoiseKind | null {
  const { content, type, tags } = memory;

  if (LESSON_TYPES.has(type)) {
    if (/^Prediction error \([^)]*\): expected success, observed success(?: — |$)/.test(content)) {
      return "observed-success";
    }
    if (/^Prediction error \((?:read|grep|glob)\): expected failure, observed error(?: — |$)/.test(content)) {
      return "false-alarm";
    }
    if (/^Tool outcome(?: \([^)]*\): (?:error|success) — |: \(no capture\)$)/.test(content)) {
      return "tool-outcome";
    }
    return null;
  }

  if (type === "codebase_fact") {
    return tags.includes("file-read") && tags.includes("auto-captured") && /^Read \S/.test(content)
      ? "file-read"
      : null;
  }

  if (type === "self_model") {
    if (tags.includes("tool-mix") && /^I used \S+ (?:successfully|with errors) this session/.test(content)) {
      return "tool-mix";
    }
    if (tags.includes("reflex-state") && /^I have \d+ reflex rules cached \(arousal /.test(content)) {
      return "reflex-state";
    }
  }
  return null;
}

/** `metadata.source` values of lessons the plugin recorded by watching a call fail. */
export const OBSERVED_FAILURE_SOURCES = ["prediction-error", "tool.execute.after"] as const;

/** Whether the plugin wrote this lesson itself after a tool call failed. */
export function isObservedFailure(memory: Pick<Memory, "metadata">): boolean {
  const source = (memory.metadata as Record<string, unknown> | undefined)?.source;
  return (OBSERVED_FAILURE_SOURCES as readonly unknown[]).includes(source);
}
