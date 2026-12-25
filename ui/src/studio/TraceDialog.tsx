import { useState } from 'react';
import StudioDialog from './Dialog';
import { canCommand, command, useStudio, type RecallTrace } from './api';
import { codeFor, fmtTime } from './systems';

/**
 * Run a real recall through MemoryStore and show exactly how it ranked:
 * eligible pool, each candidate's relevance x stored weight, what was
 * selected, which links were followed, and the context text delivered.
 */
export default function TraceDialog({ open, onClose, onTraced }: { open: boolean; onClose: () => void; onTraced?: (t: RecallTrace) => void }) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'project' | 'global'>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trace, setTrace] = useState<RecallTrace | null>(null);
  const history = useStudio<{ traces: RecallTrace[] }>(open ? '/api/traces' : null);
  const allowed = canCommand();

  const run = async () => {
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const t = await command<RecallTrace>('trace', { query, scope, limit: 5 });
      setTrace(t);
      onTraced?.(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title="Trace a recall" open={open} onClose={onClose} wide>
      <h2>See exactly what the agent would remember.</h2>
      <p className="rm-muted">
        Runs the same recall the agent uses (relevance × stored weight, then one hop along active links) and keeps the trace. Selected memories get their access count bumped, as in normal recall.
      </p>
      <form
        className="rm-form-row"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label className="rm-field rm-grow">
          <span>Query</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. how do we deploy database migrations" autoFocus disabled={!allowed} />
        </label>
        <label className="rm-field">
          <span>Scope</span>
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} disabled={!allowed}>
            <option value="all">Project + global</option>
            <option value="project">Project only</option>
            <option value="global">Global only</option>
          </select>
        </label>
        <button className="primary-button" type="submit" disabled={!allowed || busy || !query.trim()}>
          {busy ? 'Tracing…' : 'Trace'}
        </button>
      </form>
      {!allowed && <p className="rm-note">Tracing runs recall on your store, so it is only available in the app served by RealMemory on this machine (npx realmemory-mcp --ui).</p>}
      {error && <p className="rm-error" role="alert">{error}</p>}
      {trace && <TraceView trace={trace} />}
      {!trace && (history.data?.traces.length ?? 0) > 0 && (
        <>
          <h3>Recent traces</h3>
          <ul className="rm-list">
            {history.data!.traces.slice(0, 8).map((t) => (
              <li key={t.id}>
                <button type="button" className="rm-linkish" onClick={() => setTrace(t)}>
                  “{t.query}”
                </button>
                <span className="rm-muted">
                  {' '}
                  · {t.selected.length} selected of {t.eligibleCount} · {fmtTime(t.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </StudioDialog>
  );
}

export function TraceView({ trace }: { trace: RecallTrace }) {
  return (
    <div className="rm-trace">
      <div className="rm-kv">
        <span>Mode</span>
        <b>{trace.mode}</b>
        <span>Eligible</span>
        <b>{trace.eligibleCount}</b>
        <span>Threshold</span>
        <b>{trace.threshold ?? '—'}</b>
        <span>Limit</span>
        <b>{trace.limit ?? '—'}</b>
        <span>Scope</span>
        <b>{trace.scope}</b>
      </div>
      <h3>Candidates ({trace.candidates.length} passed the threshold)</h3>
      {trace.candidates.length === 0 ? (
        <p className="rm-muted">No memory scored above the threshold for this query, so nothing would be delivered.</p>
      ) : (
        <div className="rm-table-wrap">
          <table className="rm-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Memory</th>
                <th title="How well it matches the query">Relevance</th>
                <th title="Stored weight: recency × use × confidence">Weight</th>
                <th>Score</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {trace.candidates.map((c) => {
                const picked = trace.selected.some((s) => s.id === c.id);
                return (
                  <tr key={c.id} className={picked ? 'is-picked' : ''}>
                    <td>{c.rank}</td>
                    <td>
                      <span className="episode-code">{codeFor({ id: c.id, type: c.type })}</span> {c.content.length > 120 ? `${c.content.slice(0, 119)}…` : c.content}
                    </td>
                    <td>{c.relevance?.toFixed(3)}</td>
                    <td>{c.weight.toFixed(3)}</td>
                    <td>{c.score?.toFixed(3)}</td>
                    <td>{picked ? 'Selected' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {trace.related.length > 0 && (
        <>
          <h3>Followed links</h3>
          <ul className="rm-list">
            {trace.related.map((r) => (
              <li key={`${r.via}-${r.id}`}>
                <span className="episode-code">{codeFor({ id: r.via ?? '', type: 'lesson_learned' })}</span> {r.direction === 'incoming' ? '←' : '→'} {r.relationship ?? 'link'} →{' '}
                {r.content.length > 100 ? `${r.content.slice(0, 99)}…` : r.content}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Context delivered to the agent</h3>
      <pre className="rm-pre">{trace.context || '(nothing delivered)'}</pre>
      {trace.sideEffects.note && <p className="rm-note">{trace.sideEffects.note}</p>}
    </div>
  );
}
