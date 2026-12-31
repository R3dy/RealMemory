import { useMemo, useState } from 'react';
import { Curve } from '@/components/viz/Curve';
import { Count, Gauge } from '@/components/viz/Gauge';
import { Neuron } from '@/components/viz/Neuron';
import type { Memory } from '@/lib/data';
import { STRENGTH_LABEL, archiveLine, daysUntilArchive, formatDate, halfLifeDays, neverFades, projectedWeight, strengthOf } from '@/lib/memory-model';
import './memory.css';

type Facts = Pick<Memory, 'id' | 'weight' | 'confidence' | 'status' | 'accessCount' | 'reinforcementCount'> & { type: string };

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n.toLocaleString()} times`);

/** The memory as a nerve cell, with what the picture shows in words. */
export function MemoryNeuron({ m, links, height }: { m: Facts; links: { key: string; red: boolean }[]; height?: number }) {
  return (
    <figure className="mm-neuron">
      <Neuron key={m.id} id={m.id} type={m.type} used={m.accessCount > 0} strength={m.weight} links={links} off={m.status === 'archived'} height={height} />
      <figcaption>
        <span>{m.accessCount ? `Recalled ${times(m.accessCount)}` : 'Never recalled'}</span>
        <span>{links.length ? `${links.length} ${links.length === 1 ? 'link' : 'links'}` : 'No links'}</span>
      </figcaption>
    </figure>
  );
}

export function MemoryGauges({ m }: { m: Facts }) {
  const s = strengthOf(m);
  return (
    <div className="mm-gauges">
      <Gauge size="sm" value={m.weight} red={s === 'weak'} label="Strength" note={STRENGTH_LABEL[s]}>
        <Count value={m.weight * 100} suffix="%" />
      </Gauge>
      <Gauge size="sm" value={m.confidence} label="Confidence" note={m.reinforcementCount ? `Confirmed ${times(m.reinforcementCount)}` : 'Not confirmed yet'}>
        <Count value={m.confidence * 100} suffix="%" />
      </Gauge>
    </div>
  );
}

/** How it fades when nobody uses it, and when it would be archived. */
export function MemoryFade({ m, newer, onOpenMemory }: { m: Memory; newer?: Memory; onOpenMemory?: (id: string) => void }) {
  const [now] = useState(() => Date.now());
  const days = daysUntilArchive(m);
  const horizon = Math.max(30, Math.min(150, Math.ceil((days ?? 30) / 10) * 10 + 10));
  const points = useMemo(() => Array.from({ length: 61 }, (_, i) => ({ x: (i * horizon) / 60, y: projectedWeight(m.weight, (i * horizon) / 60) })), [m.weight, horizon]);
  if (m.status === 'archived') return <p className="mm-note">It is archived, so agents no longer get it.</p>;
  if (neverFades(m) && newer)
    return (
      <div className="mm-note">
        <p>A newer memory replaced this one, and agents follow that instead.</p>
        {onOpenMemory && (
          <button type="button" className="pg-link" onClick={() => onOpenMemory(newer.id)}>
            Open the newer one
          </button>
        )}
      </div>
    );
  if (neverFades(m))
    return (
      <p className="mm-note">
        It never fades. {m.type === 'user_preference' ? "It's a preference" : 'It replaced a preference'}, so it stays until you change it. Agents in {m.projectId ? 'its' : 'every'} project get it when they start a task.
      </p>
    );
  const on = (d: number) => (d < 0.5 ? 'today' : `on ${formatDate(now + d * 86_400_000)}`);
  return (
    <div>
      <Curve
        label="Its strength if nobody uses it again, by day"
        points={points}
        max={Math.max(0.3, m.weight)}
        height={150}
        dashedFrom={0}
        limit={{ y: archiveLine(), label: 'Archived below this' }}
        xText={(x) => (x === horizon ? formatDate(now + x * 86_400_000) : on(x))}
        yText={(y) => `${Math.round(y * 100)}%`}
        ticks={[horizon]}
      />
      <p className="mm-note">
        {days ? (
          <>
            Archived around <b>{formatDate(now + days * 86_400_000)}</b> if nobody uses it. Every recall starts this over.
          </>
        ) : (
          'It is below the archive line already.'
        )}{' '}
        Unused, it halves about every {Math.round(halfLifeDays())} days.
      </p>
    </div>
  );
}
