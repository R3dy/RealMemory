/**
 * The Memories page as data: which rows match, in what order, and which page
 * of them is on screen. Pure functions, no React, so the phone list and the
 * desktop table always agree and the rules can be tested on their own.
 */
import type { Memory, MemoryType } from './data';
import { TYPE_COLOR, TYPE_LABEL, TYPE_ORDER, headlineOf, strengthOf, type Strength } from './memory-model';

export type SortCol = 'kind' | 'project' | 'strength' | 'used' | 'added';
export interface Sort {
  col: SortCol;
  dir: 'asc' | 'desc';
}

/** Everything the reader can change about the list. `page` is 1-based. */
export interface LibraryView {
  q: string;
  strength: 'all' | Strength;
  kinds: MemoryType[];
  /** A project label, `''` for memories without one, or `null` for all. */
  project: string | null;
  sort: Sort;
  page: number;
}

export const DEFAULT_VIEW: LibraryView = { q: '', strength: 'all', kinds: [], project: null, sort: { col: 'added', dir: 'desc' }, page: 1 };

export const PAGE_SIZES = [25, 50, 100] as const;

/** The orders offered by name on phones, where there are no column headers to tap. */
export const SORT_PRESETS: { label: string; short: string; sort: Sort }[] = [
  { label: 'Newest', short: 'Newest', sort: { col: 'added', dir: 'desc' } },
  { label: 'Oldest', short: 'Oldest', sort: { col: 'added', dir: 'asc' } },
  { label: 'Strongest', short: 'Strongest', sort: { col: 'strength', dir: 'desc' } },
  { label: 'Fading soonest', short: 'Fading', sort: { col: 'strength', dir: 'asc' } },
  { label: 'Most recalled', short: 'Recalled', sort: { col: 'used', dir: 'desc' } },
  { label: 'Project A to Z', short: 'Project', sort: { col: 'project', dir: 'asc' } },
];

/** The direction a column starts in when its header is first clicked. */
export const FIRST_DIR: Record<SortCol, Sort['dir']> = { kind: 'asc', project: 'asc', strength: 'desc', used: 'desc', added: 'desc' };

export function sameSort(a: Sort, b: Sort): boolean {
  return a.col === b.col && a.dir === b.dir;
}

/** One memory with the values the list filters, sorts and prints. */
export interface LibraryRow {
  m: Memory;
  headline: string;
  /** Project name, or `''` when the memory belongs to none. */
  project: string;
  strength: Strength;
  haystack: string;
}

const PROJECT_ID = /^prj_[0-9a-f]+$/;

/**
 * The project a memory came from, as a name people know. Agents that connect
 * through the service store a project id, older ones a plain name. A raw id is
 * never shown: without a name for it, the memory's domain is used instead.
 */
export function projectOf(m: Pick<Memory, 'source' | 'domain'>, names: ReadonlyMap<string, string>): string {
  const p = m.source?.project;
  if (p) {
    const name = names.get(p);
    if (name) return name;
    if (!PROJECT_ID.test(p)) return p;
  }
  return m.domain ?? '';
}

export function buildRows(memories: Memory[], names: ReadonlyMap<string, string>): LibraryRow[] {
  return memories.map((m) => {
    const project = projectOf(m, names);
    return {
      m,
      headline: headlineOf(m),
      project,
      strength: strengthOf(m),
      haystack: `${m.content} ${m.tags.join(' ')} ${project} ${m.domain ?? ''} ${TYPE_LABEL[m.type]} ${m.id}`.toLowerCase(),
    };
  });
}

/** Search words: every one of them has to appear, in any order. */
export function searchTerms(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))];
}

export interface LibraryResult {
  /** Matching rows in order, across all pages. */
  list: LibraryRow[];
  /**
   * How many rows each choice would leave, given the other filters. A count
   * next to a filter is therefore what tapping it shows.
   */
  strengths: Record<'all' | Strength, number>;
  kinds: Map<MemoryType, number>;
  projects: { name: string; count: number }[];
}

export function queryLibrary(rows: LibraryRow[], view: Omit<LibraryView, 'page'>): LibraryResult {
  const terms = searchTerms(view.q);
  const strengths: LibraryResult['strengths'] = { all: 0, strong: 0, stable: 0, fading: 0, archived: 0 };
  const kinds: LibraryResult['kinds'] = new Map();
  const projects = new Map<string, number>();
  const list: LibraryRow[] = [];
  for (const r of rows) {
    if (!terms.every((t) => r.haystack.includes(t))) continue;
    const s = view.strength === 'all' || r.strength === view.strength;
    const k = view.kinds.length === 0 || view.kinds.includes(r.m.type);
    const p = view.project === null || r.project === view.project;
    if (k && p) {
      strengths.all++;
      strengths[r.strength]++;
    }
    if (s && p) kinds.set(r.m.type, (kinds.get(r.m.type) ?? 0) + 1);
    if (s && k) projects.set(r.project, (projects.get(r.project) ?? 0) + 1);
    if (s && k && p) list.push(r);
  }
  list.sort(comparator(view.sort));
  return {
    list,
    strengths,
    kinds,
    // most memories first, "no project" last
    projects: [...projects].map(([name, count]) => ({ name, count })).sort((a, b) => Number(!a.name) - Number(!b.name) || b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** One entry in a filter menu, with how many memories choosing it would show. */
export interface FilterChoice {
  value: string;
  label: string;
  count: number;
  color?: string;
}

/** Kinds worth offering: the ones present, plus any already chosen. */
export function kindChoices(kinds: LibraryResult['kinds'], chosen: MemoryType[]): FilterChoice[] {
  return TYPE_ORDER.filter((t) => kinds.has(t) || chosen.includes(t)).map((t) => ({ value: t, label: TYPE_LABEL[t], count: kinds.get(t) ?? 0, color: TYPE_COLOR[t] }));
}

/**
 * Ties always break the same way (newest, then id), so a memory never shows up
 * on two pages. Archived memories come after active ones when sorting by
 * strength, and memories without a project come last when sorting by project.
 */
function comparator({ col, dir }: Sort): (a: LibraryRow, b: LibraryRow) => number {
  const sign = dir === 'asc' ? 1 : -1;
  const tie = (a: LibraryRow, b: LibraryRow) => b.m.createdAt.localeCompare(a.m.createdAt) || a.m.id.localeCompare(b.m.id);
  switch (col) {
    case 'added':
      return (a, b) => sign * a.m.createdAt.localeCompare(b.m.createdAt) || a.m.id.localeCompare(b.m.id);
    case 'used':
      return (a, b) => sign * (a.m.accessCount - b.m.accessCount) || tie(a, b);
    case 'strength':
      return (a, b) => Number(a.strength === 'archived') - Number(b.strength === 'archived') || sign * (a.m.weight - b.m.weight) || tie(a, b);
    case 'kind':
      return (a, b) => sign * TYPE_LABEL[a.m.type].localeCompare(TYPE_LABEL[b.m.type]) || tie(a, b);
    case 'project':
      return (a, b) => Number(!a.project) - Number(!b.project) || sign * a.project.localeCompare(b.project) || tie(a, b);
  }
}

export interface PageInfo {
  page: number;
  pages: number;
  /** Slice bounds, 0-based, end exclusive. */
  start: number;
  end: number;
}

/** Clamp a page into range: a filter can shrink the list under the reader. */
export function paginate(total: number, page: number, size: number): PageInfo {
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const start = (p - 1) * size;
  return { page: p, pages, start, end: Math.min(total, start + size) };
}

/**
 * Page buttons with gaps, always first and last: `1 … 4 5 6 … 20`. Long lists
 * always give seven entries, so the buttons don't move as you page.
 */
export function pageNumbers(page: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, 'gap', pages];
  if (page >= pages - 3) return [1, 'gap', pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, 'gap', page - 1, page, page + 1, 'gap', pages];
}

/**
 * The part of a text worth showing in a two- or three-line row. When a search
 * word first appears deep in the text, start near it so the match is visible.
 */
export function excerpt(text: string, terms: string[], lead = 100): string {
  if (!terms.length) return text;
  const lower = text.toLowerCase();
  const hits = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
  const first = hits.length ? Math.min(...hits) : -1;
  if (first <= lead) return text;
  const space = text.lastIndexOf(' ', first - 30);
  return `…${text.slice(space + 1)}`;
}
