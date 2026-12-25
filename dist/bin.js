#!/usr/bin/env node
import {
  startBrowserServer,
  startMcpServer
} from "./chunk-ZWAQOALL.js";
import {
  printDoctorTable
} from "./chunk-AJ4CSQNT.js";
import {
  resetAffect
} from "./chunk-UJBYGW3C.js";
import {
  MemoryStore,
  NOISE_LABELS,
  loadConfig
} from "./chunk-ZC4CWNN5.js";
import "./chunk-KBPDWWWR.js";
import {
  TRAITS_META_KEY,
  parseResetScope,
  resetTraits
} from "./chunk-5H4UUIRU.js";
import "./chunk-B5S5KXU7.js";

// src/clean-noise.ts
var CLEAN_NOISE_MARK = "clean-noise";
var EXAMPLES_PER_KIND = 3;
async function cleanNoise(store, opts) {
  const write = opts.write ?? ((line) => console.log(line));
  if (opts.dbPath) write(`Database: ${opts.dbPath}`);
  const total = await store.count();
  const noise = await store.findNoise();
  if (noise.length === 0) {
    write(`No noise found in ${total} active memories.`);
    return { found: 0, archived: 0 };
  }
  const percent = Math.round(100 * noise.length / total);
  write(`${noise.length} of ${total} active memories (${percent}%) are noise written by older versions:`);
  const byKind = /* @__PURE__ */ new Map();
  for (const n of noise) byKind.set(n.kind, [...byKind.get(n.kind) ?? [], n]);
  for (const [kind, rows] of [...byKind].sort((a, b) => b[1].length - a[1].length)) {
    write("");
    write(`  ${rows.length} \xD7 ${NOISE_LABELS[kind]}`);
    for (const { memory } of rows.slice(0, EXAMPLES_PER_KIND)) {
      write(`      [${memory.weight.toFixed(2)}] ${memory.content.replace(/\s+/g, " ").slice(0, 100)}`);
    }
    if (rows.length > EXAMPLES_PER_KIND) write(`      \u2026 and ${rows.length - EXAMPLES_PER_KIND} more`);
  }
  write("");
  if (!opts.apply) {
    write("Dry run: nothing was changed. Re-run with --clean-noise --apply to archive these rows.");
    return { found: noise.length, archived: 0 };
  }
  const archived = await store.archiveMany(noise.map((n) => n.memory.id), CLEAN_NOISE_MARK);
  write(`Archived ${archived} rows. ${total - archived} active memories remain. Nothing was deleted; to undo:`);
  write(
    `  sqlite3 ${opts.dbPath ?? "<database>"} "UPDATE memories SET status='active' WHERE status='archived' AND json_extract(metadata,'$.archivedBy')='${CLEAN_NOISE_MARK}'"`
  );
  return { found: noise.length, archived };
}

// src/bin.ts
function parseArgs(argv) {
  let ui2 = false;
  let port2 = 9333;
  let noBrowser2 = false;
  let doctor2 = false;
  let resetSelf2 = null;
  let clean = false;
  let apply = false;
  for (const a of argv.slice(2)) {
    if (a === "--ui") {
      ui2 = true;
    } else if (a.startsWith("--ui=")) {
      ui2 = true;
      const p = Number.parseInt(a.slice(5), 10);
      if (!Number.isNaN(p)) port2 = p;
    } else if (a.startsWith("--port=")) {
      const p = Number.parseInt(a.slice(7), 10);
      if (!Number.isNaN(p)) port2 = p;
    } else if (a === "--no-browser") {
      noBrowser2 = true;
    } else if (a === "--doctor") {
      doctor2 = true;
    } else if (a === "--clean-noise") {
      clean = true;
    } else if (a === "--apply") {
      apply = true;
    }
  }
  resetSelf2 = parseResetScope(argv);
  return { ui: ui2, port: port2, noBrowser: noBrowser2, doctor: doctor2, resetSelf: resetSelf2, cleanNoise: clean ? { apply } : null };
}
var { ui, port, noBrowser, doctor, resetSelf, cleanNoise: cleanNoiseMode } = parseArgs(process.argv);
if (resetSelf) {
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(async () => {
    const scope = resetSelf;
    let report = [];
    if (scope === "traits" || scope === "all") {
      const before = await store.getMeta(TRAITS_META_KEY);
      const after = await resetTraits(store);
      report.push(
        `traits: reset to baseline ${JSON.stringify(after)}` + (before ? ` (was ${before})` : " (was baseline \u2014 no-op)")
      );
      try {
        await store.store({
          content: `I reset my trait vector to baseline (${scope}). ${before ? "Previous traits were drifted." : "No prior drift existed."}`,
          type: "self_model",
          scope: "project",
          confidence: 0.7,
          tags: ["self-episode", "reset-self", scope],
          metadata: {
            category: "commitment",
            scope,
            before: before ?? null,
            after,
            source: "reset-self"
          }
        });
      } catch {
      }
    }
    if (scope === "affect" || scope === "all") {
      try {
        const before = await store.getMeta("affect:v1");
        await resetAffect(store);
        report.push(
          `affect: reset to empty${before ? ` (was ${before.length} bytes)` : " (was empty \u2014 no-op)"}`
        );
      } catch {
        report.push("affect: reset attempted (non-fatal)");
      }
    }
    if (scope === "identity" || scope === "all") {
      try {
        const archived = await store.archiveByType("self_model");
        report.push(
          `identity: archived ${archived} self_model memories`
        );
      } catch {
        report.push("identity: reset attempted (store method missing \u2014 non-fatal)");
      }
    }
    for (const line of report) {
      console.log(`[realmemory reset-self] ${line}`);
    }
    return store.close();
  }).then(() => {
    process.exit(0);
  }).catch((err) => {
    console.error(
      `realmemory reset-self: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (cleanNoiseMode) {
  const config = { ...loadConfig(), embeddingModel: null };
  const store = new MemoryStore(config);
  store.init().then(() => cleanNoise(store, { ...cleanNoiseMode, dbPath: config.storagePath })).then(() => store.close()).then(() => {
    process.exit(0);
  }).catch((err) => {
    console.error(
      `realmemory clean-noise: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (doctor) {
  let exitCode = 0;
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(() => printDoctorTable(store)).then((code) => {
    exitCode = code;
    return store.close();
  }).then(() => {
    process.exit(exitCode);
  }).catch((err) => {
    console.error(
      `realmemory doctor: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
} else if (ui) {
  const config = loadConfig();
  const store = new MemoryStore(config);
  store.init().then(() => startBrowserServer(store, { port })).catch((err) => {
    console.error("[realmemory] UI server failed to start:", err);
    process.exit(1);
  });
} else if (noBrowser) {
  startMcpServer(
    { ...loadConfig(), autoStartBrowser: false },
    { ownLifecycle: true }
  ).catch((err) => {
    console.error("[realmemory] MCP server failed to start:", err);
    process.exit(1);
  });
} else {
  startMcpServer(void 0, { ownLifecycle: true }).catch((err) => {
    console.error("[realmemory] MCP server failed to start:", err);
    process.exit(1);
  });
}
export {
  parseArgs
};
