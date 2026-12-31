import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import Section from '@/components/stage/Section';
import { Columns } from '@/components/viz/Columns';
import { Curve } from '@/components/viz/Curve';
import { Count, Fill, Gauge, Ring } from '@/components/viz/Gauge';
import { getDataSourceInfo, getMetrics, isBooting, type Metric } from '@/lib/data';
import { archiveLine, daysUntilArchive, halfLifeDays, headlineOf, strengthOf } from '@/lib/memory-model';
import { useUiStore } from '@/lib/ui-store';
import { useMemories } from '@/lib/use-memories';
import { useStudio } from '@/studio/api';
import Icon from '@/studio/Icon';
import MemoryDialog from '@/studio/MemoryDialog';
import { ago, type ServiceStatus } from '@/studio/service-api';
import { useNow } from '@/lib/use-now';

/**
 * MEMORY HEALTH: what gets used, what is weak, what gets archived next and
 * what waits for a person. Everything is counted from the stored memories.
 * The forecast follows the store's own rule for forgetting, and the
 * hourglass lets fall what is gone by the day you point at. What an agent measured about itself only shows
 * when an agent reported it; there is no overall score, because nothing here
 * measures one.
 */

const EMPTY: Metric = { metric_name: '', count: 0, sum: 0, avg: 0, latest: 0, latest_at: '', series: [] };
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const BINS = 20;
const PLAY_MS = 7000;

export default function Health() {
  const { memories } = useMemories();
  const status = useStudio<ServiceStatus>('/api/service/status', { pollMs: 60_000 });
  const [day, setDay] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [bin, setBin] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);

  const h = useMemo(() => {
    const active = memories.filter((m) => m.status === 'active');
    const left = new Map(active.map((m) => [m.id, daysUntilArchive(m) ?? Infinity]));
    const fades = [...left.values()].filter((d) => d < Infinity);
    // Up to the day the last one goes, in whole months.
    const span = Math.max(30, Math.ceil(Math.max(0, ...fades) / 30) * 30);
    const bins = new Array(BINS).fill(0) as number[];
    for (const m of active) bins[Math.min(BINS - 1, Math.floor(m.weight * BINS))]++;
    const of = (s: string) => active.filter((m) => strengthOf(m) === s).length;
    return {
      active,
      byId: new Map(active.map((m) => [m.id, m])),
      left,
      span,
      forecast: Array.from({ length: 61 }, (_, i) => (i / 60) * span).map((x) => ({ x, y: active.filter((m) => left.get(m.id)! > x).length })),
      archived: memories.length - active.length,
      recalled: active.filter((m) => m.accessCount > 0).length,
      strong: of('strong'),
      medium: of('medium'),
      weak: of('weak'),
      noProject: active.filter((m) => !m.project).length,
      bins,
      next: active
        .map((m) => ({ m, d: left.get(m.id)! }))
        .filter((x) => x.d < Infinity)
        .sort((a, b) => a.d - b.d)
        .slice(0, 6),
    };
  }, [memories]);

  useEffect(() => {
    if (!playing) return;
    const from = performance.now();
    let raf = requestAnimationFrame(function run(t) {
      const k = (t - from) / PLAY_MS;
      if (k >= 1.25) {
        setPlaying(false);
        setDay(null);
        return;
      }
      setDay(Math.min(1, k) * h.span);
      raf = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing, h.span]);

  // Whole days, so the picture is not asked for something new on every frame.
  const at = day === null ? null : Math.round(day);
  const lit = useMemo(() => (bin === null || at !== null ? null : new Set(h.active.filter((m) => Math.min(BINS - 1, Math.floor(m.weight * BINS)) === Number(bin)).map((m) => m.id))), [at, bin, h]);
  const grains = useMemo(() => memories.map((m) => ({ id: m.id, strength: m.weight, archived: m.status === 'archived', until: h.left.get(m.id) ?? 0 })), [memories, h]);
  const glass = useMemo(() => ({ grains, day: at ?? 0, lit }), [grains, at, lit]);
  const remaining = at === null ? 0 : h.active.filter((m) => h.left.get(m.id)! > at).length;
  const share = h.active.length ? h.recalled / h.active.length : 0;
  const ticks = [0, h.span / 2, h.span];
  const empty = !memories.length && !isBooting();

  return (
    <>
      <PageHero
        title={empty ? 'No memories yet' : 'Memory health'}
        size="tall"
        piece="hourglass"
        data={glass}
        label={`An hourglass with one grain for each memory. ${h.active.length.toLocaleString()} above that agents get, ${h.archived.toLocaleString()} below that are archived.`}
        onPick={(id) => id && setOpened(id)}
        figure={at !== null ? remaining.toLocaleString() : bin !== null ? h.bins[Number(bin)].toLocaleString() : h.active.length ? <Count value={share * 100} suffix="%" /> : undefined}
        unit={at !== null ? <>left in {plural(at, 'day', 'days')} if none is used</> : bin !== null ? <>with a strength of {strengthRange(Number(bin))}</> : 'of memories have been recalled'}
        note={at === null && bin === null && h.active.length > 0 ? `${h.recalled.toLocaleString()} of ${h.active.length.toLocaleString()}. The other ${(h.active.length - h.recalled).toLocaleString()} have never come up.` : !empty ? undefined : 'Each one becomes a grain in this glass: above while agents get it, below once it is archived.'}
      >
        {h.active.length > 0 && (
          <div className="hl-forecast">
            <button type="button" className="hl-play" aria-label={playing ? 'Stop' : 'Play what is forgotten if nobody uses it'} onClick={() => (playing ? (setPlaying(false), setDay(null)) : setPlaying(true))}>
              <Icon name={playing ? 'pause' : 'play'} />
            </button>
            <Curve
              label="Memories left if none is used, by day"
              points={h.forecast}
              max={h.active.length}
              height={150}
              at={playing ? day : undefined}
              onScrub={(p) => {
                setPlaying(false);
                setDay(p?.x ?? null);
              }}
              ticks={ticks}
              xText={(x) => (Math.round(x) === 0 ? 'today' : `${Math.round(x)} days`)}
              yText={(y) => `${plural(Math.round(y), 'memory', 'memories')} left`}
            />
          </div>
        )}
      </PageHero>

      <div className="pg">
        <Section
          title="Strength"
          note={`Unused, a memory loses half its strength about every ${Math.round(halfLifeDays())} days. Below ${archiveLine()} it is archived: agents stop getting it, and you can restore it. Your preferences never are.`}
        >
          <div className="pg-gauges">
            {(['strong', 'medium', 'weak'] as const).map((s) => (
              <Link key={s} to={`/memories?strength=${s}`} className="hl-gauge">
                <Gauge value={h[s]} max={h.active.length} red={s === 'weak'} label={{ strong: 'Strong', medium: 'Medium', weak: 'Weak' }[s]} note={`${h.active.length ? Math.round((h[s] / h.active.length) * 100) : 0}% of all`}>
                  <Count value={h[s]} />
                </Gauge>
              </Link>
            ))}
            <Upkeep status={status.data} />
          </div>
          <div className="hl-bins">
            <Columns
              height={150}
              labels="none"
              picked={bin}
              onPick={(k) => setBin((was) => (was === k ? null : k))}
              items={h.bins.map((value, i) => ({ key: String(i), label: '', value, red: i < BINS * 0.33 - 0.5, text: `${plural(value, 'memory', 'memories')} with a strength of ${strengthRange(i)}` }))}
            />
            <div className="hl-ends">
              <span>Weakest</span>
              <span>Strongest</span>
            </div>
          </div>
        </Section>

        <div className="pg-2">
          <Section title="Archived first" note={h.next.length ? 'If nobody uses them.' : undefined}>
            {h.next.length ? (
              <ul className="pg-list">
                {h.next.map(({ m, d }) => (
                  <li key={m.id}>
                    <Link to={`/memories/${m.id}`} className="pg-row">
                      <Ring share={m.weight} red={d < 30} />
                      <strong className="pg-clamp">{headlineOf(m)}</strong>
                      <span className="pg-end">{plural(Math.round(d), 'day', 'days')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pg-dim">Nothing is fading.</p>
            )}
          </Section>
          <Section title="Look through">
            <ul className="pg-list">
              {h.noProject > 0 && (
                <Todo to="/atlas?project=" n={h.noProject} title="without a project" note="Nobody recorded where they came from." />
              )}
              <Todo to="/memories?strength=weak" n={h.weak} title="weak" note="New ones start low and gain strength when they are used." />
              {h.archived > 0 && <Todo to="/memories?strength=archived" n={h.archived} title="archived" note="Agents don't get them. You can restore any of them." />}
            </ul>
          </Section>
        </div>

        <Measured />
      </div>
      <MemoryDialog id={opened} onClose={() => setOpened(null)} />
    </>
  );
}

const strengthRange = (i: number) => `${(i / BINS).toFixed(2)} to ${((i + 1) / BINS).toFixed(2)}`;

/** The background clean-up: how far it is to the next run, and what the last one did. */
function Upkeep({ status }: { status: ServiceStatus | null | undefined }) {
  const now = useNow(30_000);
  const up = status?.maintenance;
  if (!up) return getDataSourceInfo().mode === 'live' ? null : <Gauge value={null} label="Clean-up" note="Only a running RealMemory service cleans up.">–</Gauge>;
  const last = up.last;
  const every = up.intervalHours * 3_600_000;
  const since = last ? now - Date.parse(last.finishedAt) : 0;
  const hours = Math.max(0, (every - since) / 3_600_000);
  const did = last ? `Last one ${ago(last.finishedAt)}: ${last.errors.length ? `${plural(last.errors.length, 'step', 'steps')} failed, ` : ''}merged ${plural(last.duplicatesMerged, 'duplicate', 'duplicates')}, formed or reworded ${plural(last.rulesFormed, 'rule', 'rules')}.` : 'It has not run yet.';
  return (
    <Link to="/settings" className="hl-gauge">
      <Gauge value={up.enabled && last ? Math.min(1, since / every) : null} red={!!last?.errors.length} label={up.enabled ? 'until the next clean-up' : 'Clean-up is off'} note={did}>
        {!up.enabled || !last ? '–' : hours >= 1 ? `${Math.floor(hours)} h` : `${Math.max(1, Math.round(hours * 60))} min`}
      </Gauge>
    </Link>
  );
}

function Todo({ to, n, title, note }: { to: string; n: number; title: string; note: string }) {
  return (
    <li>
      <Link to={to} className="pg-row">
        <b className="hl-n">
          <Count value={n} />
        </b>
        <span>
          <strong>{title}</strong>
          <small>{note}</small>
        </span>
        <Icon name="chevron" />
      </Link>
    </li>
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
      recallSeries: hit.series.filter((p) => p.value + (missOn.get(p.date) ?? 0) > 0).map((p) => ({ date: p.date, value: p.value / (p.value + (missOn.get(p.date) ?? 0)) })),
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
    <Section title="Measured by the OpenCode plugin" note="Only sessions with the plugin loaded report these.">
      <div className="hl-signals">
        {h.recalls > 0 && <Signal label="Recalled memories it used" value={h.hits / h.recalls} series={h.recallSeries} note={`${Math.round(h.hits).toLocaleString()} of ${Math.round(h.recalls).toLocaleString()} checks`} />}
        {h.compliance.count > 0 && <Signal label="Turns that followed your preferences" value={h.compliance.avg} series={h.compliance.series} note={`Average of ${plural(h.compliance.count, 'measurement', 'measurements')}`} />}
        {h.bloat.count > 0 && <Signal label="Low-value share of memory" value={h.bloat.latest} series={h.bloat.series} note="Latest measurement" red />}
      </div>
      {(reflexes > 0 || predictions > 0) && (
        <div className="pg-2 hl-bars">
          {reflexes > 0 && (
            <Bars
              title="Tool calls checked against past mistakes"
              rows={[
                ['Warned', h.reflex.warned],
                ['Rewrote the call', h.reflex.rewrote],
                ['Blocked', h.reflex.blocked, true],
                ['Agent went ahead anyway', h.reflex.overridden],
              ]}
            />
          )}
          {predictions > 0 && (
            <Bars
              title="How often a step went as it predicted"
              rows={[
                ['As expected', h.surprise.low],
                ['Somewhat surprised', h.surprise.med],
                ['Very surprised', h.surprise.high, true],
              ]}
            />
          )}
        </div>
      )}
    </Section>
  );
}

function Signal({ label, value, series, note, red }: { label: string; value: number; series: { date: string; value: number }[]; note: string; red?: boolean }) {
  const day = (i: number) => new Date(series[Math.round(i)]?.date ?? Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return (
    <div>
      <Gauge value={value} label={label} note={note} red={red}>
        <Count value={value * 100} suffix="%" />
      </Gauge>
      {series.length > 1 && <Curve label={`${label}, by day`} height={110} points={series.map((p, i) => ({ x: i, y: p.value }))} max={Math.max(...series.map((p) => p.value))} xText={day} yText={(y) => `${Math.round(y * 100)}%`} red={red} />}
    </div>
  );
}

function Bars({ title, rows }: { title: string; rows: [string, number, boolean?][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div>
      <h3>{title}</h3>
      <ul className="hl-rows">
        {rows.map(([label, n, red]) => (
          <li key={label}>
            <span>{label}</span>
            <Fill share={n / max} red={red} />
            <b>{Math.round(n).toLocaleString()}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
