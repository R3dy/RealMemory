/**
 * Splits a shell command into the steps it runs.
 *
 * Agents chain many commands into one call, and usually only one of them goes
 * wrong. Learning needs to see "git status, run in this folder, with these
 * options", not the first hundred characters. This is a reader for learning,
 * not a shell: when something is unclear it keeps going instead of failing.
 */

/** One program run inside a command. */
export interface ShellStep {
  /** Program name without its folder. */
  program: string;
  /** Arguments, quotes removed. */
  args: string[];
  /** Which arguments held an unquoted wildcard. */
  globs: boolean;
  /** The program came from a variable that holds several words (`$G status`). */
  fromVariable: boolean;
  /** An argument came from a variable that holds several words (`aws $OPTS s3 ls`). Some shells pass it on as one. */
  argsFromVariable: boolean;
  /** Variables set for this step, by prefix or an earlier export. Shorthand the command uses itself is left out. */
  env: string[];
  /** Folder it runs in, as far as the command tells. Null when unclear. */
  folder: string | null;
  /** Wrappers in front of the program (timeout, sudo, xargs, ...). */
  wrappers: string[];
  /** Code it was given: a heredoc, inline code, or a file written earlier in the same command. */
  script: string;
  /** Folder the program was called from, when it was given by path. */
  programFolder: string | null;
  /** Its error output was thrown away, so nobody saw whether it failed. */
  silenced: boolean;
}

interface Token {
  text: string;
  /** "op" splits steps, "word" is an argument. */
  kind: "word" | "op";
  quoted: boolean;
  glob: boolean;
  heredoc?: string;
  /** File the output goes to. */
  target?: string;
  silenced?: boolean;
  /** Commands inside `$( ... )` in this word. */
  nested?: string[];
}

const WRAPPERS: Record<string, number> = {
  sudo: 0, env: 0, nohup: 0, time: 0, command: 0, exec: 0, xargs: 0, nice: 0, stdbuf: 0, builtin: 0, setsid: 0, timeout: 1,
};
const KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "esac", "in"]);
const MAX_STEPS = 60;

/** Break into words and operators, pulling heredoc bodies out. */
function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let nested: string[] = [];
  const pending: { delimiter: string; token: Token }[] = [];
  let i = 0;
  let cur = "";
  let started = false;
  let quoted = false;
  let glob = false;
  const push = () => {
    if (started) tokens.push({ text: cur, kind: "word", quoted, glob, ...(nested.length ? { nested } : {}) });
    nested = [];
    cur = "";
    started = quoted = glob = false;
  };
  /** Read a `$( ... )` starting after the opening bracket. */
  const substitution = (from: number): number => {
    let depth = 1;
    let j = from;
    let q = "";
    for (; j < src.length && depth > 0; j++) {
      const c = src[j];
      if (q) {
        if (c === "\\" && q === '"') j++;
        else if (c === q) q = "";
      } else if (c === "'" || c === '"') q = c;
      else if (c === "\\") j++;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    nested.push(src.slice(from, j - 1));
    return j;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") {
      push();
      i++;
      for (const h of pending.splice(0)) {
        const rest = src.slice(i);
        const end = new RegExp(`^[\\t ]*${h.delimiter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\t ]*$`, "m").exec(rest);
        h.token.heredoc = end ? rest.slice(0, end.index) : rest;
        i += end ? end.index + end[0].length : rest.length;
        if (src[i] === "\n") i++;
      }
      tokens.push({ text: ";", kind: "op", quoted: false, glob: false });
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      push();
      i++;
      continue;
    }
    if (c === "#" && !started) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\\") {
      if (src[i + 1] === "\n") i += 2;
      else {
        cur += src[i + 1] ?? "";
        started = true;
        i += 2;
      }
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end === -1 ? src.length : end;
      cur += src.slice(i + 1, stop);
      started = quoted = true;
      i = stop + 1;
      continue;
    }
    if (c === '"') {
      started = quoted = true;
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length) {
          cur += src[i + 1];
          i += 2;
        } else if (src[i] === "$" && src[i + 1] === "(" && src[i + 2] !== "(") {
          i = substitution(i + 2);
          cur += "$()";
        } else cur += src[i++];
      }
      i++;
      continue;
    }
    if (c === "$" && src[i + 1] === "(") {
      if (src[i + 2] === "(") {
        const end = src.indexOf("))", i);
        i = end === -1 ? src.length : end + 2;
        cur += "0";
      } else {
        i = substitution(i + 2);
        cur += "$()";
      }
      started = true;
      continue;
    }
    if (c === "`") {
      const end = src.indexOf("`", i + 1);
      const stop = end === -1 ? src.length : end;
      nested.push(src.slice(i + 1, stop));
      cur += "$()";
      started = true;
      i = stop + 1;
      continue;
    }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      push();
      const m = /^<<-?\s*(?:'([^']+)'|"([^"]+)"|\\?([\w.-]+))/.exec(src.slice(i));
      if (m) {
        const token = [...tokens].reverse().find((t) => t.kind === "word") ?? tokens[tokens.length - 1];
        if (token) pending.push({ delimiter: m[1] ?? m[2] ?? m[3], token });
        i += m[0].length;
        continue;
      }
    }
    if (c === ">" || c === "<") {
      // Redirect: drop a file descriptor in front and the target behind.
      if (/^\d$/.test(cur) && !quoted) {
        cur = "";
        started = false;
      }
      push();
      const last = tokens[tokens.length - 1];
      if (last?.kind === "word" && /^(?:>>?\s*\/dev\/null|>&-)/.test(src.slice(i)) && (src[i - 1] === "2" || src[i - 1] === "&" || /^>\s*\/dev\/null\s+2>&1/.test(src.slice(i)))) last.silenced = true;
      const m = /^(?:<<<|[<>]&\d|[<>]&-|[<>]+[|&]?)\s*/.exec(src.slice(i));
      i += m![0].length;
      if (!/&(\d|-)\s*$/.test(m![0])) {
        // The target is one word; skip it.
        const t = /^(?:"(?:\\.|[^"])*"|'[^']*'|[^\s;|&()<>])+/.exec(src.slice(i));
        if (t) {
          i += t[0].length;
          if (last?.kind === "word" && m![0].startsWith(">")) last.target ??= t[0].replace(/^["']|["']$/g, "");
        }
      }
      continue;
    }
    if (c === "&" && src[i + 1] === ">") {
      push();
      i += 1;
      continue;
    }
    if (c === ";" || c === "|" || c === "&" || c === "(" || c === ")") {
      push();
      const two = src.slice(i, i + 2);
      const op = two === "&&" || two === "||" || two === ";;" || two === "|&" ? two : c;
      tokens.push({ text: op, kind: "op", quoted: false, glob: false });
      i += op.length;
      continue;
    }
    if (c === "*" || c === "?" || (c === "[" && started)) glob = true;
    cur += c;
    started = true;
    i++;
  }
  push();
  return tokens;
}

/** Join a folder with a path, without touching the disk. */
export function joinPath(base: string | null, path: string, home: string | null = null): string | null {
  let p = path;
  if (p === "~" || p.startsWith("~/")) p = (home ?? "~") + p.slice(1);
  if (!p.startsWith("/") && !p.startsWith("~")) {
    if (!base) return null;
    p = `${base}/${p}`;
  }
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && out.length) out.pop();
    else out.push(part);
  }
  return (p.startsWith("~") ? "" : "/") + out.join("/");
}

/** Replace `$NAME` and `${NAME}` when the command itself set it. Null if unknown. */
function expand(text: string, vars: Map<string, string>, folder: string | null): string | null {
  let ok = true;
  const out = text.replace(/\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)|\$\(\)/g, (m, a, fallback, b) => {
    const name = a ?? b;
    if (name === "PWD" && folder) return folder;
    if (name === "HOME") return "~";
    const v = name ? (vars.get(name) ?? fallback) : undefined;
    if (v === undefined || v.includes("$")) {
      ok = false;
      return m;
    }
    return v;
  });
  return ok ? out : null;
}

/** What a script run carries from one step to the next. */
interface Scope {
  vars: Map<string, string>;
  exported: string[];
  functions: Map<string, Token[]>;
}

/** `{before,after}.log` is two words to the program that gets it. */
function braces<T extends { text: string; quoted: boolean }>(t: T): T[] {
  const m = t.quoted ? null : /^([^{}]*)\{([^{}$]*,[^{}$]*)\}([^{}]*)$/.exec(t.text);
  return m ? m[2].split(",").slice(0, 12).map((x) => ({ ...t, text: m[1] + x + m[3] })) : [t];
}

/** Every program a command runs, in order, nested ones included. */
export function shellSteps(command: string, folder: string | null, home: string | null = null): ShellStep[] {
  const steps: ShellStep[] = [];
  // `W=/tmp/x; cat $W/log`: W is the agent's own shorthand, not a setting.
  const shorthand = new Set([...command.matchAll(/\$\{?(\w+)/g)].map((m) => m[1]));
  /** Files written earlier in this command, by path. */
  const written = new Map<string, string>();
  const inner = (s: Scope): Scope => ({ vars: new Map(s.vars), exported: [...s.exported], functions: new Map(s.functions) });

  const walk = (tokens: Token[], start: string | null, scope: Scope, depth: number): string | null => {
    if (depth > 4) return start;
    const { vars, exported, functions } = scope;
    let at = start;
    const saved: (string | null)[] = [];
    let words: Token[] = [];
    const flush = () => {
      const w = words;
      words = [];
      if (steps.length >= MAX_STEPS) return;
      for (const t of w) for (const n of t.nested ?? []) walk(tokenize(n), at, inner(scope), depth + 1);
      const heredoc = w.map((t) => t.heredoc ?? "").join("");
      const target = w.find((t) => t.target)?.target;
      const goesTo = target ? joinPath(at, expand(target, vars, at) ?? "$", home) : null;
      if (heredoc && goesTo && !goesTo.includes("$")) written.set(goesTo, heredoc);
      let k = 0;
      const env: string[] = [];
      while (k < w.length && !w[k].quoted && KEYWORDS.has(w[k].text)) k++;
      if (/^(?:for|case|select|function)$/.test(w[k]?.text ?? "")) return;
      const readAssignments = (into: string[]) => {
        for (; k < w.length; k++) {
          const m = /^([A-Za-z_]\w*)\+?=([\s\S]*)$/.exec(w[k].text);
          if (!m) break;
          into.push(/^[A-Za-z][A-Za-z.-]{1,40}$/.test(m[2]) ? `${m[1]}=${m[2]}` : m[1]);
          vars.set(m[1], expand(m[2], vars, at) ?? m[2]);
        }
      };
      readAssignments(env);
      if (k >= w.length) return;
      if (/^(?:export|declare|local)$/.test(w[k].text)) {
        k++;
        while (k < w.length) {
          const before = k;
          readAssignments(exported);
          if (k === before) k++;
        }
        return;
      }
      const wrappers: string[] = [];
      for (;;) {
        const name = w[k]?.text.replace(/^.*\//, "");
        if (name === undefined || !Object.hasOwn(WRAPPERS, name) || k + 1 >= w.length) break;
        wrappers.push(name);
        k++;
        while (k < w.length && w[k].text.startsWith("-")) k += /^-[InPLsS]$/.test(w[k].text) ? 2 : 1;
        for (let n = WRAPPERS[name]; n > 0 && k < w.length; n--) k++;
        readAssignments(env);
      }
      if (k >= w.length) return;
      let head = w[k].text.replace(/^\$\{\w+:-([\w.-]+)\}$/, "$1");
      let rest = w.slice(k + 1);
      // A function the command defined itself: run its body with these arguments.
      const body = functions.get(head);
      if (body) {
        const own = inner(scope);
        own.functions.delete(head);
        own.exported.push(...env);
        const filled = body.flatMap((t) => (/^\$[@*]$/.test(t.text) ? rest : [{ ...t, text: t.text.replace(/\$(\d)/g, (m, n) => rest[Number(n) - 1]?.text ?? m) }]));
        at = walk(filled, at, own, depth + 1);
        return;
      }
      let fromVariable = false;
      const ref = !w[k].glob && /^\$\{?(\w+)\}?$/.exec(head);
      if (ref) {
        const value = vars.get(ref[1]);
        if (value) {
          const parts = value.trim().split(/\s+/);
          fromVariable = parts.length > 1 && !w[k].quoted;
          head = parts[0];
          rest = [...parts.slice(1).map((text) => ({ text, kind: "word" as const, quoted: true, glob: false })), ...rest];
        }
      }
      const program = head === "." ? "source" : head.replace(/^.*\//, "");
      if (!program || KEYWORDS.has(program)) return;
      if (program === "cd" || program === "pushd") {
        const to = rest.find((t) => !t.text.startsWith("-"));
        const path = to ? expand(to.text, vars, at) : "~";
        at = path === null ? null : joinPath(at, path, home);
      }
      let here = at;
      let argsFromVariable = false;
      rest = rest.flatMap((t) => {
        const name = t.quoted ? null : /^\$\{?(\w+)\}?$/.exec(t.text);
        const parts = (name && vars.get(name[1])?.trim().split(/\s+/)) || [];
        if (parts.length < 2) return braces(t);
        argsFromVariable = true;
        return parts.map((text) => ({ ...t, text, quoted: true }));
      });
      const args = rest.map((t) => expand(t.text, vars, at) ?? t.text);
      const dir = program === "git" ? args.indexOf("-C") : -1;
      if (dir >= 0 && args[dir + 1]) here = args[dir + 1].includes("$") ? null : joinPath(at, args[dir + 1], home);
      const code = /^(?:python[\d.]*|node|bash|sh|zsh|ruby|perl|deno|bun)$/.test(program) ? args.findIndex((a) => /^-(?:[a-z]*c|e|p|-eval)$/.test(a)) : -1;
      const file = args.map((a) => (a.startsWith("-") ? null : joinPath(at, a, home))).find((p) => p && written.has(p));
      steps.push({
        program,
        args,
        globs: rest.some((t) => t.glob && !t.quoted),
        fromVariable,
        argsFromVariable,
        env: [...new Set([...exported, ...env])].filter((e) => !shorthand.has(e.split("=")[0])),
        folder: here,
        wrappers,
        programFolder: head.includes("/") ? head.slice(0, head.lastIndexOf("/")) || "/" : null,
        silenced: w.some((t) => t.silenced),
        script: heredoc || (code >= 0 ? (args[code + 1] ?? "") : file ? written.get(file)! : ""),
      });
      if (/^(?:bash|sh|zsh)$/.test(program) && code >= 0 && args[code + 1]) {
        const own = inner(scope);
        own.exported.push(...env);
        walk(tokenize(args[code + 1]), at, own, depth + 1);
      }
    };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.kind === "word") {
        words.push(t);
        continue;
      }
      // `name() { ...; }` defines a function; nothing runs yet.
      if (t.text === "(" && words.length === 1 && tokens[i + 1]?.text === ")") {
        let open = i + 2;
        while (tokens[open]?.kind === "op" && tokens[open].text === ";") open++;
        if (tokens[open]?.text === "{") {
          let depthOf = 1;
          let end = open + 1;
          for (; end < tokens.length && depthOf > 0; end++) {
            if (tokens[end].quoted || tokens[end].kind !== "word") continue;
            if (tokens[end].text === "{") depthOf++;
            else if (tokens[end].text === "}") depthOf--;
          }
          functions.set(words[0].text, tokens.slice(open + 1, end - 1));
          words = [];
          i = end - 1;
          continue;
        }
      }
      flush();
      if (t.text === "(") saved.push(at);
      if (t.text === ")" && saved.length) at = saved.pop()!;
    }
    flush();
    return at;
  };
  walk(tokenize(command), folder, { vars: new Map(), exported: [], functions: new Map() }, 0);
  return steps;
}
