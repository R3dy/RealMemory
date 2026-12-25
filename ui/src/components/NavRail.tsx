import { NavLink } from 'react-router';
import { cn } from '@/lib/utils';
import { NAV_ITEMS } from '@/lib/nav';


/**
 * Primary navigation, built like the RealHax Lab Workspace rail: an 84px
 * column with the RealHax mark on top and labelled icons below. The active
 * item gets a red-tinted icon pill. On phones it becomes a bottom bar.
 */
export default function NavRail() {
  return (
    <nav
      aria-label="Primary"
      className="z-40 flex shrink-0 items-stretch md:h-full border-t border-panel-border bg-void md:w-[84px] md:flex-col md:items-center md:gap-1.5 md:border-r md:border-t-0 md:py-3"
    >
      <a
        href="https://github.com/R3dy/RealMemory"
        target="_blank"
        rel="noreferrer"
        title="RealMemory on GitHub"
        className="mb-3 hidden md:block"
      >
        <img src="/brand/realhax-app-icon.svg" alt="RealHax" className="h-9 w-9 rounded-[9px]" />
      </a>
      <ul className="flex flex-1 md:w-full md:flex-none md:flex-col md:gap-1">
        {NAV_ITEMS.map((item) => (
          <li key={item.to} className="flex flex-1">
            <NavLink
              to={item.to}
              end={item.to === '/'}
              title={item.title}
              className={({ isActive }) =>
                cn(
                  'group grid flex-1 content-center justify-items-center gap-[3px] px-0.5 py-1.5 text-center transition-colors md:min-h-[64px]',
                  isActive ? 'text-hi' : 'text-dim hover:text-mid',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'grid h-[30px] w-14 place-items-center rounded-full transition-colors',
                      isActive ? 'bg-[rgba(250,47,76,0.16)] text-arc' : 'group-hover:bg-raise',
                    )}
                  >
                    <item.icon size={19} strokeWidth={1.8} />
                  </span>
                  <span className="text-[12px] font-semibold tracking-[0.01em]">{item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
