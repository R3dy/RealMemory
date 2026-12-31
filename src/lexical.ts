/**
 * Word-level "does this say anything new?" check used by duplicate detection.
 *
 * Embeddings are good at "about the same thing" and bad at "says the same
 * thing": "port 3000" and "port 4000" are almost the same vector. Treating the
 * second as a duplicate of the first throws a correction away and strengthens
 * the wrong fact. A spare row is cheap and a lost correction is not, so when in
 * doubt these helpers answer "different".
 */

/** Words that can come and go without changing what a sentence states. */
const FILLER = new Set(
  "a an the this that these those is are was were be been being am i you he she it we they my your his her its our their me him us them do does did has have had should would could can will must please also just very really so".split(" "),
);

/** Words that flip or limit a statement. Both texts must use them alike. */
const QUALIFIERS = new Set(
  "not no never none without cannot except unless only until if when while stop avoid".split(" "),
);

/** Words that make order matter ("tabs over spaces", "from 3 to 5"). */
const ORDERED = new Set("before after over under than instead rather from to then into".split(" "));

function words(text: string): string[] {
  return (
    text
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .match(/[\p{L}\p{N}]+(?:['.][\p{L}\p{N}]+)*/gu) ?? []
  )
    .map((w) => (w.endsWith("n't") ? "not" : w))
    .filter((w) => !FILLER.has(w))
    .map((w) => (w.length > 3 && /[^s\d]s$/.test(w) ? w.slice(0, -1) : w));
}

/**
 * True when `next` states nothing that `prev` does not already state: no new
 * word or number, the same negations and conditions, and the same order when
 * order carries meaning. Rewordings that only touch filler, plurals, casing or
 * punctuation count as the same statement.
 */
export function addsNothing(next: string, prev: string): boolean {
  const a = words(next);
  const b = words(prev);
  if (a.length === 0) return next.trim() === prev.trim();
  const known = new Set(b);
  if (a.some((w) => !known.has(w))) return false;
  const qualifiers = (t: string[]) => t.filter((w) => QUALIFIERS.has(w)).join(" ");
  if (qualifiers(a) !== qualifiers(b)) return false;
  if (![...a, ...b].some((w) => QUALIFIERS.has(w) || ORDERED.has(w) || /\d/.test(w))) return true;
  let i = 0;
  for (const w of b) if (i < a.length && w === a[i]) i++;
  return i === a.length;
}

/**
 * True when `outer` holds `inner` word for word as whole sentences, so
 * archiving `inner` loses nothing. "Never store X." does not contain
 * "Store X." in this sense.
 */
export function containsStatement(outer: string, inner: string): boolean {
  const norm = (t: string) => t.trim().toLowerCase();
  const o = norm(outer);
  const i = norm(inner);
  if (i.length <= 20) return o === i;
  for (let at = o.indexOf(i); at !== -1; at = o.indexOf(i, at + 1)) {
    const before = o.slice(0, at).trimEnd();
    const after = o.slice(at + i.length);
    const startsClean = before === "" || /[.!?:;]$/.test(before) || /\n\s*$/.test(o.slice(0, at));
    const endsClean = after.trim() === "" || /^\s*[.!?\n]/.test(after) || (/[.!?]$/.test(i) && /^\s/.test(after));
    if (startsClean && endsClean) return true;
  }
  return false;
}

/**
 * True when two texts differ in a number, a negation or a condition. However
 * alike they look, one may correct the other, so neither may count as support
 * for the other.
 */
export function mayDisagree(a: string, b: string): boolean {
  const telling = (t: string) => [...new Set(words(t).filter((w) => QUALIFIERS.has(w) || /\d/.test(w)))].sort().join(" ");
  return telling(a) !== telling(b);
}
