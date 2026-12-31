// Refreshes tools/undead-punks/awake.json: which Undead Punks are awake, up to the newest settled block.
// Run from the repo root: node .github/undead-punks/awake.mjs
import { readFileSync, writeFileSync } from "node:fs";
const FILE = "tools/undead-punks/awake.json";
const seed = JSON.parse(readFileSync(FILE, "utf8"));
globalThis.localStorage = { getItem: () => null, setItem: (_, v) => (globalThis.kept = JSON.parse(v)) };
const web = globalThis.fetch;
globalThis.fetch = (u, o) => (String(u).startsWith("file:") ? Promise.resolve(new Response(JSON.stringify(seed))) : web(u, o));
globalThis.location = { hostname: "", search: "" };
const { loadWakes } = await import("../../tools/undead-punks/agents.js");
await loadWakes(); // throws, and changes nothing, if any part can't be read
if (globalThis.kept) {
  const { block, awake } = globalThis.kept;
  writeFileSync(FILE, `{"block":${block},"awake":[\n${awake.map((w) => JSON.stringify(w)).join(",\n")}\n]}\n`);
  console.log(`block ${block}, ${awake.length} awake (${awake.length - seed.awake.length} new)`);
}
