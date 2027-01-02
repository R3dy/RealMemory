<div align="center">

<img src="./ui/public/brand/realhax-app-icon.svg" alt="RealHax" width="64" height="64"/>

# RealMemory

Long-term memory for AI coding agents. Open source, from RealHax.

[![license](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](./LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18-131A20?style=flat-square)](https://nodejs.org)

</div>

<img src="./docs/screenshots/brain-studio.jpg" alt="The Overview: a brain where every light is a stored memory (demo data)" width="100%"/>

Every new agent session starts from zero. RealMemory gives your agents a
shared, local memory of what they have learned about a project: your
preferences, facts about the codebase, decisions, mistakes and how they were
fixed. It runs as a small background service on your machine with a web app,
and any MCP client can use it. No hooks or plugins are needed.

The store is a SQLite file, embeddings come from a small local model, and
nothing leaves your machine unless you turn on remote access or add a model
key.

## Install

You need git and Node 18 or newer. RealMemory isn't on npm yet, so clone it.
There is no build step.

```bash
git clone https://github.com/R3dy/RealMemory.git ~/RealMemory
cd ~/RealMemory && npm install && npm link   # npm link adds the `realmemory` command
```

Without `npm link`, use `node ~/RealMemory/dist/bin.js` wherever this README
says `realmemory`.

## Start it

```bash
realmemory start      # runs in the background
realmemory open       # opens the app at http://127.0.0.1:9333
```

The service keeps running when you close the browser or an agent. Manage it
from the app (Settings) or the command line:

```bash
realmemory status     # running or not, where, and whether it starts at login
realmemory stop
realmemory restart
realmemory enable     # start at login (disable turns that off)
realmemory logs
```

If you stopped it from the app, the app is gone too, so start it again with
`realmemory start`. Agents connected through `realmemory mcp` also start it
when they need it.

| | Start, stop, status | Start at login |
|---|---|---|
| Linux | yes | systemd user service, or an XDG autostart entry when there is no systemd user session |
| macOS | yes | LaunchAgent (`~/Library/LaunchAgents/io.realhax.realmemory.plist`) |
| Windows | yes | a Task Scheduler task that runs at logon |

Start, stop, restart and status were tested on Linux. The macOS and Windows
login entries are written by `realmemory enable` but have not been tested on
those systems yet.

## Onboard a project

In the app, open **Projects > Add a project** and pick a folder: a
codebase, a docs folder or any directory. The wizard asks what it is for, what
to learn first (README, docs, manifests, existing AGENTS.md or CLAUDE.md
rules), and who the agent is there: its role and your working preferences.

RealMemory then reads the folder and stores what it found. If you used an older
RealMemory with OpenCode, memories it saved for that folder are attached to the
project. Nothing else is changed. You then review the generated `AGENTS.md`,
`SOUL.md` and `CLAUDE.md` before anything is written. RealMemory only edits its
own marked block in those files and backs up the old version, so your own
instructions stay as they were.

Onboarding works without an API key. To let a model summarize documents, add
a provider and key in **Settings > Processing model** (Anthropic, OpenAI,
OpenRouter or any OpenAI-compatible endpoint). Keys stay in RealMemory's
settings file and are never sent to the browser.

## Connect an agent

The **Agents** page in the app shows the exact settings for your project. On
the same machine every client uses the stdio bridge:

```bash
# Claude Code
claude mcp add --scope user realmemory -- realmemory mcp
```

```toml
# Codex: ~/.codex/config.toml
[mcp_servers.realmemory]
command = "realmemory"
args = ["mcp"]
```

```json
// OpenCode: opencode.json
{ "mcp": { "realmemory": { "type": "local", "command": ["realmemory", "mcp"] } } }
```

The bridge works out which project you are in from the folder the agent runs
in (`.realmemory/project.json`, then the git remote), so one global entry
covers every project. Claude Code reads `CLAUDE.md`, which imports `AGENTS.md`
and `SOUL.md`. Codex and OpenCode read `AGENTS.md`.

Agents follow a short workflow from those files and from the server itself:
`get_context` at the start of a task, `recall` before relying on an
assumption, `check_action` before risky commands, and `report` for
discoveries, decisions, corrections, lessons and checkpoints.

### From another machine

Turn on **Settings > Remote access**, then on the **Agents** page choose
"Another computer" and create a connection token. The token is shown once, can
be limited to one project, and can be revoked at any time. On the other
machine:

```bash
export REALMEMORY_TOKEN=rmt_...
claude mcp add --transport http realmemory 'http://your-host:9334/mcp/prj_xxxx?profile=maintainer' \
  --header "Authorization: Bearer $REALMEMORY_TOKEN"
```

A token gives access to the memory only, not to your code. The remote
listener speaks plain HTTP unless you give it a TLS certificate in Settings,
so use it on a network you trust or behind a TLS proxy or VPN.

### Older setup

The OpenCode plugin and the plain stdio server (`node dist/bin.js` with no
arguments) still work as before. They read and write the same database, so you
can move to the service at your own pace. See [AGENTS.md](./AGENTS.md#older-setup-plugin-and-stdio-server).

## The UI

The app is served by the service on your own machine only (127.0.0.1).

To open it from another device, forward the port, for example with
`tailscale serve --https=8333 http://127.0.0.1:9333`, and add the name you open
it under to `~/.config/opencode/realmemory.json`. Then run `realmemory restart`:

```json
{ "allowedHosts": ["my-box.tail1234.ts.net"] }
```

Anyone who can reach that address can read and change your memories, so only
forward it to a network you trust.

| | |
|---|---|
| The **Overview** is a brain where every light is one stored memory, placed by kind and project: blue for what happened, red for what is true, white for how to do things. Turn it, tap a light to read the memory, or ask a question to see which memories an agent would get, and why. A recall runs along the folds and turns them red. | <img src="./docs/screenshots/overview-kind.jpg" width="100%"/> |
| **Memories** is the bank they are kept in, one card per memory, newest on top. Turn it, pull a card out and tap it to read. Below it you can search, sort and filter everything. | <img src="./docs/screenshots/memories.jpg" width="100%"/> |
| **Projects** are planets: the more memories, the larger, with a ring once a project is set up. | <img src="./docs/screenshots/projects.jpg" width="100%"/> |
| **Knowledge** is what RealMemory works out by putting several things together: one cause that explains different things that went wrong, and what ends it. The same advice or error seen again and again doesn’t count. It keeps only what a memory backs, what it finds twice and what it can’t refute, and agents get it once two separate sessions are behind it. The moment something behind it is corrected, agents stop getting it, and at the next look it is reworded or dropped. You can say that something is wrong at any time, but you never have to approve anything. This needs a processing model. | <img src="./docs/screenshots/knowledge.jpg" width="100%"/> |
| **Agents** shows who is connected. The plug is in the socket while an agent is connected, and out when it is not. Pull it to cut that agent off from the memory, plug it back in to let it in again. | <img src="./docs/screenshots/agents.jpg" width="100%"/> |
| **Settings** is a switchboard, and its levers are the real switches. | <img src="./docs/screenshots/settings.jpg" width="100%"/> |
| The **Map** shows every memory as a cell, grouped by project. Zoom in to read them, search them, or press play to watch the brain grow from its first memory. When an agent gets a memory, a red wave leaves its cell. | <img src="./docs/screenshots/map.jpg" width="100%"/> |
| **Evaluations** run a set of test tasks twice, with memory off and with memory on, and show what improved and what got worse. The numbers in this picture are made up. | <img src="./docs/screenshots/learning-lab.jpg" width="100%"/> |
| Open any memory to **reinforce, weaken, link, archive or delete** it. Before deleting, it shows everything the delete will touch. | <img src="./docs/screenshots/purge-reach.jpg" width="100%"/> |

Every page has its own 3D picture, made of your own data, and you use the page
through it. **Learning** is a nerve cell with a knot for each mistake it learned
from. **Activity** has a lane for each thing agents do,
and **Memory health** is an hourglass that shows which memories are forgotten
first if nobody uses them. Every one of these also has ordinary buttons. Pictures
respect "reduce motion", and without 3D graphics you get a still one.

### Running an evaluation

Put a task file in `~/.config/realmemory/evals/`, then click **Run evaluation**
under Evaluations:

```json
{
  "name": "my-tasks",
  "version": "1",
  "cases": [
    {
      "id": "REL-01",
      "family": "Release safety",
      "title": "Migration order",
      "prompt": "We ship a schema change today. Do we deploy the API or run migrations first?",
      "rubric": { "mustInclude": ["migrations before deploying"] }
    }
  ]
}
```

Without an API key it uses a built-in test mode that answers only from the
memories it is given. That shows whether the right memories come back, not how
good a model is. With `summaryProvider` set in your config, it uses that model.

## Configuration

The service keeps its settings in `~/.config/realmemory/settings.json`
(`%APPDATA%\realmemory` on Windows, or `$REALMEMORY_HOME`), and you change them
in the app. On first start it copies the store path and embedding model from
an older `~/.config/opencode/realmemory.json`, so it opens the database you
already have.

The OpenCode plugin and the plain stdio server still read
`~/.config/opencode/realmemory.json`, or `.realmemory/config.json` in a
project:

```json
{
  "storagePath": "~/.opencode/realmemory/data.db",
  "embeddingModel": "Xenova/all-MiniLM-L6-v2",
  "decayHalfLifeDays": 90,
  "maxRecallResults": 5,
  "autoStartBrowser": true
}
```

Set `embeddingModel` to `null` for keyword search only. The full list of
options is in [AGENTS.md](./AGENTS.md#configuration).

## Use it as a library

```ts
import { MemoryStore, RecallEngine } from "realmemory";

const store = new MemoryStore({ storagePath: "./memories.db", embeddingModel: null });
await store.init();

await store.store({ content: "Use tabs, not spaces", type: "user_preference", scope: "global" });

const results = await new RecallEngine(store).recall({ query: "formatting", limit: 5 });
console.log(results.map((r) => r.memory.content));

await store.close();
```

More in [`examples/`](./examples).

## Contributing

```bash
npm install
npm test
```

[AGENTS.md](./AGENTS.md) explains how the code is laid out and the rules for
changing it. Changes are listed in [CHANGELOG.md](./CHANGELOG.md).

## License

MIT
