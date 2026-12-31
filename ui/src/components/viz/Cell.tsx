import { firingOf } from '@/lib/firing';
import { Ring } from './Gauge';
import './viz.css';

/**
 * One memory in a row, as a small neuron: the ring fills to its strength and
 * the core fires in the memory's own rhythm. Never recalled, never fires.
 */
export function Cell({ id, uses, strength, red, off, size = 30 }: { id: string; uses: number; strength: number; red?: boolean; off?: boolean; size?: number }) {
  const { every, offset } = firingOf(id, off ? 0 : uses);
  return (
    <span className={`vz-cell${red ? ' is-red' : ''}${off ? ' is-off' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      <Ring share={strength} red={red} size={size} />
      {every > 0 && <i style={{ animationDuration: `${every.toFixed(2)}s`, animationDelay: `-${offset.toFixed(2)}s` }} />}
    </span>
  );
}
