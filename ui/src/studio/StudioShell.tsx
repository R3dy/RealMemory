import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import CommandPalette from '@/components/shell/CommandPalette';
import SourceMenu from '@/components/shell/SourceMenu';
import { getDataSourceInfo, isBooting } from '@/lib/data';
import { NAV, navFor, type NavItem } from '@/lib/nav';
import { useUiStore } from '@/lib/ui-store';
import Icon from './Icon';
import { DEMO_WORKSPACE } from './demo';
import { Button, Dot, Notice, type Tone } from './kit';
import ServiceProvider from './ServiceProvider';
import { useService } from './service-context';
import './studio.css';
import './studio-extra.css';
import './ui.css';

/** The older record views keep their own design tokens inside `.rm-records`. */
const RECORD_ROUTES = new Set(['/memories', '/atlas', '/live', '/memory-health']);
const GROUP_LABEL: Record<NavItem['group'], string> = { brain: 'Brain', setup: 'Setup', more: 'More views', settings: 'Service' };
const TABS = ['/', '/projects', '/connect', '/settings'];

/**
 * The app frame. Desktop: a sidebar grouped by task (what the brain knows,
 * setup, more views, settings) with the current brain and where it runs at
 * the top. Phones: a sticky top bar with the brain, and a bottom tab bar for
 * the four everyday jobs plus a "More" sheet.
 */
export default function StudioShell() {
  return (
    <ServiceProvider>
      <Frame />
    </ServiceProvider>
  );
}

/** One reading of the service state for every status indicator in the frame. */
function serviceState(svc: ReturnType<typeof useService>): { tone: Tone; label: string; short: string } {
  if (svc.phase === 'stopped') return { tone: 'error', label: 'Service stopped', short: 'Stopped' };
  if (svc.phase === 'restarting') return { tone: 'pending', label: 'Restarting…', short: 'Restarting…' };
  // An error after a good poll means the service went away: don't keep showing the old status.
  if (svc.error) return { tone: 'error', label: 'Service not responding', short: 'Not responding' };
  if (svc.status) return svc.status.restartRequired.length ? { tone: 'warn', label: 'Restart needed', short: `Running on ${svc.host}` } : { tone: 'ok', label: 'Service running', short: `Running on ${svc.host}` };
  return { tone: 'pending', label: 'Connecting…', short: 'Connecting…' };
}

function useBrainIdentity() {
  const { dataVersion } = useUiStore();
  void dataVersion;
  const svc = useService();
  const info = getDataSourceInfo();
  const demo = info.mode !== 'live';
  const name = demo ? (info.mode === 'import' ? 'Imported file' : isBooting() ? 'RealMemory' : DEMO_WORKSPACE.name) : svc.status?.brain.brainName ?? 'RealMemory';
  let tone: Tone | 'idle' = 'idle';
  let sub = 'Demo data';
  if (demo && isBooting()) {
    tone = 'pending';
    sub = 'Connecting…';
  } else if (info.mode === 'import') sub = 'Read-only import';
  else if (!demo) {
    const st = serviceState(svc);
    tone = st.tone;
    sub = st.short;
  }
  return { demo, name, tone, sub, svc };
}

function BrainCard({ compact }: { compact?: boolean }) {
  const b = useBrainIdentity();
  return (
    <Link className="ui-brain-card" to="/settings" aria-label={`${b.name}, ${b.sub}. Open settings`} title="Brain and service settings">
      <span className="ui-avatar">{(b.name[0] ?? 'R').toUpperCase()}</span>
      <div>
        <strong>{b.name}</strong>
        <span className="ui-brain-sub">
          <Dot tone={b.tone} />
          {b.sub}
        </span>
      </div>
      {!compact && <Icon name="chevron" className="ui-chev" />}
    </Link>
  );
}

function NavEntry({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const { svc, demo } = useBrainIdentity();
  return (
    <NavLink to={item.to} end={item.to === '/'} className={({ isActive }) => `ui-nav-item${isActive ? ' active' : ''}`} onClick={onNavigate}>
      <Icon name={item.icon} />
      <span>{item.label}</span>
      {item.to === '/settings' && !demo && <span className="ui-nav-end"><Dot tone={serviceState(svc).tone} /></span>}
      {item.to === '/settings' && !demo && (svc.status?.restartRequired.length ?? 0) > 0 && <span className="sr-only">Restart needed</span>}
    </NavLink>
  );
}

function Frame() {
  const { pathname } = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const current = navFor(pathname);
  const isRecord = RECORD_ROUTES.has('/' + (pathname.split('/')[1] ?? ''));
  const { demo, svc } = useBrainIdentity();
  const moreActive = current.group === 'more' || current.to === '/memories' || current.to === '/forge' || current.to === '/lab';
  const [moreViewsOpen, setMoreViewsOpen] = useState(current.group === 'more');
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    document.title = `${current.label} · RealMemory`;
  }, [current.label]);

  useEffect(() => {
    if (current.group === 'more') setMoreViewsOpen(true);
    setMoreOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname, current.group]);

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

  const group = (g: NavItem['group']) => NAV.filter((n) => n.group === g);

  return (
    <div className="rm-studio">
      <a className="ui-skip" href="#main">Skip to content</a>
      <div className="ui-app">
        <aside className="ui-sidebar" aria-label="Main navigation">
          <Link className="ui-brand" to="/" aria-label="RealMemory home">
            <Icon name="brain" />
            <span>RealMemory</span>
          </Link>
          <BrainCard />
          <nav aria-label="Brain">
            <div className="ui-nav-group">
              <div className="ui-nav-label">Brain</div>
              {group('brain').map((n) => <NavEntry key={n.to} item={n} />)}
            </div>
          </nav>
          <nav aria-label="Setup">
            <div className="ui-nav-group">
              <div className="ui-nav-label">Setup</div>
              {group('setup').map((n) => <NavEntry key={n.to} item={n} />)}
            </div>
          </nav>
          <details className="ui-nav-more ui-nav-group" open={moreViewsOpen} onToggle={(e) => setMoreViewsOpen((e.target as HTMLDetailsElement).open)}>
            <summary className="ui-nav-item">
              <Icon name="more" />
              <span>More views</span>
              <Icon name="chevron" className="ui-chev" />
            </summary>
            <nav aria-label="More views" className="ui-nav-group">
              {group('more').map((n) => <NavEntry key={n.to} item={n} />)}
            </nav>
          </details>
          <div className="ui-sidebar-foot">
            <nav aria-label="Service" className="ui-nav-group">
              {group('settings').map((n) => <NavEntry key={n.to} item={n} />)}
            </nav>
            <div className="ui-made-by">
              <a href="https://github.com/R3dy/RealMemory" target="_blank" rel="noreferrer" aria-label="RealMemory on GitHub, an open-source tool by RealHax">
                <img src={`${import.meta.env.BASE_URL}brand/realhax-lockup-on-dark.svg`} alt="RealHax" width={78} height={25} />
              </a>
              <a href="https://github.com/R3dy/RealMemory" target="_blank" rel="noreferrer">Open source</a>
            </div>
          </div>
        </aside>

        <div className="ui-main-col">
          <header className="ui-topbar">
            <div className="ui-phone-only" style={{ flex: 1, minWidth: 0, display: 'flex' }}>
              <BrainCard compact />
            </div>
            <div className="ui-crumbs ui-desk-only">
              <span>{GROUP_LABEL[current.group]}</span>
              <span className="ui-crumb-sep" aria-hidden="true">/</span>
              <strong aria-current="page">{current.label}</strong>
            </div>
            <div className="ui-topbar-tools">
              <button className="ui-search ui-desk-only" type="button" onClick={() => setPaletteOpen(true)} aria-label="Search memories and pages" aria-keyshortcuts="Control+K Meta+K">
                <Icon name="search" />
                <span>Search memories and pages</span>
                <kbd>⌘K</kbd>
              </button>
              <button className="ui-icon-btn ui-phone-only" type="button" onClick={() => setPaletteOpen(true)} aria-label="Search">
                <Icon name="search" />
              </button>
              {demo && isBooting() ? (
                <span className="ui-status-pill ui-desk-only"><Dot tone="pending" /> Connecting…</span>
              ) : demo ? (
                <span className="rm-records rm-source">
                  <SourceMenu />
                </span>
              ) : (
                <Link className="ui-status-pill ui-desk-only" to="/settings" title="Service status">
                  <Dot tone={serviceState(svc).tone} />
                  {serviceState(svc).label}
                </Link>
              )}
            </div>
          </header>

          <main id="main" ref={mainRef} tabIndex={-1} className={`studio-main${isRecord ? ' rm-records-main' : ''}`}>
            {svc.restarted && !svc.phase && (
              <div className="ui-restarted">
                <Notice tone="info" title="RealMemory restarted" action={<Button size="sm" variant="primary" onClick={() => window.location.reload()}>Reload</Button>}>
                  Reload this page to keep making changes.
                </Notice>
              </div>
            )}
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

      <nav className="ui-tabbar" aria-label="Main">
        {TABS.map((to) => {
          const n = NAV.find((x) => x.to === to)!;
          const active = current.to === to;
          return (
            <Link key={to} to={to} className={`ui-tab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
              <Icon name={n.icon} />
              <span>{to === '/connect' ? 'Connect' : n.label}</span>
            </Link>
          );
        })}
        <button type="button" className={`ui-tab${moreActive ? ' active' : ''}`} onClick={() => setMoreOpen(true)} aria-haspopup="dialog" aria-expanded={moreOpen}>
          <Icon name="more" />
          <span>More</span>
        </button>
      </nav>
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} />

      {paletteOpen && (
        <div className="rm-records">
          <CommandPalette onClose={() => setPaletteOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** Phone "More" sheet: everything not in the tab bar. */
function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  const items = (keys: string[]) => keys.map((k) => NAV.find((n) => n.to === k)!);
  return (
    <dialog
      ref={ref}
      className="ui-sheet"
      aria-label="More"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close();
      }}
    >
      <div className="ui-sheet-grip" aria-hidden="true" />
      <div className="ui-sheet-head">
        <h2>More</h2>
        <button type="button" className="ui-icon-btn" onClick={() => ref.current?.close()} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      <div className="ui-nav-label">Brain</div>
      <div className="ui-nav-group">{items(['/memories', '/forge', '/lab']).map((n) => <NavEntry key={n.to} item={n} onNavigate={onClose} />)}</div>
      <div className="ui-nav-label">More views</div>
      <div className="ui-nav-group">{items(['/atlas', '/live', '/memory-health']).map((n) => <NavEntry key={n.to} item={n} onNavigate={onClose} />)}</div>
      <div className="ui-made-by" style={{ marginTop: 16 }}>
        <img src={`${import.meta.env.BASE_URL}brand/realhax-lockup-on-dark.svg`} alt="RealHax" width={78} height={25} />
        <a href="https://github.com/R3dy/RealMemory" target="_blank" rel="noreferrer">Open source on GitHub</a>
      </div>
    </dialog>
  );
}
