import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowLeft, BrainCircuit, Search, SlidersHorizontal, X } from 'lucide-react';
import { ActionSheet, SheetOption, SheetSection } from '@/components/mobile/ActionSheet';
import MemoryDossier from '@/components/memory/MemoryDossier';
import { Hex, WeightBar } from '@/components/memory/parts';
import { getMemory, type Memory, type MemoryType } from '@/lib/data';
import { NO_DOMAIN } from '@/lib/field-layout';
import { TYPE_COLOR, TYPE_LABEL, TYPE_ORDER, daysUntilArchive, headlineOf, isRecent, relativeTime, strengthOf, type Strength } from '@/lib/memory-model';
import { useMemories } from '@/lib/use-memories';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

type SortKey = 'strongest' | 'newest' | 'used' | 'fading';

/** Search and filters survive opening a memory and coming back (and a reload), per tab. */
function useSessionState<T>(key: string, initial: T, encode: (v: T) => unknown = (v) => v, decode: (raw: unknown) => T = (r) => r as T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw === null ? initial : decode(JSON.parse(raw));
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(encode(value)));
    } catch {
      // private mode / quota: filters just won't persist
    }
  }, [key, value, encode]);
  return [value, setValue] as const;
}
const encodeSet = (v: Set<MemoryType>) => [...v];
const decodeSet = (r: unknown) => new Set(Array.isArray(r) ? (r as MemoryType[]) : []);
const SCROLL_KEY = 'rm.memories.scroll';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'strongest', label: 'Strongest' },
  { key: 'newest', label: 'Newest' },
  { key: 'used', label: 'Most used' },
  { key: 'fading', label: 'Fading soonest' },
];

/**
 * LIBRARY: a reading view. The list on the left, one memory read in full on
 * the right, like a mail client. On phones the two become separate screens.
 */
export default function Memories() {
  const { memories } = useMemories();
  const { id } = useParams();
  const navigate = useNavigate();
  // The list and the record sit side by side only from 1024px; below that the
  // record opens as its own screen so neither column is squeezed.
  const isMobile = useIsMobile(1024);
  // Phones keep search and strength in view and move kinds, domain and sort into a sheet.
  const isPhone = useIsMobile();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const location = useLocation();
  const [q, setQ] = useSessionState('rm.memories.q', '');
  const [strength, setStrength] = useSessionState<'all' | Strength>('rm.memories.strength', 'all');
  const [types, setTypes] = useSessionState<Set<MemoryType>>('rm.memories.types', new Set(), encodeSet, decodeSet);
  const [domain, setDomain] = useSessionState<string>('rm.memories.domain', 'all');
  const [sort, setSort] = useSessionState<SortKey>('rm.memories.sort', 'strongest');
  const listRef = useRef<HTMLDivElement>(null);

  const domains = useMemo(() => {
    const c = new Map<string, number>();
    for (const m of memories) c.set(m.domain || NO_DOMAIN, (c.get(m.domain || NO_DOMAIN) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [memories]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = memories.filter((m) => {
      if (strength !== 'all' && strengthOf(m) !== strength) return false;
      if (types.size && !types.has(m.type)) return false;
      if (domain !== 'all' && (m.domain || NO_DOMAIN) !== domain) return false;
      if (needle && !`${m.content} ${m.tags.join(' ')} ${m.domain ?? ''} ${m.id}`.toLowerCase().includes(needle)) return false;
      return true;
    });
    const fade = (m: Memory) => daysUntilArchive(m) ?? Infinity;
    out.sort((a, b) =>
      sort === 'newest'
        ? b.createdAt.localeCompare(a.createdAt)
        : sort === 'used'
          ? b.accessCount - a.accessCount
          : sort === 'fading'
            ? fade(a) - fade(b)
            : b.weight - a.weight,
    );
    return out;
  }, [memories, q, strength, types, domain, sort]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: memories.length, strong: 0, stable: 0, fading: 0, archived: 0 };
    for (const m of memories) c[strengthOf(m)]++;
    return c;
  }, [memories]);

  // desktop: always show something on the right
  useEffect(() => {
    if (!id && window.matchMedia('(min-width: 1024px)').matches && list.length) navigate(`/memories/${list[0].id}`, { replace: true });
  }, [id, list, navigate]);

  const selected = id ? getMemory(id) : undefined;
  const filtersOn = q || strength !== 'all' || types.size || domain !== 'all';

  const reset = () => {
    setQ('');
    setStrength('all');
    setTypes(new Set());
    setDomain('all');
  };

  // Phone: the list scrolls with the page. Remember where it was before opening a
  // memory, and put it back on return, so the reader keeps their place.
  const showDetail = isMobile && !!selected;
  const openMemory = (mid: string) => {
    if (isMobile) {
      try {
        sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
      } catch {
        // ignore
      }
    }
    navigate(`/memories/${mid}`, { state: { fromList: true } });
  };
  const backToList = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1);
    else navigate('/memories');
  };
  useLayoutEffect(() => {
    if (!isMobile) return;
    if (showDetail) {
      window.scrollTo({ top: 0 });
      return;
    }
    const y = Number(sessionStorage.getItem(SCROLL_KEY) ?? 0);
    if (y > 0) window.scrollTo({ top: y });
  }, [isMobile, showDetail, id]);

  // phone: detail is its own screen
  if (showDetail && selected) {
    return (
      <div className="safe-bottom bg-bg">
        <div className="sticky top-[var(--topbar)] z-20 flex items-center gap-2 border-b border-line bg-[rgba(9,11,14,0.94)] px-3 py-2 backdrop-blur">
          <button type="button" onClick={backToList} className="rm-btn rm-btn-quiet h-11 px-2 text-[15px]">
            <ArrowLeft size={18} /> Back to list
          </button>
          <Link to={`/atlas?m=${selected.id}`} className="rm-btn rm-btn-quiet ml-auto h-11 px-2 text-[14px]">
            <BrainCircuit size={16} /> On the map
          </Link>
        </div>
        <div className="px-4 pb-10 pt-5">
          <MemoryDossier memory={selected} onOpenMemory={(mid) => navigate(`/memories/${mid}`, { state: location.state })} foldDetails={isPhone} />
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 bg-bg lg:h-[calc(100dvh-var(--topbar))] lg:grid-cols-[minmax(360px,440px)_1fr]">
      {/* list */}
      <section className="flex min-h-0 flex-col border-line lg:border-r">
        <div className="shrink-0 px-4 pb-4 pt-5 lg:px-5 lg:pt-6">
          <p className="rm-eyebrow">Library</p>
          <h1 className="rm-display mt-3 text-[28px] sm:text-[34px]">
            Everything it remembers<span className="dot">.</span>
          </h1>
          <label className="relative mt-5 flex items-center">
            <Search size={15} className="pointer-events-none absolute left-3 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search text, tags, IDs" className="rm-input h-11 pl-9 text-[16px] lg:h-auto lg:text-[14px]" aria-label="Search memories" type="search" enterKeyHint="search" />
            {q && (
              <button type="button" onClick={() => setQ('')} className="absolute right-2 text-faint hover:text-hi" aria-label="Clear search">
                <X size={15} />
              </button>
            )}
          </label>

          <div className="rm-seg mt-3 flex w-full" role="group" aria-label="Strength">
            {(['all', 'strong', 'stable', 'fading', 'archived'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={strength === s} onClick={() => setStrength(s)} className="flex-1 px-1 capitalize">
                {s} <span className="rm-mono hidden text-[10.5px] text-faint sm:inline">{counts[s]}</span>
              </button>
            ))}
          </div>

          {isPhone ? (
            <>
              <button
                type="button"
                onClick={() => setFiltersOpen(true)}
                aria-haspopup="dialog"
                className="mt-2 flex h-11 w-full items-center gap-2 rounded-[12px] border border-[rgba(205,215,220,0.12)] bg-[#161c23] px-3 text-left text-[14px] text-hi"
              >
                <SlidersHorizontal size={16} className="shrink-0 text-dim" />
                <span className="shrink-0">Filters and sort</span>
                <span className="ml-auto truncate text-[13px] text-dim">
                  {SORTS.find((x) => x.key === sort)?.label}
                </span>
              </button>
              {(types.size > 0 || domain !== 'all') && (
                <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 no-scrollbar" aria-label="Active filters">
                  {[...types].map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="rm-active-chip"
                      aria-label={`Remove ${TYPE_LABEL[t]}`}
                      onClick={() =>
                        setTypes((prev) => {
                          const n = new Set(prev);
                          n.delete(t);
                          return n;
                        })
                      }
                    >
                      {TYPE_LABEL[t]}
                      <X size={14} />
                    </button>
                  ))}
                  {domain !== 'all' && (
                    <button type="button" className="rm-active-chip" aria-label={`Remove ${domain}`} onClick={() => setDomain('all')}>
                      {domain}
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
          <div className="mt-3 flex flex-wrap gap-1.5 pb-1 lg:flex-nowrap lg:overflow-x-auto lg:no-scrollbar" role="group" aria-label="Kinds">
              {TYPE_ORDER.map((t) => {
                const on = types.has(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setTypes((prev) => {
                        const n = new Set(prev);
                        if (n.has(t)) n.delete(t);
                        else n.add(t);
                        return n;
                      })
                    }
                    className={cn('rm-chip h-[36px] shrink-0 font-sans text-[13px] lg:h-[30px] lg:text-[12px] tracking-normal transition-colors', on ? 'border-[#4a525d] bg-[#1c2129] text-hi' : 'text-dim hover:text-hi')}
                  >
                    <i style={{ background: TYPE_COLOR[t], borderRadius: 2, transform: 'rotate(45deg)' }} />
                    {TYPE_LABEL[t]}
                  </button>
                );
              })}
            </div>
  
            <div className="mt-3 flex items-center gap-2">
              <select value={domain} onChange={(e) => setDomain(e.target.value)} className="rm-input h-[44px] w-auto min-w-0 flex-1 cursor-pointer text-[16px] lg:h-[34px] lg:text-[13px]" aria-label="Domain">
                <option value="all">All domains</option>
                {domains.map(([d, n]) => (
                  <option key={d} value={d}>
                    {d} ({n})
                  </option>
                ))}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="rm-input h-[44px] w-auto min-w-0 flex-1 cursor-pointer text-[16px] lg:h-[34px] lg:text-[13px]" aria-label="Sort">
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            </>
          )}

          <div className="mt-4 flex items-center justify-between">
            <span className="rm-label">{list.length} shown</span>
            {filtersOn ? (
              <button type="button" onClick={reset} className="rm-mono text-[10.5px] uppercase tracking-[0.14em] text-red-soft hover:text-hi">
                Clear filters
              </button>
            ) : null}
          </div>
        </div>

        <div ref={listRef} className="safe-bottom border-t border-line lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pb-0">
          {list.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <Hex size={28} fill="#252a34" className="mx-auto" />
              <p className="mt-4 text-[15px] text-hi">Nothing matches</p>
              <button type="button" onClick={reset} className="rm-btn mt-4">
                Clear filters
              </button>
            </div>
          ) : (
            <ul>
              {list.map((m) => (
                <Row key={m.id} m={m} active={m.id === id} onClick={() => openMemory(m.id)} sort={sort} />
              ))}
            </ul>
          )}
        </div>
      </section>

      {isPhone && (
        <ActionSheet
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          title="Filters and sort"
          footer={
            <>
              {filtersOn ? (
                <button type="button" className="rm-btn h-12 justify-center text-[15px]" onClick={reset}>
                  Clear
                </button>
              ) : null}
              <button type="button" className="rm-btn rm-btn-primary h-12 justify-center text-[15px] text-[#131A20]" onClick={() => setFiltersOpen(false)}>
                Show {list.length} {list.length === 1 ? 'memory' : 'memories'}
              </button>
            </>
          }
        >
          <SheetSection title="Sort by">
            {SORTS.map((x) => (
              <SheetOption key={x.key} selected={sort === x.key} onSelect={() => setSort(x.key)} title={x.label} />
            ))}
          </SheetSection>
          <SheetSection title="Kinds" multi>
            {TYPE_ORDER.map((t) => (
              <SheetOption
                key={t}
                multi
                selected={types.has(t)}
                onSelect={() =>
                  setTypes((prev) => {
                    const n = new Set(prev);
                    if (n.has(t)) n.delete(t);
                    else n.add(t);
                    return n;
                  })
                }
                title={
                  <span className="rm-type text-[15px] text-[#e6ecf0]">
                    <i style={{ background: TYPE_COLOR[t] }} />
                    {TYPE_LABEL[t]}
                  </span>
                }
                right={<span className="rm-mono text-[12px] text-faint">{memories.filter((m) => m.type === t).length}</span>}
              />
            ))}
          </SheetSection>
          {domains.length > 1 && (
            <SheetSection title="Domain">
              <SheetOption selected={domain === 'all'} onSelect={() => setDomain('all')} title="All domains" />
              {domains.map(([d, n]) => (
                <SheetOption key={d} selected={domain === d} onSelect={() => setDomain(d)} title={<span className="rm-mono text-[13px] uppercase tracking-[0.08em]">{d}</span>} right={<span className="rm-mono text-[12px] text-faint">{n}</span>} />
              ))}
            </SheetSection>
          )}
        </ActionSheet>
      )}

      {/* reading pane */}
      <section className="hidden min-h-0 overflow-y-auto lg:block">
        {selected ? (
          <div className="mx-auto max-w-[780px] px-8 pb-20 pt-10 xl:px-12">
            <div className="mb-8 flex items-center gap-2">
              <p className="rm-label">Memory {list.findIndex((m) => m.id === selected.id) + 1 || '–'} of {list.length}</p>
              <Link to={`/atlas?m=${selected.id}`} className="rm-btn ml-auto h-9 text-[12.5px]">
                <BrainCircuit size={14} /> Show in the cortex
              </Link>
            </div>
            <MemoryDossier memory={selected} onOpenMemory={(mid) => navigate(`/memories/${mid}`)} />
          </div>
        ) : (
          <div className="grid h-full place-items-center text-[14px] text-dim">Pick a memory to read it.</div>
        )}
      </section>
    </div>
  );
}

function Row({ m, active, onClick, sort }: { m: Memory; active: boolean; onClick: () => void; sort: SortKey }) {
  const s = strengthOf(m);
  const recent = s !== 'archived' && isRecent(m);
  const fade = daysUntilArchive(m);
  const right =
    sort === 'used' ? `${m.accessCount}×` : sort === 'newest' ? relativeTime(m.createdAt) : sort === 'fading' ? (fade === null ? 'archived' : `${Math.round(fade)}d`) : m.weight.toFixed(2);
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'relative flex w-full gap-3 border-b border-[#171b21] px-5 py-3.5 text-left transition-colors',
          active ? 'bg-[#141920]' : 'hover:bg-[#0f1216]',
          s === 'archived' && 'opacity-55',
        )}
      >
        {active && <span className="absolute inset-y-0 left-0 w-[2px] bg-red" />}
        <i className="mt-[7px] h-2 w-2 shrink-0 rotate-45 rounded-[2px]" style={{ background: TYPE_COLOR[m.type] }} />
        <span className="min-w-0 flex-1">
          <span className={cn('line-clamp-2 text-[14px] leading-[1.45]', active ? 'text-hi' : 'text-steel')}>{headlineOf(m)}</span>
          <span className="mt-2 flex items-center gap-2.5">
            <span className="rm-mono truncate text-[10.5px] uppercase tracking-[0.1em] text-faint">{m.domain ?? NO_DOMAIN}</span>
            {recent && <span className="rm-mono shrink-0 text-[10.5px] uppercase tracking-[0.1em] text-red-soft">in use</span>}
            <WeightBar weight={m.weight} archived={s === 'archived'} className="ml-auto w-14 shrink-0" />
            <span className={cn('rm-mono w-[52px] shrink-0 text-right text-[11px]', sort === 'fading' && fade !== null && fade < 20 ? 'text-red-soft' : 'text-dim')}>{right}</span>
          </span>
        </span>
      </button>
    </li>
  );
}
