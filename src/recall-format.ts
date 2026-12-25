import type { RecallResult } from "./types";

/** Format recall results as a readable system message for injection. */
export function formatRecallResults(results: RecallResult[], opts: { cite?: boolean } = {}): string {
  if (results.length === 0) return "";
  const lines = ["## Relevant memories from previous sessions", ""];
  results.forEach((r, i) => {
    const m = r.memory;
    lines.push(`${i + 1}. ${opts.cite ? `[mem:${m.id}] ` : ""}[${m.type}, weight: ${m.weight.toFixed(2)}] ${m.content}`);
    if (r.related.length > 0) {
      const relatedStr = r.related.map((rel) => `"${rel.content}"`).join("; ");
      lines.push(`   Related: ${relatedStr}`);
    }
  });
  return lines.join("\n");
}
