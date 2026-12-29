import { useMemo } from 'react';
import { EDGES, MEMORIES, type GraphEdge, type Memory } from './data';
import { useUiStore } from './ui-store';

/**
 * The current dataset (live, imported or demo), always all of it: a page that
 * narrows it down does so itself, where the reader can see and undo it.
 * Recomputes when the data source swaps.
 */
export function useMemories(): { memories: Memory[]; edges: GraphEdge[] } {
  const { dataVersion } = useUiStore();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ memories: [...MEMORIES], edges: [...EDGES] }), [dataVersion]);
}
