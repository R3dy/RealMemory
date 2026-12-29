// Bundles the TypeScript learning core for the bench scripts, which run it as is.
import { build } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Import modules from src/, given as `{ name: "path/from/src" }`. */
export async function loadCore(modules) {
  const contents = Object.entries(modules)
    .map(([name, path]) => `export * as ${name} from ${JSON.stringify(join(root, "src", path))};`)
    .join("\n");
  const out = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    logLevel: "error",
    platform: "node",
    format: "esm",
    external: ["better-sqlite3", "@huggingface/transformers"],
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  const file = join(mkdtempSync(join(tmpdir(), "realmemory-core-")), "core.mjs");
  writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}
