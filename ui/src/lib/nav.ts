import { Activity, BookOpen, Hexagon, Radio } from 'lucide-react';

/** Primary destinations. Shown in the top bar (desktop) and tab bar (phone). */
export const NAV_ITEMS = [
  { to: '/', label: 'Field', title: 'Memory field', icon: Hexagon },
  { to: '/memories', label: 'Library', title: 'Memory library', icon: BookOpen },
  { to: '/live', label: 'Live', title: 'Live recall', icon: Radio },
  { to: '/health', label: 'Health', title: 'Memory health', icon: Activity },
];
