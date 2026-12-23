// Review scratch: does the obvious repair of F-T-039-1121 turn its probe green and keep the slice's own tests green? Works in copy0 only.
const { readFileSync, writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const copy = path.join(__dirname, "copy0");
const panel = path.join(copy, "dev/callPanel.ts");
const probe = readFileSync(path.join(__dirname, "call.probe.test.ts"), "utf8").replaceAll("../../projects/yaarian/apps/mobile/", "../");
writeFileSync(path.join(copy, "__tests__/zz-fix.test.ts"), probe);
const original = readFileSync(panel, "utf8");
const from = 'canCall: call.phase === "idle" && handler() !== undefined';
if (!original.includes(from)) throw new Error("line not found");
writeFileSync(panel, original.replace(from, 'canCall: (call.phase === "idle" || (call.phase === "ended" && !call.overlay)) && handler() !== undefined'));
const run = spawnSync(path.resolve(__dirname, "node_modules/.bin/jest"), ["--config", path.join(__dirname, "copy0.jest.json"), "--verbose", "-t", "1121|from Call to End|nobody answers|after a block", "zz-fix", "t039-s4-2a-call"], { cwd: copy, encoding: "utf8", timeout: 60_000 });
writeFileSync(panel, original);
console.log(`${run.stdout}${run.stderr}`.split("\n").filter((line) => /✓|✕|^Tests:/.test(line)).join("\n"));
