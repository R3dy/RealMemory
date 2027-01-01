import { useMemo, type CSSProperties, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown } from 'lucide-react';
import { FIRST_DIR, PAGE_SIZES, excerpt, pageNumbers, type FilterChoice, type LibraryRow, type PageInfo, type Sort, type SortCol } from '@/lib/library';
import { STRENGTH_LABEL, daysUntilArchive, neverFades, relativeTime, type Strength } from '@/lib/memory-model';
import { TONE_COLOR, toneOf } from '@/lib/tones';
import { cn } from '@/lib/utils';
import { Cell } from '@/components/viz/Cell';
import { Fill } from '@/components/viz/Gauge';
import { TypeTag } from './parts';
import './library.css';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Memory text in a row: search words marked, `code` set as code, clamped by the parent. */
function RowText({ text, terms }: { text: string; terms: string[] }) {
  const shown = excerpt(text, terms);
  const re = useMemo(() => (terms.length ? new RegExp(`(${terms.map(escapeRe).join('|')})`, 'gi') : null), [terms]);
  const mark = (s: string): ReactNode => (re ? s.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part)) : s);
  return (
    <>
      {shown.split(/`([^`\n]+)`/).map((part, i) => (i % 2 ? <code key={i}>{mark(part)}</code> : <span key={i}>{mark(part)}</span>))}
    </>
  );
}

/** Strength in words and as a number; the cell next to it shows the same as a picture. */
function StrengthText({ row }: { row: LibraryRow }) {
  const days = daysUntilArchive(row.m);
  const next = days !== null ? `Archives in about ${Math.round(days)} days if nobody uses it again.` : neverFades(row.m) ? 'You asked for this, so it stays until you change it.' : '';
  return (
    <span className={cn('rm-lib-strength', row.strength === 'weak' && 'is-weak')} title={row.m.status === 'archived' ? 'Archived' : next}>
      {STRENGTH_LABEL[row.strength]}
      {row.m.status !== 'archived' && <b>{Math.round(row.m.weight * 100)}%</b>}
      <i aria-hidden="true"><i style={{ width: `${Math.round(row.m.weight * 100)}%` }} /></i>
    </span>
  );
}

/** Lights the edge of a row in the colour of its kind. */
const toneStyle = (r: LibraryRow) => ({ '--tone': TONE_COLOR[toneOf(r.m.type)] }) as CSSProperties;

const cellOf = (r: LibraryRow, size?: number) => <Cell type={r.m.type} strength={r.m.weight} red={r.strength === 'weak'} off={r.strength === 'archived'} size={size} />;

const fullDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** How many memories are strong, medium, weak or archived. Each part is a filter, and its bar is its share. */
export function StrengthFilter({ value, counts, onChange, choices }: { value: 'all' | Strength; counts: Record<'all' | Strength, number> | null; onChange: (s: 'all' | Strength) => void; choices: ('all' | Strength)[] }) {
  return (
    <div className="rm-lib-levels" role="group" aria-label="Strength">
      {choices.map((s) => (
        <button key={s} type="button" aria-pressed={value === s} onClick={() => onChange(s)} className={s === 'weak' ? 'is-red' : undefined}>
          <strong>{counts ? counts[s].toLocaleString() : ' '}</strong>
          <span>{s === 'all' ? 'All' : STRENGTH_LABEL[s]}</span>
          <Fill share={counts && counts.all ? counts[s] / counts.all : 0} red={s === 'weak'} />
        </button>
      ))}
    </div>
  );
}

/** Phones: full-width rows. */
export function LibraryCards({ rows, terms, hrefState }: { rows: LibraryRow[]; terms: string[]; hrefState: unknown }) {
  return (
    <ul className="rm-lib-cards">
      {rows.map((r) => (
        <li key={r.m.id} data-memory={r.m.id} style={toneStyle(r)}>
          <Link to={`/memories/${r.m.id}`} state={hrefState} className={cn(r.strength === 'archived' && 'is-archived')}>
            {cellOf(r, 34)}
            <span className="rm-lib-card">
              <span className="rm-lib-card-top">
                <TypeTag type={r.m.type} />
                {r.project && <span className="rm-lib-card-project">{r.project}</span>}
                <time dateTime={r.m.createdAt}>{relativeTime(r.m.createdAt)}</time>
              </span>
              <span className="rm-lib-card-text">
                <RowText text={r.headline} terms={terms} />
              </span>
              <span className="rm-lib-card-foot">
                <StrengthText row={r} />
                <span>{r.m.accessCount ? `Recalled ${r.m.accessCount}×` : 'Never recalled'}</span>
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const COLUMNS: { col: SortCol | null; label: string; className: string }[] = [
  { col: null, label: 'Memory', className: 'c-text' },
  { col: 'kind', label: 'Kind', className: 'c-kind' },
  { col: 'project', label: 'Project', className: 'c-project' },
  { col: 'strength', label: 'Strength', className: 'c-strength' },
  { col: 'used', label: 'Recalls', className: 'c-used' },
  { col: 'added', label: 'Added', className: 'c-added' },
];

/**
 * Tablets and up: a table you can sort from its headers. The whole row opens
 * the memory; the text is a real link, so it also works from the keyboard and
 * in a new tab. Up and Down move between rows.
 */
export function LibraryTable({ rows, terms, sort, onSort, selectedId, onOpen, onPoint, hrefState }: { rows: LibraryRow[]; terms: string[]; sort: Sort; onSort: (s: Sort) => void; selectedId?: string; onOpen: (id: string) => void; /** The row under the mouse or with focus. */ onPoint?: (id: string | null) => void; hrefState: unknown }) {
  const onKeyDown = (e: ReactKeyboardEvent<HTMLTableSectionElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>('a[data-row]')];
    const next = links[links.indexOf(e.target as HTMLAnchorElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
    // with a memory open, moving through the list reads the next one
    if (selectedId) onOpen(next.dataset.row!);
  };
  return (
    <table className="rm-lib-table">
      <thead>
        <tr>
          {COLUMNS.map(({ col, label, className }) => {
            const on = col !== null && sort.col === col;
            return (
              <th key={label} scope="col" className={className} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                {col === null ? (
                  label
                ) : (
                  <button type="button" className={cn(on && 'is-on')} onClick={() => onSort({ col, dir: on ? (sort.dir === 'asc' ? 'desc' : 'asc') : FIRST_DIR[col] })}>
                    {label}
                    {on ? sort.dir === 'asc' ? <ArrowUp size={13} aria-hidden /> : <ArrowDown size={13} aria-hidden /> : <ChevronsUpDown size={13} className="is-idle" aria-hidden />}
                  </button>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody onKeyDown={onKeyDown} onPointerLeave={() => onPoint?.(null)}>
        {rows.map((r) => (
          <tr
            key={r.m.id}
            data-memory={r.m.id}
            style={toneStyle(r)}
            className={cn(r.m.id === selectedId && 'is-open', r.strength === 'archived' && 'is-archived')}
            onPointerEnter={(e) => e.pointerType === 'mouse' && onPoint?.(r.m.id)}
            onFocus={() => onPoint?.(r.m.id)}
            onClick={(e) => {
              // links handle themselves; dragging to select text is not a click
              if ((e.target as HTMLElement).closest('a') || window.getSelection()?.toString()) return;
              onOpen(r.m.id);
            }}
          >
            <td className="c-text">
              {cellOf(r, 26)}
              <Link to={`/memories/${r.m.id}`} state={hrefState} replace={!!selectedId} data-row={r.m.id} aria-current={r.m.id === selectedId || undefined}>
                <RowText text={r.headline} terms={terms} />
              </Link>
            </td>
            <td className="c-kind">
              <TypeTag type={r.m.type} />
            </td>
            <td className="c-project" title={r.project || undefined}>
              {r.project || <span className="rm-lib-none">None</span>}
            </td>
            <td className="c-strength">
              <StrengthText row={r} />
            </td>
            <td className="c-used">{r.m.accessCount}</td>
            <td className="c-added">
              <time dateTime={r.m.createdAt} title={fullDate(r.m.createdAt)}>
                {relativeTime(r.m.createdAt)}
              </time>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Placeholder rows while the first load runs, so demo data never flashes by. */
export function LibrarySkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="rm-lib-skeleton" role="status" aria-label="Loading memories">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden>
          <i style={{ width: '38%' }} />
          <i style={{ width: '96%' }} />
          <i style={{ width: '71%' }} />
        </div>
      ))}
    </div>
  );
}

/** `26–50 of 486`, announced when it changes. */
export function PageRange({ info, total }: { info: PageInfo; total: number }) {
  return (
    <span className="rm-lib-range" role="status">
      {total === 0 ? (
        'No matches'
      ) : (
        <>
          <b>
            {(info.start + 1).toLocaleString()}–{info.end.toLocaleString()}
          </b>{' '}
          of {total.toLocaleString()}
        </>
      )}
    </span>
  );
}

/** Two thumb-sized arrows, kept in the sticky bar so paging never needs a scroll. */
export function PageArrows({ info, onPage }: { info: PageInfo; onPage: (p: number) => void }) {
  return (
    <span className="rm-lib-arrows" role="group" aria-label="Pages">
      <button type="button" disabled={info.page <= 1} onClick={() => onPage(info.page - 1)} aria-label="Previous page">
        <ChevronLeft size={20} />
      </button>
      <button type="button" disabled={info.page >= info.pages} onClick={() => onPage(info.page + 1)} aria-label="Next page">
        <ChevronRight size={20} />
      </button>
    </span>
  );
}

/** Phones, at the end of the list: big previous and next, and a page picker between them. */
export function PagerTouch({ info, onPage }: { info: PageInfo; onPage: (p: number) => void }) {
  if (info.pages <= 1) return null;
  return (
    <nav className="rm-lib-pager-touch" aria-label="Pages">
      <button type="button" disabled={info.page <= 1} onClick={() => onPage(info.page - 1)}>
        <ChevronLeft size={18} aria-hidden /> Previous
      </button>
      <label>
        <span aria-hidden>
          {info.page} of {info.pages}
          <ChevronDown size={14} />
        </span>
        {/* the native picker: a wheel on iOS, a list on Android */}
        <select value={info.page} onChange={(e) => onPage(Number(e.target.value))} aria-label="Go to page">
          {Array.from({ length: info.pages }, (_, i) => (
            <option key={i} value={i + 1}>
              Page {i + 1}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={info.page >= info.pages} onClick={() => onPage(info.page + 1)}>
        Next <ChevronRight size={18} aria-hidden />
      </button>
    </nav>
  );
}

/** Tablets and up: range, rows per page and numbered pages under the table. */
export function PagerBar({ info, total, size, onPage, onSize }: { info: PageInfo; total: number; size: number; onPage: (p: number) => void; onSize: (n: number) => void }) {
  return (
    <div className="rm-lib-pager">
      <PageRange info={info} total={total} />
      <label className="rm-lib-size">
        Rows
        <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <nav aria-label="Pages">
        <button type="button" disabled={info.page <= 1} onClick={() => onPage(info.page - 1)} aria-label="Previous page">
          <ChevronLeft size={16} />
        </button>
        {pageNumbers(info.page, info.pages).map((n, i) =>
          n === 'gap' ? (
            <span key={`gap${i}`} aria-hidden>
              …
            </span>
          ) : (
            <button key={n} type="button" aria-label={`Page ${n}`} aria-current={n === info.page ? 'page' : undefined} onClick={() => onPage(n)}>
              {n}
            </button>
          ),
        )}
        <button type="button" disabled={info.page >= info.pages} onClick={() => onPage(info.page + 1)} aria-label="Next page">
          <ChevronRight size={16} />
        </button>
      </nav>
    </div>
  );
}

/** Desktop filter: a button that says what is chosen, and a menu to change it. */
export function FilterMenu({ label, anyLabel = `Any ${label.toLowerCase()}`, choices, selected, onToggle, onClear, multi = false }: { label: string; anyLabel?: string; choices: FilterChoice[]; selected: string[]; onToggle: (value: string) => void; onClear: () => void; multi?: boolean }) {
  const names = selected.map((v) => choices.find((c) => c.value === v)?.label ?? v);
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className={cn('rm-lib-filter', selected.length > 0 && 'is-on')}>
        <span>{names.length === 0 ? label : names.length === 1 ? names[0] : `${label}: ${names.length}`}</span>
        <ChevronDown size={14} aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="rm-lib-menu" align="start" sideOffset={6} collisionPadding={12} aria-label={label}>
          <Menu.Item className="rm-lib-menu-item" onSelect={onClear}>
            <span className="rm-lib-menu-check">{selected.length === 0 && <Check size={14} />}</span>
            <span>{anyLabel}</span>
          </Menu.Item>
          <Menu.Separator className="rm-lib-menu-line" />
          {choices.map((c) => (
            <Menu.CheckboxItem
              key={c.value}
              className="rm-lib-menu-item"
              textValue={c.label}
              checked={selected.includes(c.value)}
              onCheckedChange={() => onToggle(c.value)}
              // several can be on: keep the menu open while picking
              onSelect={(e) => multi && e.preventDefault()}
            >
              <span className="rm-lib-menu-check">
                <Menu.ItemIndicator>
                  <Check size={14} />
                </Menu.ItemIndicator>
              </span>
              {c.color && <i style={{ background: c.color }} />}
              <span>{c.label}</span>
              <small>{c.count}</small>
            </Menu.CheckboxItem>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
