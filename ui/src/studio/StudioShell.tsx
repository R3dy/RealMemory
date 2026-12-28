import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import CommandPalette from '@/components/shell/CommandPalette';
import SourceMenu from '@/components/shell/SourceMenu';
import { getDataSourceInfo, MEMORIES } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';
import Icon from './Icon';
import { useStudio, type Capabilities, type EvalRun, type SystemInfo } from './api';
import { SYSTEM_ORDER, SYSTEM_TYPES, fmtDate, type SystemKey } from './systems';
import { DEMO_WORKSPACE } from './demo';
import './studio.css';
import './studio-extra.css';
import './service.css';

export const STUDIO_VIEWS = [
  { to: '/', label: 'Brain Studio', icon: 'brain' },
  { to: '/forge', label: 'Knowledge Forge', icon: 'layers' },
  { to: '/lab', label: 'Learning Lab', icon: 'chart' },
] as const;

export const SETUP_VIEWS = [
  { to: '/projects', label: 'Projects', icon: 'layers' },
  { to: '/connect', label: 'Connect an agent', icon: 'link' },
  { to: '/settings', label: 'Settings', icon: 'sliders' },
] as const;

export const RECORD_VIEWS = [
  { to: '/memories', label: 'Memory index', icon: 'records' },
  { to: '/atlas', label: 'Domain atlas', icon: 'network' },
  { to: '/live', label: 'Telemetry', icon: 'radio' },
  { to: '/health', label: 'Vitals', icon: 'heart' },
] as const;

const TITLES: Record<string, string> = Object.fromEntries([...STUDIO_VIEWS, ...SETUP_VIEWS, ...RECORD_VIEWS].map((v) => [v.to, v.label]));

/**
 * The approved Studio frame: sidebar (brand, workspace, cognition views,
 * memory systems, snapshot, RealHax lockup) and the top bar (breadcrumb,
 * search, data-source chip). The memory index, domain atlas, telemetry and
 * vitals stay available as record views under the same frame.
 */
export default function StudioShell() {
  const { dataVersion } = useUiStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const info = getDataSourceInfo();
  const demo = info.mode !== 'live';
  const systems = useStudio<{ systems: SystemInfo[]; projectId: string | null }>('/api/systems');
  const caps = useStudio<Capabilities>('/api/capabilities');
  const evals = useStudio<{ runs: EvalRun[] }>('/api/evals');
  const service = useStudio<{ brain: { brainName: string } }>('/api/service/status');

  const counts = systemCounts(systems.data?.systems ?? null, demo);
  void dataVersion;
  const base = '/' + (pathname.split('/')[1] ?? '');
  const title = TITLES[base] ?? 'Brain Studio';
  const isRecord = RECORD_VIEWS.some((v) => v.to === base);
  const workspace = demo ? (info.mode === 'import' ? 'Imported file' : DEMO_WORKSPACE.name) : service.data?.brain.brainName ?? caps.data?.projectId ?? 'This machine';
  const lastSnapshot = evals.data?.runs.find((r) => r.status === 'completed');

  useEffect(() => {
    document.title = `RealMemory — ${title}`;
  }, [title]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    const onOpen = () => setPaletteOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('rm:open-palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('rm:open-palette', onOpen);
    };
  }, []);

  const goSystem = (key: SystemKey) => navigate(`/?system=${key}`);

  return (
    <div className="rm-studio">
      <div className="application">
        <aside className="sidebar">
          <NavLink className="studio-brand" to="/" title="RealMemory by RealHax" aria-label="RealMemory Brain Studio">
            <span className="brand-mark">
              <Icon name="brain" />
            </span>
            <span>RealMemory</span>
          </NavLink>
          <div className="workspace" title={demo ? 'Demo workspace' : 'Project this server is scoped to'}>
            <span className="workspace-avatar">{(workspace[0] ?? 'R').toUpperCase()}</span>
            <div>
              <strong className="rm-truncate">{workspace}</strong>
              <span>{demo ? 'Demo workspace' : service.data ? 'RealMemory service' : 'Local memory store'}</span>
            </div>
          </div>
          <div className="nav-label">COGNITION</div>
          <nav className="studio-nav" aria-label="Studio views">
            {STUDIO_VIEWS.map((v) => (
              <NavLink key={v.to} to={v.to} end={v.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')} aria-label={v.label}>
                <Icon name={v.icon} />
                <span>{v.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-divider" />
          <div className="nav-label">SETUP</div>
          <nav className="studio-nav" aria-label="Setup views">
            {SETUP_VIEWS.map((v) => (
              <NavLink key={v.to} to={v.to} className={({ isActive }) => (isActive ? 'active' : '')} aria-label={v.label}>
                <Icon name={v.icon} />
                <span>{v.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-divider" />
          <div className="nav-label">MEMORY SYSTEMS</div>
          <div className="memory-system-list">
            {SYSTEM_ORDER.map((k) => (
              <button key={k} type="button" data-region={k} onClick={() => goSystem(k)}>
                <span className="swatch coral" />
                {k[0].toUpperCase() + k.slice(1)}
                <span>{counts[k] === null ? '—' : counts[k]!.toLocaleString()}</span>
              </button>
            ))}
          </div>
          <div className="sidebar-divider" />
          <div className="nav-label">RECORDS</div>
          <nav className="studio-nav rm-record-nav" aria-label="Record views">
            {RECORD_VIEWS.map((v) => (
              <NavLink key={v.to} to={v.to} className={({ isActive }) => (isActive ? 'active' : '')} aria-label={v.label}>
                <Icon name={v.icon} />
                <span>{v.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="snapshot-card">
              <Icon name="snapshot" />
              <div>
                <strong>{demo ? `Snapshot ${DEMO_WORKSPACE.snapshotLabel}` : lastSnapshot ? `Snapshot ${lastSnapshot.snapshot.sha256?.slice(0, 6) ?? ''}` : 'Live store'}</strong>
                <span>{demo ? 'Experience, preserved.' : lastSnapshot ? `Frozen ${fmtDate(lastSnapshot.snapshot.takenAt)}` : 'No frozen snapshot yet'}</span>
              </div>
              <span className="snapshot-status" />
            </div>
            <a className="back-link" href="https://github.com/R3dy/RealMemory" target="_blank" rel="noreferrer">
              <picture>
                <source media="(max-width:900px)" srcSet={`${import.meta.env.BASE_URL}brand/realhax-app-icon.svg`} />
                <img src={`${import.meta.env.BASE_URL}brand/realhax-lockup-on-dark.svg`} alt="RealHax" width={120} height={39} />
              </picture>
              <span>Open source</span>
            </a>
          </div>
        </aside>

        <div className="main-column">
          <header className="topbar">
            <div className="breadcrumb">
              <span className="rm-truncate">{workspace}</span>
              <span className="crumb-slash">/</span>
              <strong>{title}</strong>
            </div>
            <div className="topbar-tools">
              <button className="search-button" type="button" onClick={() => setPaletteOpen(true)} aria-label="Search memories">
                <Icon name="search" />
                <span>Search memories</span>
                <kbd>⌘ K</kbd>
              </button>
              {demo && (
                <span className="demo-chip" title="Synthetic demonstration data, not a real memory store">
                  <i className="tiny-diamond" />
                  DEMO WORKSPACE
                </span>
              )}
              <span className="rm-records rm-source">
                <SourceMenu />
              </span>
            </div>
          </header>

          <main className={`studio-main${isRecord ? ' rm-records-main' : ''}`}>
            {isRecord ? (
              <div className="rm-records">
                <Outlet />
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
      {paletteOpen && (
        <div className="rm-records">
          <CommandPalette onClose={() => setPaletteOpen(false)} />
        </div>
      )}
    </div>
  );
}

function systemCounts(live: SystemInfo[] | null, demo: boolean): Record<SystemKey, number | null> {
  if (live) {
    const by = Object.fromEntries(live.map((s) => [s.key, s.available ? s.active : null]));
    return { episodic: by.episodic ?? 0, semantic: by.semantic ?? 0, procedural: by.procedural ?? 0, working: by.working ?? null };
  }
  if (demo) {
    const count = (k: keyof typeof SYSTEM_TYPES) => MEMORIES.filter((m) => m.status === 'active' && SYSTEM_TYPES[k].includes(m.type)).length;
    return { episodic: count('episodic'), semantic: count('semantic'), procedural: count('procedural'), working: null };
  }
  return { episodic: null, semantic: null, procedural: null, working: null };
}
