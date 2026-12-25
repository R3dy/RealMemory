import { Activity, Brain, Cpu, Hexagon, Table2 } from 'lucide-react';

/** Primary routes: the rail shows `label`, the header shows `title`. */
export const NAV_ITEMS = [
  { to: '/', label: 'Graph', title: 'Memory graph', icon: Brain },
  { to: '/memories', label: 'Memories', title: 'Memory index', icon: Table2 },
  { to: '/domains', label: 'Domains', title: 'Domains', icon: Hexagon },
  { to: '/brain', label: 'Brain', title: 'Synthetic brain', icon: Cpu },
  { to: '/vitals', label: 'Health', title: 'Memory health', icon: Activity },
];
