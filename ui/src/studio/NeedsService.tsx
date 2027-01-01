import type { ReactNode } from 'react';
import PageHero from '@/components/stage/PageHero';
import { isBooting } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';
import { isLive } from './api';
import { CodeBlock } from './kit';
import type { PieceData, PieceKey } from '@/components/stage/types';

/** The pages' pictures when there is no service to fill them: everything at rest, nothing made up. */
const AT_REST: Partial<PieceData> = {
  world: { id: '', lights: [], ringed: false, formed: 0, moons: 0 },
  nerve: { knots: [], awake: false, at: null },
  plug: { name: 'Your agent', reach: 0, live: false, others: [] },
  board: { running: false, beat: 0, switches: [] },
};

/** Shown on service pages when the app is not served by a running RealMemory (demo or imported file). */
export function NeedsService({ children, title, piece }: { children: ReactNode; title: string; piece?: PieceKey }) {
  const { dataVersion } = useUiStore(); // re-render once the data source has been detected
  void dataVersion;
  if (isLive()) return <>{children}</>;
  if (isBooting()) return <PageHero title={title} note="Connecting to RealMemory…" />;
  return (
    <>
      <PageHero title={title} piece={piece} data={piece && AT_REST[piece]} note="This page needs the RealMemory service. You are looking at demo data." />
      <div className="pg">
        <section className="pg-sec">
          <CodeBlock code={'realmemory start\nrealmemory open'} label="Start the service on your computer and open the app it serves" />
        </section>
      </div>
    </>
  );
}
