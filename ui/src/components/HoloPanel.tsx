import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Card with an optional titled header (RealHax Workspace card anatomy).
 * Variants: `solid` (drawers, raised shadow), `ghost` (floats over the graph), default flat.
 */
export default function HoloPanel({
  title,
  led = false,
  collapsible = false,
  defaultCollapsed = false,
  variant = 'default',
  corners = true,
  className,
  headerRight,
  children,
}: {
  title?: string;
  led?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  variant?: 'default' | 'solid' | 'ghost';
  corners?: boolean;
  className?: string;
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  return (
    <section
      className={cn(
        'holo-panel',
        variant === 'solid' && 'holo-panel-solid',
        variant === 'ghost' && 'holo-panel-ghost',
        corners && 'holo-corners',
        className,
      )}
    >
      {title && (
        <header className="relative z-10 flex min-h-[48px] items-center gap-2.5 border-b border-panel-border px-4 py-2.5">
          {led && <span className="h-[2px] w-4 rounded-full bg-arc" />}
          <h2 className="font-display text-[15px] font-semibold text-hi">{title}</h2>
          <div className="ml-auto flex items-center gap-2">
            {headerRight}
            {collapsible && (
              <button
                type="button"
                aria-label={collapsed ? 'Expand panel' : 'Collapse panel'}
                onClick={() => setCollapsed((c) => !c)}
                className="grid h-7 w-7 place-items-center rounded-md text-dim transition-colors hover:bg-raise hover:text-hi"
              >
                <ChevronDown
                  size={14}
                  className={cn('transition-transform duration-300', collapsed && '-rotate-90')}
                />
              </button>
            )}
          </div>
        </header>
      )}
      <div className={cn('relative z-10', title && collapsed && 'hidden')}>{children}</div>
    </section>
  );
}
