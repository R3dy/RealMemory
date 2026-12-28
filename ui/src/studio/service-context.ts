import { createContext, useContext } from 'react';
import type { ServiceStatus } from './service-api';

/** The running service as the whole app sees it: one poll, shared by the frame and Settings. */
export interface ServiceView {
  status: ServiceStatus | null;
  error: string | null;
  loading: boolean;
  live: boolean;
  refresh: () => void;
  /** The machine RealMemory runs on, for "run this on …" labels. */
  host: string;
  /** Set while Settings restarts or stops the service, so the frame shows it at once. */
  phase: ServicePhase;
  /** The service restarted since this page loaded (new process, new page token): reload to keep making changes. */
  restarted: boolean;
  setPhase: (p: ServicePhase) => void;
}

/** A lifecycle step started from this page, ahead of the next status poll. */
export type ServicePhase = 'restarting' | 'stopped' | null;

/** Context filled by ServiceProvider. */
export const ServiceContext = createContext<ServiceView>({ status: null, error: null, loading: false, live: false, refresh: () => undefined, host: 'this computer', phase: null, setPhase: () => undefined, restarted: false });

/** Read the shared service status. */
export function useService(): ServiceView {
  return useContext(ServiceContext);
}
