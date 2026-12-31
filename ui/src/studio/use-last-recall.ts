/** The last recall any agent made, and which memories were just saved or changed while the page is open. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { whoDid, type ActivityItem } from '@/lib/activity';
import { getDataSourceInfo, getMemory, initDataSource } from '@/lib/data';
import { useLiveFeed } from '@/lib/live-events';
import { useActivity } from '@/lib/use-activity';
import { useStudio, type RecallTrace, type SystemInfo } from './api';

/** A recall on screen: the last one an agent made, or the one just asked here. */
export interface Recall {
  key: string;
  who: string;
  query: string | null;
  at: string;
  /** The memories that are known by id: the service lists the first 20. */
  ids: string[];
  /** How many came back. */
  count: number;
  /** Set when it was asked here. */
  trace?: RecallTrace;
}

const NO_EVENTS: Parameters<typeof useLiveFeed>[0] = { events: [], badge: 'empty' };

export function useLastRecall(): { recall: Recall | null; touched: string[] } {
  const working = useStudio<{ systems: SystemInfo[] }>('/api/systems', { pollMs: 5_000 }).data?.systems.find((s) => s.key === 'working');
  const activity = useActivity();
  const feed = useLiveFeed(NO_EVENTS);
  const items = activity.data?.items;
  const [touched, setTouched] = useState<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!items) return;
    const known = seen.current;
    seen.current = new Set(items.map((i) => i.id));
    const fresh = known ? items.filter((i) => !known.has(i.id) && i.kind !== 'recall') : [];
    if (!fresh.length) return;
    const ids = fresh.flatMap((i) => i.memoryIds);
    // A memory this page has not loaded yet: load it, then let it appear.
    const load = ids.some((id) => !getMemory(id)) ? initDataSource(getDataSourceInfo().baseUrl || undefined) : Promise.resolve();
    void load.then(() => setTouched(ids));
  }, [items]);

  const recall = useMemo<Recall | null>(() => {
    // Questions asked in this app are not an agent's. The time tells recalls apart: both lists have it.
    const a = items?.find((i: ActivityItem) => i.kind === 'recall' && i.actor !== 'ui' && i.memoryIds.length > 0);
    if (a && !(working?.at && working.ids?.length && working.at > a.at)) return { key: a.at, who: whoDid(a.actor), query: a.text, at: a.at, ids: a.memoryIds, count: Math.max(a.count, a.memoryIds.length) };
    if (working?.ids?.length && working.at) return { key: working.at, who: 'An agent', query: working.query ?? null, at: working.at, ids: working.ids, count: working.ids.length };
    // Demo data: the labelled replay.
    if (!feed.isReplay) return null;
    const i = feed.events.map((e) => e.kind).lastIndexOf('wm.assembled');
    const ev = feed.events[i];
    const ask = feed.events.slice(0, i).reverse().find((e) => e.kind === 'perceive.intent');
    return ev ? { key: `demo-${ev.seq}`, who: 'Example agent', query: String(ask?.payload.textSnippet ?? ''), at: ev.recordedAt, ids: (ev.payload.delivered as string[]) ?? [], count: ((ev.payload.delivered as string[]) ?? []).length } : null;
  }, [items, working, feed.isReplay, feed.events]);
  return { recall, touched };
}
