import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import type { MazeData } from '@/components/stage/types';
import Section from '@/components/stage/Section';
import { Count, Gauge } from '@/components/viz/Gauge';
import { useGlide, useSeen } from '@/components/viz/motion';
import StudioDialog from './Dialog';
import Icon from './Icon';
import { canCommand, command, useStudio, type Capabilities, type EvalCase, type EvalRun, type EvalSummary, type TaskSetInfo } from './api';
import { DEMO_EVAL } from './demo';
import { fmtTime, pct } from './systems';

type Outcome = 'pass' | 'improved' | 'regress' | 'fail' | 'error';
const OUTCOME_LABEL: Record<Outcome, string> = {
  pass: 'Solved both times',
  improved: 'Solved only with memory',
  regress: 'Solved only without memory',
  fail: 'Not solved either time',
  error: 'Did not finish',
};

/**
 * EVALUATIONS: the same tasks with memory off and on, against a frozen
 * snapshot. In the labyrinth on top each light gets as far as the share of tasks it
 * solved. Every figure is computed from persisted per-case results; with no
 * completed run it says so.
 */
export default function LearningLab() {
  const [params, setParams] = useSearchParams();
  const runs = useStudio<{ runs: EvalRun[]; taskSets: TaskSetInfo[] }>('/api/evals', { pollMs: 2000 });
  const live = runs.live;
  const list = runs.data?.runs ?? [];
  const runId = params.get('run') ?? list[0]?.id ?? null;
  const listed = list.find((r) => r.id === runId)?.status;
  const detail = useStudio<{ run: EvalRun; cases: EvalCase[] }>(live && runId ? `/api/evals/${runId}` : null, {
    pollMs: listed === 'running' ? 1500 : undefined,
  });
  const run = live ? detail.data?.run ?? null : null;
  // a short run can finish between two polls: fetch it again when the list knows better
  const { refresh } = detail;
  useEffect(() => {
    if (listed && run && listed !== run.status) refresh();
  }, [listed, run?.status, refresh]);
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
  const regression = live ? (summary?.regressions[0] ? pairs.find((p) => p.caseId === summary.regressions[0].caseId) : null) : null;
  const running = run && (run.status === 'running' || run.status === 'queued');
  const done = cases.filter((c) => c.status !== 'cancelled').length;
  const total = (run?.config.cases ?? run?.summary?.cases ?? 0) * 2;
  const empty = live && (!run || (!summary?.completedPairs && !running));
  // a run that ended without one graded pair: say what went wrong, not that nothing ran
  const noResult = empty && run ? (run.status === 'cancelled' ? 'It was cancelled before a task was answered both ways.' : run.error ?? (cases.find((c) => c.error)?.error ? `The answers failed: ${cases.find((c) => c.error)!.error}` : 'No task was answered both ways.')) : null;
  const shares = summary && n && !empty ? { without: summary.taskSuccess.off / n, with: summary.taskSuccess.on / n } : null;
  const without = shares?.without ?? null;
  const withIt = shares?.with ?? null;
  const maze = useMemo<MazeData>(() => ({ without, with: withIt }), [without, withIt]);
  const tags = shares ? [{ id: 'off', node: <>Without memory<small>{Math.round(shares.without * 100)}% solved</small></> }, { id: 'on', node: <>With memory<small>{Math.round(shares.with * 100)}% solved</small></> }] : undefined;

  const start = (
    <button className="ui-btn ui-btn-primary" type="button" onClick={() => setStartOpen(true)}>
      <Icon name="play" />
      Run evaluation
    </button>
  );

  return (
    <>
      <PageHero
        title={noResult ? 'This run has no result' : empty ? 'No evaluation yet' : 'Evaluations'}
        figure={empty ? undefined : running ? <Count value={total ? (done / total) * 100 : 0} suffix="%" /> : summary && n ? <Count value={pct(summary.taskSuccess.on, n)} suffix="%" /> : ''}
        unit={empty ? undefined : running ? (total ? `answered, ${done} of ${total}` : 'answered') : n ? `of tasks solved with memory, ${Math.round(pct(summary!.taskSuccess.off, n))}% without` : ''}
        note={
          noResult ? (
            clip(noResult, 240)
          ) : empty ? (
            'A run answers each task twice, with this brain\'s memory off and on, and grades both the same way.'
          ) : live && run ? (
            <>
              {run.taskSet} v{run.taskSetVersion}, {isTest ? 'built-in test, no model' : run.config.model}, {fmtTime(run.snapshot.takenAt)}
              {run.status !== 'completed' && !running ? `. Run ${run.status}${run.error ? `: ${run.error}` : ''}` : ''}
            </>
          ) : live ? undefined : (
            'Made-up results from the demo, not a measurement of RealMemory.'
          )
        }
        size="tall"
        piece="maze"
        data={maze}
        tags={tags}
        nameOf={(id) => id === 'goal' && 'Run evaluation'}
        onPick={(id) => id === 'goal' && !running && setStartOpen(true)}
        label={shares ? `A labyrinth with two lights on the same way to the middle. Without memory one gets ${Math.round(shares.without * 100)}% of the way, with memory the other gets ${Math.round(shares.with * 100)}%: the share of tasks solved.` : 'An empty labyrinth: nothing has been evaluated yet.'}
        actions={
          <>
            {running && canCommand() ? (
              <button className="ui-btn ui-btn-primary" type="button" onClick={() => void command('eval-cancel', { id: run!.id })}>
                <Icon name="stop" />
                Cancel run
              </button>
            ) : (
              start
            )}
            <button className="ui-btn ui-btn-secondary" type="button" onClick={() => setProtocolOpen(true)}>
              <Icon name="sliders" />
              How it is measured
            </button>
          </>
        }
      />

      <div className="pg">
        {live && list.length > 1 && (
          <label className="rm-run-pick lab-run">
            <span>Run</span>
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

        {empty ? (
          <Section plate title="What a run measures">
            <div className="pg-gauges">
              <Gauge value={null} label="Tasks solved" note="Without memory, then with it">–</Gauge>
              <Gauge value={null} label="Known mistakes repeated" note="Mistakes a memory warns about">–</Gauge>
              <Gauge value={null} label="Answers with evidence" note="Named the memory behind them">–</Gauge>
            </div>
          </Section>
        ) : (
          summary && (
            <>
              <Section plate title="Memory off, memory on" note={n ? `The same ${n} tasks and the same model. Only memory changed${delta ? `: ${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)} points` : ''}.` : 'The first results are on their way.'}>
                <div className="lab-pairs">
                  <Versus title="Tasks solved" off={summary.taskSuccess.off} on={summary.taskSuccess.on} of={n} />
                  <Versus title="Known mistakes repeated" off={summary.repeatedKnownFailures.off} on={summary.repeatedKnownFailures.on} of={live ? summary.repeatedKnownFailures.applicable : Math.max(summary.repeatedKnownFailures.off, summary.repeatedKnownFailures.on)} bad note={live ? `${summary.repeatedKnownFailures.applicable} tasks define one` : undefined} />
                  <Versus title="Answers with evidence" off={summary.supportedDecisions.off} on={summary.supportedDecisions.on} of={n} note="Named a memory that was really there and applied" />
                </div>
              </Section>

              {outcomes.length > 0 && (
                <Section plate title="Every task" count={outcomes.length} note={live ? 'Tap one to read both answers.' : undefined}>
                  <ul className="lab-legend">
                    <li><i className="lab-cell is-improved" /> {summary.paired.improve} only with memory</li>
                    <li><i className="lab-cell is-regress" /> {summary.paired.regress} only without</li>
                    <li><i className="lab-cell is-pass" /> {summary.paired.passBoth} both times</li>
                    <li><i className="lab-cell is-fail" /> {summary.paired.failBoth} neither</li>
                  </ul>
                  <div className="lab-cells">
                    {outcomes.map((o, i) => (
                      <button
                        key={o.id}
                        type="button"
                        className={`lab-cell is-${o.outcome}`}
                        style={{ animationDelay: `${Math.min(1200, i * 22)}ms` }}
                        aria-label={`${o.id}: ${OUTCOME_LABEL[o.outcome]}`}
                        title={`${o.id}${o.family ? ` · ${o.family}` : ''}: ${OUTCOME_LABEL[o.outcome]}`}
                        onClick={() => live && setCaseOpen(o.id)}
                      />
                    ))}
                  </div>
                </Section>
              )}

              {summary.families.length > 0 && (
                <Section plate title="By kind of task" note="From the hollow mark, without memory, to the bright one, with it.">
                  <ul className="lab-slopes">
                    {summary.families.map((f) => (
                      <Slope key={f.name} name={f.name} off={f.off} on={f.on} of={f.cases} />
                    ))}
                  </ul>
                </Section>
              )}

              {(!live || regression) && (
                <Section title="Where memory made it worse" count={summary.paired.regress}>
                  <div className="pg-glass lab-worse">
                    {live && regression ? (
                      <>
                        <h3>
                          {summary.regressions[0].title !== regression.caseId ? summary.regressions[0].title : regression.family} <small>{regression.caseId}</small>
                        </h3>
                        <dl>
                          <div>
                            <dt>Memory off, solved</dt>
                            <dd>{clip(regression.off?.output)}</dd>
                          </div>
                          <div className="is-red">
                            <dt>Memory on, failed</dt>
                            <dd>{failWhy(regression.on)}</dd>
                          </div>
                        </dl>
                        <p>{regression.on?.retrieved.length ? `It had recalled ${regression.on.retrieved.length} ${regression.on.retrieved.length === 1 ? 'memory' : 'memories'}.` : 'It had recalled nothing.'}</p>
                        <button className="pg-link" type="button" onClick={() => setCaseOpen(regression.caseId)}>
                          Read both answers <Icon name="chevron" />
                        </button>
                      </>
                    ) : (
                      <>
                        <h3>
                          {DEMO_EVAL.regression.title} <small>{DEMO_EVAL.regression.id}</small>
                        </h3>
                        <dl>
                          <div>
                            <dt>Memory off, solved</dt>
                            <dd>{DEMO_EVAL.regression.memoryOff}</dd>
                          </div>
                          <div className="is-red">
                            <dt>Memory on, failed</dt>
                            <dd>{DEMO_EVAL.regression.memoryOn}</dd>
                          </div>
                        </dl>
                        <p>{DEMO_EVAL.regression.proposedRevision}</p>
                      </>
                    )}
                  </div>
                </Section>
              )}
            </>
          )
        )}

        {(!live || run) && (
          <p className="pg-dim lab-foot">
            {!live
              ? 'Synthetic demonstration data. These figures illustrate the evaluation workflow and are not measured RealMemory performance.'
              : isTest
                ? 'The built-in test answers only from the memories it is given. This measures whether recall found what each task needs, not how good a model is.'
                : 'Measured on your task set, on a frozen copy of the brain. The result belongs to memory as a whole, not to one piece of knowledge.'}
          </p>
        )}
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
                Snapshot: sha256 {run.snapshot.sha256?.slice(0, 16)}…, {run.snapshot.activeMemories} active memories, {run.snapshot.activeKnowledge} pieces of knowledge, frozen {fmtTime(run.snapshot.takenAt)}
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

      <StartDialog open={startOpen} onClose={() => setStartOpen(false)} taskSets={runs.data?.taskSets ?? null} onStarted={(id) => {
        const next = new URLSearchParams(params);
        next.set('run', id);
        setParams(next, { replace: true });
      }} />
      <CaseDialog caseId={caseOpen} pairs={pairs} onClose={() => setCaseOpen(null)} />
    </>
  );
}

/** Two dials for one measure: without memory and with it. */
function Versus({ title, off, on, of, bad, note }: { title: string; off: number; on: number; of: number; bad?: boolean; note?: string }) {
  return (
    <div className="lab-versus">
      <h3>{title}</h3>
      <div>
        <Gauge value={of ? off / of : null} label="Without" note={of ? `of ${of}` : undefined}>
          <Count value={off} />
        </Gauge>
        <Gauge value={of ? on / of : null} red={bad && on > 0} label="With memory" note={of ? `of ${of}` : undefined}>
          <Count value={on} />
        </Gauge>
      </div>
      {note && <p>{note}</p>}
    </div>
  );
}

/** One kind of task: how many it solved without memory, and where that moved with it. */
function Slope({ name, off, on, of }: { name: string; off: number; on: number; of: number }) {
  const [ref, seen] = useSeen<HTMLLIElement>();
  const at = useGlide(on - off, seen, 1300);
  const x = (v: number) => `${(v / Math.max(1, of)) * 100}%`;
  const worse = on < off;
  return (
    <li ref={ref} className={worse ? 'is-red' : undefined}>
      <span>{name}</span>
      <b>
        {off} → {on} <small>of {of}</small>
      </b>
      <i aria-hidden="true">
        <i className="lab-run-line" style={{ left: x(Math.min(off, off + at)), width: x(Math.abs(at)) }} />
        <i className="lab-from" style={{ left: x(off) }} />
        <i className="lab-to" style={{ left: x(off + at) }} />
      </i>
    </li>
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

function StartDialog({ open, onClose, taskSets, onStarted }: { open: boolean; onClose: () => void; taskSets: TaskSetInfo[] | null; onStarted: (id: string) => void }) {
  const caps = useStudio<Capabilities>(open ? '/api/capabilities' : null);
  const usable = (taskSets ?? []).filter((t) => !t.error);
  const broken = (taskSets ?? []).filter((t) => t.error);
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

  const brokenList = broken.length > 0 && (
    <ul className="rm-warn-list">
      {broken.map((t) => (
        <li key={t.file}>
          {t.file.split('/').pop()}: {t.error}
        </li>
      ))}
    </ul>
  );

  // Without a task file there is nothing to start, so there is no start button either: say what is needed instead.
  if (!allowed || usable.length === 0) {
    return (
      <StudioDialog title="Run a paired evaluation" open={open} onClose={onClose}>
        {!allowed ? (
          <>
            <h2>Memory off, memory on, same everything else.</h2>
            <p className="rm-note">Evaluation snapshots your store, so it runs only in the app served by RealMemory on this machine.</p>
          </>
        ) : !taskSets ? (
          <h2>Looking for your task files…</h2>
        ) : (
          <>
            <h2>{broken.length ? 'Your task files can’t be used yet.' : 'There are no tasks to run yet.'}</h2>
            {brokenList}
            <p>
              A run needs a file with questions, and what a good answer to each must mention. Save it as <code>.json</code> in <code>{caps.data?.taskSetDir ?? '~/.config/realmemory/evals'}</code> on the computer that runs RealMemory. It shows up here by itself, ready to start.
            </p>
            <pre className="rm-pre">{EXAMPLE_TASKS}</pre>
          </>
        )}
      </StudioDialog>
    );
  }

  return (
    <StudioDialog title="Run a paired evaluation" open={open} onClose={onClose}>
      <h2>Memory off, memory on, same everything else.</h2>
      <label className="rm-field">
        <span>Task set</span>
        <select value={chosen} onChange={(e) => setFile(e.target.value)}>
          {usable.map((t) => (
            <option key={t.file} value={t.file}>
              {t.name} v{t.version} · {t.cases} {t.cases === 1 ? 'case' : 'cases'}
            </option>
          ))}
        </select>
      </label>
      {brokenList}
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
        <button className="primary-button" type="button" disabled={busy} onClick={() => void go()}>
          {busy ? 'Starting…' : 'Freeze snapshot and run'}
        </button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
    </StudioDialog>
  );
}

const EXAMPLE_TASKS = `{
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
}`;

function CaseDialog({ caseId, pairs, onClose }: { caseId: string | null; pairs: Pair[]; onClose: () => void }) {
  const p = pairs.find((x) => x.caseId === caseId);
  return (
    <StudioDialog title={`Case ${caseId ?? ''}`} open={!!caseId} onClose={onClose} wide>
      {p && (
        <>
          <h2>{OUTCOME_LABEL[outcomeOf(p.off, p.on)]}</h2>
          <p className="rm-muted">{p.family}</p>
          {(['off', 'on'] as const).map((cond) => {
            const c = p[cond];
            return (
              <div key={cond} className="rm-case">
                <h3>
                  Memory {cond}: {c ? c.status : 'missing'}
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
