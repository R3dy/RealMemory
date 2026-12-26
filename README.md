<div align="center">

<img src="./ui/public/brand/realhax-app-icon.svg" alt="RealHax" width="64" height="64"/>

# RealMemory

Long-term memory for AI coding agents. Open source, from RealHax.

[![license](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](./LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18-131A20?style=flat-square)](https://nodejs.org)

</div>

<img src="./docs/screenshots/brain-studio.jpg" alt="Brain Studio, the RealMemory UI" width="100%"/>

Every new agent session starts from zero. RealMemory gives your agent a local
database of what it has learned: your preferences, facts about the codebase,
mistakes it made and how they were fixed. Relevant memories are pulled back in
automatically when they matter, and old ones fade out on their own.

It runs on your machine. The store is a SQLite file, embeddings come from a
small local model, and nothing is sent anywhere.

## What you get

- **Automatic recall.** Relevant memories are added to the agent's context at
  the start of a session and when your message matches something it knows.
- **Automatic capture.** Failed commands, config reads and lessons are saved
  as the agent works.
- **Ranking that ages.** Each memory has a weight from how recent, relevant,
  often used and trusted it is. Unused memories archive themselves.
- **Linked memories.** Memories can support, contradict, extend or be an
  exception to each other, and recall follows those links.
- **An MCP server**, so any MCP client can store and search the same memory.
- **A local UI** at `http://127.0.0.1:9333` to see what the agent remembers
  and fix it.

## Install

You need git and Node 18 or newer. RealMemory isn't on npm yet, so clone it.
There is no build step.

```bash
git clone https://github.com/R3dy/RealMemory.git ~/RealMemory
cd ~/RealMemory && npm install
```

Then connect your agent.

**Claude Code.** Add the MCP server for every project and install the skill
that tells Claude when to recall and when to store. Restart Claude Code.

```bash
claude mcp add --scope user realmemory -- node ~/RealMemory/dist/bin.js
mkdir -p ~/.claude/skills
cp -r ~/RealMemory/skills/realmemory ~/.claude/skills/
```

**OpenCode.** Add this to `opencode.json` and restart OpenCode. Use the full
path to your clone (run `pwd` in the folder).

```json
{
  "plugin": ["/home/you/RealMemory"],
  "mcp": {
    "realmemory": {
      "type": "local",
      "command": ["node", "/home/you/RealMemory/dist/bin.js"]
    }
  },
  "skills": ["/home/you/RealMemory/skills"]
}
```

The plugin recalls and captures automatically, the MCP entry adds the tools,
and the skills teach the agent to use them. The store is created at
`~/.opencode/realmemory/data.db`. Installing the plugin from a git URL
(`realmemory@git+https://...`) fails on current OpenCode, so use the local
path.

**Any other MCP client** (Cursor, Windsurf, Claude Desktop and others). Point
it at the server with the full path to your clone:

```json
{
  "mcpServers": {
    "realmemory": {
      "command": "node",
      "args": ["/home/you/RealMemory/dist/bin.js"]
    }
  }
}
```

## The UI

It opens on your own machine only and starts with the server. Turn it off with
`"autoStartBrowser": false` or `--no-browser`.

| | |
|---|---|
| **Brain Studio** shows your memory by kind: experiences, facts, how-tos and what's in the agent's context right now. Click **Trace a recall** to see exactly which memories a question would pull up, and why. | <img src="./docs/screenshots/recall-trace.jpg" width="100%"/> |
| **Knowledge Forge** turns related experiences into a rule you can review. You see the sources it came from and anything that contradicts it, and nothing is used until you promote it. | <img src="./docs/screenshots/knowledge-forge.jpg" width="100%"/> |
| **Learning Lab** runs a set of test tasks twice, with memory off and with memory on, and shows what improved and what got worse. | <img src="./docs/screenshots/learning-lab.jpg" width="100%"/> |
| Open any memory to **reinforce, weaken, link, archive or delete** it. Before deleting, it shows everything the delete will touch. | <img src="./docs/screenshots/purge-reach.jpg" width="100%"/> |

The older views are still there under Records: a searchable memory list, a 3D
map of memories by topic, a live event feed and a health report.

### Running an evaluation

Put a task file in `~/.config/realmemory/evals/`, then click **Run evaluation**
in the Learning Lab:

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

Optional. Put a JSON file at `~/.config/opencode/realmemory.json`, or
`.realmemory/config.json` in a project to override it there:

```json
{
  "storagePath": "~/.opencode/realmemory/data.db",
  "embeddingModel": "Xenova/all-MiniLM-L6-v2",
  "decayHalfLifeDays": 30,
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
