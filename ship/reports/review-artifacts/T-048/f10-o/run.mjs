// Review only: node run.mjs <own|app> <test path regex> <fault>...; one run after the other, one worker, no cache, whole log kept.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [side, pattern, ...faults] = process.argv.slice(2);
const marksFile = path.join(here, "marks.txt");
const marks = () => (existsSync(marksFile) ? readFileSync(marksFile, "utf8").split("\n") : []);
for (const fault of faults) {
  const before = marks().length;
  const args = ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--clearMocks", "--forceExit", "--verbose", `--testPathPatterns=${pattern}`];
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), args, { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: fault, APPSIDE: side === "app" ? "1" : "0" }, maxBuffer: 1 << 28 });
  const all = `${done.stdout}\n${done.stderr}`;
  writeFileSync(path.join(here, `log-${side}-${fault}.txt`), all);
  const added = marks().slice(Math.max(0, before - 1)).filter((line) => line !== "");
  const lines = all.split("\n");
  console.log(`== ${side} ${fault}: put ${added.filter((m) => m.startsWith("put ")).length}, ran ${added.filter((m) => m.startsWith("ran ")).length}; ${lines.find((l) => l.startsWith("Tests:")) ?? "NO RESULT"}`);
  for (const line of lines) if (/^\s+[✕✓]/.test(line) && (side === "own" || /✕/.test(line))) console.log(line);
  for (const line of lines) if (/^\s*(NOTE|●.*failed to run|Error:)/.test(line)) console.log(line.slice(0, 300));
}
