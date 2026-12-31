/**
 * Where every cell on the Map sits: one colony per group, packed around the
 * biggest one, the strongest memories in the middle of each. The same memories
 * always give the same picture.
 */
import type { Memory } from './data';
import { hash } from './firing';
import type { GroupOf } from './map-groups';
import { packCircles } from './pack';

export interface TissueCell {
  id: string;
  group: number;
  x: number;
  y: number;
  /** Nearer (1) or further away (-1) than its colony, for depth. */
  z: number;
}

export interface TissueColony {
  name: string;
  /** Active memories in it: what agents can get. */
  count: number;
  x: number;
  y: number;
  r: number;
}

export interface TissueLayout {
  cells: TissueCell[];
  colonies: TissueColony[];
  width: number;
  height: number;
}

/** Distance between two cells. */
export const SPACING = 26;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** `aspect` is width over height of the space there is. */
export function layoutTissue(memories: Pick<Memory, 'id' | 'weight' | 'status'>[], groupOf: GroupOf, aspect = 1): TissueLayout {
  const groups = new Map<string, Pick<Memory, 'id' | 'weight' | 'status'>[]>();
  for (const m of memories) {
    const name = groupOf(m as Memory);
    const list = groups.get(name);
    if (list) list.push(m);
    else groups.set(name, [m]);
  }
  const named = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const radii = named.map(([, list]) => Math.sqrt(list.length) * SPACING * 0.57 + 19);
  // The packing looks for room within a fixed distance, so it gets them small, however large the brain.
  const unit = Math.max(1, Math.hypot(...radii) / 60);
  const packed = packCircles(
    radii.map((r) => r / unit),
    1000,
    12 / unit,
    1000 / Math.min(2.4, Math.max(0.5, aspect)),
  );
  // Start at 0, 0: what the packing leaves empty around the outside is not part of the map.
  const left = Math.min(...packed.circles.map((c) => c.x - c.r));
  const top = Math.min(...packed.circles.map((c) => c.y - c.r));
  const cells: TissueCell[] = [];
  const colonies = named.map(([name, list], group): TissueColony => {
    const at = packed.circles[group];
    const x = ((at.x - left) / packed.scale) * unit;
    const y = ((at.y - top) / packed.scale) * unit;
    [...list]
      .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived') || b.weight - a.weight || a.id.localeCompare(b.id))
      .forEach((m, i) => {
        const h = hash(m.id);
        const far = Math.sqrt(i + 0.4) * SPACING * 0.57;
        const angle = i * GOLDEN + group;
        // A little off the grid, as cells are.
        const off = SPACING * 0.2;
        cells.push({
          id: m.id,
          group,
          x: x + Math.cos(angle) * far + ((h & 0xff) / 127.5 - 1) * off,
          y: y + Math.sin(angle) * far + (((h >>> 8) & 0xff) / 127.5 - 1) * off,
          z: ((h >>> 16) & 0xff) / 127.5 - 1,
        });
      });
    return { name, count: list.filter((m) => m.status === 'active').length, x, y, r: radii[group] };
  });
  return {
    cells,
    colonies,
    width: Math.max(0, ...colonies.map((c) => c.x + c.r)),
    height: Math.max(0, ...colonies.map((c) => c.y + c.r)),
  };
}
