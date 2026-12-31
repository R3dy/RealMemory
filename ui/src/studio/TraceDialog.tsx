import { useState } from 'react';
import { Cell } from '@/components/viz/Cell';
import { Fill } from '@/components/viz/Gauge';
import { whoDid } from '@/lib/activity';
import { getMemory, getProjectName } from '@/lib/data';
import { TYPE_LABEL } from '@/lib/memory-model';
import { showResult } from '@/lib/utils';
import StudioDialog from './Dialog';
import { ProjectChoice } from './ProjectChoice';
import { useProjectChoice } from './use-project-choice';
import { canCommand, command, useStudio, type RecallTrace, type TraceEntry } from './api';
import { fmtTime } from './systems';

/** What agents get by default, so a test here returns the same number. */
const RECALL_LIMIT = 6;
/** Linked memories an agent gets along with the picked ones. */
const LINKED_SHOWN = 5;

/**
 * Ask the question an agent would ask and see which memories it gets. Runs the
 * same recall in the project you pick, and shows how each match was ranked.
 */
export default function TraceDialog({ open, onClose, show }: { open: boolean; onClose: () => void; /** A recall made elsewhere, to explain here. */ show?: RecallTrace | null }) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trace, setTrace] = useState<RecallTrace | null>(show ?? null);
  const [shown, setShown] = useState(show);
  if (show !== shown) {
    setShown(show);
    setTrace(show ?? null);
  }
  const project = useProjectChoice(open);
  const history = useStudio<{ traces: RecallTrace[] }>(open ? '/api/traces' : null);
  const allowed = canCommand();

  const run = async () => {
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const t = await command<RecallTrace>('trace', { query, projectId: project.projectId, limit: RECALL_LIMIT });
      setTrace(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title="Test a recall" open={open} onClose={onClose} wide>
      <h2>Ask what an agent would ask.</h2>
      <p className="rm-muted">
        Runs the same search your agents use and shows which memories come back, and why. It counts as a use: the memories it picks get stronger, as they do when an agent recalls them.
      </p>
      <form
        className="rm-form-row"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label className="rm-field rm-grow">
          <span>Question</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="How do we deploy database migrations?" autoFocus disabled={!allowed} />
        </label>
        <ProjectChoice choice={project} label="As an agent in" disabled={!allowed} />
        <button className="primary-button" type="submit" disabled={!allowed || busy || project.loading || !query.trim()}>
          {busy ? 'Searching…' : 'Test'}
        </button>
      </form>
      {!allowed && <p className="rm-note">This runs on your own memories, so it only works in the app that your RealMemory serves.</p>}
      {error && <p className="rm-error" role="alert">{error}</p>}
      {trace && <TraceView key={trace.id} trace={trace} />}
      {(history.data?.traces.length ?? 0) > 0 && (
        <>
          <h3>Recent recalls</h3>
          <ul className="tr-asked">
            {history.data!.traces.slice(0, 8).map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setTrace(t)}>
                  <span>{t.query}</span>
                  <small>
                    {whoDid(t.origin)} · {placeOf(t)} · {memories(t.selected.length)} · {fmtTime(t.createdAt)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </StudioDialog>
  );
}

const memories = (n: number) => `${n} ${n === 1 ? 'memory' : 'memories'}`;

function placeOf(t: RecallTrace): string {
  return t.projectId ? getProjectName(t.projectId) ?? 'an unnamed project' : 'no project';
}

const kind = (e: TraceEntry) => TYPE_LABEL[e.type as keyof typeof TYPE_LABEL] ?? 'Memory';

function Text({ children }: { children: string }) {
  if (!children) return <span className="rm-muted">This memory was deleted.</span>;
  return <>{children.length > 220 ? `${children.slice(0, 219)}…` : children}</>;
}

export function TraceView({ trace }: { trace: RecallTrace }) {
  const n = trace.selected.length;
  const test = trace.origin === 'ui';
  const got = n ? memories(n) : 'nothing';
  return (
    <div className="rm-trace">
      <h3 ref={showResult} className="rm-result">
        {!test ? `${whoDid(trace.origin)} got ${got}` : trace.projectId ? `An agent in ${placeOf(trace)} would get ${got}` : `Shared by every project: ${got}`}
      </h3>
      <p className="rm-muted">
        “{trace.query}” Searched {memories(trace.eligibleCount)} {trace.mode === 'semantic' ? 'by meaning' : 'by words'}
        {!test && trace.projectId ? ` in ${placeOf(trace)}` : ''}.{n ? '' : ' None matched well enough.'}
      </p>
      {trace.candidates.length > 0 && (
        <ol className="tr-hits">
          {trace.candidates.map((c) => {
            const picked = trace.selected.some((s) => s.id === c.id);
            return (
              <li key={c.id} className={picked ? 'is-picked' : ''}>
                <Cell id={c.id} uses={getMemory(c.id)?.accessCount ?? 0} strength={c.score ?? 0} off={!picked} size={38} />
                <div>
                  <p>
                    <Text>{c.content}</Text>
                  </p>
                  <small>
                    {picked ? 'Picked' : 'Not picked'} · {kind(c)}
                    {c.score === undefined ? '' : ` · score ${c.score.toFixed(2)}`}
                  </small>
                  <dl>
                    {c.relevance !== undefined && (
                      <div title="How well it fits the question, 0 to 1">
                        <dt>Match</dt>
                        <dd><Fill share={c.relevance} /></dd>
                        <dd>{c.relevance.toFixed(2)}</dd>
                      </div>
                    )}
                    <div title="How strong the memory was before this recall, 0 to 1">
                      <dt>Strength</dt>
                      <dd><Fill share={c.weight} /></dd>
                      <dd>{c.weight.toFixed(2)}</dd>
                    </div>
                  </dl>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {trace.related.length > 0 && (
        <>
          <h3>Linked memories that come along</h3>
          <ul className="rm-list">
            {trace.related.slice(0, LINKED_SHOWN).map((r) => (
              <li key={`${r.via}-${r.id}`}>
                <span className="rm-muted">{(r.relationship ?? 'linked').replace(/_/g, ' ')}:</span> <Text>{r.content}</Text>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
