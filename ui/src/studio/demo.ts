/**
 * Demo-mode content. Only used when the UI is NOT connected to a live
 * RealMemory server (static demo build, cloud preview, imported file), and
 * always shown under the DEMO WORKSPACE chip with a synthetic-data note.
 * Live mode never reads these files.
 */
import experience from './fixtures/synthetic-experience.json';
import evaluation from './fixtures/synthetic-evaluation-summary.json';
import { DEMO_CORRECTION_ID, type GraphEdge, type Memory } from '../lib/data';
import type { EvalSummary, Knowledge } from './api';

export const DEMO_WORKSPACE = { name: 'Atlas', snapshotLabel: experience.workspace.snapshotLabel };

/** One made-up rule: the topic its memories are in, and the words they share. */
interface DemoRule {
  code: string;
  topic: string;
  says: string;
  title: string;
  when: string;
  then: string;
  /** Leave out to use every session that says it. */
  only?: number;
}
const DEMO_RULES: DemoRule[] = [
  { code: 'K-001', topic: 'ci', says: 'explicit migrate step', title: 'Migrate in a step of its own', when: 'A deploy includes a schema change.', then: 'Run the migration as its own pipeline step, and stop the deploy when the schema does not match.' },
  { code: 'K-002', topic: 'auth', says: 'Overlap token validity', title: 'Overlap old and new tokens', when: 'A token is refreshed.', then: 'Save the new token first, and let the old one stay valid until requests in flight are done.' },
  { code: 'K-003', topic: 'testing', says: 'Pin deviceScaleFactor', title: 'Pin the device scale factor in canvas tests', when: 'A canvas hit test fails on some runners only.', then: 'Pin deviceScaleFactor and the viewport before you suspect the app.' },
  { code: 'K-004', topic: 'react', says: 'outside StrictMode', title: 'Mount WebGL canvases outside StrictMode', when: 'A page draws with WebGL.', then: 'Mount the canvas outside StrictMode, so it is not created twice.', only: 1 },
  { code: 'K-005', topic: 'postgres', says: 'compound tag filters', title: 'Never filter by tag alone', when: 'A query filters memories by tag.', then: 'Add scope, topic and a minimum weight to the filter.', only: 1 },
];

/** The demo's rules, resting on the demo's own memories and judged the way the real ones are. */
export function demoRules(memories: Memory[], edges: GraphEdge[]): Knowledge[] {
  const at = '2026-01-01T00:00:00.000Z';
  // the demo's links are laid at random, so only the one written for this map counts as a correction
  const disputed = new Set(edges.filter((e) => e.type === 'contradicts' && e.source !== DEMO_CORRECTION_ID).map((e) => e.target));
  return DEMO_RULES.flatMap((d) => {
    const says = memories.filter((m) => m.status === 'active' && m.domain === d.topic && !disputed.has(m.id) && (m.metadata?.lesson ?? '').includes(d.says)).slice(0, d.only ?? 6);
    if (!says.length) return [];
    const ids = says.map((m) => m.id);
    const sessions = new Set(says.map((m) => m.source?.session)).size;
    const against = edges
      .filter((e) => e.type === 'contradicts' && ids.includes(e.target) && e.source === DEMO_CORRECTION_ID)
      .map((e) => ({ memoryId: e.source, role: 'counterexample', note: memories.find((m) => m.id === e.source)?.content ?? '' }));
    const stand = against.length ? 'doubt' : sessions >= 2 ? 'belief' : 'hunch';
    return [
      {
        id: `demo-${d.code}`,
        code: d.code,
        lineage: `demo-${d.code}`,
        version: 1,
        status: stand === 'belief' ? 'active' : stand === 'doubt' ? 'needs_review' : 'candidate',
        kind: 'procedure',
        title: d.title,
        pattern: '',
        when: d.when,
        then: d.then,
        steps: [],
        scope: 'global',
        projectId: null,
        domain: d.topic,
        sourceIds: ids,
        evidence: ids.map((memoryId) => ({ memoryId, role: 'supports', note: '', shows: true })),
        counterexamples: [],
        exceptions: [],
        issues: [],
        memoryId: null,
        runId: null,
        supersedes: null,
        standing: {
          stand,
          sessions,
          needed: 2,
          vouched: false,
          against,
          why: stand === 'doubt' ? 'A newer memory corrects something it was built on.' : stand === 'belief' ? `${sessions} separate sessions show it, and nothing disputes it.` : 'Only one session shows it so far.',
        },
        createdAt: at,
        updatedAt: at,
      } satisfies Knowledge,
    ];
  });
}

export const DEMO_EVAL: { summary: EvalSummary; regression: typeof evaluation.illustratedRegression } = {
  summary: {
    cases: evaluation.cases,
    completedPairs: evaluation.cases,
    errors: { off: 0, on: 0 },
    taskSuccess: { off: evaluation.taskSuccess.memoryOff, on: evaluation.taskSuccess.memoryOn },
    repeatedKnownFailures: { off: evaluation.repeatedKnownFailures.memoryOff, on: evaluation.repeatedKnownFailures.memoryOn, applicable: evaluation.cases },
    supportedDecisions: { off: evaluation.validSupportingEvidence.memoryOff, on: evaluation.validSupportingEvidence.memoryOn },
    paired: evaluation.pairedOutcomes,
    families: evaluation.taskFamilies,
    regressions: [{ caseId: evaluation.illustratedRegression.id, family: 'Environment changes', title: evaluation.illustratedRegression.title }],
  },
  regression: evaluation.illustratedRegression,
};
