# AGENTS.md

Guide for AI coding agents working on RealMemory. The README is for people;
this file is for you. Trust the code over this file when they disagree, and
fix this file when you notice.

## What this is

RealMemory is long-term memory for AI coding agents: a local SQLite store with
weighting, typed links and hybrid recall, run as a background **service**
(`realmemory serve`) that owns the brain, its settings and its lifecycle. The
service serves the web app, MCP over Streamable HTTP for agents, and an
optional authenticated remote listener. The older OpenCode plugin (hooks) and
plain stdio MCP server still work against the same database. Brand: an
open-source tool from RealHax. Spell it "RealHax".

## Commands

```bash
npm install
npm test             # vitest run (tests/)
npm run typecheck    # tsc --noEmit
npm run lint         # eslint .
npx tsup             # build dist/ from src/
cd ui && npx vite build   # build the UI into src/browser/static/ui/
```

Run one file while iterating: `npx vitest run tests/studio.test.ts`.

Known pre-existing problems on `main`: `tests/plugin.test.ts` "hooks do not
throw on errors" fails; typecheck and lint report errors in some older test
files. `tests/browser-side-channel.test.ts` fails if anything else holds port
9333, so stop your own dev servers before a full run.

## Build output is committed

Git installs get no build step, so both of these are checked in:

- `src/browser/static/ui/`: the built UI. After any change under `ui/`, run
  `cd ui && npx vite build`.
- `dist/`: the built library, CLI and a copy of the static UI. After any change
  under `src/` (or after rebuilding the UI), run `npx tsup` at the root.

Commit the rebuilt output with the source change.

## Layout

| Path | What |
|---|---|
| `src/store.ts` | `MemoryStore`: store, get, recall (keyword FTS5 or semantic), relate, update, forget, decay |
| `src/db/schema.ts` | SQLite schema and migrations (`CURRENT_SCHEMA_VERSION`) |
| `src/weighting.ts`, `src/recall.ts` | weight formula, recall ranking |
| `src/plugin.ts`, `src/plugin-entry.ts` | OpenCode plugin and hooks |
| `src/bin.ts` | CLI entry. Subcommands (`start`, `mcp`, ...) go to `src/service/cli.ts`; the old flags (`--ui`, `--doctor`, `--reset-self`, none) keep their behavior |
| `src/mcp-server.ts` | the older stdio MCP server (12 tools, one store per process) |
| `src/service/daemon.ts` | the service: listeners, service API (`/api/service/*`, `/api/command/service-*`), maintenance timer, shutdown |
| `src/service/mcp-http.ts`, `agent-tools.ts` | MCP over HTTP, session binding and auth, and the agent tools |
| `src/service/deliveries.ts` | which memories each answer showed to which session (`deliveries` table). A tool that prints a memory must note it with `given.show(part, ids)` |
| `src/service/bridge.ts` | `realmemory mcp`: stdio relay to the service (auto-start, project detection, reconnect) |
| `src/service/projects.ts`, `auth.ts` | stable project ids and aliases, profiles, local and connection tokens |
| `src/service/learning.ts`, `session-logs.ts`, `journal.ts` | the brain at work: follows session logs, keeps what it lived through, saves lessons as memories, asks agents |
| `src/service/agents.ts` | which agent programs connected, what they did, and which ones the user unplugged |
| `src/service/onboarding.ts` | folder scan, ingestion jobs, AGENTS.md/SOUL.md/CLAUDE.md generation |
| `src/service/settings.ts`, `paths.ts`, `control.ts`, `autostart.ts`, `client-config.ts`, `maintenance.ts` | settings, start/stop/status, login autostart per OS, client snippets, background maintenance |
| `src/reflex.ts`, `predict.ts`, `working-memory.ts`, `consolidate.ts`, `self.ts`, `traits.ts`, `brain-events.ts` | the "synthetic brain" layers (see `docs/architecture/`) |
| `src/lifecycle.ts` | audited reinforce, deweight, archive, restore, purge (with reach) |
| `src/lexical.ts` | whether a text says anything new; duplicate detection must pass it, so a corrected value is never merged into the wrong one |
| `src/learning/` | the learning core: turns finished agent actions into lessons nobody reported. `learner.ts` (`advise`, `observe`, `lessons`) is the entry; `readers/` are the thin senses for session logs; it does no input or output and knows no agent |
| `bench/replay/` | replays private session logs through the learning core; `README.md` holds the pass mark, `referee.mjs` the scoring (shares no code with the core) |
| `bench/learning/` | the learning experiment: real agents, controls, protocol and results |
| `src/recall-trace.ts` | saved recall traces |
| `src/activity.ts` | what agents and people did, from traces, the audit log and sessions |
| `src/knowledge.ts` | Knowledge: one true statement that explains several different things that happened, and whether the evidence makes it a hunch, a belief or a doubt (`weigh`, `settleKnowledge`). Repetition is never knowledge, however often: a mistake that repeats is a lesson (`src/learning/`, the Learning page) and only material for it. `workOut` asks the processing model, needs the cause quoted from a memory, and decides by two of three, both for finding it and for not refuting it, because one answer of a model is a coin toss; without a model nothing is worked out. Knowledge in doubt because of a correction is looked at once more together with that correction (`secondLooks`), and is reworded or retired; with fewer than two uncorrected memories left it goes without a question (`endCorrected`). `kind: explanation` marks it, anything else is an old when/then rule that gets one more look. Lessons keep their sessions in `metadata.seenIn`. Support is counted in conversations (`sessionsBehind`): `source.conversation` and the same field on a `reinforce` event, filled in from the session logs by `LearningService.placeEvidence` (by call id, older ones by time). Without a log it is the connection |
| `src/evaluation.ts` | Learning Lab paired evaluation on a snapshot |
| `src/browser/server.ts` | localhost HTTP server, static files, read API |
| `src/browser/local-api.ts` | studio read endpoints and the guarded command path |
| `ui/` | Vite + React 19 + Tailwind UI. `ui/src/studio/` is Brain Studio, Knowledge (the map in `KnowledgeMap.tsx`, placed by the pure `ui/src/lib/knowledge-layout.ts`), Lab and the service pages (`Onboard`, `Projects`, `Connect`, `Settings`); `ui/src/pages/` are Memories, Map, Activity (`Brain.tsx`) and Memory health |
| `ui/src/components/brain/` | the brain on the Overview, and only there. Every light is a stored memory; `lib/brain-places.ts` decides where it sits. It is drawn as threads along the folds (`lib/brain-anatomy.ts` reads them from `brain.bin`), and a recall runs along those threads and turns them red. Calm on purpose: nothing blinks in a loop, only a real recall lights up |
| `ui/src/components/stage/` | the 3D picture at the top of every other page, a different one each (`pieces/`: bank = Memories, nerve = Learning, helix = Knowledge, maze = Evaluations, beams = Activity, planets and world = Projects, plug = Agents, board = Settings, hourglass = Memory health). `stage.ts` is the one shared WebGL canvas, `PageHero` puts a piece on a page, `kit.ts` and `glsl.ts` have the shared parts. A piece must explain the page and be the way to use it: it shows the page's own data and state (the plug is out when the agent is unplugged) and is operated through `spots()` (tap, hover, names; a tag with `checked` is a switch, `is-centre` sits on its spot). Decoration alone is not enough, and every action also needs a normal control. `plate.css` is the one material for panels; put sections on it with `<Section plate>`. It must work with reduced motion, free what it builds, and needs a still picture in `ui/public/studio/still/<piece>.webp` for devices without WebGL |
| `ui/src/components/viz/` | the graphs (gauges, curves, spikes, heartbeat, nerve cells). They build up once and then rest. `motion.ts` has the shared timing and `useCanvas`; draw through it, because it resets the canvas every frame (some WebKit builds need that) |
| `ui/src/pages/Home.tsx`, `ui/src/components/tissue/` | the Map: plain Canvas 2D, laid out by the pure `lib/tissue-layout.ts` |
| `ui/src/studio/BrainStudio.tsx` | the Overview. `lib/memory-timeline.ts` counts its timeline |
| `scripts/brain-asset/` | rebuilds `ui/public/studio/brain.bin`: `build.py` takes the surface from the MNI template, `threads.py` grows the folds and lays the threads, the ways a recall runs and the places for lights. `brain-notice.txt` must ship beside it. `brain-threads.webp` is the same brain as a still, without lights, for devices without WebGL |
| `skills/` | OpenCode skills shipped with the plugin |
| `tests/` | vitest suite |

## Rules

1. **Three runtime dependencies** (`@huggingface/transformers`,
   `@modelcontextprotocol/sdk`, `better-sqlite3`, plus `zod`). Enforced by
   `tests/deps-cap.test.ts`. UI libraries are devDependencies compiled into
   static assets.
2. **The UI server binds to 127.0.0.1 only.** Requests whose `Host` is not
   loopback or listed in `allowedHosts` get no page (DNS-rebinding guard).
   `allowedHosts` is read from the global config only, never from a project.
3. **Reads never change data.** `GET /api/*` is read-only. Never mutate on GET
   and never add permissive CORS to anything that writes.
4. **Writes go through `POST /api/command/<name>` only**, which checks an
   allowed `Host`, an `Origin` on that same host and port, a JSON body (64 KB max) and the
   per-process token injected into the studio page. Keep every new command
   behind `commandGuard` in `local-api.ts`.
5. **Every lifecycle change is recorded** in `memory_events` with a reason.
   Purge must show its reach first, run in one transaction, redact the text
   from traces and knowledge, and must not claim to erase backups.
6. **No fake data on a live store.** Demo fixtures (`ui/src/studio/demo.ts`,
   `fixtures/`) only show in demo mode, labelled DEMO WORKSPACE. Nothing on
   screen may be driven by `Math.random` (`tests/ui-panels.test.ts`). The
   timeline comes from recorded dates. Empty states say so ("No evaluation
   yet").
7. **Evaluations run on a snapshot.** `VACUUM INTO` a temp file, hash it, and
   never let a run change the live store. Task sets load only from
   `~/.config/realmemory/evals/`.
8. **Migrations** are added to `src/db/schema.ts` as the next version, run
   automatically on start, and must be safe on existing databases. Update the
   expected versions in `tests/store-metrics.test.ts`.
9. **Fonts and art are bundled** (`ui/public/fonts`, `ui/public/brand`,
   `ui/public/studio`). No CDN or Google Fonts. The server only serves
   whitelisted prefixes (`/assets/`, `/fonts/`, `/brand/`, `/studio/`); add new
   ones in `server.ts` and give new file types a MIME type.
10. **Brand**: RealHax palette (canvas `#131A20`, steel `#CDD7DC`, red
    `#FA2F4C`, ember `#AB2B41`, bone `#F4F2EE`), Bricolage Grotesque headings,
    Inter, JetBrains Mono. Memories have one colour per kind on every page
    (`lib/tones.ts`, `TYPE_COLOR`): what happened is ice `#5DB6E6`, what is true
    is gold `#FFB23E`, how to do things is bone. Red is kept for what was just
    recalled and what needs a person. The Overview is the exception: its brain is
    red, ice and white, so what is true is red there, and what was just recalled
    burns white in red and turns the threads around it red. No purple, no mint. Write the name beside
    the colour, never the colour alone.
11. Keep TSDoc on exported symbols.
12. **Words on screen must be true.** People act on them. Before you add or
    touch a label, option, number or sentence in the UI:
    - Trace it to the code that produces it, and check it on a messy brain, not
      on the demo: projects written as an id and as a name, memories with no
      project, archived ones, several agents, no metrics.
    - Ask "which one?" of every "this", "current" or "only". If the page has no
      answer (the app shows every project at once), name the thing or let the
      person pick it.
    - A number means what its label says: name the unit, the period and what is
      left out. The same thing has the same count on every page.
    - When data is missing, say what is missing ("No project"). Never fall back
      to another field, and never fill in an example.
    - Say what an action does before it is taken: what it changes, who is
      affected, and where text is sent.
    - Found one false label? Look for the same fault on every other page.

    `tests/true-labels.test.ts` and `tests/true-labels-api.test.ts` hold the
    faults found so far. Add yours there. In the PR, list what you checked and
    what you found.

## Tests

Add tests to the file for the area you touch (`studio.test.ts` for lifecycle,
traces, Forge, Lab and the command guard; `browser-server.test.ts` for HTTP
serving; `true-labels.test.ts` and `true-labels-api.test.ts` for what the
screens claim; `service.test.ts` for settings, project identity, tokens, onboarding
files and MCP over HTTP). Test behavior, not source strings.

## The service

**Where things live.** Settings, the local token, backups and the run state
are in `realmemoryHome()`: `$REALMEMORY_HOME`, else `%APPDATA%\realmemory` on
Windows, else `$XDG_CONFIG_HOME/realmemory` or `~/.config/realmemory`. The
database stays at `storagePath` (default `~/.opencode/realmemory/data.db`), so
existing memories are used in place. On first start, settings import the store
path and embedding model from `~/.config/opencode/realmemory.json`.

**Listeners.** Local: `127.0.0.1:<port>` (9333) serves the app, `/api/*`,
`/api/service/*` and `/mcp`. Remote (off by default): `<host>:<port>` (9334,
optional TLS) serves only `/mcp` and `/healthz`.

**Auth.**
- Local listener: Host must be loopback (else 421), any browser `Origin` that
  isn't loopback gets 403, and MCP needs the local token
  (`<home>/local-token`, 0600) or a connection token.
- Remote listener: only connection tokens (`rmt_...`), never the local token.
  Any `Origin` is refused. Tokens are stored as SHA-256, can be limited to one
  project (and a default profile), and are checked on every request, so a
  revoke takes effect at once.
- App commands use the existing guarded command path (`commandGuard`).

**Unplugging.** The user can pull an agent's plug on the Agents page
(`service-agent-plug {agent, plugged}`, stored as `unpluggedAgents` in the
settings). `GET /api/service/agents` lists every agent program that ever
connected. An unplugged agent gets an error on every tool call that says so and
tells it to carry on without memory; it is checked on each call, so plugging
back in works at once. The key is the client name without its version
(`agentKey`). It is a switch, not a lock: the name is what the client says about
itself. To shut someone out, revoke the token.

**Projects.** A project has a stable id `prj_<12 hex>` stored in
`projects` and written to `.realmemory/project.json` (safe to commit).
`project_aliases` maps other ways to find it: `git:<host/path>` (normalized,
so ssh and https remotes match), `path:<abs>`, and the old plugin's path-hash
ids. `MemoryStore.init()` resolves its `projectId` through aliases, so the old
plugin writes into the stable project. A session's project comes from, in
order: the `/mcp/<project>` path, `?project=`, the token's project,
`?remote=<git url>`, then `?path=` (local only). The bridge detects it from the
working folder. A session without a project (a folder nobody added) can read:
`root.forNoProject()` gives it the memories with scope `global`, never "has no
project_id", because a memory can be marked as a project's without anyone knowing
which. Saving needs a project (`select_project`). A token limited to a project
cannot switch, and gets nothing outside it.

**Scoping.** Every tool reads and writes through `root.forProject(id)`, which
shares the root's connection and embedder. Recall covers the project plus
global memories. Dedup and consolidation group by project, so projects are
never merged.

**Profiles.** `agent_profiles` holds role, principles and preferences per
project. `get_context` returns them; SOUL.md is generated from them.

### MCP tools (service)

| Tool | What it does |
|---|---|
| `get_context` | Project, profile, preferences, what the brain worked out (Knowledge), and the memories most relevant to the task. Call first. |
| `recall` | Ranked recall for a question, saved as a recall trace. |
| `report` | Record what was learned. `kind`: discovery, decision, correction (`supersedes`, one id or a list, links and deweights each old memory; the answer then shows the five memories nearest to the old one (`MemoryStore.nearest`) and asks once whether they still say it), preference, lesson (optional `command`/`filePath` for check_action), procedure, checkpoint. Duplicates reinforce. |
| `check_action` | allow, warn or block for a planned command or file edit, from stored lessons (the old reflex layer). |
| `list_projects`, `select_project` | Find and bind a project for an unscoped session. |
| `search`, `get_memory`, `relate`, `reinforce`, `archive` | Structured search and curation. |

The server also sends the workflow as MCP `instructions` in the initialize
response.

### The brain

`src/learning/` is the thinking (no input or output of its own, see
`bench/replay/README.md`); `src/service/learning.ts` runs it. Off until the
user turns on `learning.readSessionLogs`.

- **In:** `session-logs.ts` follows `~/.claude/projects/**/*.jsonl` by reading
  only. A thin reader per tool (`src/learning/readers/`) masks each action
  before anything else sees it. There is no endpoint that takes in events.
- **Kept:** `<home>/experience/YYYY-MM.jsonl` (0600, 90 days): masked actions,
  answers, and what a person rejected. The brain relives it at start, so its
  state survives restarts and code changes. It is not in the memory database.
- **Out:** confirmed lessons are ordinary `lesson_learned` memories (category
  `learned`, `metadata.learnedBy: "brain"`), changed only through
  `lifecycle.ts` with actor `brain`. `get_context` lists the strongest,
  `check_action` knows them all. A lesson finds its memory again by the
  failures it came from (`metadata.learnedFrom`), because lesson ids change.
- **Rejecting:** "Forget" on the Learning page (`service-learning-forget`, id
  and text must match), or archive, purge or correct the memory, and the brain never
  brings that lesson back.
- **Asking:** after a failure it cannot explain, the brain adds a question to
  the next tool answer of the conversation that had it, and takes the answer
  through `report` `explains`. Claude Code logs a call only when it is over, so
  a connection is placed by the ids of its earlier calls
  (`_meta["claudecode/toolUseId"]`), never by the running one; the first call of
  a connection is unplaced, and nothing is asked while a subagent works beside it.
- **Not a memory:** a lesson that only says a file is missing. `check_action`
  warns about it; it becomes a memory once somebody finds the file elsewhere.
- **Score:** `GET /api/service/learning` counts, from the moment it went live,
  repeat failures and whether a right warning was ready before they happened.

### What replaced the plugin hooks

| Hook behavior | Service equivalent | Guaranteed? |
|---|---|---|
| Recall on `session.created`, injection via `system.transform` | `get_context` + server `instructions` + AGENTS.md workflow | Agent cooperation. MCP cannot push into a prompt. |
| Recall on `chat.message` | `recall` | Agent cooperation |
| Auto-capture in `tool.execute.after` | `report` | Agent cooperation. The service never sees tool calls. |
| Reflex block/rewrite/warn | `check_action` | Agent cooperation. Advisory: it cannot stop a command. |
| Decay, dedup, consolidation in `session.compacting`, telemetry cap | maintenance timer in the service (`maintenance.intervalHours`, first run 30s after start). Rules form there from memories close in meaning (`formRules` in `src/knowledge.ts`); it asks the processing model only when `maintenance.useModel` is on (off by default, because it sends memory text out and can cost money) | Guaranteed while the service runs |
| Storage, ranking, scoping, audit trail, token checks | service | Guaranteed |
| Prediction error (bash/read surprise) | the brain (`src/service/learning.ts`) reads Claude Code's session logs, expects from experience and learns from failures | Guaranteed for Claude Code sessions on this machine once "Learn from Claude Code sessions" is on. Other tools: not yet. |

### Platforms

`start`/`stop`/`restart`/`status` spawn a detached `serve` process and track
it in `<home>/run/service.json`. `enable` writes a systemd user unit (Linux,
`loginctl enable-linger` to run without a login session), an XDG autostart
entry when there is no systemd user session, a LaunchAgent on macOS
(`KeepAlive` on crash), or a Task Scheduler ONLOGON task on Windows. Only the
Linux detached path and the XDG fallback have been exercised; the systemd,
launchd and Windows entries are untested.

## Older setup (plugin and stdio server)

`node dist/bin.js` with no subcommand is the original stdio MCP server, and
`plugin-entry` is the OpenCode plugin. Both open the database directly and
run alongside the service (SQLite WAL). Their config is
`~/.config/opencode/realmemory.json` merged with `<project>/.realmemory/config.json`
(described below).

## How it works


- **Storage** — a local SQLite database holds every memory as a typed record with content, tags, scope, confidence, weight, timestamps, and an optional vector embedding. Full-text search (FTS5) and the embedding column are indexed alongside the row table.
- **Weighting** — every memory carries a composite weight in `[0, 1]`, computed as `recencyFactor × relevanceFactor × frequencyFactor × confidenceFactor`. Recency decays exponentially (`decayHalfLifeDays`, which is the time constant in `exp(-days / 90)`, not the half-life: an unused memory halves every 62 days), counted from the last use (`last_used_at`: recalled, reinforced, or listed by `get_context`) or from creation if never used; frequency scales logarithmically with a 0.5 baseline so fresh memories are never zero-weighted; confidence is adjusted up by `reinforces` edges and down by `contradicts` edges. Memories below the archive threshold are auto-archived by `decay()` and logged in `memory_events` as `fade`. Never log that as `archive`: `archive` means somebody took the memory back, and puts the rules built on it in doubt. What the user asked for is exempt (`askedFor()`: preferences, and whatever replaced one): it has no age, is never archived for age, and `get_context` lists all of it in full. The product's promise is that people never have to say something twice, so don't trade that away for shorter output.
- **Relationships** — a directed graph of typed edges between memories (`reinforces`, `contradicts`, `extends`, `exception_to`, `derived_from`). `reinforces` boosts the source's confidence; `contradicts` decays the target's. Recall traverses one hop in both directions to surface structurally-related context that pure similarity search would miss.
- **Recall** — hybrid. When an embedding provider is configured, the query is embedded and scored by cosine similarity against every matching memory's vector; memories without embeddings fall back to FTS5 keyword matching, at a fixed low relevance, until `embedMissing()` gives them one (on service start and every clean-up, on the plugin's compaction, and when the stdio server starts). A memory has none when it was stored while no model was available: keyword-only mode, a failed download, an API outage. When no provider is configured (or it failed to load), recall is keyword-only via FTS5 bm25. Results are ranked by `recallScore` in `src/weighting.ts` (`relevance × weight^0.3`: what fits comes first, use only breaks near-ties), a memory that was corrected gives its place to its correction, then related memories are added. Multiplying by the full weight let a few often-used memories crowd out the answer.
- **Synthetic brain** — four cognitive subsystems on top of the store: a **reflex layer** that blocks/rewrites/warns on tool calls based on stored rules, **prediction-error** tracking that records surprise when bash/read outcomes diverge from expectation, a **working-memory window** that injects a rolling view of recent memories into every turn, and **offline consolidation** that clusters episodic memories and promotes repeated patterns into durable `task_pattern` rules.
- **Hooks** — the OpenCode plugin wires recall to `session.created` (auto-recall on startup), `chat.message` (auto-recall on user messages), `session.idle` (preference-compliance evaluation + summarization), `session.compacting` (dedup + decay + consolidation), `tool.execute.after` (auto-capture + reflex evaluation + prediction-error recording), and `experimental.chat.system.transform` (recall injection into the system prompt — merged into the host's single system-prompt message, never a second system message).
- **MCP server** — twelve tools exposed over stdio, so the memory is accessible from any MCP client — other agents, automation scripts, or other tools in the ecosystem.


## Configuration

RealMemory loads config from two files, merged in order (later overrides earlier), then merged with defaults:

1. `~/.config/opencode/realmemory.json` (global)
2. `<project>/.realmemory/config.json` (project — overrides global)

Files may use JSONC (`//` comments are stripped). Missing files and invalid JSON are silently ignored so a broken config never crashes the store.

```jsonc
{
  // Path to the SQLite database. ~ is expanded to the user's home directory.
  // Default: "~/.opencode/realmemory/data.db"
  "storagePath": "~/.opencode/realmemory/data.db",

  // Embedding model. Set to null/empty for keyword-only mode (no vector search).
  // Local ONNX models use the "Xenova/..." or "onnxcommunity/..." namespace.
  // Remote OpenAI-compatible APIs require embeddingApiUrl + embeddingApiKey.
  // Default: "Xenova/all-MiniLM-L6-v2"
  "embeddingModel": "Xenova/all-MiniLM-L6-v2",

  // OpenAI-compatible remote embedding endpoint (optional).
  // When both URL and key are set, the remote provider takes precedence over local ONNX.
  "embeddingApiUrl": null,
  "embeddingApiKey": null,

  // How slowly an unused memory fades, in days: it keeps exp(-days / this) of its
  // weight. Despite the name this is not the half-life: at 90 it halves every 62 days.
  // Default: 90
  "decayHalfLifeDays": 90,

  // Minimum relevance score for a memory to be recalled, in [0, 1].
  // Default: 0.3
  "recallThreshold": 0.3,

  // Maximum number of memories returned by recall().
  // Default: 5
  "maxRecallResults": 5,

  // Auto-capture learnings from tool execution (file reads, bash errors).
  // Default: true
  "autoCapture": true,

  // Auto-summarize idle sessions (requires summaryProvider). Off by default.
  // Default: false
  "autoSummarize": false,

  // Summary provider for auto-summarization (required when autoSummarize is true).
  "summaryProvider": null,

  // Weight below which decay() archives a memory, in [0, 1].
  // Default: 0.05
  "archiveThreshold": 0.05,

  // Max related memories returned per recalled memory (one-hop traversal).
  // Default: 3
  "maxRelatedPerMemory": 3,

  // Auto-start the localhost brain browser inside the MCP server process.
  // Default: true
  "autoStartBrowser": true,

  // Extra host names the UI answers to, for when you forward it under another
  // name, e.g. with `tailscale serve`. localhost and 127.0.0.1 always work, and
  // the server still listens on 127.0.0.1 only. Global config only.
  // Default: []
  "allowedHosts": [],

  // Synthetic-brain switches. The reflex layer blocks/rewrites tool calls
  // from stored rules; prediction-error records bash/read outcome surprise;
  // working-memory injects a rolling recent-memories view into every turn;
  // consolidation clusters episodic memories and promotes task_patterns.
  // All default to true.
  "brain": {
    "reflex": true,
    "predictionError": true,
    "workingMemory": true,
    "schemaFormation": true,
    "schemaFormationThreshold": 0.80,
    "schemaFormationMinCluster": 3
  }
}
```

## MCP tools (stdio server)

Twelve tools over stdio:

| Tool | What it does |
|---|---|
| `store_memory` | Store a memory (content, type, tags, scope, confidence, relationships, metadata). Duplicates reinforce instead. |
| `recall` | Semantic + keyword search with one-hop link traversal. |
| `memory_recall` | Alias of `recall` with a clearer name for agents. |
| `search` | Structured search with filters (scope, types, tags, weight, dates), sorting, paging. |
| `relate` | Add a typed link between two memories. |
| `update_memory` | Change content, confidence, tags or metadata, or reinforce. |
| `forget` | Archive (soft) or delete (hard). |
| `list_memories` | Browse with simple filters. |
| `get_memory` | One memory by id, optionally with links. |
| `memory_note` | "Remember this"; defaults to `lesson_learned`. |
| `memory_why` | Recent reflex block/rewrite/warn actions and the memories behind them. |
| `get_metrics` | Recall hit rate, correction retention, duplicate rate, bloat, preference compliance. |

## Memory types

`user_preference`, `task_pattern`, `codebase_fact`, `lesson_learned`,
`session_summary`, `contextual_note`, `self_model` (facts the agent records
about itself). The UI groups them: episodic = `session_summary` +
`contextual_note`; semantic = `codebase_fact` + `user_preference` +
`self_model`; procedural = `task_pattern` + `lesson_learned`; working = the
memories in the last assembled context.

## Relationship types

| Type | Meaning | Side effect |
|---|---|---|
| `reinforces` | source supports the target | raises the source's confidence |
| `contradicts` | source invalidates the target | lowers the target's confidence by 10% |
| `extends` | source adds detail to the target | none |
| `exception_to` | source is a special case of the target rule | none |
| `derived_from` | source was concluded from the target | none |
