import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import Section from '@/components/stage/Section';
import { Spikes, type SpikeRow } from '@/components/viz/Spikes';
import { clientName } from '@/lib/activity';
import Icon from './Icon';
import { command, useStudio } from './api';
import { Badge, Button, ButtonLink, Choices, CodeBlock, Details, Field, Notice } from './kit';
import { NeedsService } from './NeedsService';
import { useAction } from './use-action';
import { useService } from './service-context';
import type { AgentSessionRow, ClientSnippet, ConnectInfo, ProjectInfo } from './service-api';
import { ago } from './service-api';
import { useNow } from '@/lib/use-now';

type AgentId = 'claude-code' | 'codex' | 'opencode' | 'cursor' | 'other';
type Where = 'here' | 'remote';
type StepKey = 'agent' | 'where' | 'project' | 'access' | 'setup' | 'check';

const AGENTS: Array<{ value: AgentId; title: string; short: string; mark: string; description: string; check?: string }> = [
  { value: 'claude-code', title: 'Claude Code', short: 'Claude Code', mark: 'CC', description: "Anthropic's coding agent for the terminal.", check: 'claude mcp list' },
  { value: 'codex', title: 'Codex', short: 'Codex', mark: 'Cx', description: "OpenAI's coding agent CLI.", check: 'codex mcp list' },
  { value: 'opencode', title: 'OpenCode', short: 'OpenCode', mark: 'OC', description: 'Open-source agent for the terminal.', check: 'opencode mcp list' },
  { value: 'cursor', title: 'Cursor', short: 'Cursor', mark: 'Cu', description: 'AI code editor. Uses its MCP settings.' },
  { value: 'other', title: 'Another MCP client', short: 'your MCP client', mark: 'MCP', description: 'Anything that speaks the Model Context Protocol.' },
];

const STEP_TITLE: Record<StepKey, string> = {
  agent: 'Choose your agent',
  where: 'Where does it run?',
  project: 'Pick the project',
  access: 'Allow the other computer',
  setup: 'Add RealMemory to the agent',
  check: 'Confirm it works',
};

const AGENT_KEY = 'rm.connect.agent';

/**
 * CONNECT AN AGENT: a short guided setup. Choose the agent, where it runs and
 * the project; follow the instructions for that combination; then watch the
 * service for the agent's session and its first memory call.
 */
export default function Connect() {
  return (
    <NeedsService title="Connect an agent" piece="plug">
      <ConnectFlow />
    </NeedsService>
  );
}

function ConnectFlow() {
  const [params, setParams] = useSearchParams();
  const { host, status, error } = useService();
  const brain = status?.brain.brainName ?? 'this brain';
  const projects = useStudio<{ projects: ProjectInfo[] }>('/api/service/projects');
  const list = useMemo(() => projects.data?.projects ?? [], [projects.data]);

  const [agent, setAgent] = useState<AgentId>(() => (localStorage.getItem(AGENT_KEY) as AgentId | null) ?? 'claude-code');
  const [where, setWhere] = useState<Where>(params.get('where') === 'remote' ? 'remote' : 'here');
  const [projectId, setProjectId] = useState<string>(params.get('project') ?? '');
  const [noProject, setNoProject] = useState(false);
  const [profile, setProfile] = useState<string>(params.get('profile') ?? '');
  const [pin, setPin] = useState(false);
  const [tokenState, setTokenState] = useState<{ key: string; token: string; remote: ClientSnippet[] | null } | null>(null);
  const [step, setStep] = useState<StepKey>('agent');
  const [startedAt, setStartedAt] = useState(() => Date.now());
  /** What the last step sees of the agent. */
  const [heard, setHeard] = useState(false);

  // Default project: the one in the address, else the most recently active.
  const recentId = useMemo(() => [...list].sort((a, b) => String(b.lastActivity ?? b.updatedAt).localeCompare(String(a.lastActivity ?? a.updatedAt)))[0]?.id ?? '', [list]);
  const effectiveId = projectId || (noProject ? '' : recentId);
  const project = list.find((p) => p.id === effectiveId) ?? null;
  const profiles = project?.profiles ?? [];
  const profileSlug = profiles.find((f) => f.slug === profile)?.slug ?? profiles[0]?.slug ?? '';
  const profileName = profiles.find((f) => f.slug === profileSlug)?.name;

  // A token belongs to the project, role and place it was made for.
  const tokenKey = `${project?.id ?? ''}|${profileSlug}|${where}`;
  const token = tokenState?.key === tokenKey ? tokenState : null;
  const setToken = (t: { token: string; remote: ClientSnippet[] | null }) => setTokenState({ ...t, key: tokenKey });
  useEffect(() => {
    localStorage.setItem(AGENT_KEY, agent);
  }, [agent]);
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (effectiveId) next.set('project', effectiveId);
    else next.delete('project');
    if (where === 'remote') next.set('where', 'remote');
    else next.delete('where');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [effectiveId, where]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps: StepKey[] = useMemo(() => ['agent', 'where', 'project', ...(where === 'remote' ? (['access'] as StepKey[]) : []), 'setup', 'check'], [where]);
  const currentIdx = steps.indexOf(step);
  const go = (k: StepKey) => {
    setStep(k);
    // Move focus to the new step's heading so keyboard and screen-reader users follow along.
    requestAnimationFrame(() => {
      document.getElementById(`step-${k}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      document.getElementById(`step-${k}-title`)?.focus({ preventScroll: true });
    });
  };
  const next = () => go(steps[Math.min(steps.length - 1, currentIdx + 1)]);
  const a = AGENTS.find((x) => x.value === agent)!;
  const machine = where === 'here' ? host : 'the other computer';

  const summary: Record<StepKey, ReactNode> = {
    agent: a.title,
    where: where === 'here' ? `This computer (${host})` : 'Another computer, over the network',
    project: noProject ? 'No project yet: the agent picks one later' : project ? `${project.name}${profileName ? ` · ${profileName}` : ''}` : '',
    access: token ? 'Remote access on, token created' : '',
    setup: 'Settings added',
    check: '',
  };

  const heardNow = step === 'check' && heard;
  const others = error ? 0 : status?.openSessions ?? 0;
  const reach = heardNow ? 1 : (currentIdx / (steps.length - 1)) * 0.72;
  const plug = useMemo(() => ({ reach, live: heardNow, others }), [reach, heardNow, others]);

  const reset = () => {
    setTokenState(null);
    setStartedAt((t) => t + 1); // remounts the check with a fresh start time
    setHeard(false);
    go('agent');
  };

  return (
    <>
      <PageHero
        title="Connect an agent"
        note={error ? 'The service is not responding, so nothing can connect.' : connectedNow(status?.openSessions, brain)}
        piece="plug"
        data={plug}
        label={heardNow ? `${a.title} is plugged into ${brain}.` : `A plug on its way into ${brain}: step ${currentIdx + 1} of ${steps.length}.`}
      />
      <div className="pg">
        <div className="ui-page">
      <ol className="ui-steps">
        {steps.map((k, i) => {
          const state = i < currentIdx ? 'done' : i === currentIdx ? 'current' : 'upcoming';
          return (
            <li key={k} id={`step-${k}`} className={`ui-step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <div className="ui-step-head">
                <span className="ui-step-num" aria-hidden="true">{state === 'done' ? <Icon name="check" /> : i + 1}</span>
                <div>
                  <h2 id={`step-${k}-title`} tabIndex={-1}>
                    <span className="sr-only">Step {i + 1} of {steps.length}{state === 'done' ? ', done' : ''}: </span>
                    {STEP_TITLE[k]}
                  </h2>
                  {state === 'done' && summary[k] && <p className="ui-step-summary">{summary[k]}</p>}
                </div>
                {state === 'done' && k !== 'check' && (
                  <Button variant="ghost" size="sm" onClick={() => go(k)} aria-label={`Change: ${STEP_TITLE[k]}`}>
                    Change
                  </Button>
                )}
              </div>
              {state === 'current' && (
                <div className="ui-step-body">
                  {k === 'agent' && (
                    <>
                      <Choices legend="Agent" name="agent" value={agent} onChange={setAgent} options={AGENTS.map((x) => ({ value: x.value, title: x.title, description: x.description, mark: x.mark }))} />
                      <div className="ui-step-foot">
                        <Button variant="primary" onClick={next} iconEnd="chevron">Continue</Button>
                      </div>
                    </>
                  )}

                  {k === 'where' && (
                    <>
                      <Choices
                        legend="Where the agent runs"
                        name="where"
                        columns={2}
                        value={where}
                        onChange={setWhere}
                        options={[
                          { value: 'here', title: 'This computer', mark: <Icon name="laptop" />, description: <><strong className="ui-host">{host}</strong>, where RealMemory runs. Nothing to share, no token.</> },
                          { value: 'remote', title: 'Another computer', mark: <Icon name="server" />, description: <>A laptop, server or CI runner that can reach {host} over your network. Uses a token you can revoke.</> },
                        ]}
                      />
                      <div className="ui-step-foot">
                        <Button variant="primary" onClick={next} iconEnd="chevron">Continue</Button>
                      </div>
                    </>
                  )}

                  {k === 'project' && (
                    <ProjectStep
                      list={list}
                      loading={!projects.data}
                      project={project}
                      setProjectId={(id) => {
                        setNoProject(false);
                        setProjectId(id);
                        setProfile('');
                      }}
                      profileSlug={profileSlug}
                      setProfile={setProfile}
                      where={where}
                      host={host}
                      pin={pin}
                      setPin={setPin}
                      onContinue={next}
                      onSkip={() => {
                        setNoProject(true);
                        setProjectId('');
                        next();
                      }}
                    />
                  )}

                  {k === 'access' && <AccessStep agent={a} project={project} profile={profileSlug} host={host} token={token} setToken={setToken} onContinue={next} />}

                  {k === 'setup' && <SetupStep agent={a} where={where} machine={machine} host={host} projectId={project?.id ?? ''} profile={profileSlug} pin={pin} token={token} onContinue={next} />}

                  {k === 'check' && <CheckStep key={startedAt} agent={a} where={where} machine={machine} project={project} pageStart={startedAt} brain={brain} onReset={reset} onHeard={setHeard} />}
                </div>
              )}
            </li>
          );
        })}
      </ol>
        </div>
        <SessionHistory />
      </div>
    </>
  );
}

function connectedNow(n: number | undefined, brain: string): string | undefined {
  if (n === undefined) return undefined;
  if (n === 0) return `No agent is connected to ${brain} right now.`;
  return `${n} ${n === 1 ? 'agent is' : 'agents are'} connected to ${brain} right now.`;
}

/** As many sessions as the service lists. */
const LISTED = 50;

/** Which agents used this brain, and when each of their sessions began. */
function SessionHistory() {
  const { data } = useStudio<{ sessions: AgentSessionRow[] }>('/api/service/sessions', { pollMs: 15000 });
  const rows = useMemo<SpikeRow[]>(() => {
    const by = new Map<string, number[]>();
    for (const s of data?.sessions ?? []) {
      const name = nameOf(s.client);
      by.set(name, [...(by.get(name) ?? []), Date.parse(s.started_at)]);
    }
    return [...by].map(([label, times]) => ({ key: label, label, times })).sort((a, b) => b.times.length - a.times.length);
  }, [data]);
  const now = useNow(60_000);
  if (!data || rows.length === 0) return null;
  const n = data.sessions.length;
  const from = Math.min(...rows.flatMap((r) => r.times));
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return (
    <Section title="Agents on this brain" note={n >= LISTED ? `The last ${LISTED} sessions. Each line is one that started.` : 'Each line is a session that started.'}>
      <Spikes rows={rows} from={from} to={Math.max(now, from + 1)} fromText={day(from)} describe={(row, at) => `${row.label}, ${new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`} />
    </Section>
  );
}

function nameOf(client: string | null): string {
  if (!client) return 'Unnamed client';
  const name = clientName(client);
  return AGENTS.find((a) => a.value === name)?.title ?? name;
}

function ProjectStep({ list, loading, project, setProjectId, profileSlug, setProfile, where, host, pin, setPin, onContinue, onSkip }: {
  list: ProjectInfo[];
  loading: boolean;
  project: ProjectInfo | null;
  setProjectId: (id: string) => void;
  profileSlug: string;
  setProfile: (s: string) => void;
  where: Where;
  host: string;
  pin: boolean;
  setPin: (v: boolean) => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  if (loading) return <p className="ui-muted">Loading projects…</p>;
  if (list.length === 0) {
    return (
      <>
        <Notice title="No projects yet">
          Add the project first so the agent starts with its summary, conventions and role.{where === 'here' ? ' You can also connect now and let the agent pick a project later.' : ' Agents on other computers need a project.'}
        </Notice>
        <div className="ui-step-foot">
          <ButtonLink to="/projects/new" variant="primary" icon="plus">Add a project</ButtonLink>
          {where === 'here' && <Button variant="ghost" onClick={onSkip}>Continue without a project</Button>}
        </div>
      </>
    );
  }
  const profiles = project?.profiles ?? [];
  return (
    <>
      <Field label="Project" hint={project?.rootHint ? <>Folder on {host}: <code>{project.rootHint}</code></> : project ? 'No folder on this computer yet.' : undefined}>
        <select className="ui-input" value={project?.id ?? ''} onChange={(e) => setProjectId(e.target.value)}>
          {list.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </Field>
      {profiles.length > 1 ? (
        <Field label="Agent role" hint="The role, principles and preferences the agent receives.">
          <select className="ui-input" value={profileSlug} onChange={(e) => setProfile(e.target.value)}>
            {profiles.map((f) => (
              <option key={f.slug} value={f.slug}>{f.name}</option>
            ))}
          </select>
        </Field>
      ) : profiles[0] ? (
        <p className="ui-hint">The agent works as <strong>{profiles[0].name}</strong>. Add roles on the project page.</p>
      ) : null}
      {where === 'here' && (
        <Details summary="More options" plain>
          <label className="ui-check">
            <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
            <div>
              <strong>Always use this project</strong>
              <span>By default the agent works out the project from the folder it starts in. Turn this on if it starts somewhere else.</span>
            </div>
          </label>
        </Details>
      )}
      <div className="ui-step-foot">
        <Button variant="primary" onClick={onContinue} iconEnd="chevron" disabled={!project}>Continue</Button>
      </div>
    </>
  );
}

function AccessStep({ agent, project, profile, host, token, setToken, onContinue }: {
  agent: (typeof AGENTS)[number];
  project: ProjectInfo | null;
  profile: string;
  host: string;
  token: { token: string; remote: ClientSnippet[] | null } | null;
  setToken: (t: { token: string; remote: ClientSnippet[] | null }) => void;
  onContinue: () => void;
}) {
  const info = useStudio<ConnectInfo>(`/api/service/connect?project=${encodeURIComponent(project?.id ?? '')}&profile=${encodeURIComponent(profile)}`);
  const enable = useAction();
  const create = useAction();
  const [label, setLabel] = useState(`${agent.title} on another computer`);
  const d = info.data;

  if (!project) return <Notice tone="warn" title="Pick a project first">Agents on other computers connect to one project. Go back one step and choose it.</Notice>;
  if (!d) return <p className="ui-muted">Checking remote access…</p>;

  return (
    <>
      {!d.remoteEnabled ? (
        <div className="ui-stack-sm">
          <p>
            Remote access is off. Turning it on lets other computers reach this brain's memory endpoint on {host}. They only get the agent endpoint, never this app, and only with a token you create.
          </p>
          <div className="ui-step-foot">
            <Button
              variant="primary"
              icon="globe"
              busy={enable.busy}
              onClick={() => void enable.run(() => command('service-settings', { patch: { remote: { enabled: true } } }), { success: 'Remote access is on.' }).then(() => info.refresh())}
            >
              Turn on remote access
            </Button>
            <Link className="ui-link ui-small" to="/settings#remote">Listen address and TLS in Settings</Link>
          </div>
          {enable.state === 'error' && <Notice tone="error" title="Couldn't turn on remote access">{enable.message}</Notice>}
        </div>
      ) : d.remoteError ? (
        <Notice tone="error" title="Remote access is on, but not listening" action={<ButtonLink to="/settings#remote" size="sm">Open remote settings</ButtonLink>}>
          {d.remoteError}
        </Notice>
      ) : (
        <>
          <Notice tone="ok" title="Remote access is on">
            Other computers connect to <code>{d.remoteBase}</code>.
          </Notice>
          {d.remoteBase?.startsWith('http:') && (
            <Notice tone="warn" title="This connection is not encrypted">
              Use it over a private network such as Tailscale or WireGuard, or an SSH tunnel. To encrypt it, add a TLS certificate in <Link className="ui-link" to="/settings#remote">Settings</Link>.
            </Notice>
          )}
          {!token ? (
            <div className="ui-input-row">
              <Field label="Token name" hint="So you can recognize and revoke it later in Settings.">
                <input className="ui-input" value={label} onChange={(e) => setLabel(e.target.value)} />
              </Field>
              <Button
                variant="primary"
                icon="key"
                busy={create.busy}
                onClick={() =>
                  void create
                    .run(() => command<{ token: string; remote: ClientSnippet[] | null }>('service-token-create', { label: label || `${agent.title} on another computer`, projectId: project.id, profile }), { success: 'Token created.' })
                    .then((r) => r && setToken(r))
                }
              >
                Create token
              </Button>
            </div>
          ) : (
            <div className="ui-stack-sm">
              <Notice tone="ok" title="Token created. Copy it now.">
                It is shown only once and works for {project.name} only. On the other computer, add this line to the shell profile the agent starts from.
              </Notice>
              <CodeBlock machine="Other computer" label="~/.bashrc, ~/.zshrc or similar" code={`export REALMEMORY_TOKEN=${token.token}`} copyLabel="Copy token" />
            </div>
          )}
          {create.state === 'error' && <Notice tone="error" title="Couldn't create the token">{create.message}</Notice>}
          <div className="ui-step-foot">
            <Button variant="primary" iconEnd="chevron" onClick={onContinue} disabled={!token}>Continue</Button>
          </div>
        </>
      )}
    </>
  );
}

const PLACE: Record<AgentId, (m: string, pin: boolean, remote: boolean) => ReactNode> = {
  'claude-code': (m, pin, remote) => (remote || pin ? <>In a terminal on {m}, open the project folder and run:</> : <>Run this once in a terminal on {m}. It works in every project you add.</>),
  codex: (m) => <>Add this to <code>~/.codex/config.toml</code> on {m}:</>,
  opencode: (m) => <>Add this to <code>opencode.json</code> in the project, or to <code>~/.config/opencode/opencode.json</code>, on {m}:</>,
  cursor: (m) => <>Add this to <code>~/.cursor/mcp.json</code> on {m}, or to <code>.cursor/mcp.json</code> in the project:</>,
  other: (m) => <>Add this server to the client's MCP settings on {m}:</>,
};
const RESTART: Record<AgentId, string> = {
  'claude-code': 'Start Claude Code in the project folder. If it was already open, restart it so it loads RealMemory.',
  codex: 'Start Codex in the project folder. Restart it if it was already running.',
  opencode: 'Start OpenCode in the project folder. Restart it if it was already running.',
  cursor: 'Reload Cursor and open the project. RealMemory appears under Settings, MCP.',
  other: 'Restart the client so it loads the new server.',
};

function SetupStep({ agent, where, machine, host, projectId, profile, pin, token, onContinue }: {
  agent: (typeof AGENTS)[number];
  where: Where;
  machine: string;
  host: string;
  projectId: string;
  profile: string;
  pin: boolean;
  token: { token: string; remote: ClientSnippet[] | null } | null;
  onContinue: () => void;
}) {
  const info = useStudio<ConnectInfo>(`/api/service/connect?project=${encodeURIComponent(projectId)}&profile=${encodeURIComponent(profile)}&pin=${pin ? 1 : 0}`);
  const list = where === 'here' ? info.data?.local : token?.remote ?? info.data?.remote;
  const snippet = list?.find((s) => s.client === agent.value);
  const remote = where === 'remote';
  if (info.error) return <Notice tone="error" title="Couldn't load the settings">{info.error}</Notice>;
  if (!info.data) return <p className="ui-muted">Preparing the settings…</p>;
  if (!snippet) return <Notice tone="warn" title="No settings for this combination yet">Turn on remote access and create a token in the previous step.</Notice>;
  const machineLabel = remote ? 'Other computer' : host;
  return (
    <>
      <ol className="ui-instructions">
        {remote && (
          <li>
            <div>Make sure <code>REALMEMORY_TOKEN</code> from the previous step is set in the terminal the agent starts from.</div>
          </li>
        )}
        <li>
          <div>
            <span>{PLACE[agent.value](machine, pin, remote)}</span>
            <CodeBlock code={snippet.code} machine={machineLabel} label={snippet.where} />
          </div>
        </li>
        <li>
          <div>{RESTART[agent.value]}</div>
        </li>
      </ol>
      <Details summary="How this works" icon="info" plain>
        <p className="ui-hint">
          {remote
            ? `${agent.title} talks to RealMemory on ${host} over the network (MCP over HTTP). Nothing is installed on the other computer, and the token is read from REALMEMORY_TOKEN so it never sits in a file you might commit.`
            : `${agent.title} launches RealMemory's small bridge (realmemory mcp). It needs no secret in the agent's settings, starts the service if it is stopped, and works out the project from the folder the agent starts in.`}
        </p>
        <p className="ui-hint">{snippet.instructions.replace(/`/g, '')}</p>
      </Details>
      <div className="ui-step-foot">
        <Button variant="primary" iconEnd="chevron" onClick={onContinue}>I've added it</Button>
      </div>
    </>
  );
}

function pickSession(rows: AgentSessionRow[], since: number, where: Where, projectId: string | null): AgentSessionRow | null {
  const via = where === 'here' ? 'local' : 'remote';
  const hits = rows.filter((s) => s.via === via && new Date(s.started_at).getTime() >= since && (!projectId || s.project_id === projectId || s.project_id === null));
  return hits.find((s) => s.calls > 0 && s.project_id === projectId) ?? hits.find((s) => s.calls > 0) ?? hits[0] ?? null;
}

function CheckStep({ agent, where, machine, project, pageStart, brain, onReset, onHeard }: { agent: (typeof AGENTS)[number]; where: Where; machine: string; project: ProjectInfo | null; pageStart: number; brain: string; onReset: () => void; onHeard: (yes: boolean) => void }) {
  // Sessions that started shortly before this page opened still count: the agent may already be running.
  const [since] = useState(() => Math.min(pageStart, Date.now()) - 120_000);
  const sessions = useStudio<{ sessions: AgentSessionRow[] }>('/api/service/sessions', { pollMs: 2000 });
  const { status } = useService();
  const [waited, setWaited] = useState(0);
  const [skipped, setSkipped] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => setWaited((w) => w + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = sessions.data ? pickSession(sessions.data.sessions, since, where, project?.id ?? null) : null;
  const connected = !!s;
  const used = !!s && s.calls > 0;
  const who = s?.client ? nameOf(s.client) : null;
  useEffect(() => onHeard(used || connected), [onHeard, used, connected]);
  const slow = !connected && waited > 90;

  if (used) {
    return (
      <div className="ui-finish" role="status">
        <Icon name="check" />
        <div>
          <h3>{agent.title} is using {brain}</h3>
          <p>
            {who ?? 'The agent'} connected and called <code>{s!.last_tool ?? 'a memory tool'}</code> {ago(s!.first_call_at ?? s!.last_seen_at)}. From now on it reads context when a task starts and reports what it learns{project ? ` to ${project.name}` : ''}.
          </p>
          <div className="ui-row">
            {project ? <ButtonLink to={`/projects/${project.id}`} variant="primary">Open {project.name}</ButtonLink> : <ButtonLink to="/" variant="primary">Go to overview</ButtonLink>}
            <Button variant="secondary" onClick={onReset}>Connect another agent</Button>
          </div>
        </div>
      </div>
    );
  }

  if (skipped) {
    return (
      <>
        <Notice title="Not confirmed yet">
          RealMemory hasn't seen {agent.short} yet, so this setup isn't verified. When it connects, it appears under Agents on the project page.
        </Notice>
        <div className="ui-step-foot">
          {project && <ButtonLink to={`/projects/${project.id}`} variant="primary">Open {project.name}</ButtonLink>}
          <Button variant="ghost" onClick={() => setSkipped(false)}>Keep checking</Button>
        </div>
      </>
    );
  }

  return (
    <>
      <p>
        Start {agent.short} on {machine}
        {project?.rootHint && where === 'here' ? <> in <code>{project.rootHint}</code></> : project ? ` in ${project.name}` : ''} and give it any task. RealMemory watches for it here.
      </p>
      <ul className="ui-evidence" aria-live="polite">
        <li className={connected ? 'ok' : 'pending'}>
          <span className="ui-ev-icon">{connected ? <Icon name="check" /> : <span className="ui-spinner" aria-hidden="true" />}</span>
          <div>
            <strong>{connected ? `${who ?? 'An MCP client'} connected` : `Waiting for ${agent.short} to connect`}</strong>
            <span>
              {connected
                ? `Session opened ${ago(s!.started_at)} through ${where === 'here' ? 'the local bridge' : 'remote access'}${s!.client ? '' : '. The client did not report its name, so check it is the agent you just set up'}.`
                : 'A session appears here as soon as the agent starts with the new settings.'}
            </span>
          </div>
        </li>
        <li className={connected ? 'pending' : 'idle'}>
          <span className="ui-ev-icon">{connected ? <span className="ui-spinner" aria-hidden="true" /> : <Icon name="memory" />}</span>
          <div>
            <strong>It reads memory</strong>
            <span>{connected ? 'Connected, waiting for its first memory call. Ask it something about the project; it should call get_context first.' : 'Confirmed when the agent makes its first memory call.'}</span>
          </div>
        </li>
      </ul>
      {connected && s!.project_id === null && project && (
        <Notice tone="warn" title="Connected without a project">
          It didn't start in {project.name}'s folder, so it will ask to choose a project. Start it in the project folder, or go back and turn on Always use this project.
        </Notice>
      )}
      {sessions.error && <Notice tone="error" title="Can't check right now">The service didn't answer ({sessions.error}). {status ? '' : 'It may be stopped: see Settings.'}</Notice>}
      {slow && (
        <Notice tone="warn" title={`No connection from ${agent.short} yet`}>
          <ul className="ui-bullets">
            <li>Restart {agent.short} so it loads the new settings.</li>
            {agent.check && <li>On {machine}, <code>{agent.check}</code> should list realmemory.</li>}
            {where === 'remote' && <li>From the other computer, check it can reach the brain: <code>curl {status?.remote.base ?? 'http://host:9334'}/healthz</code></li>}
            <li>Still nothing? The service log is at <code>{status?.files.log ?? 'realmemory logs'}</code>, or run <code>realmemory logs</code> on {where === 'here' ? machine : 'the brain computer'}.</li>
          </ul>
        </Notice>
      )}
      <div className="ui-step-foot">
        <Button variant="ghost" onClick={() => setSkipped(true)}>Finish without confirming</Button>
        {connected && <Badge tone="ok">Connected</Badge>}
      </div>
    </>
  );
}
