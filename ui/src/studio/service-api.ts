/** Shapes returned by the service endpoints (src/service/daemon.ts). */

export interface ProjectInfo {
  id: string;
  name: string;
  slug: string;
  kind: 'codebase' | 'knowledge-base' | 'directory';
  purpose: string;
  rootHint: string | null;
  gitRemote: string | null;
  createdAt: string;
  updatedAt: string;
  memories?: number;
  lastActivity?: string | null;
  profiles?: ProfileInfo[];
}

export interface ProfileInfo {
  id: string;
  projectId: string;
  slug: string;
  name: string;
  role: string;
  principles: string[];
  preferences: string[];
}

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

export interface ScanResult {
  detection: {
    path: string;
    gitRemote: string | null;
    project: ProjectInfo | null;
    matchedBy: string | null;
    legacyMemoryCount: number;
    marker: { projectId: string; name: string } | null;
  };
  suggestedName: string;
  suggestedPurpose: string;
  suggestedKind: ProjectInfo['kind'];
  fileCount: number;
  truncated: boolean;
  languages: Array<{ name: string; files: number }>;
  topLevel: Array<{ name: string; files: number; dir: boolean }>;
  manifests: string[];
  readme: string | null;
  docs: string[];
  instructionFiles: Array<{ path: string; bytes: number; hasManagedBlock: boolean }>;
}

export interface IngestJob {
  id: string;
  projectId: string;
  status: 'running' | 'completed' | 'failed';
  progress: { step: string; done: number; total: number; stored: number; reinforced: number; attached: number; warnings: string[] };
  error: string | null;
}

export interface InstructionPreview {
  root: string;
  files: Array<{ name: 'AGENTS.md' | 'SOUL.md' | 'CLAUDE.md'; path: string; exists: boolean; current: string | null; proposed: string; block: string }>;
}

export interface ClientSnippet {
  client: string;
  label: string;
  where: string;
  code: string;
  language: string;
  instructions: string;
}

export interface ConnectInfo {
  local: ClientSnippet[];
  remote: ClientSnippet[] | null;
  remoteEnabled: boolean;
  remoteBase: string | null;
  remoteListening: boolean;
  remoteError: string | null;
}

export interface TokenInfo {
  id: string;
  label: string;
  projectId: string | null;
  profileSlug: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AgentSessionRow {
  id: string;
  project_id: string | null;
  profile_slug: string | null;
  client: string | null;
  token_id: string | null;
  via: string;
  started_at: string;
  last_seen_at: string;
  ended_at: string | null;
  calls: number;
  first_call_at?: string | null;
  last_tool?: string | null;
}

/** One agent program and what it did with this brain (src/service/agents.ts). */
export interface AgentInfo {
  key: string;
  /** Sessions open right now. */
  open: number;
  sessions: number;
  /** When each of those sessions began, in seconds since 1970. */
  starts: number[];
  calls: number;
  firstSeen: string | null;
  lastSeen: string | null;
  lastTool: string | null;
  projectIds: string[];
  remote: boolean;
  /** You pulled its plug: it gets no memories and saves none. */
  unplugged: boolean;
}

export interface ServiceStatus {
  running: boolean;
  pid: number;
  version: string;
  startedAt: string;
  uptimeSeconds: number;
  port: number;
  url: string;
  managedBy: string;
  brain: { brainId: string; brainName: string };
  storagePath: string;
  memories: number;
  projects: number;
  openSessions: number;
  remote: { enabled: boolean; host: string; port: number; publicUrl?: string; tlsCert?: string; listening: boolean; error: string | null; base: string | null; lan: string[] };
  autostart: { platform: string; method: string; enabled: boolean; file: string | null; note: string };
  maintenance: { enabled: boolean; intervalHours: number; last: null | { finishedAt: string; decayed: boolean; duplicatesMerged: number; rulesFormed: number; telemetryTrimmed: number; errors: string[] } };
  restartRequired: string[];
  files: { home: string; settings: string; log: string; bin: string };
  host?: string;
  platform: string;
  node: string;
  commands: { start: string; stop: string; status: string };
}

export interface PublicSettings {
  brainId: string;
  brainName: string;
  storagePath: string;
  port: number;
  remote: { enabled: boolean; host: string; port: number; publicUrl?: string; tlsCert?: string; tlsKey?: string };
  embedding: { mode: 'local' | 'remote' | 'off'; model: string; apiUrl?: string; apiKeySet: boolean; apiKeyHint: string | null };
  processing: { provider: 'none' | 'anthropic' | 'openai' | 'openrouter' | 'openai-compatible'; model: string; apiUrl?: string; apiKeySet: boolean; apiKeyHint: string | null };
  maintenance: { enabled: boolean; intervalHours: number; useModel: boolean };
  learning: { readSessionLogs: boolean };
  bridgeAutoStart: boolean;
  importedFrom?: string;
}

/** Relative time ("3 min ago"). */
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** Human uptime ("3 h 12 min"). */
export function uptime(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} days`;
}

/** What the brain noticed by itself (src/service/learning.ts). */
export interface LearnedLesson {
  id: string;
  stage: 'confirmed' | 'quiet';
  text: string;
  /** Null when it holds in every project. */
  project: { id: string | null; name: string } | null;
  times: number;
  sessions: number;
  right: number;
  wrong: number;
  explained: boolean;
  memoryId: string | null;
  lastSeen: string | null;
  evidence: Array<{ at: string; project: string; command: string; error: string }>;
}

export interface LearningStatus {
  enabled: boolean;
  state: 'off' | 'starting' | 'watching';
  progress: { step: string; done: number; of: number } | null;
  error: string | null;
  source: string;
  actionsKept: number;
  sessions: number;
  live: { since: string | null; actions: number; mistakes: number; repeats: number; caught: number; right: number; wrong: number; told: number };
  questions: { asked: number; answered: number };
  lessons: LearnedLesson[];
}
