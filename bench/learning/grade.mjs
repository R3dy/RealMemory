// Runs in its own process under node's permission model: calls the function
// the agent wrote and prints what it did. It never sees the expected values.
import { pathToFileURL } from "node:url";
const [file, fn, calls] = process.argv.slice(2);
const revive = (v) => {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === "object") return v.$date ? new Date(`${v.$date}T00:00:00Z`) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  return v;
};
const out = [];
let f;
try {
  const m = await import(pathToFileURL(file).href);
  f = m[fn] ?? m.default?.[fn] ?? m.default;
} catch (e) {
  f = () => { throw new Error(`could not load the module: ${e.message}`); };
}
for (const args of JSON.parse(calls)) {
  try {
    out.push({ value: await f(...revive(args)) });
  } catch (e) {
    out.push({ threw: true, code: e?.code, message: String(e?.message ?? e).slice(0, 200) });
  }
}
process.stdout.write(`\n@@${JSON.stringify(out)}`);
