import { scrubSecrets } from "../scrub";

/**
 * Masking for session logs, run by a sense before the core sees anything.
 *
 * Logs are far messier than memories an agent chose to write down, so this is
 * stricter than {@link scrubSecrets}: it also masks unknown random-looking
 * strings, personal addresses and anything assigned to a secret-sounding name.
 * Folder and file names survive, because lessons depend on them.
 */

const RULES: [RegExp, string][] = [
  [/-----BEGIN[\s\S]*?-----END[^-]*-----/g, "[secret]"],
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, "[secret]"],
  // Known token prefixes.
  [/\b(?:sk|pk|rk|whsec|ghp|gho|ghs|ghu|ghr|github_pat|glpat|xox[abeprs]|rmt|re|npm|vcp|hf|shpat|dop_v1|sbp|sntrys)[_-][A-Za-z0-9_-]{12,}/g, "[secret]"],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g, "[secret]"],
  [/\bAIza[\w-]{20,}/g, "[secret]"],
  // user:password@host
  [/:\/\/[^/\s:@]+:[^/\s@]+@/g, "://[secret]@"],
  // Query strings carry signatures and tokens.
  [/(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>]+/g, "$1?[query]"],
  [/\b(authorization|proxy-authorization)(["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s"',;]+/gi, "$1$2[secret]"],
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [secret]"],
  // Anything assigned to a name that sounds secret. Shell references ($X) stay.
  [
    /((?:[A-Za-z0-9]+[_-])*(?:passw(?:or)?d|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key|credentials?)(?:[_-][A-Za-z0-9]+)*)(["']?\s*[:=]\s*["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/gi,
    "$1$2[secret]",
  ],
  // Settings such as SHOP_ANON_KEY=, whatever their value looks like.
  [/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|PASS|PWD|DSN|SALT|PIN))(["']?\s*[:=]\s*["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/g, "$1$2[secret]"],
  [/(--(?:password|passwd|token|secret|api-key|apikey|key)[ =]["']?)(?!\$|\[|<)[^\s"'&;|)]{4,}/gi, "$1[secret]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  [/\b(?!127\.0\.0\.1\b|0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]"],
  [/\b(?:cus|acct|pi|ch|sub|in|price|prod|evt|txn|cs|seti|pm)_[A-Za-z0-9]{8,}/g, "[id]"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]"],
];

function entropy(s: string): number {
  const n = new Map<string, number>();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= (k / s.length) * Math.log2(k / s.length);
  return h;
}

/** Random-looking: long, mixed letters and digits, and hard to predict. */
function looksRandom(s: string): boolean {
  if (/^[0-9a-f]+$/i.test(s)) return s.length >= 32;
  const digits = (s.match(/\d/g) ?? []).length;
  if (digits < 2 || !/[a-z]/i.test(s)) return false;
  // Names such as "fix-login-2026" are words joined by separators.
  const words = s.split(/[-_.+=]/).filter((w) => w.length > 0);
  if (words.every((w) => /^[A-Za-z]+$|^\d{1,8}$|^v?\d+[a-z]?$/.test(w) || w.length <= 6)) return false;
  return s.length >= 20 && entropy(s) > 3.4;
}

/** Mask secrets and personal identifiers. Idempotent. */
export function redactLog(text: string): string {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to);
  // What is masked already keeps its name: `PGPASSWORD=[secret] psql` still runs psql.
  out = out
    .split(/([\w-]+["']?\s*[:=]\s*["']?\[secret\])/)
    .map((part, i) => (i % 2 ? part : scrubSecrets(part).replaceAll("[REDACTED]", "[secret]")))
    .join("");
  return out.replace(/[A-Za-z0-9+=_-]{20,}/g, (s) => (looksRandom(s) ? "[secret]" : s));
}
