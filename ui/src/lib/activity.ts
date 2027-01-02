/**
 * What agents did with this memory, for the Activity page and the map. Comes
 * from `/api/activity`, which reads the records every connected agent leaves,
 * so nothing here depends on which agent it was.
 */
import type { Memory } from './data';
import { TYPE_LABEL, headlineOf } from './memory-model';

export interface ActivityItem {
  id: string;
  at: string;
  kind: string;
  actor: string;
  projectId: string | null;
  memoryIds: string[];
  count: number;
  text: string | null;
}

export interface Activity {
  items: ActivityItem[];
  week: { recalls: number; added: number; confirmed: number; sessions: number };
  activeNow: { client: string | null; projectId: string | null; lastSeenAt: string }[];
}

/** Agents introduce themselves with technical names. These are the names people know them by. */
const KNOWN_AS: Record<string, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  'codex-mcp-client': 'Codex',
  cursor: 'Cursor',
  'cursor-vscode': 'Cursor',
  opencode: 'OpenCode',
};

/** `codex-mcp-client 0.177` → `Codex`. The version is noise in a sentence. */
export function clientName(client: string | null | undefined): string {
  const name = client?.replace(/\s+v?\d[\w.-]*$/, '').trim();
  return name ? (KNOWN_AS[name.toLowerCase()] ?? name) : 'An agent';
}

/** Who did it, in words. */
export function whoDid(actor: string): string {
  if (actor === 'ui') return 'You, in this app';
  if (actor === 'onboarding') return 'Project onboarding';
  if (actor === 'system') return 'RealMemory';
  if (actor === 'brain') return 'RealMemory, by itself';
  const m = actor.match(/^agent(?::[^@]*)?(?:@(.+))?$/);
  return m ? clientName(m[1]) : actor;
}

const memories = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'memory' : 'memories'}`;

/** One activity line: a short verb for the tag, a sentence, and the memory or question it was about. */
export function describeActivity(a: ActivityItem, lookup: (id: string) => Memory | undefined): { verb: string; text: string; detail: string | null } {
  const mem = a.memoryIds.length ? lookup(a.memoryIds[0]) : undefined;
  const about = a.count === 1 && mem ? headlineOf(mem) : null;
  const what = a.count > 1 ? memories(a.count) : mem ? `a ${TYPE_LABEL[mem.type].toLowerCase()}` : 'a memory';
  switch (a.kind) {
    case 'recall':
      return { verb: 'Recalled', text: a.count ? `Got ${memories(a.count)}` : 'Found nothing that matched', detail: a.text };
    case 'store':
      return { verb: 'Saved', text: `Saved ${what}`, detail: about };
    case 'reinforce':
      return { verb: 'Confirmed', text: `Confirmed ${what}`, detail: about };
    case 'deweight':
      return { verb: 'Weakened', text: a.text?.startsWith('superseded by') ? 'A newer memory corrects it' : a.text || `Weakened ${what}`, detail: about };
    case 'update':
      return { verb: 'Updated', text: `Updated ${what}`, detail: about };
    case 'relate':
      return { verb: 'Linked', text: 'Linked two memories', detail: about };
    case 'archive':
      return { verb: 'Archived', text: `Archived ${what}`, detail: about ?? a.text };
    case 'fade':
      return { verb: 'Faded', text: `Archived ${what} nobody used`, detail: about };
    case 'restore':
      return { verb: 'Restored', text: `Restored ${what}`, detail: about };
    case 'purge':
      return { verb: 'Deleted', text: 'Permanently deleted a memory', detail: null };
    case 'knowledge':
      return { verb: 'Knowledge', text: 'Worked something out', detail: about };
    default:
      return { verb: a.kind, text: `${a.kind}: ${what}`, detail: about };
  }
}
