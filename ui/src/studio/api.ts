/**
 * Client for the Studio endpoints (src/browser/local-api.ts).
 *
 * Reads are plain GETs. Changes go through `command()`, which posts JSON to
 * /api/command/<name> with the per-process token the server writes into the
 * page. Commands only work when the page itself is served by RealMemory on
 * 127.0.0.1 / localhost; everywhere else the Studio is read-only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDataSourceInfo, initDataSource } from '../lib/data';
import { useUiStore } from '../lib/ui-store';

export function apiBase(): string {
  return getDataSourceInfo().baseUrl ?? '';
}

export function isLive(): boolean {
  return getDataSourceInfo().mode === 'live';
}

export function studioToken(): string | null {
  const meta = document.querySelector('meta[name="realmemory-token"]');
  return meta?.getAttribute('content') || null;
}

/** True when this page can send commands (served by RealMemory itself). */
export function canCommand(): boolean {
  return isLive() && !!studioToken() && apiBase() === '';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `HTTP ${res.status}`, res.status);
  return body as T;
}

export async function command<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const token = studioToken();
  if (!token || !isLive()) throw new ApiError('Changes are only possible in the app served by RealMemory on this machine.', 403);
  const res = await fetch(`/api/command/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-RealMemory-Token': token },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((out as { error?: string }).error ?? `HTTP ${res.status}`, res.status);
  // anything that changes memory also changes the graph the other views draw
  void initDataSource(apiBase());
  window.dispatchEvent(new CustomEvent('rm:studio-changed', { detail: { name } }));
  return out as T;
}

/**
 * Fetch a Studio read in live mode; returns `null` data in demo/import mode
 * so callers can show the labelled demo fixture or an honest empty state.
 * Re-fetches after any command and when the data source changes.
 */
export function useStudio<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const { dataVersion } = useUiStore();
  const [tick, setTick] = useState(0);
  const live = isLive();
  const key = path && live ? `${path}#${dataVersion}#${tick}` : null;
  const [state, setState] = useState<{ path: string | null; key: string | null; data: T | null; error: string | null }>({ path: null, key: null, data: null, error: null });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const on = () => setTick((t) => t + 1);
    window.addEventListener('rm:studio-changed', on);
    return () => window.removeEventListener('rm:studio-changed', on);
  }, []);

  useEffect(() => {
    if (!path || !key) return;
    let cancelled = false;
    getJSON<T>(path)
      .then((d) => {
        if (!cancelled) setState({ path, key, data: d, error: null });
      })
      .catch((e: Error) => {
        if (!cancelled) setState((s) => ({ path, key, data: s.path === path ? s.data : null, error: e.message }));
      });
    return () => {
      cancelled = true;
    };
  }, [path, key]);
  // keep showing the last result for the same path while it refreshes
  const data = key && state.path === path ? state.data : null;
  const error = key && state.path === path ? state.error : null;
  const loading = !!key && state.key !== key && !(state.path === path && state.data);

  useEffect(() => {
    if (!opts.pollMs || !path || !live) return;
    const t = window.setInterval(() => setTick((x) => x + 1), opts.pollMs);
    return () => window.clearInterval(t);
  }, [opts.pollMs, path, live]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, live, refresh };
}

// ---------------------------------------------------------------------------
// Shapes returned by the server

export interface SystemInfo {
  key: 'episodic' | 'semantic' | 'procedural' | 'working';
  label: string;
  types: string[];
  description: string;
  active: number;
  archived: number;
  available: boolean;
  ids?: string[];
  at?: string | null;
  /** Working only: what the ids come from, and the question asked when it was a recall. */
  from?: 'turn' | 'recall' | null;
  query?: string | null;
}

export interface TraceEntry {
  id: string;
  content: string;
  type: string;
  scope: string;
  domain: string | null;
  relevance?: number;
  weight: number;
  score?: number;
  matchedBy?: string;
  rank?: number;
  via?: string;
  relationship?: string;
  direction?: string;
}

export interface RecallTrace {
  id: string;
  query: string;
  scope: string;
  projectId: string | null;
  origin: string;
  mode: string;
  eligibleCount: number;
  threshold: number | null;
  limit: number | null;
  candidates: TraceEntry[];
  selected: TraceEntry[];
  related: TraceEntry[];
  context: string;
  sideEffects: { accessBumped?: string[]; note?: string };
  createdAt: string;
}

export interface MemoryEvent {
  seq: number;
  memoryId: string;
  action: string;
  reason: string | null;
  actor: string;
  detail: Record<string, unknown>;
  recordedAt: string;
}

export interface InspectRecord {
  memory: {
    id: string;
    content: string;
    type: string;
    scope: string;
    domain?: string;
    category?: string;
    tags: string[];
    weight: number;
    confidence: number;
    createdAt: string;
    updatedAt: string;
    accessCount: number;
    reinforcementCount: number;
    status: 'active' | 'archived';
    source: Record<string, unknown>;
    metadata: Record<string, unknown>;
  };
  relationships: Array<{
    id: string;
    type: string;
    direction: 'outgoing' | 'incoming';
    createdAt: string;
    other: { id: string; content: string; type: string; status: string; domain: string | null };
  }>;
  events: MemoryEvent[];
  knowledge: Array<{ id: string; code: string; title: string; status: string; version: number; role: string }>;
  traces: Array<{ id: string; query: string; created_at: string }>;
}

export interface PurgeReach {
  memoryId: string;
  exists: boolean;
  status: string | null;
  relationships: number;
  knowledge: Array<{ id: string; code: string; title: string; status: string }>;
  recallTraces: number;
  lifecycleEvents: number;
  telemetryEvents: number;
  telemetryRetention: number;
  limits: string[];
}

export interface EvidenceNote {
  memoryId: string;
  note: string;
  role: string;
  /** This memory shows the rule by itself. */
  shows?: boolean;
}

/** Where a rule stands on the evidence stored right now. */
export interface Standing {
  stand: 'hunch' | 'belief' | 'doubt';
  /** Separate sessions that show it. */
  sessions: number;
  needed: number;
  vouched: boolean;
  against: EvidenceNote[];
  why: string;
}

export interface Knowledge {
  id: string;
  code: string;
  lineage: string;
  version: number;
  status: 'candidate' | 'active' | 'needs_review' | 'superseded' | 'rejected' | 'retired';
  kind: string;
  title: string;
  pattern: string;
  when: string;
  then: string;
  steps: string[];
  scope: string;
  projectId: string | null;
  domain: string | null;
  sourceIds: string[];
  evidence: EvidenceNote[];
  counterexamples: EvidenceNote[];
  exceptions: EvidenceNote[];
  issues: string[];
  memoryId: string | null;
  runId: string | null;
  supersedes: string | null;
  standing?: Standing;
  createdAt: string;
  updatedAt: string;
}

export interface ConsolidationRun {
  id: string;
  scope: { ids?: string[] | null; domain?: string | null; projectId?: string | null };
  status: string;
  method: string;
  summary: { sources?: number; groups?: number; created?: number; versioned?: number; unchanged?: number; noRule?: number };
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface KnowledgeDetail {
  knowledge: Knowledge;
  versions: Knowledge[];
  sources: Array<
    | { id: string; content: string; type: string; scope: string; domain: string | null; status: string; createdAt: string; weight: number; missing?: undefined }
    | { id: string; missing: true }
  >;
}

export interface EvalSummary {
  cases: number;
  completedPairs: number;
  errors: { off: number; on: number };
  taskSuccess: { off: number; on: number };
  repeatedKnownFailures: { off: number; on: number; applicable: number };
  supportedDecisions: { off: number; on: number };
  paired: { passBoth: number; improve: number; regress: number; failBoth: number };
  families: Array<{ name: string; cases: number; off: number; on: number }>;
  regressions: Array<{ caseId: string; family: string; title: string }>;
}

export interface EvalRun {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  taskSet: string;
  taskSetVersion: string;
  config: {
    provider: string;
    model: string;
    harness: string;
    recall: { scope: string; limit: number; traverse: boolean };
    budget: { maxOutputChars: number; contextChars: number };
    rubric: string;
    /** How many cases the run answers; missing on older runs. */
    cases?: number;
  };
  snapshot: { takenAt?: string; sha256?: string; memories?: number; activeMemories?: number; activeKnowledge?: number; projectId?: string | null };
  summary: EvalSummary | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface EvalCase {
  id: string;
  runId: string;
  caseId: string;
  family: string;
  condition: 'off' | 'on';
  status: 'passed' | 'failed' | 'error' | 'cancelled';
  passed: boolean;
  output: string;
  retrieved: Array<{ id: string; type: string; scope: string; domain: string | null; createdAt: string }>;
  grade: {
    missing?: string[];
    forbidden?: string[];
    repeatedKnownFailure?: boolean;
    cited?: string[];
    validEvidence?: string[];
    invalidEvidence?: Array<{ id: string; why: string }>;
  };
  error: string | null;
}

export interface TaskSetInfo {
  file: string;
  name: string;
  version: string;
  cases: number;
  error?: string;
}

export interface Capabilities {
  commands: boolean;
  projectId: string | null;
  summaryProvider: { provider: string; model: string } | null;
  recallMode: string;
  taskSetDir: string;
}
