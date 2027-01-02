import { Fragment, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { MemoryFade, MemoryGauges, MemoryNeuron } from '@/components/memory/MemoryFace';
import { whoDid } from '@/lib/activity';
import { getMemory, getRelationships } from '@/lib/data';
import { TYPE_LABEL } from '@/lib/memory-model';
import { projectLabel, reachOf } from '@/lib/projects';
import StudioDialog from './Dialog';
import Icon from './Icon';
import { inCode } from './kit';
import { canCommand, command, getJSON, isLive, useStudio, type InspectRecord, type PurgeReach } from './api';
import { fmtTime } from './systems';

type Action = 'reinforce' | 'deweight' | 'archive' | 'restore' | 'purge' | 'relate' | null;

/** What the brain makes of the knowledge this memory belongs to. */
const RULE_STATUS: Record<string, string> = { active: 'believed', candidate: 'hunch', needs_review: 'in doubt', superseded: 'replaced', rejected: 'wrong', retired: 'no longer used' };
const SOURCE_LABEL: Record<string, string> = { session: 'Session', ref: 'Reference', refType: 'Reference type' };

/** How a link reads: "This supports …", "Supports this". */
const LINK_VERB: Record<string, string> = { reinforces: 'supports', contradicts: 'contradicts', extends: 'adds to', exception_to: 'is an exception to', derived_from: 'was concluded from' };
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (v: unknown) => `${Math.round((v as { weight: number }).weight * 100)}%`;

const ACTION_COPY: Record<Exclude<Action, null>, { title: string; verb: string; help: string }> = {
  reinforce: { title: 'Reinforce', verb: 'Reinforce', help: 'Counts as one more confirmation: raises its reinforcement count and recomputes its weight.' },
  deweight: { title: 'Deweight', verb: 'Lower weight', help: 'Lowers its confidence by 40% (weight follows). It stays recallable, just ranked lower.' },
  archive: { title: 'Archive', verb: 'Archive', help: 'Takes it out of recall but keeps the record, its links and its history. You can restore it.' },
  restore: { title: 'Restore', verb: 'Restore', help: 'Puts it back into recall with its links intact.' },
  purge: { title: 'Purge', verb: 'Purge permanently', help: '' },
  relate: { title: 'Link to another memory', verb: 'Create link', help: 'Adds a typed relationship. Recall follows active links one hop.' },
};

/**
 * One memory (any status), as a living nerve cell: what it says, how strong it
 * is, its links, the rules it feeds, what it was recalled for and what changed it.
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
  // The form opens below the buttons, often out of sight. Its whole reach has to be seen before a purge.
  const form = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (action) form.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [action, reach]);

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
    <StudioDialog title={m ? TYPE_LABEL[m.type as keyof typeof TYPE_LABEL] ?? 'Memory' : 'Memory'} open={!!id} onClose={onClose} wide>
      {!m ? (
        <p className="rm-muted">{done ?? (rec.loading ? 'Loading…' : rec.error ?? 'Not found.')}</p>
      ) : (
        <div className="mm">
          <MemoryNeuron m={m} links={rec.data ? rec.data.relationships.map((r) => ({ key: r.id, red: r.type === 'contradicts' })) : getRelationships(m.id).map((r) => ({ key: r.id, red: r.type === 'contradicts' }))} />
          <div className="mm-says">
            <p className="mm-kind">
              {listed && <span>{projectLabel(listed)}</span>}
              {m.status === 'archived' && <span className="mm-red">Archived</span>}
              <time dateTime={m.createdAt}>{fmtTime(m.createdAt)}</time>
            </p>
            <h2 className="mm-text">{inCode(m.content)}</h2>
          </div>
          <MemoryGauges m={m} />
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
              ref={(el) => {
                form.current = el;
              }}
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
            <div
              ref={(el) => {
                form.current = el;
              }}
              className="rm-action-form rm-purge"
            >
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

          {rec.data && rec.data.relationships.length > 0 && (
            <section>
              <h3>
                Linked memories <em>{rec.data.relationships.length}</em>
              </h3>
              <ul className="mm-links">
                {rec.data.relationships.map((r) => (
                  <li key={r.id} className={r.type === 'contradicts' ? 'is-red' : undefined}>
                    <small>
                      {r.direction === 'outgoing' ? `This ${LINK_VERB[r.type] ?? 'links to'}` : `${sentence(LINK_VERB[r.type] ?? 'links to')} this`}
                      {r.other.status !== 'active' && ` · ${r.other.status}`}
                    </small>
                    <span>{r.other.content}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rec.data && rec.data.knowledge.length > 0 && (
            <section>
              <h3>Knowledge it is part of</h3>
              <ul className="mm-links">
                {rec.data.knowledge.map((k) => (
                  <li key={k.id}>
                    <button type="button" onClick={() => { onClose(); navigate(`/forge?k=${k.id}`); }}>
                      <small>{sentence(RULE_STATUS[k.status] ?? k.status)}</small>
                      <span>{k.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {listed && m.status === 'active' && (
            <section>
              <h3>If it's never used again</h3>
              <MemoryFade m={{ ...listed, weight: m.weight }} />
            </section>
          )}
          {rec.data && rec.data.traces.length > 0 && (
            <section>
              <h3>Recently recalled for</h3>
              <ul className="mm-log">
                {rec.data.traces.map((t) => (
                  <li key={t.id}>
                    <time dateTime={t.created_at}>{fmtTime(t.created_at)}</time>
                    <span>{t.query}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rec.data && rec.data.events.length > 0 && (
            <section>
              <h3>What changed it</h3>
              <ul className="mm-log">
                {rec.data.events.map((e) => (
                  <li key={e.seq}>
                    <time dateTime={e.recordedAt}>{fmtTime(e.recordedAt)}</time>
                    <span>
                      <b>{sentence(e.action.replace(/_/g, ' '))}</b> by {whoDid(e.actor)}
                      {e.reason && `. ${e.reason}`}
                      {e.detail.before && e.detail.after ? ` Strength ${pct(e.detail.before)} to ${pct(e.detail.after)}.` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <details className="mm-fold">
            <summary>Where it came from</summary>
            <dl className="mm-facts">
              {listed && (
                <>
                  <dt>Who gets it</dt>
                  <dd>{reachOf(listed)}</dd>
                </>
              )}
              {m.domain && (
                <>
                  <dt>Topic</dt>
                  <dd>{m.domain}</dd>
                </>
              )}
              {Object.entries(m.source ?? {})
                .filter(([k]) => k !== 'project')
                .map(([k, v]) => (
                  <Fragment key={k}>
                    <dt>{SOURCE_LABEL[k] ?? k}</dt>
                    <dd>{String(v)}</dd>
                  </Fragment>
                ))}
              <dt>Updated</dt>
              <dd>{fmtTime(m.updatedAt)}</dd>
              <dt>ID</dt>
              <dd>
                <code>{m.id}</code>
              </dd>
            </dl>
          </details>
        </div>
      )}
    </StudioDialog>
  );
}
