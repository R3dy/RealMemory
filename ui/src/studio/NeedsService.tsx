import type { ReactNode } from 'react';
import BrainHero from '@/components/brain/BrainHero';
import { isBooting } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';
import { isLive } from './api';
import { CodeBlock } from './kit';

/** Shown on service pages when the app is not served by a running RealMemory (demo or imported file). */
export function NeedsService({ children, title }: { children: ReactNode; title: string }) {
  const { dataVersion } = useUiStore(); // re-render once the data source has been detected
  void dataVersion;
  if (isLive()) return <>{children}</>;
  if (isBooting()) return <BrainHero title={title} note="Connecting to RealMemory…" />;
  return (
    <>
      <BrainHero title={title} note="This page needs the RealMemory service. You are looking at demo data." />
      <div className="pg">
        <section className="pg-sec">
          <CodeBlock code={'realmemory start\nrealmemory open'} label="Start the service on your computer and open the app it serves" />
        </section>
      </div>
    </>
  );
}
