/** Keeps map labels readable: a label is drawn only where no earlier one already sits. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlap = (a: LabelBox, b: LabelBox, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * How far down a label has to move to come out from under the page's controls.
 * `null` when that would take it more than `most` pixels from what it names.
 */
export function slideClear(chrome: LabelBox[], box: LabelBox, most = 70, gap = 3): number | null {
  let dy = 0;
  // each step clears one control, so this ends
  for (let hit; (hit = chrome.find((c) => overlap(c, { ...box, y: box.y + dy }, gap))); ) {
    dy = hit.y + hit.h + gap - box.y;
    if (dy > most) return null;
  }
  return dy;
}

/** Take the spot for `box` and return true, or return false when it would cover a label in `taken`. */
export function claim(taken: LabelBox[], box: LabelBox, gap = 3): boolean {
  if (taken.some((t) => overlap(t, box, gap))) return false;
  taken.push(box);
  return true;
}

/**
 * Places labels must keep clear of: every visible element marked
 * `data-map-chrome` (text, legend, timeline), relative to `canvas`. A row
 * marked `data-map-chrome="children"` counts control by control, so the empty
 * space beside them stays free for labels.
 */
export function chromeBoxes(canvas: Element): LabelBox[] {
  const o = canvas.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>('[data-map-chrome]')]
    .flatMap((el) => (el.dataset.mapChrome === 'children' ? [...el.children] : [el]))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }));
}
