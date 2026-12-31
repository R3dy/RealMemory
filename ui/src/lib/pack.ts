/** Circles packed around a middle, biggest first. Same input, same picture. */
export interface Packed {
  circles: { x: number; y: number; r: number }[];
  height: number;
  /** How much the radii were scaled to fit. */
  scale: number;
}

/** Fits `radii` into `width`, no higher than `maxHeight`. Keeps the order given for the result. */
export function packCircles(radii: number[], width: number, gap: number, maxHeight: number): Packed {
  const order = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a] || a - b);
  const at: { x: number; y: number; r: number }[] = new Array(radii.length);
  const put: { x: number; y: number; r: number }[] = [];
  // Wide screens get a wide cluster.
  const flat = Math.min(2.6, Math.max(0.8, width / maxHeight));
  for (const i of order) {
    const r = radii[i];
    let x = 0;
    let y = 0;
    for (let k = 0; k < 6000; k++) {
      const a = k * 0.31;
      const d = 1.15 * Math.sqrt(k) * 3;
      x = Math.cos(a) * d * Math.sqrt(flat);
      y = (Math.sin(a) * d) / Math.sqrt(flat);
      if (put.every((c) => (c.x - x) ** 2 + (c.y - y) ** 2 >= (c.r + r + gap) ** 2)) break;
    }
    put.push((at[i] = { x, y, r }));
  }
  if (!put.length) return { circles: [], height: 0, scale: 1 };
  const left = Math.min(...put.map((c) => c.x - c.r));
  const right = Math.max(...put.map((c) => c.x + c.r));
  const top = Math.min(...put.map((c) => c.y - c.r));
  const bottom = Math.max(...put.map((c) => c.y + c.r));
  const scale = Math.min(1.7, (width - 4) / (right - left), maxHeight / (bottom - top));
  const dx = (width - (right - left) * scale) / 2;
  return {
    circles: at.map((c) => ({ x: dx + (c.x - left) * scale, y: 16 + (c.y - top) * scale, r: c.r * scale })),
    height: (bottom - top) * scale + 32,
    scale,
  };
}
