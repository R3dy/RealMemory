# Running the UI on its own

The UI normally starts with the MCP server at `http://127.0.0.1:9333`. To run
it by itself, for example against a store another process is using:

```bash
npx realmemory-mcp --ui            # port 9333
npx realmemory-mcp --ui=9400       # another port
npx realmemory-mcp --ui --port=9400
```

It prints the address when it is ready:

```
[realmemory] UI server listening on http://127.0.0.1:9333
```

Notes:

- It only listens on `127.0.0.1`.
- `--ui` and the stdio MCP server don't run in the same process. Run
  `realmemory-mcp` for MCP and `realmemory-mcp --ui` in another terminal.
- Both read the same database (`~/.opencode/realmemory/data.db` by default).
  SQLite WAL mode lets them run side by side.
- Changes made in the UI (reinforce, archive, delete, promote a rule) are
  written to the store and logged. See the README for what each screen does.
