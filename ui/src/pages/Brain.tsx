import { motion } from 'framer-motion';
import { Reveal, useLenis } from '@/components/brain/anim';
import ArousalGauge from '@/components/brain/ArousalGauge';
import BrainLoopPipeline from '@/components/brain/BrainLoopPipeline';
import ReflexCore from '@/components/brain/ReflexCore';
import PredictPanel from '@/components/brain/PredictPanel';
import WorkingMemoryWindow from '@/components/brain/WorkingMemoryWindow';
import ConsolidationPanel from '@/components/brain/ConsolidationPanel';
import ScrubPanel from '@/components/brain/ScrubPanel';
import { useBrainStream, type LivenessBadge } from '@/lib/use-brain-stream';

/**
 * SYNTHETIC BRAIN (/brain) — brain.md.
 * Mission-control of the six cognitive subsystems: brain-loop, reflex,
 * predict, working memory, consolidate, scrub. Driven by real brain events
 * (synthetic-self Phase 8) — the LIVE/STALE/DEMO badge reflects real event
 * recency, not a simulation.
 */
const BADGE_CONFIG: Record<LivenessBadge, { label: string; color: string; bg: string }> = {
  live: { label: 'LIVE', color: '#22c55e', bg: 'rgba(34,197,94,0.12)' },
  stale: { label: 'STALE', color: '#f5b342', bg: 'rgba(245,179,66,0.12)' },
  idle: { label: 'IDLE', color: '#cdd7dc', bg: 'rgba(205,215,220,0.12)' },
  empty: { label: 'NO SIGNAL', color: '#9ba5a7', bg: 'rgba(138,151,171,0.08)' },
  demo: { label: 'DEMO', color: '#9ba5a7', bg: 'rgba(138,151,171,0.08)' },
};

export default function Brain() {
  useLenis();
  const { badge } = useBrainStream();
  const badgeCfg = BADGE_CONFIG[badge];

  return (
    <div className="relative z-10 mx-auto w-full max-w-[1500px] px-4 pb-16 pt-8 lg:px-8">
      {/* SECTION 1 — header + arousal strip */}
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="rh-eyebrow">Synthetic brain</p>
          <h1 className="rh-h1">
            How it thinks, live<span className="text-arc">.</span>
          </h1>
          <div className="mt-3 flex items-center gap-3 text-[13.5px] text-dim">
            <span>Six subsystems, driven by real brain events.</span>
            {/* LIVE/STALE/DEMO badge — driven by real event recency (§5.5) */}
            <span className="rh-chip" title="How recent the last brain event is">
              <i style={{ background: badgeCfg.color, boxShadow: badge === 'live' ? `0 0 0 3px ${badgeCfg.bg}` : undefined }} />
              {badgeCfg.label}
            </span>
          </div>
        </div>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.2 }}
        >
          <ArousalGauge />
        </motion.div>
      </header>

      {/* subsystem grid */}
      <div className="mt-6 grid grid-cols-12 gap-4">
        {/* SECTION 2 — brain-loop pipeline (full width) */}
        <Reveal className="col-span-12">
          <BrainLoopPipeline />
        </Reveal>

        {/* SECTIONS 3 + 4 — reflex core + predict (7 + 5) */}
        <Reveal className="col-span-12 xl:col-span-7" amount={0.15}>
          <ReflexCore />
        </Reveal>
        <Reveal className="col-span-12 xl:col-span-5" amount={0.15} delay={0.1}>
          <PredictPanel />
        </Reveal>

        {/* SECTION 5 — working memory window (full width) */}
        <Reveal className="col-span-12" amount={0.2}>
          <WorkingMemoryWindow />
        </Reveal>

        {/* SECTIONS 6 + 7 — consolidate + scrub (7 + 5) */}
        <Reveal className="col-span-12 xl:col-span-7" amount={0.15}>
          <ConsolidationPanel />
        </Reveal>
        <Reveal className="col-span-12 xl:col-span-5" amount={0.15} delay={0.1}>
          <ScrubPanel />
        </Reveal>
      </div>
    </div>
  );
}
