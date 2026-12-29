import { useSyncExternalStore } from 'react';

export interface UiState {
  reducedMotion: boolean;
  /** Bumped by the data layer whenever the dataset is swapped (live/import/demo). */
  dataVersion: number;
  /** Bumped when agent-measured metrics arrive. */
  aggregateVersion: number;
}

const MEDIA_REDUCED =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let state: UiState = {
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
