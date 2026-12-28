import { useEffect, useState } from 'react';
import Icon from './Icon';
import { command, useStudio } from './api';
import { CodeBlock, Field, Heading, NeedsService, Notice, Panel } from './ServiceBits';
import { ago, type PublicSettings, type ServiceStatus } from './service-api';

const PROVIDER_LABEL: Record<PublicSettings['processing']['provider'], string> = {
  none: 'None (deterministic only)',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  'openai-compatible': 'OpenAI-compatible (Ollama, LM Studio, vLLM…)',
};

const MODEL_HINT: Record<PublicSettings['processing']['provider'], string> = {
  none: '',
  anthropic: 'A small, fast model is enough, e.g. a current Haiku model id.',
  openai: 'A small model is enough.',
  openrouter: 'Any model id OpenRouter lists, e.g. anthropic/… or openai/…',
  'openai-compatible': 'The model name your server expects, e.g. llama3.1.',
};

/** SETTINGS: the service itself, the models RealMemory uses, remote access and maintenance. */
export default function Settings() {
  return (
    <NeedsService>
      <SettingsPage />
    </NeedsService>
  );
}

function SettingsPage() {
  const status = useStudio<ServiceStatus>('/api/service/status', { pollMs: 10000 });
  const s = useStudio<{ settings: PublicSettings; restartRequired: string[] }>('/api/service/settings');
  const st = status.data;
  const cur = s.data?.settings;
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error' | 'warn'; text: string } | null>(null);
  const [proc, setProc] = useState<{ provider: PublicSettings['processing']['provider']; model: string; apiUrl: string; apiKey: string }>({ provider: 'none', model: '', apiUrl: '', apiKey: '' });
  const [emb, setEmb] = useState<{ mode: PublicSettings['embedding']['mode']; model: string; apiUrl: string; apiKey: string }>({ mode: 'local', model: '', apiUrl: '', apiKey: '' });
  const [remote, setRemote] = useState<{ enabled: boolean; host: string; port: number; publicUrl: string; tlsCert: string; tlsKey: string }>({ enabled: false, host: '0.0.0.0', port: 9334, publicUrl: '', tlsCert: '', tlsKey: '' });
  const [brainName, setBrainName] = useState('');
  const [stopped, setStopped] = useState<string | null>(null);

  useEffect(() => {
    if (!cur) return;
    setProc({ provider: cur.processing.provider, model: cur.processing.model, apiUrl: cur.processing.apiUrl ?? '', apiKey: '' });
    setEmb({ mode: cur.embedding.mode, model: cur.embedding.model, apiUrl: cur.embedding.apiUrl ?? '', apiKey: '' });
    setRemote({ enabled: cur.remote.enabled, host: cur.remote.host, port: cur.remote.port, publicUrl: cur.remote.publicUrl ?? '', tlsCert: cur.remote.tlsCert ?? '', tlsKey: cur.remote.tlsKey ?? '' });
    setBrainName(cur.brainName);
  }, [cur]);

  const save = async (patch: Record<string, unknown>, ok: string) => {
    setMsg(null);
    try {
      const r = await command<{ restartRequired: string[] }>('service-settings', { patch });
      setMsg({ kind: r.restartRequired.length ? 'warn' : 'ok', text: r.restartRequired.length ? `${ok} Restart RealMemory to apply the ${r.restartRequired.join(', ')} change.` : ok });
      s.refresh();
      status.refresh();
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    }
  };

  if (stopped) {
    return (
      <section className="studio-view svc-page">
        <Heading overline="SERVICE" title="RealMemory is stopped" />
        <Notice kind="info">This page will not respond until RealMemory runs again. Start it from a terminal:</Notice>
        <CodeBlock label="Terminal" code={`realmemory start\n# or, without the realmemory command on your PATH:\n${stopped}`} />
        <p className="svc-hint">An agent connected through the stdio bridge also starts it the next time the agent launches.</p>
      </section>
    );
  }

  return (
    <section className="studio-view svc-page" aria-labelledby="settings-heading">
      <Heading overline="THE BRAIN AND ITS SERVICE" title="Settings" />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {status.error && <Notice kind="error">{status.error}</Notice>}

      <Panel
        title="Service"
        sub="RealMemory runs on its own. Closing this tab or ending an agent session leaves it running."
        actions={
          <>
            <button className="subtle-button" type="button" onClick={() => void command('service-restart', {}).then(() => setMsg({ kind: 'ok', text: 'Restarting. This page reconnects in a few seconds.' })).catch((e: Error) => setMsg({ kind: 'error', text: e.message }))}>
              <Icon name="rotate" /> Restart
            </button>
            <button
              className="subtle-button"
              type="button"
              onClick={() => {
                if (!window.confirm('Stop RealMemory? Agents lose memory access and this page stops responding until you start it again from a terminal.')) return;
                void command<{ startCommand: string }>('service-stop', {}).then((r) => setStopped(r.startCommand));
              }}
            >
              <Icon name="stop" /> Stop
            </button>
          </>
        }
      >
        {st && (
          <dl className="svc-kv">
            <dt>Status</dt>
            <dd>
              Running, pid {st.pid}, up {Math.round(st.uptimeSeconds / 60)} min ({st.managedBy}) · version {st.version}
            </dd>
            <dt>App and local MCP</dt>
            <dd><code>{st.url}</code> · <code>{st.url}/mcp</code></dd>
            <dt>Brain</dt>
            <dd>{st.brain.brainName} <code>{st.brain.brainId}</code> · {st.memories} memories · {st.projects} projects · {st.openSessions} open agent sessions</dd>
            <dt>Store</dt>
            <dd><code>{st.storagePath}</code></dd>
            <dt>Files</dt>
            <dd><code>{st.files.settings}</code> · log <code>{st.files.log}</code></dd>
          </dl>
        )}
        {(s.data?.restartRequired.length ?? 0) > 0 && <Notice kind="warn">Restart to apply: {s.data!.restartRequired.join(', ')}.</Notice>}
        <div className="svc-row">
          <Field label="Brain name" hint="Shown to agents in AGENTS.md and get_context.">
            <input value={brainName} onChange={(e) => setBrainName(e.target.value)} />
          </Field>
          <button className="subtle-button" type="button" disabled={!cur || brainName === cur.brainName} onClick={() => void save({ brainName }, 'Saved.')}>Save</button>
        </div>
      </Panel>

      <Panel title="Start automatically" sub={st?.autostart.note}>
        {st && (
          <div className="svc-row">
            <label className="svc-switch">
              <input
                type="checkbox"
                checked={st.autostart.enabled}
                disabled={st.autostart.method === 'none'}
                onChange={(e) =>
                  void command('service-autostart', { enabled: e.target.checked })
                    .then(() => { status.refresh(); setMsg({ kind: 'ok', text: e.target.checked ? 'Automatic start is on.' : 'Automatic start is off. RealMemory keeps running until you stop it.' }); })
                    .catch((err: Error) => setMsg({ kind: 'error', text: err.message }))
                }
              />
              <span>Start RealMemory when I log in</span>
            </label>
            <span className="rm-muted">
              {st.autostart.method}
              {st.autostart.file ? ` · ${st.autostart.file}` : ''}
            </span>
          </div>
        )}
        <p className="svc-hint">From a terminal: <code>realmemory enable</code> / <code>realmemory disable</code>, and <code>realmemory start</code>, <code>stop</code>, <code>restart</code>, <code>status</code>.</p>
      </Panel>

      <Panel title="Processing model" sub="Optional. Used for the onboarding summary, Learning Lab runs and other memory processing. Owned by RealMemory, not by any agent. Keys stay on this machine and are never sent back to the browser.">
        <div className="svc-grid2">
          <Field label="Provider">
            <select value={proc.provider} onChange={(e) => setProc({ ...proc, provider: e.target.value as typeof proc.provider })}>
              {Object.entries(PROVIDER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {proc.provider !== 'none' && (
            <Field label="Model" hint={MODEL_HINT[proc.provider]}>
              <input value={proc.model} onChange={(e) => setProc({ ...proc, model: e.target.value })} spellCheck={false} />
            </Field>
          )}
          {proc.provider !== 'none' && (
            <Field label="API URL" hint={proc.provider === 'openai-compatible' ? 'Full chat-completions URL, e.g. http://localhost:11434/v1/chat/completions' : 'Leave empty for the provider default.'}>
              <input value={proc.apiUrl} onChange={(e) => setProc({ ...proc, apiUrl: e.target.value })} spellCheck={false} />
            </Field>
          )}
          {proc.provider !== 'none' && (
            <Field label="API key" hint={cur?.processing.apiKeySet ? `A key is saved (${cur.processing.apiKeyHint}). Leave empty to keep it.` : 'Not set.'}>
              <input type="password" autoComplete="off" value={proc.apiKey} onChange={(e) => setProc({ ...proc, apiKey: e.target.value })} />
            </Field>
          )}
        </div>
        <div className="svc-row">
          <button className="primary-button" type="button" onClick={() => void save({ processing: { provider: proc.provider, model: proc.model, apiUrl: proc.apiUrl, apiKey: proc.apiKey } }, 'Processing model saved.')}>Save</button>
          <button
            className="subtle-button"
            type="button"
            disabled={!cur || cur.processing.provider === 'none'}
            onClick={() =>
              void command<{ ms: number; model: string }>('service-test-model', {})
                .then((r) => setMsg({ kind: 'ok', text: `${r.model} answered in ${r.ms} ms.` }))
                .catch((e: Error) => setMsg({ kind: 'error', text: `Test failed: ${e.message}` }))
            }
          >
            Test connection
          </button>
          {cur?.processing.apiKeySet && <button className="subtle-button" type="button" onClick={() => void save({ processing: { clearApiKey: true } }, 'Key removed.')}>Remove key</button>}
        </div>
      </Panel>

      <Panel title="Embeddings" sub="How memories are matched by meaning. The local model runs on this machine; off means keyword search only.">
        <div className="svc-grid2">
          <Field label="Mode">
            <div className="segmented" role="radiogroup">
              {(['local', 'remote', 'off'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={emb.mode === m} className={emb.mode === m ? 'selected' : ''} onClick={() => setEmb({ ...emb, mode: m })}>
                  {m === 'local' ? 'Local model' : m === 'remote' ? 'API' : 'Off'}
                </button>
              ))}
            </div>
          </Field>
          {emb.mode !== 'off' && (
            <Field label="Model">
              <input value={emb.model} onChange={(e) => setEmb({ ...emb, model: e.target.value })} spellCheck={false} />
            </Field>
          )}
          {emb.mode === 'remote' && (
            <>
              <Field label="Embeddings URL" hint="OpenAI-compatible /v1/embeddings">
                <input value={emb.apiUrl} onChange={(e) => setEmb({ ...emb, apiUrl: e.target.value })} spellCheck={false} />
              </Field>
              <Field label="API key" hint={cur?.embedding.apiKeySet ? `Saved (${cur.embedding.apiKeyHint}). Leave empty to keep it.` : 'Not set.'}>
                <input type="password" autoComplete="off" value={emb.apiKey} onChange={(e) => setEmb({ ...emb, apiKey: e.target.value })} />
              </Field>
            </>
          )}
        </div>
        <button className="primary-button svc-inline" type="button" onClick={() => void save({ embedding: emb }, 'Embedding settings saved.')}>Save</button>
      </Panel>

      <Panel id="remote" title="Remote access" sub="Lets agents on other machines use this brain over MCP with a connection token. Off by default. Only /mcp is exposed; this app stays on this machine.">
        <label className="svc-switch">
          <input type="checkbox" checked={remote.enabled} onChange={(e) => setRemote({ ...remote, enabled: e.target.checked })} />
          <span>Accept agent connections from other machines</span>
        </label>
        {remote.enabled && (
          <div className="svc-grid2">
            <Field label="Listen address" hint="0.0.0.0 = every interface. Use your VPN address (e.g. Tailscale) to limit it.">
              <input value={remote.host} onChange={(e) => setRemote({ ...remote, host: e.target.value })} spellCheck={false} />
            </Field>
            <Field label="Port">
              <input type="number" value={remote.port} onChange={(e) => setRemote({ ...remote, port: Number(e.target.value) })} />
            </Field>
            <Field label="Address other machines use" hint={`Optional. Shown in connection settings. Detected: ${st?.remote.lan.join(', ') || 'none'}`}>
              <input value={remote.publicUrl} onChange={(e) => setRemote({ ...remote, publicUrl: e.target.value })} placeholder="https://my-box.tailnet.ts.net:9334" spellCheck={false} />
            </Field>
            <div />
            <Field label="TLS certificate file" hint="Optional. PEM path on this machine.">
              <input value={remote.tlsCert} onChange={(e) => setRemote({ ...remote, tlsCert: e.target.value })} spellCheck={false} />
            </Field>
            <Field label="TLS key file">
              <input value={remote.tlsKey} onChange={(e) => setRemote({ ...remote, tlsKey: e.target.value })} spellCheck={false} />
            </Field>
          </div>
        )}
        {st?.remote.enabled && (st.remote.listening ? <Notice kind="ok">Listening at <code>{st.remote.base}</code>.</Notice> : <Notice kind="error">Not listening: {st.remote.error ?? 'unknown error'}</Notice>)}
        {remote.enabled && !remote.tlsCert && <Notice kind="warn">Without TLS, tokens and memories cross the network in plain text. Use a VPN or SSH tunnel, or add a certificate.</Notice>}
        <button className="primary-button svc-inline" type="button" onClick={() => void save({ remote: { ...remote, publicUrl: remote.publicUrl || '' } }, 'Remote access saved.')}>Save</button>
      </Panel>

      <Panel
        title="Background maintenance"
        sub="Decay, duplicate merging, rule formation per project and telemetry trimming. This used to run inside agent sessions; the service now does it on a timer."
        actions={
          <button className="subtle-button" type="button" onClick={() => void command('service-maintenance-run', {}).then(() => { status.refresh(); setMsg({ kind: 'ok', text: 'Maintenance finished.' }); })}>
            <Icon name="play" /> Run now
          </button>
        }
      >
        {st?.maintenance.last ? (
          <p className="svc-hint">
            Last run {ago(st.maintenance.last.finishedAt)}: {st.maintenance.last.duplicatesMerged} duplicates merged, {st.maintenance.last.rulesFormed} rules formed, {st.maintenance.last.telemetryTrimmed} telemetry rows trimmed{st.maintenance.last.errors.length ? `, errors: ${st.maintenance.last.errors.join('; ')}` : ''}.
          </p>
        ) : (
          <p className="svc-hint">No run yet. The first one starts shortly after the service starts.</p>
        )}
        {cur && (
          <div className="svc-row">
            <label className="svc-switch">
              <input type="checkbox" checked={cur.maintenance.enabled} onChange={(e) => void save({ maintenance: { enabled: e.target.checked } }, 'Saved.')} />
              <span>Every</span>
            </label>
            <input className="svc-small-num" type="number" min={1} max={168} defaultValue={cur.maintenance.intervalHours} onBlur={(e) => Number(e.target.value) !== cur.maintenance.intervalHours && void save({ maintenance: { intervalHours: Number(e.target.value) } }, 'Saved.')} aria-label="Hours between runs" />
            <span>hours</span>
          </div>
        )}
      </Panel>
    </section>
  );
}
