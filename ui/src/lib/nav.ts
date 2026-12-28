/**
 * Every destination in the app, grouped by what someone is trying to do.
 * The sidebar, the phone tab bar, the "More" sheet and the command palette
 * all read from here so labels stay identical everywhere.
 */
export interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** One line for the command palette. */
  title: string;
  group: 'brain' | 'setup' | 'more' | 'settings';
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: 'brain', group: 'brain', title: 'Overview: what this brain remembers and how it recalls' },
  { to: '/memories', label: 'Memories', icon: 'memory', group: 'brain', title: 'Memories: every stored memory, searchable' },
  { to: '/forge', label: 'Knowledge', icon: 'layers', group: 'brain', title: 'Knowledge: rules distilled from experience' },
  { to: '/lab', label: 'Evaluations', icon: 'chart', group: 'brain', title: 'Evaluations: measure what memory changes' },
  { to: '/projects', label: 'Projects', icon: 'folder', group: 'setup', title: 'Projects: the codebases and folders this brain knows' },
  { to: '/connect', label: 'Connect an agent', icon: 'link', group: 'setup', title: 'Connect an agent: give a coding agent this memory' },
  { to: '/atlas', label: 'Map', icon: 'network', group: 'more', title: 'Map: memories by domain, in 3D' },
  { to: '/live', label: 'Activity', icon: 'radio', group: 'more', title: 'Activity: live recall and brain events' },
  { to: '/memory-health', label: 'Memory health', icon: 'heart', group: 'more', title: 'Memory health: decay, duplicates and balance' },
  { to: '/settings', label: 'Settings', icon: 'gear', group: 'settings', title: 'Settings: service, brain, models and remote access' },
];

/** The nav item a pathname belongs to. */
export function navFor(pathname: string): NavItem {
  const base = '/' + (pathname.split('/')[1] ?? '');
  return NAV.find((n) => n.to === base) ?? NAV[0];
}

/** Kept for the command palette. */
export const NAV_ITEMS = NAV.map((n) => ({ to: n.to, label: n.label, title: n.title }));
