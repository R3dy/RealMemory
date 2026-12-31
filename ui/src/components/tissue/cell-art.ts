/** The drawn parts of a cell, painted once per shape and colour and stamped from then on. */

const SHAPES = 9;
const cache = new Map<string, HTMLCanvasElement>();

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

function paint(key: string, size: number, draw: (g: CanvasRenderingContext2D, size: number) => void): HTMLCanvasElement {
  const had = cache.get(key);
  if (had) return had;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) draw(g, size);
  cache.set(key, c);
  return c;
}

/** Soft light around a body. */
export function glow(colour: string): HTMLCanvasElement {
  return paint(`glow${colour}`, 96, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, rgba(colour, 0.95));
    r.addColorStop(0.16, rgba(colour, 0.5));
    r.addColorStop(0.42, rgba(colour, 0.13));
    r.addColorStop(1, rgba(colour, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, s, s);
  });
}

/** Wide, faint light behind a colony. */
export function haze(colour: string): HTMLCanvasElement {
  return paint(`haze${colour}`, 256, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, rgba(colour, 0.34));
    r.addColorStop(0.5, rgba(colour, 0.14));
    r.addColorStop(1, rgba(colour, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, s, s);
  });
}

/** The body of the cell. */
export function soma(colour: string): HTMLCanvasElement {
  return paint(`soma${colour}`, 96, (g, s) => {
    const r = g.createRadialGradient(s * 0.44, s * 0.42, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, '#ffffff');
    r.addColorStop(0.34, rgba(colour, 1));
    r.addColorStop(0.78, rgba(colour, 0.72));
    r.addColorStop(0.92, rgba(colour, 0.24));
    r.addColorStop(1, rgba(colour, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, s, s);
  });
}

/** Branches around the body. One of a few shapes, turned per cell. */
export function branches(shape: number, colour: string, big: boolean): HTMLCanvasElement {
  const n = shape % SHAPES;
  return paint(`arms${n}${colour}${big ? 'L' : ''}`, big ? 420 : 128, (g, s) => {
    let seed = 7919 * (n + 1);
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    g.translate(s / 2, s / 2);
    g.scale(s / 200, s / 200);
    g.lineCap = 'round';
    const lines: { x0: number; y0: number; x1: number; y1: number; w: number }[] = [];
    const grow = (x: number, y: number, a: number, length: number, w: number, depth: number) => {
      const steps = 6;
      for (let i = 0; i < steps; i++) {
        a += (next() - 0.5) * 0.5;
        const x1 = x + (Math.cos(a) * length) / steps;
        const y1 = y + (Math.sin(a) * length) / steps;
        lines.push({ x0: x, y0: y, x1, y1, w: w * (1 - (i / steps) * 0.42) });
        x = x1;
        y = y1;
      }
      if (!depth) return;
      const open = 0.3 + next() * 0.4;
      grow(x, y, a - open, length * (0.55 + next() * 0.3), w * 0.56, depth - 1);
      grow(x, y, a + open, length * (0.55 + next() * 0.3), w * 0.56, depth - 1);
    };
    const arms = 5 + (n % 3);
    for (let i = 0; i < arms; i++) grow(0, 0, (i / arms) * Math.PI * 2 + next() * 0.7, 30 + next() * 14, 6.4, i % 3 === 2 ? 1 : 2);
    for (const [wide, alpha] of [[3.4, 0.06], [1.8, 0.13], [1, 0.75]] as const) {
      g.strokeStyle = rgba(colour, alpha);
      for (const l of lines) {
        g.lineWidth = Math.max(0.9, l.w) * wide;
        g.beginPath();
        g.moveTo(l.x0, l.y0);
        g.lineTo(l.x1, l.y1);
        g.stroke();
      }
    }
    // The branches thin out into the dark.
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createRadialGradient(0, 0, 20, 0, 0, 100);
    fade.addColorStop(0, '#000');
    fade.addColorStop(0.55, 'rgba(0,0,0,.72)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(-100, -100, 200, 200);
  });
}

/** Tissue far out of focus, behind everything. Scenery: it stands for nothing. */
export function backdrop(): HTMLCanvasElement {
  return paint('backdrop', 900, (g, s) => {
    let seed = 104729;
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const r = 70 + next() * 190;
      const x = r + next() * (s - r * 2);
      const y = r + next() * (s - r * 2);
      g.globalAlpha = 0.1 + next() * 0.16;
      g.drawImage(haze(i % 3 === 0 ? '#9c1c36' : i % 3 === 1 ? '#5a3416' : '#1f4a66'), x - r, y - r, r * 2, r * 2);
    }
  });
}
