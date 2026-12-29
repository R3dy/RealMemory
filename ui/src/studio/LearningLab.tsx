import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import StudioDialog from './Dialog';
import Icon from './Icon';
import { canCommand, command, useStudio, type Capabilities, type EvalCase, type EvalRun, type EvalSummary, type TaskSetInfo } from './api';
import { DEMO_EVAL } from './demo';
import { fmtPct, fmtTime, pct } from './systems';

type Outcome = 'pass' | 'improved' | 'regress' | 'fail' | 'error';
const OUTCOME_LABEL: Record<Outcome, string> = {
  pass: 'Passed in both conditions',
  improved: 'Failed without memory; passed with memory',
  regress: 'Passed without memory; failed with memory',
  fail: 'Failed in both conditions',
  error: 'Did not complete in one or both conditions',
};

/**
 * LEARNING LAB: paired evaluation, memory off vs on, against a frozen
 * snapshot. Every figure is computed from persisted per-case results; with no
 * completed run it says so.
 */
export default function LearningLab() {
  const [params, setParams] = useSearchParams();
  const runs = useStudio<{ runs: EvalRun[]; taskSets: TaskSetInfo[] }>('/api/evals', { pollMs: 2000 });
  const live = runs.live;
  const list = runs.data?.runs ?? [];
  const runId = params.get('run') ?? list[0]?.id ?? null;
  const detail = useStudio<{ run: EvalRun; cases: EvalCase[] }>(live && runId ? `/api/evals/${runId}` : null, {
    pollMs: list.find((r) => r.id === runId)?.status === 'running' ? 1500 : undefined,
  });
  const run = live ? detail.data?.run ?? null : null;
  const cases = useMemo(() => (live ? detail.data?.cases ?? [] : []), [live, detail.data]);
  const summary: EvalSummary | null = live ? run?.summary ?? null : DEMO_EVAL.summary;
  const [protocolOpen, setProtocolOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [caseOpen, setCaseOpen] = useState<string | null>(null);
  const isTest = run?.config.provider === 'test';

  const pairs = useMemo(() => pairCases(cases), [cases]);
  const outcomes: Array<{ id: string; outcome: Outcome; family: string }> = live
    ? pairs.map((p) => ({ id: p.caseId, family: p.family, outcome: outcomeOf(p.off, p.on) }))
    : [
        ...Array(DEMO_EVAL.summary.paired.passBoth).fill('pass'),
        ...Array(DEMO_EVAL.summary.paired.improve).fill('improved'),
        ...Array(DEMO_EVAL.summary.paired.regress).fill('regress'),
        ...Array(DEMO_EVAL.summary.paired.failBoth).fill('fail'),
      ].map((o, i) => ({ id: `S-${String(i + 1).padStart(2, '0')}`, outcome: o as Outcome, family: '' }));

  const n = summary?.completedPairs ?? 0;
  const delta = summary && n ? pct(summary.taskSuccess.on, n) - pct(summary.taskSuccess.off, n) : 0;
  const famMax = Math.max(1, ...(summary?.families ?? []).map((f) => f.cases));
  const regression = live ? (summary?.regressions[0] ? pairs.find((p) => p.caseId === summary.regressions[0].caseId) : null) : null;
  const running = run && (run.status === 'running' || run.status === 'queued');
  const done = cases.filter((c) => c.status !== 'cancelled').length;
  const total = (run?.summary?.cases ?? 0) * 2 || Math.max(done, 1);
  const empty = live && (!run || (!summary?.completedPairs && !running));

  return (
    <section className="studio-view lab-view" aria-labelledby="lab-heading">
      <div className="view-heading">
        <div>
          <p className="overline">Brain</p>
          <h1 id="lab-heading">
            Evaluations<span>.</span>
          </h1>
          <p className="rm-lede">Run the same tasks with memory off and on, and measure the difference.</p>
        </div>
        <div className="heading-actions">
          <button className="subtle-button" type="button" onClick={() => setProtocolOpen(true)}>
            <Icon name="sliders" />
            Evaluation protocol
          </button>
          {running && canCommand() ? (
            <button className="primary-button" type="button" onClick={() => void command('eval-cancel', { id: run!.id })}>
              <Icon name="stop" />
              Cancel run
            </button>
          ) : (
            <button className="primary-button" type="button" onClick={() => setStartOpen(true)}>
              <Icon name="play" />
              Run evaluation
            </button>
          )}
        </div>
      </div>

      <div className="eval-context">
        {live ? (
          run ? (
            <>
              <span>
                <Icon name="flask" />
                {isTest ? 'Paired evaluation · deterministic test provider' : `Paired evaluation · ${run.config.model}`}
              </span>
              <span>
                {run.taskSet} v{run.taskSetVersion} · {summary?.cases ?? '—'} cases
              </span>
              <span>Frozen snapshot {run.snapshot.sha256?.slice(0, 8)} · {fmtTime(run.snapshot.takenAt)}</span>
              <span className="eval-state">
                <Icon name={running ? 'pulse' : run.status === 'completed' ? 'check' : 'warning'} />
                {running ? `Running ${done} / ${total} answers` : run.status === 'completed' ? 'Comparison complete' : `Run ${run.status}${run.error ? `: ${run.error}` : ''}`}
              </span>
            </>
          ) : (
            <span>
              <Icon name="flask" />
              No evaluation yet
            </span>
          )
        ) : (
          <>
            <span>
              <Icon name="flask" />
              Synthetic paired evaluation
            </span>
            <span>{DEMO_EVAL.summary.cases} held-out scenarios</span>
            <span>Frozen memory snapshot 024</span>
            <span className="eval-state">
              <Icon name="check" />
              Demo data
            </span>
          </>
        )}
        {live && list.length > 1 && (
          <label className="rm-run-pick">
            <span className="sr-only">Evaluation run</span>
            <select
              value={runId ?? ''}
              onChange={(e) => {
                const next = new URLSearchParams(params);
                next.set('run', e.target.value);
                setParams(next, { replace: true });
              }}
            >
              {list.map((r) => (
                <option key={r.id} value={r.id}>
                  {fmtTime(r.createdAt)} · {r.taskSet} · {r.status}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {empty ? (
        <div className="rm-empty-panel">
          <Icon name="chart" />
          <h2>No evaluation yet.</h2>
          <p>
            A run answers each task twice, with memory off and on, against a frozen copy of the store, then grades both with the task set’s rubric. Put task sets in{' '}
            <code>{runs.data ? (runs.data.taskSets[0]?.file.replace(/[^/]+$/, '') || '~/.config/realmemory/evals/') : '~/.config/realmemory/evals/'}</code> and choose one here.
          </p>
          <button className="primary-button" type="button" onClick={() => setStartOpen(true)}>
            <Icon name="play" />
            Run evaluation
          </button>
        </div>
      ) : (
        summary && (
          <>
            <div className="eval-metrics">
              <article className="gain-metric">
                <span>Task success with memory</span>
                <div>
                  <strong>
                    {fmtPct(summary.taskSuccess.on, n)}
                    <small>%</small>
                  </strong>
                  {n > 0 && <span className="gain-badge">{`${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)} pp`}</span>}
                </div>
                <p>
                  <b>
                    {summary.taskSuccess.on} / {n}
                  </b>{' '}
                  passed <span>vs {summary.taskSuccess.off} / {n} without memory</span>
                </p>
                <div className="metric-comparison">
                  <span style={{ width: `${pct(summary.taskSuccess.off, n)}%` }} />
                  <i style={{ width: `${pct(summary.taskSuccess.on, n)}%` }} />
                </div>
              </article>
              <article>
                <span>Repeated known failures</span>
                <div>
                  <strong>{summary.repeatedKnownFailures.on}</strong>
                  <span className="previous-value">from {summary.repeatedKnownFailures.off}</span>
                </div>
                <p>
                  Previously learned mistakes, repeated{live ? ` (${summary.repeatedKnownFailures.applicable} cases define one)` : ''}.
                </p>
                <div className="failure-dots" aria-hidden="true">
                  {Array.from({ length: Math.min(40, Math.max(summary.repeatedKnownFailures.off, summary.repeatedKnownFailures.on)) }, (_, i) => (
                    <i key={i} className={i >= summary.repeatedKnownFailures.on ? 'resolved' : ''} />
                  ))}
                </div>
              </article>
              <article>
                <span>Decisions with supporting evidence</span>
                <div>
                  <strong>
                    {summary.supportedDecisions.on}
                    <small>/ {n}</small>
                  </strong>
                  <span className="previous-value">from {summary.supportedDecisions.off}</span>
                </div>
                <p>Passed and cited valid, applicable sources.</p>
                <div className="trace-quality">
                  <Icon name="link" />
                  <span>Evidence checked against retrieval, scope & time</span>
                </div>
              </article>
            </div>

            <div className="evaluation-grid">
              <section className="family-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Results per kind of task</h2>
                    <p>Same tasks. Same model. Memory is the changed condition.</p>
                  </div>
                  <div className="chart-legend">
                    <span>
                      <i />
                      Off
                    </span>
                    <span>
                      <i className="mint-bg" />
                      On
                    </span>
                  </div>
                </div>
                <div className="family-bars">
                  {summary.families.map((f) => (
                    <div key={f.name} className={`family-row${f.on < f.off ? ' regression-row' : ''}`} title={`${f.name}: memory off ${f.off} of ${f.cases}; memory on ${f.on} of ${f.cases}`}>
                      <span className="family-name">{f.name}</span>
                      <div className="family-track">
                        <span style={{ width: `${(f.off / famMax) * 100}%` }} aria-label={`Memory off ${f.off} of ${f.cases}`} />
                        <i style={{ width: `${(f.on / famMax) * 100}%` }} aria-label={`Memory on ${f.on} of ${f.cases}`} />
                      </div>
                      <span className="family-value" aria-label={`${f.off} to ${f.on} of ${f.cases}`}>
                        {f.off}→{f.on}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="chart-baseline">
                  <span>Successful tasks</span>
                  <span>0</span>
                  <span>{Math.round(famMax / 2)}</span>
                  <span>{famMax} / {famMax}</span>
                </div>
              </section>
              <aside className="regression-panel">
                <div className="regression-heading">
                  <span className="warning-symbol">
                    <Icon name={summary.paired.regress ? 'warning' : 'check'} />
                  </span>
                  <span>
                    {summary.paired.regress} REGRESSION{summary.paired.regress === 1 ? '' : 'S'} TO INVESTIGATE
                  </span>
                </div>
                <h2>
                  Learning includes
                  <br /> revision.
                </h2>
                {live ? (
                  regression ? (
                    <>
                      <div className="regression-id">
                        {regression.caseId} <span>{summary.regressions[0].title !== regression.caseId ? summary.regressions[0].title : regression.family}</span>
                      </div>
                      <div className="regression-result">
                        <span className="result-pass">MEMORY OFF · PASS</span>
                        <p>{clip(regression.off?.output)}</p>
                      </div>
                      <div className="regression-result">
                        <span className="result-fail">MEMORY ON · FAIL</span>
                        <p>{failWhy(regression.on)}</p>
                      </div>
                      <div className="revision-rule">
                        <span>RETRIEVED WITH MEMORY</span>
                        <p>{regression.on?.retrieved.length ? `${regression.on.retrieved.length} memories: ${regression.on.retrieved.map((r) => r.id.slice(-6)).join(', ')}` : 'Nothing was retrieved.'}</p>
                      </div>
                      <button className="regression-button" type="button" onClick={() => setCaseOpen(regression.caseId)}>
                        Inspect the evidence
                        <Icon name="search" />
                      </button>
                    </>
                  ) : (
                    <p className="rm-muted">No case passed without memory and failed with it in this run.</p>
                  )
                ) : (
                  <>
                    <div className="regression-id">
                      {DEMO_EVAL.regression.id} <span>{DEMO_EVAL.regression.title}</span>
                    </div>
                    <div className="regression-result">
                      <span className="result-pass">MEMORY OFF · PASS</span>
                      <p>{DEMO_EVAL.regression.memoryOff}</p>
                    </div>
                    <div className="regression-result">
                      <span className="result-fail">MEMORY ON · FAIL</span>
                      <p>{DEMO_EVAL.regression.memoryOn}</p>
                    </div>
                    <div className="revision-rule">
                      <span>PROPOSED REVISION</span>
                      <p>{DEMO_EVAL.regression.proposedRevision}</p>
                    </div>
                  </>
                )}
              </aside>
            </div>

            <section className="paired-outcomes">
              <div className="outcome-heading">
                <div>
                  <h2>Every outcome stays visible.</h2>
                  <p>Paired results across the same {summary.cases} scenarios</p>
                </div>
                <div className="outcome-legend">
                  <span>
                    <i className="outcome-pass" />
                    {summary.paired.passBoth} pass both
                  </span>
                  <span>
                    <i className="outcome-improved" />
                    {summary.paired.improve} improve
                  </span>
                  <span>
                    <i className="outcome-regress" />
                    {summary.paired.regress} regress{summary.paired.regress === 1 ? 'es' : ''}
                  </span>
                  <span>
                    <i className="outcome-fail" />
                    {summary.paired.failBoth} fail both
                  </span>
                </div>
              </div>
              <div className="outcome-grid" aria-label={`Paired results for ${outcomes.length} scenarios`}>
                {outcomes.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`outcome-${o.outcome === 'error' ? 'fail rm-outcome-error' : o.outcome}`}
                    aria-label={`${o.id}: ${OUTCOME_LABEL[o.outcome]}`}
                    title={`${o.id}${o.family ? ` · ${o.family}` : ''}: ${OUTCOME_LABEL[o.outcome]}`}
                    onClick={() => live && setCaseOpen(o.id)}
                  />
                ))}
              </div>
            </section>
          </>
        )
      )}

      <div className="evaluation-footnote">
        <Icon name="flask" />
        {!live
          ? 'Synthetic demonstration data. These figures illustrate the evaluation workflow and are not measured RealMemory performance.'
          : isTest
            ? 'Deterministic test provider: it answers only from the memory context it is given, so these results measure whether retrieval surfaced what each rubric needs, not model quality. The result belongs to the whole memory condition, not one rule.'
            : run
              ? 'Measured on your task set against a frozen snapshot. The result belongs to the whole memory condition, not to any single rule.'
              : 'Results appear here after a run completes.'}
      </div>

      <StudioDialog title="Evaluation protocol" open={protocolOpen} onClose={() => setProtocolOpen(false)}>
        <h2>Isolate what memory changes.</h2>
        {run ? (
          <>
            <p>
              {summary?.cases ?? 0} cases from <b>{run.taskSet}</b> v{run.taskSetVersion}, each answered twice and graded with the same rubric.
            </p>
            <ul>
              <li>{isTest ? 'Built-in test, no model' : `Model: ${run.config.model}`}</li>
              <li>Harness: {run.config.harness}</li>
              <li>Recall with memory on: scope {run.config.recall.scope}, limit {run.config.recall.limit}, follows links</li>
              <li>Budget: {run.config.budget.maxOutputChars} output characters, {run.config.budget.contextChars} context characters</li>
              <li>Rubric: {run.config.rubric}</li>
              <li>
                Snapshot: sha256 {run.snapshot.sha256?.slice(0, 16)}…, {run.snapshot.activeMemories} active memories, {run.snapshot.activeKnowledge} active rules, frozen {fmtTime(run.snapshot.takenAt)}
              </li>
              <li>Each “on” recall runs in a rolled-back transaction on the snapshot copy, so no case writes into the snapshot or the live store.</li>
            </ul>
            <h3>Reading the result</h3>
            <p>Denominators are completed pairs only. Cases that errored or were cancelled are counted separately ({summary?.errors.off ?? 0} off, {summary?.errors.on ?? 0} on).</p>
          </>
        ) : live ? (
          <p>No run yet. A run records the task-set version, provider and model, harness, rubric, budgets and a frozen snapshot of the store, then answers each case with memory off and on.</p>
        ) : (
          <>
            <p>48 held-out scenarios are evaluated twice against a fixed grading rubric. The changed condition is access to a frozen memory snapshot.</p>
            <p>
              <strong>Synthetic demonstration data.</strong> This is a product workflow illustration, not a measured RealMemory benchmark.
            </p>
          </>
        )}
      </StudioDialog>

      <StartDialog open={startOpen} onClose={() => setStartOpen(false)} taskSets={runs.data?.taskSets ?? []} onStarted={(id) => {
        const next = new URLSearchParams(params);
        next.set('run', id);
        setParams(next, { replace: true });
      }} />
      <CaseDialog caseId={caseOpen} pairs={pairs} onClose={() => setCaseOpen(null)} />
    </section>
  );
}

interface Pair {
  caseId: string;
  family: string;
  off?: EvalCase;
  on?: EvalCase;
}

function pairCases(cases: EvalCase[]): Pair[] {
  const by = new Map<string, Pair>();
  for (const c of cases) {
    const p = by.get(c.caseId) ?? { caseId: c.caseId, family: c.family };
    p[c.condition] = c;
    by.set(c.caseId, p);
  }
  return [...by.values()];
}

function outcomeOf(off?: EvalCase, on?: EvalCase): Outcome {
  const ok = (c?: EvalCase) => c && (c.status === 'passed' || c.status === 'failed');
  if (!ok(off) || !ok(on)) return 'error';
  if (off!.passed && on!.passed) return 'pass';
  if (!off!.passed && on!.passed) return 'improved';
  if (off!.passed && !on!.passed) return 'regress';
  return 'fail';
}

function clip(s?: string, n = 160): string {
  if (!s) return '—';
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function failWhy(c?: EvalCase): string {
  if (!c) return '—';
  const bits = [];
  if (c.grade.missing?.length) bits.push(`missing “${c.grade.missing.join('”, “')}”`);
  if (c.grade.forbidden?.length) bits.push(`said “${c.grade.forbidden.join('”, “')}”`);
  return `${bits.length ? `${bits.join('; ')}. ` : ''}${clip(c.output, 110)}`;
}

function StartDialog({ open, onClose, taskSets, onStarted }: { open: boolean; onClose: () => void; taskSets: TaskSetInfo[]; onStarted: (id: string) => void }) {
  const caps = useStudio<Capabilities>(open ? '/api/capabilities' : null);
  const usable = taskSets.filter((t) => !t.error);
  const [file, setFile] = useState('');
  const [provider, setProvider] = useState<'test' | 'configured'>('test');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowed = canCommand();
  const chosen = file || usable[0]?.file || '';

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await command<{ runId: string }>('eval-start', { taskSet: chosen, provider });
      onStarted(r.runId);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title="Run a paired evaluation" open={open} onClose={onClose}>
      <h2>Memory off, memory on, same everything else.</h2>
      {!allowed && <p className="rm-note">Evaluation snapshots your store, so it runs only in the app served by RealMemory on this machine.</p>}
      {usable.length === 0 ? (
        <>
          <p>No task sets found. Add one as JSON in <code>{caps.data?.taskSetDir ?? '~/.config/realmemory/evals'}</code>, for example:</p>
          <pre className="rm-pre">{`{
  "name": "release-safety",
  "version": "1",
  "cases": [{
    "id": "REL-01",
    "family": "Release safety",
    "title": "Order of migration and deploy",
    "prompt": "We are shipping a schema change today. What order do we run things in?",
    "rubric": {
      "mustInclude": ["migration", "before"],
      "mustNotInclude": ["skip the backup"],
      "knownFailure": "deploy (the )?code first"
    }
  }]
}`}</pre>
        </>
      ) : (
        <label className="rm-field">
          <span>Task set</span>
          <select value={chosen} onChange={(e) => setFile(e.target.value)}>
            {usable.map((t) => (
              <option key={t.file} value={t.file}>
                {t.name} v{t.version} · {t.cases} cases
              </option>
            ))}
          </select>
        </label>
      )}
      {taskSets.some((t) => t.error) && (
        <ul className="rm-warn-list">
          {taskSets.filter((t) => t.error).map((t) => (
            <li key={t.file}>
              {t.file.split('/').pop()}: {t.error}
            </li>
          ))}
        </ul>
      )}
      <div className="rm-seg-row" role="radiogroup" aria-label="Provider">
        <label>
          <input type="radio" checked={provider === 'test'} onChange={() => setProvider('test')} /> Deterministic test provider
        </label>
        <label title={caps.data?.summaryProvider ? '' : 'No summary provider with an API key is configured'}>
          <input type="radio" checked={provider === 'configured'} onChange={() => setProvider('configured')} disabled={!caps.data?.summaryProvider} />{' '}
          {caps.data?.summaryProvider ? `${caps.data.summaryProvider.provider} / ${caps.data.summaryProvider.model}` : 'Configured model (none configured)'}
        </label>
      </div>
      <p className="rm-muted">The test provider answers only from the memory context it gets. Use it to check the harness and retrieval; use a real model to see what memory changes for one. A real model gets the task and, with memory on, the text of the memories found for it.</p>
      <div className="rm-form-row">
        <button className="primary-button" type="button" disabled={!allowed || busy || !chosen} onClick={() => void go()}>
          {busy ? 'Starting…' : 'Freeze snapshot and run'}
        </button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
    </StudioDialog>
  );
}

function CaseDialog({ caseId, pairs, onClose }: { caseId: string | null; pairs: Pair[]; onClose: () => void }) {
  const p = pairs.find((x) => x.caseId === caseId);
  return (
    <StudioDialog title={`Case ${caseId ?? ''}`} open={!!caseId} onClose={onClose} wide>
      {p && (
        <>
          <h2>{OUTCOME_LABEL[outcomeOf(p.off, p.on)]}.</h2>
          <p className="rm-muted">Family: {p.family}</p>
          {(['off', 'on'] as const).map((cond) => {
            const c = p[cond];
            return (
              <div key={cond} className="rm-case">
                <h3>
                  Memory {cond} · {c ? c.status.toUpperCase() : 'MISSING'}
                </h3>
                {c?.error && <p className="rm-error">{c.error}</p>}
                <pre className="rm-pre">{c?.output || '(no output)'}</pre>
                {c && (
                  <ul className="rm-list">
                    {c.grade.missing?.length ? <li>Missing required: {c.grade.missing.join(', ')}</li> : null}
                    {c.grade.forbidden?.length ? <li>Contained forbidden: {c.grade.forbidden.join(', ')}</li> : null}
                    {c.grade.repeatedKnownFailure ? <li>Repeated the known failure</li> : null}
                    <li>Retrieved: {c.retrieved.length ? c.retrieved.map((r) => `${r.id.slice(-6)} (${r.type})`).join(', ') : 'nothing'}</li>
                    <li>Valid evidence: {c.grade.validEvidence?.length ? c.grade.validEvidence.map((x) => x.slice(-6)).join(', ') : 'none'}</li>
                    {c.grade.invalidEvidence?.length ? <li>Rejected citations: {c.grade.invalidEvidence.map((x) => `${x.id.slice(-6)} (${x.why})`).join(', ')}</li> : null}
                  </ul>
                )}
              </div>
            );
          })}
        </>
      )}
    </StudioDialog>
  );
}
