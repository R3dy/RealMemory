import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";

/** A coding agent RealMemory has connection settings for. */
export type ClientId = "claude-code" | "codex" | "opencode" | "cursor" | "other";

/** Copy-paste settings for one client. */
export interface ClientSnippet {
  client: ClientId;
  label: string;
  /** Where the settings go. */
  where: string;
  /** Shell command or file content. */
  code: string;
  language: "bash" | "toml" | "json";
  /** How the client loads AGENTS.md / SOUL.md. */
  instructions: string;
}

/** The path of `dist/bin.js` in this install, used in local connection commands. */
export function binPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(here, "bin.js"), join(here, "..", "bin.js"), join(here, "..", "..", "dist", "bin.js")]) {
    if (existsSync(p)) return p;
  }
  return join(here, "bin.js");
}

const INSTRUCTIONS: Record<ClientId, string> = {
  "claude-code":
    "Claude Code reads CLAUDE.md, not AGENTS.md. Onboarding adds `@AGENTS.md` and `@SOUL.md` imports to CLAUDE.md. Claude Code also shows the server's workflow instructions to the model.",
  codex: "Codex reads AGENTS.md from the repository on its own. AGENTS.md points to SOUL.md, and get_context returns the same profile, so nothing else is needed.",
  opencode: 'OpenCode reads AGENTS.md on its own. To load SOUL.md as well, add "instructions": ["SOUL.md"] to opencode.json.',
  cursor: "Cursor reads AGENTS.md in the project root. SOUL.md is referenced from it and returned by get_context.",
  other: "Point the client at AGENTS.md if it does not read it on its own. The workflow is also sent as MCP server instructions.",
};

function q(s: string): string {
  return /^[A-Za-z0-9_./:@=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Settings for an agent on this machine. They run the stdio bridge
 * (`realmemory mcp`), which needs no secret in the client's config (it reads
 * the local token from your home folder), starts RealMemory if it is stopped,
 * and works out the project from the folder the agent runs in
 * (`.realmemory/project.json`, then the git remote). `--project` pins it.
 */
export function localSnippets(opts: { projectId?: string; profile?: string; pin?: boolean }): ClientSnippet[] {
  const bin = binPath();
  const args = [bin, "mcp", ...(opts.pin && opts.projectId ? ["--project", opts.projectId] : []), ...(opts.pin && opts.profile ? ["--profile", opts.profile] : [])];
  const scope = opts.pin ? "local" : "user";
  return [
    {
      client: "claude-code",
      label: "Claude Code",
      where: opts.pin ? "Run in the project folder (saved for this folder only)" : "Run once (works in every onboarded project)",
      code: `claude mcp add --scope ${scope} realmemory -- node ${args.map(q).join(" ")}`,
      language: "bash",
      instructions: INSTRUCTIONS["claude-code"],
    },
    {
      client: "codex",
      label: "Codex",
      where: "~/.codex/config.toml",
      code: `[mcp_servers.realmemory]\ncommand = "node"\nargs = [${args.map((a) => JSON.stringify(a)).join(", ")}]`,
      language: "toml",
      instructions: INSTRUCTIONS.codex,
    },
    {
      client: "opencode",
      label: "OpenCode",
      where: "opencode.json (project) or ~/.config/opencode/opencode.json",
      code: JSON.stringify({ $schema: "https://opencode.ai/config.json", mcp: { realmemory: { type: "local", command: ["node", ...args], enabled: true } }, instructions: ["SOUL.md"] }, null, 2),
      language: "json",
      instructions: `${INSTRUCTIONS.opencode} Recent OpenCode docs nest servers under "mcp.servers"; if yours does, move the realmemory entry there.`,
    },
    {
      client: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json or .cursor/mcp.json",
      code: JSON.stringify({ mcpServers: { realmemory: { command: "node", args } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.cursor,
    },
    {
      client: "other",
      label: "Any MCP client",
      where: "The client's MCP settings (stdio)",
      code: JSON.stringify({ mcpServers: { realmemory: { command: "node", args } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.other,
    },
  ];
}

/**
 * Settings for an agent on another machine. They talk MCP over HTTP straight
 * to the remote listener and send a connection token from the
 * `REALMEMORY_TOKEN` environment variable, so the token never sits in a
 * committed file. Nothing has to be installed on the other machine.
 */
export function remoteSnippets(opts: { baseUrl: string; projectId: string; profile?: string | null }): ClientSnippet[] {
  const url = `${opts.baseUrl.replace(/\/+$/, "")}/mcp/${opts.projectId}${opts.profile ? `?profile=${encodeURIComponent(opts.profile)}` : ""}`;
  return [
    {
      client: "claude-code",
      label: "Claude Code",
      where: "Run in the project folder after `export REALMEMORY_TOKEN=...`",
      code: `claude mcp add --transport http realmemory ${q(url)} --header "Authorization: Bearer $REALMEMORY_TOKEN"`,
      language: "bash",
      instructions: INSTRUCTIONS["claude-code"],
    },
    {
      client: "codex",
      label: "Codex",
      where: "~/.codex/config.toml (set REALMEMORY_TOKEN in the environment Codex starts from)",
      code: `[mcp_servers.realmemory]\nurl = ${JSON.stringify(url)}\nbearer_token_env_var = "REALMEMORY_TOKEN"`,
      language: "toml",
      instructions: INSTRUCTIONS.codex,
    },
    {
      client: "opencode",
      label: "OpenCode",
      where: "opencode.json (set REALMEMORY_TOKEN in the environment)",
      code: JSON.stringify(
        { $schema: "https://opencode.ai/config.json", mcp: { realmemory: { type: "remote", url, oauth: false, headers: { Authorization: "Bearer {env:REALMEMORY_TOKEN}" } } }, instructions: ["SOUL.md"] },
        null,
        2,
      ),
      language: "json",
      instructions: `${INSTRUCTIONS.opencode} Recent OpenCode docs nest servers under "mcp.servers"; if yours does, move the realmemory entry there.`,
    },
    {
      client: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json (set REALMEMORY_TOKEN in the environment)",
      code: JSON.stringify({ mcpServers: { realmemory: { url, headers: { Authorization: "Bearer ${env:REALMEMORY_TOKEN}" } } } }, null, 2),
      language: "json",
      instructions: INSTRUCTIONS.cursor,
    },
    {
      client: "other",
      label: "Any MCP client",
      where: "Streamable HTTP endpoint",
      code: `URL:    ${url}\nHeader: Authorization: Bearer <your connection token>`,
      language: "bash",
      instructions: INSTRUCTIONS.other,
    },
  ];
}
