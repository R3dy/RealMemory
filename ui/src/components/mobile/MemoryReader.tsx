import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp, X } from 'lucide-react';
import MemoryDossier from '@/components/memory/MemoryDossier';
import type { Memory } from '@/lib/data';
import { cn } from '@/lib/utils';
import './sheet.css';

/** How tall the preview is: enough for the type, status and a few lines of content. */
export function readerPeekHeight() {
  if (typeof window === 'undefined') return 360;
  return Math.round(Math.min(window.innerHeight * 0.46, 400));
}

type Snap = 'peek' | 'full';

/**
 * The memory reader on the phone map: a full-width bottom sheet. It opens as
 * a preview (type, status, the first lines of what the memory says) with the
 * map still usable above it, expands to a full reading view by a swipe up or
 * "Read full memory", and closes by swiping down, the close button or Escape.
 * The map is never refitted, so closing returns to the same place.
 */
export default function MemoryReader({
  memory,
  onClose,
  onOpenMemory,
  onLibrary,
}: {
  memory: Memory;
  onClose: () => void;
  onOpenMemory: (id: string) => void;
  onLibrary: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<Snap>('peek');
  const [height, setHeight] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight));
  const [peek, setPeek] = useState(readerPeekHeight);
  // starts below the screen and slides up to the preview
  const [drag, setDrag] = useState<number | null>(() => (typeof window === 'undefined' ? null : window.innerHeight));
  const [settling, setSettling] = useState(false);
  const g = useRef<{ y0: number; t0: number; base: number; moved: boolean } | null>(null);

  // panel height follows the viewport (browser bars, keyboard, rotation)
  useLayoutEffect(() => {
    const measure = () => {
      setHeight(panelRef.current?.offsetHeight ?? window.innerHeight);
      setPeek(readerPeekHeight());
    };
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, []);

  // a different memory starts at the top of its text
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [memory.id]);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    const raf = requestAnimationFrame(() => {
      setSettling(true);
      setDrag(null);
      window.setTimeout(() => setSettling(false), 320);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const rest = snap === 'full' ? 0 : Math.max(0, height - peek);
  const offset = drag ?? rest;

  const settle = useCallback((next: Snap | 'close') => {
    setSettling(true);
    setDrag(null);
    if (next === 'close') {
      setDrag(height);
      window.setTimeout(onClose, 220);
      return;
    }
    setSnap(next);
    window.setTimeout(() => setSettling(false), 320);
  }, [height, onClose]);

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    g.current = { y0: e.clientY, t0: performance.now(), base: rest, moved: false };
    setSettling(false);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s) return;
    const dy = e.clientY - s.y0;
    if (Math.abs(dy) > 6) s.moved = true;
    if (s.moved) setDrag(Math.min(height, Math.max(0, s.base + dy)));
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s) return;
    if (!s.moved) {
      // a tap on the preview opens the full reading view
      if (snap === 'peek' && (e.currentTarget as HTMLElement).dataset.tapExpands) settle('full');
      else setDrag(null);
      return;
    }
    const dy = e.clientY - s.y0;
    const v = dy / Math.max(1, performance.now() - s.t0); // px per ms, + is down
    const at = s.base + dy;
    if (at > height - peek + 90 || (snap === 'peek' && v > 0.6)) settle('close');
    else if (v < -0.4 || at < (height - peek) / 2) settle('full');
    else settle('peek');
  };

  const full = snap === 'full' && drag === null;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label="Memory"
      tabIndex={-1}
      className={cn('rm-reader outline-none', settling && 'is-settling', full && 'is-full')}
      style={{ transform: `translateY(${offset}px)` }}
    >
      <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="rm-sheet-grab" aria-hidden />
        <div className="rm-reader-head">
          {full ? (
            <button type="button" className="rm-btn rm-btn-quiet h-11 gap-1.5 px-2 text-[14px]" onClick={() => settle('peek')}>
              <ChevronDown size={17} /> Show map
            </button>
          ) : (
            <p className="rm-label">Memory</p>
          )}
          <button type="button" onClick={onLibrary} className="rm-btn rm-btn-quiet ml-auto h-11 gap-1 px-2.5 text-[14px]">
            Library <ArrowUpRight size={15} />
          </button>
          <button type="button" onClick={() => settle('close')} className="rm-touch-btn" aria-label="Close memory">
            <X size={18} />
          </button>
        </div>
      </div>

      <div
        ref={bodyRef}
        className="rm-reader-body"
        style={full ? undefined : { touchAction: 'none' }}
        data-tap-expands={full ? undefined : '1'}
        onPointerDown={full ? undefined : down}
        onPointerMove={full ? undefined : move}
        onPointerUp={full ? undefined : up}
        onPointerCancel={full ? undefined : up}
      >
        <MemoryDossier memory={memory} onOpenMemory={onOpenMemory} dense foldDetails />
      </div>

      {!full && (
        <div className="rm-reader-fade" style={{ top: `calc(${peek}px - 88px - env(safe-area-inset-bottom))`, bottom: 'auto' }}>
          <button type="button" onClick={() => settle('full')} className="rm-btn h-11 w-full justify-center gap-1.5 text-[15px]">
            <ChevronUp size={16} /> Read full memory
          </button>
        </div>
      )}
    </div>
  );
}
