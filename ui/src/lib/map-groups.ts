/**
 * What the map shows and how it groups it. All projects: one group per
 * project. One project: one group per kind of memory, so picking a project
 * opens it up instead of drawing a single blob.
 */
import type { GraphEdge, Memory } from './data';
import { TYPE_LABEL } from './memory-model';
import { countProjects, projectLabel, type ProjectCount } from './projects';

export type GroupOf = (m: Memory) => string;
export const byProject: GroupOf = (m) => projectLabel(m);
export const byKind: GroupOf = (m) => TYPE_LABEL[m.type];

export interface MapScope {
  memories: Memory[];
  edges: GraphEdge[];
  groupOf: GroupOf;
  groupedBy: 'project' | 'kind';
  /** Every project there is, with its own total, whatever is picked now. */
  projects: ProjectCount[];
}

/** `project` is a project name, `''` for memories without one, `null` for all. */
export function mapScope(all: { memories: Memory[]; edges: GraphEdge[] }, project: string | null): MapScope {
  const projects = countProjects(all.memories);
  const memories = project === null ? all.memories : all.memories.filter((m) => (m.project ?? '') === project);
  const ids = new Set(memories.map((m) => m.id));
  const edges = project === null ? all.edges : all.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  const groupedBy = project !== null || projects.length < 2 ? 'kind' : 'project';
  return { memories, edges, projects, groupedBy, groupOf: groupedBy === 'kind' ? byKind : byProject };
}
