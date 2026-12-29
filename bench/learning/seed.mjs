// Builds the starting brain (settings, database, project files) that every
// arm copies. Uses the given checkout's own code, bundled from its src/.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SEED } from "./seed-memories.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const MODEL = "Xenova/all-MiniLM-L6-v2";

/** @returns {Promise<{ projectId: string }>} */
export async function seedBrain({ src, home, project, modelCache }) {
  mkdirSync(home, { recursive: true });
  mkdirSync(join(project, "src"), { recursive: true });
  process.env.REALMEMORY_HOME = home;
  if (modelCache && existsSync(join(modelCache, MODEL))) cpSync(join(modelCache, MODEL), join(home, MODEL), { recursive: true });
  const tmp = mkdtempSync(join(here, "..", "..", "node_modules", ".bench-"));
  try {
    const entry = join(tmp, "entry.ts");
    const q = (p) => JSON.stringify(join(resolve(src), p));
    writeFileSync(entry, `export { MemoryStore } from ${q("store")};\nexport { createProject, upsertProfile } from ${q("service/projects")};\nexport { previewInstructionFiles, writeInstructionFiles } from ${q("service/onboarding")};\n`);
    await build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", packages: "external", outfile: join(tmp, "m.mjs"), logLevel: "error" });
    const m = await import(pathToFileURL(join(tmp, "m.mjs")).href);
    const root = new m.MemoryStore({ storagePath: join(home, "data.db"), embeddingModel: MODEL, browseAllProjects: true, autoStartBrowser: false });
    await root.init();
    const db = root.connection();
    const p = m.createProject(db, { name: "parcelworks", kind: "codebase", purpose: "A small JavaScript library behind a parcel tracking product.", rootPath: project });
    m.upsertProfile(db, p.id, { slug: "maintainer", name: "Maintainer", role: "You maintain this library.", principles: [], preferences: [] });
    const store = root.forProject(p.id);
    for (const [type, content] of SEED) await store.store({ type, content, confidence: 0.6 });
    // The files the product's own onboarding writes, unedited.
    const brain = { brainId: "brn_bench", brainName: "bench brain" };
    const { files } = await m.previewInstructionFiles(root, p.id, "maintainer", brain);
    m.writeInstructionFiles(root, p.id, files.map((f) => ({ name: f.name, content: f.proposed })), brain, "maintainer");
    await root.close();
    writeFileSync(join(project, "package.json"), JSON.stringify({ name: "parcelworks", version: "1.0.0", type: "module", private: true }, null, 2) + "\n");
    writeFileSync(join(project, "README.md"), "# parcelworks\n\nHelpers for the parcel tracker. One exported function per file in `src/`.\nCI runs the tests on every pull request.\n");
    writeFileSync(join(project, "src", "slug.js"), "// Turns a label into a URL slug.\nexport function slug(label) {\n  return label.trim().toLowerCase().replace(/\\s+/g, \"-\");\n}\n");
    return { projectId: p.id };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
