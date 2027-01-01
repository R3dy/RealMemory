const PLATES = '.plate, .pg-glass, .ui-card, .lr-list > li, .ui-step.current, .ov-panel';

/** The light on a panel follows the mouse. One listener for the whole app; a finger casts none. */
export function followLight(): void {
  let lit: HTMLElement | null = null;
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      const at = (e.target as Element | null)?.closest?.<HTMLElement>(PLATES) ?? null;
      if (lit && lit !== at) {
        lit.style.removeProperty('--mx');
        lit.style.removeProperty('--my');
      }
      lit = at;
      if (!at) return;
      const box = at.getBoundingClientRect();
      at.style.setProperty('--mx', `${Math.round(e.clientX - box.left)}px`);
      at.style.setProperty('--my', `${Math.round(e.clientY - box.top)}px`);
    },
    { passive: true },
  );
}
