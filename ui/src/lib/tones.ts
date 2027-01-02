/** One colour per kind of memory, the same on every page but the Overview, where what is true is red (`overview.css`, `brain-shaders.ts`). */
import { systemOf } from '../studio/systems';
import type { Tone } from '../components/stage/types';

/** What happened: ice. What is true: gold. How to do things: bone. */
export const TONE_COLOR = ['#5db6e6', '#ffb23e', '#f4f2ee'] as const;

export function toneOf(type: string): Tone {
  const s = systemOf(type);
  return s === 'semantic' ? 1 : s === 'procedural' ? 2 : 0;
}
