import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import type { WorldData } from '@/components/stage/types';
import { Count, Gauge } from '@/components/viz/Gauge';
import { initDataSource } from '@/lib/data';
import { toneOf } from '@/lib/tones';
import { useMemories } from '@/lib/use-memories';
import Icon from './Icon';
import { apiBase, command, getJSON, useStudio } from './api';
import { Badge, Button, ButtonLink, Card, Details, Field, KeyValues, Notice, Segmented } from './kit';
import { NeedsService } from './NeedsService';
import { useService } from './service-context';
import type { IngestJob, IngestOptions, InstructionPreview, ProfileInfo, ProjectInfo, PublicSettings, ScanResult } from './service-api';

/** While it learns, look for new memories this often. */
const LIGHTS_MS = 2500;

const STEPS = ['Folder', 'Details', 'What to learn', 'Agent role', 'Review and finish'] as const;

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
    <NeedsService title="Add a project" piece="world">
      <Wizard />
    </NeedsService>
  );
}

function Wizard() {
  const [params] = useSearchParams();
  const settings = useStudio<{ settings: PublicSettings }>('/api/service/settings');
  const hasModel = !!settings.data && settings.data.settings.processing.provider !== 'none' && (settings.data.settings.processing.apiKeySet || settings.data.settings.processing.provider === 'openai-compatible');

  const [step, setStep] = useState(0);
  // Keyboard and screen-reader users land on the new step's heading.
  const pageRef = useRef<HTMLDivElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    const h = pageRef.current?.querySelector<HTMLElement>('.ui-card-head h2');
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
      pageRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [step]);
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
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [showCurrent, setShowCurrent] = useState<string | null>(null);
  const { host } = useService();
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

  const p = job.data?.progress;
  const chosen = [ingest.readme && scan?.readme && 'README', ingest.docs && scan?.docs.length && `${Math.min(scan.docs.length, ingest.maxDocs)} docs`, ingest.instructions && scan?.instructionFiles.length && 'agent instructions', ingest.manifests && scan?.manifests.length && 'stack and commands', ingest.layout && 'folder layout', ingest.attachLegacy && scan?.detection.legacyMemoryCount && `${scan.detection.legacyMemoryCount} earlier memories`, ingest.useModel && hasModel && 'model summary'].filter(Boolean) as string[];
  const pct = job.data?.status === 'completed' ? 100 : p?.total ? Math.round((p.done / p.total) * 100) : 6;
  const finished = !!written;
  const { memories } = useMemories();
  const running = job.data?.status === 'running';
  // Each memory it stores appears in the brain while it learns.
  const stored = p?.stored ?? 0;
  const loadedAt = useRef(0);
  useEffect(() => {
    if (!stored) return;
    const t = window.setTimeout(() => {
      loadedAt.current = Date.now();
      void initDataSource(apiBase());
    }, running ? Math.max(0, loadedAt.current + LIGHTS_MS - Date.now()) : 0);
    return () => window.clearTimeout(t);
  }, [stored, running]);
  // The planet forms as the work goes on: dust while you choose, molten while it learns, whole when it is done.
  const formed = finished ? 1 : preview ? 0.94 : jobId ? 0.42 + (pct / 100) * 0.46 : 0.05 + step * 0.08;
  const world = useMemo<WorldData>(
    () => ({ id: name || 'new', lights: projectId ? memories.filter((m) => m.projectId === projectId && m.status === 'active').map((m) => ({ id: m.id, tone: toneOf(m.type), strength: m.weight })) : [], ringed: finished, formed, moons: 0 }),
    [memories, projectId, name, finished, formed],
  );
  const title = scan?.detection.project ? `Update ${scan.detection.project.name}` : 'Add a project';
  const addPref = () => {
    if (!customPref.trim()) return;
    setProfileTouched(true);
    setProfile({ ...profile, preferences: [...profile.preferences, customPref.trim()] });
    setCustomPref('');
  };

  return (
    <>
      <PageHero
        back={{ to: '/projects', label: 'Projects' }}
        title={finished ? `${name} is ready` : title}
        note={finished ? undefined : <>Teach RealMemory a codebase, docs folder or any folder on {host}. Nothing in the folder changes until you approve the instruction files at the end.</>}
        piece="world"
        data={world}
        label={finished ? `${name} as a finished planet with ${world.lights.length} lights, one per memory.` : 'A planet that is still forming out of dust.'}
      >
        {!finished && (
          <div>
            <ol className="ob-steps" aria-hidden="true">
              {STEPS.map((s, i) => (
                <li key={s} className={i < step ? 'is-done' : i === step ? 'is-on' : undefined} />
              ))}
            </ol>
            <p className="set-step" aria-live="polite">
              Step {step + 1} of {STEPS.length}: <strong>{STEPS[step]}</strong>
            </p>
          </div>
        )}
      </PageHero>
      <div className="pg">
    <div className="ui-page ui-narrow" ref={pageRef}>
      {error && <Notice tone="error" title="Something went wrong">{error}</Notice>}

      {step === 0 && (
        <Card title="Which folder?" description={`A repository, a docs or notes folder, or any folder on ${host}, the computer RealMemory runs on.`}>
          <div className="ui-input-row">
            <Field label="Folder path">
              <input className="ui-input ui-mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/home/you/code/my-project" spellCheck={false} autoCapitalize="off" autoCorrect="off" onKeyDown={(e) => e.key === 'Enter' && path && void doScan()} />
            </Field>
            <Button icon="folder" onClick={() => void openBrowser(path || undefined)}>Browse</Button>
          </div>
          {browse && (
            <div className="ui-browser">
              <div className="ui-browser-head">
                <code>{browse.path}</code>
                {browse.markers.git && <Badge>git</Badge>}
                {browse.markers.realmemory && <Badge tone="accent">Already a project</Badge>}
                <Button size="sm" variant="primary" onClick={() => { setPath(browse.path); setBrowse(null); }}>Use this folder</Button>
              </div>
              <ul aria-label="Sub-folders">
                {browse.parent && (
                  <li><button type="button" onClick={() => void openBrowser(browse.parent!)}><Icon name="undo" /> Up one level</button></li>
                )}
                {browse.entries.map((e) => (
                  <li key={e}><button type="button" onClick={() => void openBrowser(`${browse.path.replace(/\/$/, '')}/${e}`)}><Icon name="folder" /> {e}</button></li>
                ))}
                {browse.entries.length === 0 && <li className="ui-hint" style={{ padding: 10 }}>No sub-folders.</li>}
              </ul>
            </div>
          )}
          <div className="ui-wizard-nav">
            <ButtonLink to="/projects" variant="ghost">Cancel</ButtonLink>
            <Button variant="primary" iconEnd="chevron" disabled={!path.trim()} busy={busy} onClick={() => void doScan()}>{busy ? 'Scanning folder' : 'Scan folder'}</Button>
          </div>
        </Card>
      )}

      {step >= 1 && step < 4 && scan && (
        <div className="ui-chips" aria-label="Folder summary">
          <span className="ui-chip"><Icon name="folder" /> {scan.detection.path}</span>
          <span className="ui-chip">{scan.fileCount.toLocaleString()}{scan.truncated ? '+' : ''} files</span>
          {scan.languages.slice(0, 3).map((l) => <span key={l.name} className="ui-chip">{l.name}</span>)}
          {scan.detection.gitRemote && <span className="ui-chip">git</span>}
        </div>
      )}

      {step === 1 && scan && (
        <Card title="Describe it" description="This becomes the summary every agent reads first. Write what a new teammate needs to know.">
          {scan.detection.project && (
            <Notice title={`This folder is already ${scan.detection.project.name}`}>Continuing updates that project and keeps its memories.</Notice>
          )}
          <Field label="Project name">
            <input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Kind" htmlFor="kind">
            <Segmented name="kind" label="Kind" value={kind} onChange={setKind} options={[{ value: 'codebase', label: 'Codebase' }, { value: 'knowledge-base', label: 'Knowledge base' }, { value: 'directory', label: 'Folder' }]} />
          </Field>
          <Field label="Purpose" hint={scan.suggestedPurpose ? 'Prefilled from the README or package.json. Edit freely.' : 'No README summary found. One or two sentences is enough.'}>
            <textarea className="ui-textarea" rows={4} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="What it is, who it's for, and what matters most when changing it." />
          </Field>
          <WizardNav step={step} setStep={setStep} canNext={canNext} />
        </Card>
      )}

      {step === 2 && scan && (
        <Card title="What should it learn first?" description="Each choice becomes memories you can review, correct or archive later. Agents keep adding to them as they work.">
          <div className="ui-checks">
            <Check on={ingest.readme} disabled={!scan.readme} set={(v) => setIngest({ ...ingest, readme: v })} title="README" detail={scan.readme ?? 'No README found'} />
            <Check on={ingest.docs} disabled={!scan.docs.length} set={(v) => setIngest({ ...ingest, docs: v })} title="Docs and notes" detail={`${scan.docs.length} Markdown or text files${scan.docs.length > ingest.maxDocs ? `, the first ${ingest.maxDocs}` : ''}`} />
            <Check on={ingest.instructions} disabled={!scan.instructionFiles.length} set={(v) => setIngest({ ...ingest, instructions: v })} title="Existing agent instructions" detail={scan.instructionFiles.map((f) => f.path).join(', ') || 'None found'} />
            <Check on={ingest.manifests} disabled={!scan.manifests.length} set={(v) => setIngest({ ...ingest, manifests: v })} title="Stack and commands" detail={scan.manifests.join(', ') || 'No manifest found'} />
            <Check on={ingest.layout} set={(v) => setIngest({ ...ingest, layout: v })} title="Folder layout" detail={scan.topLevel.filter((t) => t.dir).slice(0, 6).map((t) => `${t.name}/`).join(' ') || 'Flat folder'} />
            <Check
              on={ingest.attachLegacy}
              disabled={!scan.detection.legacyMemoryCount}
              set={(v) => setIngest({ ...ingest, attachLegacy: v })}
              title="Earlier memories for this folder"
              detail={scan.detection.legacyMemoryCount ? `${scan.detection.legacyMemoryCount} memories an earlier version stored here. They are attached, not copied or deleted.` : 'None found'}
            />
            <Check
              on={ingest.useModel}
              disabled={!hasModel}
              set={(v) => setIngest({ ...ingest, useModel: v })}
              title="Summary from the processing model"
              detail={hasModel ? `Uses ${settings.data?.settings.processing.model}. Sends the README, package.json and file names to the provider.` : <>Optional. <Link className="ui-link" to="/settings#models">Set up a model in Settings</Link>.</>}
            />
          </div>
          {ingest.docs && scan.docs.length > 0 && (
            <Details summary="Advanced" plain>
              <div className="ui-row">
                <label className="ui-label" htmlFor="maxdocs" style={{ fontWeight: 500 }}>Read at most</label>
                <input id="maxdocs" className="ui-input ui-num" type="number" inputMode="numeric" min={1} max={200} value={ingest.maxDocs} onChange={(e) => setIngest({ ...ingest, maxDocs: Number(e.target.value) })} />
                <span>docs</span>
              </div>
            </Details>
          )}
          <WizardNav step={step} setStep={setStep} canNext={canNext} />
        </Card>
      )}

      {step === 3 && (
        <Card title="How should agents work here?" description="Saved as the agent's role and written to SOUL.md. You can add more roles later on the project page.">
          <Field label="Role name">
            <input className="ui-input" value={profile.name} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, name: e.target.value }); }} />
          </Field>
          <Field label="Role" hint="One or two sentences, in the second person.">
            <textarea className="ui-textarea" rows={3} value={profile.role} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, role: e.target.value }); }} />
          </Field>
          <Field label="Principles" hint="One per line.">
            <textarea className="ui-textarea" rows={4} value={profile.principles.join('\n')} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, principles: e.target.value.split('\n') }); }} />
          </Field>
          <div className="ui-field">
            <span className="ui-label" id="prefs-l">Working preferences</span>
            <div className="ui-checks" role="group" aria-labelledby="prefs-l">
              {[...new Set([...PREFERENCE_PRESETS, ...profile.preferences])].filter(Boolean).map((pref) => (
                <label key={pref} className="ui-check">
                  <input
                    type="checkbox"
                    checked={profile.preferences.includes(pref)}
                    onChange={(e) => {
                      setProfileTouched(true);
                      setProfile({ ...profile, preferences: e.target.checked ? [...profile.preferences, pref] : profile.preferences.filter((x) => x !== pref) });
                    }}
                  />
                  <div><span style={{ color: 'var(--ui-body)', fontSize: 13.5 }}>{pref}</span></div>
                </label>
              ))}
            </div>
          </div>
          <div className="ui-input-row">
            <Field label="Add your own" optional>
              <input className="ui-input" value={customPref} onChange={(e) => setCustomPref(e.target.value)} placeholder="Use pnpm, never npm." onKeyDown={(e) => e.key === 'Enter' && addPref()} />
            </Field>
            <Button icon="plus" disabled={!customPref.trim()} onClick={addPref}>Add</Button>
          </div>
          <Details summary="Advanced" plain>
            <Field label="Role ID" hint="Used in connection settings. Lowercase letters, numbers and dashes.">
              <input className="ui-input ui-mono" value={profile.slug} onChange={(e) => { setProfileTouched(true); setProfile({ ...profile, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }); }} spellCheck={false} />
            </Field>
          </Details>
          <WizardNav step={step} setStep={setStep} canNext={canNext} />
        </Card>
      )}

      {step === 4 && !jobId && (
        <Card title="Review and add" description="RealMemory creates the project, stores what you chose, then shows the instruction files for your approval.">
          <KeyValues
            items={[
              ['Project', <span key="n"><strong style={{ color: 'var(--ui-text)' }}>{name}</strong> · {kind === 'knowledge-base' ? 'Knowledge base' : kind === 'directory' ? 'Folder' : 'Codebase'}</span>],
              ['Folder', <code key="p">{path}</code>],
              ['Learns from', chosen.join(', ') || 'Nothing selected'],
              ['Agent role', profile.name],
            ]}
          />
          <div className="ui-wizard-nav">
            <Button variant="ghost" onClick={() => setStep(3)}>Back</Button>
            <Button variant="primary" icon="plus" busy={busy} onClick={() => void start()}>{scan?.detection.project ? 'Update project' : 'Add project'}</Button>
          </div>
        </Card>
      )}

      {step === 4 && jobId && !finished && (
        <Card title={job.data?.status === 'completed' ? 'Learned the project' : job.data?.status === 'failed' ? 'Learning stopped' : 'Learning the project'} description={job.data?.status === 'completed' ? undefined : p?.step ?? 'Starting…'}>
          <div className="set-clean" role="progressbar" aria-label="Learning progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <Gauge value={p?.total ? p.done : null} max={p?.total ?? 1} label={p?.total ? `of ${p.total} items read` : 'Reading the folder'}>
              {p?.total ? <Count value={p.done} /> : <span className="ui-spinner ui-spinner-lg" />}
            </Gauge>
            <div className="ui-stats">
              <div><strong><Count value={stored} /></strong><span>new {stored === 1 ? 'memory' : 'memories'}{running ? ' so far' : ''}</span></div>
              {(p?.reinforced ?? 0) > 0 && <div><strong><Count value={p!.reinforced} /></strong><span>confirmed</span></div>}
              {(p?.attached ?? 0) > 0 && <div><strong><Count value={p!.attached} /></strong><span>from earlier</span></div>}
            </div>
          </div>
          {job.data?.status === 'failed' && <Notice tone="error" title="Ingestion failed">{job.data.error}</Notice>}
          {p?.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
        </Card>
      )}

      {preview && !finished && (
        <Card title="Approve the instruction files" description="Agents read these from the folder. Only the part between the RealMemory markers is generated; everything else in an existing file stays exactly as it is, and the old file is backed up first.">
          <div className="ui-files">
            {preview.files.map((f) => (
              <div key={f.name} className="ui-file">
                <div className="ui-file-row">
                  <label>
                    <input type="checkbox" checked={!!include[f.name]} onChange={(e) => setInclude({ ...include, [f.name]: e.target.checked })} />
                    <strong>{f.name}</strong>
                    <Badge tone={f.exists ? undefined : 'accent'}>{f.exists ? 'Update' : 'New'}</Badge>
                    <span>{f.name === 'CLAUDE.md' ? 'For Claude Code, which reads CLAUDE.md' : f.name === 'SOUL.md' ? 'The agent role' : 'Project summary and memory workflow'}</span>
                  </label>
                  <Button size="sm" variant="ghost" icon="eye" aria-expanded={openFile === f.name} onClick={() => setOpenFile(openFile === f.name ? null : f.name)}>{openFile === f.name ? 'Hide' : 'Preview and edit'}</Button>
                </div>
                {openFile === f.name && (
                  <div className="ui-file-edit">
                    <span className="ui-hint">Writes to <code>{f.path}</code></span>
                    {f.exists && f.current !== null && (
                      <Button size="sm" variant="ghost" onClick={() => setShowCurrent(showCurrent === f.name ? null : f.name)} aria-expanded={showCurrent === f.name}>{showCurrent === f.name ? 'Hide the current file' : 'Show the current file'}</Button>
                    )}
                    {showCurrent === f.name && f.current !== null && <pre className="ui-pre">{f.current}</pre>}
                    <textarea className="ui-textarea ui-editor" rows={16} spellCheck={false} value={drafts[f.name] ?? f.proposed} onChange={(e) => setDrafts({ ...drafts, [f.name]: e.target.value })} aria-label={`${f.name} content`} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="ui-wizard-nav">
            <ButtonLink to={`/projects/${projectId}`} variant="ghost">Skip, don't write files</ButtonLink>
            <Button variant="primary" icon="check" busy={busy} disabled={!Object.values(include).some(Boolean)} onClick={() => void write()}>
              Write {preview.files.filter((f) => include[f.name]).length} files
            </Button>
          </div>
        </Card>
      )}

      {finished && projectId && (
        <Card>
          <div className="ui-finish" role="status">
            <Icon name="check" />
            <div>
              <h3>Next, connect the agent that will work here</h3>
              <p>
                RealMemory stored {p?.stored ?? 0} memories and wrote {written!.written.length} instruction {written!.written.length === 1 ? 'file' : 'files'} plus <code>.realmemory/project.json</code> (safe to commit).
              </p>
              <div className="ui-row">
                <ButtonLink to={`/connect?project=${projectId}&profile=${profile.slug}`} variant="primary" icon="link">Connect an agent</ButtonLink>
                <ButtonLink to={`/projects/${projectId}`}>Open project</ButtonLink>
              </div>
            </div>
          </div>
          {written!.backups.length > 0 && (
            <Details summary="Backups of the files that changed" plain>
              <ul className="ui-list">{written!.backups.map((b) => <li key={b}><code>{b}</code></li>)}</ul>
            </Details>
          )}
        </Card>
      )}
    </div>
      </div>
    </>
  );
}

function WizardNav({ step, setStep, canNext }: { step: number; setStep: (n: number) => void; canNext: boolean }) {
  return (
    <div className="ui-wizard-nav">
      <Button variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>
      <Button variant="primary" iconEnd="chevron" disabled={!canNext} onClick={() => setStep(step + 1)}>
        Continue
      </Button>
    </div>
  );
}

function Check({ on, set, title, detail, disabled }: { on: boolean; set: (v: boolean) => void; title: string; detail: React.ReactNode; disabled?: boolean }) {
  return (
    <label className={`ui-check${disabled ? ' disabled' : ''}`}>
      <input type="checkbox" checked={on && !disabled} disabled={disabled} onChange={(e) => set(e.target.checked)} />
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
    </label>
  );
}
