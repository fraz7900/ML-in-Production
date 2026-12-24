// Review scratch: four more breakages, one per copy run. Usage: node mutate2.cjs <0|1>
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const half = Number(process.argv[2]);
const copy = path.join(__dirname, `copy${half}`);
const all = [
  ["1545 the report belongs to the screen", "dev/HarnessCall.tsx", 'scope.owned("harness-report", () => {', 'return ((_key: string, make: () => { close: () => void }) => make().close)("harness-report", () => {'],
  ["1545 the last reading is dropped after the session", "dev/harnessReport.ts", "if (last || !stopped) write", "if (!stopped) write"],
  ["1550 a gone panel's call() only", "dev/callPanel.ts", "    if (retired() || mine <= known) return;", "    if (mine <= known) return;"],
  ["1521 a confirmed Block keeps its entry", "dev/callMemory.ts", 'if (!memory.stale && memory.block !== "confirmed") return;', "if (!memory.stale) return;"],
];
for (const [index, [name, file, from, to]] of all.entries()) {
  if (index % 2 !== half) continue;
  const target = path.join(copy, file);
  const original = readFileSync(target, "utf8");
  if (!original.includes(from)) { console.log(`NOT APPLIED ${name}`); continue; }
  writeFileSync(target, original.replace(from, () => to));
  const result = spawnSync(path.join(__dirname, "node_modules/.bin/jest"), ["--config", `../copy${half}.jest.json`, "--cacheDirectory", path.join(__dirname, "caches", `more${index}`), "--forceExit", "t039-s4-2f-screen", "t039-s4-2a-wiring", "t039-s4-2b-report"], { cwd: copy, encoding: "utf8", timeout: 60_000 });
  writeFileSync(target, original);
  const failed = [...`${result.stdout}${result.stderr}`.matchAll(/^  ● (.+)$/gm)].map((match) => match[1]);
  console.log(`${result.status === 0 ? "GREEN (not noticed)" : result.status === null ? "NO RESULT" : "red"}  ${name}  ${[...new Set(failed)].slice(0, 2).join(" | ").slice(0, 200)}`);
}
