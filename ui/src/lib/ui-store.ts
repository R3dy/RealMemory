import { useSyncExternalStore } from 'react';
import type { Scope } from './data';

export type ScopeFilter = Scope | 'all';

export interface UiState {
  /** Project / global / all: shared by the Field and the Library. */
  scope: ScopeFilter;
  reducedMotion: boolean;
  /** Bumped by the data layer whenever the dataset is swapped (live/import/demo). */
  dataVersion: number;
  /** Bumped when server aggregates (stats/domains/metrics) arrive. */
  aggregateVersion: number;
}

const MEDIA_REDUCED =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let state: UiState = {
  scope: 'all',
  reducedMotion: MEDIA_REDUCED,
  dataVersion: 0,
  aggregateVersion: 0,
};

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export const uiStore = {
  getState: () => state,
  set(patch: Partial<UiState>) {
    state = { ...state, ...patch };
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

export function useUiStore(): UiState {
  return useSyncExternalStore(uiStore.subscribe, uiStore.getState, uiStore.getState);
}
