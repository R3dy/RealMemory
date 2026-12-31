import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Piece } from './kit';
import { Stage, type StageTag } from './stage';
import type { Insets, PieceData, PieceKey } from './types';

/** Each picture is its own file, loaded when its page opens. */
const PIECES: { [K in PieceKey]: () => Promise<{ default: () => Piece<PieceData[K]> }> } = {
  bank: () => import('./pieces/bank'),
  helix: () => import('./pieces/helix'),
  nerve: () => import('./pieces/nerve'),
  maze: () => import('./pieces/maze'),
  planets: () => import('./pieces/planets'),
  world: () => import('./pieces/world'),
  plug: () => import('./pieces/plug'),
  board: () => import('./pieces/board'),
  beams: () => import('./pieces/beams'),
  hourglass: () => import('./pieces/hourglass'),
};

/** A name that follows a point in the picture. */
export interface Tag {
  id: string;
  node: ReactNode;
  className?: string;
  onClick?: () => void;
  /** Makes it a switch, on or off. */
  checked?: boolean;
  busy?: boolean;
}

export interface StageViewProps<K extends PieceKey> {
  piece: K;
  data: PieceData[K];
  /** What it shows, for screen readers. */
  label: string;
  tags?: Tag[];
  insets: Insets;
  still: boolean;
  onPick?: (id: string | null) => void;
  onHover?: (id: string | null) => void;
  onReady?: () => void;
  onFailed?: () => void;
}

/** One stage for the whole app: a page borrows it and puts its own picture on. */
let stage: Stage | null = null;
const made = new Map<PieceKey, Piece<unknown>>();

function borrow(): Stage {
  if (stage?.lost) {
    stage = null;
    made.clear();
  }
  stage ??= new Stage();
  if (import.meta.env.DEV) (window as unknown as { stage?: Stage }).stage = stage;
  return stage;
}

/** React around the stage: a place on the page, the picture's data and the names in it. */
export default function StageView<K extends PieceKey>({ piece, data, label, tags = NONE, insets, still, onPick, onHover, onReady, onFailed }: StageViewProps<K>) {
  const host = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, HTMLElement>());
  const [on, setOn] = useState<{ stage: Stage; piece: Piece<unknown> } | null>(null);
  const now = useRef({ data, onPick, onHover, onReady, onFailed });
  useEffect(() => {
    now.current = { data, onPick, onHover, onReady, onFailed };
  }, [data, onPick, onHover, onReady, onFailed]);

  useEffect(() => {
    const at = host.current;
    if (!at) return;
    let gone = false;
    let mine: Stage | null = null;
    PIECES[piece]().then(
      (m) => {
        if (gone) return;
        try {
          mine = borrow();
          const p = made.get(piece) ?? (m.default() as Piece<unknown>);
          made.set(piece, p);
          p.set(now.current.data);
          mine.attach(at, p, { onPick: (id) => now.current.onPick?.(id), onHover: (id) => now.current.onHover?.(id) });
          setOn({ stage: mine, piece: p });
          now.current.onReady?.();
        } catch (e) {
          console.warn('The picture on this page could not be drawn.', e);
          now.current.onFailed?.();
        }
      },
      () => !gone && now.current.onFailed?.(),
    );
    return () => {
      gone = true;
      mine?.detach(at);
      setOn(null);
    };
  }, [piece]);

  useEffect(() => on?.stage.setStill(still), [on, still]);
  useEffect(() => on?.stage.setInsets(insets), [on, insets]);
  useEffect(() => {
    if (!on) return;
    on.piece.set(data);
    on.stage.redraw();
  }, [on, data]);
  useEffect(() => {
    on?.stage.setTags(tags.flatMap<StageTag>(({ id }) => (names.current.has(id) ? [{ id, el: names.current.get(id)! }] : [])));
    on?.stage.redraw();
  }, [on, tags]);

  return (
    <>
      <div ref={host} className="st-canvas" role="img" aria-label={label} />
      {tags.map((t) => {
        const ref = (el: HTMLElement | null) => {
          if (el) names.current.set(t.id, el);
          else names.current.delete(t.id);
        };
        const cls = `st-tag${t.className ? ` ${t.className}` : ''}`;
        return t.onClick ? (
          <button key={t.id} type="button" ref={ref} className={cls} style={{ visibility: 'hidden' }} onClick={t.onClick} role={t.checked === undefined ? undefined : 'switch'} aria-checked={t.checked} aria-busy={t.busy || undefined}>
            {t.node}
          </button>
        ) : (
          <div key={t.id} ref={ref} className={cls} style={{ visibility: 'hidden' }}>
            {t.node}
          </div>
        );
      })}
    </>
  );
}

const NONE: Tag[] = [];
