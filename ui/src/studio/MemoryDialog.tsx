import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { whoDid } from '@/lib/activity';
import { getMemory } from '@/lib/data';
import { projectLabel, reachOf } from '@/lib/projects';
import StudioDialog from './Dialog';
import Icon from './Icon';
import { canCommand, command, getJSON, isLive, useStudio, type InspectRecord, type PurgeReach } from './api';
import { codeFor, fmtTime } from './systems';

type Action = 'reinforce' | 'deweight' | 'archive' | 'restore' | 'purge' | 'relate' | null;

/** What the brain makes of a rule this memory belongs to. */
const RULE_STATUS: Record<string, string> = { active: 'believed', candidate: 'hunch', needs_review: 'in doubt', superseded: 'replaced', rejected: 'wrong', retired: 'no longer used' };
const SOURCE_LABEL: Record<string, string> = { session: 'Session', ref: 'Reference', refType: 'Reference type' };

const ACTION_COPY: Record<Exclude<Action, null>, { title: string; verb: string; help: string }> = {
  reinforce: { title: 'Reinforce', verb: 'Reinforce', help: 'Counts as one more confirmation: raises its reinforcement count and recomputes its weight.' },
  deweight: { title: 'Deweight', verb: 'Lower weight', help: 'Lowers its confidence by 40% (weight follows). It stays recallable, just ranked lower.' },
  archive: { title: 'Archive', verb: 'Archive', help: 'Takes it out of recall but keeps the record, its links and its history. You can restore it.' },
  restore: { title: 'Restore', verb: 'Restore', help: 'Puts it back into recall with its links intact.' },
  purge: { title: 'Purge', verb: 'Purge permanently', help: '' },
  relate: { title: 'Link to another memory', verb: 'Create link', help: 'Adds a typed relationship. Recall follows active links one hop.' },
};

/**
 * Inspect one memory (any status): content, provenance, ranking inputs,
 * links, the knowledge it feeds, traces it appeared in, and its audit log.
 * Lifecycle actions need a reason and go through the guarded command path.
 */
export default function MemoryDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  return <MemoryDialogInner key={id ?? 'none'} id={id} onClose={onClose} />;
}

function MemoryDialogInner({ id, onClose }: { id: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const rec = useStudio<InspectRecord>(id && isLive() ? `/api/inspect/${id}` : null);
  const [action, setAction] = useState<Action>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reach, setReach] = useState<PurgeReach | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [relTarget, setRelTarget] = useState('');
  const [relType, setRelType] = useState('reinforces');
  const [done, setDone] = useState<string | null>(null);
  const allowed = canCommand();

  useEffect(() => {
    if (action === 'purge' && id) getJSON<PurgeReach>(`/api/purge-reach/${id}`).then(setReach).catch((e: Error) => setError(e.message));
  }, [action, id]);

  const listed = id ? getMemory(id) : undefined;
  const m = rec.data?.memory ?? (listed ? { ...listed, source: listed.source ?? {} } : null);

  const run = async () => {
    if (!id || !action) return;
    setBusy(true);
    setError(null);
    try {
      if (action === 'purge') {
        await command('purge', { id, confirm: confirmText });
        setDone('Purged. The record, its links and its search entry are gone.');
        setAction(null);
        return;
      }
      if (action === 'relate') await command('relate', { sourceId: id, targetId: relTarget.trim(), type: relType, reason });
      else await command(action, { id, reason });
      setDone(`${ACTION_COPY[action].title} recorded.`);
      setAction(null);
      setReason('');
      rec.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title={m ? `Memory ${codeFor(m)}` : 'Memory'} open={!!id} onClose={onClose} wide>
      {!m ? (
        <p className="rm-muted">{done ?? (rec.loading ? 'Loading…' : rec.error ?? 'Not found.')}</p>
      ) : (
        <>
          <div className="rm-chips">
            <span className="source-tag">{m.type.replace(/_/g, ' ').toUpperCase()}</span>
            {listed && <span className="source-tag">{projectLabel(listed).toUpperCase()}</span>}
            <span className={`source-tag${m.status === 'archived' ? ' rm-tag-warn' : ''}`}>{m.status.toUpperCase()}</span>
          </div>
          <h2 className="rm-memory-text">{m.content}</h2>
          <div className="rm-kv">
            <span>Weight</span>
            <b>{m.weight.toFixed(3)}</b>
            <span>Confidence</span>
            <b>{m.confidence.toFixed(2)}</b>
            <span>Recalled</span>
            <b>{m.accessCount}×</b>
            <span>Reinforced</span>
            <b>{m.reinforcementCount}×</b>
            <span>Recorded</span>
            <b>{fmtTime(m.createdAt)}</b>
            <span>Updated</span>
            <b>{fmtTime(m.updatedAt)}</b>
          </div>
          <p className="rm-muted">{[listed && reachOf(listed), m.domain && `Topic: ${m.domain}`, ...Object.entries(m.source ?? {}).filter(([k]) => k !== 'project').map(([k, v]) => `${SOURCE_LABEL[k] ?? k}: ${String(v)}`)].filter(Boolean).join(' · ')}</p>
          {done && <p className="rm-ok" role="status">{done}</p>}

          {allowed && !done?.startsWith('Purged') && (
            <div className="rm-actions" role="group" aria-label="Lifecycle actions">
              {m.status === 'active' ? (
                <>
                  <button type="button" className="subtle-button" onClick={() => setAction('reinforce')}><Icon name="plus" />Reinforce</button>
                  <button type="button" className="subtle-button" onClick={() => setAction('deweight')}><Icon name="minus" />Deweight</button>
                  <button type="button" className="subtle-button" onClick={() => setAction('relate')}><Icon name="link" />Link</button>
                  <button type="button" className="subtle-button" onClick={() => setAction('archive')}><Icon name="archive" />Archive</button>
                </>
              ) : (
                <button type="button" className="subtle-button" onClick={() => setAction('restore')}><Icon name="undo" />Restore</button>
              )}
              <button type="button" className="subtle-button rm-danger" onClick={() => setAction('purge')}><Icon name="trash" />Purge…</button>
            </div>
          )}
          {!allowed && <p className="rm-note">Read-only here. Lifecycle actions work in the app served by RealMemory on this machine.</p>}

          {action && action !== 'purge' && (
            <form
              className="rm-action-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run();
              }}
            >
              <h3>{ACTION_COPY[action].title}</h3>
              <p className="rm-muted">{ACTION_COPY[action].help}</p>
              {action === 'relate' && (
                <div className="rm-form-row">
                  <label className="rm-field">
                    <span>Type</span>
                    <select value={relType} onChange={(e) => setRelType(e.target.value)}>
                      {['reinforces', 'extends', 'contradicts', 'exception_to', 'derived_from'].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label className="rm-field rm-grow">
                    <span>Target memory id</span>
                    <input value={relTarget} onChange={(e) => setRelTarget(e.target.value)} placeholder="Full memory id" />
                  </label>
                </div>
              )}
              <label className="rm-field">
                <span>Reason {action === 'relate' ? '(optional)' : '(required, kept in the audit log)'}</span>
                <input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
              </label>
              <div className="rm-form-row">
                <button className="primary-button" type="submit" disabled={busy || (action !== 'relate' && !reason.trim()) || (action === 'relate' && !relTarget.trim())}>
                  {busy ? 'Working…' : ACTION_COPY[action].verb}
                </button>
                <button className="subtle-button" type="button" onClick={() => setAction(null)}>Cancel</button>
              </div>
            </form>
          )}

          {action === 'purge' && (
            <div className="rm-action-form rm-purge">
              <h3>Purge permanently</h3>
              {!reach ? (
                <p className="rm-muted">Checking what this would reach…</p>
              ) : (
                <>
                  <p>This removes, and cannot undo:</p>
                  <ul>
                    <li>the memory row, its full-text entry and its embedding</li>
                    <li>{reach.relationships} relationship{reach.relationships === 1 ? '' : 's'}</li>
                    <li>its text in {reach.recallTraces} recall trace{reach.recallTraces === 1 ? '' : 's'} (redacted) and {reach.lifecycleEvents} audit entr{reach.lifecycleEvents === 1 ? 'y' : 'ies'} (details cleared)</li>
                    {reach.knowledge.length > 0 && (
                      <li>
                        support for {reach.knowledge.map((k) => k.code).join(', ')}: {reach.knowledge.length === 1 ? 'it is' : 'they are'} put in doubt, so agents stop getting {reach.knowledge.length === 1 ? 'it' : 'them'}
                      </li>
                    )}
                  </ul>
                  <p>It does not reach:</p>
                  <ul>
                    {reach.limits.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                  <label className="rm-field">
                    <span>Type the memory id to confirm: {reach.memoryId}</span>
                    <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" spellCheck={false} />
                  </label>
                  <div className="rm-form-row">
                    <button className="primary-button rm-danger-fill" type="button" disabled={busy || confirmText !== reach.memoryId} onClick={() => void run()}>
                      {busy ? 'Purging…' : 'Purge permanently'}
                    </button>
                    <button className="subtle-button" type="button" onClick={() => setAction(null)}>Cancel</button>
                  </div>
                </>
              )}
            </div>
          )}
          {error && <p className="rm-error" role="alert">{error}</p>}

          {rec.data && (
            <>
              <h3>Links ({rec.data.relationships.length})</h3>
              {rec.data.relationships.length === 0 ? (
                <p className="rm-muted">No stored relationships.</p>
              ) : (
                <ul className="rm-list">
                  {rec.data.relationships.map((r) => (
                    <li key={r.id}>
                      <span className="rm-muted">{r.direction === 'outgoing' ? 'this →' : '← '}{r.type}{r.direction === 'outgoing' ? '' : ' → this'}</span>{' '}
                      {r.other.content.length > 110 ? `${r.other.content.slice(0, 109)}…` : r.other.content}
                      {r.other.status !== 'active' && <span className="rm-muted"> ({r.other.status})</span>}
                    </li>
                  ))}
                </ul>
              )}
              {rec.data.knowledge.length > 0 && (
                <>
                  <h3>Knowledge</h3>
                  <ul className="rm-list">
                    {rec.data.knowledge.map((k) => (
                      <li key={k.id}>
                        <button type="button" className="rm-linkish" onClick={() => { onClose(); navigate(`/forge?k=${k.id}`); }}>
                          {k.code} v{k.version}
                        </button>{' '}
                        {k.title} <span className="rm-muted">({k.role}, {RULE_STATUS[k.status] ?? k.status})</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h3>Audit log</h3>
              {rec.data.events.length === 0 ? (
                <p className="rm-muted">No lifecycle actions recorded for this memory yet.</p>
              ) : (
                <ul className="rm-list">
                  {rec.data.events.map((e) => (
                    <li key={e.seq}>
                      <b>{e.action}</b> <span className="rm-muted">· {fmtTime(e.recordedAt)} · {whoDid(e.actor)}</span>
                      {e.reason && <> · {e.reason}</>}
                      {e.detail.before && e.detail.after ? (
                        <span className="rm-muted">
                          {' '}
                          (weight {(e.detail.before as { weight: number }).weight} → {(e.detail.after as { weight: number }).weight})
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {rec.data.traces.length > 0 && (
                <>
                  <h3>Recently recalled for</h3>
                  <ul className="rm-list">
                    {rec.data.traces.map((t) => (
                      <li key={t.id}>
                        “{t.query}” <span className="rm-muted">· {fmtTime(t.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}
    </StudioDialog>
  );
}
