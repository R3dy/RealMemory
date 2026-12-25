/* Icon set from the approved studio reference (stroke icons on a 24px grid), plus a few for lifecycle actions. */
const ICONS: Record<string, string> = {
  brain: '<path d="M12 5c-1-3-6-3-6 1-4 0-4 5-2 6-3 3-1 7 3 7 0 3 5 3 5 0V5Zm0 0c1-3 6-3 6 1 4 0 4 5 2 6 3 3 1 7-3 7 0 3-5 3-5 0"/><path d="M6 7c0 3 3 3 3 5m-3 5c1-2 3-2 3-2m9-8c0 3-3 3-3 5m3 5c-1-2-3-2-3-2"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5"/>',
  chart: '<path d="M4 3v17h17M8 15v-4m5 4V7m5 8V4"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  snapshot: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M7 5V3h10v2M8 10h8M8 14h5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  rotate: '<path d="M4 8V3m0 5h5m-5 0a9 9 0 1 1-1 7"/>',
  pulse: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  cursor: '<path d="m5 3 14 9-7 1-3 7L5 3Z"/>',
  fingerprint: '<path d="M5 15c0-2-1-10 7-10s8 8 7 12M2 11c0-6 5-9 10-9 5 0 10 3 10 9M8 18c0-4-2-10 4-10s4 7 4 11M11 21c2-3-1-8 1-10M4 19l1 2M19 21l1-2"/>',
  link: '<path d="m10 7 3-3a5 5 0 0 1 7 7l-3 3M14 17l-3 3a5 5 0 0 1-7-7l3-3m1 6 8-8"/>',
  sparkles: '<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7ZM20 2v4m-2-2h4M3 19v3m-1-1.5h3"/>',
  play: '<path d="m8 4 12 8-12 8V4Z"/>',
  pause: '<path d="M8 4v16M16 4v16"/>',
  check: '<path d="m5 12 4 4L20 5"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><path d="M6 7v10M18 7v2c0 5-12 1-12 7"/>',
  network: '<circle cx="12" cy="12" r="3"/><circle cx="4" cy="4" r="2"/><circle cx="20" cy="5" r="2"/><circle cx="5" cy="20" r="2"/><circle cx="20" cy="20" r="2"/><path d="m6 6 4 4m4 0 4-4m-8 8-4 4m8-4 4 4"/>',
  diamond: '<path d="m12 2 10 10-10 10L2 12 10 2Zm0 0v20M2 12h20"/>',
  sliders: '<path d="M5 3v7m0 4v7M12 3v12m0 4v2M19 3v2m0 4v12"/><path d="M2 10h6v4H2zM9 15h6v4H9zM16 5h6v4h-6z"/>',
  flask: '<path d="M9 2h6m-5 0v7L4 19c-1 2 0 3 2 3h12c2 0 3-1 2-3L14 9V2M7 15h10M9 18h1m4 1h1"/>',
  warning: '<path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3v1"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  records: '<path d="M4 4h16v16H4zM4 9h16M9 9v11"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  heart: '<path d="M3 12h4l2-4 3 8 2-4h7"/>',
  edit: '<path d="m4 20 4-1 11-11-3-3L5 16l-1 4ZM14 6l3 3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
};

export type IconName = keyof typeof ICONS;

/** `<i data-icon>` exactly as the reference markup renders it, so studio.css styles it. */
export default function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <i data-icon={name} className={className} aria-hidden="true">
      <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] ?? ICONS.layers }} />
    </i>
  );
}
