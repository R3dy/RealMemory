/**
 * Which project a memory belongs to, as a name people know. Every screen that
 * names, groups or filters by project reads it from here, so a project looks
 * the same everywhere and "no project" is always said in words.
 */
import type { Memory } from './data';

/** Shown for memories that were recorded without a project. */
export const NO_PROJECT = 'No project';

const PROJECT_ID = /^prj_[0-9a-f]+$/;

/** The registered projects, looked up by id or by name in any letter case. */
export class ProjectNames {
  private readonly byKey = new Map<string, string>();

  constructor(projects: Iterable<{ id: string; name: string }> = []) {
    for (const p of projects) {
      this.byKey.set(p.id, p.name);
      this.byKey.set(p.name.toLowerCase(), p.name);
    }
  }

  get(key: string): string | undefined {
    return this.byKey.get(key) ?? this.byKey.get(key.toLowerCase());
  }
}

/**
 * The project a memory was recorded in, or `''` for none. Agents that connect
 * through the service store a project id, older ones a plain name, and the same
 * project can appear as both. A raw id is never shown, and a topic (`domain`)
 * is never passed off as a project.
 */
export function projectOf(m: Pick<Memory, 'source' | 'projectId'>, names: ProjectNames): string {
  const label = m.source?.project;
  for (const key of [label, m.projectId]) {
    const name = key ? names.get(key) : undefined;
    if (name) return name;
  }
  return label && !PROJECT_ID.test(label) ? label : '';
}

/** A memory's project for display. */
export function projectLabel(m: Pick<Memory, 'project'>): string {
  return m.project || NO_PROJECT;
}

/**
 * Who gets this memory when they recall. The service decides by project id: a
 * memory without one reaches agents in every project, whatever its scope says.
 */
export function reachOf(m: Pick<Memory, 'project' | 'projectId' | 'scope'>): string {
  const everywhere = m.projectId === undefined ? m.scope === 'global' : m.projectId === null;
  if (everywhere) return 'Used in every project';
  return m.project ? `Used only in ${m.project}` : 'Used only in its own project';
}

export interface ProjectCount {
  /** `''` for memories without a project. */
  name: string;
  count: number;
}

/** Projects with their number of active memories: most first, "no project" last. */
export function countProjects(memories: Pick<Memory, 'project' | 'status'>[]): ProjectCount[] {
  const counts = new Map<string, number>();
  for (const m of memories) counts.set(m.project ?? '', (counts.get(m.project ?? '') ?? 0) + Number(m.status === 'active'));
  return sortProjects([...counts].map(([name, count]) => ({ name, count })));
}

export function sortProjects(list: ProjectCount[]): ProjectCount[] {
  return list.sort((a, b) => Number(!a.name) - Number(!b.name) || b.count - a.count || a.name.localeCompare(b.name));
}
