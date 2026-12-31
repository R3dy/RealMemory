import { Suspense, lazy, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { webglAvailable } from '@/lib/webgl';
import { useUiStore } from '@/lib/ui-store';
import Icon from '@/studio/Icon';
import type { Tag } from './StageView';
import type { Insets, PieceData, PieceKey } from './types';
import './hero.css';
import './pages.css';
import './plate.css';

const StageView = lazy(() => import('./StageView')) as unknown as typeof import('./StageView').default;

export interface PageHeroProps<K extends PieceKey> {
  /** Name of the page, for screen readers and as the heading when there is no figure. */
  title: ReactNode;
  /** The number the page is about. */
  figure?: ReactNode;
  /** What the number counts. */
  unit?: ReactNode;
  /** One line below. */
  note?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
  /** Goes below the picture on a phone and beside it on a desktop. */
  children?: ReactNode;
  /** Taller or lower than normal. */
  size?: 'tall' | 'low';
  className?: string;
  /** Only the picture: the page says the rest below. The title is for screen readers. */
  bare?: boolean;
  /** The page's own picture, and what it shows. */
  piece?: K;
  data?: PieceData[K];
  /** The picture in words. */
  label?: string;
  tags?: Tag[];
  onPick?: (id: string | null) => void;
  onHover?: (id: string | null) => void;
  /** The name to show next to what the mouse is on. */
  nameOf?: (id: string) => ReactNode;
}

/**
 * The top of every page but the Overview: a picture of its own that shows what
 * the page is about, made of the page's own data, with the page's number next
 * to it.
 */
export default function PageHero<K extends PieceKey>({ title, figure, unit, note, back, actions, children, size, className, bare, piece, data, label = '', tags, onPick, onHover, nameOf }: PageHeroProps<K>) {
  const { reducedMotion } = useUiStore();
  const [drawn, setDrawn] = useState(() => webglAvailable());
  const [ready, setReady] = useState(false);
  const [box, head, insets] = useRoom();
  const [over, setOver] = useState<string | null>(null);
  const names = useMemo<Tag[]>(() => [...(tags ?? []), ...(over && nameOf && !tags?.some((t) => t.id === over) ? [{ id: over, node: nameOf(over), className: 'is-over' }] : [])], [tags, over, nameOf]);
  const hover = (id: string | null) => {
    setOver(id);
    onHover?.(id);
  };
  // A finger can't hover, so a tap names the thing as well.
  const pick = (id: string | null) => {
    setOver(id);
    onPick?.(id);
  };
  return (
    <section className={`bh${size ? ` is-${size}` : ''}${note ? ' has-note' : ''}${bare ? ' is-bare' : ''}${piece ? ` has-${piece}` : ' is-plain'}${className ? ` ${className}` : ''}`}>
      <div className={`bh-stage${ready ? ' is-ready' : ''}`} ref={box}>
        {piece && data && drawn && (
          <Suspense fallback={null}>
            <StageView piece={piece} data={data} label={label} tags={names} insets={insets} still={reducedMotion} onPick={pick} onHover={hover} onReady={() => setReady(true)} onFailed={() => setDrawn(false)} />
          </Suspense>
        )}
        {piece && !drawn && (
          <>
            <img className="bh-flat" src={`${import.meta.env.BASE_URL}studio/still/${stillOf(piece, data)}.webp`} alt="" width={900} height={900} />
            <small className="bh-flat-note">Example picture: no 3D graphics here</small>
          </>
        )}
      </div>
      {bare ? <h1 className="sr-only">{title}</h1> : <header className="bh-head" ref={head}>
        {back && (
          <Link className="bh-back" to={back.to}>
            <Icon name="chevron" /> {back.label}
          </Link>
        )}
        {figure === undefined ? (
          <h1 className="is-words">{title}</h1>
        ) : (
          <h1>
            <span className="sr-only">{title}: </span>
            <strong>{figure}</strong> <span>{unit}</span>
          </h1>
        )}
        {note && <p>{note}</p>}
      </header>}
      {(children || actions) && (
        <div className="bh-body">
          {children}
          {actions && <div className="bh-actions">{actions}</div>}
        </div>
      )}
    </section>
  );
}

/** The still picture for devices without 3D graphics. A plug that is out must not look plugged in. */
const stillOf = (piece: PieceKey, data: unknown) => (piece === 'plug' && !(data as PieceData['plug'] | undefined)?.live ? 'plug-out' : piece);

/** The picture gets what the text leaves free: below it on a phone, right of it on a desktop. */
function useRoom(): [(el: HTMLDivElement | null) => void, (el: HTMLElement | null) => void, Insets] {
  const [insets, setInsets] = useState<Insets>({ top: 80, right: 0, bottom: 0, left: 0 });
  const stage = useRef<HTMLElement | null>(null);
  const head = useRef<HTMLElement | null>(null);
  const ro = useRef<ResizeObserver | null>(null);
  const read = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    // On a phone the heading lies over the stage: the stage grows with it, the picture starts below it.
    const over = head.current && getComputedStyle(head.current).position === 'absolute' ? head.current.offsetTop + head.current.offsetHeight : 0;
    el.style.setProperty('--bh-head', `${over}px`);
    const s = getComputedStyle(el);
    const at = (k: string) => {
      const v = s.getPropertyValue(`--bh-${k}`).trim();
      return Math.round(v.endsWith('%') ? (parseFloat(v) / 100) * el.clientWidth : parseFloat(v) || 0);
    };
    const next = { top: over ? over + at('gap') : at('top'), right: at('right'), bottom: at('bottom'), left: at('left') };
    setInsets((was) => (was.top === next.top && was.right === next.right && was.bottom === next.bottom && was.left === next.left ? was : next));
  }, []);
  const follow = useCallback(
    (at: React.RefObject<HTMLElement | null>, el: HTMLElement | null) => {
      // Reading changes the stage's height, so it waits for the frame after.
      ro.current ??= new ResizeObserver(() => requestAnimationFrame(read));
      if (at.current) ro.current.unobserve(at.current);
      at.current = el;
      if (!el) return;
      ro.current.observe(el);
      read();
    },
    [read],
  );
  const onStage = useCallback((el: HTMLElement | null) => follow(stage, el), [follow]);
  const onHead = useCallback((el: HTMLElement | null) => follow(head, el), [follow]);
  return [onStage, onHead, insets];
}
