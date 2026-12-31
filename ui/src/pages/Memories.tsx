import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, BrainCircuit, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Search, SlidersHorizontal, X } from 'lucide-react';
import PageHero from '@/components/stage/PageHero';
import { BANK_MOST, type BankData } from '@/components/stage/types';
import { ActionSheet, SheetSection } from '@/components/mobile/ActionSheet';
import MemoryDossier from '@/components/memory/MemoryDossier';
import { FilterMenu, LibraryCards, LibrarySkeleton, LibraryTable, PageArrows, PageRange, PagerBar, PagerTouch, StrengthFilter } from '@/components/memory/LibraryParts';
import { Hex } from '@/components/memory/parts';
import { Count } from '@/components/viz/Gauge';
import { getMemory, getRelationships, isBooting, type MemoryType } from '@/lib/data';
import { DEFAULT_VIEW, PAGE_SIZES, SORT_PRESETS, buildRows, kindChoices, paginate, queryLibrary, sameSort, searchTerms, type LibraryView } from '@/lib/library';
import { TYPE_LABEL, headlineOf, relativeTime } from '@/lib/memory-model';
import { NO_PROJECT } from '@/lib/projects';
import { toneOf } from '@/lib/tones';
import { useMemories } from '@/lib/use-memories';
import { useIsMobile } from '@/hooks/use-mobile';

const VIEW_KEY = 'rm.library.view';
const SIZE_KEY = 'rm.library.pageSize';
const SCROLL_KEY = 'rm.library.scroll';
const STRENGTHS = ['all', 'strong', 'medium', 'weak', 'archived'] as const;

function load<T>(store: () => Storage, key: string, fallback: T): T {
  try {
    const raw = store().getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}
function save(store: () => Storage, key: string, value: unknown) {
  try {
    store().setItem(key, JSON.stringify(value));
  } catch {
    // private mode or quota: the choice just isn't remembered
  }
}
const tab = () => sessionStorage;
const device = () => localStorage;

/**
 * Search, filters, order and page survive opening a memory and a reload, per
 * tab. Anything but turning the page goes back to page 1. A link with
 * `?project=` or `?strength=` opens the list on just that, without older filters.
 */
function useLibraryView() {
  const [params, setParams] = useSearchParams();
  const linked = useMemo(() => {
    const strength = STRENGTHS.find((s) => s === params.get('strength'));
    return params.has('project') || strength ? { ...DEFAULT_VIEW, project: params.get('project'), strength: strength ?? 'all' } : null;
  }, [params]);
  const [view, setView] = useState<LibraryView>(() => {
    if (linked) return linked;
    const v = { ...DEFAULT_VIEW, ...load<Partial<LibraryView>>(tab, VIEW_KEY, {}) };
    // a tab left open across an update may remember a filter that no longer exists
    return STRENGTHS.includes(v.strength) ? v : { ...v, strength: 'all' };
  });
  useEffect(() => save(tab, VIEW_KEY, view), [view]);
  // a link followed while this page is already open
  const [followed, setFollowed] = useState(linked);
  if (linked && linked !== followed) {
    setFollowed(linked);
    setView(linked);
  }
  useEffect(() => {
    if (linked) setParams({}, { replace: true });
  }, [linked, setParams]);
  const change = useCallback((patch: Partial<LibraryView>) => setView((v) => ({ ...v, page: 1, ...patch })), []);
  return [view, change] as const;
}

/** What scrolls the page: the document on phones, the shell's content column on wider screens. */
function pageScroller(): Element {
  const main = document.getElementById('main');
  return main && getComputedStyle(main).overflowY !== 'visible' ? main : document.scrollingElement ?? document.documentElement;
}

/** The row under the mouse, once it rests there: the drum turns to it instead of chasing every row passed. */
function usePointed() {
  const [id, setId] = useState<string | null>(null);
  const wait = useRef(0);
  const point = useCallback((next: string | null) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setId(next), next ? 160 : 400);
  }, []);
  useEffect(() => () => window.clearTimeout(wait.current), []);
  return [id, point] as const;
}

/**
 * MEMORIES: everything stored, a page at a time, under the bank they are kept in: a
 * search or filter pushes out the plates it finds. Phones get full-width rows
 * with a sticky bar for filters and paging; from 768px it is a table sorted
 * from its headers; from 1024px the open memory reads beside the table.
 */
export default function Memories() {
  const { memories } = useMemories();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isPhone = useIsMobile();
  // Below 1024px a memory opens as its own screen, so neither side is squeezed.
  const ownScreen = useIsMobile(1024);
  const [view, change] = useLibraryView();
  const [size, setSize] = useState<number>(() => {
    const n = load<number>(device, SIZE_KEY, PAGE_SIZES[0]);
    return (PAGE_SIZES as readonly number[]).includes(n) ? n : PAGE_SIZES[0];
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pointed, setPointed] = usePointed();
  const anchorRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildRows(memories), [memories]);
  const { list, strengths, kinds, projects } = useMemo(() => queryLibrary(rows, view), [rows, view]);
  const terms = useMemo(() => searchTerms(view.q), [view.q]);
  const info = paginate(list.length, view.page, size);
  const pageRows = list.slice(info.start, info.end);

  const booting = isBooting();
  const hidden = view.kinds.length + Number(view.project !== null);
  const filtered = hidden > 0 || !!view.q || view.strength !== 'all';
  const clear = () => change({ q: '', strength: 'all', kinds: [], project: null });

  const goPage = (page: number) => {
    change({ page });
    // Start of the new page, right under the sticky bar. Don't move if it is already in view.
    const a = anchorRef.current;
    const top = Math.max(0, pageScroller().getBoundingClientRect().top);
    if (a && a.getBoundingClientRect().top < top) a.scrollIntoView({ block: 'start' });
  };
  const setPageSize = (n: number) => {
    setSize(n);
    save(device, SIZE_KEY, n);
    // keep the first row on screen in view
    change({ page: Math.floor(info.start / n) + 1 });
  };
  const toggleKind = (t: MemoryType) => change({ kinds: view.kinds.includes(t) ? view.kinds.filter((x) => x !== t) : [...view.kinds, t] });

  /* ---- the open memory ---- */

  const selected = id && !booting ? getMemory(id) : undefined;
  const index = selected ? list.findIndex((r) => r.m.id === selected.id) : -1;
  const reading = ownScreen && !!selected;
  const fromList = !!(location.state as { fromList?: boolean } | null)?.fromList;

  const open = (mid: string) => {
    // the list follows the reader onto the next page
    const i = list.findIndex((r) => r.m.id === mid);
    if (i >= 0) {
      const page = Math.floor(i / size) + 1;
      if (page !== info.page) change({ page });
    }
    // moving between memories is one step in history, so Back always returns to the list
    navigate(`/memories/${mid}`, { state: id ? location.state : { fromList: true }, replace: !!id });
  };
  const close = useCallback(() => {
    if (fromList) navigate(-1);
    else navigate('/memories', { replace: true });
  }, [fromList, navigate]);
  const step = (by: number) => {
    const next = list[index + by];
    if (next) open(next.m.id);
  };

  // Remember where the list was, and return to it: same scroll, and the memory
  // just read on screen even if the reader moved on to others.
  const lastRead = useRef<string | null>(null);
  useEffect(() => {
    if (!ownScreen || reading) return;
    const s = pageScroller();
    const target = s === document.scrollingElement ? window : s;
    const onScroll = () => save(tab, SCROLL_KEY, Math.round(s.scrollTop));
    target.addEventListener('scroll', onScroll, { passive: true });
    return () => target.removeEventListener('scroll', onScroll);
  }, [ownScreen, reading]);
  useLayoutEffect(() => {
    if (!ownScreen) return;
    if (reading) {
      lastRead.current = id ?? null;
      pageScroller().scrollTop = 0;
      return;
    }
    const mid = lastRead.current;
    if (!mid) return;
    lastRead.current = null;
    const y = load<number>(tab, SCROLL_KEY, 0);
    // after the shell's own scroll-to-top for the new address
    const raf = requestAnimationFrame(() => {
      pageScroller().scrollTop = y;
      const row = document.querySelector(`[data-memory="${CSS.escape(mid)}"]`);
      const box = row?.getBoundingClientRect();
      if (box && (box.top < 120 || box.bottom > window.innerHeight)) row!.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(raf);
  }, [ownScreen, reading, id]);

  // Beside the table: keep the open row in view, and Escape closes the memory.
  const panelOpen = !ownScreen && !!selected;
  useEffect(() => {
    if (panelOpen) document.querySelector(`tr[data-memory="${CSS.escape(id!)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [panelOpen, id]);
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const busy = document.querySelector('dialog[open], [role="dialog"], [role="menu"]') || (e.target as HTMLElement).closest?.('input, select, textarea');
      if (e.key === 'Escape' && !busy) close();
    };
    // capture: look before an open menu or dialog reacts to the same key and closes
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [panelOpen, close]);

  const position = index >= 0 ? `${(index + 1).toLocaleString()} of ${list.length.toLocaleString()}` : '';
  const dossier = selected && <MemoryDossier key={selected.id} memory={selected} onOpenMemory={open} lead={ownScreen ? 'text' : 'cell'} foldDetails={isPhone} />;

  /* ---- what the bank shows ---- */

  // Plates in the list come forward, so every filter and every letter typed can be seen.
  const lit = useMemo(() => (filtered ? new Set(list.map((r) => r.m.id)) : null), [filtered, list]);
  // Out of the drum: the row under the mouse, else the open memory, else the first in the list.
  const at = pointed ?? selected?.id ?? pageRows[0]?.m.id ?? null;
  const linked = useMemo(() => (at ? getRelationships(at).map((l) => l.other.id) : []), [at]);
  const plates = useMemo(() => [...memories].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((m) => ({ id: m.id, tone: toneOf(m.type), strength: m.weight, archived: m.status === 'archived' })), [memories]);
  const bank = useMemo<BankData>(() => ({ plates, lit, at, linked }), [plates, lit, at, linked]);
  const plateOf = (mid: string) => {
    const m = getMemory(mid);
    if (!m) return null;
    return <><small>{TYPE_LABEL[m.type]}, {relativeTime(m.createdAt)}</small><span className="rm-lib-plate">{headlineOf(m)}</span></>;
  };
  const tags = at && !booting ? [{ id: at, className: 'is-plate', node: plateOf(at), onClick: () => open(at) }] : undefined;

  if (reading) {
    return (
      <div className="rm-lib">
        <div className="rm-lib-reader-bar">
          <button type="button" onClick={close}>
            <ArrowLeft size={18} aria-hidden /> Memories
          </button>
          <span className="rm-lib-range">{position}</span>
          <button type="button" onClick={() => step(-1)} disabled={index <= 0} aria-label="Previous memory" className="disabled:text-[#3d444e]">
            <ChevronLeft size={20} />
          </button>
          <button type="button" onClick={() => step(1)} disabled={index < 0 || index >= list.length - 1} aria-label="Next memory" className="disabled:text-[#3d444e]">
            <ChevronRight size={20} />
          </button>
        </div>
        <PageHero title="Memory" bare size="low" piece="bank" data={bank} label="This memory taken out of the bank of all memories, with threads to the ones it is linked with." onPick={(mid) => mid && open(mid)} />
        <div className="mx-auto w-full max-w-[780px] px-5 pt-3 md:px-8">
          {dossier}
          <Link to={`/atlas?m=${selected!.id}`} className="rm-btn mt-8 min-h-[48px] w-full text-[15px]">
            <BrainCircuit size={17} aria-hidden /> Show it on the map
          </Link>
          <div className="rm-lib-end" />
        </div>
      </div>
    );
  }

  const search = (
    <label className="rm-lib-search">
      <Search size={16} aria-hidden />
      <input value={view.q} onChange={(e) => change({ q: e.target.value })} placeholder="Search memories" className="rm-input" aria-label="Search memories by text, project, tag or ID" type="search" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false} />
      {view.q && (
        <button type="button" onClick={() => change({ q: '' })} aria-label="Clear search">
          <X size={16} />
        </button>
      )}
    </label>
  );
  const hero = (
    <PageHero
      title="Memories"
      figure={booting ? '' : <Count value={list.length} />}
      unit={booting ? '' : filtered ? `of ${memories.length.toLocaleString()} ${memories.length === 1 ? 'memory' : 'memories'}` : `${list.length === 1 ? 'memory' : 'memories'}${strengths.archived ? `, ${strengths.archived.toLocaleString()} of them archived` : ''}`}
      note={memories.length > BANK_MOST ? `The picture holds the newest ${BANK_MOST.toLocaleString()}.` : undefined}
      className="rm-lib-hero"
      piece="bank"
      data={bank}
      tags={tags}
      label={`${list.length.toLocaleString()} memories as glass plates in a drum, oldest at the bottom, newest on top. Drag sideways to spin it.`}
      nameOf={plateOf}
      onPick={(mid) => mid && open(mid)}
    >
      <StrengthFilter value={view.strength} counts={booting ? null : strengths} choices={STRENGTHS.filter((s) => s !== 'archived' || (!booting && strengths.archived > 0) || view.strength === 'archived')} onChange={(strength) => change({ strength })} />
      {isPhone && search}
    </PageHero>
  );
  const nothing = booting ? (
    <LibrarySkeleton count={isPhone ? 5 : 8} />
  ) : memories.length === 0 ? (
    <div className="rm-lib-empty">
      <Hex size={28} fill="#2a313b" />
      <strong>No memories yet</strong>
      <p>Connect an agent and what it learns will show up here.</p>
      <Link to="/connect" className="rm-btn">
        Connect an agent
      </Link>
    </div>
  ) : list.length === 0 ? (
    <div className="rm-lib-empty">
      <Hex size={28} fill="#2a313b" />
      <strong>{view.q ? `Nothing matches “${view.q}”` : 'Nothing matches these filters'}</strong>
      {view.q && (hidden > 0 || view.strength !== 'all') && <p>Filters are on too, so the match may be hidden.</p>}
      <button type="button" onClick={clear} className="rm-btn">
        Clear search and filters
      </button>
    </div>
  ) : null;

  /* ---- phones ---- */

  if (isPhone) {
    const preset = SORT_PRESETS.find((p) => sameSort(p.sort, view.sort));
    return (
      <div className="rm-lib">
        {hero}
        {hidden > 0 && (
          <div className="rm-lib-head">
            <div className="rm-lib-active" role="group" aria-label="Active filters">
              {view.kinds.map((t) => (
                <button key={t} type="button" className="rm-active-chip" aria-label={`Remove ${TYPE_LABEL[t]}`} onClick={() => toggleKind(t)}>
                  {TYPE_LABEL[t]}
                  <X size={14} />
                </button>
              ))}
              {view.project !== null && (
                <button type="button" className="rm-active-chip" aria-label={`Remove ${view.project || NO_PROJECT}`} onClick={() => change({ project: null })}>
                  {view.project || NO_PROJECT}
                  <X size={14} />
                </button>
              )}
              <button type="button" className="rm-active-chip is-clear" onClick={clear}>
                Clear all
              </button>
            </div>
          </div>
        )}

        <div ref={anchorRef} className="rm-lib-anchor" />
        <div className="rm-lib-bar">
          <button type="button" className="rm-lib-bar-filter" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog" aria-label={`Sort and filter. ${preset?.label ?? 'Custom order'}${hidden ? `, ${hidden} filters on` : ''}`}>
            <SlidersHorizontal size={16} aria-hidden />
            {preset?.short ?? 'Sort'}
            {hidden > 0 && <b>{hidden}</b>}
          </button>
          {!booting && memories.length > 0 && (
            <>
              <PageRange info={info} total={list.length} />
              <PageArrows info={info} onPage={goPage} />
            </>
          )}
        </div>

        {nothing ?? <LibraryCards rows={pageRows} terms={terms} hrefState={{ fromList: true }} />}
        {!nothing && <PagerTouch info={info} onPage={goPage} />}
        <div className="rm-lib-end" />

        <ActionSheet
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          title="Sort and filter"
          footer={
            <>
              {filtered && (
                <button type="button" className="rm-btn h-12 text-[15px]" onClick={clear}>
                  Clear
                </button>
              )}
              <button type="button" className="rm-btn rm-btn-primary h-12 text-[15px] !text-[#131A20]" onClick={() => setFiltersOpen(false)}>
                Show {list.length.toLocaleString()} {list.length === 1 ? 'memory' : 'memories'}
              </button>
            </>
          }
        >
          <SheetSection title="Sort by">
            <div className="rm-lib-pills">
              {SORT_PRESETS.map((p) => (
                <button key={p.label} type="button" role="radio" aria-checked={sameSort(p.sort, view.sort)} onClick={() => change({ sort: p.sort })}>
                  {p.label}
                </button>
              ))}
            </div>
          </SheetSection>
          <SheetSection title="Kind" multi>
            <div className="rm-lib-pills">
              {kindChoices(kinds, view.kinds).map((c) => (
                <button key={c.value} type="button" role="checkbox" aria-checked={view.kinds.includes(c.value as MemoryType)} onClick={() => toggleKind(c.value as MemoryType)}>
                  <i style={{ background: c.color }} />
                  {c.label} <small>{c.count}</small>
                </button>
              ))}
            </div>
          </SheetSection>
          <section className="rm-sheet-section">
            <h3 id="rm-lib-project">Project</h3>
            <select className="rm-lib-sheet-select" aria-labelledby="rm-lib-project" value={view.project === null ? 'all' : `p:${view.project}`} onChange={(e) => change({ project: e.target.value === 'all' ? null : e.target.value.slice(2) })}>
              <option value="all">All projects</option>
              {projects.map((p) => (
                <option key={p.name} value={`p:${p.name}`}>
                  {p.name || NO_PROJECT} ({p.count})
                </option>
              ))}
              {view.project !== null && !projects.some((p) => p.name === view.project) && <option value={`p:${view.project}`}>{view.project || NO_PROJECT} (0)</option>}
            </select>
          </section>
          <SheetSection title="Memories per page">
            <div className="rm-lib-pills">
              {PAGE_SIZES.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={size === n} onClick={() => setPageSize(n)}>
                  {n}
                </button>
              ))}
            </div>
          </SheetSection>
        </ActionSheet>
      </div>
    );
  }

  /* ---- tablets and up ---- */

  return (
    <div className="rm-lib is-list">
      <div className={`rm-lib-body${panelOpen ? ' has-panel' : ''}`}>
        <div className="rm-lib-main">
          {hero}
          <div className="rm-lib-tools">
            {search}
            <FilterMenu label="Kind" multi choices={kindChoices(kinds, view.kinds)} selected={view.kinds} onToggle={(t) => toggleKind(t as MemoryType)} onClear={() => change({ kinds: [] })} />
            <FilterMenu
              label="Project"
              choices={projects.map((p) => ({ value: p.name, label: p.name || NO_PROJECT, count: p.count }))}
              selected={view.project === null ? [] : [view.project]}
              onToggle={(p) => change({ project: p === view.project ? null : p })}
              onClear={() => change({ project: null })}
            />
            {filtered && (
              <button type="button" className="rm-lib-clear" onClick={clear}>
                Clear
              </button>
            )}
          </div>
          <section className="rm-lib-list" aria-label="Memories">
            <div ref={anchorRef} className="rm-lib-anchor" />
            {nothing ?? <LibraryTable rows={pageRows} terms={terms} sort={view.sort} onSort={(sort) => change({ sort })} selectedId={panelOpen ? id : undefined} onOpen={open} onPoint={setPointed} hrefState={id ? location.state : { fromList: true }} />}
            {!nothing && <PagerBar info={info} total={list.length} size={size} onPage={goPage} onSize={setPageSize} />}
          </section>
        </div>
        {panelOpen && (
          <aside className="rm-lib-panel" aria-label="Open memory">
            <div className="rm-lib-panel-bar">
              <span className="rm-lib-range">{position}</span>
              <Link to={`/atlas?m=${selected!.id}`}>
                <BrainCircuit size={15} aria-hidden /> Map
              </Link>
              <button type="button" onClick={() => step(-1)} disabled={index <= 0} aria-label="Previous memory">
                <ChevronUp size={17} />
              </button>
              <button type="button" onClick={() => step(1)} disabled={index < 0 || index >= list.length - 1} aria-label="Next memory">
                <ChevronDown size={17} />
              </button>
              <button type="button" onClick={close} aria-label="Close memory" title="Close (Esc)">
                <X size={17} />
              </button>
            </div>
            <div key={id} className="rm-lib-panel-body">
              {dossier}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
