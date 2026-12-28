import { useState, type ReactNode } from 'react';
import { useStudio } from './api';
import { ServiceContext, type ServicePhase } from './service-context';
import type { ServiceStatus } from './service-api';

/** Polls /api/service/status (live mode only) and shares it with the app. */
export default function ServiceProvider({ children }: { children: ReactNode }) {
  const r = useStudio<ServiceStatus>('/api/service/status', { pollMs: 15000 });
  const host = r.data?.host || 'this computer';
  const [phase, setPhase] = useState<ServicePhase>(null);
  // Remember the first process we saw; a different pid later means it restarted under us.
  const [firstPid, setFirstPid] = useState<number | null>(null);
  const pid = r.data?.pid ?? null;
  if (pid !== null && firstPid === null) setFirstPid(pid);
  const restarted = firstPid !== null && pid !== null && pid !== firstPid;
  return <ServiceContext.Provider value={{ status: r.data, error: r.error, loading: r.loading, live: r.live, refresh: r.refresh, host, phase, setPhase, restarted }}>{children}</ServiceContext.Provider>;
}
