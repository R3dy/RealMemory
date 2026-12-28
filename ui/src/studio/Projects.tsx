import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import Icon from './Icon';
import { command, useStudio } from './api';
import { Field, Heading, NeedsService, Notice, Panel } from './ServiceBits';
import { ago, type AgentSessionRow, type ProfileInfo, type ProjectInfo } from './service-api';

/** PROJECTS: every onboarded project, its profiles and who is connected. */
export default function Projects() {
  const { id } = useParams();
  return <NeedsService>{id ? <ProjectDetail id={id} /> : <ProjectList />}</NeedsService>;
}

function ProjectList() {
  const r = useStudio<{ projects: ProjectInfo[] }>('/api/service/projects');
  const projects = r.data?.projects ?? [];
  return (
    <section className="studio-view svc-page" aria-labelledby="projects-heading">
      <Heading
        overline="PROJECTS IN THIS BRAIN"
        title="Projects"
        actions={
          <Link className="primary-button" to="/projects/new">
            <Icon name="plus" /> Onboard a project
          </Link>
        }
      />
      {r.error && <Notice kind="error">{r.error}</Notice>}
      {r.data && projects.length === 0 && (
        <Panel title="No projects yet" sub="Onboard a code repository, a knowledge base or any folder. It takes a minute and needs no model or agent history.">
          <Link className="primary-button svc-inline" to="/projects/new">
            <Icon name="plus" /> Onboard your first project
          </Link>
        </Panel>
      )}
      <div className="svc-cards">
        {projects.map((p) => (
          <Link key={p.id} className="svc-card" to={`/projects/${p.id}`}>
            <div className="svc-card-top">
              <strong>{p.name}</strong>
              <span className="svc-pill">{p.kind}</span>
            </div>
            <p>{p.purpose || 'No purpose written yet.'}</p>
            <div className="svc-card-meta">
              <span>{p.memories ?? 0} memories</span>
              <span>{(p.profiles ?? []).map((f) => f.slug).join(', ') || 'no profile'}</span>
              <span>active {ago(p.lastActivity)}</span>
            </div>
            <code>{p.id}</code>
          </Link>
        ))}
      </div>
    </section>
  );
}

interface Detail {
  project: ProjectInfo;
  profiles: ProfileInfo[];
  memories: number;
  sessions: AgentSessionRow[];
  jobs: Array<{ id: string; status: string; created_at: string; error: string | null }>;
  recent: Array<{ id: string; content: string; type: string; createdAt: string; reportKind: string | null; client: string | null }>;
  defaultProfile: { slug: string; name: string; role: string; principles: string[]; preferences: string[] };
}

function ProjectDetail({ id }: { id: string }) {
  const r = useStudio<Detail>(`/api/service/projects/${id}`, { pollMs: 5000 });
  const d = r.data;
  const [editing, setEditing] = useState<ProfileInfo | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [purpose, setPurpose] = useState<string | null>(null);

  useEffect(() => setPurpose(null), [id]);

  if (r.error) return <Notice kind="error">{r.error}</Notice>;
  if (!d) return <p className="rm-muted svc-page">Loading…</p>;
  const p = d.project;

  const saveProfile = async () => {
    if (!editing) return;
    try {
      await command('service-profile-save', { ...editing, projectId: p.id });
      setEditing(null);
      setMsg({ kind: 'ok', text: 'Profile saved. Regenerate the instruction files to update SOUL.md.' });
      r.refresh();
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    }
  };

  return (
    <section className="studio-view svc-page" aria-labelledby="project-heading">
      <Heading
        overline={`PROJECT · ${p.kind.toUpperCase()}`}
        title={p.name}
        actions={
          <>
            {p.rootHint && (
              <Link className="subtle-button" to={`/projects/new?path=${encodeURIComponent(p.rootHint)}`}>
                <Icon name="rotate" /> Re-run onboarding
              </Link>
            )}
            <Link className="primary-button" to={`/connect?project=${p.id}`}>
              <Icon name="link" /> Connect an agent
            </Link>
          </>
        }
      />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="svc-grid2 svc-top">
        <Panel title="Identity" sub="The id is stable across checkouts and machines. It lives in .realmemory/project.json, which is safe to commit.">
          <dl className="svc-kv">
            <dt>Project id</dt>
            <dd><code>{p.id}</code></dd>
            <dt>Folder here</dt>
            <dd><code>{p.rootHint ?? 'none on this machine'}</code></dd>
            <dt>Git remote</dt>
            <dd>{p.gitRemote ? <code>{p.gitRemote}</code> : 'none'}</dd>
            <dt>Memories</dt>
            <dd>{d.memories}</dd>
          </dl>
          <Field label="Purpose">
            <textarea rows={3} value={purpose ?? p.purpose} onChange={(e) => setPurpose(e.target.value)} />
          </Field>
          {purpose !== null && purpose !== p.purpose && (
            <button
              className="subtle-button svc-inline"
              type="button"
              onClick={() =>
                void command('service-project-update', { projectId: p.id, purpose })
                  .then(() => { setPurpose(null); r.refresh(); })
                  .catch((e: Error) => setMsg({ kind: 'error', text: e.message }))
              }
            >
              Save purpose
            </button>
          )}
        </Panel>
        <Panel title="Agents" sub="MCP sessions this brain has seen for the project.">
          {d.sessions.length === 0 ? (
            <p className="rm-muted">No agent has connected yet.</p>
          ) : (
            <table className="svc-table">
              <thead>
                <tr><th>Client</th><th>Profile</th><th>Via</th><th>Calls</th><th>Last seen</th></tr>
              </thead>
              <tbody>
                {d.sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{s.client ?? 'unknown'}</td>
                    <td>{s.profile_slug ?? '-'}</td>
                    <td>{s.via}</td>
                    <td>{s.calls}</td>
                    <td>{s.ended_at ? `ended ${ago(s.ended_at)}` : ago(s.last_seen_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel
        title="Agent profiles"
        sub="Role, principles and working preferences. get_context returns them and SOUL.md is generated from them."
        actions={
          <button className="subtle-button" type="button" onClick={() => setEditing({ id: '', projectId: p.id, ...d.defaultProfile, slug: 'reviewer', name: 'Reviewer', role: `You review changes to ${p.name} for correctness and risk before they merge.` })}>
            <Icon name="plus" /> Add profile
          </button>
        }
      >
        <div className="svc-cards">
          {d.profiles.map((f) => (
            <div key={f.id} className="svc-card">
              <div className="svc-card-top">
                <strong>{f.name}</strong>
                <code>{f.slug}</code>
              </div>
              <p>{f.role}</p>
              <ul className="svc-bullets">
                {f.preferences.slice(0, 4).map((x) => <li key={x}>{x}</li>)}
              </ul>
              <button className="subtle-button svc-inline" type="button" onClick={() => setEditing(f)}>
                <Icon name="edit" /> Edit
              </button>
            </div>
          ))}
        </div>
        {editing && (
          <div className="svc-editbox">
            <div className="svc-grid2">
              <Field label="Name"><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              <Field label="Profile id"><input value={editing.slug} disabled={!!editing.id} onChange={(e) => setEditing({ ...editing, slug: e.target.value })} /></Field>
            </div>
            <Field label="Role"><textarea rows={2} value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} /></Field>
            <Field label="Principles" hint="One per line."><textarea rows={3} value={editing.principles.join('\n')} onChange={(e) => setEditing({ ...editing, principles: e.target.value.split('\n') })} /></Field>
            <Field label="Working preferences" hint="One per line."><textarea rows={3} value={editing.preferences.join('\n')} onChange={(e) => setEditing({ ...editing, preferences: e.target.value.split('\n') })} /></Field>
            <div className="svc-row">
              <button className="primary-button" type="button" onClick={() => void saveProfile()}>Save profile</button>
              <button className="subtle-button" type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Recent memories" sub="Newest first, including what agents reported." actions={<Link className="subtle-button" to="/memories">Open memory index</Link>}>
        <ul className="svc-memlist">
          {d.recent.map((m) => (
            <li key={m.id}>
              <span className="svc-pill">{m.reportKind ?? m.type}</span>
              <span>{m.content}</span>
              <em>{m.client ? `${m.client} · ` : ''}{ago(m.createdAt)}</em>
            </li>
          ))}
          {d.recent.length === 0 && <li className="rm-muted">Nothing stored yet.</li>}
        </ul>
      </Panel>
    </section>
  );
}
