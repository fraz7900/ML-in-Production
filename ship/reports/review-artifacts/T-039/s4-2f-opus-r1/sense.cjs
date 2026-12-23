// Review scratch: do my walks and my rebuilt-screen probe notice deliberate faults? One jest worker, 120 walks each.
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const copy = path.join(__dirname, "probe");
const walkFile = path.join(copy, "__tests__/my-walk.test.ts");
const walk = readFileSync(walkFile, "utf8");
writeFileSync(walkFile, walk.replace("from + 1500", "from + 120"));
const faults = [
  ["none", null],
  ["memory for one panel only", "dev/callMemory.ts", "memories.get(runtime) ?? ", ""],
  ["the count never falls", "dev/callMemory.ts", "  memory.blocking -= 1;\n", ""],
  ["the report forgets the call", "dev/harnessReport.ts", "states.get(controller) ?? ", ""],
  ["no end in the background", "dev/HarnessCall.tsx", '    if (AppState.currentState === "background") return end();\n', ""],
  ["a failure counts as confirmed", "dev/callMemory.ts", 'memory.block = "failed";', 'memory.block = "confirmed";'],
];
for (const [name, file, from, to] of faults) {
  const target = file === null ? null : path.join(copy, file);
  const original = target === null || target === undefined ? null : readFileSync(target, "utf8");
  if (original !== null) {
    if (!original.includes(from)) throw new Error(name);
    writeFileSync(target, original.replace(from, () => to));
  }
  const result = spawnSync(path.join(__dirname, "node_modules/.bin/jest"), ["--config", "../probe.jest.json", "--forceExit", "--silent", "my-walk", "my-state"], { cwd: copy, encoding: "utf8", timeout: 60_000 });
  if (original !== null) writeFileSync(target, original);
  const text = `${result.stdout}${result.stderr}`;
  const kinds = new Set([...text.matchAll(/seed \d+ [ab]: (.{0,70})/g)].map((match) => match[1]));
  const failed = new Set([...text.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]));
  console.log(`${name}: exit ${result.status} | ${[...failed].join(" | ")} | ${[...kinds].slice(0, 4).join(" ; ")}`);
}
writeFileSync(walkFile, walk);
