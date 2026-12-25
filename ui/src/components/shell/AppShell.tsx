import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { Github, Search } from 'lucide-react';
import { NAV_ITEMS } from '@/lib/nav';
import SourceMenu from './SourceMenu';
import CommandPalette from './CommandPalette';

/**
 * App frame: a slim top bar (brand, four destinations, search, data source)
 * and a bottom tab bar on phones. Pages own everything below the bar.
 */
export default function AppShell() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Version comes from the backend /version route (single source: src/version.ts).
  const [version, setVersion] = useState('');
  useEffect(() => {
    let alive = true;
    fetch('/version')
      .then((r) => r.json())
      .then((d: { version?: string }) => {
        if (alive && typeof d.version === 'string') setVersion(d.version);
      })
      .catch(() => {
        /* demo / static hosting: no version suffix */
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, [contenteditable]');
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
    <div className="min-h-[100dvh] bg-bg">
      <header className="rm-topbar">
        <NavLink to="/" className="flex shrink-0 items-center gap-2.5" aria-label="RealMemory home">
          <img src={`${import.meta.env.BASE_URL}brand/realhax-app-icon.svg`} alt="" width={30} height={30} className="rounded-[8px]" />
          <span className="flex flex-col leading-none">
            <span className="rm-display text-[18px] tracking-[-0.04em]">RealMemory</span>
            <span className="rm-mono mt-[3px] text-[9.5px] uppercase tracking-[0.2em] text-faint">by RealHax{version ? ` · v${version}` : ''}</span>
          </span>
        </NavLink>

        <nav className="rm-nav mx-auto hidden md:flex" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'}>
              <item.icon size={15} strokeWidth={1.8} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2 md:ml-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-9 w-[210px] items-center gap-2 rounded-[10px] border border-line-2 bg-[#0e1116] px-3 text-[13px] text-faint transition-colors hover:border-[#454c57] hover:text-steel lg:flex"
          >
            <Search size={14} />
            Search memories
            <span className="rm-kbd ml-auto">⌘K</span>
          </button>
          <button type="button" onClick={() => setPaletteOpen(true)} className="rm-icon-btn lg:hidden" aria-label="Search memories">
            <Search size={16} />
          </button>
          <SourceMenu />
          <a
            href="https://github.com/R3dy/RealMemory"
            target="_blank"
            rel="noreferrer"
            className="rm-icon-btn hidden sm:inline-grid"
            aria-label="RealMemory on GitHub"
            title="Open source on GitHub"
          >
            <Github size={16} />
          </a>
        </div>
      </header>

      <main className="pt-[var(--topbar)]">
        <Outlet />
      </main>

      <nav className="rm-tabbar md:hidden" aria-label="Primary">
        {NAV_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'}>
            <item.icon size={20} strokeWidth={1.7} />
            {item.label}
          </NavLink>
        ))}
      </nav>

      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}
