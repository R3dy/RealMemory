import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, CornerDownLeft, Hexagon, Search } from 'lucide-react';
import { useMemories } from '@/lib/use-memories';
import { NAV_ITEMS } from '@/lib/nav';
import { NO_DOMAIN } from '@/lib/field-layout';
import { TYPE_COLOR, TYPE_LABEL, headlineOf } from '@/lib/memory-model';
import { cn } from '@/lib/utils';

type Item =
  | { kind: 'memory'; id: string; title: string; sub: string; color: string }
  | { kind: 'domain'; id: string; title: string; sub: string }
  | { kind: 'page'; id: string; title: string; sub: string };

/** ⌘K: jump to any memory, domain or screen. */
export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const { memories } = useMemories();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const items = useMemo<Item[]>(() => {
    const needle = q.trim().toLowerCase();
    const domains = new Map<string, number>();
    for (const m of memories) domains.set(m.domain || NO_DOMAIN, (domains.get(m.domain || NO_DOMAIN) ?? 0) + 1);
    const domainItems: Item[] = [...domains.entries()]
      .filter(([d]) => !needle || d.includes(needle))
      .sort((a, b) => b[1] - a[1])
      .slice(0, needle ? 4 : 3)
      .map(([d, n]) => ({ kind: 'domain', id: d, title: d, sub: `${n} memories · show in the atlas` }));
    const memItems: Item[] = memories
      .filter((m) => {
        if (!needle) return m.status === 'active';
        return `${m.content} ${m.tags.join(' ')} ${m.domain ?? ''} ${m.id}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 7)
      .map((m) => ({
        kind: 'memory',
        id: m.id,
        title: headlineOf(m),
        sub: `${TYPE_LABEL[m.type]}${m.domain ? ` · ${m.domain}` : ''} · weight ${m.weight.toFixed(2)}`,
        color: TYPE_COLOR[m.type],
      }));
    const pageItems: Item[] = NAV_ITEMS.filter((n) => !needle || n.label.toLowerCase().includes(needle) || n.title.toLowerCase().includes(needle)).map(
      (n) => ({ kind: 'page', id: n.to, title: n.title, sub: 'Go to screen' }),
    );
    return [...memItems, ...domainItems, ...(needle ? pageItems : pageItems.slice(0, 0))];
  }, [memories, q]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    if (it.kind === 'memory') navigate(`/memories/${it.id}`);
    else if (it.kind === 'domain') navigate(`/atlas?domain=${encodeURIComponent(it.id)}`);
    else navigate(it.id);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-[rgba(5,7,9,0.66)] px-3 pt-[12vh] backdrop-blur-[3px]" onMouseDown={onClose}>
      <div
        className="rm-glass w-full max-w-[640px] overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Search memories"
      >
        <div className="flex items-center gap-3 border-b border-[rgba(205,215,220,0.08)] px-4">
          <Search size={17} className="text-faint" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(items.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Enter') run(items[active]);
            }}
            placeholder="Search what your agent remembers…"
            className="h-14 flex-1 bg-transparent text-[16px] text-hi outline-none placeholder:text-faint"
          />
          <span className="rm-kbd">esc</span>
        </div>
        <ul className="max-h-[56vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-8 text-center text-[14px] text-dim">Nothing matches “{q}”.</li>}
          {items.map((it, i) => (
            <li key={`${it.kind}:${it.id}`}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => run(it)}
                className={cn('flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left', i === active ? 'bg-[#1a1f27]' : '')}
              >
                {it.kind === 'memory' ? (
                  <i className="h-2.5 w-2.5 shrink-0 rotate-45 rounded-[2px]" style={{ background: it.color }} />
                ) : it.kind === 'domain' ? (
                  <Hexagon size={14} className="shrink-0 text-red" />
                ) : (
                  <ArrowRight size={14} className="shrink-0 text-faint" />
                )}
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate text-[14px]', it.kind === 'domain' ? 'rm-mono uppercase tracking-[0.08em] text-hi' : 'text-hi')}>{it.title}</span>
                  <span className="block truncate text-[12px] text-faint">{it.sub}</span>
                </span>
                {i === active && <CornerDownLeft size={14} className="shrink-0 text-faint" />}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-4 border-t border-[rgba(205,215,220,0.08)] px-4 py-2.5 text-[11.5px] text-faint">
          <span><span className="rm-kbd">↑</span> <span className="rm-kbd">↓</span> move</span>
          <span><span className="rm-kbd">↵</span> open</span>
          <span className="ml-auto rm-mono uppercase tracking-[0.14em]">{memories.length} memories</span>
        </div>
      </div>
    </div>
  );
}
