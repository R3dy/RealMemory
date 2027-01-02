import { z } from "zod";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { MemoryStore } from "../store";
import type { Memory, MemoryType, RelationshipType } from "../types";
import { storeMemory, relateMemories, deweightMemory, archiveMemory, readAnyMemory, reinforceMemory, ruleText, type Witness } from "../lifecycle";
import { runRecallTrace, type TraceEntry } from "../recall-trace";
import type { DbConnection } from "../db/connection";
import { buildReflexCache, matchCall, decideAction, type InhibitionLevel } from "../reflex";
import { beliefs, EXPLANATION, getKnowledge, settleKnowledge } from "../knowledge";
import type { Principal } from "./auth";
import { Delivery, type DeliveryPart } from "./deliveries";
import type { LearningService } from "./learning";
import { getProfile, getProject, listProjects, type AgentProfile, type Project } from "./projects";

/** One MCP session as the service sees it. */
export interface AgentSession {
  id: string;
  /**
   * The bridge process behind this session. It stays the same when the bridge
   * reconnects, so one agent's work never counts as two sessions of evidence.
   */
  run?: string | null;
  via: "local" | "remote";
  principal: Principal;
  projectId: string | null;
  profileSlug: string | null;
  client: string | null;
  /** The folder the agent works in, when the local bridge said so. */
  folder?: string | null;
}

/**
 * A tool the service exposes over MCP. Handlers return the text the agent
 * reads, and note in `given` every memory whose text is in it. `callId` is the
 * id the agent's own tool gave the call, when it sends one.
 */
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: Tool["inputSchema"];
  handler: (args: Record<string, unknown>, session: AgentSession, given?: Delivery, callId?: string | null) => Promise<string>;
}

/**
 * The text every MCP client receives in the initialize response
 * (`instructions`). Clients that show server instructions to the model get
 * the workflow without any project file; the generated AGENTS.md repeats it.
 */
export const SERVER_INSTRUCTIONS = `RealMemory is the long-term memory for this project, shared by every agent that works on it.
Workflow:
1. At the start of each task call get_context with a one-line description of the task. It returns the project, your role, the rules in force and the memories relevant to the task.
2. Call recall before you rely on an assumption about this project (how to build, deploy, test, who decided what).
3. Call check_action before risky or irreversible commands (deploys, deletes, migrations, force pushes).
4. Call report as things happen: kind=discovery (a fact about the project), correction (you or the user fixed a wrong belief; pass supersedes with the id of the old memory, or of every one that says the old thing), decision, preference (how the user wants things done), lesson (what worked or failed), procedure (how to do a recurring task). Call report with kind=checkpoint before you finish or hand off.
Write each report as a self-contained sentence someone else could act on. Never include secrets, tokens or passwords.
In a folder that is not a project here you get only the memories that apply everywhere. If the work belongs to a project in list_projects, call select_project.`;

function zodToInputSchema(schema: z.ZodType): Tool["inputSchema"] {
  const json = z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
  delete json.$schema;
  if (json.type !== "object") return { type: "object", properties: {} };
  return json as Tool["inputSchema"];
}

const memoryTypes = [
  "user_preference",
  "task_pattern",
  "codebase_fact",
  "lesson_learned",
  "session_summary",
  "contextual_note",
] as const;

/** How report kinds map onto memory types. */
export const REPORT_KINDS: Record<string, { type: MemoryType; category: string; confidence: number }> = {
  discovery: { type: "codebase_fact", category: "discovery", confidence: 0.6 },
  decision: { type: "codebase_fact", category: "decision", confidence: 0.75 },
  correction: { type: "lesson_learned", category: "correction", confidence: 0.8 },
  preference: { type: "user_preference", category: "preference", confidence: 0.8 },
  lesson: { type: "lesson_learned", category: "lesson", confidence: 0.65 },
  procedure: { type: "task_pattern", category: "procedure", confidence: 0.65 },
  checkpoint: { type: "session_summary", category: "checkpoint", confidence: 0.55 },
};

/** Lessons that were paid for with a mistake: a correction, or a safety or cost incident. */
const STANDING = new Set(["correction", "safety", "cost"]);
/** Most corrections get_context lists, strongest first. The rest are found by relevance. */
const MAX_CORRECTIONS = 15;
/** Room for the user's preferences, in characters (about 3,000 tokens). A hundred ordinary ones fit. */
const PREFERENCES_ROOM = 12_000;
/** Most learned ways of working get_context lists, strongest first. */
const MAX_PATTERNS = 5;
/** How many memories close to a corrected one the agent is asked about, and how much of each it reads: the old claim can stand far into a text. */
const COPIES_SHOWN = 5;
const COPY_CHARS = 1000;
/** Most rules get_context lists, the ones most sessions showed first. */
const MAX_BELIEFS = 6;
/** Most mistakes the brain noticed that get_context lists. check_action knows them all. */
const MAX_LEARNED = 8;

const getContextSchema = z.object({
  task: z.string().optional().describe("One line: what you are about to work on. Used to pull the relevant memories."),
  limit: z.number().int().min(1).max(20).optional().default(8),
});
const recallSchema = z.object({
  query: z.string().describe("What you want to know, in plain words."),
  limit: z.number().int().min(1).max(20).optional().default(6),
  types: z.array(z.enum(memoryTypes)).optional(),
  scope: z.enum(["project", "global", "all"]).optional().default("all"),
});
const reportSchema = z.object({
  kind: z.enum(["discovery", "decision", "correction", "preference", "lesson", "procedure", "checkpoint"]),
  content: z.string().min(3).describe("A self-contained statement someone else could act on. If it applies beyond this one file, state the general rule first, then the example."),
  tags: z.array(z.string()).optional().default([]),
  ref: z.string().optional().describe("Where it came from: a file path, PR, issue, commit or URL."),
  supersedes: z
    .union([z.string(), z.array(z.string()).max(20)])
    .optional()
    .describe("Id of the memory this corrects or replaces, or a list of ids when several say the old thing. Each is weakened and linked as contradicted."),
  command: z.string().optional().describe("For lessons/corrections about a shell command: the command substring check_action should match."),
  filePath: z.string().optional().describe("For lessons/corrections about a file: the path substring check_action should match."),
  severity: z.enum(["info", "safety", "cost"]).optional().default("info").describe("safety or cost lets check_action block the matching command."),
  scope: z.enum(["project", "global"]).optional().default("project").describe("global only for things true in every project (user preferences)."),
  explains: z
    .object({
      question: z.string().describe("The id from the question, such as q3."),
      oneOff: z.boolean().optional().describe("true when it was a slip or a bug in a throwaway script."),
      command: z.string().optional().describe("The shortest command that goes wrong."),
      has: z.array(z.string()).optional().describe("Text that must also be in it for this to happen, as it was typed."),
      without: z.array(z.string()).optional().describe("Options, text or an earlier command that prevent it."),
      here: z.union([z.boolean(), z.string()]).optional().describe("true if it only happens in this folder, or the folder above that it happens in."),
      fix: z.string().optional().describe("What to do instead, in one sentence."),
      example: z.string().optional().describe("A command that works."),
    })
    .optional()
    .describe("Only to answer a question from RealMemory's brain. content is then the why, in one sentence."),
});
const checkActionSchema = z.object({
  action: z.string().describe("What you are about to do, in plain words."),
  tool: z.string().optional().default("bash").describe("bash, read, edit, write, deploy, ..."),
  command: z.string().optional().describe("The exact shell command, if any."),
  filePath: z.string().optional(),
});
const selectProjectSchema = z.object({
  project: z.string().describe("Project id (prj_...), slug, or name from list_projects."),
  profile: z.string().optional().describe("Agent profile slug. Defaults to the project's first profile."),
});
const searchSchema = z.object({
  types: z.array(z.enum(memoryTypes)).optional(),
  tags: z.array(z.string()).optional(),
  category: z.string().optional(),
  scope: z.enum(["project", "global", "all"]).optional().default("all"),
  sortBy: z.enum(["weight", "created", "updated", "confidence"]).optional().default("weight"),
  limit: z.number().int().min(1).max(50).optional().default(20),
  offset: z.number().int().min(0).optional().default(0),
});
const idSchema = z.object({ id: z.string() });
const relateSchema = z.object({
  sourceId: z.string(),
  targetId: z.string(),
  type: z.enum(["reinforces", "contradicts", "extends", "exception_to", "derived_from"]),
  reason: z.string().optional(),
});
const reinforceSchema = z.object({ id: z.string(), reason: z.string().optional() });
const archiveSchema = z.object({ id: z.string(), reason: z.string().describe("Why it should stop surfacing.") });

function short(m: Pick<Memory, "id" | "type" | "content" | "weight" | "scope">, extra = "", max = 500): string {
  const text = m.content.length > max ? `${m.content.slice(0, max - 3)}...` : m.content;
  return `- [${m.id}] (${m.type}${m.scope === "global" ? ", global" : ""}${extra}) ${text.replace(/\s+/g, " ")}`;
}

/**
 * Which of `ids` an active memory contradicts, mapped to that newer memory's
 * id. A superseded memory stays readable as history but is never presented as
 * current.
 */
function supersededBy(db: DbConnection, ids: string[]): Map<string, string> {
  if (!ids.length) return new Map();
  const rows = db
    .prepare(
      `SELECT r.target_id AS old, r.source_id AS new FROM relationships r
       JOIN memories m ON m.id = r.source_id AND m.status = 'active'
       WHERE r.type = 'contradicts' AND r.target_id IN (${ids.map(() => "?").join(", ")})
       ORDER BY r.created_at ASC`,
    )
    .all(...ids) as Array<{ old: string; new: string }>;
  return new Map(rows.map((x) => [x.old, x.new]));
}

/** Which of `ids` say something the brain believes, mapped to what it is called: "knowledge K-019", or "rule K-008" for one from before. */
function ruleCodes(db: DbConnection, ids: string[]): Map<string, string> {
  if (!ids.length) return new Map();
  const rows = db.prepare(`SELECT memory_id, code, kind FROM knowledge WHERE status = 'active' AND memory_id IN (${ids.map(() => "?").join(", ")})`).all(...ids) as Array<{ memory_id: string; code: string; kind: string }>;
  return new Map(rows.map((x) => [x.memory_id, `${x.kind === EXPLANATION ? "knowledge" : "rule"} ${x.code}`]));
}

/** Current memories first (order kept), superseded ones last and labelled. */
function recalled(db: DbConnection, entries: TraceEntry[], showScore = false): string[] {
  const old = supersededBy(db, entries.map((e) => e.id));
  const rules = ruleCodes(db, entries.map((e) => e.id));
  return [...entries.filter((e) => !old.has(e.id)), ...entries.filter((e) => old.has(e.id))].map((e) =>
    short(
      { id: e.id, type: e.type as MemoryType, content: e.content, weight: e.weight, scope: e.scope as "project" },
      `${rules.has(e.id) ? `, ${rules.get(e.id)}` : ""}${showScore && e.score !== undefined ? `, score ${e.score}` : ""}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}`,
    ),
  );
}

/** Memories that links brought in, superseded ones labelled. */
function linked(db: DbConnection, entries: TraceEntry[]): string[] {
  const old = supersededBy(db, entries.map((e) => e.id));
  return entries.map((e) => `  - linked (${e.relationship ?? "related"}${old.has(e.id) ? `, OUTDATED: replaced by ${old.get(e.id)}` : ""}): [${e.id}] ${e.content.replace(/\s+/g, " ").slice(0, 300)}`);
}

function profileBlock(profile: AgentProfile | null): string[] {
  if (!profile) return ["No agent profile is set for this project. Work as a careful general-purpose engineer."];
  const lines = [`Profile: ${profile.name} (\`${profile.slug}\`)`];
  if (profile.role) lines.push(`Role: ${profile.role}`);
  if (profile.principles.length) lines.push("Principles:", ...profile.principles.map((p) => `- ${p}`));
  if (profile.preferences.length) lines.push("Working preferences:", ...profile.preferences.map((p) => `- ${p}`));
  return lines;
}

/** What a session outside a project is told with every answer. */
const outside = (s: AgentSession) =>
  `${s.folder ? "This folder is not a project in RealMemory yet" : "No project is selected"}, so you get only what applies everywhere. To give a folder its own memory, the user can add it in the RealMemory app (Projects > Add a project). If the work belongs to a project in list_projects, call select_project.`;

/**
 * Build the MCP tool set for a service session. Every tool is scoped to the
 * session's project (plus global memories). Outside a project, reading gives
 * the global memories and saving is refused. A token limited to one project
 * can never select another.
 */
export function createAgentTools(root: MemoryStore, opts: { inhibition?: () => InhibitionLevel; learning?: LearningService } = {}): AgentTool[] {
  const db = () => root.connection();

  const requireProject = (s: AgentSession): { project: Project; store: MemoryStore; profile: AgentProfile | null } => {
    if (!s.projectId) {
      throw new Error("Saving needs a project, and none is selected. Ask the user to add this folder in the RealMemory app (Projects > Add a project). If the work belongs to a project in list_projects, call select_project.");
    }
    const project = getProject(db(), s.projectId);
    if (!project) throw new Error(`Project ${s.projectId} is not known to this brain. Call list_projects.`);
    return { project, store: root.forProject(project.id), profile: getProfile(db(), project.id, s.profileSlug) };
  };

  /** What a session may read. Outside a project (null) that is only what applies everywhere. */
  const reading = (s: AgentSession): { project: Project | null; store: MemoryStore; profile: AgentProfile | null } => {
    const limited = s.principal.kind === "token" && s.principal.projectId !== null;
    return s.projectId || limited ? requireProject(s) : { project: null, store: root.forNoProject(), profile: null };
  };

  /** A memory this session may see. A rule can be named by its code (K-002) as well as by its memory's id. */
  const visible = (s: AgentSession, ref: string): Memory => {
    const id = (/^K-\d+$/i.test(ref) && getKnowledge(db(), ref.toUpperCase())?.memoryId) || ref;
    const m = readAnyMemory(root, id);
    const row = db().prepare("SELECT project_id FROM memories WHERE id = ?").get(id) as { project_id: string | null } | undefined;
    const mayRead = s.projectId ? row?.project_id === null || row?.project_id === s.projectId : m?.scope === "global";
    if (!m || !mayRead) throw new Error(`Memory ${id} not found ${s.projectId ? "in this project" : "among the memories that apply everywhere"}.`);
    return m;
  };

  /** Whose word a report or a confirmation is: the session, the call, and the conversation if its log shows that already. */
  const witnessOf = async (s: AgentSession, callId: string | null | undefined): Promise<Witness> => {
    const conversation = callId ? await opts.learning?.conversationOf(s) : null;
    return { session: s.run ?? s.id, ...(callId ? { call: callId } : {}), ...(conversation ? { conversation } : {}) };
  };

  const actor = (s: AgentSession) => `agent:${s.profileSlug ?? "agent"}${s.client ? `@${s.client}` : ""}`;

  /**
   * What an agent just reported can make the brain believe a rule or doubt one.
   * It never fails the tool call: the report itself is already stored. While the
   * conversation behind it is still to be found, it waits: the agent may have
   * said the same before, over another connection.
   */
  const settled = async (s: AgentSession, by?: Witness): Promise<string[]> => {
    try {
      if (by?.call && !by.conversation && opts.learning?.places(s)) return [];
      const { believed } = await settleKnowledge(root);
      return believed.length ? [`Enough separate sessions are now behind ${believed.join(", ")}, so agents get it as knowledge.`] : [];
    } catch {
      return [];
    }
  };

  return [
    {
      name: "get_context",
      description:
        "Start here. Returns this project's summary, your role and working preferences, the rules in force, recent decisions and checkpoints, and the memories relevant to your task.",
      inputSchema: zodToInputSchema(getContextSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = getContextSchema.parse(args);
        const { project, store, profile } = reading(s);
        const out: string[] = project ? [`# ${project.name} (\`${project.id}\`)`] : ["# No project", outside(s)];
        if (project?.purpose) out.push(project.purpose);
        if (project) out.push("", "## You", ...profileBlock(profile));

        const listed = new Set<string>();
        const list = (part: DeliveryPart, m: Memory, extra = "", max?: number) => {
          listed.add(m.id);
          given.show(part, [m.id]);
          out.push(short(m, extra, max));
        };
        const withoutOutdated = (ms: Memory[]) => {
          const old = supersededBy(db(), ms.map((m) => m.id));
          return ms.filter((m) => !old.has(m.id));
        };

        const asked = store.askedFor();

        // What earlier agents got wrong comes first and does not depend on
        // looking similar to the task: "never return a bare array" matters to
        // a task that never mentions arrays.
        const lessons = await store.search({ types: ["lesson_learned"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: 200 });
        const corrections = withoutOutdated(lessons.memories.filter((m) => STANDING.has(m.category ?? "") && !asked.has(m.id))).slice(0, MAX_CORRECTIONS);
        if (corrections.length) {
          out.push("", "## Corrections in force", "Earlier work was rejected or had to be fixed because of these. They apply to new work too, also where the code at hand does not show them yet. The user's own instructions win if they conflict.");
          for (const m of corrections) list("corrections", m);
        }

        const everywhere = db().prepare("SELECT 1 FROM memories WHERE id = ? AND scope = 'global'");
        const rules = beliefs(db(), project?.id ?? null).filter((k) => project || everywhere.get(k.memoryId)).slice(0, MAX_BELIEFS);
        // Everything the user asked for, whole, however new or rarely matched it
        // is: a preference an agent never sees is one the user has to repeat.
        const reachable = (project
          ? db().prepare("SELECT id FROM memories WHERE status = 'active' AND (project_id IS NULL OR project_id = ?)").all(project.id)
          : db().prepare("SELECT id FROM memories WHERE status = 'active' AND scope = 'global'").all()) as Array<{ id: string }>;
        const wishes = await Promise.all(reachable.filter((r) => asked.has(r.id)).map(async (r) => (await store.get(r.id, false)).memory));
        const prefs = withoutOutdated(wishes).sort((a, b) => b.weight - a.weight);
        if (prefs.length) {
          out.push("", "## What the user asked for", "In force until the user changes it. Before you ask the user something, see whether this or the project's purpose already answers it.");
          let room = PREFERENCES_ROOM;
          let left = 0;
          for (const m of prefs) {
            if (m.content.length > room) left++;
            else {
              room -= m.content.length;
              list("preferences", m, "", PREFERENCES_ROOM);
            }
          }
          if (left) out.push(`- ${left} more did not fit here. Read them with search, types ["user_preference"].`);
        }

        // A rule is a task_pattern memory too, so leave those out here or each is printed twice.
        const found = (await store.search({ types: ["task_pattern"], scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_PATTERNS + 50 })).memories;
        const isRule = ruleCodes(db(), found.map((m) => m.id));
        const patterns = withoutOutdated(found.filter((m) => !isRule.has(m.id))).slice(0, MAX_PATTERNS);
        const say = (k: (typeof rules)[number], what: string) => {
          listed.add(k.memoryId!);
          given.show("rules", [k.memoryId!]);
          const seen = k.standing.sessions >= k.standing.needed ? `from ${k.standing.sessions} sessions` : "confirmed by the user";
          out.push(short({ id: k.memoryId!, type: "task_pattern", content: ruleText(k), weight: 1, scope: k.projectId ? "project" : "global" }, `, ${what} ${k.code}, ${seen}`, 900));
        };
        const known = rules.filter((k) => k.kind === EXPLANATION);
        if (known.length) {
          out.push("", "## Knowledge", "Worked out by putting several sessions together: why things go the way they do here. If you find that one no longer holds, report a correction that supersedes it.");
          for (const k of known) say(k, "knowledge");
        }
        const older = rules.filter((k) => k.kind !== EXPLANATION);
        if (older.length || patterns.length) {
          out.push("", "## Rules and ways of working");
          for (const k of older) say(k, "rule");
          for (const m of patterns) list("ways", m);
        }
        const learned = withoutOutdated((await store.search({ category: "learned", scope: "all", sortBy: "weight", sortOrder: "desc", limit: MAX_LEARNED })).memories);
        if (learned.length) {
          out.push("", "## Mistakes earlier sessions kept making", "The brain noticed these by itself. check_action knows more of them.");
          for (const m of learned) out.push(short(m, "", 320));
          given.show("mistakes", learned.map((m) => m.id));
        }
        // Shown in every session of an active project, so they are in use.
        store.markUsed([...listed]);

        const recent = await store.search({ types: ["session_summary", "codebase_fact"], scope: "project", sortBy: "created", sortOrder: "desc", limit: 12 });
        const notable = withoutOutdated(recent.memories).filter((m) => m.type === "session_summary" || m.category === "decision" || m.category === "correction").slice(0, 5);
        if (notable.length) {
          out.push("", "## Recent decisions and checkpoints");
          for (const m of notable) list("recent", m, `, ${m.createdAt.slice(0, 10)}`);
        }

        if (p.task && p.task.trim()) {
          const trace = await runRecallTrace(store, { query: p.task, scope: "all", limit: p.limit + listed.size, origin: actor(s) });
          // Everything above is already on the page; spend these lines on the rest.
          const fresh = trace.selected.filter((e) => !listed.has(e.id)).slice(0, p.limit);
          const near = trace.related.filter((x) => !listed.has(x.id)).slice(0, 4);
          given.traceId = trace.id;
          given.show("relevant", fresh.map((e) => e.id));
          given.show("linked", near.map((e) => e.id));
          out.push("", `## Relevant to: ${p.task.trim()}`);
          if (fresh.length === 0) out.push(listed.size ? "Nothing beyond the memories above." : "Nothing stored matches this task yet.");
          out.push(...recalled(db(), fresh));
          out.push(...linked(db(), near));
        } else {
          const top = await store.search({ scope: project ? "project" : "all", sortBy: "weight", sortOrder: "desc", limit: p.limit });
          if (top.memories.length) {
            out.push("", project ? "## Most important project memories" : "## Most important memories");
            const rest = withoutOutdated(top.memories).filter((x) => !listed.has(x.id));
            for (const m of rest) out.push(short(m));
            given.show("important", rest.map((m) => m.id));
          }
        }
        if (project) {
          const total = (db().prepare("SELECT COUNT(*) AS c FROM memories WHERE status = 'active' AND project_id = ?").get(project.id) as { c: number }).c;
          out.push("", `${total} active memories in this project. Use recall for anything specific, and report what you learn.`);
        } else out.push("", `${reachable.length} active memories apply everywhere. Use recall for anything specific.`);
        return out.join("\n");
      },
    },
    {
      name: "recall",
      description: "Search this project's memory (and global memories) for anything relevant to a question. Semantic plus keyword, follows links between memories.",
      inputSchema: zodToInputSchema(recallSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = recallSchema.parse(args);
        const { project, store } = reading(s);
        const trace = await runRecallTrace(store, { query: p.query, scope: p.scope, limit: p.limit, types: p.types as MemoryType[] | undefined, origin: actor(s) });
        given.traceId = trace.id;
        if (!trace.selected.length) return `No memories match "${p.query}". ${project ? "If you find the answer, report it." : outside(s)}`;
        const near = trace.related.slice(0, 5);
        given.show("relevant", trace.selected.map((e) => e.id));
        given.show("linked", near.map((e) => e.id));
        const out = recalled(db(), trace.selected, true);
        out.push(...linked(db(), near));
        if (!project) out.push("", outside(s));
        return out.join("\n");
      },
    },
    {
      name: "report",
      description:
        "Record what you learned so future agents know it: discovery, decision, correction (pass supersedes), preference, lesson, procedure, or checkpoint (a short summary of where the work stands before you stop). Duplicates reinforce the existing memory.",
      inputSchema: zodToInputSchema(reportSchema),
      handler: async (args, s, given = new Delivery(), callId) => {
        const p = reportSchema.parse(args);
        // An answer goes to what the brain learned from session logs, not to a project.
        if (p.explains) {
          const { question, ...explanation } = p.explains;
          return opts.learning ? opts.learning.answer(s, question, { ...explanation, why: p.content }) : "Learning from sessions is off, so there is no open question.";
        }
        const { project, store } = requireProject(s);
        const kind = REPORT_KINDS[p.kind];
        const category = p.severity !== "info" && kind.type === "lesson_learned" ? p.severity : kind.category;
        const metadata: Record<string, unknown> = { reportKind: p.kind, reportedBy: s.profileSlug, client: s.client, via: s.via };
        if (p.command) metadata.command = p.command;
        if (p.filePath) metadata.filePath = p.filePath;
        // Some agents send a list as text. All are looked up first: with a wrong id nothing is saved.
        const ids = [p.supersedes ?? []].flat().flatMap((x) => x.match(/[\w-]+/g) ?? []);
        const superseded = [...new Map(ids.map((id) => visible(s, id)).map((m) => [m.id, m])).values()];
        const refType = p.ref ? (/^https?:/.test(p.ref) ? "url" : /^#?\d+$/.test(p.ref) ? "pr" : /^[0-9a-f]{7,40}$/.test(p.ref) ? "commit" : "file") : undefined;
        const by = await witnessOf(s, callId);
        const before = new Set((db().prepare("SELECT id FROM memories").all() as Array<{ id: string }>).map((x) => x.id));
        const m = await storeMemory(
          store,
          {
            content: p.content.trim().slice(0, 4000),
            type: kind.type,
            scope: p.scope,
            category,
            tags: [...new Set([...p.tags.map(String), `report:${p.kind}`])].slice(0, 20),
            confidence: kind.confidence,
            source: { project: project.id, ...by, ...(p.ref ? { ref: p.ref, refType } : {}) },
            metadata,
          },
          `report:${p.kind}`,
          actor(s),
        );
        const lines = [`${before.has(m.id) ? "Already known, so reinforced instead of adding" : "Recorded"} ${p.kind} as [${m.id}] (${m.type}) in ${project.name}.`];
        const old = superseded.filter((x) => x.id !== m.id);
        const askedBefore = db().prepare("SELECT 1 FROM relationships WHERE source_id = ? AND type = 'contradicts'").get(m.id) !== undefined;
        for (const x of old) {
          if (x.status !== "active") {
            lines.push(`The superseded memory [${x.id}] was already out of use.`);
            continue;
          }
          // Weaken it first: correcting a rule takes its memory out of use.
          await deweightMemory(store, x.id, `superseded by ${m.id}`, actor(s));
          try {
            await relateMemories(store, m.id, x.id, "contradicts", `correction by ${actor(s)}`, actor(s));
          } catch {
            // already linked
          }
          lines.push(`Weakened the superseded memory [${x.id}] and linked it as contradicted.`);
        }
        if (old.length < superseded.length) {
          lines.push(
            old.length
              ? `[${m.id}] itself was left as it is: the new text states the same thing.`
              : "Nothing was corrected: the new text states the same thing as the memory it should replace. Report again and say what is different.",
          );
        }
        lines.push(...(await settled(s, by)));
        // The old claim may stand in more memories. Ask once: the answer to this question is a correction too.
        const near = old.length && !askedBefore ? store.nearest(old.map((x) => x.id), COPIES_SHOWN, [m.id]) : [];
        if (near.length) {
          given.show("nearest", near.map((x) => x.id));
          const rules = ruleCodes(db(), near.map((x) => x.id));
          lines.push(
            "",
            "Does any of these still say the old thing? Correct it too.",
            ...near.map((x) => short(x, rules.has(x.id) ? `, ${rules.get(x.id)}` : "", COPY_CHARS)),
            "If so, call report again with the same content and its id in supersedes; several ids are fine. If one is only partly wrong, correct it on its own and repeat what is still true in it. Leave the rest as they are.",
          );
        }
        if (p.command || p.filePath) lines.push("check_action will now surface this when a matching action comes up.");
        return lines.join("\n");
      },
    },
    {
      name: "check_action",
      description:
        "Before a risky or irreversible action, ask whether stored lessons, corrections or preferences say anything about it. Returns allow, warn or block with the memories behind it.",
      inputSchema: zodToInputSchema(checkActionSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = checkActionSchema.parse(args);
        const { project, store } = reading(s);
        const cache = await buildReflexCache(store);
        const oldRules = supersededBy(db(), cache.rules.map((x) => x.memoryId));
        cache.rules = cache.rules.filter((x) => !oldRules.has(x.memoryId));
        const callArgs: Record<string, unknown> = {};
        if (p.command) callArgs.command = p.command;
        if (p.filePath) callArgs.filePath = p.filePath;
        const tool = p.tool === "edit" || p.tool === "write" ? "read" : p.tool;
        const rule = matchCall(cache, { tool, args: callArgs });
        const decision = decideAction(rule, opts.inhibition?.() ?? "block");
        const out: string[] = [];
        if (rule && decision !== "none") {
          out.push(`${decision === "block" ? "BLOCK" : "WARN"}: [${rule.memoryId}] ${rule.note}`);
          given.show("warned", [rule.memoryId]);
          if (decision === "block") out.push("Do not run this as written. Tell the user what memory blocked it; they can override.");
        }
        const noticed = (await opts.learning?.check(s, { tool: p.tool, command: p.command, filePath: p.filePath })) ?? [];
        for (const w of noticed) out.push(`WARN, learned from earlier failures: ${w.text}`);
        given.show("warned", noticed.flatMap((w) => w.memoryId ?? []));
        const query = [p.action, p.command, p.filePath].filter(Boolean).join(" ");
        // What the brain learned was matched above, exactly. The rest is a hint, so few and by fit:
        // ranked by weight, the notes shown most would be shown for everything.
        const related = await store.recall({ query, scope: "all", limit: 2, types: ["lesson_learned", "user_preference", "task_pattern"], withoutCategory: "learned", rankBy: "relevance", traverse: false });
        const oldRelated = supersededBy(db(), related.map((x) => x.memory.id));
        const extra = related.filter((r) => r.memory.id !== rule?.memoryId && !oldRelated.has(r.memory.id));
        if (extra.length) {
          out.push(rule || noticed.length ? "Also consider:" : "No hard rule matched. Related lessons and preferences:");
          for (const r of extra) out.push(short(r.memory));
          given.show("considered", extra.map((r) => r.memory.id));
        }
        if (!out.length) return `ALLOW: nothing stored about this action. ${project ? "If it teaches you something, report it." : outside(s)}`;
        if ((!rule || decision === "none") && !noticed.length) out.unshift("ALLOW (with notes):");
        if (!project) out.push("", outside(s));
        return out.join("\n");
      },
    },
    {
      name: "list_projects",
      description: "List the projects in this brain with their agent profiles. Use with select_project when no project is selected.",
      inputSchema: zodToInputSchema(z.object({})),
      handler: async (_args, s) => {
        const limit = s.principal.kind === "token" ? s.principal.projectId : null;
        const rows = listProjects(db()).filter((p) => !limit || p.id === limit);
        if (!rows.length) return "No projects yet. The user can add one in the RealMemory app (Projects > Add a project).";
        return rows
          .map((p) => `- ${p.name} \`${p.id}\` (${p.kind}, ${p.memories} memories)${p.id === s.projectId ? " <- selected" : ""}\n  profiles: ${p.profiles.map((f) => f.slug).join(", ") || "none"}${p.purpose ? `\n  ${p.purpose.slice(0, 200)}` : ""}`)
          .join("\n");
      },
    },
    {
      name: "select_project",
      description: "Bind this connection to a project and agent profile (needed when the connection URL did not name one).",
      inputSchema: zodToInputSchema(selectProjectSchema),
      handler: async (args, s) => {
        const p = selectProjectSchema.parse(args);
        let project = getProject(db(), p.project);
        if (!project) project = listProjects(db()).find((x) => x.name.toLowerCase() === p.project.toLowerCase()) ?? null;
        if (!project) throw new Error(`No project matches "${p.project}". Call list_projects.`);
        if (s.principal.kind === "token" && s.principal.projectId && s.principal.projectId !== project.id) {
          throw new Error("This connection token is limited to another project.");
        }
        const profile = getProfile(db(), project.id, p.profile ?? null);
        if (p.profile && !profile) throw new Error(`Project ${project.name} has no profile "${p.profile}".`);
        s.projectId = project.id;
        s.profileSlug = profile?.slug ?? null;
        return `Selected ${project.name} (\`${project.id}\`)${profile ? ` as ${profile.name} (\`${profile.slug}\`)` : ""}. Call get_context next.`;
      },
    },
    {
      name: "search",
      description: "Filtered listing of memories (by type, tags, category, date order) when you need a deterministic list rather than relevance.",
      inputSchema: zodToInputSchema(searchSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = searchSchema.parse(args);
        const { store } = reading(s);
        const r = await store.search({ ...p, types: p.types as MemoryType[] | undefined, sortOrder: "desc" });
        if (!r.memories.length) return "No memories match.";
        given.show("listed", r.memories.map((m) => m.id));
        return [`${r.total} match; showing ${r.memories.length} from ${r.offset}.`, ...r.memories.map((m) => short(m, `, w ${m.weight.toFixed(2)}`))].join("\n");
      },
    },
    {
      name: "get_memory",
      description: "Read one memory in full by id, with its links.",
      inputSchema: zodToInputSchema(idSchema),
      handler: async (args, s, given = new Delivery()) => {
        const p = idSchema.parse(args);
        reading(s);
        const full = await root.get(visible(s, p.id).id, true);
        given.show("opened", [full.memory.id]);
        // Hundreds of numbers nobody can read would fill the agent's context.
        return JSON.stringify(full, (key, value: unknown) => (key === "embedding" ? undefined : value), 2);
      },
    },
    {
      name: "relate",
      description: "Link two memories: reinforces, contradicts, extends, exception_to, derived_from.",
      inputSchema: zodToInputSchema(relateSchema),
      handler: async (args, s) => {
        const p = relateSchema.parse(args);
        const { store } = requireProject(s);
        const source = visible(s, p.sourceId).id;
        const target = visible(s, p.targetId).id;
        await relateMemories(store, source, target, p.type as RelationshipType, p.reason ?? `linked by ${actor(s)}`, actor(s));
        return [`Linked [${source}] ${p.type} [${target}].`, ...(await settled(s))].join("\n");
      },
    },
    {
      name: "reinforce",
      description: "Confirm a memory proved right again (raises its weight). Use instead of reporting the same thing twice.",
      inputSchema: zodToInputSchema(reinforceSchema),
      handler: async (args, s, _given, callId) => {
        const p = reinforceSchema.parse(args);
        const { store } = requireProject(s);
        const by = await witnessOf(s, callId);
        const m = await reinforceMemory(store, visible(s, p.id).id, p.reason ?? `confirmed by ${actor(s)}`, actor(s), by);
        return [`Reinforced [${m.id}]; weight is now ${m.weight.toFixed(2)}.`, ...(await settled(s, by))].join("\n");
      },
    },
    {
      name: "archive",
      description: "Stop a memory from surfacing because it is wrong or obsolete (reversible in the app). Prefer report kind=correction with supersedes when there is a replacement.",
      inputSchema: zodToInputSchema(archiveSchema),
      handler: async (args, s) => {
        const p = archiveSchema.parse(args);
        const { store } = requireProject(s);
        const { id } = visible(s, p.id);
        archiveMemory(store, id, p.reason, actor(s));
        return [`Archived [${id}]. It can be restored in the RealMemory app.`, ...(await settled(s))].join("\n");
      },
    },
  ];
}
