import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getProjectName } from '@/lib/data';
import { useMemories } from '@/lib/use-memories';
import { showResult } from '@/lib/utils';
import StudioDialog from './Dialog';
import Icon from './Icon';
import MemoryDialog from './MemoryDialog';
import { ProjectChoice } from './ProjectChoice';
import { useProjectChoice } from './use-project-choice';
import { canCommand, command, useStudio, type Capabilities, type ConsolidationRun, type Knowledge, type KnowledgeDetail } from './api';
import { DEMO_EPISODES, DEMO_KNOWLEDGE_DETAIL } from './demo';
import { codeFor, fmtTime, splitContent } from './systems';
import { Segmented } from './kit';

type Tab = 'rule' | 'evidence' | 'exceptions';

const STATUS_LABEL: Record<Knowledge['status'], string> = {
  candidate: 'TO REVIEW · AGENTS DON’T GET IT YET',
  needs_review: 'TO REVIEW AGAIN · AGENTS DON’T GET IT',
  active: 'IN USE · AGENTS GET IT',
  superseded: 'REPLACED BY A NEWER VERSION',
  rejected: 'REJECTED',
  retired: 'RETIRED',
};

/** Memory types a run reads. Same list as SOURCE_TYPES on the server. */
const SOURCE_TYPES = ['lesson_learned', 'contextual_note', 'session_summary', 'codebase_fact'];

/** Who gets a rule: decided by its project, like any memory. */
const reach = (k: Knowledge) => (k.projectId ? `agents in ${getProjectName(k.projectId) ?? 'its project'}` : 'agents in every project');
const howMade = (method: string) => (method === 'heuristic' ? 'Built from the memories’ own words' : `Drafted by ${modelOf(method)}`);
/** `model:<provider>/<model>` without the provider, which older runs recorded wrongly. */
const modelOf = (method: string) => method.replace(/^model:[^/]*\//, '');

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
  const conflicts = k ? k.counterexamples.length : 0;
  const toReview = items.filter((it) => it.status === 'candidate' || it.status === 'needs_review').length;
  const inUse = items.filter((it) => it.status === 'active').length;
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
          <p className="rm-lede">Rules drafted from what your memories have in common, with the evidence behind each one. Agents get a rule only after you approve it.</p>
        </div>
        <div className="heading-actions">
          <button className="subtle-button" type="button" onClick={() => navigate('/')}>
            <Icon name="brain" />
            Back to Overview
          </button>
          <button className="primary-button" type="button" onClick={() => setRunOpen(true)}>
            <Icon name="sparkles" />
            Draft rules
          </button>
        </div>
      </div>

      <div className="forge-summary">
        <span className="cycle-icon">
          <Icon name="layers" />
        </span>
        <div>
          <strong>{live ? (run ? `Last drafted ${fmtTime(run.createdAt)}` : 'No rules drafted yet') : 'Sample run'}</strong>
          <span>{live ? (run ? `${howMade(run.method)}${run.status === 'completed' ? '' : ` · ${run.status}`}` : 'Pick a project and see what its memories have in common.') : 'Made-up memories, to show how it works.'}</span>
        </div>
        <div className="forge-count">
          <strong>{live ? items.length : 1}</strong>
          <span>{(live ? items.length : 1) === 1 ? 'rule' : 'rules'}</span>
        </div>
        <div className="forge-count">
          <strong>{live ? toReview : 0}</strong>
          <span>to review</span>
        </div>
        <div className="forge-count">
          <strong>{live ? inUse : 1}</strong>
          <span>in use</span>
        </div>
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
        <div className="rm-k-tabs" role="tablist" aria-label="Rules">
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
          <h2>{list.loading ? 'Loading rules…' : 'No rules yet.'}</h2>
          <p>
            RealMemory can read a project’s memories, group them by topic and draft one rule per topic, with the memories behind it. Agents get a rule only after you approve it.
          </p>
          <button className="primary-button" type="button" onClick={() => setRunOpen(true)}>
            <Icon name="sparkles" />
            Draft rules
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
              { value: 'experience', label: `Memories · ${cards.length}` },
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
                <h2>Memories</h2>
                <span>What the rule was drafted from.</span>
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
                      <span>{role === 'supports' ? (gone ? 'SOURCE REMOVED' : ((s as { type: string }).type ?? '').replace(/_/g, ' ').toUpperCase()) : role === 'exception' ? 'EXCEPTION' : 'DISAGREES'}</span>
                    </div>
                    <h3>{demo ? demo.title : gone ? 'This source no longer exists.' : text!.head}</h3>
                    <p>{demo ? demo.description : gone ? 'It was deleted, so the rule needs another look.' : text!.rest.slice(0, 140) || '\u00a0'}</p>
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
                <h2>Pattern</h2>
                <span>What they have in common.</span>
              </div>
            </div>
            <div className="synthesis-card">
              <div className="synthesis-orb">
                <img src={`${import.meta.env.BASE_URL}studio/brain-anatomy-brand-v3.webp`} alt="Brain-inspired synthesis illustration" width={1536} height={1024} />
                <span />
              </div>
              <span className="overline">SHARED PATTERN</span>
              <h3>{k.pattern || k.title}</h3>
              <p>{k.domain ? `Topic: ${k.domain}. ` : ''}For {reach(k)}.</p>
              <div className="synthesis-checks">
                <span>
                  <Icon name={k.sourceIds.length >= 3 ? 'check' : 'warning'} />
                  {k.sourceIds.length} source {k.sourceIds.length === 1 ? 'memory' : 'memories'}
                </span>
                <span>
                  <Icon name={k.when && k.then ? 'check' : 'warning'} />
                  {k.when && k.then ? 'Condition and rule stated' : 'Rule incomplete'}
                </span>
                <span>
                  <Icon name="check" />
                  {k.counterexamples.length + k.exceptions.length
                    ? [
                        k.counterexamples.length && `${k.counterexamples.length} that disagree${k.counterexamples.length === 1 ? 's' : ''}`,
                        k.exceptions.length && `${k.exceptions.length} exception${k.exceptions.length === 1 ? '' : 's'}`,
                      ]
                        .filter(Boolean)
                        .join(' and ')
                    : 'No memory is linked as disagreeing'}
                </span>
                <span>
                  <Icon name={missing.length ? 'warning' : 'check'} />
                  {missing.length ? `${missing.length} source${missing.length === 1 ? '' : 's'} deleted` : 'All sources still stored'}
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
                <h2>Rule</h2>
                <span>{k.status === 'active' ? 'What agents get.' : 'What agents would get.'}</span>
              </div>
            </div>
            <div className="schema-card">
              <div className="schema-meta">
                <span className="tag-mint">RULE</span>
                <button type="button" className="rm-linkish" onClick={() => live && setAct('versions')} title="Versions">
                  {k.code} · v{k.version}
                  {d && d.versions.length > 1 ? ` of ${d.versions.length}` : ''}
                </button>
              </div>
              <h2>{k.title}</h2>
              <div className="schema-tabs" role="tablist" aria-label="Rule details">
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
                    <span>WHERE IT MAY NOT HOLD</span>
                    {k.exceptions.length + k.counterexamples.length === 0 && k.issues.length === 0 ? (
                      <p>No memory is linked as an exception or as disagreeing, and nothing else is open.</p>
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
                  {k.sourceIds.length} source {k.sourceIds.length === 1 ? 'memory' : 'memories'}
                </span>
                <span className={conflicts ? 'rm-has-conflict' : undefined}>
                  <Icon name={conflicts ? 'warning' : 'check'} />
                  {conflicts ? `${conflicts} disagree${conflicts === 1 ? 's' : ''}` : 'None disagree'}
                </span>
              </div>
              {live && canCommand() && (k.status === 'candidate' || k.status === 'needs_review' || k.status === 'active') && (
                <div className="rm-schema-actions">
                  {k.status !== 'active' && (
                    <>
                      <button type="button" className="primary-button" onClick={() => setAct('promote')}>
                        <Icon name="check" />
                        Approve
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
                <strong>Does memory help?</strong>
                <p>Compare the same tasks with memory off and on.</p>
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
          <span className="provenance-state">{k.status === 'active' ? 'In use' : 'Not in use'}</span>
        </div>
      )}
      {!live && <div className="evaluation-footnote"><Icon name="flask" />Made-up sample data. Connect to a running RealMemory to draft rules from your own memories.</div>}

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
              {v.title} <span className="rm-muted">· {(STATUS_LABEL[v.status].split(' · ')[0] ?? v.status).toLowerCase()} · {fmtTime(v.createdAt)} · {v.sourceIds.length} sources</span>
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
  const project = useProjectChoice(open);
  const caps = useStudio<Capabilities>(open ? '/api/capabilities' : null);
  const [mode, setMode] = useState<'topic' | 'ids'>(presetIds.length ? 'ids' : 'topic');
  const [picked, setTopic] = useState('');
  const [ids, setIds] = useState(presetIds.join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ run: ConsolidationRun; knowledge: Knowledge[] } | null>(null);
  const allowed = canCommand();

  // What the run would read: this project's memories plus the ones every project shares.
  const readable = useMemo(
    () => memories.filter((m) => m.status === 'active' && SOURCE_TYPES.includes(m.type) && (project.projectId === undefined || !m.projectId || m.projectId === project.projectId)),
    [memories, project.projectId],
  );
  const topics = useMemo(() => {
    const n = new Map<string, number>();
    for (const m of readable) if (m.domain) n.set(m.domain, (n.get(m.domain) ?? 0) + 1);
    // one memory has nothing to have in common with
    return [...n].filter(([, c]) => c >= 2).sort((a, b) => a[0].localeCompare(b[0]));
  }, [readable]);
  const topic = topics.some(([t]) => t === picked) ? picked : '';
  const model = caps.data?.summaryProvider;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = mode === 'ids' ? { ids: ids.split(/[\s,]+/).filter(Boolean) } : { projectId: project.projectId, ...(topic ? { domain: topic } : {}) };
      const r = await command<{ run: ConsolidationRun; knowledge: Knowledge[] }>('consolidate', body);
      setResult(r);
      onDone(r.knowledge[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const s = result?.run.summary;
  return (
    <StudioDialog title="Draft rules" open={open} onClose={() => { setResult(null); onClose(); }}>
      <h2>Find what your memories have in common.</h2>
      <p className="rm-muted">Reads up to 40 of the strongest lessons, facts, notes and session summaries, groups them by topic and drafts one rule per topic. Your memories are not changed, and agents get a rule only after you approve it.</p>
      {!allowed && <p className="rm-note">This writes to your own RealMemory, so it only works in the app that your RealMemory serves.</p>}
      <div className="rm-seg-row" role="radiogroup" aria-label="What to read">
        <label><input type="radio" checked={mode === 'topic'} onChange={() => setMode('topic')} /> A project</label>
        <label><input type="radio" checked={mode === 'ids'} onChange={() => setMode('ids')} /> Specific memories</label>
      </div>
      {mode === 'topic' ? (
        <>
          <ProjectChoice choice={project} label="Project" disabled={!allowed} />
          <label className="rm-field">
            <span>Topic</span>
            <select value={topic} onChange={(e) => setTopic(e.target.value)} disabled={!allowed}>
              <option value="">All topics</option>
              {topics.map(([t, n]) => (
                <option key={t} value={t}>
                  {t} ({n} memories)
                </option>
              ))}
            </select>
          </label>
          {project.name && <p className="rm-muted">Includes the memories every project shares. A rule that uses one of those is for agents in every project.</p>}
        </>
      ) : (
        <label className="rm-field">
          <span>Memory ids, two or more, one per line. Each memory’s page has a button that copies its id.</span>
          <textarea rows={4} value={ids} onChange={(e) => setIds(e.target.value)} />
        </label>
      )}
      {caps.data && (
        <p className="rm-note">
          {model ? `The text of these memories is sent to ${model.model} at ${model.provider}, the processing model from Settings.` : 'No processing model is set up, so the rules are built from the memories’ own words. Nothing is sent to a model.'}
        </p>
      )}
      <div className="rm-form-row">
        <button className="primary-button" type="button" disabled={!allowed || busy || project.loading} onClick={() => void go()}>
          {busy ? 'Reading…' : 'Draft rules'}
        </button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
      {result && s && (
        <div key={result.run.id} ref={showResult} className="rm-ok rm-result" role="status">
          Read {s.sources ?? 0} memories, found {s.groups ?? 0} {s.groups === 1 ? 'topic' : 'topics'} with two or more: {s.created ?? 0} new {s.created === 1 ? 'rule' : 'rules'}, {s.versioned ?? 0} updated, {s.unchanged ?? 0} unchanged
          {s.needsReview ? `, ${s.needsReview} with open questions` : ''}. {howMade(result.run.method)}.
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
  const titles = { promote: `Approve ${k.code}`, reject: k.status === 'active' ? `Retire ${k.code}` : `Reject ${k.code}`, edit: `Edit ${k.code}` };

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
          <h2>Give this rule to {reach(k)}.</h2>
          <p className="rm-muted">It is saved as a memory, linked to the memories it came from, and comes up when it fits what an agent asks. An older approved version of {k.code} is retired.</p>
          {k.issues.length > 0 && (
            <ul className="rm-warn-list">
              {k.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {kind === 'reject' && <p className="rm-muted">{k.status === 'active' ? 'Agents stop getting this rule: its memory is archived. The memories it came from stay as they are.' : 'Agents never get this rule. The memories it came from stay as they are.'}</p>}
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
          {busy ? 'Working…' : kind === 'promote' ? 'Approve' : kind === 'edit' ? 'Save' : titles[kind].split(' ')[0]}
        </button>
        <button className="subtle-button" type="button" onClick={onClose}>Cancel</button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
    </StudioDialog>
  );
}
