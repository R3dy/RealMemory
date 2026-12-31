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
const RECORD_ROUTES = new Set(['/memories', '/atlas']);
/** Pages whose numbers are counted from the memories this app has loaded. */
const COUNTING_ROUTES = new Set(['', 'memories', 'atlas', 'live', 'memory-health', 'projects', 'forge']);
const GROUP_LABEL: Record<NavItem['group'], string> = { brain: 'Brain', setup: 'Setup', more: 'More views', settings: 'Service' };

/**
 * The app frame. Desktop: a sidebar grouped by task (what the brain knows,
 * setup, more views, settings) with the current brain and where it runs at
 * the top. Narrow screens: a compact top bar (menu, current page, brain and
 * its state, search) and the same navigation in a drawer.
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

function BrainCard({ onNavigate }: { onNavigate?: () => void }) {
  const b = useBrainIdentity();
  return (
    <Link className="ui-brain-card" to="/settings" aria-label={`${b.name}, ${b.sub}. Open settings`} title="Brain and service settings" onClick={onNavigate}>
      <span className={`ui-avatar is-${b.tone}`} aria-hidden="true"><Icon name="brain" /></span>
      <div>
        <strong>{b.name}</strong>
        <span className="ui-brain-sub">
          <Dot tone={b.tone} />
          <span>{b.sub}</span>
        </span>
      </div>
      <Icon name="chevron" className="ui-chev" />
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const current = navFor(pathname);
  const isRecord = RECORD_ROUTES.has('/' + (pathname.split('/')[1] ?? ''));
  const b = useBrainIdentity();
  const { demo, svc } = b;
  const countsMemories = COUNTING_ROUTES.has(pathname.split('/')[1] ?? '');
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    document.title = `${current.label} · RealMemory`;
  }, [current.label]);

  // New page: start at the top (desktop scrolls the content column, phones the document).
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [pathname]);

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

  return (
    <div className="rm-studio">
      <a className="ui-skip" href="#main">Skip to content</a>
      <div className="ui-app">
        <aside className="ui-sidebar" aria-label="Main navigation">
          <SidebarBody group={current.group} />
        </aside>

        <div className="ui-main-col">
          <header className="ui-topbar">
            <button className="ui-icon-btn ui-compact-only" type="button" onClick={() => setDrawerOpen(true)} aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={drawerOpen} aria-controls="ui-drawer">
              <Icon name="menu" />
            </button>
            <div className="ui-compact-title ui-compact-only">
              <strong aria-current="page">{current.label}</strong>
              <Link to="/settings" className="ui-compact-brain" aria-label={`${b.name}, ${b.sub}. Open settings`}>
                <Dot tone={b.tone} />
                <span>{b.name}</span>
                <span className="ui-compact-sub">· {b.sub}</span>
              </Link>
            </div>
            <div className="ui-crumbs ui-wide-only">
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
              <button className="ui-icon-btn ui-phone-only" type="button" onClick={() => setPaletteOpen(true)} aria-label="Search memories and pages">
                <Icon name="search" />
              </button>
              {demo && isBooting() ? (
                <span className="ui-status-pill ui-desk-only"><Dot tone="pending" /> Connecting…</span>
              ) : demo ? (
                <span className="ui-desk-only">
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

          <main id="main" ref={mainRef} tabIndex={-1} className={`studio-main${isRecord ? ' rm-records-main' : ''} is-stage`}>
            {svc.restarted && !svc.phase && (
              <div className="ui-restarted">
                <Notice tone="info" title="RealMemory restarted" action={<Button size="sm" variant="primary" onClick={() => window.location.reload()}>Reload</Button>}>
                  Reload this page to keep making changes.
                </Notice>
              </div>
            )}
            {countsMemories && <LoadLimitNotice />}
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

      <NavDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} group={current.group} demo={demo} />

      {paletteOpen && (
        <CommandPalette onClose={() => setPaletteOpen(false)} />
      )}
    </div>
  );
}

/** A brain bigger than one load: say so, because every count on the page covers only the loaded part. */
function LoadLimitNotice() {
  const { total, nodeCount } = getDataSourceInfo();
  if (!total || total <= nodeCount) return null;
  return (
    <div className="ui-restarted">
      <Notice tone="warn" title={`Showing ${nodeCount.toLocaleString()} of ${total.toLocaleString()} memories`}>
        These are the strongest ones. Lists, search and counts on this page leave out the rest; agents still recall all of them.
      </Notice>
    </div>
  );
}

/** Brand, brain, grouped navigation and footer: the sidebar on wide screens, the drawer on narrow ones. */
function SidebarBody({ group: currentGroup, onNavigate, drawer }: { group: NavItem['group']; onNavigate?: () => void; drawer?: boolean }) {
  const group = (g: NavItem['group']) => NAV.filter((n) => n.group === g);
  const [moreViewsOpen, setMoreViewsOpen] = useState(drawer || currentGroup === 'more');
  // Following a link into "More views" opens the group so the active page stays visible.
  const [seenGroup, setSeenGroup] = useState(currentGroup);
  if (seenGroup !== currentGroup) {
    setSeenGroup(currentGroup);
    if (currentGroup === 'more') setMoreViewsOpen(true);
  }
  return (
    <>
      {!drawer && (
        <Link className="ui-brand" to="/" aria-label="RealMemory home" onClick={onNavigate}>
          <Icon name="brain" />
          <span>RealMemory</span>
        </Link>
      )}
      <BrainCard onNavigate={onNavigate} />
      <nav aria-label="Brain">
        <div className="ui-nav-group">
          <div className="ui-nav-label">Brain</div>
          {group('brain').map((n) => <NavEntry key={n.to} item={n} onNavigate={onNavigate} />)}
        </div>
      </nav>
      <nav aria-label="Setup">
        <div className="ui-nav-group">
          <div className="ui-nav-label">Setup</div>
          {group('setup').map((n) => <NavEntry key={n.to} item={n} onNavigate={onNavigate} />)}
        </div>
      </nav>
      <details className="ui-nav-more ui-nav-group" open={moreViewsOpen} onToggle={(e) => setMoreViewsOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="ui-nav-item">
          <Icon name="more" />
          <span>More views</span>
          <Icon name="chevron" className="ui-chev" />
        </summary>
        <nav aria-label="More views" className="ui-nav-group">
          {group('more').map((n) => <NavEntry key={n.to} item={n} onNavigate={onNavigate} />)}
        </nav>
      </details>
      <div className="ui-sidebar-foot">
        <nav aria-label="Service" className="ui-nav-group">
          {group('settings').map((n) => <NavEntry key={n.to} item={n} onNavigate={onNavigate} />)}
        </nav>
        <div className="ui-made-by">
          <a href="https://github.com/R3dy/RealMemory" target="_blank" rel="noreferrer" aria-label="RealMemory on GitHub, an open-source tool by RealHax">
            <img src={`${import.meta.env.BASE_URL}brand/realhax-lockup-on-dark.svg`} alt="RealHax" width={78} height={25} />
          </a>
          <a href="https://github.com/R3dy/RealMemory" target="_blank" rel="noreferrer">Open source</a>
        </div>
      </div>
    </>
  );
}

/**
 * Narrow screens: the sidebar as a modal drawer from the left. Native
 * <dialog> gives focus trapping, Esc to close and an inert page behind it.
 */
function NavDrawer({ open, onClose, group, demo }: { open: boolean; onClose: () => void; group: NavItem['group']; demo: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      d.querySelector<HTMLElement>('.ui-drawer-close')?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      id="ui-drawer"
      className="ui-drawer"
      aria-label="Navigation"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close();
      }}
    >
      <div className="ui-drawer-inner">
        <div className="ui-drawer-head">
          <Link className="ui-brand" to="/" aria-label="RealMemory home" onClick={() => ref.current?.close()}>
            <Icon name="brain" />
            <span>RealMemory</span>
          </Link>
          <button type="button" className="ui-icon-btn ui-drawer-close" onClick={() => ref.current?.close()} aria-label="Close navigation">
            <Icon name="close" />
          </button>
        </div>
        {demo && (
          <div className="ui-drawer-source">
            <SourceMenu />
          </div>
        )}
        {open && <SidebarBody group={group} drawer onNavigate={() => ref.current?.close()} />}
      </div>
    </dialog>
  );
}
