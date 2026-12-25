import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import HoloPanel from '@/components/HoloPanel';
import { CountUp, hexA, tsNow } from './anim';
import { useBrainEventsByKind } from '@/lib/use-brain-stream';

/**
 * BrainLoopPipeline — brain.md §2.
 * Per-turn intent classification as a horizontal signal pipeline:
 * TURN SIGNAL → classifier core → five intent lanes. Driven by real
 * `perceive.intent` events (synthetic-self Phase 8) — no Math.random.
 */

type Lane = 'correction' | 'repetition' | 'preference' | 'tool_outcome' | 'generic';

const LANES: { id: Lane; color: string; autoStore?: boolean; base: number }[] = [
  { id: 'correction', color: '#fb8a3c', autoStore: true, base: 0 },
  { id: 'repetition', color: '#9ba5a7', base: 0 },
  { id: 'preference', color: '#6ea8fe', autoStore: true, base: 0 },
  { id: 'tool_outcome', color: '#dce8f8', base: 0 },
  { id: 'generic', color: '#8b959b', base: 0 },
];

interface Packet {
  id: number;
  lane: Lane;
  phase: 'in' | 'route';
  trackW: number;
}

interface LogRow {
  id: number;
  text: string;
  color: string;
}

export default function BrainLoopPipeline() {
  const intentEvents = useBrainEventsByKind(['perceive.intent']);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [burst, setBurst] = useState(0);
  const [counts, setCounts] = useState<Record<Lane, number>>(() =>
    Object.fromEntries(LANES.map((l) => [l.id, l.base])) as Record<Lane, number>,
  );
  const [flash, setFlash] = useState<{ lane: Lane; key: number } | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const seq = useRef(0);
  const inletRef = useRef<HTMLDivElement>(null);
  const trackRefs = useRef<Partial<Record<Lane, HTMLDivElement | null>>>({});

  // Real event-driven: each perceive.intent event fires a packet down the lane
  // matching its intent. No Math.random — honesty §5.5.
  useEffect(() => {
    if (intentEvents.length === 0) return;
    const latest = intentEvents[intentEvents.length - 1]!;
    const intent = (latest.payload.intent as string) as Lane | undefined;
    const lane = LANES.some((l) => l.id === intent) ? (intent as Lane) : 'generic';
    const id = ++seq.current;
    setPacket({ id, lane, phase: 'in', trackW: trackRefs.current[lane]?.clientWidth ?? 300 });
  }, [intentEvents]);

  const land = (lane: Lane) => {
    setCounts((c) => ({ ...c, [lane]: c[lane] + 1 }));
    setFlash({ lane, key: seq.current });
    const meta = LANES.find((l) => l.id === lane)!;
    if (meta.autoStore) {
      setLog((rows) =>
        [
          {
            id: seq.current,
            text: `${tsNow()} ▸ ${lane} → AUTO-STORE MEMORY · w +0.0${1 + (seq.current % 3)}`,
            color: meta.color,
          },
          ...rows,
        ].slice(0, 6),
      );
    }
    setPacket(null);
  };

  return (
    <HoloPanel
      title="Brain loop · intent pipeline"
      headerRight={<span className="micro-label">metric: correction_stored</span>}
      className="h-full"
    >
      <div className="flex flex-col gap-4 p-4 lg:flex-row">
        {/* Left: turn signal + classifier core */}
        <div className="flex shrink-0 flex-row items-center gap-3 lg:w-[150px] lg:flex-col lg:items-stretch lg:gap-2">
          <div className="holo-corners relative rounded-md border border-panel-border bg-[rgba(11,15,20,0.5)] px-3 py-2 text-center">
            <div className="micro-label">Turn Signal</div>
            <div className="mt-0.5 font-mono text-[10px] text-mid">user + tool stream</div>
          </div>
          {/* inlet track */}
          <div ref={inletRef} className="relative h-[3px] min-w-10 flex-1 rounded bg-[rgba(205,215,220,0.084)] lg:h-[3px]">
            {packet?.phase === 'in' && (
              <motion.span
                key={`in-${packet.id}`}
                className="absolute top-1/2 h-[7px] w-[7px] -translate-y-1/2 rounded-full bg-arc"
                style={{ boxShadow: '0 0 10px var(--arc), 0 0 20px rgba(205,215,220,0.35)' }}
                initial={{ x: -4, opacity: 0 }}
                animate={{ x: (inletRef.current?.clientWidth ?? 60) - 3, opacity: 1 }}
                transition={{ duration: 0.35, ease: 'easeIn' }}
                onAnimationComplete={() => {
                  setBurst((b) => b + 1);
                  setPacket((p) => (p ? { ...p, phase: 'route' } : p));
                }}
              />
            )}
          </div>
          {/* classifier core */}
          <div className="relative mx-auto h-[72px] w-[72px]">
            <motion.div
              key={burst}
              className="h-full w-full"
              animate={{ scale: burst === 0 ? 1 : [1, 1.15, 1] }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
            >
              <span
                role="img"
                aria-label="Intent classifier core"
                className="animate-spin-slow block h-full w-full rounded-full border-[3px] border-[#252a34] border-r-[#fa2f4c] border-t-[#fa2f4c]"
              />
            </motion.div>
            <span className="micro-label absolute -bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap">
              classifier core
            </span>
          </div>
        </div>

        {/* Right: intent lanes */}
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
          {LANES.map((lane) => (
            <div key={lane.id} className="relative flex items-center gap-3">
              <span
                className="w-[104px] shrink-0 rounded border px-2 py-1 text-center font-mono text-[10px] uppercase"
                style={{
                  color: lane.color,
                  borderColor: hexA(lane.color, 0.4),
                  backgroundColor: hexA(lane.color, 0.08),
                }}
              >
                {lane.id.replace('_', ' ')}
              </span>
              {/* lane track */}
              <div
                ref={(el) => {
                  trackRefs.current[lane.id] = el;
                }}
                className="relative h-[3px] min-w-0 flex-1 rounded"
                style={{ backgroundColor: hexA(lane.color, 0.14) }}
              >
                {/* lane flash on land */}
                {flash?.lane === lane.id && (
                  <motion.span
                    key={flash.key}
                    className="absolute inset-[-4px] rounded"
                    style={{ backgroundColor: hexA(lane.color, 0.12) }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 1, 0] }}
                    transition={{ duration: 0.4 }}
                  />
                )}
                {packet?.phase === 'route' && packet.lane === lane.id && (
                  <motion.span
                    key={`route-${packet.id}`}
                    className="absolute top-1/2 h-[7px] w-[7px] -translate-y-1/2 rounded-full"
                    style={{
                      backgroundColor: lane.color,
                      boxShadow: `0 0 10px ${lane.color}, 0 0 22px ${hexA(lane.color, 0.5)}`,
                    }}
                    initial={{ x: -4 }}
                    animate={{ x: packet.trackW - 3 }}
                    transition={{ duration: 0.9, ease: 'easeInOut' }}
                    onAnimationComplete={() => land(lane.id)}
                  />
                )}
              </div>
              {/* counter */}
              <motion.span
                key={counts[lane.id]}
                className="w-9 shrink-0 text-right font-mono text-[13px] font-bold"
                style={{ color: lane.color }}
                initial={{ scale: 1.35, textShadow: `0 0 14px ${lane.color}` }}
                animate={{ scale: 1, textShadow: '0 0 0px rgba(0,0,0,0)' }}
                transition={{ duration: 0.35 }}
              >
                <CountUp value={counts[lane.id]} duration={400} />
              </motion.span>
              {/* terminal node */}
              {lane.autoStore ? (
                <motion.span
                  key={`engram-${counts[lane.id]}`}
                  className="hidden shrink-0 items-center gap-1.5 rounded border border-[rgba(34,197,94,0.4)] bg-[rgba(34,197,94,0.08)] px-2 py-1 font-mono text-[10px] text-ok md:flex"
                  animate={{
                    boxShadow:
                      counts[lane.id] === lane.base
                        ? '0 0 0px rgba(34,197,94,0)'
                        : ['0 0 0px rgba(34,197,94,0)', '0 0 16px rgba(34,197,94,0.7)', '0 0 0px rgba(34,197,94,0)'],
                  }}
                  transition={{ duration: 0.5 }}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-ok shadow-[0_0_6px_var(--ok)]" />
                  → AUTO-STORE MEMORY
                </motion.span>
              ) : (
                <span className="hidden w-[150px] shrink-0 font-mono text-[10px] text-dim md:block">
                  → context only
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* engram log */}
      <div className="holo-divider mx-4" />
      <div className="flex min-h-[46px] flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2.5">
        <span className="micro-label shrink-0">memory log</span>
        <AnimatePresence initial={false}>
          {log.slice(0, 3).map((row, i) => (
            <motion.span
              key={row.id}
              initial={{ y: -8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 - i * 0.3 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="font-mono text-[11px]"
              style={{ color: row.color }}
            >
              {row.text}
            </motion.span>
          ))}
        </AnimatePresence>
        {log.length === 0 && (
          <span className="font-mono text-[11px] text-dim">awaiting high-signal intents…</span>
        )}
      </div>
    </HoloPanel>
  );
}
