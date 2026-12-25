import { useMemo } from 'react';
import { EDGES, MEMORIES, getMemory, type GraphEdge, type Memory } from './data';
import { useUiStore } from './ui-store';

/**
 * The current dataset (live, imported or demo), filtered by the global
 * project/global scope. Recomputes when the data source swaps.
 */
export function useMemories(): { memories: Memory[]; edges: GraphEdge[]; all: Memory[] } {
  const { dataVersion, scope } = useUiStore();
  return useMemo(() => {
    const all = [...MEMORIES];
    const memories = scope === 'all' ? all : all.filter((m) => m.scope === scope);
    const ids = new Set(memories.map((m) => m.id));
    const edges = EDGES.filter((e) => ids.has(e.source) && ids.has(e.target));
    return { memories, edges, all };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion, scope]);
}

export function lookupMemory(id: string): Memory | undefined {
  return getMemory(id);
}
