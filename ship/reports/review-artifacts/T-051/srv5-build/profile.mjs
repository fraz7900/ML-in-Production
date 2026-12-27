// Usage: node profile.mjs <path of lock-sites.ts>. Time per scan of the production sources, then where the time goes.
import { readdirSync, readFileSync } from "node:fs";
import { Session } from "node:inspector/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const { s0Violations } = await import(resolve(process.argv[2]));
const production = () => new Map(readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${src}${entry}`, "utf8")]));
const sources = production();
let began = performance.now();
s0Violations(sources);
console.log(`files ${sources.size}, ${[...sources.values()].join("").length} chars; first scan ${Math.round(performance.now() - began)} ms`);
const session = new Session();
session.connect();
await session.post("Profiler.enable");
await session.post("Profiler.start");
began = performance.now();
for (let n = 0; n < 10; n++) s0Violations(production());
console.log(`later scans ${Math.round((performance.now() - began) / 10)} ms each`);
const { profile } = await session.post("Profiler.stop");
const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
const own = new Map();
profile.samples.forEach((id, i) => {
  const { functionName, url, lineNumber } = nodes.get(id).callFrame;
  const name = `${functionName || "(anonymous)"} ${url.split("/").pop()}:${lineNumber + 1}`;
  own.set(name, (own.get(name) ?? 0) + (profile.timeDeltas[i] ?? 0));
});
const total = [...own.values()].reduce((sum, t) => sum + t, 0);
for (const [name, t] of [...own].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`${(100 * t / total).toFixed(1)} % ${name}`);
