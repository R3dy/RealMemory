import { cn } from '@/lib/utils';

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Tag pill: hairline border and a light fill in the semantic color, optional dot.
 */
export default function SynapseTag({
  label,
  color = '#dce8f8',
  dot = true,
  active = false,
  onClick,
  className,
}: {
  label: string;
  color?: string;
  dot?: boolean;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[4px] text-[12px] font-medium leading-none transition-colors duration-200',
        onClick && 'cursor-pointer hover:-translate-y-px',
        className,
      )}
      style={{
        borderColor: hexToRgba(color, active ? 0.7 : 0.3),
        backgroundColor: hexToRgba(color, active ? 0.18 : 0.07),
        color,
      }}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />}
      {label}
    </Tag>
  );
}
