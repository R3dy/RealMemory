import { TONE_COLOR, toneOf } from '@/lib/tones';
import { Ring } from './Gauge';
import './viz.css';

/** One memory in a row: a ring in the colour of its kind, filled to its strength. */
export function Cell({ type, strength, red, off, size = 30 }: { type: string; strength: number; red?: boolean; off?: boolean; size?: number }) {
  return (
    <span className={`vz-cell${off ? ' is-off' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      <Ring share={strength} red={red} color={TONE_COLOR[toneOf(type)]} size={size} />
    </span>
  );
}
