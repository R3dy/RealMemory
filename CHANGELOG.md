# Changelog

### Unreleased

- **Memories fade three times more slowly.** An unused memory now halves in about 62 days, not 21, so a project you leave for a few months still knows what it learned. Before, what a resting project had learned was gone after two to three months. It is the default of `decayHalfLifeDays` (30, now 90); a value you set yourself is kept. The docs called that number a half-life, which it never was. When a memory does fade, its history and the Activity page now say so.
- **Agents get memory in folders you haven't added.** `get_context`, `recall` and `check_action` used to answer with an error there. They now give what applies everywhere, such as your preferences, and say how to add the folder. Nothing of another project shows up, and saving still needs a project.
- **Memories stored without an embedding get one later.** When the model could not be downloaded, the embedding API was down, or something wrote to the store in keyword-only mode, a memory was never found by meaning again. The service now repairs these on start and with every clean-up; the OpenCode plugin and the stdio server do too.
- **A rule needs two conversations, not two connections.** An agent that reconnects, or a subagent, used to pass for a second witness, so a rule could rest on one conversation and still be given to agents as "seen in 2 sessions". With Claude Code, RealMemory now finds the conversation behind each report and confirmation in its session log, also for the ones you already have. Rules that turn out to rest on one conversation become hunches again: agents stop getting them until a second one shows the same. Other agents are counted as before.
  - When a correction fades because nobody used it, the rule it corrected is no longer believed again.
  - When a rule is withdrawn, a report that says the same word for word stays.
- **A correction reaches every copy of the old claim.** The same mistake often stands in more than one memory, and only the one an agent named was corrected. After a correction RealMemory now shows the five memories closest to the old one and asks whether any of them still says it. `supersedes` takes several ids, so one report can correct them all.
- **The Learning page no longer shows two numbers that were not true.** "Made before" and "warning was ready" counted different mistakes with the same wording as one, and called a lesson a warning even when no agent had seen it. They are gone. What is left says what it counts: how many actions failed, and how often a lesson that fit an action was right. The page no longer says that agents see a lesson before they make the mistake again, only when they really get it. Activity had the same fault in "An earlier session made this mistake too" and now says that it looks like one.
- **The trait comparison script (`scripts/twin`) no longer writes its sample tasks into your own memories.** It passed the path of its throwaway store under a name the store doesn't know, so it opened the default one.
- **It now keeps which session was shown which memories.** Each answer of `get_context`, `recall`, `check_action`, `search` and `get_memory` leaves a row in the new `deliveries` table: the session, the ids of the memories in the answer, and why each was there. With Claude Code a row can be matched exactly with what that agent, or its subagent, did next. That is what it takes to measure whether a memory helped. Agents notice nothing, and a row never holds a memory's text. The older OpenCode plugin and stdio server don't write it.
- **Every page has a picture that explains it, and that you use.** The Overview keeps the brain. Each other page has a different 3D picture, made of your own data:
  - **Memories** is the bank they are kept in: a drum of cards, one per memory, newest on top, in the colour of its kind. Turn it, pull a card out, tap it to read. It follows the search and filters.
  - **Learning** is a nerve cell. Each branch is a tool, each knot a mistake it learned from, each fibre into it a session that made the mistake.
  - **Knowledge** is a double helix, because it is what a new agent starts out with. Every rung is a rule: when it applies on one side, what to do on the other, held by one bond per session that showed it. In doubt it is broken, a hunch has open places.
  - **Evaluations** is a maze run twice, with memory off and with memory on. Before the first run, its middle starts one.
  - **Activity** has a lane for each thing agents do: recalled, saved, confirmed and so on. Tap a lane to see only that.
  - **Projects** are planets, larger with more memories, with a ring once they are set up. Each project keeps its planet everywhere.
  - **Agents** (was Connect) is the plug of the agent you pick: in when it is connected, lying loose when it is not. Pull it out and that agent gets no memories and saves none until you plug it back in. **Settings** is a switchboard whose levers are the real switches: the service, automatic start, meaning search, rules by model, clean-up, learning and remote access. **Memory health** is an hourglass with one grain per memory: play it to see which ones are forgotten if nobody uses them.
- **Run evaluation no longer ends at a button that does nothing.** Without a task file the dialog showed a start button that was off but looked on. It now says that a task file is needed and where to put it, and shows the start button once there is one. Red buttons that are off now look off on every page.
  - The page went blank as soon as a run started, and stayed blank for a run that a restart had cut off. It now shows the progress, out of the real number of answers. A run that fails says why.
  - A run started in the app threw out every project's memories as evidence ("belongs to another project"), so **Answers with evidence** came out too low.
- **Panels that say it with fewer words.** Every panel is the same dark glass as the pictures and takes the colour of what it is about. A lesson shows what goes wrong on one side and what to do instead on the other, and how well that is proven. A rule shows when it applies, what to do, and the sessions behind it. Settings lost most of its text; what a switch does is said when you use it.
  - A lesson whose error message already says what to do no longer looks as if nobody knew the fix.
  - Agents go by the names people know. Codex and Cursor used to show up as `codex-mcp-client` and `cursor-vscode`.
  - Lists on Memories show each one's kind by colour and its strength as a bar.
- **More colour, less flashing.** What happened is blue, what is true is gold, how to do things is white, on every page; on the Overview what is true is red. Red is for what an agent just recalled and for what needs you. Lights no longer blink in a loop. Something flashes only when it really happens.
  - Graphs draw themselves and gauges fill, once, from your own data: a heartbeat in Settings that beats once per answer from the service and goes flat when it stops, every recall and save as a signal under Activity, how your memories would fade if nobody used them under Memory health.
  - The Map is new. Memories are nerve cells grouped by project. Zoom until you can read them, search, colour by what is recent or by kind, or play back how the brain grew. When an agent gets a memory, a red wave leaves its cell. It no longer needs 3D graphics.
  - Each memory has its own nerve cell, drawn from its links, strength and recalls.
  - A recall shows up in the app within 5 seconds, not 10.
  - Before you purge a memory, the list of what goes scrolls into view. It used to open below the edge of the dialog.
  - In Safari with "reduce motion" on, pictures could stay half drawn or empty. They no longer do, and you can turn them by hand there too.
  - With "reduce motion" switched on nothing moves, and without 3D graphics there is a still picture on every page.
- **The Overview is a brain you can turn, and every light in it is one of your memories.** Drag to turn it, tap a light to read the memory. The kind of memory decides the region, the project decides the neighbourhood. It is drawn as fine threads along the folds, with blue, red and white lights for what happened, what is true and how to do things. What an agent got last burns white in red and turns the threads on its way to the front red, and new recalls light up while you watch. Pick one kind and the rest steps back. Ask a question and see the real recall run through it. Drag along the bottom, or press play, to see how the memories built up. On devices without 3D graphics there is a still picture instead. The shape comes from a public brain template (credit in `ui/public/studio/brain-notice.txt`); the folds and threads are simulated.
- **RealMemory decides for itself what to believe.** Rules on the Knowledge page no longer wait for approval. A rule is a hunch until two separate sessions show it, then agents get it. It goes into doubt the moment a memory behind it is corrected or removed, and agents stop getting it. You can still say a rule is wrong at any time. Drafts you already had start as hunches, or in doubt.
  - Rules form in the background, from memories grouped by meaning. By default only when sessions say nearly the same thing. **Settings > Rules by model** lets it see the same rule in different words. It is off until you turn it on, because it sends memory text to your provider.
  - The Knowledge page is a map: what is believed, in doubt and suspected, above the memories each one came from. There is a list view too.
- **It learns from commands that fail, without being told.** Turn it on under **Learning** and it reads the session logs that Claude Code keeps on your machine, notices what keeps going wrong across sessions, and warns the next agent. Off by default. Secrets are masked, a lesson stays in the project it was seen in, and any lesson can be forgotten. The method and its results, failed runs included, are in `bench/replay/`.
- **Recall puts what fits first.** Often-used memories crowded out the answer. A corrected memory now gives its place to its correction.
- **For API readers.** The commands `knowledge-promote` and `knowledge-revise` are gone. `/api/knowledge` gains `standing` on each rule. `get_memory` no longer returns the embedding.
- **Say it once.** What you asked for no longer fades. Preferences have no age, are never archived for age, and `get_context` gives every session all of them in full. Before, a session got the eight strongest, and because new ones start weak, something you told one agent might never reach the next. What replaces a preference lasts as long, so an old wish can't come back.
- **What the app says is now what it does.** Every label, option and number was checked against the code and a real brain with many projects, and the false ones are gone:
  - The map had "This project only", though the page belongs to no project. It now lists your projects by name. Memories are grouped by project, where the map called nearly all of them "unsorted", and by kind once you pick one.
  - Memory health showed the demo's numbers on real brains. It now counts your own memories: how many were ever recalled, how many are weak, what gets archived next, and what needs you.
  - Activity only knew the OpenCode plugin. It now lists what any connected agent recalled, saved, confirmed and corrected.
  - "Trace a recall" is now "Test a recall": pick a project and get what an agent there would get. "Project only" used to search only memories without a project.
  - Drafting rules works per project; it failed on every memory that belonged to one. The dialog names the service that receives the text, by its real name.
  - History credits an agent's changes to that agent, not to "you, in this app", older entries included.
  - Archive dates were 44% too late: they took the fade setting for a half-life.
  - Archived memories can be found and restored again; the app never loaded them. Project counts agree between pages, and dates use your time zone.
- **Switching the background clean-up off switches it off.** It still ran 30 seconds after every start.
- **For API readers.** `/api/graph` gains `total`, `decay`, `projectId` on each memory and `status=all`. New `/api/activity`. `trace` and `consolidate` accept `projectId`. Events on `/api/stream` carry `recordedAt`.
- **A Memories page you can work through.** Pages of 25, 50 or 100 instead of one endless list, sortable columns, and filters for strength, kind and project with live counts. Every row names its kind and project; before, many only said "unsorted". On a phone, search, filters and paging stay in reach, sorting and filtering open in a sheet, and Back returns to the same row. The reader steps to the previous or next memory and shows the whole text; long memories used to stop at 500 characters. `/api/graph` no longer sends embedding vectors, which were over 90% of the download.
- **Phone sheets open at full height in Safari.** Their options were squeezed into a sliver between the title and the buttons.
- **Agents keep what they learn.** `get_context` now starts with the corrections in force, whatever the task is; before, a correction only surfaced when it resembled the task. A corrected fact is no longer dropped as a duplicate of the wrong one ("port 4000" against "port 3000"). A lesson another project already knows is stored in this project too. Superseded memories are labelled outdated and no longer enforced. Decay counts from last use, so knowledge in use does not expire (schema v9). Measured with real agents in [`bench/learning`](./bench/learning/README.md).
- **Open the app under your own host name.** Add names to `allowedHosts` in `~/.config/opencode/realmemory.json` to use the app through a forward such as `tailscale serve`. It still listens on 127.0.0.1 only.
- **Tests.** The suite runs with a throwaway home, so `npm test` no longer opens your own brain.
- **RealMemory as a service.** `realmemory start|stop|restart|status|enable|disable|logs|open` runs RealMemory in the background with the web app as the main entry point. Agents connect over MCP (Streamable HTTP at `/mcp`, or the `realmemory mcp` stdio bridge that auto-starts the service and detects the project from the folder). No hooks needed. Login autostart via systemd user unit, XDG autostart, LaunchAgent or a Windows logon task.
- **Onboarding wizard.** Pick a folder, describe it, choose what to ingest and set the agent's role and preferences. RealMemory ingests README, docs, manifests and existing instruction files, attaches memories the old plugin saved for that folder, and generates `AGENTS.md`, `SOUL.md` and `CLAUDE.md` for review. Only a marked block is edited and old files are backed up.
- **Projects, profiles and remote access.** Stable project ids (`.realmemory/project.json`, git remote and path aliases), agent profiles, and revocable connection tokens for agents on other machines (optional TLS). New agent tools: `get_context`, `report`, `check_action`, `list_projects`, `select_project`. Background maintenance (decay, dedup, consolidation) runs in the service.
- **Settings in the app.** Processing model and provider (Anthropic, OpenAI, OpenRouter, OpenAI-compatible), embeddings, remote access and maintenance. Settings live in `~/.config/realmemory/settings.json`; keys never reach the browser. Schema v7 adds `projects`, `project_aliases`, `agent_profiles`, `access_tokens`, `ingest_jobs` and `agent_sessions`.
- **Fixes.** A brand-new brain with no memories now shows as live instead of the demo workspace. Deep links such as `/projects/<id>` load. Dedup never merges memories from different projects.
- **Install docs.** README now installs from a clone, with steps for Claude Code, OpenCode (local plugin path, MCP entry and skills) and other MCP clients. The old OpenCode git-URL plugin install fails on OpenCode 1.19.
- **Brain Studio.** New UI home with Knowledge Forge and Learning Lab, in the RealHax brand. Recall traces, audited lifecycle changes (reinforce, deweight, archive and restore, purge with its reach shown first), knowledge consolidation with versions and provenance, and paired memory-off/on evaluation on a frozen snapshot. Changes go through a guarded local command path. Schema v6 adds `memory_events`, `recall_traces`, `consolidation_runs`, `knowledge`, `eval_runs` and `eval_cases`; it migrates automatically on start. (#66)

### v0.19.0

- **Synthetic-self Phase 10 — trait vector.** Six personality traits (caution, curiosity, skepticism, tenacity, thoroughness, tempo), each 0..1 with EMA drift rule at `session.idle`. Traits shift existing constants within clamped bands — never replacing them. New `--reset-self` CLI command restores affected state to baseline. Twin harness (`scripts/twin/`) for A/B comparison of frozen vs drifting installs. Opt-in via `brain.traits` config. (#56)

### v0.18.0

- **3D Brain Graph — glow brightness slider.** A **Glow** slider in the Cortex Display panel that dims every glow surface together (Bloom, neuron emissive, halos, bolts, selection rings, fresnel shells, wireframe) down to true zero. New pure `glow.ts` module with `GLOW_BASE` constants + `glowScale(g)`. `glowIntensity` field in ui-store, `uGlow` shader uniform in BrainShell. 17 new tests. (#53)

### v0.17.0

- **Synthetic-self Phase 9 — self-scope memory.** New `self_model` memory type + `recordSelfEpisode` (writes templated first-person rows at `session.idle` from plugin state) + `assembleIdentity` (tiered identity block replacing single-preference query). Phase 8 completion: plugin emit wiring for all 13 brain-event kinds, `/brain` panels rewired from `Math.random` to real events, honesty badge, `--doctor` event-spine section. (#52)

### v0.16.0

- **Synthetic-self Phase 8 — brain event spine.** Schema v5, new `brain-events.ts` event bus (13 event kinds, ring-buffered, <5ms/1000 calls), SSE `/api/stream` endpoint, `/api/brain/state` snapshot route. Store methods + config additions for event retention and flush. (#51)

### v0.15.0

- **3D Brain Graph — domain-region clustering.** Memories now render as color-coded neurons clustered by `domain` into 10 anatomical brain regions (frontal/parietal/temporal/occipital lobes, cerebellum, brain stem). New `domain-regions.ts` module; `brain-layout.ts` rewritten with `forceRegion` + `forceCerebellum` + `forceStem` containment. Color-by-domain (default) or color-by-type toggle. (#48)

### v0.14.0

- **3D Brain UI.** Completely replaced the embedded vis-network HTML browser with a React + TypeScript + Tailwind + Three.js (react-three-fiber) JARVIS-style 3D Brain UI. New `ui/` directory with its own `package.json`, vite build → `src/browser/static/ui/`. SPA routing for `/memories`, `/domains`, `/brain`, `/vitals`. (#46)

### v0.13.0

- **Synthetic-brain Phase 6 — schema formation / consolidation.** New `consolidate.ts`: greedy cosine clustering of episodic memories, type promotion (`lesson_learned` → `task_pattern`), confidence-boost formula, fire-safe idempotent orchestration. Wired into `session.compacting` after dedup + decay.

### v0.12.0

- **Synthetic-brain Phase 7 — native memory tools.** Three new MCP tools: `memory_why` (reflex introspection), `memory_recall` (deliberate semantic search), `memory_note` (explicit "remember this"). 12 MCP tools total.

### v0.3.0

- The graph memory browser now auto-starts as a localhost-only side channel when the MCP server loads (ADR-007). Defeatable via `autoStartBrowser: false` config or the `--no-browser` CLI flag. Adds no new runtime dependency.
