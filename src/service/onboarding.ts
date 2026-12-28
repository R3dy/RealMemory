import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import type { MemoryStore } from "../store";
import type { MemoryType, StoreInput, SummaryProviderConfig } from "../types";
import { storeMemory } from "../lifecycle";
import { callSummaryProvider, parseSummarizationResponse } from "../summarize";
import {
  attachLegacyMemories,
  createProject,
  defaultProjectName,
  detectFolder,
  getProject,
  readMarker,
  updateProject,
  upsertProfile,
  writeMarker,
  addAlias,
  type AgentProfile,
  type FolderDetection,
  type Project,
  type ProjectKind,
} from "./projects";
import { realmemoryHome } from "./paths";

// ---------------------------------------------------------------------------
// Scan

const SKIP_DIRS = new Set([
  ".git", "node_modules", "dist", "build", "out", "target", "vendor", ".venv", "venv", "__pycache__", ".next", ".nuxt",
  "coverage", ".cache", ".realmemory", ".turbo", ".idea", ".vscode", ".gradle", "bin", "obj", ".terraform", ".pytest_cache",
]);
const MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod", "pom.xml", "build.gradle", "build.gradle.kts", "Gemfile", "composer.json", "Makefile", "deno.json", "mix.exs"];
const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md", "SOUL.md", "GEMINI.md", ".cursorrules", ".windsurfrules", ".github/copilot-instructions.md"];
const DOC_EXT = new Set([".md", ".mdx", ".markdown", ".txt", ".rst", ".adoc"]);
const LANG_BY_EXT: Record<string, string> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".py": "Python",
  ".rs": "Rust", ".go": "Go", ".java": "Java", ".kt": "Kotlin", ".rb": "Ruby", ".php": "PHP", ".cs": "C#", ".cpp": "C++",
  ".c": "C", ".h": "C", ".swift": "Swift", ".scala": "Scala", ".ex": "Elixir", ".tf": "Terraform", ".sh": "Shell",
  ".sql": "SQL", ".vue": "Vue", ".svelte": "Svelte", ".md": "Markdown", ".mdx": "Markdown",
};
const MAX_WALK = 6000;
const MAX_FILE_BYTES = 256 * 1024;

/** What the wizard shows after the user picks a source folder. */
export interface ScanResult {
  detection: FolderDetection;
  suggestedName: string;
  suggestedPurpose: string;
  suggestedKind: ProjectKind;
  fileCount: number;
  truncated: boolean;
  languages: Array<{ name: string; files: number }>;
  topLevel: Array<{ name: string; files: number; dir: boolean }>;
  manifests: string[];
  readme: string | null;
  docs: string[];
  instructionFiles: Array<{ path: string; bytes: number; hasManagedBlock: boolean }>;
}

interface WalkOut {
  files: string[];
  truncated: boolean;
}

function walk(root: string): WalkOut {
  const files: string[] = [];
  let truncated = false;
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop()!;
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (files.length >= MAX_WALK) {
        truncated = true;
        break;
      }
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || (e.name.startsWith(".") && e.name !== ".github" && e.name !== ".cursor")) continue;
        if (depth < 8) stack.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile()) {
        files.push(relative(root, full));
      }
    }
  }
  return { files: files.sort(), truncated };
}

function readText(path: string): string | null {
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
    const buf = readFileSync(path);
    if (buf.includes(0)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

function firstParagraph(md: string): string {
  const lines = stripManaged(md)
    .split(/\r?\n/)
    .map((l) => l.trim());
  const out: string[] = [];
  for (const l of lines) {
    if (!l) {
      if (out.length) break;
      continue;
    }
    if (/^(#|!\[|\[!\[|<|```|\||---|===)/.test(l)) {
      if (out.length) break;
      continue;
    }
    out.push(l.replace(/\*\*|__|`/g, ""));
  }
  return out.join(" ").slice(0, 600);
}

/** Inspect a source folder for the onboarding wizard. Read-only. */
export function scanSource(store: MemoryStore, path: string): ScanResult {
  const detection = detectFolder(store.connection(), path);
  if (!detection.exists || !detection.isDirectory) {
    throw new Error(detection.exists ? "That path is a file. Choose a folder." : "That folder does not exist on the machine running RealMemory.");
  }
  const root = detection.path;
  const { files, truncated } = walk(root);
  const langs = new Map<string, number>();
  const top = new Map<string, { files: number; dir: boolean }>();
  for (const f of files) {
    const lang = LANG_BY_EXT[extname(f).toLowerCase()];
    if (lang) langs.set(lang, (langs.get(lang) ?? 0) + 1);
    const seg = f.split(/[\\/]/);
    const key = seg[0];
    const t = top.get(key) ?? { files: 0, dir: seg.length > 1 };
    t.files++;
    top.set(key, t);
  }
  const manifests = MANIFESTS.filter((m) => existsSync(join(root, m)));
  const readme = files.find((f) => /^readme(\.(md|mdx|markdown|txt|rst))?$/i.test(f)) ?? null;
  const docs = files
    .filter((f) => DOC_EXT.has(extname(f).toLowerCase()) && f !== readme && !INSTRUCTION_FILES.includes(f) && !/^(changelog|license|code_of_conduct)/i.test(basename(f)))
    .slice(0, 400);
  const instructionFiles = [...INSTRUCTION_FILES, ...files.filter((f) => f.startsWith(".cursor/rules/"))]
    .filter((f, i, a) => a.indexOf(f) === i && existsSync(join(root, f)))
    .map((f) => {
      const text = readText(join(root, f)) ?? "";
      return { path: f, bytes: Buffer.byteLength(text), hasManagedBlock: text.includes(BLOCK_BEGIN) };
    });
  const mdCount = files.filter((f) => DOC_EXT.has(extname(f).toLowerCase())).length;
  const suggestedKind: ProjectKind =
    manifests.length > 0 || existsSync(join(root, ".git")) ? (mdCount > files.length * 0.7 && manifests.length === 0 ? "knowledge-base" : "codebase") : mdCount > files.length * 0.5 ? "knowledge-base" : "directory";
  let suggestedPurpose = "";
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { description?: string };
    if (pkg.description) suggestedPurpose = pkg.description;
  } catch {
    // none
  }
  if (!suggestedPurpose && readme) suggestedPurpose = firstParagraph(readText(join(root, readme)) ?? "");
  return {
    detection,
    suggestedName: detection.project?.name ?? detection.marker?.name ?? defaultProjectName(root),
    suggestedPurpose: detection.project?.purpose || suggestedPurpose,
    suggestedKind: detection.project?.kind ?? suggestedKind,
    fileCount: files.length,
    truncated,
    languages: [...langs.entries()].map(([name, n]) => ({ name, files: n })).sort((a, b) => b.files - a.files).slice(0, 8),
    topLevel: [...top.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.files - a.files).slice(0, 20),
    manifests,
    readme,
    docs,
    instructionFiles,
  };
}

// ---------------------------------------------------------------------------
// Knowledge extraction (deterministic; the model step is optional)

/** What to ingest, chosen in the wizard. */
export interface IngestOptions {
  readme: boolean;
  docs: boolean;
  instructions: boolean;
  manifests: boolean;
  layout: boolean;
  attachLegacy: boolean;
  useModel: boolean;
  maxDocs: number;
}

export const DEFAULT_INGEST: IngestOptions = {
  readme: true,
  docs: true,
  instructions: true,
  manifests: true,
  layout: true,
  attachLegacy: true,
  useModel: false,
  maxDocs: 40,
};

type Draft = Omit<StoreInput, "scope"> & { ref?: string };

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/** Split markdown into heading sections (level 1-3), skipping code fences and badges. */
export function markdownSections(md: string): Array<{ heading: string; body: string }> {
  const out: Array<{ heading: string; body: string }> = [];
  let cur = { heading: "", body: [] as string[] };
  let fence = false;
  for (const raw of stripManaged(md).split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) {
      fence = !fence;
      cur.body.push(raw);
      continue;
    }
    const h = !fence && /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(raw);
    if (h) {
      if (cur.heading || cur.body.join("").trim()) out.push({ heading: cur.heading, body: cur.body.join("\n").trim() });
      cur = { heading: h[2].replace(/[`*_]/g, ""), body: [] };
    } else if (!/^\s*(\[!\[|!\[|<img|<\/?div|<p align)/i.test(raw)) {
      cur.body.push(raw);
    }
  }
  if (cur.heading || cur.body.join("").trim()) out.push({ heading: cur.heading, body: cur.body.join("\n").trim() });
  return out.filter((s) => s.body.replace(/\s/g, "").length > 20);
}

function manifestFacts(root: string): Draft[] {
  const out: Draft[] = [];
  const pkgText = readText(join(root, "package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as { name?: string; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; engines?: Record<string, string> };
      const pm = existsSync(join(root, "pnpm-lock.yaml")) ? "pnpm" : existsSync(join(root, "yarn.lock")) ? "yarn" : existsSync(join(root, "bun.lockb")) || existsSync(join(root, "bun.lock")) ? "bun" : "npm";
      const run = (s: string) => (pm === "npm" ? (s === "test" || s === "start" ? `npm ${s}` : `npm run ${s}`) : `${pm} ${s}`);
      const scripts = Object.entries(pkg.scripts ?? {}).filter(([k]) => /^(test|build|lint|typecheck|dev|start|check|format)(:|$)/.test(k)).slice(0, 10);
      if (scripts.length) {
        out.push({
          type: "task_pattern",
          category: "procedure",
          content: `Project commands (${pm}, from package.json): ${scripts.map(([k, v]) => `\`${run(k)}\` runs ${clip(v, 80)}`).join("; ")}.`,
          ref: "package.json",
          tags: ["commands", "onboarding"],
          confidence: 0.75,
        });
      }
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      const notable = ["next", "react", "vue", "svelte", "express", "fastify", "vite", "vitest", "jest", "typescript", "tailwindcss", "prisma", "@supabase/supabase-js", "electron", "playwright", "@playwright/test", "better-sqlite3", "@modelcontextprotocol/sdk", "zod"].filter((d) => d in deps);
      if (notable.length || pkg.engines?.node) {
        out.push({
          type: "codebase_fact",
          category: "stack",
          content: `Stack (package.json): ${notable.map((d) => `${d}${deps[d] ? ` ${deps[d]}` : ""}`).join(", ")}${pkg.engines?.node ? `; Node ${pkg.engines.node}` : ""}.`,
          ref: "package.json",
          tags: ["stack", "onboarding"],
          confidence: 0.7,
        });
      }
    } catch {
      // invalid package.json
    }
  }
  const py = readText(join(root, "pyproject.toml"));
  if (py) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(py)?.[1];
    const tools = ["pytest", "ruff", "black", "mypy", "poetry", "hatch", "uv", "django", "fastapi", "flask"].filter((t) => new RegExp(`\\b${t}\\b`, "i").test(py));
    out.push({ type: "codebase_fact", category: "stack", content: `Python project${name ? ` "${name}"` : ""} (pyproject.toml)${tools.length ? ` using ${tools.join(", ")}` : ""}.`, ref: "pyproject.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  }
  const cargo = readText(join(root, "Cargo.toml"));
  if (cargo) out.push({ type: "codebase_fact", category: "stack", content: `Rust crate "${/^name\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? basename(root)}" (Cargo.toml). Build with \`cargo build\`, test with \`cargo test\`.`, ref: "Cargo.toml", tags: ["stack", "onboarding"], confidence: 0.7 });
  const gomod = readText(join(root, "go.mod"));
  if (gomod) out.push({ type: "codebase_fact", category: "stack", content: `Go module ${/^module\s+(\S+)/m.exec(gomod)?.[1] ?? ""} (go.mod). Test with \`go test ./...\`.`, ref: "go.mod", tags: ["stack", "onboarding"], confidence: 0.7 });
  const make = readText(join(root, "Makefile"));
  if (make) {
    const targets = [...make.matchAll(/^([A-Za-z0-9_.-]+):(?!=)/gm)].map((m) => m[1]).filter((t) => !t.startsWith(".")).slice(0, 12);
    if (targets.length) out.push({ type: "task_pattern", category: "procedure", content: `Makefile targets: ${targets.map((t) => `\`make ${t}\``).join(", ")}.`, ref: "Makefile", tags: ["commands", "onboarding"], confidence: 0.65 });
  }
  return out;
}

const RULE_LINE = /\b(always|never|must|don't|do not|prefer|avoid|only|required?)\b/i;

function instructionFacts(root: string, scan: ScanResult): Draft[] {
  const out: Draft[] = [];
  for (const f of scan.instructionFiles) {
    const text = readText(join(root, f.path));
    if (!text) continue;
    let rules = 0;
    for (const sec of markdownSections(text)) {
      for (const line of sec.body.split(/\r?\n/)) {
        const m = /^\s*(?:[-*+]|\d+\.)\s+(.+)$/.exec(line);
        if (!m || !RULE_LINE.test(m[1]) || m[1].length < 15 || rules >= 25) continue;
        out.push({
          type: "task_pattern",
          category: "instruction",
          content: clip(`${sec.heading ? `${sec.heading}: ` : ""}${m[1].replace(/\*\*|__/g, "")}`, 400),
          ref: f.path,
          tags: ["instructions", "onboarding"],
          confidence: 0.7,
        });
        rules++;
      }
    }
    if (rules === 0) {
      const p = firstParagraph(text);
      if (p) out.push({ type: "codebase_fact", category: "instruction", content: clip(`${f.path}: ${p}`, 500), ref: f.path, tags: ["instructions", "onboarding"], confidence: 0.6 });
    }
  }
  return out;
}

function docFacts(root: string, scan: ScanResult, opts: IngestOptions, kind: ProjectKind): Draft[] {
  const out: Draft[] = [];
  if (opts.readme && scan.readme) {
    const text = readText(join(root, scan.readme)) ?? "";
    const sections = markdownSections(text).filter((s) => !/^(license|contributing|credits|acknowledg)/i.test(s.heading)).slice(0, 10);
    for (const s of sections) {
      out.push({
        type: "codebase_fact",
        category: "readme",
        content: clip(`README${s.heading ? ` — ${s.heading}` : ""}: ${s.body.replace(/```[\s\S]*?```/g, (m) => m.replace(/\n/g, " "))}`, 700),
        ref: scan.readme,
        tags: ["readme", "onboarding"],
        confidence: 0.6,
      });
    }
  }
  if (opts.docs) {
    const perDoc = kind === "knowledge-base" ? 4 : 1;
    for (const d of scan.docs.slice(0, Math.max(0, opts.maxDocs))) {
      const text = readText(join(root, d));
      if (!text) continue;
      const sections = markdownSections(text);
      if (!sections.length) continue;
      const title = sections[0].heading || basename(d, extname(d));
      for (const s of sections.slice(0, perDoc)) {
        out.push({
          type: kind === "knowledge-base" ? "codebase_fact" : "contextual_note",
          category: "doc",
          content: clip(`${d} — ${s.heading && s.heading !== title ? `${title} / ${s.heading}` : title}: ${s.body}`, 600),
          ref: d,
          tags: ["docs", "onboarding"],
          confidence: 0.5,
        });
      }
    }
  }
  return out;
}

function layoutFact(scan: ScanResult): Draft[] {
  if (!scan.topLevel.length) return [];
  const parts = scan.topLevel.filter((t) => t.dir).slice(0, 12).map((t) => `${t.name}/ (${t.files} files)`);
  const langs = scan.languages.filter((l) => l.name !== "Markdown").slice(0, 5).map((l) => `${l.name} ${l.files}`);
  return [
    {
      type: "codebase_fact",
      category: "layout",
      content: `Layout: ${parts.join(", ") || "flat folder"}${langs.length ? `. Files by language: ${langs.join(", ")}` : ""}${scan.truncated ? " (large tree, sampled)" : ""}.`,
      tags: ["layout", "onboarding"],
      confidence: 0.6,
    },
  ];
}

async function modelFacts(root: string, scan: ScanResult, provider: SummaryProviderConfig, purpose: string): Promise<Draft[]> {
  const pieces: string[] = [`Project purpose: ${purpose}`];
  if (scan.readme) pieces.push(`README:\n${(readText(join(root, scan.readme)) ?? "").slice(0, 7000)}`);
  const pkg = readText(join(root, "package.json"));
  if (pkg) pieces.push(`package.json:\n${pkg.slice(0, 2500)}`);
  pieces.push(`Docs: ${scan.docs.slice(0, 60).join(", ")}`);
  pieces.push(`Top-level: ${scan.topLevel.map((t) => t.name).join(", ")}`);
  const prompt = [
    "You are onboarding a coding agent to a project. From the material below, extract at most 12 durable, specific facts an agent needs:",
    "how to build/test/run, architecture, conventions, gotchas, who/what it is for. Skip generic advice.",
    'Return ONLY a JSON array of objects {"content": string, "type": one of "codebase_fact"|"task_pattern"|"lesson_learned"|"user_preference", "confidence": 0..1, "tags": string[]}.',
    "Each content must be one self-contained sentence. Never include secrets.",
    "",
    pieces.join("\n\n").slice(0, 14000),
  ].join("\n");
  const text = await callSummaryProvider(provider, prompt);
  return parseSummarizationResponse(text)
    .filter((m) => m.type !== "session_summary")
    .slice(0, 12)
    .map((m) => ({ type: m.type, category: "model-summary", content: clip(m.content, 500), confidence: Math.min(0.7, m.confidence), tags: [...m.tags.slice(0, 5), "onboarding", "model"] }));
}

// ---------------------------------------------------------------------------
// Onboarding run

/** The wizard's answers. */
export interface OnboardRequest {
  path: string;
  name: string;
  kind: ProjectKind;
  purpose: string;
  ingest: IngestOptions;
  profile: { slug?: string; name: string; role: string; principles: string[]; preferences: string[] };
  /** Reuse this project instead of creating one (re-onboarding or a second checkout). */
  projectId?: string | null;
}

/** Progress of an ingestion job, polled by the wizard. */
export interface IngestProgress {
  step: string;
  done: number;
  total: number;
  stored: number;
  reinforced: number;
  attached: number;
  warnings: string[];
}

export interface IngestJob {
  id: string;
  projectId: string;
  status: "running" | "completed" | "failed";
  progress: IngestProgress;
  result: Record<string, unknown>;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** Read an ingestion job. */
export function getIngestJob(store: MemoryStore, id: string): IngestJob | null {
  const r = store.connection().prepare("SELECT * FROM ingest_jobs WHERE id = ?").get(id) as Record<string, string | null> | undefined;
  if (!r) return null;
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    status: r.status as IngestJob["status"],
    progress: JSON.parse(r.progress ?? "{}") as IngestProgress,
    result: JSON.parse(r.result ?? "{}") as Record<string, unknown>,
    error: r.error,
    createdAt: r.created_at as string,
    finishedAt: r.finished_at,
  };
}

/** Default profile for a kind of project. */
export function defaultProfile(kind: ProjectKind, name: string): OnboardRequest["profile"] {
  const principles = [
    "Verify before you say something works: run the tests or check the real system, and say so when you could not.",
    "Prefer small, reversible changes. Ask before anything destructive or irreversible.",
    "Keep the project's memory current: report discoveries, corrections and decisions as they happen.",
  ];
  if (kind === "knowledge-base") {
    return { slug: "librarian", name: "Librarian", role: `You help maintain ${name} and answer questions from it. You cite the document you used and flag gaps or contradictions.`, principles, preferences: ["Cite the source file for every answer.", "Lead with the answer; keep it short."] };
  }
  if (kind === "directory") {
    return { slug: "assistant", name: "Assistant", role: `You help with the files in ${name}. You explain what you change and keep the folder tidy.`, principles, preferences: ["Lead with the result; keep updates short."] };
  }
  return {
    slug: "maintainer",
    name: "Maintainer",
    role: `You are a senior engineer working on ${name}. You make focused, verified changes and keep the project's memory current for the next agent.`,
    principles,
    preferences: ["Lead with the result; keep updates short.", "Run the test suite before you commit.", "One concern per commit or pull request."],
  };
}

/**
 * Create (or reuse) the project, save the profile, then ingest in the
 * background. Returns at once with the job id; progress is in `ingest_jobs`.
 */
export function startOnboarding(root: MemoryStore, req: OnboardRequest, provider: SummaryProviderConfig | undefined): { project: Project; profile: AgentProfile; jobId: string } {
  const db = root.connection();
  const scan = scanSource(root, req.path);
  const abs = scan.detection.path;
  let project = req.projectId ? getProject(db, req.projectId) : scan.detection.project;
  if (req.projectId && !project) throw new Error("That project no longer exists.");
  if (project) {
    project = updateProject(db, project.id, { name: req.name, kind: req.kind, purpose: req.purpose, rootPath: abs, gitRemote: scan.detection.gitRemote ?? project.gitRemote });
  } else {
    project = createProject(db, { name: req.name || scan.suggestedName, kind: req.kind, purpose: req.purpose, rootPath: abs, gitRemote: scan.detection.gitRemote });
  }
  addAlias(db, `path:${abs}`, project.id, "path");
  const profile = upsertProfile(db, project.id, req.profile);

  const jobId = `ing_${randomBytes(6).toString("hex")}`;
  const progress: IngestProgress = { step: "Starting", done: 0, total: 0, stored: 0, reinforced: 0, attached: 0, warnings: [] };
  db.prepare("INSERT INTO ingest_jobs (id, project_id, status, options, progress, created_at) VALUES (?, ?, 'running', ?, ?, ?)").run(
    jobId,
    project.id,
    JSON.stringify({ ...req.ingest, path: abs }),
    JSON.stringify(progress),
    new Date().toISOString(),
  );
  const save = () => db.prepare("UPDATE ingest_jobs SET progress = ? WHERE id = ?").run(JSON.stringify(progress), jobId);
  const p = project;

  void (async () => {
    const store = root.forProject(p.id);
    try {
      if (req.ingest.attachLegacy && scan.detection.legacyMemoryCount > 0) {
        progress.step = "Attaching existing memories from this folder";
        save();
        progress.attached = attachLegacyMemories(db, scan.detection.legacyIds, p.id);
      }
      progress.step = "Reading the source";
      save();
      const drafts: Draft[] = [];
      if (req.purpose.trim()) drafts.push({ type: "codebase_fact", category: "purpose", content: clip(`${p.name} purpose: ${req.purpose}`, 800), tags: ["purpose", "onboarding"], confidence: 0.8 });
      for (const pref of req.profile.preferences) {
        if (pref.trim()) drafts.push({ type: "user_preference", category: "preference", content: clip(pref, 400), tags: [`profile:${profile.slug}`, "onboarding"], confidence: 0.75 });
      }
      if (req.ingest.manifests) drafts.push(...manifestFacts(abs));
      if (req.ingest.layout) drafts.push(...layoutFact(scan));
      if (req.ingest.instructions) drafts.push(...instructionFacts(abs, scan));
      drafts.push(...docFacts(abs, scan, req.ingest, req.kind));
      if (req.ingest.useModel) {
        if (!provider) progress.warnings.push("No processing model is configured, so the model summary was skipped. Add one in Settings.");
        else {
          progress.step = "Asking the processing model for a summary";
          save();
          try {
            drafts.push(...(await modelFacts(abs, scan, provider, req.purpose)));
          } catch (e) {
            progress.warnings.push(`Model summary failed: ${e instanceof Error ? e.message : String(e)}. The rest was ingested.`);
          }
        }
      }
      progress.total = drafts.length;
      progress.step = "Storing memories";
      save();
      for (const d of drafts) {
        try {
          const before = (db.prepare("SELECT COUNT(*) AS c FROM memories").get() as { c: number }).c;
          const { ref, ...input } = d;
          await storeMemory(
            store,
            { ...input, scope: "project", source: { project: p.id, ...(ref ? { ref, refType: "file" as const } : {}) }, metadata: { onboarding: jobId } },
            "onboarding",
            "onboarding",
          );
          const after = (db.prepare("SELECT COUNT(*) AS c FROM memories").get() as { c: number }).c;
          if (after > before) progress.stored++;
          else progress.reinforced++;
        } catch (e) {
          progress.warnings.push(`Skipped one item from ${d.ref ?? d.category}: ${e instanceof Error ? e.message : String(e)}`);
        }
        progress.done++;
        if (progress.done % 5 === 0) save();
      }
      progress.step = "Done";
      db.prepare("UPDATE ingest_jobs SET status = 'completed', progress = ?, result = ?, finished_at = ? WHERE id = ?").run(
        JSON.stringify(progress),
        JSON.stringify({ projectId: p.id, stored: progress.stored, reinforced: progress.reinforced, attached: progress.attached }),
        new Date().toISOString(),
        jobId,
      );
    } catch (e) {
      progress.step = "Failed";
      db.prepare("UPDATE ingest_jobs SET status = 'failed', progress = ?, error = ?, finished_at = ? WHERE id = ?").run(
        JSON.stringify(progress),
        e instanceof Error ? e.message : String(e),
        new Date().toISOString(),
        jobId,
      );
    }
  })();
  return { project, profile, jobId };
}

// ---------------------------------------------------------------------------
// Instruction files

export const BLOCK_BEGIN = "<!-- realmemory:begin -->";
export const BLOCK_END = "<!-- realmemory:end -->";

function stripManaged(text: string): string {
  const a = text.indexOf(BLOCK_BEGIN);
  const b = text.indexOf(BLOCK_END);
  if (a === -1 || b === -1 || b < a) return text;
  return text.slice(0, a) + text.slice(b + BLOCK_END.length);
}

/**
 * Put `block` into `existing` between the RealMemory markers. Everything
 * outside the markers is kept byte for byte. With no markers the block is
 * appended; with no file, `header` starts it.
 */
export function mergeManagedBlock(existing: string | null, block: string, header = ""): string {
  const wrapped = `${BLOCK_BEGIN}\n${block.trim()}\n${BLOCK_END}`;
  if (existing === null || existing.trim() === "") return `${header ? `${header.trim()}\n\n` : ""}${wrapped}\n`;
  const a = existing.indexOf(BLOCK_BEGIN);
  const b = existing.indexOf(BLOCK_END);
  if (a !== -1 && b !== -1 && b > a) return existing.slice(0, a) + wrapped + existing.slice(b + BLOCK_END.length);
  return `${existing.replace(/\s*$/, "")}\n\n${wrapped}\n`;
}

/** What the files say about where the brain is and how to connect. */
export interface BrainRef {
  brainId: string;
  brainName: string;
}

/** Proposed instruction files for review: current text and the proposed text. */
export interface InstructionPreview {
  root: string;
  files: Array<{ name: "AGENTS.md" | "SOUL.md" | "CLAUDE.md"; path: string; exists: boolean; current: string | null; proposed: string; block: string }>;
}

async function keyFacts(store: MemoryStore): Promise<string[]> {
  const r = await store.search({ scope: "project", types: ["task_pattern", "codebase_fact"], category: undefined, sortBy: "weight", sortOrder: "desc", limit: 40 });
  const pick = (cat: string) => r.memories.find((m) => m.category === cat)?.content;
  return [pick("stack"), pick("procedure")].filter((x): x is string => !!x).map((s) => clip(s, 300));
}

/** Render the managed blocks for AGENTS.md, SOUL.md and CLAUDE.md. */
export async function previewInstructionFiles(root: MemoryStore, projectId: string, profileSlug: string | null, brain: BrainRef): Promise<InstructionPreview> {
  const db = root.connection();
  const project = getProject(db, projectId);
  if (!project) throw new Error("Project not found.");
  if (!project.rootHint) throw new Error("This project has no folder on this machine.");
  const { getProfile } = await import("./projects");
  const profile = getProfile(db, project.id, profileSlug);
  const facts = await keyFacts(root.forProject(project.id));
  const dir = project.rootHint;
  const purpose = project.purpose.trim() ? clip(project.purpose, 600) : `A ${project.kind.replace("-", " ")}.`;

  const agentsBlock = [
    `## ${project.name}`,
    "",
    purpose,
    ...(facts.length ? ["", ...facts.map((f) => `- ${f}`)] : []),
    "",
    "## Memory: RealMemory",
    "",
    "What agents learn about this project lives in RealMemory, not in this file.",
    "",
    `- Brain: ${brain.brainName} (\`${brain.brainId}\`)`,
    `- Project: \`${project.id}\` (also in \`.realmemory/project.json\`)`,
    `- Agent profile: \`${profile?.slug ?? "maintainer"}\`. Your role and working style are in SOUL.md.`,
    "- MCP server: `realmemory`. To connect an agent, open the RealMemory app > Connect, or run `realmemory connect` here.",
    "",
    "Workflow:",
    "1. Start each task with `get_context`, passing a one-line description of the task.",
    "2. Call `recall` before you rely on an assumption about this project.",
    "3. Call `check_action` before risky or irreversible commands.",
    "4. Call `report` as you learn: `discovery`, `decision`, `correction` (with `supersedes`), `preference`, `lesson`, `procedure`. Before you stop, report a `checkpoint`.",
    "5. Keep this file short. New knowledge goes to RealMemory.",
    "",
    "If the `realmemory` tools are missing, tell the user. RealMemory may be stopped (`realmemory start`) or this agent is not connected yet.",
  ].join("\n");

  const soulBlock = [
    `## Who you are on ${project.name}`,
    "",
    profile?.role || "A careful engineer who keeps the project's memory current.",
    ...(profile?.principles.length ? ["", "## Principles", "", ...profile.principles.map((p) => `- ${p}`)] : []),
    ...(profile?.preferences.length ? ["", "## Working preferences", "", ...profile.preferences.map((p) => `- ${p}`)] : []),
    "",
    "## Memory",
    "",
    `You remember this project through RealMemory (project \`${project.id}\`, profile \`${profile?.slug ?? "maintainer"}\`). Treat what \`get_context\` and \`recall\` return as experience from earlier sessions. When it is wrong, correct it with \`report\` kind \`correction\` instead of working around it. Write every report for the next agent: specific, self-contained, no secrets.`,
  ].join("\n");

  const claudeBlock = ["Claude Code reads CLAUDE.md, not AGENTS.md. These imports load the shared project instructions:", "", "@AGENTS.md", "@SOUL.md"].join("\n");

  const files: InstructionPreview["files"] = [];
  const add = (name: "AGENTS.md" | "SOUL.md" | "CLAUDE.md", block: string, header: string) => {
    const path = join(dir, name);
    const current = existsSync(path) ? readFileSync(path, "utf8") : null;
    files.push({ name, path, exists: current !== null, current, block, proposed: mergeManagedBlock(current, block, header) });
  };
  add("AGENTS.md", agentsBlock, "# AGENTS.md");
  add("SOUL.md", soulBlock, "# SOUL.md");
  add("CLAUDE.md", claudeBlock, "# CLAUDE.md");
  return { root: dir, files };
}

/**
 * Write reviewed instruction files. `content` is the full file the user
 * approved. When a file already existed, the old copy is saved first under
 * `<realmemory home>/backups/<project>/`. Also writes `.realmemory/project.json`.
 */
export function writeInstructionFiles(
  root: MemoryStore,
  projectId: string,
  files: Array<{ name: string; content: string }>,
  brain: BrainRef,
  defaultProfile: string | null,
): { written: string[]; backups: string[]; marker: string } {
  const project = getProject(root.connection(), projectId);
  if (!project?.rootHint) throw new Error("This project has no folder on this machine.");
  const dir = resolve(project.rootHint);
  const allowed = new Set(["AGENTS.md", "SOUL.md", "CLAUDE.md"]);
  const written: string[] = [];
  const backups: string[] = [];
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  for (const f of files) {
    if (!allowed.has(f.name)) throw new Error(`Refusing to write ${f.name}.`);
    if (typeof f.content !== "string" || f.content.length > 200_000) throw new Error(`${f.name} is empty or too large.`);
    const path = join(dir, f.name);
    if (existsSync(path)) {
      const old = readFileSync(path, "utf8");
      if (old === f.content) continue;
      const bdir = join(realmemoryHome(), "backups", project.id);
      mkdirSync(bdir, { recursive: true });
      const b = join(bdir, `${f.name}.${stamp}`);
      copyFileSync(path, b);
      backups.push(b);
    }
    writeFileSync(path, f.content);
    written.push(path);
  }
  const existing = readMarker(dir);
  const marker = writeMarker(dir, { projectId: project.id, name: project.name, brainId: brain.brainId, brainName: brain.brainName, defaultProfile: defaultProfile ?? existing?.defaultProfile });
  return { written, backups, marker };
}

/** Kinds accepted from the wizard. */
export const PROJECT_KINDS: ProjectKind[] = ["codebase", "knowledge-base", "directory"];
export type { MemoryType };
