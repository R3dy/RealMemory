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

/** One made-up piece of knowledge, put together from different things the demo's own memories say. */
interface DemoKnowledge {
  code: string;
  topic: string;
  title: string;
  /** What is true, what it causes and what ends it. */
  text: string;
  /** What happened, each with words from the memory that tells it. */
  happened: Array<{ in: string; what: string }>;
  /** The words that say the cause, as they are in a memory above. */
  cause: string;
}
const DEMO_KNOWLEDGE: DemoKnowledge[] = [
  {
    code: 'K-001',
    topic: 'auth',
    title: 'Sign-ins drop because the old token ends too early',
    text: 'A refresh ends the old token at once, while other requests still use it. That is why requests fail right after a refresh, and why sessions drop twice a day when the tokens rotate. Saving the new token first, and letting the old one work a little longer, ends both.',
    happened: [
      { in: 'In-flight requests signed with the old token', what: 'Requests failed for up to 30 seconds after a refresh' },
      { in: 'OAuth tokens rotate every 12h', what: 'Sessions dropped when the tokens rotated' },
    ],
    cause: 'In-flight requests signed with the old token failed mid-session',
  },
  {
    code: 'K-002',
    topic: 'aws',
    title: 'Every deploy makes the next request start from nothing',
    text: 'A deploy replaces the running Lambda, and with it everything it kept in memory. That is why caches are empty after a release, and why the first request waits for a new database client. Creating the client outside the handler and filling caches on first use keeps the wait short.',
    happened: [
      { in: 'Assumed lambda would reuse warm containers', what: 'Caches were empty on the first request after a deploy' },
      { in: 'Lambda cold starts in vpc-a', what: 'A cold start took 3.1 seconds' },
    ],
    cause: 'Every deploy resets the execution environment',
  },
  {
    code: 'K-003',
    topic: 'testing',
    title: 'Canvas tests fail because the test machines differ',
    text: 'The test machines draw at different pixel densities, so a click lands on another spot of the canvas. That is why the graph test fails on some of them only; the app has no bug. Setting one fixed density ends most of the random failures.',
    happened: [
      { in: 'Assumed a flake in the graph e2e test', what: 'The graph test failed on some runners only' },
      { in: 'Playwright flake rate dropped 60%', what: 'Random failures dropped by 60% with one fixed density' },
    ],
    cause: 'The test device scale factor differed between CI runners',
  },
  {
    code: 'K-004',
    topic: 'postgres',
    title: 'A popular tag fills the answer with the wrong memories',
    text: 'A tag that many memories share matches hundreds of them, whatever the question is. That makes recall slow, and it fills the context with notes from other projects. Asking for the project and the topic as well ends both.',
    happened: [
      { in: 'Assumed recalling memories by tag alone', what: 'Recall became slow and noisy' },
      { in: 'notes from three other projects', what: 'An agent got notes from three other projects' },
    ],
    cause: 'Popular tags match hundreds of rows',
  },
];

/** What the demo knows, resting on the demo's own memories and judged the way the real one is. */
export function demoRules(memories: Memory[], edges: GraphEdge[]): Knowledge[] {
  const at = '2026-01-01T00:00:00.000Z';
  // the demo's links are laid at random, so only the one written for this map counts as a correction
  const contradicts = edges.filter((e) => e.type === 'contradicts');
  const disputed = new Set(contradicts.filter((e) => e.source !== DEMO_CORRECTION_ID).map((e) => e.target));
  const corrected = new Set(contradicts.filter((e) => e.source === DEMO_CORRECTION_ID).map((e) => e.target));
  return DEMO_KNOWLEDGE.flatMap((d) => {
    const telling = (words: string) => {
      const all = memories.filter((m) => m.status === 'active' && !disputed.has(m.id) && m.content.includes(words));
      return all.find((m) => corrected.has(m.id)) ?? all[0];
    };
    const parts = d.happened.map((h) => ({ what: h.what, m: telling(h.in) }));
    const found = parts.find((x) => x.m?.content.includes(d.cause))?.m;
    if (!found || parts.some((x) => !x.m)) return [];
    const ids = parts.map((x) => x.m!.id);
    const sessions = new Set(parts.map((x) => x.m!.source?.session)).size;
    const against = contradicts
      .filter((e) => ids.includes(e.target) && e.source === DEMO_CORRECTION_ID)
      .map((e) => ({ memoryId: e.source, role: 'counterexample', note: memories.find((m) => m.id === e.source)?.content ?? '' }));
    const stand = against.length ? 'doubt' : sessions >= 2 ? 'belief' : 'hunch';
    return [
      {
        id: `demo-${d.code}`,
        code: d.code,
        lineage: `demo-${d.code}`,
        version: 1,
        status: stand === 'belief' ? 'active' : stand === 'doubt' ? 'needs_review' : 'candidate',
        kind: 'explanation',
        title: d.title,
        pattern: '',
        when: '',
        then: d.text,
        steps: [],
        scope: 'global',
        projectId: null,
        domain: d.topic,
        sourceIds: ids,
        evidence: [
          ...parts.map((x) => ({ memoryId: x.m!.id, role: 'supports', note: x.what, shows: true })),
          { memoryId: found.id, role: 'cause', note: d.cause, shows: true },
        ],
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
          why: stand === 'doubt' ? 'A newer memory corrects something it was built on.' : stand === 'belief' ? `${sessions} separate sessions are behind it, and nothing disputes it.` : 'Only one session is behind it so far.',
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
