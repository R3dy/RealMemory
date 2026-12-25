import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { metric } from './ChartTheme';

/**
 * Health score: one composite number inside three thin sub-score rings
 * (recall, preference compliance, inverse bloat) on a Graphite track.
 */

function useCountUpValue(target: number, duration = 1200): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      setV(target * (1 - Math.pow(2, -10 * p)));
      if (p < 1) raf = requestAnimationFrame(tick);
      else setV(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return v;
}

function accuracy(mHit = metric('recall_hit'), mMiss = metric('recall_miss')): number {
  const h = mHit.sum;
  const ms = mMiss.sum;
  return h + ms === 0 ? 0 : h / (h + ms);
}

function accDelta7(): number {
  const hit = metric('recall_hit').series;
  const miss = metric('recall_miss').series;
  const acc = (from: number, to: number) => {
    let h = 0;
    let m = 0;
    for (let i = from; i < to; i++) {
      h += hit[i]?.value ?? 0;
      m += miss[i]?.value ?? 0;
    }
    return h + m === 0 ? 0 : h / (h + m);
  };
  return (acc(23, 30) - acc(16, 23)) * 100; // percentage points
}

export default function CortexGauge() {
  const sub = useMemo(() => {
    const recall = accuracy();
    const compliance = metric('preference_compliance').avg;
    const bloat = metric('memory_bloat_ratio').latest;
    const score = Math.round(recall * 50 + compliance * 35 + (1 - bloat) * 15);
    return { recall, compliance, bloat, score: Math.min(99, score) };
  }, []);

  const score = useCountUpValue(sub.score, 1200);
  const deltas = useMemo(
    () => ({
      recall: accDelta7(),
      compliance: (metric('preference_compliance').series.slice(-7).reduce((a, p) => a + p.value, 0) / 7 -
        metric('preference_compliance').series.slice(-14, -7).reduce((a, p) => a + p.value, 0) / 7) * 100,
      bloat: (metric('memory_bloat_ratio').latest - metric('memory_bloat_ratio').series[22]?.value) * 100,
    }),
    [],
  );

  const nominal = sub.score >= 80;
  const verdict = nominal ? 'Memory is healthy' : 'Memory needs attention';
  const verdictColor = nominal ? 'var(--ok)' : 'var(--reactor)';

  const rings = [
    { r: 176, v: sub.recall, color: '#6ea8fe', label: 'recall' },
    { r: 164, v: sub.compliance, color: '#22c55e', label: 'compliance' },
    { r: 152, v: 1 - sub.bloat, color: '#f5b342', label: 'inverse bloat' },
  ];

  const readouts = [
    { label: 'Recall accuracy', value: `${Math.round(sub.recall * 100)}%`, delta: deltas.recall, invert: false },
    { label: 'Compliance', value: `${Math.round(sub.compliance * 100)}%`, delta: deltas.compliance, invert: false },
    { label: 'Bloat', value: sub.bloat.toFixed(2), delta: deltas.bloat, invert: true },
  ];

  return (
    <div className="flex flex-wrap items-center gap-8">
      {/* gauge */}
      <div className="relative h-[240px] w-[240px] shrink-0">
        {/* sub-score ring segments */}
        <svg viewBox="0 0 512 512" className="absolute inset-0 h-full w-full -rotate-90">
          {rings.map((r) => (
            <circle key={`track-${r.label}`} cx="256" cy="256" r={r.r} fill="none" stroke="#252a34" strokeWidth="9" />
          ))}
          {rings.map((r) => (
            <motion.circle
              key={r.label}
              cx="256"
              cy="256"
              r={r.r}
              fill="none"
              stroke={r.color}
              strokeWidth="9"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: Math.min(1, Math.max(0, r.v)) }}
              transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <title>{r.label}</title>
            </motion.circle>
          ))}
        </svg>
        {/* center score */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-[56px] font-bold leading-none tracking-[-0.04em] text-hi">
            {Math.round(score)}
          </span>
          <span className="micro-label mt-1">health score</span>
          <div className="mt-1.5 flex gap-2">
            {rings.map((r) => (
              <span key={r.label} className="h-1 w-5 rounded-full" style={{ backgroundColor: r.color }} />
            ))}
          </div>
        </div>
      </div>

      {/* verdict + readouts */}
      <div className="min-w-[240px] flex-1">
        <h2 className="flex items-center gap-2.5 font-display text-[24px] font-semibold text-hi">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: verdictColor, boxShadow: `0 0 0 4px ${nominal ? 'rgba(34,197,94,.18)' : 'rgba(245,179,66,.18)'}` }} />
          {verdict}
        </h2>
        <p className="mt-1.5 text-[13px] text-dim">
          Score = recall 50% + preference compliance 35% + low bloat 15%
        </p>
        <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3">
          {readouts.map((r, i) => {
            const good = r.invert ? r.delta <= 0 : r.delta >= 0;
            const Icon = good ? TrendingUp : TrendingDown;
            const color = good ? 'var(--ok)' : 'var(--danger)';
            return (
              <div key={r.label}>
                <div className="micro-label">{r.label}</div>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="font-display text-[26px] font-semibold text-hi">{r.value}</span>
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 1.3 + i * 0.12, type: 'spring', stiffness: 400, damping: 15 }}
                    className="flex items-center gap-0.5 font-mono text-[11px] font-bold"
                    style={{ color }}
                  >
                    <Icon size={13} />
                    {Math.abs(r.delta).toFixed(1)}
                  </motion.span>
                </div>
                <div className="text-[11.5px] text-dim">vs. last week{r.invert ? ', lower is better' : ' (points)'}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
