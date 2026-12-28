import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import Icon from './Icon';
import { command, getJSON, useStudio } from './api';
import { Field, Heading, NeedsService, Notice, Panel } from './ServiceBits';
import type { IngestJob, IngestOptions, InstructionPreview, ProfileInfo, ProjectInfo, PublicSettings, ScanResult } from './service-api';

const STEPS = ['Source', 'Purpose', 'Knowledge', 'Agent', 'Ingest & files'] as const;

const PREFERENCE_PRESETS = [
  'Lead with the result; keep updates short.',
  'Run the test suite before you commit.',
  'One concern per commit or pull request.',
  'Ask before adding a dependency.',
  'Ask before anything destructive or irreversible.',
  'Explain non-obvious decisions in the commit message.',
];

interface FsListing {
  path: string;
  parent: string | null;
  entries: string[];
  markers: { git: boolean; realmemory: boolean };
}

function defaultsFor(kind: ProjectInfo['kind'], name: string) {
  const principles = [
    'Verify before you say something works: run the tests or check the real system, and say so when you could not.',
    'Prefer small, reversible changes. Ask before anything destructive or irreversible.',
    "Keep the project's memory current: report discoveries, corrections and decisions as they happen.",
  ];
  if (kind === 'knowledge-base') return { slug: 'librarian', name: 'Librarian', role: `You help maintain ${name} and answer questions from it. You cite the document you used and flag gaps or contradictions.`, principles, preferences: ['Cite the source file for every answer.', 'Lead with the result; keep updates short.'] };
  if (kind === 'directory') return { slug: 'assistant', name: 'Assistant', role: `You help with the files in ${name}. You explain what you change and keep the folder tidy.`, principles, preferences: ['Lead with the result; keep updates short.'] };
  return { slug: 'maintainer', name: 'Maintainer', role: `You are a senior engineer working on ${name}. You make focused, verified changes and keep the project's memory current for the next agent.`, principles, preferences: PREFERENCE_PRESETS.slice(0, 3) };
}

/**
 * ONBOARD A PROJECT: pick a folder, describe it, choose what to ingest, set
 * the agent's role, then ingest and review the instruction files. Works on a
 * clean install with no model and no agent history.
 */
export default function Onboard() {
  return (
    <NeedsService>
      <Wizard />
    </NeedsService>
  );
}

function Wizard() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const settings = useStudio<{ settings: PublicSettings }>('/api/service/settings');
  const hasModel = !!settings.data && settings.data.settings.processing.provider !== 'none' && (settings.data.settings.processing.apiKeySet || settings.data.settings.processing.provider === 'openai-compatible');

  const [step, setStep] = useState(0);
  const [path, setPath] = useState(params.get('path') ?? '');
  const [browse, setBrowse] = useState<FsListing | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProjectInfo['kind']>('codebase');
  const [purpose, setPurpose] = useState('');
  const [ingest, setIngest] = useState<IngestOptions>({ readme: true, docs: true, instructions: true, manifests: true, layout: true, attachLegacy: true, useModel: false, maxDocs: 40 });
  const [profile, setProfile] = useState(defaultsFor('codebase', 'this project'));
  const [profileTouched, setProfileTouched] = useState(false);
  const [customPref, setCustomPref] = useState('');

  const [jobId, setJobId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const job = useStudio<IngestJob>(jobId ? `/api/service/ingest/${jobId}` : null, { pollMs: 700 });
  const [preview, setPreview] = useState<InstructionPreview | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [include, setInclude] = useState<Record<string, boolean>>({ 'AGENTS.md': true, 'SOUL.md': true, 'CLAUDE.md': true });
  const [tab, setTab] = useState<'AGENTS.md' | 'SOUL.md' | 'CLAUDE.md'>('AGENTS.md');
  const [showCurrent, setShowCurrent] = useState(false);
  const [written, setWritten] = useState<{ written: string[]; backups: string[]; marker: string } | null>(null);

  useEffect(() => {
    if (!profileTouched) setProfile(defaultsFor(kind, name || 'this project'));
  }, [kind, name, profileTouched]);

  const openBrowser = async (p?: string) => {
    setError(null);
    try {
      setBrowse(await getJSON<FsListing>(`/api/service/fs${p ? `?path=${encodeURIComponent(p)}` : ''}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const doScan = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await command<ScanResult>('service-scan', { path });
      setScan(r);
      setPath(r.detection.path);
      setName(r.suggestedName);
      setKind(r.suggestedKind);
      setPurpose(r.suggestedPurpose);
      setIngest((i) => ({ ...i, attachLegacy: r.detection.legacyMemoryCount > 0, docs: r.docs.length > 0, readme: !!r.readme, instructions: r.instructionFiles.length > 0, manifests: r.manifests.length > 0 }));
      if (r.detection.project?.profiles?.[0]) setProfile(r.detection.project.profiles[0] as ProfileInfo & { slug: string });
      setStep(1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await command<{ project: ProjectInfo; profile: ProfileInfo; jobId: string }>('service-onboard', {
        path,
        name,
        kind,
        purpose,
        ingest,
        profile,
        projectId: scan?.detection.project?.id ?? null,
      });
      setProjectId(r.project.id);
      setJobId(r.jobId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const jobDone = job.data?.status === 'completed' || job.data?.status === 'failed';
  useEffect(() => {
    if (!jobDone || !projectId || preview || job.data?.status !== 'completed') return;
    command<InstructionPreview>('service-preview-files', { projectId, profile: profile.slug })
      .then((p) => {
        setPreview(p);
        setDrafts(Object.fromEntries(p.files.map((f) => [f.name, f.proposed])));
      })
      .catch((e: Error) => setError(e.message));
  }, [jobDone, projectId, preview, job.data?.status, profile.slug]);

  const write = async () => {
    if (!projectId || !preview) return;
    setBusy(true);
    setError(null);
    try {
      const files = preview.files.filter((f) => include[f.name]).map((f) => ({ name: f.name, content: drafts[f.name] ?? f.proposed }));
      setWritten(await command('service-write-files', { projectId, files, profile: profile.slug }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canNext = useMemo(() => {
    if (step === 1) return name.trim().length > 0;
    if (step === 3) return profile.name.trim().length > 0 && profile.role.trim().length > 0;
    return true;
  }, [step, name, profile]);

  const current = preview?.files.find((f) => f.name === tab);
  const p = job.data?.progress;

  return (
    <section className="studio-view svc-page" aria-labelledby="onboard-heading">
      <Heading overline="ONBOARD A PROJECT" title="Teach RealMemory a project" actions={<Link className="subtle-button" to="/projects">Cancel</Link>} />

      <ol className="svc-steps" aria-label="Onboarding steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'current' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            <span>{i < step ? <Icon name="check" /> : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      {error && <Notice kind="error">{error}</Notice>}

      {step === 0 && (
        <Panel title="Where is it?" sub="A code repository, a docs or notes folder, or any directory on the machine running RealMemory. Nothing is changed until the last step.">
          <div className="svc-row">
            <Field label="Folder path">
              <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/home/you/code/my-project" spellCheck={false} onKeyDown={(e) => e.key === 'Enter' && path && void doScan()} />
            </Field>
            <button className="subtle-button" type="button" onClick={() => void openBrowser(path || undefined)}>
              <Icon name="records" /> Browse
            </button>
            <button className="primary-button" type="button" disabled={!path.trim() || busy} onClick={() => void doScan()}>
              {busy ? 'Scanning…' : 'Scan folder'}
            </button>
          </div>
          {browse && (
            <div className="svc-browser">
              <div className="svc-browser-head">
                <code>{browse.path}</code>
                {browse.markers.git && <span className="svc-pill">git</span>}
                {browse.markers.realmemory && <span className="svc-pill">RealMemory project</span>}
                <button className="subtle-button" type="button" onClick={() => { setPath(browse.path); setBrowse(null); }}>
                  Use this folder
                </button>
              </div>
              <ul>
                {browse.parent && (
                  <li>
                    <button type="button" onClick={() => void openBrowser(browse.parent!)}>..</button>
                  </li>
                )}
                {browse.entries.map((e) => (
                  <li key={e}>
                    <button type="button" onClick={() => void openBrowser(`${browse.path.replace(/\/$/, '')}/${e}`)}>{e}/</button>
                  </li>
                ))}
                {browse.entries.length === 0 && <li className="rm-muted">No sub-folders.</li>}
              </ul>
            </div>
          )}
        </Panel>
      )}

      {step >= 1 && scan && step < 4 && (
        <div className="svc-scan-summary">
          <code>{scan.detection.path}</code>
          <span>{scan.fileCount.toLocaleString()} files{scan.truncated ? '+' : ''}</span>
          {scan.languages.slice(0, 3).map((l) => (
            <span key={l.name}>{l.name}</span>
          ))}
          {scan.detection.gitRemote && <span>git: {scan.detection.gitRemote}</span>}
          {scan.detection.project && <span className="svc-pill">already {scan.detection.project.name} ({scan.detection.matchedBy})</span>}
        </div>
      )}

      {step === 1 && scan && (
        <Panel title="What is it for?" sub="This becomes the project summary agents see first. Keep it to what a new teammate needs.">
          {scan.detection.project && (
            <Notice kind="info">
              This folder already belongs to <strong>{scan.detection.project.name}</strong> (<code>{scan.detection.project.id}</code>), matched by {scan.detection.matchedBy}. Continuing updates that project and keeps its memories.
            </Notice>
          )}
          <div className="svc-grid2">
            <Field label="Project name">
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Kind">
              <div className="segmented" role="radiogroup">
                {(['codebase', 'knowledge-base', 'directory'] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'selected' : ''} onClick={() => setKind(k)}>
                    {k === 'knowledge-base' ? 'Knowledge base' : k[0].toUpperCase() + k.slice(1)}
                  </button>
                ))}
              </div>
            </Field>
          </div>
          <Field label="Purpose" hint={scan.suggestedPurpose ? 'Prefilled from the README or package.json. Edit freely.' : 'No README summary found. One or two sentences is enough.'}>
            <textarea rows={4} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="What it is, who it is for, and what matters most when changing it." />
          </Field>
        </Panel>
      )}

      {step === 2 && scan && (
        <Panel title="What should it learn first?" sub="Each choice becomes reviewable memories you can reinforce, correct or archive later. Agents keep adding to them as they work.">
          <div className="svc-checks">
            <Check on={ingest.readme} disabled={!scan.readme} set={(v) => setIngest({ ...ingest, readme: v })} title="README" detail={scan.readme ?? 'No README found'} />
            <Check on={ingest.docs} disabled={!scan.docs.length} set={(v) => setIngest({ ...ingest, docs: v })} title="Docs and notes" detail={`${scan.docs.length} Markdown/text files${scan.docs.length > ingest.maxDocs ? `, the first ${ingest.maxDocs}` : ''}`}>
              {scan.docs.length > 0 && (
                <input className="svc-small-num" type="number" min={1} max={200} value={ingest.maxDocs} onChange={(e) => setIngest({ ...ingest, maxDocs: Number(e.target.value) })} aria-label="Maximum documents" />
              )}
            </Check>
            <Check on={ingest.instructions} disabled={!scan.instructionFiles.length} set={(v) => setIngest({ ...ingest, instructions: v })} title="Existing agent instructions" detail={scan.instructionFiles.map((f) => f.path).join(', ') || 'None found'} />
            <Check on={ingest.manifests} disabled={!scan.manifests.length} set={(v) => setIngest({ ...ingest, manifests: v })} title="Stack and commands" detail={scan.manifests.join(', ') || 'No manifest found'} />
            <Check on={ingest.layout} set={(v) => setIngest({ ...ingest, layout: v })} title="Folder layout" detail={scan.topLevel.filter((t) => t.dir).slice(0, 6).map((t) => `${t.name}/`).join(' ') || 'flat'} />
            <Check
              on={ingest.attachLegacy}
              disabled={!scan.detection.legacyMemoryCount}
              set={(v) => setIngest({ ...ingest, attachLegacy: v })}
              title="Memories from earlier sessions in this folder"
              detail={scan.detection.legacyMemoryCount ? `${scan.detection.legacyMemoryCount} memories an earlier RealMemory version stored for this path. They are attached to the project, not copied or deleted.` : 'None found for this path'}
            />
            <Check
              on={ingest.useModel}
              disabled={!hasModel}
              set={(v) => setIngest({ ...ingest, useModel: v })}
              title="Ask the processing model for a summary"
              detail={hasModel ? `Uses ${settings.data?.settings.processing.model}. Sends the README, package.json and file names to the provider.` : <>No processing model set. <Link to="/settings">Add one in Settings</Link> (optional).</>}
            />
          </div>
        </Panel>
      )}

      {step === 3 && (
        <Panel title="Who is the agent here?" sub="Saved as an agent profile and written to SOUL.md. Several agents can share a profile; you can add more profiles later.">
          <div className="svc-grid2">
            <Field label="Profile name">
              <input value={profile.name} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, name: e.target.value }); }} />
            </Field>
            <Field label="Profile id" hint="Used in connection settings.">
              <input value={profile.slug} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }); }} spellCheck={false} />
            </Field>
          </div>
          <Field label="Role">
            <textarea rows={3} value={profile.role} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, role: e.target.value }); }} />
          </Field>
          <Field label="Principles" hint="One per line.">
            <textarea rows={4} value={profile.principles.join('\n')} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, principles: e.target.value.split('\n') }); }} />
          </Field>
          <div className="svc-field">
            <span className="svc-label">Working preferences</span>
            <div className="svc-pref-list">
              {[...new Set([...PREFERENCE_PRESETS, ...profile.preferences])].filter(Boolean).map((pref) => (
                <label key={pref} className="svc-pref">
                  <input
                    type="checkbox"
                    checked={profile.preferences.includes(pref)}
                    onChange={(e) => {
                      setProfileTouched(true);
                      setProfile({ ...profile, preferences: e.target.checked ? [...profile.preferences, pref] : profile.preferences.filter((x) => x !== pref) });
                    }}
                  />
                  {pref}
                </label>
              ))}
            </div>
            <div className="svc-row">
              <input value={customPref} onChange={(e) => setCustomPref(e.target.value)} placeholder="Add your own, e.g. Use pnpm, never npm." onKeyDown={(e) => { if (e.key === 'Enter' && customPref.trim()) { setProfileTouched(true); setProfile({ ...profile, preferences: [...profile.preferences, customPref.trim()] }); setCustomPref(''); } }} />
              <button className="subtle-button" type="button" disabled={!customPref.trim()} onClick={() => { setProfileTouched(true); setProfile({ ...profile, preferences: [...profile.preferences, customPref.trim()] }); setCustomPref(''); }}>
                <Icon name="plus" /> Add
              </button>
            </div>
          </div>
        </Panel>
      )}

      {step === 4 && (
        <>
          <Panel title="Ingest" sub={`Into ${name} as profile ${profile.slug}.`}>
            {!jobId && (
              <div className="svc-row">
                <button className="primary-button" type="button" disabled={busy} onClick={() => void start()}>
                  <Icon name="play" /> {busy ? 'Starting…' : 'Start ingestion'}
                </button>
                <span className="rm-muted">Creates the project and profile, then stores what you chose. You review the instruction files before anything is written to the folder.</span>
              </div>
            )}
            {jobId && p && (
              <div className="svc-progress-wrap">
                <div className="svc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={p.total || 1} aria-valuenow={p.done}>
                  <i style={{ width: `${job.data?.status === 'completed' ? 100 : p.total ? Math.round((p.done / p.total) * 100) : 8}%` }} />
                </div>
                <p>
                  <strong>{p.step}</strong> · {p.done}/{p.total} items · {p.stored} new memories · {p.reinforced} reinforced existing · {p.attached} earlier memories attached
                </p>
                {job.data?.status === 'failed' && <Notice kind="error">Ingestion failed: {job.data.error}</Notice>}
                {p.warnings.map((w) => (
                  <Notice key={w} kind="warn">{w}</Notice>
                ))}
              </div>
            )}
          </Panel>

          {preview && (
            <Panel
              title="Instruction files"
              sub="Only the part between the RealMemory markers is ours. Everything else in an existing file is kept exactly. Edit before writing if you like; the old file is backed up first."
              actions={
                <button className="primary-button" type="button" disabled={busy || !!written || !Object.values(include).some(Boolean)} onClick={() => void write()}>
                  <Icon name="check" /> {written ? 'Written' : `Write ${preview.files.filter((f) => include[f.name]).length} files`}
                </button>
              }
            >
              <div className="svc-tabs" role="tablist">
                {preview.files.map((f) => (
                  <button key={f.name} type="button" role="tab" aria-selected={tab === f.name} className={tab === f.name ? 'selected' : ''} onClick={() => setTab(f.name)}>
                    {f.name}
                    <em>{f.exists ? 'update' : 'new'}</em>
                  </button>
                ))}
              </div>
              {current && (
                <div className="svc-file">
                  <div className="svc-row">
                    <label className="svc-pref">
                      <input type="checkbox" checked={!!include[current.name]} onChange={(e) => setInclude({ ...include, [current.name]: e.target.checked })} />
                      Write {current.name} to <code>{current.path}</code>
                    </label>
                    {current.exists && (
                      <button className="subtle-button" type="button" onClick={() => setShowCurrent((s) => !s)}>
                        <Icon name="eye" /> {showCurrent ? 'Hide' : 'Show'} current file
                      </button>
                    )}
                  </div>
                  {current.name === 'CLAUDE.md' && <p className="svc-hint">For Claude Code, which reads CLAUDE.md instead of AGENTS.md. Untick it if nobody uses Claude Code here.</p>}
                  {showCurrent && current.current !== null && <pre className="svc-current">{current.current}</pre>}
                  <textarea className="svc-editor" rows={18} spellCheck={false} value={drafts[current.name] ?? current.proposed} onChange={(e) => setDrafts({ ...drafts, [current.name]: e.target.value })} aria-label={`${current.name} content`} />
                </div>
              )}
              {written && (
                <Notice kind="ok">
                  Wrote {written.written.length} file{written.written.length === 1 ? '' : 's'} and <code>.realmemory/project.json</code> (safe to commit: no secrets).
                  {written.backups.length > 0 && <> Backups of the old versions: {written.backups.map((b) => <code key={b}>{b}</code>)}</>}
                </Notice>
              )}
            </Panel>
          )}
        </>
      )}

      <div className="svc-nav">
        {step > 0 && !jobId && (
          <button className="subtle-button" type="button" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        {step > 0 && step < 4 && (
          <button className="primary-button" type="button" disabled={!canNext} onClick={() => setStep(step + 1)}>
            Next: {STEPS[step + 1]}
          </button>
        )}
        {projectId && (written || job.data?.status === 'completed') && (
          <>
            <button className="primary-button" type="button" onClick={() => navigate(`/connect?project=${projectId}&profile=${profile.slug}`)}>
              <Icon name="link" /> Connect an agent
            </button>
            <Link className="subtle-button" to={`/projects/${projectId}`}>
              Open project
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

function Check({ on, set, title, detail, disabled, children }: { on: boolean; set: (v: boolean) => void; title: string; detail: React.ReactNode; disabled?: boolean; children?: React.ReactNode }) {
  return (
    <label className={`svc-check${disabled ? ' disabled' : ''}`}>
      <input type="checkbox" checked={on && !disabled} disabled={disabled} onChange={(e) => set(e.target.checked)} />
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      {children}
    </label>
  );
}
