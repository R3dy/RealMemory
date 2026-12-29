import { useState } from 'react';
import { useStudio } from './api';
import type { ProjectInfo } from './service-api';

/** The choice for "only the memories every project shares". */
export const SHARED = 'shared';

/**
 * Which project a recall or consolidation looks through. This app shows every
 * project at once, so "the project" has to be picked by name. `projectId` goes
 * into the command: an id, `null` for only the memories every project shares,
 * or undefined on a server without projects, where there is nothing to pick.
 */
export function useProjectChoice(open: boolean, preset?: string | null) {
  const r = useStudio<{ projects: ProjectInfo[] }>(open ? '/api/service/projects' : null);
  const [picked, setPicked] = useState<string | null>(null);
  const projects = [...(r.data?.projects ?? [])].sort((a, b) => (b.lastActivity ?? b.updatedAt).localeCompare(a.lastActivity ?? a.updatedAt));
  const known = !!r.data;
  const wanted = picked ?? preset;
  const value = wanted === SHARED || projects.some((p) => p.id === wanted) ? wanted! : projects[0]?.id ?? SHARED;
  const projectId = !known ? undefined : value === SHARED ? null : value;
  const name = projects.find((p) => p.id === value)?.name ?? null;
  return { known, loading: r.loading, projects, value, setValue: setPicked, projectId, name };
}
