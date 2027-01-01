/** A lesson the learner wrote (src/learning/wording.ts and places.ts), taken apart so a page can show its parts. */
export interface LessonParts {
  /** The command or path that goes wrong, with its conditions. */
  what: string;
  /** What the machine said. */
  error: string | null;
  /** Why it happens, when an agent explained it. */
  why: string | null;
  /** What to do instead. `null` while nobody knows. */
  fix: string | null;
  /** worked: seen to work. used: agents went on with it. advice: an agent said so. tool: the tool says so. */
  proof: 'worked' | 'used' | 'advice' | 'tool' | 'none';
  /** Sessions it worked in, when the lesson says so. */
  worked: number;
}

const FIXES: Array<[start: string, proof: LessonParts['proof'], say?: string]> = [
  ['What works: ', 'worked'],
  ['Agents then used ', 'used', 'use '],
  ['Agents then found it at ', 'worked', 'it is at '],
  ["An agent's advice, not proven yet: ", 'advice'],
  ['The tool itself says: ', 'tool'],
  ['Nobody has found it since: ', 'none'],
];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Takes a lesson apart. A text in other words stays whole, in `what`. */
export function splitLesson(text: string): LessonParts {
  const whole = text.trim();
  const gone = whole.match(/^(`[^`]+`) is not there\.\s*/);
  const failed = gone ? null : whole.match(/^(`[\s\S]*?) fails: "/);
  if (!gone && !failed) return { what: whole, error: null, why: null, fix: null, proof: 'none', worked: 0 };
  let error = 'It is not there';
  let rest = whole.slice((gone ?? failed)![0].length);
  if (failed) {
    // The quote ends at `".`; the error itself may hold quotes.
    const end = rest.search(/"\.(?:\s|$)/);
    error = end < 0 ? rest.replace(/"$/, '') : rest.slice(0, end);
    rest = end < 0 ? '' : rest.slice(end + 2).trim();
  }
  rest = rest.replace(/\s*(?:Seen|Looked for) \d+ times in \d+ sessions\.?$/, '');
  const base = { what: (gone ?? failed)![1], error };
  for (const [start, proof, say] of FIXES) {
    const at = rest.indexOf(start);
    if (at < 0) continue;
    const said = rest.slice(at + start.length);
    const worked = Number(said.match(/\((?:worked )?in (\d+) sessions?\)/)?.[1] ?? said.match(/Seen to work in (\d+)/)?.[1] ?? 0);
    const fix = said.replace(/\s*\((?:worked )?in \d+ sessions?\)/, '').replace(/\s*Seen to work in \d+ sessions?\./, '').replace(/^"([\s\S]*)"\.?$/, '$1');
    return { ...base, why: rest.slice(0, at).trim() || null, fix: capital((say ?? '') + fix.trim()), proof, worked };
  }
  const unknown = rest.includes('The fix is not known yet.');
  // Without that sentence the error itself says what to do (`saysHow` in wording.ts).
  return { ...base, why: rest.replace('The fix is not known yet.', '').trim() || null, fix: unknown ? null : 'Do what the error says', proof: unknown ? 'none' : 'tool', worked: 0 };
}

/** How often a lesson was right: each time an action fit it, whether that action then failed the way it says. Agents need not have seen it. */
export const rightOften = (right: number, wrong: number) => `${right.toLocaleString()} of ${(right + wrong).toLocaleString()} ${right + wrong === 1 ? 'time' : 'times'}`;

/** One dial under "How well it does". */
export interface ScoreDial {
  label: string;
  /** The part that is filled, 0 to 1. `null` while there is nothing to go by. */
  share: number | null;
  value: number | null;
  suffix?: string;
  note: string;
  red?: boolean;
}

/**
 * What the Learning page can say about itself and be right. It does not say how
 * many mistakes were made before or warned about: the learner's own counts of
 * those take two different failures with the same wording for a repeat.
 */
export function learningScore(live: { actions: number; mistakes: number; right: number; wrong: number }): ScoreDial[] {
  const fit = live.right + live.wrong;
  return [
    { label: 'failed', share: live.actions ? live.mistakes / live.actions : null, value: live.mistakes, note: `Of ${live.actions.toLocaleString()} actions. Failing tests are not counted`, red: true },
    { label: 'lessons right', share: fit ? live.right / fit : null, value: fit ? (live.right / fit) * 100 : null, suffix: '%', note: fit ? `${rightOften(live.right, live.wrong)} one fit an action` : 'None fit an action yet' },
  ];
}
