/**
 * Demo-mode content. Only used when the UI is NOT connected to a live
 * RealMemory server (static demo build, cloud preview, imported file), and
 * always shown under the DEMO WORKSPACE chip with a synthetic-data note.
 * Live mode never reads these files.
 */
import experience from './fixtures/synthetic-experience.json';
import evaluation from './fixtures/synthetic-evaluation-summary.json';
import type { EvalSummary, Knowledge, KnowledgeDetail } from './api';

export const DEMO_WORKSPACE = { name: 'Atlas', snapshotLabel: experience.workspace.snapshotLabel };

const now = '2026-01-01T00:00:00.000Z';
const s = experience.schema;

export const DEMO_KNOWLEDGE: Knowledge = {
  id: 'demo-k-0196',
  code: s.id,
  lineage: 'demo-k-0196',
  version: 1,
  status: 'active',
  kind: 'procedure',
  title: s.title,
  pattern: 'Forward correctness and recovery viability can fail independently.',
  when: s.when,
  then: s.then,
  steps: s.steps,
  scope: 'project',
  projectId: null,
  domain: 'release',
  sourceIds: s.sourceIds,
  evidence: experience.episodes
    .filter((e) => e.role === 'supports')
    .map((e) => ({ memoryId: e.id, note: e.contribution, role: 'supports' })),
  counterexamples: [],
  exceptions: experience.episodes
    .filter((e) => e.role === 'qualifies')
    .map((e) => ({ memoryId: e.id, note: s.exception, role: 'exception' })),
  issues: [],
  memoryId: null,
  runId: null,
  supersedes: null,
  createdAt: now,
  updatedAt: now,
};

export const DEMO_KNOWLEDGE_DETAIL: KnowledgeDetail = {
  knowledge: DEMO_KNOWLEDGE,
  versions: [DEMO_KNOWLEDGE],
  sources: experience.episodes.map((e) => ({
    id: e.id,
    content: `${e.title} ${e.description}`,
    type: e.role === 'qualifies' ? 'contextual_note' : 'lesson_learned',
    scope: 'project',
    domain: 'release',
    status: 'active',
    createdAt: now,
    weight: 0.7,
  })),
};

/** Headline/role text per demo episode, keyed by its fixture id. */
export const DEMO_EPISODES = Object.fromEntries(experience.episodes.map((e) => [e.id, e]));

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
