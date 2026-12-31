import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { PlanetData, WorldData } from '@/components/stage/types';
import PageHero from '@/components/stage/PageHero';
import Section from '@/components/stage/Section';
import { Columns } from '@/components/viz/Columns';
import { Count, Gauge } from '@/components/viz/Gauge';
import { useNarrow } from '@/components/viz/motion';
import type { Memory } from '@/lib/data';
import { planetFill } from '@/lib/planets';
import { NO_PROJECT, countProjects } from '@/lib/projects';
import { toneOf } from '@/lib/tones';
import { useMemories } from '@/lib/use-memories';
import Icon from './Icon';
import { command, useStudio } from './api';
import { Button, ButtonLink, Card, Details, Field, InlineStatus, KeyValues, Notice } from './kit';
import { NeedsService } from './NeedsService';
import { useAction } from './use-action';
import { useService } from './service-context';
import type { AgentSessionRow, ProfileInfo, ProjectInfo } from './service-api';
import { ago } from './service-api';

const KIND_LABEL: Record<ProjectInfo['kind'], string> = { codebase: 'Codebase', 'knowledge-base': 'Knowledge base', directory: 'Folder' };

/** PROJECTS: every project this brain knows, and one project's agents, roles and recent memories. */
export default function Projects() {
  const { id } = useParams();
  return <NeedsService title="Projects" piece="world">{id ? <ProjectDetail id={id} /> : <ProjectList />}</NeedsService>;
}

/** Everything recorded under one project name. '' is what has no project. */
interface Group {
  key: string;
  name: string;
  memories: Memory[];
}

function ProjectList() {
  const r = useStudio<{ projects: ProjectInfo[] }>('/api/service/projects');
  const { memories } = useMemories();
  const { host } = useService();
  const [picked, setPicked] = useState<string | null>(null);
  const setUp = useMemo(() => r.data?.projects ?? [], [r.data]);
  const groups = useMemo<Group[]>(() => {
    const by = new Map<string, Memory[]>(countProjects(memories).filter((p) => p.count > 0).map((p) => [p.name, []]));
    for (const m of memories) if (m.status === 'active') by.get(m.project ?? '')?.push(m);
    // One that was just set up has no memories yet, but it is there.
    for (const p of setUp) if (!by.has(p.name)) by.set(p.name, []);
    return [...by].map(([key, list]) => ({ key, name: key || NO_PROJECT, memories: list })).sort((a, b) => b.memories.length - a.memories.length || a.name.localeCompare(b.name));
  }, [memories, setUp]);
  const here = useMemo(() => new Map(setUp.map((p) => [p.name, p])), [setUp]);
  const named = useMemo(() => groups.filter((g) => g.key), [groups]);
  const loose = groups.find((g) => !g.key)?.memories.length ?? 0;
  const one = picked === null ? undefined : groups.find((g) => g.key === picked);
  const data = useMemo<PlanetData>(() => ({ planets: named.map((g) => ({ id: g.key, size: g.memories.length, ringed: here.has(g.key) })), shared: loose, at: picked }), [named, here, loose, picked]);
  const wide = !useNarrow();
  const tags = useMemo(() => (one ? [one] : named.slice(0, wide ? 5 : 3)).map((g) => ({ id: g.key, node: <>{g.name}<small>{g.memories.length.toLocaleString()} {g.memories.length === 1 ? 'memory' : 'memories'}</small></> })), [one, named, wide]);
  const nameOf = (id: string) => groups.find((g) => g.key === id)?.name;

  return (
    <>
      <PageHero
        title="Projects"
        size="tall"
        piece="planets"
        data={data}
        tags={tags}
        nameOf={nameOf}
        label={`${named.length} projects as planets. The more memories, the bigger. The ones set up on ${host} have a ring.`}
        onPick={(id) => setPicked((was) => (was === id ? null : id))}
        figure={one ? one.memories.length.toLocaleString() : <Count value={named.length} />}
        unit={one ? (one.key ? <>from {one.name}</> : 'without a project') : named.length === 1 ? 'project in this brain' : 'projects in this brain'}
        actions={!one && <ButtonLink to="/projects/new" variant={r.data && !setUp.length ? 'primary' : 'secondary'} icon="plus">Add a project</ButtonLink>}
      >
        {one && <Picked group={one} project={here.get(one.key)} loaded={!!r.data} onClose={() => setPicked(null)} />}
      </PageHero>
      <div className="pg">
        {r.error && <Notice tone="error" title="Couldn't load projects">{r.error}</Notice>}
        {named.length > 0 && (
          <Section title="All projects" note={setUp.length ? `A ring marks the ${setUp.length === 1 ? 'one' : setUp.length} set up on ${host}.` : undefined}>
            <ul className="pj-list">
              {named.map((g) => {
                const p = here.get(g.key);
                return (
                  <li key={g.key} className="plate">
                    <Link className="pg-row" to={p ? `/projects/${p.id}` : memoriesLink(g.key)}>
                      <span className={`pj-planet${p ? ' is-ringed' : ''}`} aria-hidden="true"><i style={{ background: planetFill(g.key) }} /></span>
                      <span>
                        <strong>{g.name}</strong>
                        <i className="pj-bar" aria-hidden="true"><b style={{ width: `${(g.memories.length / Math.max(1, named[0].memories.length)) * 100}%` }} /></i>
                      </span>
                      <span className="pg-end">{g.memories.length.toLocaleString()}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}

const NONE: Memory[] = [];
const DAYS = 28;

/** Memories saved per day over the last four weeks. */
function Growth({ memories, height = 44 }: { memories: Memory[]; height?: number }) {
  const items = useMemo(() => {
    const today = new Date();
    return Array.from({ length: DAYS }, (_, i) => {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (DAYS - 1 - i));
      const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      const value = memories.filter((m) => Date.parse(m.createdAt) >= day.getTime() && Date.parse(m.createdAt) < next.getTime()).length;
      const label = day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return { key: String(i), label, value, text: `${label}: ${value} saved` };
    });
  }, [memories]);
  return <Columns items={items} height={height} labels="ends" />;
}

/** What the picked planet is, and the way in. */
function Picked({ group, project, loaded, onClose }: { group: Group; project: ProjectInfo | undefined; loaded: boolean; onClose: () => void }) {
  const others = group.memories.some((m) => m.projectId);
  return (
    <div className="pg-glass pj-picked" key={group.key}>
      <div>
        <strong>{group.name}</strong>
        <p>
          {project
            ? project.purpose || 'No summary yet.'
            : !group.key
              ? 'Nobody recorded where these came from.'
              : loaded
                ? `Not set up here, so no agent can work in it yet.${others ? '' : ' Agents in every project can get these memories.'}`
                : ''}
        </p>
        <div className="pj-go">
          {project && (
            <Link className="pg-link" to={`/projects/${project.id}`}>
              Open <Icon name="chevron" />
            </Link>
          )}
          <Link className="pg-link" to={memoriesLink(group.key)}>
            Read the memories <Icon name="chevron" />
          </Link>
        </div>
      </div>
      <button type="button" className="ov-x" aria-label="Show all projects" onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/**
 * How many active memories came from a project. Some of them are shared with
 * every project and carry no project id, so the count goes by where a memory
 * was recorded: the same number the Memories list and the map show.
 */
function useProjectTotals(): (p: ProjectInfo) => number {
  const { memories } = useMemories();
  const byName = new Map(countProjects(memories).map((c) => [c.name, c.count]));
  return (p) => byName.get(p.name) ?? 0;
}

const memoriesLink = (name: string) => `/memories?project=${encodeURIComponent(name)}`;

interface Detail {
  project: ProjectInfo;
  profiles: ProfileInfo[];
  memories: number;
  sessions: AgentSessionRow[];
  jobs: Array<{ id: string; status: string; created_at: string; error: string | null }>;
  recent: Array<{ id: string; content: string; type: string; createdAt: string; reportKind: string | null; client: string | null }>;
  defaultProfile: { slug: string; name: string; role: string; principles: string[]; preferences: string[] };
}

function sessionState(s: AgentSessionRow): { tone: 'ok' | 'idle'; label: string } {
  if (!s.ended_at && Date.now() - new Date(s.last_seen_at).getTime() < 15 * 60_000) return { tone: 'ok', label: 'Active' };
  return { tone: 'idle', label: s.ended_at ? `Ended ${ago(s.ended_at)}` : `Last seen ${ago(s.last_seen_at)}` };
}

function ProjectDetail({ id }: { id: string }) {
  const r = useStudio<Detail>(`/api/service/projects/${id}`, { pollMs: 5000 });
  const { host } = useService();
  const d = r.data;
  const total = useProjectTotals();
  const [editing, setEditing] = useState<ProfileInfo | null>(null);
  const [purpose, setPurpose] = useState<string | null>(null);
  const savePurpose = useAction();
  const saveProfile = useAction();

  useEffect(() => setPurpose(null), [id]);

  const { memories } = useMemories();
  const name = d?.project.name;
  const mine = useMemo(() => (name ? memories.filter((m) => m.status === 'active' && m.project === name) : NONE), [memories, name]);
  const on = d ? d.sessions.filter((s) => sessionState(s).tone === 'ok').length : 0;
  const world = useMemo<WorldData | undefined>(() => (name ? { id: name, lights: mine.map((m) => ({ id: m.id, tone: toneOf(m.type), strength: m.weight })), ringed: true, formed: 1, moons: on } : undefined), [name, mine, on]);
  const back = { to: '/projects', label: 'Projects' };

  if (r.error) {
    return (
      <>
        <PageHero title="Project" back={back} size="low" />
        <div className="pg">
          <Notice tone="error" title="Couldn't load this project">{r.error}</Notice>
        </div>
      </>
    );
  }
  if (!d) return <PageHero title="Loading…" back={back} />;
  const p = d.project;
  const purposeDirty = purpose !== null && purpose !== p.purpose;
  const recorded = total(p);
  const used = mine.filter((m) => m.accessCount > 0).length;

  return (
    <>
      <PageHero
        back={back}
        title={p.name}
        piece="world"
        data={world}
        label={`${p.name} as a planet with ${mine.length} lights, one per memory.`}
        nameOf={(id) => { const m = mine.find((x) => x.id === id); return m && `${m.content.slice(0, 80)}${m.content.length > 80 ? '…' : ''}`; }}
        note={<>{KIND_LABEL[p.kind]}{p.rootHint ? ` on ${host}` : ''}. <Link to={memoriesLink(p.name)}>{recorded.toLocaleString()} memories</Link>{recorded > d.memories ? `, ${(recorded - d.memories).toLocaleString()} of them shared with every project` : ''}.</>}
        actions={
          <>
            <ButtonLink to={`/connect?project=${p.id}`} variant="primary" icon="link">Connect an agent</ButtonLink>
            {p.rootHint && <ButtonLink to={`/projects/new?path=${encodeURIComponent(p.rootHint)}`} icon="rotate">Run setup again</ButtonLink>}
          </>
        }
      />

      <div className="pg">
        <div className="plate pg-plate pg-2 pj-facts">
          <Section title="Saved per day" note={`The last ${DAYS} days.`}>
            <Growth memories={mine} height={120} />
          </Section>
          <div className="pg-gauges">
            <Gauge value={mine.length ? used : null} max={mine.length} label="recalled so far" note={`${used.toLocaleString()} of ${mine.length.toLocaleString()} memories`}>
              {mine.length ? <Count value={(used / mine.length) * 100} suffix="%" /> : '–'}
            </Gauge>
            <Gauge value={d.sessions.length ? on : null} max={d.sessions.length} label={on === 1 ? 'agent active' : 'agents active'} note={d.sessions.length ? `Last one ${ago(d.sessions[0].last_seen_at)}` : 'None has connected yet'}>
              {d.sessions.length ? <Count value={on} /> : '–'}
            </Gauge>
          </div>
        </div>
      <div className="ui-grid-main">
        <div className="ui-stack">
          <Card title="Summary" description="The first thing every agent reads about this project.">
            <Field label="Purpose">
              <textarea className="ui-textarea" rows={4} value={purpose ?? p.purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="What it is, who it's for, and what matters most when changing it." />
            </Field>
            {(purposeDirty || savePurpose.state !== 'idle') && (
              <div className="ui-card-foot">
                <InlineStatus state={purposeDirty && savePurpose.state === 'idle' ? 'warn' : savePurpose.state} text={purposeDirty && savePurpose.state === 'idle' ? 'Unsaved change' : savePurpose.message} />
                {purposeDirty && <Button variant="ghost" onClick={() => setPurpose(null)}>Discard</Button>}
                <Button variant="primary" disabled={!purposeDirty} busy={savePurpose.busy} onClick={() => void savePurpose.run(() => command('service-project-update', { projectId: p.id, purpose }), { success: 'Summary saved.' }).then((ok) => { if (ok) { setPurpose(null); r.refresh(); } })}>Save</Button>
              </div>
            )}
            <Details summary="Identity and location" plain>
              <KeyValues
                items={[
                  ['Project ID', <code key="i">{p.id}</code>],
                  [`Folder on ${host}`, p.rootHint ? <code key="f">{p.rootHint}</code> : 'None on this computer'],
                  ['Git remote', p.gitRemote ? <code key="g">{p.gitRemote}</code> : 'None'],
                  ['Marker file', <span key="m"><code>.realmemory/project.json</code> in the folder. Safe to commit: it holds no secrets, and lets any checkout find this project.</span>],
                ]}
              />
            </Details>
          </Card>

          <Card title="Recent memories" description="Newest first, including what agents reported." actions={<ButtonLink to={memoriesLink(p.name)} size="sm" variant="ghost">All memories</ButtonLink>}>
            {d.recent.length === 0 ? (
              <p className="ui-hint">Nothing stored yet. Connected agents add memories as they work.</p>
            ) : (
              <ul className="ui-list">
                {d.recent.map((m) => (
                  <li key={m.id}>
                    <div>
                      <span className="ui-clamp-3" title={m.content.length > 240 ? m.content.slice(0, 600) : undefined}>{m.content}</span>
                      <div className="ui-list-meta">
                        {(m.reportKind ?? m.type).replace(/_/g, ' ')} · {m.client ? `${m.client.replace(/\s+\d[\w.-]*$/, '')} · ` : ''}
                        {ago(m.createdAt)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="ui-stack">
          <Card title="Agents" description="Agent sessions this brain has seen for the project." actions={d.sessions.length > 0 && <ButtonLink to={`/connect?project=${p.id}`} size="sm" variant="ghost" icon="plus">Connect</ButtonLink>}>
            {d.sessions.length === 0 ? (
              <div className="ui-stack-sm">
                <p className="ui-hint">No agent has connected yet.</p>
                <ButtonLink to={`/connect?project=${p.id}`} variant="secondary" icon="link">Connect an agent</ButtonLink>
              </div>
            ) : (
              <ul className="ui-list">
                {d.sessions.slice(0, 8).map((s) => {
                  const st = sessionState(s);
                  return (
                    <li key={s.id}>
                      <span className={`pj-agent${st.tone === 'ok' ? ' is-on' : ''}`} aria-hidden="true" />
                      <div>
                        <strong>{s.client?.replace(/\s+\d[\w.-]*$/, '') ?? 'MCP client'}</strong>
                        <div className="ui-list-meta">
                          {st.label} · {s.via === 'local' ? `on ${host}` : 'remote'} · {s.calls} memory {s.calls === 1 ? 'call' : 'calls'}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title="Agent roles"
            description="Role, principles and preferences an agent receives. SOUL.md is written from these."
            actions={!editing && <Button size="sm" variant="ghost" icon="plus" onClick={() => setEditing({ id: '', projectId: p.id, ...d.defaultProfile, slug: 'reviewer', name: 'Reviewer', role: `You review changes to ${p.name} for correctness and risk before they merge.` })}>Add role</Button>}
          >
            {saveProfile.state === 'success' && <Notice tone="ok">{saveProfile.message}</Notice>}
            {!editing && (
              <ul className="ui-list">
                {d.profiles.map((f) => (
                  <li key={f.id}>
                    <div>
                      <strong>{f.name}</strong>
                      <div className="ui-list-meta" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{f.role}</div>
                    </div>
                    <div className="ui-list-end">
                      <Button size="sm" variant="ghost" icon="edit" onClick={() => { saveProfile.reset(); setEditing(f); }} aria-label={`Edit ${f.name}`}>Edit</Button>
                    </div>
                  </li>
                ))}
                {d.profiles.length === 0 && <li className="ui-hint">No roles yet.</li>}
              </ul>
            )}
            {editing && (
              <div className="ui-stack">
                <Field label="Name">
                  <input className="ui-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                </Field>
                <Field label="Role" hint="One or two sentences, in the second person.">
                  <textarea className="ui-textarea" rows={3} value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} />
                </Field>
                <Field label="Principles" hint="One per line.">
                  <textarea className="ui-textarea" rows={4} value={editing.principles.join('\n')} onChange={(e) => setEditing({ ...editing, principles: e.target.value.split('\n') })} />
                </Field>
                <Field label="Working preferences" hint="One per line.">
                  <textarea className="ui-textarea" rows={3} value={editing.preferences.join('\n')} onChange={(e) => setEditing({ ...editing, preferences: e.target.value.split('\n') })} />
                </Field>
                {!editing.id && (
                  <Field label="Role ID" hint="Used in connection settings. Lowercase letters, numbers and dashes.">
                    <input className="ui-input ui-mono" value={editing.slug} onChange={(e) => setEditing({ ...editing, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} />
                  </Field>
                )}
                {saveProfile.state === 'error' && <Notice tone="error">{saveProfile.message}</Notice>}
                <div className="ui-card-foot">
                  <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button
                    variant="primary"
                    disabled={!editing.name.trim() || !editing.role.trim()}
                    busy={saveProfile.busy}
                    onClick={() =>
                      void saveProfile
                        .run(() => command('service-profile-save', { ...editing, principles: editing.principles.filter((x) => x.trim()), preferences: editing.preferences.filter((x) => x.trim()), projectId: p.id }), { success: 'Role saved. Run setup again to refresh SOUL.md in the folder.', sticky: true })
                        .then((ok) => { if (ok) { setEditing(null); r.refresh(); } })
                    }
                  >
                    Save role
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
      </div>
    </>
  );
}
