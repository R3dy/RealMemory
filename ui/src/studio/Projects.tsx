import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import BrainHero from '@/components/brain/BrainHero';
import type { Pose } from '@/components/brain/brain-scene';
import Section from '@/components/brain/Section';
import { Colonies, type Colony } from '@/components/viz/Colonies';
import { Columns } from '@/components/viz/Columns';
import { Count, Gauge } from '@/components/viz/Gauge';
import type { Memory } from '@/lib/data';
import { NO_PROJECT, countProjects } from '@/lib/projects';
import { useMemories } from '@/lib/use-memories';
import Icon from './Icon';
import { command, useStudio } from './api';
import { Button, ButtonLink, Card, Details, EmptyState, Field, InlineStatus, KeyValues, Notice, Skeleton } from './kit';
import { NeedsService } from './NeedsService';
import { useAction } from './use-action';
import { useService } from './service-context';
import type { AgentSessionRow, ProfileInfo, ProjectInfo } from './service-api';
import { ago } from './service-api';

const KIND_LABEL: Record<ProjectInfo['kind'], string> = { codebase: 'Codebase', 'knowledge-base': 'Knowledge base', directory: 'Folder' };

/** PROJECTS: every project this brain knows, and one project's agents, roles and recent memories. */
export default function Projects() {
  const { id } = useParams();
  return <NeedsService title="Projects">{id ? <ProjectDetail id={id} /> : <ProjectList />}</NeedsService>;
}

const POSE: Pose = { yaw: 0.3, pitch: 0.16, zoom: 1 };

function ProjectList() {
  const r = useStudio<{ projects: ProjectInfo[] }>('/api/service/projects');
  const { memories } = useMemories();
  const { host } = useService();
  const [picked, setPicked] = useState<string | null>(null);
  const setUp = useMemo(() => r.data?.projects ?? [], [r.data]);
  const total = useProjectTotals();
  const colonies = useMemo<Colony[]>(
    () => countProjects(memories).filter((p) => p.count > 0).map((p) => ({ key: p.name, name: p.name || NO_PROJECT, memories: memories.filter((m) => m.status === 'active' && (m.project ?? '') === p.name) })),
    [memories],
  );
  const named = colonies.filter((c) => c.key).length;
  const one = picked === null ? undefined : colonies.find((c) => c.key === picked);
  const shown = useMemo(() => (one ? new Set(one.memories.map((m) => m.id)) : null), [one]);
  const add = (
    <ButtonLink to="/projects/new" variant={setUp.length ? 'secondary' : 'primary'} icon="plus">
      Add a project
    </ButtonLink>
  );

  return (
    <>
      <BrainHero
        title="Projects"
        className="is-split"
        size="tall"
        pose={POSE}
        shown={shown}
        figure={one ? one.memories.length.toLocaleString() : <Count value={named} />}
        unit={one ? (one.key ? <>from {one.name}</> : 'without a project') : named === 1 ? 'project in this brain' : 'projects in this brain'}
      >
        {colonies.length > 0 && <Colonies colonies={colonies} picked={picked} onPick={(k) => setPicked((was) => (was === k ? null : k))} maxHeight={420} />}
        {one && <Picked colony={one} project={setUp.find((p) => p.name === one.key)} loaded={!!r.data} onClose={() => setPicked(null)} />}
      </BrainHero>
      <div className="pg">
        {r.error && <Notice tone="error" title="Couldn't load projects">{r.error}</Notice>}
        <Section title="Set up here" count={r.data ? setUp.length : undefined} note="Agents can work in these." action={setUp.length ? add : undefined}>
          {!r.data && !r.error ? (
            <Skeleton lines={3} />
          ) : setUp.length === 0 ? (
            <div className="pg-glass">
              <EmptyState icon="folder" title="Add your first project" actions={add}>
                Point RealMemory at a repository or folder on {host}. It learns the README, docs and conventions, then writes the instructions agents read. No model or agent history needed.
              </EmptyState>
            </div>
          ) : (
            <div className="pj-cards">
              {setUp.map((p) => (
                <Link key={p.id} className="pg-glass pj-card" to={`/projects/${p.id}`} onPointerEnter={(e) => e.pointerType === 'mouse' && colonies.some((c) => c.key === p.name) && setPicked(p.name)}>
                  <div className="pj-top">
                    <strong>{p.name}</strong>
                    <span>{KIND_LABEL[p.kind]}</span>
                  </div>
                  <p className="pg-clamp">{p.purpose || 'No summary yet. Open the project to add one.'}</p>
                  <Growth memories={colonies.find((c) => c.key === p.name)?.memories ?? NONE} />
                  <div className="pj-meta">
                    <span>
                      <b>
                        <Count value={total(p)} />
                      </b>{' '}
                      memories
                    </span>
                    <span>Active {ago(p.lastActivity ?? p.updatedAt)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Section>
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

/** What the picked colony is, and the way in. */
function Picked({ colony, project, loaded, onClose }: { colony: Colony; project: ProjectInfo | undefined; loaded: boolean; onClose: () => void }) {
  const others = colony.memories.some((m) => m.projectId);
  return (
    <div className="pg-glass pj-picked" key={colony.key}>
      <div>
        <strong>{colony.name}</strong>
        <p>
          {project
            ? project.purpose || 'No summary yet.'
            : !colony.key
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
          <Link className="pg-link" to={memoriesLink(colony.key)}>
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
  const shown = useMemo(() => (name ? new Set(mine.map((m) => m.id)) : null), [mine, name]);
  const back = { to: '/projects', label: 'Projects' };

  if (r.error) {
    return (
      <>
        <BrainHero title="Project" back={back} pose={POSE} size="low" />
        <div className="pg">
          <Notice tone="error" title="Couldn't load this project">{r.error}</Notice>
        </div>
      </>
    );
  }
  if (!d) return <BrainHero title="Loading…" back={back} pose={POSE} />;
  const p = d.project;
  const purposeDirty = purpose !== null && purpose !== p.purpose;
  const recorded = total(p);
  const used = mine.filter((m) => m.accessCount > 0).length;
  const on = d.sessions.filter((s) => sessionState(s).tone === 'ok').length;

  return (
    <>
      <BrainHero
        back={back}
        title={p.name}
        pose={POSE}
        shown={shown}
        note={<>{KIND_LABEL[p.kind]}{p.rootHint ? ` on ${host}` : ''}. <Link to={memoriesLink(p.name)}>{recorded.toLocaleString()} memories</Link>{recorded > d.memories ? `, ${(recorded - d.memories).toLocaleString()} of them shared with every project` : ''}.</>}
        actions={
          <>
            <ButtonLink to={`/connect?project=${p.id}`} variant="primary" icon="link">Connect an agent</ButtonLink>
            {p.rootHint && <ButtonLink to={`/projects/new?path=${encodeURIComponent(p.rootHint)}`} icon="rotate">Run setup again</ButtonLink>}
          </>
        }
      />

      <div className="pg">
        <div className="pg-2 pj-facts">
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
