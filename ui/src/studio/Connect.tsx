import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import Icon from './Icon';
import { command, useStudio } from './api';
import { CodeBlock, Field, Heading, NeedsService, Notice, Panel } from './ServiceBits';
import { ago, type ClientSnippet, type ConnectInfo, type ProjectInfo, type TokenInfo } from './service-api';

/**
 * CONNECT AN AGENT: settings for Claude Code, Codex, OpenCode, Cursor or any
 * MCP client, on this machine (stdio bridge, no secret) or another machine
 * (HTTP with a connection token you create and can revoke).
 */
export default function Connect() {
  return (
    <NeedsService>
      <ConnectPage />
    </NeedsService>
  );
}

function ConnectPage() {
  const [params, setParams] = useSearchParams();
  const projects = useStudio<{ projects: ProjectInfo[] }>('/api/service/projects');
  const list = projects.data?.projects ?? [];
  const projectId = params.get('project') ?? list[0]?.id ?? '';
  const project = list.find((p) => p.id === projectId) ?? null;
  const profile = params.get('profile') ?? project?.profiles?.[0]?.slug ?? '';
  const [where, setWhere] = useState<'here' | 'remote'>(params.get('where') === 'remote' ? 'remote' : 'here');
  const [pin, setPin] = useState(false);
  const info = useStudio<ConnectInfo>(`/api/service/connect?project=${encodeURIComponent(projectId)}&profile=${encodeURIComponent(profile)}&pin=${pin ? 1 : 0}`);
  const tokens = useStudio<{ tokens: TokenInfo[] }>('/api/service/tokens');
  const [client, setClient] = useState('claude-code');
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<{ token: string; remote: ClientSnippet[] | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setCreated(null), [projectId, profile]);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    if (k === 'project') next.delete('profile');
    setParams(next, { replace: true });
  };

  const snippets = where === 'here' ? info.data?.local ?? [] : created?.remote ?? info.data?.remote ?? [];
  const shown = snippets.find((s) => s.client === client) ?? snippets[0];

  const createToken = async () => {
    setError(null);
    try {
      const r = await command<{ token: string; remote: ClientSnippet[] | null }>('service-token-create', { label: label || `${project?.name ?? 'agent'} on another machine`, projectId, profile });
      setCreated(r);
      setLabel('');
      tokens.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="studio-view svc-page" aria-labelledby="connect-heading">
      <Heading overline="CONNECT AN AGENT" title="Give an agent this brain" />
      {projects.data && list.length === 0 && (
        <Notice kind="info">
          No projects yet. <Link to="/projects/new">Onboard one first</Link>; agents can also connect without a project and pick one later with <code>select_project</code>.
        </Notice>
      )}

      <Panel title="1. Project and profile" sub="Connecting gives the agent memory access only. Access to the code itself is separate (a checkout on that machine).">
        <div className="svc-grid3">
          <Field label="Project">
            <select value={projectId} onChange={(e) => set('project', e.target.value)}>
              {list.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
              ))}
            </select>
          </Field>
          <Field label="Agent profile">
            <select value={profile} onChange={(e) => set('profile', e.target.value)}>
              {(project?.profiles ?? []).map((f) => (
                <option key={f.slug} value={f.slug}>{f.name} ({f.slug})</option>
              ))}
            </select>
          </Field>
          <Field label="Where does the agent run?">
            <div className="segmented" role="radiogroup">
              <button type="button" role="radio" aria-checked={where === 'here'} className={where === 'here' ? 'selected' : ''} onClick={() => setWhere('here')}>This machine</button>
              <button type="button" role="radio" aria-checked={where === 'remote'} className={where === 'remote' ? 'selected' : ''} onClick={() => setWhere('remote')}>Another machine</button>
            </div>
          </Field>
        </div>
      </Panel>

      {where === 'remote' && (
        <Panel title="2. Allow the connection" sub="Other machines reach only the MCP endpoint, never this app, and only with a token you create here.">
          {info.data && !info.data.remoteEnabled && (
            <Notice kind="warn">
              Remote access is off. Turn it on in <Link to="/settings#remote">Settings › Remote access</Link>, then come back.
            </Notice>
          )}
          {info.data?.remoteEnabled && info.data.remoteError && <Notice kind="error">The remote listener is not running: {info.data.remoteError}</Notice>}
          {info.data?.remoteEnabled && info.data.remoteListening && (
            <Notice kind="info">
              Agents will connect to <code>{info.data.remoteBase}</code>. {info.data.remoteBase?.startsWith('http:') && 'That is plain HTTP: use it over a VPN (Tailscale, WireGuard) or an SSH tunnel, or add a TLS certificate in Settings.'}
            </Notice>
          )}
          <div className="svc-row">
            <Field label="Label" hint="So you know which token to revoke later.">
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="laptop, CI runner, teammate…" />
            </Field>
            <button className="primary-button" type="button" disabled={!projectId} onClick={() => void createToken()}>
              <Icon name="fingerprint" /> Create connection token
            </button>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {created && (
            <div className="svc-token">
              <Notice kind="ok">Copy this token now. It is shown once and only its hash is kept. It works for {project?.name} only.</Notice>
              <CodeBlock label="On the other machine" code={`export REALMEMORY_TOKEN=${created.token}`} />
            </div>
          )}
        </Panel>
      )}

      <Panel
        title={where === 'here' ? '2. Add RealMemory to your agent' : '3. Add RealMemory to the agent there'}
        sub={
          where === 'here'
            ? 'The agent starts RealMemory\'s small stdio bridge. No secret goes into its config, the bridge starts the service if it is stopped, and it picks the project from the folder the agent runs in.'
            : 'MCP over HTTP straight to this brain. Nothing needs installing on the other machine; the token comes from REALMEMORY_TOKEN.'
        }
        actions={
          where === 'here' ? (
            <label className="svc-pref">
              <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} /> Pin to this project
            </label>
          ) : undefined
        }
      >
        <div className="svc-tabs" role="tablist">
          {snippets.map((s) => (
            <button key={s.client} type="button" role="tab" aria-selected={shown?.client === s.client} className={shown?.client === s.client ? 'selected' : ''} onClick={() => setClient(s.client)}>
              {s.label}
            </button>
          ))}
        </div>
        {where === 'remote' && !info.data?.remote && !created?.remote && <p className="rm-muted">Turn on remote access and create a token to see these settings.</p>}
        {shown && (
          <>
            <CodeBlock label={shown.where} code={shown.code} />
            <p className="svc-hint">{shown.instructions}</p>
          </>
        )}
      </Panel>

      <Panel title={where === 'here' ? '3. Check it' : '4. Check it'} sub="What a connected agent should do on its own, from AGENTS.md and the server's instructions.">
        <ol className="svc-bullets svc-numbered">
          <li>Start the agent in the project folder and give it a task. Its first call should be <code>get_context</code>.</li>
          <li>It calls <code>recall</code> when it needs something specific and <code>report</code> when it learns something.</li>
          <li>Its session shows up under the project's Agents, and its reports under Recent memories.</li>
        </ol>
        {project && <Link className="subtle-button svc-inline" to={`/projects/${project.id}`}>Open {project.name}</Link>}
      </Panel>

      <Panel title="Connection tokens" sub="Revoking a token cuts off its open sessions on their next request.">
        {(tokens.data?.tokens ?? []).length === 0 ? (
          <p className="rm-muted">No tokens yet.</p>
        ) : (
          <table className="svc-table">
            <thead>
              <tr><th>Label</th><th>Project</th><th>Profile</th><th>Created</th><th>Last used</th><th /></tr>
            </thead>
            <tbody>
              {tokens.data!.tokens.map((t) => (
                <tr key={t.id} className={t.revokedAt ? 'svc-dim' : ''}>
                  <td>{t.label}</td>
                  <td><code>{t.projectId ?? 'any'}</code></td>
                  <td>{t.profileSlug ?? '-'}</td>
                  <td>{ago(t.createdAt)}</td>
                  <td>{t.revokedAt ? `revoked ${ago(t.revokedAt)}` : ago(t.lastUsedAt)}</td>
                  <td>
                    {!t.revokedAt && (
                      <button className="subtle-button" type="button" onClick={() => void command('service-token-revoke', { id: t.id }).then(() => tokens.refresh())}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </section>
  );
}
