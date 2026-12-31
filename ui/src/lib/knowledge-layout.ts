/**
 * Where everything goes on the Knowledge map: what the brain believes on top,
 * then what it doubts and suspects, then the memories, one dot each, grouped by
 * topic. A rule stands above the memories it rests on. Pure, so a test can
 * check that nothing overlaps, leaves the map or goes missing.
 */

export type Layer = 'belief' | 'doubt' | 'hunch';

export interface MapNode {
  key: string;
  layer: Layer;
  /** A rule drawn from memories, or a lesson drawn from commands that failed. */
  shape: 'rule' | 'lesson';
  /** Short name on the map (K-002). Lessons have none. */
  code: string;
  title: string;
  sessions: number;
  /** Memories it rests on. */
  rests: string[];
}

export interface MapDot {
  id: string;
  topic: string;
  createdAt: string;
}

export interface PlacedNode extends MapNode {
  x: number;
  y: number;
  r: number;
}
export interface LayerBox {
  layer: Layer;
  count: number;
  y: number;
  bottom: number;
}
export interface TopicBox {
  /** Null for the box that holds every smaller topic. */
  topic: string | null;
  topics: number;
  count: number;
  x: number;
  width: number;
  labelY: number;
}
export interface MapLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  layers: LayerBox[];
  topics: TopicBox[];
  dots: Map<string, { x: number; y: number }>;
  dotRadius: number;
  memoriesY: number;
  dotsTop: number;
  dotsBottom: number;
}

export const NO_TOPIC = 'no topic';
const LAYERS: Layer[] = ['belief', 'doubt', 'hunch'];
/** Heading and one line of explanation. */
const HEAD = 40;
const ROW = 58;
const RULE_STEP = 64;
const EDGE = 24;
/** From the last row of a topic to the next block: its name, its count and some air. */
const LABEL = 58;

/** How big a lesson is drawn: more sessions, bigger, with a limit so none crowds the rest. */
export const lessonRadius = (sessions: number) => Math.min(15, 4 + Math.sqrt(Math.max(1, sessions)) * 2);

export function layoutKnowledge(nodes: MapNode[], memories: MapDot[], width: number): MapLayout {
  const narrow = width < 620;
  const rested = new Set(nodes.flatMap((n) => n.rests));

  // --- topics: the ones rules rest on come first, then the biggest
  const by = new Map<string, MapDot[]>();
  for (const m of memories) by.set(m.topic, [...(by.get(m.topic) ?? []), m]);
  const uses = (t: string) => (by.get(t)!.some((m) => rested.has(m.id)) ? 1 : 0);
  const names = [...by.keys()].filter((t) => t !== NO_TOPIC || uses(t)).sort((a, b) => uses(b) - uses(a) || by.get(b)!.length - by.get(a)!.length || a.localeCompare(b));
  const shown = names.slice(0, narrow ? 4 : 6).sort((a, b) => by.get(b)!.length - by.get(a)!.length || a.localeCompare(b));
  const rest = [...by.keys()].filter((t) => !shown.includes(t));

  const pitch = memories.length > 2500 ? 5 : memories.length > 1000 ? 6.5 : 8;
  const gap = narrow ? 10 : 18;
  const least = narrow ? 52 : 66;
  const perLine = (w: number) => Math.max(1, Math.floor((w + pitch - 6) / pitch));
  // what a rule rests on sits on top, where the threads arrive
  const ordered = (items: MapDot[]) => [...items].sort((a, b) => Number(rested.has(b.id)) - Number(rested.has(a.id)) || b.createdAt.localeCompare(a.createdAt));
  const room = Math.max(0, width - gap * Math.max(0, shown.length - 1) - least * shown.length);
  const total = shown.reduce((n, t) => n + by.get(t)!.length, 0) || 1;
  /** Spots measured from the top of the dots, until the rules above are placed. */
  const spots = new Map<string, { x: number; y: number }>();
  const boxes: TopicBox[] = [];
  let x = 0;
  let under = 0;
  const fill = (items: MapDot[], left: number, top: number, w: number) => {
    const per = perLine(w);
    ordered(items).forEach((m, i) => spots.set(m.id, { x: left + 3 + (i % per) * pitch, y: top + Math.floor(i / per) * pitch }));
    return top + (Math.ceil(items.length / per) - 1) * pitch;
  };
  for (const t of shown) {
    const items = by.get(t)!;
    const w = least + (room * items.length) / total;
    const last = fill(items, x, 0, w);
    boxes.push({ topic: t, topics: 1, count: items.length, x, width: w, labelY: last + 20 });
    under = Math.max(under, last);
    x += w + gap;
  }
  // every smaller topic shares one wide block below, so no column grows endlessly
  if (rest.length) {
    const items = rest.flatMap((t) => by.get(t)!);
    const last = fill(items, 0, shown.length ? under + LABEL : 0, width);
    boxes.push({ topic: rest.length === 1 ? rest[0] : null, topics: rest.length, count: items.length, x: 0, width, labelY: last + 20 });
    under = last;
  }

  // --- rules and lessons, layer by layer
  const placed: PlacedNode[] = [];
  const layers: LayerBox[] = [];
  let y = 0;
  for (const layer of LAYERS) {
    const own = nodes.filter((n) => n.layer === layer);
    // "nothing believed yet" is worth saying; an empty doubt is not
    if (!own.length && layer !== 'belief') continue;
    const top = y;
    y += HEAD;
    const rules = own
      .filter((n) => n.shape === 'rule')
      .map((n) => {
        const xs = n.rests.flatMap((id) => spots.get(id)?.x ?? []);
        return { n, x: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : width / 2 };
      })
      .sort((a, b) => a.x - b.x || a.n.key.localeCompare(b.n.key));
    const perRow = Math.max(1, Math.floor((width - 2 * EDGE) / RULE_STEP) + 1);
    for (let from = 0; from < rules.length; from += perRow) {
      const row = rules.slice(from, from + perRow);
      row.forEach((o, i) => (o.x = Math.max(i ? row[i - 1].x + RULE_STEP : EDGE, o.x)));
      for (let i = row.length - 1; i >= 0; i--) row[i].x = Math.min(row[i].x, width - EDGE - (row.length - 1 - i) * RULE_STEP);
      for (const o of row) placed.push({ ...o.n, x: o.x, y: y + 20, r: 10 });
      y += ROW;
    }
    let lx = 0;
    let used = false;
    for (const n of own.filter((o) => o.shape === 'lesson').sort((a, b) => b.sessions - a.sessions || a.key.localeCompare(b.key))) {
      const r = lessonRadius(n.sessions);
      // every lesson is at least 28 px wide to tap
      const w = Math.max(28, 2 * r + 8);
      if (used && lx + w > width) {
        lx = 0;
        y += 40;
      }
      placed.push({ ...n, x: lx + w / 2, y: y + 18, r });
      lx += w;
      used = true;
    }
    if (used) y += 44;
    if (!own.length) y += 10;
    layers.push({ layer, count: own.length, y: top, bottom: y });
    y += 14;
  }

  // --- memories
  const memoriesY = y + (rules(placed) ? 26 : 6);
  // room above the dots for the arc from a correction to what it corrects
  const dotsTop = memoriesY + HEAD + 24;
  const dots = new Map([...spots].map(([id, p]) => [id, { x: p.x, y: dotsTop + p.y }]));
  const topics = boxes.map((b) => ({ ...b, labelY: dotsTop + b.labelY }));
  const dotsBottom = dotsTop + under;
  return { width, height: memories.length ? dotsBottom + 42 : memoriesY + HEAD, nodes: placed, layers, topics, dots, dotRadius: pitch * 0.36, memoriesY, dotsTop, dotsBottom };
}

const rules = (nodes: PlacedNode[]) => nodes.some((n) => n.shape === 'rule');

/** The nearest dot to a point, within reach of a finger or a mouse. */
export function dotAt(layout: MapLayout, x: number, y: number, reach: number): string | null {
  let best: string | null = null;
  let least = reach * reach;
  for (const [id, p] of layout.dots) {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < least) {
      least = d;
      best = id;
    }
  }
  return best;
}
