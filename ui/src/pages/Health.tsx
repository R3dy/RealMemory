import { useMemo } from 'react';
import { Link } from 'react-router';
import { getMetrics, type Metric } from '@/lib/data';
import { ARCHIVE_THRESHOLD, daysUntilArchive, headlineOf } from '@/lib/memory-model';
import { useUiStore } from '@/lib/ui-store';
import { useMemories } from '@/lib/use-memories';
import { cn } from '@/lib/utils';

/**
 * HEALTH: one question, answered like a report. Is the memory making the
 * agent better, and what happens to it next?
 */

const EMPTY: Metric = { metric_name: '', count: 0, sum: 0, avg: 0, latest: 0, latest_at: '', series: [] };

function metric(name: string): Metric {
  return getMetrics(name)[0] ?? EMPTY;
}

const sumRange = (m: Metric, from: number, to: number) => m.series.slice(from, to).reduce((a, p) => a + p.value, 0);
const avgRange = (m: Metric, from: number, to?: number) => {
  const s = m.series.slice(from, to);
  return s.length ? s.reduce((a, p) => a + p.value, 0) / s.length : 0;
};

export default function Health() {
  const { aggregateVersion, dataVersion } = useUiStore();
  const { memories } = useMemories();

  const h = useMemo(() => {
    const hit = metric('recall_hit');
    const miss = metric('recall_miss');
    const len = Math.max(hit.series.length, miss.series.length, 1);
    const recallSeries = Array.from({ length: len }, (_, i) => {
      const a = hit.series[i]?.value ?? 0;
      const b = miss.series[i]?.value ?? 0;
      return a + b ? a / (a + b) : 0;
    });
    const recall = hit.sum + miss.sum ? hit.sum / (hit.sum + miss.sum) : 0;
    const acc = (f: number, t: number) => {
      const a = sumRange(hit, f, t);
      const b = sumRange(miss, f, t);
      return a + b ? a / (a + b) : 0;
    };
    const compliance = metric('preference_compliance');
    const bloat = metric('memory_bloat_ratio');
    const dup = metric('duplicate_rate');
    const score = Math.min(99, Math.round(recall * 50 + compliance.avg * 35 + (1 - bloat.latest) * 15));
    return {
      score,
      recall,
      recallSeries,
      recallDelta: (acc(len - 7, len) - acc(len - 14, len - 7)) * 100,
      compliance,
      complianceDelta: (avgRange(compliance, -7) - avgRange(compliance, -14, -7)) * 100,
      bloat,
      dup,
      reflex: {
        fire: metric('reflex_fire').sum,
        block: metric('reflex_block').sum,
        rewrite: metric('reflex_rewrite').sum,
        override: metric('reflex_override').sum,
      },
      surprise: {
        low: metric('prediction_error:low').sum,
        med: metric('prediction_error:med').sum,
        high: metric('prediction_error:high').sum,
      },
      corrections: metric('correction_stored').sum,
      rules: metric('schema_formation').sum,
      days: len,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aggregateVersion, dataVersion]);

  const forecast = useMemo(() => {
    const active = memories.filter((m) => m.status === 'active');
    const buckets = [7, 30, 60, 90];
    const counts = buckets.map((d) => active.filter((m) => (daysUntilArchive(m) ?? Infinity) <= d).length);
    const bins = new Array(20).fill(0) as number[];
    for (const m of memories) bins[Math.min(19, Math.floor(m.weight * 20))]++;
    const next = active
      .map((m) => ({ m, d: daysUntilArchive(m) ?? Infinity }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 5);
    return { buckets, counts, bins, next, active: active.length };
  }, [memories]);

  const verdict = h.score >= 75 ? 'Healthy and improving.' : h.score >= 55 ? 'Working, with room to grow.' : 'Needs attention.';

  return (
    <div className="safe-bottom mx-auto w-full max-w-[1320px] px-4 pb-20 pt-8 sm:px-8 sm:pt-12">
      {/* verdict */}
      <section className="grid grid-cols-[minmax(0,1fr)] items-end gap-10 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <p className="rm-eyebrow">Memory health · last {h.days} days</p>
          <h1 className="rm-display mt-4 text-[clamp(34px,4.6vw,60px)]">
            Is it getting smarter<span className="dot">?</span>
          </h1>
          <p className="mt-4 max-w-[560px] text-[15px] leading-[1.65] text-dim">
            Good memory means the agent finds the right thing when it needs it, follows how you like to work, and doesn't fill up with noise.
          </p>
        </div>
        <div className="flex items-end gap-5">
          <div className="relative">
            <p className="rm-num text-[clamp(96px,11vw,150px)] leading-[0.8]">{h.score}</p>
          </div>
          <div className="pb-2">
            <p className="rm-label">Health score</p>
            <p className="mt-2 max-w-[200px] text-[16px] font-semibold leading-snug text-hi">{verdict}</p>
            <p className="mt-1 text-[12px] text-faint">Recall 50% · following your preferences 35% · low clutter 15%</p>
          </div>
        </div>
      </section>

      {/* the three signals */}
      <section className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-px overflow-hidden rounded-[18px] border border-line bg-line lg:grid-cols-3">
        <Signal
          label="Finds the right memory"
          value={`${Math.round(h.recall * 100)}%`}
          delta={h.recallDelta}
          series={h.recallSeries}
          note="Share of recalls the agent actually used"
        />
        <Signal
          label="Follows your preferences"
          value={`${Math.round(h.compliance.avg * 100)}%`}
          delta={h.complianceDelta}
          series={h.compliance.series.map((p) => p.value)}
          note="Turns where it did things your way"
        />
        <Signal
          label="Clutter"
          value={`${Math.round(h.bloat.latest * 100)}%`}
          series={h.bloat.series.map((p) => p.value)}
          note={`Low-value share of memory · ${Math.round(h.dup.avg * 100)}% duplicates caught`}
          invert
        />
      </section>

      {/* what it did about it */}
      <section className="mt-16">
        <p className="rm-eyebrow">What it did about it</p>
        <h2 className="rm-display mt-4 text-[clamp(26px,3vw,40px)]">
          Mistakes caught before they happened<span className="dot">.</span>
        </h2>
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
          <div className="rm-card p-6">
            <div className="flex items-baseline justify-between">
              <p className="text-[15px] font-semibold text-hi">Reflexes</p>
              <p className="rm-label">{Math.round(h.reflex.fire + h.reflex.block + h.reflex.rewrite)} times</p>
            </div>
            <p className="mt-1 text-[13px] text-dim">Rules learned from past mistakes, checked before every tool call.</p>
            <Bars
              rows={[
                { label: 'Warned', value: h.reflex.fire, color: '#ab2b41' },
                { label: 'Rewrote the call', value: h.reflex.rewrite, color: '#cdd7dc' },
                { label: 'Blocked', value: h.reflex.block, color: '#fa2f4c' },
                { label: 'Overridden by the agent', value: h.reflex.override, color: '#4d5761' },
              ]}
            />
          </div>
          <div className="rm-card p-6">
            <div className="flex items-baseline justify-between">
              <p className="text-[15px] font-semibold text-hi">Surprises</p>
              <p className="rm-label">{Math.round(h.surprise.low + h.surprise.med + h.surprise.high)} predictions</p>
            </div>
            <p className="mt-1 text-[13px] text-dim">It predicts each step. Big surprises become new lessons.</p>
            <Stack
              parts={[
                { label: 'As expected', value: h.surprise.low, color: '#30363f' },
                { label: 'Somewhat surprised', value: h.surprise.med, color: '#97a3ab' },
                { label: 'Very surprised', value: h.surprise.high, color: '#fa2f4c' },
              ]}
            />
            <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-line bg-line">
              <div className="bg-surface px-4 py-3">
                <p className="rm-label">Corrections stored</p>
                <p className="rm-num mt-1 text-[26px]">{Math.round(h.corrections)}</p>
              </div>
              <div className="bg-surface px-4 py-3">
                <p className="rm-label">Rules formed in sleep</p>
                <p className="rm-num mt-1 text-[26px]">{Math.round(h.rules)}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* what happens next */}
      <section className="mt-16">
        <p className="rm-eyebrow">What happens next</p>
        <h2 className="rm-display mt-4 text-[clamp(26px,3vw,40px)]">
          Unused memories fade on their own<span className="dot">.</span>
        </h2>
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="rm-card p-6">
            <p className="text-[15px] font-semibold text-hi">Archiving soon, if nobody uses them</p>
            <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-line bg-line sm:grid-cols-4">
              {forecast.buckets.map((d, i) => (
                <div key={d} className="bg-surface px-3 py-3">
                  <p className="rm-label">{d} days</p>
                  <p className={cn('rm-num mt-1 text-[26px]', i === 0 && forecast.counts[0] > 0 && 'text-red')}>{forecast.counts[i]}</p>
                </div>
              ))}
            </div>
            <ul className="mt-5 flex flex-col">
              {forecast.next.map(({ m, d }) => (
                <li key={m.id}>
                  <Link to={`/memories/${m.id}`} className="group flex items-start gap-3 rounded-[10px] px-2 py-2 hover:bg-surface-2">
                    <span className="rm-mono w-[38px] shrink-0 pt-[2px] text-[11.5px] text-red-soft">{Math.round(d)}d</span>
                    <span className="line-clamp-1 text-[13.5px] text-steel group-hover:text-hi">{headlineOf(m)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="rm-card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-[15px] font-semibold text-hi">How strong everything is</p>
              <p className="rm-label">{memories.length} memories</p>
            </div>
            <Histogram bins={forecast.bins} />
            <div className="mt-3 flex justify-between text-[12px] text-faint">
              <span>Weak · archives below {ARCHIVE_THRESHOLD}</span>
              <span>Strong</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Signal({ label, value, delta, series, note, invert }: { label: string; value: string; delta?: number; series: number[]; note: string; invert?: boolean }) {
  const good = delta === undefined ? null : invert ? delta < 0 : delta >= 0;
  return (
    <div className="bg-surface p-6">
      <p className="text-[14px] font-semibold text-steel">{label}</p>
      <div className="mt-3 flex items-end gap-3">
        <p className="rm-num text-[52px] leading-none">{value}</p>
        {delta !== undefined && (
          <p className={cn('rm-mono pb-1.5 text-[12px]', good ? 'text-green' : 'text-red-soft')}>
            {delta >= 0 ? '+' : ''}
            {delta.toFixed(1)} pts / wk
          </p>
        )}
      </div>
      <Spark series={series} invert={invert} />
      <p className="mt-2 text-[12.5px] text-faint">{note}</p>
    </div>
  );
}

function Spark({ series, invert }: { series: number[]; invert?: boolean }) {
  const W = 300;
  const H = 54;
  if (series.length < 2) return <div className="mt-4 h-[54px]" />;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const pts = series.map((v, i) => [(i / (series.length - 1)) * W, H - 4 - ((v - min) / span) * (H - 10)] as const);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  const color = invert ? '#97a3ab' : '#f4f2ee';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 h-[54px] w-full" preserveAspectRatio="none" aria-hidden>
      <path d={`${d}L${W},${H}L0,${H}Z`} fill="url(#spark-fill)" opacity={0.5} />
      <defs>
        <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#cdd7dc" stopOpacity="0.14" />
          <stop offset="1" stopColor="#cdd7dc" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r={3} fill="#fa2f4c" />
    </svg>
  );
}

function Bars({ rows }: { rows: { label: string; value: number; color: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="mt-6 flex flex-col gap-3.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[150px_1fr_44px] items-center gap-3 text-[13px]">
          <span className="text-dim">{r.label}</span>
          <span className="h-[8px] overflow-hidden rounded-full bg-[#191d24]">
            <span className="block h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
          </span>
          <span className="rm-mono text-right text-[12px] text-steel">{Math.round(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

function Stack({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = Math.max(1, parts.reduce((a, p) => a + p.value, 0));
  return (
    <div className="mt-6">
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full">
        {parts.map((p) => (
          <span key={p.label} style={{ flex: p.value, background: p.color }} />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-dim">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-[2px]" style={{ background: p.color }} />
            {p.label} <span className="rm-mono text-faint">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Histogram({ bins }: { bins: number[] }) {
  const max = Math.max(1, ...bins);
  return (
    <div className="relative mt-6 flex h-[170px] items-end gap-[3px]">
      {bins.map((n, i) => {
        const w = (i + 0.5) / bins.length;
        const color = i === 0 ? '#fa2f4c' : w >= 0.66 ? '#e9eef1' : w >= 0.33 ? '#97a3ab' : '#4d5761';
        return (
          <span key={i} className="flex-1 rounded-t-[3px]" style={{ height: `${Math.max(2, (n / max) * 100)}%`, background: color }} title={`${(i / bins.length).toFixed(2)}–${((i + 1) / bins.length).toFixed(2)}: ${n}`} />
        );
      })}
    </div>
  );
}
