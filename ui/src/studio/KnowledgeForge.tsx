import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useMemories } from '@/lib/use-memories';
import StudioDialog from './Dialog';
import Icon from './Icon';
import MemoryDialog from './MemoryDialog';
import { canCommand, command, useStudio, type ConsolidationRun, type Knowledge, type KnowledgeDetail } from './api';
import { DEMO_EPISODES, DEMO_KNOWLEDGE_DETAIL } from './demo';
import { codeFor, fmtTime, splitContent } from './systems';
import { Segmented } from './kit';

type Tab = 'rule' | 'evidence' | 'exceptions';

const STATUS_LABEL: Record<Knowledge['status'], string> = {
  candidate: 'CANDIDATE · NOT IN RECALL',
  needs_review: 'NEEDS REVIEW · NOT IN RECALL',
  active: 'ACTIVE · USED IN RECALL',
  superseded: 'SUPERSEDED',
  rejected: 'REJECTED',
  retired: 'RETIRED',
};

/**
 * KNOWLEDGE FORGE: source experiences -> shared pattern -> reusable
 * knowledge, from real consolidation runs. Every claim shows the evidence
 * behind it; contradictions and thin support are surfaced, not hidden.
 */
export default function KnowledgeForge() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const list = useStudio<{ knowledge: Knowledge[]; runs: ConsolidationRun[] }>('/api/knowledge');
  const live = list.live;
  const items = list.data?.knowledge ?? [];
  const kParam = params.get('k');
  const selectedId = kParam ?? items[0]?.id ?? null;
  const detail = useStudio<KnowledgeDetail>(live && selectedId ? `/api/knowledge/${selectedId}` : null);
  const d: KnowledgeDetail | null = live ? detail.data : DEMO_KNOWLEDGE_DETAIL;
  const k = d?.knowledge ?? null;
  const [view, setView] = useState<{ id: string | null; tab: Tab; picked: string | null }>({ id: null, tab: 'rule', picked: null });
  const fresh = view.id === selectedId;
  const tab = fresh ? view.tab : 'rule';
  const pickedSource = fresh ? view.picked : null;
  const setTab = (t: Tab) => setView((v) => ({ id: selectedId, tab: t, picked: v.id === selectedId ? v.picked : null }));
  const setPickedSource = (p: string | null) => setView((v) => ({ id: selectedId, tab: v.id === selectedId ? v.tab : 'rule', picked: p }));
  const [runOpen, setRunOpen] = useState(!!params.get('ids'));
  // Phones show one column at a time: the rule first, its experience and understanding a tap away.
  const [pane, setPane] = useState<'rule' | 'experience' | 'understanding'>('rule');
  const [act, setAct] = useState<'promote' | 'reject' | 'edit' | 'versions' | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const run = list.data?.runs[0] ?? null;

  const sourceById = useMemo(() => new Map((d?.sources ?? []).map((s) => [s.id, s])), [d]);
  const evidenceNote = (id: string) => k?.evidence.find((e) => e.memoryId === id)?.note ?? k?.exceptions.find((e) => e.memoryId === id)?.note ?? k?.counterexamples.find((e) => e.memoryId === id)?.note;
  const cards = k
    ? [
        ...k.sourceIds.map((id) => ({ id, role: k.exceptions.some((e) => e.memoryId === id) ? 'exception' : 'supports' })),
        ...k.exceptions.filter((e) => !k.sourceIds.includes(e.memoryId)).map((e) => ({ id: e.memoryId, role: 'exception' })),
        ...k.counterexamples.map((e) => ({ id: e.memoryId, role: 'counterexample' })),
      ]
    : [];
  const missing = k ? k.sourceIds.filter((id) => !sourceById.get(id) || 'missing' in (sourceById.get(id) ?? {})) : [];
  const conflicts = k ? k.counterexamples.length + (k.status === 'needs_review' ? 1 : 0) : 0;
  const provenance = (() => {
    if (!k) return '';
    const id = pickedSource ?? k.evidence[0]?.memoryId;
    if (!id) return 'No source note recorded.';
    const note = evidenceNote(id);
    return `${label(id)}: ${note ?? 'cited as a source.'}`;
  })();

  function label(id: string): string {
    if (!live) return id;
    const s = sourceById.get(id);
    return s && !('missing' in s && s.missing) ? codeFor({ id, type: (s as { type: string }).type }) : `${id.slice(-6)} (gone)`;
  }

  const select = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('k', id);
    next.delete('ids');
    setParams(next, { replace: true });
  };

  return (
    <section className="studio-view forge-view" aria-labelledby="forge-heading">
      <div className="view-heading">
        <div>
          <p className="overline">Brain</p>
          <h1 id="forge-heading">
            Knowledge<span>.</span>
          </h1>
          <p className="rm-lede">Rules RealMemory formed from repeated experience, with the evidence behind each one.</p>
        </div>
        <div className="heading-actions">
          <button className="subtle-button" type="button" onClick={() => navigate(k?.sourceIds[0] && live ? `/?system=procedural` : '/')}>
            <Icon name="brain" />
            View in brain
          </button>
          <button className="primary-button" type="button" onClick={() => setRunOpen(true)}>
            <Icon name="sparkles" />
            Run consolidation
          </button>
        </div>
      </div>

      <div className="forge-summary">
        <span className="cycle-icon">
          <Icon name="layers" />
        </span>
        <div>
          <strong>{live ? (run ? `Consolidation ${fmtTime(run.createdAt)}` : 'No consolidation run yet') : 'Consolidation cycle 024'}</strong>
          <span>{live ? (run ? `${run.method === 'heuristic' ? 'Heuristic synthesis' : `Model synthesis (${run.method.replace('model:', '')})`} · ${run.status}` : 'What did the agent actually learn?') : 'What did the agent actually learn?'}</span>
        </div>
        <div className="forge-count">
          <strong>{k ? k.sourceIds.length : 0}</strong>
          <span>source episodes</span>
        </div>
        <div className="forge-count">
          <strong>{live ? items.length : 1}</strong>
          <span>{live ? 'knowledge items' : 'reusable schema'}</span>
        </div>
        <div className="forge-count">
          <strong>{k ? k.exceptions.length + k.counterexamples.length : 0}</strong>
          <span>exceptions & conflicts</span>
        </div>
        {k && (
          <span className={`supported-badge${k.issues.length || missing.length ? ' rm-badge-warn' : ''}`}>
            <Icon name={k.issues.length || missing.length ? 'warning' : 'check'} />
            {missing.length ? 'Source missing' : k.issues.length ? 'Needs review' : 'Evidence linked'}
          </span>
        )}
      </div>

      {live && items.length > 1 && (
        <label className="rm-k-select">
          <span>Rule</span>
          <select className="ui-input" value={selectedId ?? ''} onChange={(e) => select(e.target.value)}>
            {items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.code} v{it.version} · {it.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {live && items.length > 1 && (
        <div className="rm-k-tabs" role="tablist" aria-label="Knowledge items">
          {items.map((it) => (
            <button key={it.id} type="button" role="tab" aria-selected={it.id === selectedId} className={it.id === selectedId ? 'selected' : ''} onClick={() => select(it.id)}>
              <b>{it.code}</b> v{it.version} <span>{it.title}</span>
              <i className={`rm-dot rm-dot-${it.status}`} />
            </button>
          ))}
        </div>
      )}

      {!k ? (
        <div className="rm-empty-panel">
          <Icon name="layers" />
          <h2>{list.loading ? 'Loading knowledge…' : 'No knowledge yet.'}</h2>
          <p>
            A consolidation run reads a bounded set of experiences (one domain, or memories you pick), groups them, and proposes candidate rules with their evidence attached. Nothing reaches recall until you promote it.
          </p>
          <button className="primary-button" type="button" onClick={() => setRunOpen(true)}>
            <Icon name="sparkles" />
            Run consolidation
          </button>
        </div>
      ) : (
        <>
        <div className="rm-forge-panes">
          <Segmented
            name="forge-pane"
            label="Show"
            value={pane}
            onChange={setPane}
            options={[
              { value: 'rule', label: 'Rule' },
              { value: 'experience', label: `Experience · ${cards.length}` },
              { value: 'understanding', label: 'Pattern' },
            ]}
          />
        </div>
        <div className="forge-flow" data-pane={pane}>
          <div className="episodes-column">
            <div className="column-heading">
              <span className="stage-symbol coral-symbol">
                <Icon name="fingerprint" />
              </span>
              <div>
                <h2>Experience</h2>
                <span>Every rule has a history.</span>
              </div>
            </div>
            <div className="source-episodes">
              {cards.map(({ id, role }) => {
                const s = sourceById.get(id);
                const gone = !s || ('missing' in s && s.missing);
                const demo = !live ? DEMO_EPISODES[id] : null;
                const text = gone ? null : splitContent((s as { content: string }).content);
                return (
                  <button
                    key={`${role}-${id}`}
                    type="button"
                    className={`episode-card${role !== 'supports' ? ' exception-episode' : ''}${pickedSource === id ? ' selected' : ''}`}
                    onClick={() => {
                      setPickedSource(id);
                      setTab(role === 'supports' ? 'evidence' : 'exceptions');
                    }}
                    onDoubleClick={() => live && !gone && setInspect(id)}
                  >
                    <div>
                      <span className="episode-code">{label(id)}</span>
                      <span>{role === 'supports' ? (gone ? 'SOURCE REMOVED' : ((s as { type: string }).type ?? '').replace(/_/g, ' ').toUpperCase()) : role === 'exception' ? 'QUALIFYING EXCEPTION' : 'COUNTEREXAMPLE'}</span>
                    </div>
                    <h3>{demo ? demo.title : gone ? 'This source no longer exists.' : text!.head}</h3>
                    <p>{demo ? demo.description : gone ? 'It was purged; the rule is held for review.' : text!.rest.slice(0, 140) || '\u00a0'}</p>
                    <span className="evidence-role">
                      <Icon name={role === 'supports' ? 'link' : 'branch'} />
                      {(evidenceNote(id) ?? 'Cited as a source').slice(0, 90)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pattern-column">
            <div className="column-heading">
              <span className="stage-symbol violet-symbol">
                <Icon name="network" />
              </span>
              <div>
                <h2>Understanding</h2>
                <span>Find the reusable mechanism.</span>
              </div>
            </div>
            <div className="synthesis-card">
              <div className="synthesis-orb">
                <img src={`${import.meta.env.BASE_URL}studio/brain-anatomy-brand-v3.webp`} alt="Brain-inspired synthesis illustration" width={1536} height={1024} />
                <span />
              </div>
              <span className="overline">SHARED PATTERN</span>
              <h3>{k.pattern || k.title}</h3>
              <p>{k.domain ? `Domain: ${k.domain}. ` : ''}Scope: {k.scope}.</p>
              <div className="synthesis-checks">
                <span>
                  <Icon name={k.sourceIds.length >= 3 ? 'check' : 'warning'} />
                  {k.sourceIds.length} related episode{k.sourceIds.length === 1 ? '' : 's'}
                </span>
                <span>
                  <Icon name={k.when && k.then ? 'check' : 'warning'} />
                  {k.when && k.then ? 'Condition and rule stated' : 'Rule incomplete'}
                </span>
                <span>
                  <Icon name="check" />
                  {k.counterexamples.length + k.exceptions.length
                    ? [
                        k.counterexamples.length && `${k.counterexamples.length} counterexample${k.counterexamples.length === 1 ? '' : 's'}`,
                        k.exceptions.length && `${k.exceptions.length} exception${k.exceptions.length === 1 ? '' : 's'}`,
                      ]
                        .filter(Boolean)
                        .join(' and ') + ' kept'
                    : 'No counterexample found'}
                </span>
                <span>
                  <Icon name={missing.length ? 'warning' : 'check'} />
                  {missing.length ? `${missing.length} source${missing.length === 1 ? '' : 's'} missing` : 'Source trail intact'}
                </span>
              </div>
              <div className="forge-stage-state">
                <span className="live-pulse violet-pulse" />
                {STATUS_LABEL[k.status]}
              </div>
            </div>
          </div>

          <div className="schema-column">
            <div className="column-heading">
              <span className="stage-symbol mint-symbol">
                <Icon name="diamond" />
              </span>
              <div>
                <h2>Knowledge</h2>
                <span>A rule that travels to the next task.</span>
              </div>
            </div>
            <div className="schema-card">
              <div className="schema-meta">
                <span className="tag-mint">PROCEDURAL SCHEMA</span>
                <button type="button" className="rm-linkish" onClick={() => live && setAct('versions')} title="Versions">
                  {k.code} · v{k.version}
                  {d && d.versions.length > 1 ? ` of ${d.versions.length}` : ''}
                </button>
              </div>
              <h2>{k.title}</h2>
              <div className="schema-tabs" role="tablist" aria-label="Knowledge schema">
                {(['rule', 'evidence', 'exceptions'] as Tab[]).map((t, i, arr) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    id={`schema-${t}`}
                    aria-controls="schema-content"
                    aria-selected={tab === t}
                    tabIndex={tab === t ? 0 : -1}
                    onClick={() => setTab(t)}
                    onKeyDown={(e) => {
                      const n = e.key === 'ArrowRight' ? (i + 1) % arr.length : e.key === 'ArrowLeft' ? (i - 1 + arr.length) % arr.length : null;
                      if (n !== null) {
                        e.preventDefault();
                        setTab(arr[n]);
                        document.getElementById(`schema-${arr[n]}`)?.focus();
                      }
                    }}
                  >
                    {t[0].toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
              <div className="schema-content" id="schema-content" role="tabpanel" aria-labelledby={`schema-${tab}`} aria-live="polite">
                {tab === 'rule' && (
                  <>
                    <div className="condition-block">
                      <span>WHEN</span>
                      <p>{k.when || '—'}</p>
                    </div>
                    <div className="rule-block">
                      <span>THEN</span>
                      <p>{k.then || '—'}</p>
                    </div>
                    {k.steps.length > 0 && (
                      <ol className="rule-steps">
                        {k.steps.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ol>
                    )}
                  </>
                )}
                {tab === 'evidence' && (
                  <ul className="evidence-list">
                    {k.evidence.map((e) => (
                      <li key={e.memoryId} className={pickedSource === e.memoryId ? 'rm-hl' : ''}>
                        <strong>
                          {label(e.memoryId)} · {e.role.toUpperCase()}
                        </strong>
                        <p>{e.note}</p>
                      </li>
                    ))}
                    {k.evidence.length === 0 && <li><p>No evidence notes recorded.</p></li>}
                  </ul>
                )}
                {tab === 'exceptions' && (
                  <div className="exception-content">
                    <span>THE COUNTEREXAMPLE IS PART OF THE KNOWLEDGE</span>
                    {k.exceptions.length + k.counterexamples.length === 0 && k.issues.length === 0 ? (
                      <p>No exceptions, contradictions or open issues found for this rule.</p>
                    ) : (
                      <>
                        {[...k.exceptions, ...k.counterexamples].map((e) => (
                          <p key={e.memoryId}>
                            <b>{label(e.memoryId)}</b> ({e.role}) {e.note}
                          </p>
                        ))}
                        {k.issues.map((i) => (
                          <p key={i} className="exception-source">
                            {i}
                          </p>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="schema-bottom">
                <span>
                  <Icon name="link" />
                  {k.sourceIds.length} linked episode{k.sourceIds.length === 1 ? '' : 's'}
                </span>
                <span className={conflicts ? 'rm-has-conflict' : undefined}>
                  <Icon name={conflicts ? 'warning' : 'check'} />
                  {conflicts} unresolved conflict{conflicts === 1 ? '' : 's'}
                </span>
              </div>
              {live && canCommand() && (k.status === 'candidate' || k.status === 'needs_review' || k.status === 'active') && (
                <div className="rm-schema-actions">
                  {k.status !== 'active' && (
                    <>
                      <button type="button" className="primary-button" onClick={() => setAct('promote')}>
                        <Icon name="check" />
                        Promote to recall
                      </button>
                      <button type="button" className="subtle-button" onClick={() => setAct('edit')}>
                        <Icon name="edit" />
                        Edit
                      </button>
                    </>
                  )}
                  <button type="button" className="subtle-button" onClick={() => setAct('reject')}>
                    <Icon name="close" />
                    {k.status === 'active' ? 'Retire' : 'Reject'}
                  </button>
                </div>
              )}
            </div>
            <button className="transfer-card" type="button" onClick={() => navigate('/lab')}>
              <span className="transfer-icon">
                <Icon name="chart" />
              </span>
              <div>
                <span>THE NEXT QUESTION</span>
                <strong>Does the knowledge help?</strong>
                <p>Evaluate on tasks it hasn’t seen.</p>
              </div>
              <Icon name="chevron" />
            </button>
          </div>
        </div>
        </>
      )}

      {k && (
        <div className="forge-provenance">
          <span className="overline">WHY THIS RULE EXISTS</span>
          <p>{provenance}</p>
          <span className="provenance-state">{k.status === 'active' ? 'Active in recall' : 'Source-linked reasoning'}</span>
        </div>
      )}
      {!live && <div className="evaluation-footnote"><Icon name="flask" />Synthetic demonstration data. Connect a RealMemory server to forge knowledge from your own memories.</div>}

      <RunDialog
        key={params.get('ids') ?? 'none'}
        open={runOpen}
        onClose={() => {
          setRunOpen(false);
          if (params.get('ids')) {
            const next = new URLSearchParams(params);
            next.delete('ids');
            setParams(next, { replace: true });
          }
        }}
        presetIds={params.get('ids')?.split(',').filter(Boolean) ?? []}
        onDone={(first) => first && select(first)}
      />
      {k && act && act !== 'versions' && <KnowledgeAction k={k} kind={act} onClose={() => setAct(null)} />}
      <StudioDialog title={`${k?.code ?? ''} versions`} open={act === 'versions'} onClose={() => setAct(null)}>
        <ul className="rm-list">
          {(d?.versions ?? []).map((v) => (
            <li key={v.id}>
              <button type="button" className="rm-linkish" onClick={() => { setAct(null); select(v.id); }}>
                v{v.version}
              </button>{' '}
              {v.title} <span className="rm-muted">· {v.status.replace('_', ' ')} · {fmtTime(v.createdAt)} · {v.sourceIds.length} sources</span>
            </li>
          ))}
        </ul>
      </StudioDialog>
      <MemoryDialog id={inspect} onClose={() => setInspect(null)} />
    </section>
  );
}

function RunDialog({ open, onClose, presetIds, onDone }: { open: boolean; onClose: () => void; presetIds: string[]; onDone: (firstId: string | null) => void }) {
  const { memories } = useMemories();
  const domains = useMemo(() => [...new Set(memories.filter((m) => m.status === 'active' && m.domain).map((m) => m.domain!))].sort(), [memories]);
  const [mode, setMode] = useState<'domain' | 'ids'>(presetIds.length ? 'ids' : 'domain');
  const [domain, setDomain] = useState('');
  const [ids, setIds] = useState(presetIds.join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ run: ConsolidationRun; knowledge: Knowledge[] } | null>(null);
  const allowed = canCommand();

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = mode === 'ids' ? { ids: ids.split(/[\s,]+/).filter(Boolean) } : domain ? { domain } : {};
      const r = await command<{ run: ConsolidationRun; knowledge: Knowledge[] }>('consolidate', body);
      setResult(r);
      onDone(r.knowledge[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title="Run consolidation" open={open} onClose={() => { setResult(null); onClose(); }}>
      <h2>Distill experiences into candidate rules.</h2>
      <p className="rm-muted">Reads up to 40 active experiences in scope, groups them, and writes candidates with their sources, evidence, counterexamples and open issues. Originals are never changed. Re-running reconciles with existing knowledge instead of duplicating it.</p>
      {!allowed && <p className="rm-note">Consolidation writes to your store, so it runs only in the app served by RealMemory on this machine.</p>}
      <div className="rm-seg-row" role="radiogroup" aria-label="What to consolidate">
        <label><input type="radio" checked={mode === 'domain'} onChange={() => setMode('domain')} /> A domain</label>
        <label><input type="radio" checked={mode === 'ids'} onChange={() => setMode('ids')} /> Specific memories</label>
      </div>
      {mode === 'domain' ? (
        <label className="rm-field">
          <span>Domain</span>
          <select value={domain} onChange={(e) => setDomain(e.target.value)}>
            <option value="">All domains (grouped by domain)</option>
            {domains.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
      ) : (
        <label className="rm-field">
          <span>Memory ids (two or more, one per line)</span>
          <textarea rows={4} value={ids} onChange={(e) => setIds(e.target.value)} />
        </label>
      )}
      <div className="rm-form-row">
        <button className="primary-button" type="button" disabled={!allowed || busy} onClick={() => void go()}>
          {busy ? 'Consolidating…' : 'Run consolidation'}
        </button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
      {result && (
        <div className="rm-ok" role="status">
          {result.run.method === 'heuristic' ? 'Heuristic synthesis (no summary provider configured). ' : `Model synthesis (${result.run.method.replace('model:', '')}). `}
          Read {result.run.summary.sources ?? 0} experiences in {result.run.summary.groups ?? 0} group{result.run.summary.groups === 1 ? '' : 's'}: {result.run.summary.created ?? 0} new, {result.run.summary.versioned ?? 0} new versions, {result.run.summary.unchanged ?? 0} unchanged
          {result.run.summary.needsReview ? `, ${result.run.summary.needsReview} with open issues` : ''}.
        </div>
      )}
    </StudioDialog>
  );
}

function KnowledgeAction({ k, kind, onClose }: { k: Knowledge; kind: 'promote' | 'reject' | 'edit'; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [title, setTitle] = useState(k.title);
  const [when, setWhen] = useState(k.when);
  const [then, setThen] = useState(k.then);
  const [steps, setSteps] = useState(k.steps.join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titles = { promote: `Promote ${k.code}`, reject: k.status === 'active' ? `Retire ${k.code}` : `Reject ${k.code}`, edit: `Edit ${k.code}` };

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      if (kind === 'edit') await command('knowledge-revise', { id: k.id, title, when, then, steps: steps.split('\n').map((s) => s.trim()).filter(Boolean) });
      else await command(kind === 'promote' ? 'knowledge-promote' : 'knowledge-reject', { id: k.id, reason });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title={titles[kind]} open onClose={onClose}>
      {kind === 'promote' && (
        <>
          <h2>Make this rule part of recall.</h2>
          <p className="rm-muted">Writes a task-pattern memory with this rule, linked to each active source with derived_from, scoped {k.scope}. An earlier active version of {k.code} is retired.</p>
          {k.issues.length > 0 && (
            <ul className="rm-warn-list">
              {k.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {kind === 'reject' && <p className="rm-muted">{k.status === 'active' ? 'Retires the rule and archives its memory so recall stops using it. Sources stay as they are.' : 'Marks the candidate rejected. Sources stay as they are.'}</p>}
      {kind === 'edit' ? (
        <>
          <label className="rm-field"><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="rm-field"><span>When</span><textarea rows={2} value={when} onChange={(e) => setWhen(e.target.value)} /></label>
          <label className="rm-field"><span>Then</span><textarea rows={3} value={then} onChange={(e) => setThen(e.target.value)} /></label>
          <label className="rm-field"><span>Steps (one per line)</span><textarea rows={4} value={steps} onChange={(e) => setSteps(e.target.value)} /></label>
        </>
      ) : (
        <label className="rm-field">
          <span>Reason (kept with the rule)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </label>
      )}
      <div className="rm-form-row">
        <button className="primary-button" type="button" disabled={busy || (kind === 'reject' && !reason.trim())} onClick={() => void go()}>
          {busy ? 'Working…' : kind === 'promote' ? 'Promote to recall' : kind === 'edit' ? 'Save' : titles[kind].split(' ')[0]}
        </button>
        <button className="subtle-button" type="button" onClick={onClose}>Cancel</button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
    </StudioDialog>
  );
}
