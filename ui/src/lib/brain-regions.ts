/** Where each kind of memory sits in the brain, as a point a label can show. */
import type { SystemKey } from '../studio/systems';
import { atTemplate } from './brain-anatomy';

/** On the left half, in scene coordinates. */
export const REGION_POINT: Record<SystemKey, [number, number, number]> = {
  episodic: atTemplate(-27, -24, -13),
  semantic: atTemplate(-50, -48, 32),
  procedural: atTemplate(-30, -66, -40),
  working: atTemplate(-24, 50, 16),
};
