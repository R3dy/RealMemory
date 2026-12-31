import type { MemoryType } from '@/lib/data';
import { TYPE_COLOR, TYPE_LABEL } from '@/lib/memory-model';

export function TypeTag({ type, className }: { type: MemoryType; className?: string }) {
  return (
    <span className={`rm-type ${className ?? ''}`}>
      <i style={{ background: TYPE_COLOR[type] }} />
      {TYPE_LABEL[type]}
    </span>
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
