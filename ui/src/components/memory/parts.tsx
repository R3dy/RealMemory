import type { Memory, MemoryType } from '@/lib/data';
import { STRENGTH_COLOR, STRENGTH_LABEL, TYPE_COLOR, TYPE_LABEL, strengthOf } from '@/lib/memory-model';

export function TypeTag({ type, className }: { type: MemoryType; className?: string }) {
  return (
    <span className={`rm-type ${className ?? ''}`}>
      <i style={{ background: TYPE_COLOR[type] }} />
      {TYPE_LABEL[type]}
    </span>
  );
}

export function StrengthPill({ m }: { m: Pick<Memory, 'weight' | 'status'> }) {
  const s = strengthOf(m);
  return (
    <span className="rm-chip h-[24px] px-2.5 text-[10.5px] uppercase tracking-[0.12em]">
      <i style={{ background: STRENGTH_COLOR[s] }} />
      {STRENGTH_LABEL[s]}
    </span>
  );
}

/** Thin weight bar with the archive line marked. */
export function WeightBar({ weight, archived, className }: { weight: number; archived?: boolean; className?: string }) {
  const color = archived ? '#4b525c' : weight >= 0.66 ? '#e9eef1' : weight >= 0.33 ? '#97a3ab' : '#ff6b80';
  return (
    <div className={`rm-meter ${className ?? ''}`}>
      <span style={{ width: `${Math.max(2, weight * 100)}%`, background: color }} />
    </div>
  );
}

/** A tiny hex glyph used as the RealMemory bullet. */
export function Hex({ size = 10, fill = 'currentColor', className }: { size?: number; fill?: string; className?: string }) {
  const h = size * 0.866;
  return (
    <svg width={size} height={h} viewBox="0 0 10 8.66" className={className} aria-hidden>
      <path d="M2.5 0h5L10 4.33 7.5 8.66h-5L0 4.33z" fill={fill} />
    </svg>
  );
}
