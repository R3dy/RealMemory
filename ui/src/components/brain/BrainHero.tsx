import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { webglAvailable } from '@/lib/webgl';
import { getMemory } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';
import { useMemories } from '@/lib/use-memories';
import Icon from '@/studio/Icon';
import MemoryDialog from '@/studio/MemoryDialog';
import { useLastRecall } from '@/studio/use-last-recall';
import type { Insets } from './brain-scene';
import type { BrainHandle, BrainViewProps } from './BrainView';
import './hero.css';
import './pages.css';

const BrainView = lazy(() => import('./BrainView'));

/** How long a recall stays lit on a page that is about something else. */
const RECALL_STAYS_MS = 9000;
/** A recall this recent still counts as now when the page opens. */
const JUST_NOW_MS = 10 * 60_000;

type Scene = Partial<Pick<BrainViewProps, 'labels' | 'pose' | 'shown' | 'marked' | 'strengths' | 'arcs' | 'lookAt' | 'focusId' | 'until' | 'life' | 'onPick'>>;

export interface BrainHeroProps extends Scene {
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
  /** Goes below the brain on a phone and beside it on a desktop. */
  children?: ReactNode;
  /** Taller or lower than normal. */
  size?: 'tall' | 'low';
  /** Show this recall now, instead of what agents do meanwhile. */
  replay?: { key: string; ids: string[] } | null;
  className?: string;
  /** Only the brain: the page says the rest below. The title is for screen readers. */
  bare?: boolean;
}

/**
 * The top of every page: the same living brain, turned to what the page is
 * about, with the page's own number next to it. It lights up when an agent
 * recalls something while you are on the page. A tap on a light opens the
 * memory.
 */
export default function BrainHero({ title, figure, unit, note, back, actions, children, size, className, bare, replay, onPick, life = 1, ...scene }: BrainHeroProps) {
  const { memories } = useMemories();
  const { reducedMotion } = useUiStore();
  const [drawn, setDrawn] = useState(() => webglAvailable());
  const [ready, setReady] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const brain = useRef<BrainHandle>(null);
  const [box, head, insets] = useRoom();

  const { recall, touched } = useLastRecall();
  const seen = useRef<string | null>(null);
  const key = recall?.key ?? null;
  const ids = recall?.ids.join(' ') ?? '';
  const at = recall ? Date.parse(recall.at) || 0 : 0;
  const replayKey = replay?.key ?? null;
  useEffect(() => {
    if (!ready || !key || seen.current === key) return;
    const opening = seen.current === null;
    seen.current = key;
    // An old one from before the page opened is history. Later ones happen while you watch.
    if (replayKey || (opening && Date.now() - at > JUST_NOW_MS)) return;
    const ms = brain.current?.showRecall(ids.split(' ')) ?? 0;
    const t = window.setTimeout(() => brain.current?.clearRecall(), ms + RECALL_STAYS_MS);
    return () => window.clearTimeout(t);
    // A replay that starts later takes over by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key, ids]);
  const replayIds = replay?.ids.join(' ') ?? '';
  useEffect(() => {
    if (!ready || !replayKey) return;
    const lit = brain.current;
    lit?.showRecall(replayIds.split(' '));
    return () => lit?.clearRecall();
  }, [ready, replayKey, replayIds]);
  useEffect(() => {
    if (touched.length) brain.current?.flash(touched);
  }, [touched]);

  const pick = (id: string | null) => {
    if (onPick) onPick(id);
    else if (id && getMemory(id)) setOpened(id);
  };

  return (
    <section className={`bh${size ? ` is-${size}` : ''}${note ? ' has-note' : ''}${scene.labels?.length ? ' has-tags' : ''}${life < 0.5 ? ' is-out' : ''}${bare ? ' is-bare' : ''}${className ? ` ${className}` : ''}`}>
      <div className={`bh-stage${ready ? ' is-ready' : ''}`} ref={box}>
        {drawn ? (
          <Suspense fallback={null}>
            <BrainView ref={brain} memories={memories} insets={insets} still={reducedMotion} life={life} {...scene} onPick={pick} onReady={() => setReady(true)} onFailed={() => setDrawn(false)} />
          </Suspense>
        ) : (
          <img className="bh-flat" src={`${import.meta.env.BASE_URL}studio/brain-anatomy-brand-v3.webp`} alt="" width={1536} height={1024} />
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
      <MemoryDialog id={opened} onClose={() => setOpened(null)} />
    </section>
  );
}

/** The brain gets what the text leaves free: below it on a phone, right of it on a desktop. */
function useRoom(): [(el: HTMLDivElement | null) => void, (el: HTMLElement | null) => void, Insets] {
  const [insets, setInsets] = useState<Insets>({ top: 80, right: 0, bottom: 0, left: 0 });
  const stage = useRef<HTMLElement | null>(null);
  const head = useRef<HTMLElement | null>(null);
  const ro = useRef<ResizeObserver | null>(null);
  const read = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    // On a phone the heading lies over the stage: the stage grows with it, the brain starts below it.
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
