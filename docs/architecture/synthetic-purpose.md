# Synthetic Purpose — memory weighted by what the agent is for

**Status:** Phase 15 implemented in v0.21.0. Phases 16–21 are a design blueprint, not yet implemented
**Builds on:** `synthetic-brain.md` (Phases 0–7, shipped) and `synthetic-self.md` (Phases 8–11
shipped; 12–14 not built)
**Code state analyzed:** `main` @ `c136c17` (v0.20.2)
**Scope:** Phases 15–21 — stop storing noise, give each agent a purpose, weight memory against that
purpose, consolidate during idle time, and let several agents share one brain.

---

## 0. Summary

Today nothing in realmemory knows why one memory should matter more than another. This plan supplies
the reason: each agent has a **purpose**, written by the user, and every memory is weighted by what
it means for that purpose.

- **Purpose** is a few paragraphs in `AGENTS.md`. It is the only thing the user writes.
- **Drives** are derived from it once by a strong model and approved by the user: what counts as
  progress, what counts as a setback, what would be catastrophic. No "X beats Y" rules.
- **Weight** becomes `importance × retention × confidence`. Importance comes from the drives, and it
  also sets how slowly the memory fades.
- **Outcomes** are judged against the purpose, not against whether a tool call returned an error.
- **The dream pass** runs while idle: it ranks, merges, demotes and forgets. A local 35B-A3B-class
  model is expected to be enough, subject to the test in §10.
- **Agents are first-class records.** A memory is a shared, neutral observation. Its weight is one
  agent's opinion of it, stored separately per agent.

Phase 15 needs no LLM, no schema change and no purpose. It shipped first (v0.21.0), because it fixes
measured defects that would poison everything built on top.

---

## 1. What the current system does, measured

The real plugin was driven through a scripted workload: 10 sessions, 60 user turns, 360 tool calls
(152 read, 70 edit, 49 grep, 89 bash) of which **6 failed**, and no deliberate `store_memory` calls.
Default configuration, local embeddings on. The workload is synthetic; method in the appendix.

| Finding | Measured | Cause |
|---|---|---|
| Ordinary success is stored as a lesson | 110 `lesson_learned` rows, **102 of them "expected success, observed success"** | The no-rule prediction is `confidence: 0.5` (`predict.ts:67`), so every outcome has surprise 0.5, above the 0.2 cutoff |
| Noise gets the highest weight | Top rows at weight 0.92–1.00. A deliberate `store_memory` at default confidence starts at 0.25 | Repeats reinforce, and every automatic recall bumps `access_count` (`store.ts:1036`); one row reached 259 |
| Noise becomes reflex rules | **97 of 100** reflex slots held "it worked" rows. The next `npm test` is warned about and predicted to **fail** | `compileRule` accepts any `lesson_learned` with a command or path |
| Success strengthens failure lessons | "observed error — git status" and "observed success — git status" have similarity 0.966; the merge threshold is 0.92 | Dedup ignores the outcome, so extinction runs backwards |
| Consolidation would make it permanent | 10 clusters, including one of 43 "edit succeeded" rows, each about to become a `task_pattern` | `synthesizeRule` copies the top episode's text |
| Nothing lasts | Unused at default confidence: archived at day 48. Maximum use and confidence: day 90 | Recency counts from `createdAt` (`weighting.ts:16`) and use never resets it |
| The plugin cannot read transcripts | `client.messages` is `undefined` on the real client | The method is `client.session.messages({ path: { id } })` and returns `{ data: [{ info, parts }] }`. Only the test mock has the shape `plugin.ts:291` expects |

The last row means three shipped features cannot work on a real host: auto-summarization,
`recall_hit` (always a miss), and the hook probe's "landed" check. Outcome judging needs transcripts
too, so this is a prerequisite. Confirmed on a running OpenCode 1.19.6 (see "Phase 15 as built").

**One constant shows how much is recoverable.** Changing that 0.5 to 0.85 and rerunning the same
workload gave **18 rows instead of 118**, 0 "it worked" lessons, and 9 reflex rules instead of 100.

### Why text similarity to the purpose is not enough

The cheap version of this idea is to embed the purpose and weight memories by similarity to it. With
the default embedding model and the purpose "This agent maintains a payments service. Its purpose is to
ship reliable software that never loses customer money or data.":

| Intended rank | Memory | Similarity to purpose |
|---|---|---|
| 1 | The migration dropped rows from the ledger table in production | 0.174 (**last**) |
| 2 | Retries on the charge endpoint can bill a customer twice | 0.357 |
| 3 | The checkout test is flaky on slow machines | 0.258 |
| 4 | The payments service README has a typo in its purpose section | 0.437 (**first**) |
| 5 | The linter prefers single quotes in the payments service | 0.391 |

The two trivial rows were worded to sound on-topic, which is the point: similarity measures wording,
not consequence. For a red-team purpose, "administrator credential" and "standard user credential"
scored 0.116 and 0.114, which is no distinction at all.

---

## 2. Principles

1. **A memory is a record; its weight is an opinion.** What happened is shared and neutral. How much
   it matters belongs to one agent. They live in different tables.
2. **Purpose is given, everything else is earned.** The user writes the purpose. Drives are derived
   from it, and learned goals grow from outcomes. All of it is readable and reversible.
3. **Judge consequences, not wording** (§1).
4. **The size of an outcome sets importance; its direction sets confidence.** A disaster makes the
   memory of it *more* important, not less. Bad results lower confidence only in the advice that
   caused them.
5. **Constraints are never traded against the purpose.** They are not scored and do not fade.
6. **The reflex path stays sacred** (ADR-010). No LLM, database or network access on any hook that
   blocks. Every model call here happens in the dream pass or in a tool the agent chose to call.

### Where this overrides earlier decisions

| Earlier rule | Change | Why |
|---|---|---|
| `synthetic-self.md` §2: nothing about the self may be a preset the user picks | The **purpose** is a preset, on purpose | A trait should be earned. A reason to exist has to come from somewhere. Traits and learned goals stay earned |
| §7: no LLM synthesis as a default | Still opt-in, but it is now the intended configuration | §1: the cheap alternative does not work |
| Phase 13: reflection makes no network calls | It may call one configured model endpoint, local-only by default (§10) | A local model server is still an HTTP call |
| §9: an LLM's characterization is "fiction with provenance" | Kept. Models write **opinions** (appraisals) and **cited merges**, never new facts | Principle 1 makes this enforceable |

Phase 12 (abstraction, belief revision) and Phase 13 (reflection) are absorbed into Phase 20.
Phase 14 (metacognition) stays deferred.

---

## 3. The purpose

```markdown
<!-- realmemory:objective agent="red-team" -->
## Purpose
A few paragraphs on what this agent is for and what success looks like.

## Constraints
Limits that are never traded off against the purpose.
<!-- /realmemory:objective -->
```

The markers do not render, and the agent reads the same text, so behavior and memory follow one
purpose. `agent` is optional. It is needed when two agents work in the same project, because
`AGENTS.md` belongs to the project and not to an agent.

**Resolution order**, first match wins for the root purpose:

1. A block labelled with this agent's name in the project's `AGENTS.md`
2. A block inside the agent's own definition (OpenCode exposes each agent's `prompt`)
3. An unlabelled block in the project's `AGENTS.md`
4. The same, in the global `AGENTS.md`
5. None: importance falls back to the defaults in §6, and nothing else changes

If a global and a project block both exist, the global one is the root and the project one adds
goals under it. This is the "survive" versus "career" layering. **Subagents inherit** the purpose of
the session that spawned them (`Session.parentID`) unless they have their own block, because a
search helper works for its parent's goal.

The text is hashed. A new hash queues a re-derivation. The old drives stay active until the user
approves the new ones.

---

## 4. Drives

A drive is one thing the purpose implies the agent should care about.

| Field | Meaning |
|---|---|
| `statement` | One sentence |
| `kind` | `approach` (get more of this) or `avoid` (prevent this) |
| `stakes` | 0–1: how much of the purpose is won or lost here |
| `evidence_for`, `evidence_against` | What progress and setback look like in a transcript |
| `anchors` | Three example memories: trivial, notable, critical (used in §6) |
| `origin` | `derived`, `learned`, or `user` |
| `status` | `proposed`, `active`, `retired` |

**Derivation.** The host agent does it, because it already runs on a strong model and no second API
key is needed. A `propose_drives` tool hands it the purpose and instructions; it returns 3–7 drives.
The prompt asks for consequences ("what would end this?", "what makes everything else easier?") and
tells it to give irreversible losses higher stakes. There is no hidden multiplier for threats, so the
number the user reviews is the number used.

**Approval.** `approve_drives` goes through OpenCode's own permission prompt (`ToolContext.ask`), so
the model cannot approve its own drives. To change one, tell the agent what is wrong and it proposes
again.

**Illustration** (hand-written, not model output). For an authorized red-team purpose:

| Drive | Kind | Stakes |
|---|---|---|
| Do not lose the engagement by being detected | avoid | 1.0 |
| Reach the objectives agreed with the client | approach | 0.9 |
| Gain access that opens further access | approach | 0.85 |
| Understand the environment | approach | 0.4 |

"Detected" lands at the top of the 1.0 drive. An administrator credential ranks above a user
credential on the access drive because it opens more. A list of usernames mostly serves the 0.4
drive. The ordering comes out without being written down. Staying in scope is not in the table: it is
a constraint.

**Learned goals.** When a theme keeps appearing in high-impact outcomes and no drive covers it, the
dream pass proposes a new drive with its evidence. Stakes on `learned` drives move with outcomes, by
at most 0.05 per pass. Stakes on `derived` drives change only with user approval.

---

## 5. Data model (schema v6)

```sql
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,          -- e.g. "red-team"
  description TEXT,
  objective TEXT, constraints TEXT, objective_hash TEXT,
  parent_agent_id TEXT REFERENCES agents(id),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE drives (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  project_id TEXT,                    -- NULL = root drive
  statement TEXT NOT NULL, kind TEXT NOT NULL, stakes REAL NOT NULL,
  evidence_for TEXT, evidence_against TEXT, anchors TEXT NOT NULL,
  origin TEXT NOT NULL, status TEXT NOT NULL, objective_hash TEXT
);

-- One agent's opinion of one memory. Weight moves here from `memories`.
CREATE TABLE appraisals (
  memory_id TEXT NOT NULL REFERENCES memories(id),
  agent_id  TEXT NOT NULL REFERENCES agents(id),
  drive_id  TEXT REFERENCES drives(id),   -- the drive it matters most to
  direction REAL NOT NULL DEFAULT 0,      -- -1 threatens .. +1 serves
  importance REAL NOT NULL,
  strength_days REAL NOT NULL,
  weight REAL NOT NULL,                   -- cached: importance × retention × confidence
  last_useful_at TEXT NOT NULL,
  shown_count INTEGER NOT NULL DEFAULT 0,
  used_count  INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'buffer',    -- buffer | long_term | pinned | archived
  basis TEXT NOT NULL,                    -- default | model | outcome | user
  rationale TEXT, objective_hash TEXT, appraised_at TEXT,
  PRIMARY KEY (memory_id, agent_id)
);

CREATE TABLE outcomes (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL, session_id TEXT, drive_id TEXT,
  direction REAL NOT NULL, size REAL NOT NULL,
  evidence TEXT NOT NULL, basis TEXT NOT NULL, recorded_at TEXT NOT NULL
);

CREATE TABLE dream_log (                  -- before/after, so any pass can be undone
  pass_id TEXT NOT NULL, action TEXT NOT NULL,
  memory_id TEXT, agent_id TEXT, before TEXT, after TEXT, recorded_at TEXT NOT NULL
);

ALTER TABLE memories ADD COLUMN recorded_by TEXT REFERENCES agents(id);
ALTER TABLE memories ADD COLUMN recorded_model TEXT;
ALTER TABLE memories ADD COLUMN compartment TEXT NOT NULL DEFAULT 'shared';
ALTER TABLE memories ADD COLUMN superseded_by TEXT REFERENCES memories(id);
```

Consequences worth stating:

- **Forgetting is per agent.** One agent archiving a memory must not hide it from another. The row
  itself is archived only when every agent has archived it.
- **Migration** creates one `default` agent and copies each existing weight into its appraisal, so
  the upgrade changes no behavior by itself. `memories.weight` stays as a mirror of the default
  agent's value until every reader has moved. Those are: recall ranking, `search` and `list`, dedup,
  decay, consolidation, the browser server, about 15 UI files, and the hardcoded 0.3 floors in
  `reflex.ts:66`, `plugin.ts:1600`, `self.ts:224`, `self.ts:265` and `store.ts:2109`.
- **`traits:v1`, `affect:v1` and `self_model` rows become per agent.** Today they are one per
  database, so two agents sharing it would blend into one personality.

**Knowing which agent is acting.** OpenCode passes `agent` to `chat.message` and to native tools
(`ToolContext.agent`), but only `sessionID` to `tool.execute.*`. So the plugin keeps a
session → agent map. That requires splitting `PluginState`, which today holds a single session's
state for the whole process and already mixes parent and subagent activity. The MCP server is a
separate process that cannot tell who is calling, so memory tools must also be registered natively in
the plugin (planned in `synthetic-brain.md` §4.7, currently MCP-only). Other MCP clients identify
themselves with a `REALMEMORY_AGENT` environment variable.

---

## 6. Weight

```
weight     = importance × retention × confidence
retention  = exp(−days since last useful / strength)
strength₀  = 3 × (365 / 3) ^ importance          days
on useful  : strength × 1.5 (max 730), and the clock resets
```

| Importance | Starting strength | Fades (retention < 0.05) if never used |
|---|---|---|
| 0 | 3 days | day 9 |
| 0.25 | 10 days | day 30 |
| 0.5 | 33 days | day 99 |
| 0.75 | 110 days | day 329 |
| 1.0 | 365 days | day 1,093 |

A middling memory (0.5) that proves useful once a month reaches a strength of 377 days after six
uses. Compare §1: today the ceiling is 90 days for everything. The constants are starting points to
tune, not findings.

**Where importance comes from.** The dream pass shows the model one drive with five memories **and
the drive's three anchors**, shuffled, and asks for an order. A memory's position between the anchors
gives a value from 0 to 1, multiplied by the drive's stakes. A memory that touches several drives
keeps its highest value. Each batch runs twice in different orders and the results are averaged.

Anchors do two jobs that plain ranking cannot:

- **They stop the best of a bad batch from scoring high.** Five trivial memories all land below the
  "trivial" anchor. Ranking alone would always crown a winner.
- **They detect a bad model.** If the anchors come back out of order, or the reply is a refusal or
  does not parse, the batch is discarded and old weights stand. A model that hedges on the content
  shows up as a discard rate instead of quietly flattening the weights.

**Without a model**, importance uses a default by source: explicit user statement or correction 0.7,
deliberate store 0.5, error lesson 0.35, session summary 0.3, automatic capture 0.1.

**Pinned.** Constraints, and memories the user explicitly pins, skip all of this: weight equals
confidence and they never fade. Preferences *guessed* by the keyword classifier are not pinned. It
matches "I never figured out why that build was slow" as a preference.

---

## 7. Outcomes and usefulness

### Was it good for the purpose?

Each session produces zero or more outcomes: a drive, a **direction** (−1 to +1), a **size** (0 to 1)
and the evidence. A command that errors can be progress, and one that succeeds can be a disaster, so
tool results are evidence and never the verdict. The strongest available evidence wins; they are not
averaged:

1. The user said so, including corrections
2. Hard signals that match a drive's `evidence_for` or `evidence_against`
3. The agent's own report through a `report_outcome` tool, which must cite evidence
4. The dream model's label on a short excerpt: progress, setback, or neutral

The agent's self-report ranks below hard signals because agents over-report success.

### Did the memory help?

Being shown is not being used. `recall()` stops raising weight. The plugin records which memories it
injected (`shown`) and marks one `used` when a distinctive path, command or identifier from it
appears in a later tool call or reply that turn, or when the agent opens or reinforces it explicitly.
This is a heuristic and will miss memories that helped without being quoted.

### Credit

| Situation | Importance | Confidence |
|---|---|---|
| Used, good outcome | up, by size | up |
| Followed, bad outcome | up, by size | **down** (it was bad advice) |
| Warned of the bad outcome | up, by size | up (it was right) |
| Recorded during a large outcome, either way | up, by size | unchanged |
| Shown 10+ times, never used | down | unchanged |

---

## 8. The dream pass

**Two tiers.** Automatic captures enter a short-term `buffer` and expire after 7 days. They can be
recalled, but never enter the identity block, the reflex cache, or global scope. They become
`long_term` if appraised at 0.3 or higher, or used twice. Deliberate stores skip the buffer.

**Where it runs.** In the UI-server process after 30 idle minutes (as Phase 13 planned), or on demand
with `realmemory-mcp --dream`, which suits cron. Each OpenCode instance starts its own server, so a
pass first takes a lease in `meta`. Without that, two instances would dream over the same rows.

| Step | Needs a model? |
|---|---|
| 1. If the purpose changed, queue re-derivation | no |
| 2. Drop expired buffer rows | no |
| 3. Apply outcomes and usefulness credit | no |
| 4. Appraise new rows, rows scored under an old purpose, and a 5% sample to catch drift | yes |
| 5. Merge clusters of similar memories into one lesson | yes (falls back to Phase 12's structural merge) |
| 6. Resolve contradictions: the better-evidenced one stays, the other is demoted | no |
| 7. Fade and forget | no |
| 8. Write a report and emit brain events, so `/brain` shows the pass | no |

**Merging must shrink the store.** Today consolidation adds a row and keeps the originals at full
weight. Here the originals are marked `superseded_by` and their strength is cut to 7 days. Every
claim in the merged text must cite source memory IDs, and a second call checks each claim against its
sources. An unsupported claim is removed. If nothing survives, the merge is dropped.

**Forgetting is slow and reversible.** A memory is archived only when retention is below 0.05 on
three consecutive passes. Archived is not deleted. `--undo-dream <pass>` restores the previous state
from `dream_log`.

**Budget.** At most 200 model calls per pass. Five memories per batch, run twice, means 200 calls
appraise 500 memories.

---

## 9. Recall and relationships

- **Ranking** is `relevance × weight`, using the asking agent's appraisal.
- **Drive boost:** memories serving the drive the current task touches rank up to 1.25× higher.
- **Threats jump the queue:** a memory with importance ≥ 0.8 that threatens an `avoid` drive uses a
  relevance threshold of 0.2 instead of 0.3, limited to one per turn so it does not become noise.
- **Drives are hub nodes** in the graph: `serves` and `threatens` edges come from
  `appraisals.drive_id`, so nothing is stored twice. The 3D view gains a "color by drive" mode.
- **Reflex rules** are chosen from the acting agent's own long-term failures and pinned constraints.
  Buffer rows, and another agent's memories, are not eligible.

---

## 10. Which model does what

| Job | How often | Model | Why |
|---|---|---|---|
| Derive drives | When the purpose changes | The host agent's own (frontier) | Hardest reasoning, and every later score inherits it |
| Appraise | Every pass | Local 35B-A3B class | The drives are written out, so this is comparison and not deduction |
| Merge and claim check | Every pass | Same | Checking a claim against a source is easier than writing it |
| Judge a session | Per session | Hard signals, then the local model | Weakest fit; move to a stronger model if the test says so |

Each job has its own `model` setting. Output must be constrained by a JSON schema; the current
summarizer only requests JSON mode.

**Local by default.** Memories can hold client hostnames, addresses and account names, and
`scrub.ts` only catches known secret formats. The client refuses non-loopback endpoints unless
`allowRemote: true` is set.

**Failing safely.** If more than 20% of a pass's batches are discarded, the pass stops, changes no
weights, and `--doctor` says so. If the model is unreachable, the steps that need no model still run.

### The test that decides it

Nothing here has been run against a 35B-A3B model. Before Phase 18 is enabled by default:

1. Take 50–100 real memories. The user ranks them against the purpose, before seeing any output.
2. Run the appraiser with the local model and with a frontier model.
3. Measure rank agreement with the user, agreement with itself across reruns, and discard rate.

**Proposed bar, to be confirmed before running it:** rank correlation with the user of at least 0.6
and within 0.1 of the frontier model; at least 0.8 with itself; under 5% discarded.

---

## 11. The shared brain

A second agent reading the same database sees the same records with its own weights. The direction can
flip as well as the size: exposed credentials serve a red-team agent's drive and threaten a blue-team
agent's.

**Reading another agent's memory.** The reader does not convert the other agent's number, because
that would be guessing at a guess. It appraises the record against its own drives and treats the
other's rating as a hint about where to look. Until its own appraisal exists it uses the default for
that source, and recall says so:

```
[recorded by red-team · they rated it critical · you have not rated it yet]
Config file X stores a service password in plain text.
```

To keep cost down, foreign memories are appraised only when recalled, or when another agent rated
them 0.7 or higher.

**Writing for more than one reader.** `content` states what happened. What it meant goes in the
appraisal's `rationale`. "Config file X stores a service password in plain text" is useful to
everyone; "great find, use this next" is not. Record that a credential exists, where, and its level,
never its value.

**Trust.** Text from one agent ends up in another's prompt, so a shared brain is also a way for one
compromised or confused agent to steer the rest. Foreign memories are labelled with their source,
shown as information and not instruction, and cannot become reflex rules, pinned memories or drives
for the reader.

**Compartments** limit what is visible: an agent reads only compartments it is granted, enforced in
the one function that builds the read filter. **They are a guard rail, not a security boundary.** Any
agent with shell access can open the SQLite file directly. When separation has to hold (a blind
red/blue exercise, or two clients), use separate databases.

**More than one machine.** SQLite is a local file and is not safe to share over a network drive.
This needs a server database or a sync layer, which is its own design. Phase 21 covers several agents
on one machine. Stable IDs and append-only logs are chosen here so that sync is not ruled out.

---

## 12. Phases

| Phase | Delivers | Needs a model? | Default | Risk |
|---|---|---|---|---|
| **15. Stop the flood** | Fixes for every row in §1, plus a cleanup command | no | **on** | Low |
| **16. Agents and appraisals** | Schema v6, agent identity, per-session state, native tools, `shown`/`used` tracking | no | on, no behavior change | Medium — wide refactor |
| **17. Purpose and drives** | `AGENTS.md` block, derivation, approval | host agent, once | on when a block exists | Low |
| **18. Importance and the new weight** | §6 formula, buffer tier, anchored appraisal | yes, or defaults | opt-in until §10 passes | **High** — changes every ranking |
| **19. Outcomes** | §7: goal-based judging, credit, learned goals | optional | opt-in | Medium |
| **20. Dream pass** | §8 in full | optional | opt-in | Medium — writes unattended |
| **21. Shared brain** | §11: compartments, cross-agent appraisal | as above | opt-in | Medium |

```
15 ──▶ 16 ──▶ 17 ──┬─▶ 18 ──┬─▶ 20
                   │        │
                   │        └─▶ 21
                   └─▶ 19 ────▶ 20
```

### Phase 15 in detail

1. Read transcripts through `client.session.messages`, and make the test mock match the real client.
   Read the session ID from `properties.info.id` when `properties.sessionID` is absent.
2. Replace the fixed 0.5 with a learned success rate per tool and command, starting at 0.85.
3. Make `describe()` report the prediction. It currently derives "expected" from the outcome, so the
   text always claims there was no surprise.
4. Include the outcome in duplicate matching, so a success weakens a failure lesson.
5. Compile reflex rules from failures only.
6. Stop raising weight when a memory is merely injected.
7. Stop storing `Read <file>`, `Tool outcome …`, tool-mix and reflex-count rows.
8. Replace "When in doubt, error toward capturing" in `skills/realmemory/SKILL.md`.
9. Add `realmemory-mcp --clean-noise`: a dry run by default that lists rows matching the old
   templates exactly, and archives (never deletes) them with `--apply`.

### Phase 15 as built

All nine items shipped in v0.21.0. The §1 workload, rerun:

| | Before | After |
|---|---|---|
| Rows (embeddings / keyword-only) | 118 / 175 | **5 / 5** |
| "It worked" lessons | 102 / 119 | **0 / 0** |
| Reinforcements (embeddings) | 757 | **1** |
| Highest weight | 1.00 (an "it worked" row) | 0.45 (`npm run build`, which failed twice) |
| Reflex rule for `npm test` | warns, predicts failure | **none** |

The five rows are the five distinct commands that failed. Four have faded below the reflex floor,
because those commands later succeeded.

Running the plugin inside OpenCode 1.19.6 against a scripted model showed things the SDK types did
not. The same three sessions left 15 rows on v0.20.2 and 1 on v0.21.0. Fixes beyond the nine items:

- **Exit codes.** The host reports `metadata.exit` for shell calls. Text matching had called "906
  passed, 0 failed" a failure. Exit 1 from `grep`, `diff` and similar is an answer, not a failure.
- **Failed reads are invisible.** `tool.execute.after` does not fire for a failed `read`, so every
  stored "read … observed error" was a false alarm from a file containing `error:`.
- **Config files with a URL were ignored.** The `//` comment stripper cut inside strings, which made
  the whole file invalid. This would have broken any local-model endpoint from §15.
- **Summaries need a budget.** `session.idle` fires after every turn, so working transcripts would
  have meant one model call per turn. Sessions are summarized at 3 messages, then every 10 new ones.
- **Automatic `reinforces` edges** gave a new memory up to three reinforcements for resembling its
  neighbors. They now link without adding confidence.

Still open, for Phase 16: `recall_hit` only means the assistant replied after memories were shown. It
says nothing about whether they were used.

### Evals

| Phase | Passes when |
|---|---|
| 15 | The §1 workload stores at most 10 rows, no "it worked" lessons, and `npm test` triggers no rule. A lesson for a command that starts working loses confidence |
| 16 | Recall results on a copied real database are identical before and after migration. Parent and subagent activity is attributed correctly |
| 17 | For three different purposes, the user accepts the drives with at most one change each |
| 18 | The §10 bar |
| 19 | On 20 sessions the user has labelled, direction matches at least 80% of the time |
| 20 | Active rows fall while the share of shown memories that get used rises. Undo restores the exact prior state |
| 21 | Two agents with opposed purposes rank the same records differently, and neither sees a compartment it was not granted |

---

## 13. Config

```jsonc
{
  "agent": { "name": null },            // null = ask the host
  "brain": {
    "objective": true,                  // read the AGENTS.md block
    "importance": "off",                // "off" | "defaults" | "model"
    "outcomes": false,
    "bufferDays": 7,
    "dream": {
      "enabled": false,
      "idleMinutes": 30,
      "maxModelCalls": 200
    },
    "models": {
      "appraise": { "apiUrl": "http://127.0.0.1:8080/v1/chat/completions", "model": "…" },
      "merge": null,                    // null = same as appraise
      "judge": null,
      "allowRemote": false
    }
  }
}
```

---

## 14. Risks

- **A wrong purpose gives confidently wrong weights.** Vague text produces vague drives. Approval is
  the main defense; the drift sample and the report are the second.
- **Tunnel vision.** A memory system that only serves the purpose discards what does not look like
  progress. Constraints and pins are exempt, and unranked memories fade instead of being deleted.
- **Self-fulfilling importance.** Highly weighted memories are shown more, so they are used more. Only
  *use* counts, repeated exposure without use lowers importance, and the 5% sample is rescored from
  scratch.
- **The usefulness heuristic is crude.** If it proves too noisy, learned goals and credit rest on
  sand. Phase 16 records the data before Phase 19 acts on it, so it can be checked first.
- **Unattended writes.** Everything a dream does is logged, reported and undoable.
- **Scope.** This is seven phases. If only one ships, it should be **Phase 15**.

---

## 15. Decisions needed

1. ~~**Phase 15 now, on its own?**~~ Done in v0.21.0.
2. **The local model endpoint** for appraisal and merging: which server and model.
3. **The §10 bar.** Set it before seeing results.
4. **Shared brain across machines:** a real near-term need, or later? It decides whether Phase 16
   should already target a server database.

---

## Appendix — how §1 was measured

`src/plugin.ts` was bundled unmodified and driven through its real hooks (`session.created`,
`chat.message`, `tool.execute.before` and `.after`, `session.idle`) with this repository's file paths
and 20 common shell commands, using a client object shaped like the published SDK's. Rows, weights
and compiled reflex rules were read from the resulting database.

- **Limits.** The commands and prompts are scripted, not recorded from real use, so the *ratios* are
  indicative and the *mechanisms* are what is established. Weights are from one simulated day, with no
  decay.
- **Keyword-only mode** is worse: 175 rows, because rows that differ only in a number ("I have 26
  reflex rules cached") merge under embeddings (similarity 0.97) but not under keyword matching.
- **On a real database**, this shows how much came from automatic capture:

```bash
sqlite3 ~/.opencode/realmemory/data.db "SELECT CASE WHEN content LIKE '%observed success%' THEN 'auto: it worked' WHEN tags LIKE '%prediction-error%' THEN 'auto: it failed' WHEN tags LIKE '%auto-brain-loop%' THEN 'auto: classifier' WHEN tags LIKE '%auto-captured%' THEN 'auto: tool capture' WHEN tags LIKE '%self-episode%' THEN 'auto: self' ELSE 'other (incl. deliberate)' END AS source, COUNT(*) AS n, ROUND(AVG(weight),2) AS avg_weight, ROUND(MAX(weight),2) AS max_weight FROM memories WHERE status='active' GROUP BY 1 ORDER BY n DESC;"
```
