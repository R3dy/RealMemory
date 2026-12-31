import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import { Axon } from '@/components/viz/Axon';
import { Count, Gauge } from '@/components/viz/Gauge';
import { Heartbeat, type Beat } from '@/components/viz/Heartbeat';
import Icon from './Icon';
import { command, getJSON, useStudio } from './api';
import {
  Badge,
  Button,
  Card,
  CodeBlock,
  ConfirmDialog,
  Details,
  Dot,
  Field,
  InlineStatus,
  KeyValues,
  Notice,
  Segmented,
  Skeleton,
  Switch,
} from './kit';
import { NeedsService } from './NeedsService';
import { useAction } from './use-action';
import { useService } from './service-context';
import type { PublicSettings, ServiceStatus, TokenInfo } from './service-api';
import { ago, uptime } from './service-api';
import { useNow } from '@/lib/use-now';

type Provider = PublicSettings['processing']['provider'];

const PROVIDER_LABEL: Record<Provider, string> = {
  none: 'None',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  'openai-compatible': 'OpenAI-compatible server (Ollama, LM Studio, vLLM)',
};

const MODEL_HINT: Record<Provider, string> = {
  none: '',
  anthropic: 'A small, fast model is enough, such as a current Haiku model id.',
  openai: 'A small model is enough.',
  openrouter: 'Any model id OpenRouter lists, such as anthropic/… or openai/…',
  'openai-compatible': 'The model name your server expects, such as llama3.1.',
};

const SECTIONS = [
  { id: 'service', label: 'Service', icon: 'power' },
  { id: 'brain', label: 'Brain', icon: 'brain' },
  { id: 'models', label: 'Models', icon: 'cpu' },
  { id: 'remote', label: 'Remote access', icon: 'globe' },
  { id: 'maintenance', label: 'Maintenance', icon: 'rotate' },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'info' },
];

/** SETTINGS: service health and control, automatic start, brain identity, models, remote access, maintenance, diagnostics. */
export default function Settings() {
  return (
    <NeedsService title="Settings" piece="gyro">
      <SettingsPage />
    </NeedsService>
  );
}

type Lifecycle = { kind: 'running' } | { kind: 'restarting'; oldPid: number; since: number } | { kind: 'back' } | { kind: 'restart-slow' } | { kind: 'stopped'; startCommand: string } | { kind: 'running-again' };

function SettingsPage() {
  const svc = useService();
  const st = svc.status;
  const { setPhase } = svc;
  const s = useStudio<{ settings: PublicSettings; restartRequired: string[] }>('/api/service/settings');
  const cur = s.data?.settings ?? null;
  const [life, setLife] = useState<Lifecycle>({ kind: 'running' });
  const [confirm, setConfirm] = useState<null | 'restart' | 'stop'>(null);
  const [stopping, setStopping] = useState(false);
  const [lifeError, setLifeError] = useState<string | null>(null);
  const { hash } = useLocation();
  const [active, setActive] = useState('service');

  useEffect(() => {
    if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }));
  }, [hash, cur]);

  // Highlight the section in view in the side nav: the last heading that has
  // scrolled past the top of the content area.
  useEffect(() => {
    const main = document.getElementById('main');
    const update = () => {
      let id = SECTIONS[0].id;
      for (const x of SECTIONS) {
        const el = document.getElementById(x.id);
        if (el && el.getBoundingClientRect().top < 160) id = x.id;
      }
      const atEnd = main && main.scrollHeight > main.clientHeight ? main.scrollTop + main.clientHeight >= main.scrollHeight - 4 : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      setActive(atEnd ? SECTIONS[SECTIONS.length - 1].id : id);
    };
    update();
    main?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      main?.removeEventListener('scroll', update);
      window.removeEventListener('scroll', update);
    };
  }, [cur, st]);

  // Restart: wait for a new process to answer, then reload (the page token changes with the process).
  useEffect(() => {
    if (life.kind !== 'restarting') return;
    const t = window.setInterval(() => {
      getJSON<{ pid: number }>('/api/service/ping')
        .then((r) => {
          if (r.pid !== life.oldPid) {
            setLife({ kind: 'back' });
            setPhase(null);
            window.setTimeout(() => window.location.reload(), 1200);
          }
        })
        .catch(() => undefined);
      if (Date.now() - life.since > 40_000) setLife({ kind: 'restart-slow' });
    }, 1000);
    return () => window.clearInterval(t);
  }, [life, setPhase]);

  // Stopped: notice when it runs again.
  useEffect(() => {
    if (life.kind !== 'stopped' && life.kind !== 'restart-slow') return;
    const t = window.setInterval(() => {
      getJSON<{ pid: number }>('/api/service/ping').then(() => { setLife({ kind: 'running-again' }); setPhase(null); }).catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(t);
  }, [life.kind, setPhase]);

  // Leaving Settings hands status back to the regular poll.
  const { refresh } = svc;
  useEffect(() => () => {
    setPhase(null);
    refresh();
  }, [setPhase, refresh]);

  const restart = async () => {
    setConfirm(null);
    setLifeError(null);
    const oldPid = st?.pid ?? -1;
    try {
      await command('service-restart', {});
      setLife({ kind: 'restarting', oldPid, since: Date.now() });
      setPhase('restarting');
    } catch (e) {
      setLifeError(`Couldn't restart: ${(e as Error).message}`);
    }
  };
  const stop = async () => {
    setStopping(true);
    try {
      const r = await command<{ startCommand: string }>('service-stop', {});
      setConfirm(null);
      setLife({ kind: 'stopped', startCommand: r.startCommand });
      setPhase('stopped');
    } catch (e) {
      setConfirm(null);
      setLifeError(`Couldn't stop: ${(e as Error).message}`);
    } finally {
      setStopping(false);
    }
  };

  const { beats, ms } = usePulse();
  const lastBeat = beats[beats.length - 1]?.at ?? 0;
  const down = life.kind === 'restarting' || life.kind === 'stopped' || life.kind === 'restart-slow';
  const away = life.kind === 'running' && !!svc.error;
  const stands = down || away;
  const machine = useMemo(() => ({ running: !stands, beat: lastBeat }), [stands, lastBeat]);
  const title = life.kind === 'running' ? (away ? 'The service is not responding' : st ? 'RealMemory is running' : 'Checking the service…') : LIFE_TITLE[life.kind];
  const note =
    life.kind === 'running'
      ? away
        ? `Start it from a terminal on ${svc.host} with realmemory start, then reload this page.`
        : st
          ? `On ${svc.host}, up ${uptime(st.uptimeSeconds)}, version ${st.version}.`
          : undefined
      : lifeNote(life, svc.host);
  const hero = (
    <PageHero title={title} note={note} className="is-settings" piece="gyro" data={machine} label={down || away ? 'The machine that keeps the brain running stands still.' : 'The machine that keeps the brain running. Its core pulses with every answer.'}>
      <div className="set-pulse">
        <Heartbeat beats={beats} />
        <span>{ms === null ? 'No answer' : ms === undefined ? 'Listening…' : `Last answer took ${ms < 1 ? 'under 1' : Math.round(ms)} ms`}</span>
      </div>
      {life.kind === 'running' && (
        <div className="bh-actions">
          {away ? (
            <Button icon="rotate" onClick={() => window.location.reload()}>Reload</Button>
          ) : (
            <>
              <Button icon="rotate" onClick={() => setConfirm('restart')} disabled={!st}>Restart</Button>
              <Button variant="danger" icon="stop" onClick={() => setConfirm('stop')} disabled={!st}>Stop</Button>
            </>
          )}
        </div>
      )}
    </PageHero>
  );

  if (life.kind !== 'running') {
    return (
      <>
        {hero}
        <div className="pg">
          <LifecycleView life={life} host={svc.host} />
        </div>
      </>
    );
  }

  return (
    <>
    {hero}
    <div className="pg">
    <div className="ui-page">
      <div className="ui-settings">
        <nav className="ui-settings-nav" aria-label="Settings sections">
          {SECTIONS.map((x) => (
            <a key={x.id} href={`#${x.id}`} className={active === x.id ? 'active' : ''} aria-current={active === x.id ? 'true' : undefined} onClick={(e) => { e.preventDefault(); document.getElementById(x.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(x.id); history.replaceState(null, '', `#${x.id}`); }}>
              <Icon name={x.icon} />
              {x.label}
            </a>
          ))}
        </nav>
        <div className="ui-stack">
          {lifeError && <Notice tone="error">{lifeError}</Notice>}
          <ServiceNumbers st={st} restartRequired={s.data?.restartRequired ?? []} onRestart={() => setConfirm('restart')} />
          <AutostartCard st={st} refresh={svc.refresh} />
          <BrainCard cur={cur} st={st} refresh={s.refresh} />
          <h2 className="ui-section-title" id="models">Models</h2>
          <ProcessingCard cur={cur} refresh={s.refresh} />
          <EmbeddingCard cur={cur} refresh={s.refresh} restartRequired={s.data?.restartRequired ?? []} onRestart={() => setConfirm('restart')} />
          <RemoteCard cur={cur} st={st} refresh={() => { s.refresh(); svc.refresh(); }} />
          <MaintenanceCard cur={cur} st={st} refresh={() => { s.refresh(); svc.refresh(); }} />
          <DiagnosticsCard st={st} />
        </div>
      </div>

      <ConfirmDialog open={confirm === 'restart'} title="Restart RealMemory?" confirmLabel="Restart service" onConfirm={() => void restart()} onCancel={() => setConfirm(null)}>
        <p>The service stops and starts again on {svc.host}. Connected agents reconnect on their next request, and this page reloads when it's back.</p>
      </ConfirmDialog>
      <ConfirmDialog open={confirm === 'stop'} danger busy={stopping} title="Stop RealMemory?" confirmLabel="Stop service" onConfirm={() => void stop()} onCancel={() => setConfirm(null)}>
        <p>Agents lose memory access and this app stops responding until the service runs again. To start it, run this on {svc.host}:</p>
        <CodeBlock code="realmemory start" machine={svc.host} />
        <p className="ui-small">An agent connected through the local bridge also starts it the next time the agent launches.</p>
      </ConfirmDialog>
    </div>
    </div>
    </>
  );
}

const LIFE_TITLE: Record<Exclude<Lifecycle['kind'], 'running'>, string> = {
  restarting: 'Restarting RealMemory',
  back: 'Back online',
  stopped: 'RealMemory is stopped',
  'restart-slow': "RealMemory hasn't come back",
  'running-again': 'RealMemory is running again',
};

function lifeNote(life: Lifecycle, host: string): string {
  switch (life.kind) {
    case 'restarting':
      return `Waiting for the service on ${host} to come back. Agents reconnect on their own.`;
    case 'back':
      return 'RealMemory restarted. Reloading the app…';
    case 'stopped':
      return 'Agents have no memory access until it runs again.';
    case 'restart-slow':
      return 'The restart is taking longer than expected.';
    default:
      return 'Reload to reconnect this app to the service.';
  }
}

const BEAT_MS = 2000;

/** Asks the service whether it is there, every two seconds while the page is open, and keeps how long each answer took. */
function usePulse(): { beats: Beat[]; ms: number | null | undefined } {
  const [beats, setBeats] = useState<Beat[]>([]);
  useEffect(() => {
    let open = true;
    const ask = async () => {
      if (document.hidden) return;
      const start = performance.now();
      const ms = await getJSON('/api/service/ping').then(() => performance.now() - start, () => null);
      if (open) setBeats((b) => [...b.slice(-19), { at: Date.now(), ms }]);
    };
    void ask();
    const t = window.setInterval(() => void ask(), BEAT_MS);
    return () => {
      open = false;
      window.clearInterval(t);
    };
  }, []);
  return { beats, ms: beats.length ? beats[beats.length - 1].ms : undefined };
}

/** What to do while the service is away. The heading above says what happened. */
function LifecycleView({ life, host }: { life: Lifecycle; host: string }) {
  return (
    <div className="ui-page ui-narrow" role="status" aria-live="polite">
      {(life.kind === 'stopped' || life.kind === 'restart-slow') && (
        <Card title={`Start it from a terminal on ${host}`} description="This page notices when it's running and lets you back in.">
          <CodeBlock code="realmemory start" machine={host} />
          {life.kind === 'stopped' && (
            <Details summary="Without the realmemory command on your PATH" plain>
              <CodeBlock code={life.startCommand} machine={host} />
            </Details>
          )}
          <InlineStatus state="pending" text="Checking every few seconds" />
        </Card>
      )}
      {life.kind === 'running-again' && <Button variant="primary" size="lg" icon="rotate" onClick={() => window.location.reload()}>Reload app</Button>}
    </div>
  );
}

function ServiceNumbers({ st, restartRequired, onRestart }: { st: ServiceStatus | null; restartRequired: string[]; onRestart: () => void }) {
  return (
    <section id="service" aria-label="Service" className="ui-stack">
      {restartRequired.length > 0 && (
        <Notice tone="warn" title="Restart to apply your changes" action={<Button size="sm" variant="primary" onClick={onRestart}>Restart now</Button>}>
          The {restartRequired.join(' and ')} setting changes when the service restarts.
        </Notice>
      )}
      {st && (
        <div className="ui-stats">
          <div><strong><Count value={st.memories} /></strong><span>memories</span></div>
          <div><strong><Count value={st.projects} /></strong><span>{st.projects === 1 ? 'project' : 'projects'} set up here</span></div>
          <div><strong><Count value={st.openSessions} /></strong><span>{st.openSessions === 1 ? 'agent' : 'agents'} connected now</span></div>
          <div><strong>{st.remote.enabled ? (st.remote.listening ? 'On' : 'Error') : 'Off'}</strong><span>remote access</span></div>
        </div>
      )}
    </section>
  );
}

function AutostartCard({ st, refresh }: { st: ServiceStatus | null; refresh: () => void }) {
  const act = useAction();
  if (!st) return null;
  const a = st.autostart;
  const unsupported = a.method === 'none';
  return (
    <Card title="Start automatically" description={unsupported ? a.note : `Keeps the brain available to agents after a reboot. ${a.note}`}>
      <Switch
        label="Start RealMemory when I log in"
        description={a.enabled ? `On, using ${a.method}.` : unsupported ? 'Not available on this system.' : 'Off. RealMemory runs until you stop it or restart the computer.'}
        checked={a.enabled}
        disabled={unsupported}
        busy={act.busy}
        onChange={(v) => void act.run(() => command('service-autostart', { enabled: v }), { success: v ? 'Automatic start is on.' : 'Automatic start is off.' }).then(refresh)}
      />
      {act.state !== 'idle' && <InlineStatus state={act.state} text={act.message} />}
      {a.file && (
        <Details summary="Where this is set" plain>
          <KeyValues items={[['Method', a.method], ['File', <code key="f">{a.file}</code>], ['From a terminal', <span key="t"><code>realmemory enable</code> and <code>realmemory disable</code></span>]]} />
        </Details>
      )}
    </Card>
  );
}

function BrainCard({ cur, st, refresh }: { cur: PublicSettings | null; st: ServiceStatus | null; refresh: () => void }) {
  const [name, setName] = useState('');
  const act = useAction();
  useEffect(() => {
    if (cur) setName(cur.brainName);
  }, [cur?.brainName]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!cur && name.trim() !== cur.brainName;
  return (
    <section id="brain" className="ui-card" aria-labelledby="brain-h">
      <div className="ui-card-head">
        <div>
          <h2 id="brain-h">Brain</h2>
          <p>One brain holds the memories for every project on this computer.</p>
        </div>
      </div>
      {!cur ? (
        <Skeleton />
      ) : (
        <>
          <Field label="Brain name" hint="Agents see it in get_context and AGENTS.md. Use something that tells your brains apart, like the machine name.">
            <input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} onKeyDown={(e) => e.key === 'Enter' && dirty && void act.run(() => command('service-settings', { patch: { brainName: name.trim() } }), { success: 'Brain name saved.' }).then(refresh)} />
          </Field>
          <Details summary="Identity and storage" plain>
            <KeyValues items={[['Brain ID', <code key="i">{cur.brainId}</code>], ['Database', <code key="d">{cur.storagePath}</code>], ['Memories', st ? st.memories.toLocaleString() : '…']]} />
          </Details>
          {(dirty || act.state !== 'idle') && <div className="ui-card-foot">
            <InlineStatus state={dirty && act.state === 'idle' ? 'warn' : act.state} text={dirty && act.state === 'idle' ? 'Unsaved change' : act.message} />
            {dirty && <Button variant="ghost" onClick={() => setName(cur.brainName)}>Discard</Button>}
            {(dirty || act.busy) && <Button variant="primary" disabled={!name.trim()} busy={act.busy} onClick={() => void act.run(() => command('service-settings', { patch: { brainName: name.trim() } }), { success: 'Brain name saved.' }).then(refresh)}>Save</Button>}
          </div>}
        </>
      )}
    </section>
  );
}

function ProcessingCard({ cur, refresh }: { cur: PublicSettings | null; refresh: () => void }) {
  const [p, setP] = useState<{ provider: Provider; model: string; apiUrl: string; apiKey: string }>({ provider: 'none', model: '', apiUrl: '', apiKey: '' });
  const save = useAction();
  const test = useAction();
  const removeKey = useAction();
  useEffect(() => {
    if (cur) setP({ provider: cur.processing.provider, model: cur.processing.model, apiUrl: cur.processing.apiUrl ?? '', apiKey: '' });
  }, [cur]);
  if (!cur) return <Card title="Processing model"><Skeleton /></Card>;
  const c = cur.processing;
  const dirty = p.provider !== c.provider || p.model !== c.model || p.apiUrl !== (c.apiUrl ?? '') || p.apiKey !== '';
  const needsKey = p.provider !== 'none' && p.provider !== 'openai-compatible' && !c.apiKeySet && !p.apiKey;
  const configured = c.provider !== 'none';
  const doSave = () => save.run(() => command('service-settings', { patch: { processing: p } }), { success: 'Model settings saved.' }).then((r) => { refresh(); setP((x) => ({ ...x, apiKey: '' })); return r; });
  const doTest = async () => {
    if (dirty) {
      const ok = await doSave();
      if (!ok) return;
    }
    await test.run(() => command<{ ms: number; model: string }>('service-test-model', {}), { pending: 'Sending a test request…', success: (r) => `Connected. ${r.model} answered in ${r.ms} ms.`, sticky: true });
  };
  return (
    <Card
      title="Processing model"
      level={3}
      description="Optional. Looks for rules in your memories, writes project summaries during setup and runs evaluations. For that, the text of the memories or files involved is sent to this provider. Keys stay on this computer and are never sent back to the browser."
      actions={configured ? <Badge tone={test.state === 'error' ? 'error' : 'ok'}><Dot tone={test.state === 'error' ? 'error' : 'ok'} /> {PROVIDER_LABEL[c.provider].split(' ')[0]} · {c.model || 'no model'}</Badge> : <Badge>Not set up</Badge>}
    >
      <div className="ui-grid-2">
        <Field label="Provider">
          <select className="ui-input" value={p.provider} onChange={(e) => { setP({ ...p, provider: e.target.value as Provider }); test.reset(); }}>
            {Object.entries(PROVIDER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {p.provider !== 'none' && (
          <Field label="Model" hint={MODEL_HINT[p.provider]}>
            <input className="ui-input ui-mono" value={p.model} onChange={(e) => setP({ ...p, model: e.target.value })} spellCheck={false} autoCapitalize="off" />
          </Field>
        )}
        {p.provider !== 'none' && (
          <Field label="API key" optional={p.provider === 'openai-compatible'} hint={c.apiKeySet ? `Saved (${c.apiKeyHint}). Leave empty to keep it.` : needsKey ? 'Required for this provider.' : undefined}>
            <input className="ui-input" type="password" autoComplete="off" value={p.apiKey} placeholder={c.apiKeySet ? '••••••••' : ''} onChange={(e) => setP({ ...p, apiKey: e.target.value })} />
          </Field>
        )}
        {p.provider !== 'none' && (
          <Field label="API URL" optional={p.provider !== 'openai-compatible'} hint={p.provider === 'openai-compatible' ? 'Full chat-completions URL, such as http://localhost:11434/v1/chat/completions' : 'Leave empty for the provider default.'}>
            <input className="ui-input ui-mono" value={p.apiUrl} onChange={(e) => setP({ ...p, apiUrl: e.target.value })} spellCheck={false} autoCapitalize="off" />
          </Field>
        )}
      </div>
      {p.provider === 'none' && <p className="ui-hint">Without a model, project setup uses the README and file layout, rules are built from the memories’ own words, and evaluations use the built-in test. No memory text is sent to a model for these.</p>}
      {test.state === 'error' && <Notice tone="error" title={save.state === 'success' ? 'Saved, but the test request failed' : 'The test request failed'}>{String(test.message ?? '').replace(/\.?$/, '.')} Check the model id and key, then test again.</Notice>}
      {test.state === 'success' && <Notice tone="ok">{test.message}</Notice>}
      {(dirty || configured || save.state !== 'idle' || removeKey.state !== 'idle') && <div className="ui-card-foot">
        <InlineStatus state={test.busy ? 'pending' : dirty && save.state === 'idle' ? 'warn' : test.state !== 'idle' ? 'idle' : save.state} text={test.busy ? test.message : dirty && save.state === 'idle' ? 'Unsaved changes' : test.state !== 'idle' ? null : save.message} />
        {c.apiKeySet && !dirty && <Button variant="ghost" busy={removeKey.busy} onClick={() => void removeKey.run(() => command('service-settings', { patch: { processing: { clearApiKey: true } } }), { success: 'Key removed.' }).then(refresh)}>Remove key</Button>}
        {p.provider !== 'none' && (
          <Button disabled={needsKey || !p.model || save.busy} busy={test.busy} onClick={() => void doTest()}>{dirty ? 'Save and test' : 'Test connection'}</Button>
        )}
        {(dirty || save.busy) && <Button variant="primary" disabled={needsKey} busy={save.busy} onClick={() => void doSave()}>Save</Button>}
      </div>}
    </Card>
  );
}

function EmbeddingCard({ cur, refresh, restartRequired, onRestart }: { cur: PublicSettings | null; refresh: () => void; restartRequired: string[]; onRestart: () => void }) {
  const [e, setE] = useState<{ mode: PublicSettings['embedding']['mode']; model: string; apiUrl: string; apiKey: string }>({ mode: 'local', model: '', apiUrl: '', apiKey: '' });
  const save = useAction();
  useEffect(() => {
    if (cur) setE({ mode: cur.embedding.mode, model: cur.embedding.model, apiUrl: cur.embedding.apiUrl ?? '', apiKey: '' });
  }, [cur]);
  if (!cur) return null;
  const c = cur.embedding;
  const dirty = e.mode !== c.mode || e.model !== c.model || e.apiUrl !== (c.apiUrl ?? '') || e.apiKey !== '';
  const pending = restartRequired.includes('embedding');
  return (
    <Card
      title="Search by meaning"
      level={3}
      description="Embeddings let recall match memories by meaning, not only by keyword. The local model runs on this computer. With an API, the text of every memory and question is sent to it."
      actions={<Badge tone={c.mode === 'off' ? undefined : 'ok'}>{c.mode === 'local' ? 'Local model' : c.mode === 'remote' ? 'API' : 'Keywords only'}</Badge>}
    >
      <Field label="Mode" htmlFor="emb-mode">
        <Segmented name="emb-mode" label="Embedding mode" value={e.mode} onChange={(mode) => setE({ ...e, mode })} options={[{ value: 'local', label: 'Local model' }, { value: 'remote', label: 'API' }, { value: 'off', label: 'Off' }]} />
      </Field>
      {e.mode !== 'off' && (
        <div className="ui-grid-2">
          <Field label="Model">
            <input className="ui-input ui-mono" value={e.model} onChange={(ev) => setE({ ...e, model: ev.target.value })} spellCheck={false} autoCapitalize="off" />
          </Field>
          {e.mode === 'remote' && (
            <Field label="Embeddings URL" hint="An OpenAI-compatible /v1/embeddings endpoint.">
              <input className="ui-input ui-mono" value={e.apiUrl} onChange={(ev) => setE({ ...e, apiUrl: ev.target.value })} spellCheck={false} />
            </Field>
          )}
          {e.mode === 'remote' && (
            <Field label="API key" hint={c.apiKeySet ? `Saved (${c.apiKeyHint}). Leave empty to keep it.` : undefined}>
              <input className="ui-input" type="password" autoComplete="off" value={e.apiKey} onChange={(ev) => setE({ ...e, apiKey: ev.target.value })} />
            </Field>
          )}
        </div>
      )}
      {pending && <Notice tone="warn" title="Saved. Restart to apply." action={<Button size="sm" variant="primary" onClick={onRestart}>Restart now</Button>}>The service keeps using the previous embedding settings until it restarts.</Notice>}
      {(dirty || save.state !== 'idle') && <div className="ui-card-foot">
        <InlineStatus state={dirty && save.state === 'idle' ? 'warn' : save.state} text={dirty && save.state === 'idle' ? 'Unsaved changes' : save.message} />
        {dirty && <Button variant="ghost" onClick={() => setE({ mode: c.mode, model: c.model, apiUrl: c.apiUrl ?? '', apiKey: '' })}>Discard</Button>}
        {(dirty || save.busy) && <Button variant="primary" busy={save.busy} onClick={() => void save.run(() => command('service-settings', { patch: { embedding: e } }), { success: 'Saved. Restart the service to apply.' }).then(refresh)}>Save</Button>}
      </div>}
    </Card>
  );
}

function RemoteCard({ cur, st, refresh }: { cur: PublicSettings | null; st: ServiceStatus | null; refresh: () => void }) {
  const [r, setR] = useState({ enabled: false, host: '0.0.0.0', port: 9334, publicUrl: '', tlsCert: '', tlsKey: '' });
  const save = useAction();
  const tokens = useStudio<{ tokens: TokenInfo[] }>('/api/service/tokens');
  const projects = useStudio<{ projects: Array<{ id: string; name: string }> }>('/api/service/projects');
  const [revoke, setRevoke] = useState<TokenInfo | null>(null);
  const revokeAct = useAction();
  useEffect(() => {
    if (cur) setR({ enabled: cur.remote.enabled, host: cur.remote.host, port: cur.remote.port, publicUrl: cur.remote.publicUrl ?? '', tlsCert: cur.remote.tlsCert ?? '', tlsKey: cur.remote.tlsKey ?? '' });
  }, [cur]);
  if (!cur) return null;
  const c = cur.remote;
  const dirty = r.enabled !== c.enabled || r.host !== c.host || r.port !== c.port || r.publicUrl !== (c.publicUrl ?? '') || r.tlsCert !== (c.tlsCert ?? '') || r.tlsKey !== (c.tlsKey ?? '');
  const projectName = (id: string | null) => (id ? projects.data?.projects.find((p) => p.id === id)?.name ?? id : 'Any project');
  const active = (tokens.data?.tokens ?? []).filter((t) => !t.revokedAt);
  const revoked = (tokens.data?.tokens ?? []).filter((t) => t.revokedAt);
  return (
    <section id="remote" className="ui-card" aria-labelledby="remote-h">
      <div className="ui-card-head">
        <div>
          <h2 id="remote-h">Remote access</h2>
          <p>Let agents on other computers use this brain with a token. Only the agent endpoint is exposed; this app stays on this computer.</p>
        </div>
        {st && <Badge tone={!st.remote.enabled ? undefined : st.remote.listening ? 'ok' : 'error'}>{!st.remote.enabled ? 'Off' : st.remote.listening ? 'Listening' : 'Not listening'}</Badge>}
      </div>
      {st && (
        <Axon
          steps={1}
          done={st.remote.enabled ? 1 : 0}
          state={!st.remote.enabled ? 'growing' : st.remote.listening ? 'linked' : 'waiting'}
          from={<Icon name="laptop" />}
          to={<Icon name="brain" />}
          fromLabel="Other computers"
          toLabel={st.brain.brainName}
        />
      )}
      <Switch label="Accept agents from other computers" description={r.enabled ? 'Agents need a token you create in Connect an agent.' : 'Off by default.'} checked={r.enabled} onChange={(v) => setR({ ...r, enabled: v })} />
      {st?.remote.enabled && st.remote.listening && <Notice tone="ok">Listening at <code>{st.remote.base}</code>.</Notice>}
      {st?.remote.enabled && !st.remote.listening && <Notice tone="error" title="Not listening">{st.remote.error ?? 'Unknown error.'}</Notice>}
      {r.enabled && (
        <>
          <div className="ui-grid-2">
            <Field label="Address other computers use" optional hint={`Shown in connection settings. Detected on this computer: ${st?.remote.lan.join(', ') || 'none'}`}>
              <input className="ui-input ui-mono" value={r.publicUrl} onChange={(e) => setR({ ...r, publicUrl: e.target.value })} placeholder="https://my-box.tailnet.ts.net:9334" spellCheck={false} autoCapitalize="off" />
            </Field>
            <Field label="Listen address" hint="0.0.0.0 listens on every network. Use your VPN address, such as a Tailscale IP, to limit it.">
              <input className="ui-input ui-mono" value={r.host} onChange={(e) => setR({ ...r, host: e.target.value })} spellCheck={false} />
            </Field>
            <Field label="Port">
              <input className="ui-input ui-mono" type="number" inputMode="numeric" value={r.port} onChange={(e) => setR({ ...r, port: Number(e.target.value) })} />
            </Field>
          </div>
          <Details summary="Encryption (TLS)" plain defaultOpen={!!r.tlsCert}>
            <div className="ui-grid-2">
              <Field label="Certificate file" hint="PEM path on this computer.">
                <input className="ui-input ui-mono" value={r.tlsCert} onChange={(e) => setR({ ...r, tlsCert: e.target.value })} spellCheck={false} />
              </Field>
              <Field label="Key file" hint="PEM path on this computer.">
                <input className="ui-input ui-mono" value={r.tlsKey} onChange={(e) => setR({ ...r, tlsKey: e.target.value })} spellCheck={false} />
              </Field>
            </div>
          </Details>
          {!r.tlsCert && <Notice tone="warn" title="Not encrypted">Without TLS, tokens and memories cross the network in plain text. Use a private network such as Tailscale, an SSH tunnel, or add a certificate.</Notice>}
        </>
      )}
      {(dirty || save.state !== 'idle') && <div className="ui-card-foot">
        <InlineStatus state={dirty && save.state === 'idle' ? 'warn' : save.state} text={dirty && save.state === 'idle' ? 'Unsaved changes' : save.message} />
        {dirty && <Button variant="ghost" onClick={() => cur && setR({ enabled: c.enabled, host: c.host, port: c.port, publicUrl: c.publicUrl ?? '', tlsCert: c.tlsCert ?? '', tlsKey: c.tlsKey ?? '' })}>Discard</Button>}
        {(dirty || save.busy) && <Button variant="primary" busy={save.busy} onClick={() => void save.run(() => command<{ remote: { listening: boolean; error: string | null } }>('service-settings', { patch: { remote: r } }), { success: (x) => (r.enabled ? (x.remote.listening ? 'Saved. Remote access is listening.' : 'Saved, but not listening yet.') : 'Saved. Remote access is off.') }).then(refresh)}>Save</Button>}
      </div>}

      <hr className="ui-divider" />
      <div className="ui-card-head">
        <div>
          <h3>Connection tokens</h3>
          <p>Each token lets one agent setup reach one project. Revoking it disconnects that agent on its next request.</p>
        </div>
      </div>
      {revokeAct.state === 'success' && <InlineStatus state="success" text={revokeAct.message} />}
      {active.length === 0 ? (
        <p className="ui-hint">No active tokens. Connect an agent on another computer to create one.</p>
      ) : (
        <table className="ui-table">
          <thead>
            <tr><th>Name</th><th>Project</th><th>Created</th><th>Last used</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {active.map((t) => (
              <tr key={t.id}>
                <td><strong style={{ color: 'var(--ui-text)', fontWeight: 600 }}>{t.label}</strong></td>
                <td data-label="Project">{projectName(t.projectId)}</td>
                <td data-label="Created">{ago(t.createdAt)}</td>
                <td data-label="Last used">{t.lastUsedAt ? ago(t.lastUsedAt) : 'Not used yet'}</td>
                <td><Button size="sm" variant="danger" onClick={() => setRevoke(t)}>Revoke</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {revoked.length > 0 && (
        <Details summary={`${revoked.length} revoked`} plain>
          <ul className="ui-list">
            {revoked.map((t) => (
              <li key={t.id}><div><strong>{t.label}</strong><div className="ui-list-meta">{projectName(t.projectId)} · revoked {ago(t.revokedAt)}</div></div></li>
            ))}
          </ul>
        </Details>
      )}
      <ConfirmDialog
        open={!!revoke}
        danger
        busy={revokeAct.busy}
        title={`Revoke "${revoke?.label ?? ''}"?`}
        confirmLabel="Revoke token"
        onCancel={() => setRevoke(null)}
        onConfirm={() => void revokeAct.run(() => command('service-token-revoke', { id: revoke!.id }), { success: 'Token revoked.' }).then(() => { setRevoke(null); tokens.refresh(); })}
      >
        <p>Agents using this token lose access on their next request. You can create a new one at any time.</p>
      </ConfirmDialog>
    </section>
  );
}

function MaintenanceCard({ cur, st, refresh }: { cur: PublicSettings | null; st: ServiceStatus | null; refresh: () => void }) {
  const run = useAction();
  const toggle = useAction();
  const [hours, setHours] = useState('');
  const saveHours = useAction();
  const model = useAction();
  // A run that just finished can be newer than the clock's last tick.
  const now = Math.max(useNow(30_000), Date.parse(st?.maintenance.last?.finishedAt ?? '') || 0);
  useEffect(() => {
    if (cur) setHours(String(cur.maintenance.intervalHours));
  }, [cur?.maintenance.intervalHours]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur) return null;
  const last = st?.maintenance.last;
  const modelReady = cur.processing.provider !== 'none' && !!cur.processing.model && cur.processing.apiKeySet;
  const n = Number(hours);
  const hoursDirty = hours !== '' && n !== cur.maintenance.intervalHours;
  const valid = Number.isFinite(n) && n >= 1 && n <= 168;
  return (
    <section id="maintenance" className="ui-card" aria-labelledby="maint-h">
      <div className="ui-card-head">
        <div>
          <h2 id="maint-h">Maintenance</h2>
          <p>Keeps memory tidy in the background: weakens and archives what nobody uses (never your preferences), merges duplicates, and, with search by meaning on, forms rules from what separate sessions show.</p>
        </div>
        <div className="ui-card-actions">
          <Button icon="play" busy={run.busy} onClick={() => void run.run(() => command<{ duplicatesMerged?: number; rulesFormed?: number }>('service-maintenance-run', {}), { success: (r) => `Finished: ${tidied(r.duplicatesMerged ?? 0, r.rulesFormed ?? 0)}.` }).then(refresh)}>Run now</Button>
        </div>
      </div>
      <div className="set-clean">
        <Gauge
          value={last && cur.maintenance.enabled ? Math.min(cur.maintenance.intervalHours, (now - Date.parse(last.finishedAt)) / 3600_000) : null}
          max={cur.maintenance.intervalHours}
          label="Since the last clean-up"
          note={cur.maintenance.enabled ? `It runs every ${cur.maintenance.intervalHours === 1 ? 'hour' : `${cur.maintenance.intervalHours} hours`}` : 'The schedule is off'}
        >
          {run.busy ? <span className="ui-spinner ui-spinner-lg" /> : last ? <SinceText ms={now - Date.parse(last.finishedAt)} /> : '–'}
        </Gauge>
        {last && (
          <div className="ui-stats">
            <div><strong><Count value={last.duplicatesMerged} /></strong><span>{last.duplicatesMerged === 1 ? 'duplicate' : 'duplicates'} merged last time</span></div>
            <div><strong><Count value={last.rulesFormed} /></strong><span>{last.rulesFormed === 1 ? 'rule' : 'rules'} formed or reworded</span></div>
          </div>
        )}
      </div>
      <Switch
        label="Run on a schedule"
        description={last ? `Last run ${ago(last.finishedAt)}.` : 'No run yet. The first one starts shortly after the service starts.'}
        checked={cur.maintenance.enabled}
        busy={toggle.busy}
        onChange={(v) => void toggle.run(() => command('service-settings', { patch: { maintenance: { enabled: v } } }), { success: v ? 'Scheduled maintenance is on.' : 'Scheduled maintenance is off.' }).then(refresh)}
      />
      {last && last.errors.length > 0 && <Notice tone="warn" title="The last run reported problems">{last.errors.join('; ')}</Notice>}
      {cur.maintenance.enabled && (
        <div className="ui-row">
          <label className="ui-label" htmlFor="maint-hours" style={{ fontWeight: 500 }}>Every</label>
          <input id="maint-hours" className="ui-input ui-num" type="number" inputMode="numeric" min={1} max={168} value={hours} onChange={(e) => setHours(e.target.value)} aria-invalid={!valid} />
          <span>hours</span>
          {hoursDirty && <Button size="sm" variant="primary" disabled={!valid} busy={saveHours.busy} onClick={() => void saveHours.run(() => command('service-settings', { patch: { maintenance: { intervalHours: n } } }), { success: 'Schedule saved.' }).then(refresh)}>Save</Button>}
          {!valid && <span className="ui-error-text">Between 1 and 168 hours.</span>}
        </div>
      )}
      {cur.maintenance.enabled && (
        <Switch
          label="Find rules with the processing model"
          description={
            modelReady
              ? `Lets it see the same rule in memories that use different words. Sends groups of related memories to ${cur.processing.model}, at most five groups per run and each group once. Your provider may charge for this.`
              : 'Lets RealMemory see the same rule in memories that use different words. Set up a processing model first. Until then it only finds rules that separate sessions put in nearly the same words.'
          }
          checked={cur.maintenance.useModel && modelReady}
          disabled={!modelReady}
          busy={model.busy}
          onChange={(v) => void model.run(() => command('service-settings', { patch: { maintenance: { useModel: v } } }), { success: v ? 'Rules are now looked for with the processing model.' : 'The processing model is no longer used in the background.' }).then(refresh)}
        />
      )}
      {[run, toggle, saveHours, model].some((x) => x.state !== 'idle') && (
        <InlineStatus state={[run, toggle, saveHours, model].find((x) => x.state !== 'idle')!.state} text={[run, toggle, saveHours, model].find((x) => x.state !== 'idle')!.message} />
      )}
    </section>
  );
}

function DiagnosticsCard({ st }: { st: ServiceStatus | null }) {
  if (!st) return null;
  return (
    <section id="diagnostics" className="ui-card" aria-labelledby="diag-h">
      <div className="ui-card-head">
        <div>
          <h2 id="diag-h">Diagnostics</h2>
          <p>Details for troubleshooting or a bug report.</p>
        </div>
      </div>
      <Details summary="Process and addresses" icon="cpu">
        <KeyValues
          items={[
            ['Machine', st.host ?? 'unknown'],
            ['Process', `pid ${st.pid}, ${st.managedBy}`],
            ['Started', new Date(st.startedAt).toLocaleString()],
            ['App', <code key="a">{st.url}</code>],
            ['Agent endpoint (local)', <code key="m">{st.url}/mcp</code>],
            ['Platform', `${st.platform}, Node ${st.node}`],
          ]}
        />
      </Details>
      <Details summary="Files" icon="folder">
        <KeyValues items={[['Settings', <code key="s">{st.files.settings}</code>], ['Log', <code key="l">{st.files.log}</code>], ['Database', <code key="d">{st.storagePath}</code>], ['Program', <code key="b">{st.files.bin}</code>]]} />
      </Details>
      <Details summary="Terminal commands" icon="terminal">
        <CodeBlock machine={st.host ?? undefined} code={'realmemory status    # is it running, and where\nrealmemory logs      # recent log lines\nrealmemory restart\nrealmemory stop\nrealmemory start'} />
      </Details>
    </section>
  );
}

/** "42 min", "3 h": how long ago, short enough for the middle of a dial. */
function SinceText({ ms }: { ms: number }) {
  // Rounded like "Last run 2 h ago" below it.
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.round(min / 60);
  const [n, unit] = min < 60 ? [min, 'min'] : min < 1440 ? [h, h === 1 ? 'hour' : 'hours'] : [Math.round(min / 1440), min < 2160 ? 'day' : 'days'];
  return (
    <>
      {n}
      <small>{unit}</small>
    </>
  );
}

/** What a maintenance run did. A rule counts when it is new or was put in better words. */
const tidied = (merged: number, rules: number) => `${merged} ${merged === 1 ? 'duplicate' : 'duplicates'} merged, ${rules} ${rules === 1 ? 'rule' : 'rules'} formed or reworded`;
