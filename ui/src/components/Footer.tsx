import { useUiStore } from '@/lib/ui-store';

/** Thin status line under the content: what the memory engine is doing, in plain words. */
export default function Footer() {
  const { scope } = useUiStore();
  return (
    <footer className="z-30 hidden h-8 w-full shrink-0 items-center gap-5 border-t border-panel-border bg-void px-4 font-mono text-[11px] text-dim md:flex">
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-ok" />
        Local only · 127.0.0.1
      </span>
      <span>Scope: {scope}</span>
      <span className="hidden lg:inline">Decay half-life 30d · archives below 0.05</span>
      <span className="ml-auto flex items-center gap-2">
        <span className="tracking-[0.14em] text-dim">TRY AND STOP ME</span>
        <span className="text-arc">/</span>
        <span>An open-source tool by RealHax</span>
      </span>
    </footer>
  );
}
