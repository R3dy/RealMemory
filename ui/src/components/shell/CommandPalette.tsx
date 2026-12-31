import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Cell } from '@/components/viz/Cell';
import Icon from '@/studio/Icon';
import { useMemories } from '@/lib/use-memories';
import { NAV_ITEMS } from '@/lib/nav';
import { NO_PROJECT, countProjects, projectLabel } from '@/lib/projects';
import { TYPE_LABEL, headlineOf } from '@/lib/memory-model';
import type { Memory } from '@/lib/data';
import './palette.css';

type Item =
  | { kind: 'memory'; id: string; title: string; sub: string; m: Memory }
  | { kind: 'project'; id: string; title: string; sub: string }
  | { kind: 'page'; id: string; title: string; sub: string };

/** ⌘K: jump to any memory, project or screen. */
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
    const projectItems: Item[] = countProjects(memories)
      .filter((p) => !needle || (p.name || NO_PROJECT).toLowerCase().includes(needle))
      .slice(0, needle ? 4 : 3)
      .map((p) => ({ kind: 'project', id: p.name, title: p.name || NO_PROJECT, sub: `Project · ${p.count} ${p.count === 1 ? 'memory' : 'memories'} · show on the map` }));
    const memItems: Item[] = memories
      .filter((m) => {
        if (!needle) return m.status === 'active';
        return `${m.content} ${m.tags.join(' ')} ${projectLabel(m)} ${m.domain ?? ''} ${m.id}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 7)
      .map((m) => ({
        kind: 'memory',
        id: m.id,
        title: headlineOf(m),
        sub: `${TYPE_LABEL[m.type]} · ${projectLabel(m)}${m.status === 'archived' ? ' · archived' : ''} · ${m.accessCount ? `recalled ${m.accessCount}×` : 'never recalled'}`,
        m,
      }));
    const pageItems: Item[] = NAV_ITEMS.filter((n) => !needle || n.label.toLowerCase().includes(needle) || n.title.toLowerCase().includes(needle)).map(
      (n) => ({ kind: 'page', id: n.to, title: n.title, sub: 'Go to screen' }),
    );
    return [...memItems, ...projectItems, ...(needle ? pageItems : pageItems.slice(0, 0))];
  }, [memories, q]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    if (it.kind === 'memory') navigate(`/memories/${it.id}`);
    else if (it.kind === 'project') navigate(`/atlas?project=${encodeURIComponent(it.id)}`);
    else navigate(it.id);
  };

  const count = memories.filter((m) => m.status === 'active').length;
  return (
    <div className="cp" onMouseDown={onClose}>
      <div className="cp-box" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Search memories">
        <div className="cp-ask">
          <Icon name="search" />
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
            placeholder="Search memories, projects and pages"
            enterKeyHint="go"
            autoComplete="off"
          />
          <button type="button" onClick={onClose} aria-label="Close search">
            <Icon name="close" />
          </button>
        </div>
        <ul>
          {items.length === 0 && <li className="cp-none">Nothing matches “{q}”.</li>}
          {items.map((it, i) => (
            <li key={`${it.kind}:${it.id}`}>
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => run(it)} className={i === active ? 'is-on' : ''}>
                {it.kind === 'memory' ? (
                  <Cell id={it.m.id} uses={it.m.accessCount} strength={it.m.weight} off={it.m.status === 'archived'} size={32} />
                ) : (
                  <span className="cp-mark">
                    <Icon name={it.kind === 'project' ? 'folder' : 'chevron'} />
                  </span>
                )}
                <span>
                  <strong>{it.title}</strong>
                  <small>{it.sub}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="cp-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>esc</kbd> close
          </span>
          <span>{count.toLocaleString()} memories</span>
        </p>
      </div>
    </div>
  );
}
