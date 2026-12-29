/** The activity feed, polled from a live store. What a line says is in `activity.ts`. */
import { useEffect, useRef, useState } from 'react';
import { useStudio } from '@/studio/api';
import type { Activity, ActivityItem } from './activity';

const POLL_MS = 10_000;

/** The latest activity on a live store, kept fresh. `null` data for demo and imports. */
export function useActivity() {
  return useStudio<Activity>('/api/activity', { pollMs: POLL_MS });
}

/**
 * Memory id -> when it lit up (ms), for things that happened while the page was
 * open. Opening the page lights nothing: that activity is already in the past.
 */
export function useActivityPings(items: ActivityItem[] | undefined): Map<string, number> {
  const [pings, setPings] = useState<Map<string, number>>(new Map());
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!items) return;
    const known = seen.current;
    seen.current = new Set(items.map((i) => i.id));
    const fresh = known ? items.filter((i) => !known.has(i.id)) : [];
    if (!fresh.length) return;
    const t = Date.now();
    setPings(new Map(fresh.flatMap((i) => i.memoryIds).map((id, i) => [id, t + i * 90])));
  }, [items]);
  return pings;
}
