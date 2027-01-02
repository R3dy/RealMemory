import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import { ActionSheet } from '@/components/mobile/ActionSheet';
import { Count } from '@/components/viz/Gauge';
import Icon from './Icon';
import { useIsMobile } from '@/hooks/use-mobile';
import { getProjectName, type Memory } from '@/lib/data';
import { NO_TOPIC, type Layer, type MapDot, type MapNode } from '@/lib/knowledge-layout';
import { headlineOf } from '@/lib/memory-model';
import { useMemories } from '@/lib/use-memories';
import { showResult } from '@/lib/utils';
import { canCommand, command, useStudio, type Capabilities, type ConsolidationRun, type Knowledge as Rule, type KnowledgeDetail } from './api';
import { demoRules } from './demo';
import StudioDialog from './Dialog';
import { TONE_COLOR } from '@/lib/tones';
import KnowledgeMap, { Glyph, type Correction, type Selection } from './KnowledgeMap';
import { Button, Details, EmptyState, inCode, Notice, Segmented, Skeleton } from './kit';
import MemoryDialog from './MemoryDialog';
import { ProjectChoice } from './ProjectChoice';
import { ago, type PublicSettings, type ServiceStatus } from './service-api';
import { SYSTEM_COPY, SYSTEM_ORDER, fmtDate, fmtTime } from './systems';
import { useProjectChoice } from './use-project-choice';
import './knowledge.css';

const LAYERS: Array<{ layer: Layer; title: string }> = [
  { layer: 'belief', title: 'Believed' },
  { layer: 'doubt', title: 'In doubt' },
  { layer: 'hunch', title: 'Hunches' },
];
const STAND_LABEL: Record<Layer, string> = { belief: 'Believed', doubt: 'In doubt', hunch: 'Hunch' };
/** `kind` of knowledge that explains. Anything else is a rule from before, until the brain looked at it again. */
const explains = (k: Rule) => k.kind === 'explanation';
/** What became of knowledge that is no longer open. */
const GONE_LABEL: Partial<Record<Rule['status'], string>> = { superseded: 'Replaced by a newer version', rejected: 'Wrong', retired: 'No longer used' };
const FIRST = 5;

const layerOf = (k: Rule): Layer => k.standing?.stand ?? (k.status === 'active' ? 'belief' : k.status === 'needs_review' ? 'doubt' : 'hunch');
const restsOn = (k: Rule) => {
  const shown = k.evidence.filter((e) => e.shows).map((e) => e.memoryId);
  return shown.length ? shown : k.sourceIds;
};
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** Who gets it: decided by its project, like any memory. */
const reach = (projectId: string | null) => (projectId ? `agents in ${getProjectName(projectId) ?? 'its project'}` : 'agents in every project');

/**
 * KNOWLEDGE: what the brain worked out by putting several things together that
 * its agents ran into, and how sure it is. Each says what is true, what that
 * causes and what ends it. Mistakes that only repeat are on the Learning page.
 * Nothing here waits for approval. A person can say that something is wrong,
 * which is evidence like any other, only stronger.
 */
export default function Knowledge() {
  const [params, setParams] = useSearchParams();
  const phone = useIsMobile(1024);
  const list = useStudio<{ knowledge: Rule[]; runs: ConsolidationRun[] }>('/api/knowledge', { pollMs: 15_000 });
  const { live } = list;
  const { memories, edges } = useMemories();
  const [view, setView] = useState<'map' | 'list'>('map');
  const [looking, setLooking] = useState(false);
  const [wrong, setWrong] = useState<Rule | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);

  const all = useMemo(() => (live ? list.data?.knowledge ?? [] : demoRules(memories, edges)), [live, list.data, memories, edges]);
  const rules = useMemo(() => all.filter((k) => !GONE_LABEL[k.status]), [all]);
  // a rule that turned out to explain nothing never was knowledge
  const retired = all.filter((k) => k.status === 'retired' && explains(k));

  const nodes = useMemo<MapNode[]>(
    () => rules.map((k) => ({ key: k.id, layer: layerOf(k), code: k.code, title: k.title, sessions: k.standing?.sessions ?? 0, rests: restsOn(k) })),
    [rules],
  );
  const byId = useMemo(() => new Map(memories.map((m) => [m.id, m])), [memories]);
  const dots = useMemo<MapDot[]>(() => memories.filter((m) => m.status === 'active').map((m) => ({ id: m.id, topic: m.domain || NO_TOPIC, createdAt: m.createdAt })), [memories]);
  const { corrected, corrections } = useMemo(() => {
    const out: Correction[] = edges.filter((e) => e.type === 'contradicts' && byId.get(e.source)?.status === 'active').map((e) => ({ from: e.source, to: e.target }));
    const corrected = new Set(out.map((c) => c.to));
    // what disputes the knowledge itself, not a memory under it
    for (const k of rules) for (const a of k.standing?.against ?? []) if (!out.some((c) => c.from === a.memoryId && restsOn(k).includes(c.to))) out.push({ from: a.memoryId, to: k.id });
    return { corrected, corrections: out };
  }, [edges, byId, rules]);

  // --- what is picked: in the address, so it can be linked to
  const kParam = params.get('k');
  const mParam = params.get('m');
  const first = rules.find((k) => layerOf(k) === 'doubt') ?? rules.find((k) => layerOf(k) === 'belief') ?? rules[0];
  // a link may name it by its code
  const linked = kParam && (rules.find((k) => k.code === kParam)?.id ?? kParam);
  const key = linked ?? (mParam || phone ? null : first?.id ?? nodes[0]?.key ?? null);
  const selection: Selection = mParam && byId.has(mParam) ? { kind: 'memory', id: mParam } : key ? { kind: 'node', key } : null;
  const select = (s: Selection) => {
    const next = new URLSearchParams(params);
    next.delete('k');
    next.delete('m');
    if (s?.kind === 'node') next.set('k', s.key);
    if (s?.kind === 'memory') next.set('m', s.id);
    setParams(next, { replace: true });
  };

  // a link can point at an older version, which the list leaves out
  const listed = all.find((k) => k.id === key || k.code === key);
  const detail = useStudio<KnowledgeDetail>(live && key ? `/api/knowledge/${encodeURIComponent(key)}` : null);
  const rule = listed ?? detail.data?.knowledge ?? null;
  const memory = selection?.kind === 'memory' ? byId.get(selection.id) : undefined;

  const panel: ReactNode = memory ? (
    <MemoryPanel m={memory} rules={rules.filter((k) => restsOn(k).includes(memory.id) || k.memoryId === memory.id)} by={corrections.filter((c) => c.to === memory.id).flatMap((c) => byId.get(c.from) ?? [])} onPick={(k) => select({ kind: 'node', key: k })} onOpen={setInspect} />
  ) : rule ? (
    <RulePanel key={rule.id} k={rule} versions={detail.data?.versions ?? []} byId={byId} onOpen={setInspect} onVersion={(id) => select({ kind: 'node', key: id })} onWrong={live && canCommand() && !GONE_LABEL[rule.status] ? () => setWrong(rule) : null} />
  ) : null;
  const loading = live && !list.data && !list.error;

  // --- the helix: from hunches at one end to what it is most sure of at the other
  const rungs = useMemo(() => {
    const order: Layer[] = ['hunch', 'doubt', 'belief'];
    return [...nodes]
      .sort((a, b) => order.indexOf(a.layer) - order.indexOf(b.layer) || a.sessions - b.sessions)
      .map((n) => ({ id: n.key, stage: ({ belief: 'believed', doubt: 'doubt', hunch: 'hunch' } as const)[n.layer], support: n.sessions }));
  }, [nodes]);
  const at = selection?.kind === 'node' ? selection.key : null;
  const helix = useMemo(() => ({ rungs, at }), [rungs, at]);
  const halves = rule ? halvesOf(rule) : null;
  const tags = halves && at && rungs.some((r) => r.id === at) ? [{ id: 'when', className: 'is-half is-when', node: <><small>{halves.names[0]}</small>{inCode(clip(halves.when))}</> }, { id: 'then', className: 'is-half is-then', node: <><small>{halves.names[1]}</small>{inCode(clip(halves.then))}</> }] : undefined;
  const nameOf = useCallback((id: string) => nodes.find((n) => n.key === id)?.title, [nodes]);
  const count = (l: Layer) => nodes.filter((n) => n.layer === l).length;
  const believed = count('belief');

  return (
    <>
      <PageHero
        title="Knowledge"
        figure={loading ? '' : <Count value={believed} />}
        unit={loading ? '' : believed === 1 ? 'thing it worked out' : 'things it worked out'}
        note="Each explains several things that happened. Every agent gets them. Drag to go through, pick one to read it."
        size="tall"
        piece="helix"
        data={helix}
        tags={tags}
        label="A double helix that every agent inherits. Each pair of rods is one thing it worked out: one half is what happened, the other why. They are bonded when it is believed, apart when it is a hunch, broken and red when it is in doubt."
        nameOf={nameOf}
        onPick={(id) => select(id ? { kind: 'node', key: id } : null)}
        actions={live ? <Button icon="sparkles" onClick={() => setLooking(true)}>Look for more now</Button> : undefined}
      >
        {!loading && (
          <dl className="km-counts">
            <div>
              <dt>In doubt</dt>
              <dd className={count('doubt') ? 'is-red' : undefined}><Count value={count('doubt')} /></dd>
            </div>
            <div>
              <dt>Hunches</dt>
              <dd><Count value={count('hunch')} /></dd>
            </div>
            <div>
              <dt>Memories behind them</dt>
              <dd><Count value={new Set(nodes.flatMap((n) => n.rests)).size} /></dd>
            </div>
          </dl>
        )}
      </PageHero>
      <div className="pg km-page">
        {list.error && <Notice tone="error" title="Couldn’t load the knowledge">{list.error}</Notice>}
        <div className="km-grid">
          <section className="km-main" aria-label="Knowledge">
            <div className="km-bar">
              <Segmented name="knowledge-view" label="Show as" value={view} onChange={setView} options={[{ value: 'map', label: 'Map' }, { value: 'list', label: 'List' }]} />
              {view === 'map' && (
                <ul className="km-legend" aria-label="What the marks mean">
                  {TONE_COLOR.map((c, i) => (
                    <li key={c}><i style={{ background: c }} /> {SYSTEM_COPY[SYSTEM_ORDER[i]].small}</li>
                  ))}
                </ul>
              )}
            </div>
            {loading ? (
              <Skeleton lines={8} />
            ) : view === 'map' ? (
              <KnowledgeMap nodes={nodes} memories={dots} byId={byId} corrected={corrected} corrections={corrections} selection={selection} onSelect={select} textOf={(id) => (byId.get(id) ? headlineOf(byId.get(id)!) : '')} />
            ) : (
              <KnowledgeList rules={rules} retired={retired} selected={key} onSelect={(k) => select({ kind: 'node', key: k })} />
            )}
            {live && <Upkeep />}
            {!live && <p className="pg-dim">Made-up sample data. Connect to a running RealMemory to see what it makes of your own memories.</p>}
          </section>
          {!phone && (
            <aside className="km-side pg-glass" aria-label="Details" aria-live="polite">
              <div className="km-panel" key={key ?? mParam ?? ''}>
                {panel ?? (loading ? <Skeleton lines={5} /> : <EmptyState icon="layers" title="Nothing worked out yet">Knowledge appears here once one cause explains things that went on in different sessions. Pick any dot to read a memory.</EmptyState>)}
              </div>
            </aside>
          )}
        </div>
      </div>

      {phone && (
        <ActionSheet open={!!panel} onClose={() => select(null)} title="Details">
          <div className="rm-studio km-sheet"><div className="km-panel">{panel}</div></div>
        </ActionSheet>
      )}
      <LookDialog open={looking} onClose={() => setLooking(false)} onDone={(id) => id && select({ kind: 'node', key: id })} />
      {wrong && <WrongDialog k={wrong} onClose={() => setWrong(null)} />}
      <MemoryDialog id={inspect} onClose={() => setInspect(null)} />
    </>
  );
}

/** The two halves in the picture: what happened and why. For a rule from before: when, and what to do then. */
const halvesOf = (k: Rule) =>
  explains(k)
    ? { names: ['What happened', 'Why'], when: k.evidence.filter((e) => e.role === 'supports').map((e) => e.note).join('. ') || k.title, then: k.title }
    : { names: ['When', 'Then'], when: k.when || k.title, then: k.then || k.title };
/** Short enough for a label in the picture, without cutting a `code` mark in half. */
const clip = (text: string, most = 96) => {
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  return `${(cut.split('`').length % 2 ? cut : cut.slice(0, cut.lastIndexOf('`'))).trimEnd()}…`;
};

function Stand({ layer, label, children }: { layer: Layer | 'gone'; label: string; children?: ReactNode }) {
  return (
    <p className={`km-stand km-stand-${layer}`}>
      <Glyph layer={layer} />
      <strong>{label}</strong>
      {children}
    </p>
  );
}

/** Two halves, and one bond for each session that holds them together. As in the picture. */
function Halves({ layer, names = ['When', 'Then'], when, then, have, need, why }: { layer: Layer | 'gone'; names?: [string, string]; when: ReactNode; then: ReactNode; have: number | null; need: number; why: string }) {
  const MOST = 8;
  const n = Math.min(have ?? 0, MOST);
  return (
    <div className={`km-pair is-${layer}`}>
      {when && <div className="km-half is-when"><small>{names[0]}</small><div>{when}</div></div>}
      {have !== null && (
        <div className="km-bond">
          <span role="img" aria-label={plural(have, 'session', 'sessions')}>
            {Array.from({ length: n }, (_, i) => <i key={i} />)}
            {Array.from({ length: Math.max(0, need - n) }, (_, i) => <i key={`open${i}`} className="is-open" />)}
            {have > MOST && <b>+{have - MOST}</b>}
          </span>
          <small>{why}</small>
        </div>
      )}
      {then && <div className="km-half is-then"><small>{when ? names[1] : 'Rule'}</small><div>{then}</div></div>}
    </div>
  );
}

function RulePanel({ k, versions, byId, onOpen, onVersion, onWrong }: { k: Rule; versions: Rule[]; byId: Map<string, Memory>; onOpen: (id: string) => void; onVersion: (id: string) => void; onWrong: (() => void) | null }) {
  const [more, setMore] = useState(false);
  const layer = layerOf(k);
  const gone = GONE_LABEL[k.status];
  const s = k.standing;
  const shown = k.evidence.filter((e) => e.shows);
  const known = shown.length > 0;
  const behind = known ? shown.map((e) => ({ id: e.memoryId, note: e.note })) : k.sourceIds.map((id) => ({ id, note: '' }));
  const others = known ? k.sourceIds.filter((id) => !shown.some((e) => e.memoryId === id)).length : 0;
  const says = k.then && !same(k.then, k.title);
  const happened = k.evidence.filter((e) => e.role === 'supports');
  const cause = k.evidence.find((e) => e.role === 'cause');
  return (
    <>
      <Stand layer={gone ? 'gone' : layer} label={gone ?? STAND_LABEL[layer]}>
        <span className="km-code">{k.code}{versions.length > 1 ? ` v${k.version}` : ''}</span>
      </Stand>
      <h2>{inCode(k.title)}</h2>
      {explains(k) && <p className="km-says">{inCode(k.then)}</p>}
      {explains(k) ? (
        <Halves
          layer={gone ? 'gone' : layer}
          names={['What happened', 'Where the cause was found']}
          when={<ul className="km-happened">{happened.map((e) => <Happened key={e.memoryId} e={e} known={byId.has(e.memoryId)} onOpen={onOpen} />)}</ul>}
          then={cause && <Happened e={{ ...cause, note: `“${cause.note}”` }} known={byId.has(cause.memoryId)} onOpen={onOpen} />}
          have={gone || !s ? null : s.sessions}
          need={s?.needed ?? 0}
          why={s?.why ?? ''}
        />
      ) : (
        <Halves
          layer={gone ? 'gone' : layer}
          when={k.when ? inCode(k.when) : null}
          then={says || k.steps.length ? <>{says && inCode(k.then)}{k.steps.length > 0 && <ol>{k.steps.map((x, i) => <li key={i}>{inCode(x)}</li>)}</ol>}</> : null}
          have={gone || !s ? null : s.sessions}
          need={s?.needed ?? 0}
          why={s?.why ?? ''}
        />
      )}
      {!gone && s && <p className="km-reach">{layer === 'belief' ? <><Icon name="check" /> Given to {reach(k.projectId)}</> : <><Icon name="close" /> Not given to agents{layer === 'hunch' ? `. It takes ${s.needed} sessions` : ''}</>}</p>}
      {gone && k.issues.length > 0 && <p className="ui-muted">{k.issues[k.issues.length - 1]}</p>}

      {!!s?.against.length && !gone && (
        <section>
          <h3>Corrected by</h3>
          <ul className="km-evidence">{s.against.map((a) => <Source key={a.memoryId} id={a.memoryId} m={byId.get(a.memoryId)} note={a.note} tone="bad" onOpen={onOpen} />)}</ul>
        </section>
      )}
      {!explains(k) && behind.length > 0 && (
        <section>
          <h3>{known ? `Shown by ${plural(behind.length, 'memory', 'memories')}` : `Drawn from ${plural(behind.length, 'memory', 'memories')}`}</h3>
          <ul className="km-evidence">{(more ? behind : behind.slice(0, FIRST)).map((e) => <Source key={e.id} id={e.id} m={byId.get(e.id)} note={e.note} onOpen={onOpen} />)}</ul>
          {behind.length > FIRST && !more && <Button size="sm" variant="ghost" onClick={() => setMore(true)}>Show all {behind.length}</Button>}
          {!known && <p className="ui-small ui-muted">This rule is from before RealMemory kept track of which memories show it by themselves.</p>}
          {others > 0 && <p className="ui-small ui-muted">{plural(others, 'more memory is', 'more memories are')} about the same subject but {others === 1 ? 'does' : 'do'} not show it, so {others === 1 ? 'it does' : 'they do'} not count.</p>}
        </section>
      )}
      {versions.length > 1 && (
        <Details summary={plural(versions.length, 'version', 'versions')} plain>
          <ul className="km-versions">
            {versions.map((v) => (
              <li key={v.id}>
                <button type="button" className="ui-link" aria-current={v.id === k.id} onClick={() => onVersion(v.id)}>v{v.version}</button> {v.title} <span className="ui-muted">· {fmtTime(v.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Details>
      )}
      {onWrong && <div><Button icon="close" onClick={onWrong}>That’s wrong</Button></div>}
    </>
  );
}

/** Something that happened, in a few words. Opens the memory that tells it in full. */
function Happened({ e, known, onOpen }: { e: { memoryId: string; note: string }; known: boolean; onOpen: (id: string) => void }) {
  const text = inCode(e.note.charAt(0).toUpperCase() + e.note.slice(1));
  const open = known ? <button type="button" onClick={() => onOpen(e.memoryId)}>{text}</button> : <span>{text}</span>;
  return e.note.startsWith('“') ? <div className="km-happened">{open}</div> : <li>{open}</li>;
}

/** One memory behind (or against) something it knows. */
function Source({ id, m, note, tone, onOpen }: { id: string; m?: Memory; note?: string; tone?: 'bad'; onOpen: (id: string) => void }) {
  if (!m) return <li className="km-source gone"><span>{note || 'This memory was deleted.'}</span></li>;
  return (
    <li>
      <button type="button" className={`km-source${tone ? ` ${tone}` : ''}`} onClick={() => onOpen(id)}>
        <span>{headlineOf(m)}</span>
        <small>{[fmtDate(m.createdAt), m.status === 'archived' ? 'archived' : null, tone ? null : note || null].filter(Boolean).join(' · ')}</small>
      </button>
    </li>
  );
}

function MemoryPanel({ m, rules, by, onPick, onOpen }: { m: Memory; rules: Rule[]; by: Memory[]; onPick: (key: string) => void; onOpen: (id: string) => void }) {
  return (
    <>
      <p className="km-stand"><span className={`km-dot${by.length ? ' bad' : ''}`} aria-hidden="true" /><strong>Memory</strong><span className="km-code">{[m.domain, fmtDate(m.createdAt)].filter(Boolean).join(' · ')}</span></p>
      <p className="km-text">{m.content.length > 700 ? `${m.content.slice(0, 700)}…` : m.content}</p>
      {by.length > 0 && (
        <section>
          <h3>Corrected by</h3>
          <ul className="km-evidence">{by.map((x) => <Source key={x.id} id={x.id} m={x} tone="bad" onOpen={onOpen} />)}</ul>
        </section>
      )}
      {rules.length ? (
        <section>
          <h3>Part of what it knows</h3>
          <ul className="km-evidence">
            {rules.map((k) => (
              <li key={k.id}><button type="button" className="km-source" onClick={() => onPick(k.id)}><span>{k.title}</span><small>{k.code} · {STAND_LABEL[layerOf(k)].toLowerCase()}</small></button></li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="ui-muted">Nothing was worked out from it so far.</p>
      )}
      <div><Button icon="eye" onClick={() => onOpen(m.id)}>Open this memory</Button></div>
    </>
  );
}

function KnowledgeList({ rules, retired, selected, onSelect }: { rules: Rule[]; retired: Rule[]; selected: string | null; onSelect: (key: string) => void }) {
  const row = (key: string, layer: Layer | 'gone', title: ReactNode, meta: string) => (
    <li key={key}>
      <button type="button" className="km-row" aria-pressed={selected === key} onClick={() => onSelect(key)}>
        <Glyph layer={layer} />
        <span><b>{title}</b><small>{meta}</small></span>
      </button>
    </li>
  );
  return (
    <div className="km-list">
      {LAYERS.map(({ layer, title }) => {
        const own = rules.filter((k) => layerOf(k) === layer);
        if (!own.length && layer !== 'belief') return null;
        return (
          <section key={layer}>
            <h2>{title} <span>{own.length}</span></h2>
            {own.length === 0 && <p className="ui-muted">Nothing yet. It takes two separate sessions.</p>}
            <ul>
              {own.map((k) => row(k.id, layer, inCode(k.title), `${k.code} · ${k.standing?.why ?? ''}`))}
            </ul>
          </section>
        );
      })}
      {retired.length > 0 && (
        <Details summary={`No longer used (${retired.length})`} plain>
          <ul>{retired.map((k) => row(k.id, 'gone', inCode(k.title), `${k.code} · ${k.issues[k.issues.length - 1] ?? 'Nobody used it for a long time.'}`))}</ul>
        </Details>
      )}
    </div>
  );
}

/** When the brain looks by itself, and what it needs for that. */
function Upkeep() {
  const status = useStudio<ServiceStatus>('/api/service/status');
  const settings = useStudio<{ settings: PublicSettings }>('/api/service/settings');
  const up = status.data?.maintenance;
  const cur = settings.data?.settings;
  if (!up || !cur) return null;
  const to = '/settings#maintenance';
  return (
    <p className="pg-dim km-upkeep">
      {!cur.maintenance.useModel
        ? <>It only works something out when you ask it to. To see what several memories have in common it needs the processing model. <Link className="ui-link" to={to}>Let it use the model by itself</Link>.</>
        : up.enabled
          ? `Looks for more every ${plural(up.intervalHours, 'hour', 'hours')}${up.last ? `, last ${ago(up.last.finishedAt)}` : ''}.`
          : <>Background clean-up is off, so it only looks when you ask it to. <Link className="ui-link" to={to}>Switch it on</Link>.</>}
      {' '}<Link className="ui-link" to="/learning">Mistakes agents keep making</Link> are on the Learning page.
    </p>
  );
}

function LookDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (firstId: string | null) => void }) {
  const project = useProjectChoice(open);
  const caps = useStudio<Capabilities>(open ? '/api/capabilities' : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ run: ConsolidationRun; knowledge: Rule[] } | null>(null);
  const allowed = canCommand();
  const model = caps.data?.summaryProvider;

  const go = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await command<{ run: ConsolidationRun; knowledge: Rule[] }>('consolidate', { projectId: project.projectId });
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
    <StudioDialog title="Look for more" open={open} onClose={() => { setResult(null); setError(null); onClose(); }}>
      <h2>Is there one cause behind different things that happened?</h2>
      <p className="rm-muted">Goes through this project’s memories, together with the ones every project shares, and asks what several of them have in common. It keeps only what a memory backs, what it finds twice and what it can’t refute. This can take a few minutes. Your memories are not changed.</p>
      {!allowed && <p className="rm-note">This writes to your own RealMemory, so it only works in the app that your RealMemory serves.</p>}
      <ProjectChoice choice={project} label="Project" disabled={!allowed} />
      {caps.data && (
        <p className="rm-note">
          {model ? `The text of related memories is sent to ${model.model} at ${model.provider}, the processing model from Settings. Your provider may charge for it.` : <>This needs a processing model, and none is set up. <Link className="ui-link" to="/settings">Set one up in Settings</Link>.</>}
        </p>
      )}
      <div className="rm-form-row">
        <button className="primary-button" type="button" disabled={!allowed || busy || project.loading || !model} onClick={() => void go()}>
          {busy ? 'Looking…' : 'Look now'}
        </button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
      {result && s && (
        <div key={result.run.id} ref={showResult} className="rm-ok rm-result" role="status">
          {s.groups
            ? `Compared ${plural(s.sources ?? 0, 'memory', 'memories')} and looked closer at ${plural(s.groups, 'group', 'groups')}: ${s.created ?? 0} new, ${s.versioned ?? 0} reworded, ${(s.noRule ?? 0) + (s.unchanged ?? 0)} without a cause in common.`
            : `Compared ${plural(s.sources ?? 0, 'memory', 'memories')}. Nothing it has not looked at before.`}
        </div>
      )}
    </StudioDialog>
  );
}

/** Tell the brain that something is wrong, and what is right if you know. */
function WrongDialog({ k, onClose }: { k: Rule; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [instead, setInstead] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await command('knowledge-reject', { id: k.id, reason, instead });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioDialog title={`${k.code} is wrong`} open onClose={onClose}>
      <h2>{k.title}</h2>
      <p className="rm-muted">{layerOf(k) === 'belief' ? 'Agents stop getting this now, and it' : 'This goes away, and it'} is not worked out again from the same memories. Those memories stay as they are.</p>
      <label className="rm-field">
        <span>What is right instead? (optional) Saved as a correction for {reach(k.projectId)}.</span>
        <textarea rows={3} value={instead} onChange={(e) => setInstead(e.target.value)} />
      </label>
      <label className="rm-field">
        <span>Why is it wrong? (optional) Kept with it.</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="rm-form-row">
        <button className="primary-button" type="button" disabled={busy} onClick={() => void go()}>{busy ? 'Saving…' : 'It’s wrong'}</button>
        <button className="subtle-button" type="button" onClick={onClose}>Cancel</button>
      </div>
      {error && <p className="rm-error" role="alert">{error}</p>}
    </StudioDialog>
  );
}

/** Two texts that differ only in case and punctuation. */
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
