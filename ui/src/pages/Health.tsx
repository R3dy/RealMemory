import { useMemo } from 'react';
import { Link } from 'react-router';
import { getDataSourceInfo, getMetrics, type Metric } from '@/lib/data';
import { archiveLine, daysUntilArchive, halfLifeDays, headlineOf, strengthOf } from '@/lib/memory-model';
import { useUiStore } from '@/lib/ui-store';
import { useMemories } from '@/lib/use-memories';
import { cn } from '@/lib/utils';
import { useStudio, type Knowledge } from '@/studio/api';
import { ago, type ServiceStatus } from '@/studio/service-api';

/**
 * MEMORY HEALTH: what gets used, what is weak, what gets archived next and
 * what waits for a person. Everything is counted from the stored memories.
 * What an agent measured about itself only shows when an agent reported it;
 * there is no overall score, because nothing here measures one.
 */

const EMPTY: Metric = { metric_name: '', count: 0, sum: 0, avg: 0, latest: 0, latest_at: '', series: [] };
const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '–');
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export default function Health() {
  const { memories } = useMemories();
  const status = useStudio<ServiceStatus>('/api/service/status');
  const knowledge = useStudio<{ knowledge: Knowledge[] }>('/api/knowledge');

  const h = useMemo(() => {
    const active = memories.filter((m) => m.status === 'active');
    const horizons = [7, 30, 60, 90];
    const bins = new Array(20).fill(0) as number[];
    for (const m of active) bins[Math.min(19, Math.floor(m.weight * 20))]++;
    return {
      active: active.length,
      archived: memories.length - active.length,
      recalled: active.filter((m) => m.accessCount > 0).length,
      strong: active.filter((m) => strengthOf(m) === 'strong').length,
      medium: active.filter((m) => strengthOf(m) === 'medium').length,
      weak: active.filter((m) => strengthOf(m) === 'weak').length,
      noProject: active.filter((m) => !m.project).length,
      horizons,
      soon: horizons.map((d) => active.filter((m) => (daysUntilArchive(m) ?? Infinity) <= d).length),
      bins,
      next: active
        .map((m) => ({ m, d: daysUntilArchive(m) ?? Infinity }))
        .filter((x) => x.d < Infinity)
        .sort((a, b) => a.d - b.d)
        .slice(0, 5),
    };
  }, [memories]);

  const upkeep = status.data?.maintenance;
  const last = upkeep?.last;
  const waiting = (knowledge.data?.knowledge ?? []).filter((k) => k.status === 'candidate' || k.status === 'needs_review').length;

  return (
    <div className="safe-bottom mx-auto w-full max-w-[1320px] px-4 pb-20 pt-8 sm:px-8 sm:pt-12">
      <header>
        <h1 className="rm-display text-[clamp(34px,4.6vw,60px)]">
          Memory health<span className="dot">.</span>
        </h1>
        <p className="mt-4 max-w-[560px] text-[15px] leading-[1.65] text-dim">
          What your agents use, what is getting weak, and what needs you. Counted from the {plural(h.active, 'memory', 'memories')} stored now.
        </p>
      </header>

      <section className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-px overflow-hidden rounded-[18px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Recalled at least once" value={share(h.recalled, h.active)} note={`${h.recalled.toLocaleString()} of ${h.active.toLocaleString()}. The other ${(h.active - h.recalled).toLocaleString()} have never come up in a recall.`} />
        <Fact label="Weak" value={share(h.weak, h.active)} note={`${h.weak.toLocaleString()} weak, ${h.medium.toLocaleString()} medium, ${h.strong.toLocaleString()} strong. New memories start in the middle or lower and gain strength when they are used.`} to="/memories?strength=weak" />
        <Fact label="Archived in 30 days if unused" value={h.soon[1].toLocaleString()} note={h.archived ? `${plural(h.archived, 'memory is', 'memories are')} archived already.` : 'Nothing is archived yet.'} to={h.archived ? '/memories?strength=archived' : undefined} />
        <Fact
          label="Last clean-up"
          value={last ? ago(last.finishedAt) : '–'}
          note={
            last
              ? `${last.errors.length ? `${plural(last.errors.length, 'step', 'steps')} failed. ` : ''}Merged ${plural(last.duplicatesMerged, 'duplicate', 'duplicates')}, formed ${plural(last.rulesFormed, 'rule', 'rules')}.${upkeep?.enabled ? ` Runs every ${upkeep.intervalHours} h.` : ' Switched off in Settings.'}`
              : getDataSourceInfo().mode === 'live'
                ? 'The background clean-up has not run yet.'
                : 'Only a running RealMemory service cleans up.'
          }
        />
      </section>

      {(waiting > 0 || h.noProject > 0) && (
        <section className="mt-12">
          <h2 className="text-[20px] font-semibold text-hi">Needs you</h2>
          <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
            {waiting > 0 && (
              <Todo to="/forge" title={`${plural(waiting, 'rule', 'rules')} to review`}>
                Drafted from what your memories have in common. Agents don't get {waiting === 1 ? 'it' : 'them'} until you approve.
              </Todo>
            )}
            {h.noProject > 0 && (
              <Todo to="/atlas?project=" title={`${plural(h.noProject, 'memory', 'memories')} without a project`}>
                Nobody recorded where {h.noProject === 1 ? 'it' : 'they'} came from. Look through {h.noProject === 1 ? 'it' : 'them'} and archive what is no longer true.
              </Todo>
            )}
          </ul>
        </section>
      )}

      <section className="mt-14">
        <h2 className="text-[20px] font-semibold text-hi">What gets archived next</h2>
        <p className="mt-2 max-w-[620px] text-[14px] leading-[1.6] text-dim">
          A memory nobody uses loses half its strength about every {Math.round(halfLifeDays())} days. Below {archiveLine()} it is archived: agents stop getting it, and you can restore it. Your preferences are the exception: they stay until you change them.
        </p>
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="rm-card p-6">
            <p className="text-[15px] font-semibold text-hi">Archived within, if nobody uses them</p>
            <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-line bg-line sm:grid-cols-4">
              {h.horizons.map((d, i) => (
                <div key={d} className="bg-surface px-3 py-3">
                  <p className="rm-label">{d} days</p>
                  <p className={cn('rm-num mt-1 text-[26px]', i === 0 && h.soon[0] > 0 && 'text-red')}>{h.soon[i].toLocaleString()}</p>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[13px] text-dim">The first ones</p>
            <ul className="mt-1 flex flex-col">
              {h.next.map(({ m, d }) => (
                <li key={m.id}>
                  <Link to={`/memories/${m.id}`} className="group flex min-h-11 items-center gap-3 rounded-[10px] px-2 py-2 hover:bg-surface-2">
                    <span className="rm-mono w-[52px] shrink-0 text-[11.5px] text-red-soft">{Math.round(d)} days</span>
                    <span className="line-clamp-1 text-[13.5px] text-steel group-hover:text-hi">{headlineOf(m)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="rm-card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-[15px] font-semibold text-hi">How strong everything is</p>
              <p className="text-[12.5px] text-faint">{plural(h.active, 'memory', 'memories')}</p>
            </div>
            <Histogram bins={h.bins} />
            <div className="mt-3 flex justify-between text-[12px] text-faint">
              <span>Weak</span>
              <span>Strong</span>
            </div>
          </div>
        </div>
      </section>

      <Measured />
    </div>
  );
}

/** What the OpenCode plugin measured while it worked. Nothing at all when no agent reported anything. */
function Measured() {
  const { aggregateVersion, dataVersion } = useUiStore();
  const h = useMemo(() => {
    if (getMetrics().length === 0) return null;
    const metric = (name: string) => getMetrics(name)[0] ?? EMPTY;
    const hit = metric('recall_hit');
    const miss = metric('recall_miss');
    const missOn = new Map(miss.series.map((p) => [p.date, p.value]));
    return {
      recalls: hit.sum + miss.sum,
      hits: hit.sum,
      recallSeries: hit.series.filter((p) => p.value + (missOn.get(p.date) ?? 0) > 0).map((p) => p.value / (p.value + (missOn.get(p.date) ?? 0))),
      compliance: metric('preference_compliance'),
      bloat: metric('memory_bloat_ratio'),
      reflex: { warned: metric('reflex_fire').sum, blocked: metric('reflex_block').sum, rewrote: metric('reflex_rewrite').sum, overridden: metric('reflex_override').sum },
      surprise: { low: metric('prediction_error:low').sum, med: metric('prediction_error:med').sum, high: metric('prediction_error:high').sum },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aggregateVersion, dataVersion]);
  if (!h) return null;
  const reflexes = h.reflex.warned + h.reflex.blocked + h.reflex.rewrote;
  const predictions = h.surprise.low + h.surprise.med + h.surprise.high;
  return (
    <section className="mt-16">
      <h2 className="text-[20px] font-semibold text-hi">Measured by the OpenCode plugin</h2>
      <p className="mt-2 max-w-[620px] text-[14px] leading-[1.6] text-dim">Only sessions with the plugin loaded report these. Other agents don't.</p>
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-px overflow-hidden rounded-[18px] border border-line bg-line lg:grid-cols-3">
        {h.recalls > 0 && <Signal label="Recalled memories it used" value={share(h.hits, h.recalls)} series={h.recallSeries} note={`${Math.round(h.hits).toLocaleString()} of ${Math.round(h.recalls).toLocaleString()} checks`} />}
        {h.compliance.count > 0 && <Signal label="Turns that followed your preferences" value={`${Math.round(h.compliance.avg * 100)}%`} series={h.compliance.series.map((p) => p.value)} note={`Average of ${h.compliance.count.toLocaleString()} measurements`} />}
        {h.bloat.count > 0 && <Signal label="Low-value share of memory" value={`${Math.round(h.bloat.latest * 100)}%`} series={h.bloat.series.map((p) => p.value)} note="Latest measurement" />}
      </div>
      {(reflexes > 0 || predictions > 0) && (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
          {reflexes > 0 && (
            <div className="rm-card p-6">
              <p className="text-[15px] font-semibold text-hi">Tool calls checked against past mistakes</p>
              <Bars
                rows={[
                  { label: 'Warned', value: h.reflex.warned, color: '#ab2b41' },
                  { label: 'Rewrote the call', value: h.reflex.rewrote, color: '#cdd7dc' },
                  { label: 'Blocked', value: h.reflex.blocked, color: '#fa2f4c' },
                  { label: 'Agent went ahead anyway', value: h.reflex.overridden, color: '#4d5761' },
                ]}
              />
            </div>
          )}
          {predictions > 0 && (
            <div className="rm-card p-6">
              <p className="text-[15px] font-semibold text-hi">How often a step went as it predicted</p>
              <Stack
                parts={[
                  { label: 'As expected', value: h.surprise.low, color: '#30363f' },
                  { label: 'Somewhat surprised', value: h.surprise.med, color: '#97a3ab' },
                  { label: 'Very surprised', value: h.surprise.high, color: '#fa2f4c' },
                ]}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Fact({ label, value, note, to }: { label: string; value: string; note: string; to?: string }) {
  return (
    <div className="bg-surface p-5 sm:p-6">
      <p className="text-[14px] font-semibold text-steel">{label}</p>
      <p className="rm-num mt-3 text-[clamp(30px,3.4vw,42px)] leading-none">{value}</p>
      <p className="mt-3 text-[13px] leading-[1.5] text-dim">{note}</p>
      {to && (
        <Link to={to} className="-mb-2 mt-1 inline-flex min-h-11 items-center text-[13.5px] text-steel underline underline-offset-4 hover:text-hi sm:min-h-8">
          See them
        </Link>
      )}
    </div>
  );
}

function Todo({ to, title, children }: { to: string; title: string; children: React.ReactNode }) {
  return (
    <li>
      <Link to={to} className="rm-card group flex h-full flex-col p-5 hover:bg-surface-2">
        <span className="text-[15px] font-semibold text-hi">{title}</span>
        <span className="mt-1.5 text-[13.5px] leading-[1.55] text-dim group-hover:text-steel">{children}</span>
      </Link>
    </li>
  );
}

function Signal({ label, value, series, note }: { label: string; value: string; series: number[]; note: string }) {
  return (
    <div className="bg-surface p-6">
      <p className="text-[14px] font-semibold text-steel">{label}</p>
      <p className="rm-num mt-3 text-[44px] leading-none">{value}</p>
      <Spark series={series} />
      <p className="mt-2 text-[12.5px] text-faint">{note}</p>
    </div>
  );
}

function Spark({ series }: { series: number[] }) {
  const W = 300;
  const H = 54;
  if (series.length < 2) return <div className="mt-4 h-[54px]" />;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const pts = series.map((v, i) => [(i / (series.length - 1)) * W, H - 4 - ((v - min) / span) * (H - 10)] as const);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 h-[54px] w-full" preserveAspectRatio="none" aria-hidden>
      <path d={`${d}L${W},${H}L0,${H}Z`} fill="url(#spark-fill)" opacity={0.5} />
      <defs>
        <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#cdd7dc" stopOpacity="0.14" />
          <stop offset="1" stopColor="#cdd7dc" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d} fill="none" stroke="#f4f2ee" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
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
