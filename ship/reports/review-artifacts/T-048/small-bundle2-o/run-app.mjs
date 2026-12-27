// Review only: node run-app.mjs <mine|own> <path regex> <fault>... ; one after the other, one worker, --no-cache, whole log kept.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
const here = import.meta.dirname;
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [side, pattern, only, ...faults] = process.argv.slice(2);
const read = () => (existsSync(path.join(here, "marks.txt")) ? readFileSync(path.join(here, "marks.txt"), "utf8") : "");
for (const fault of faults) {
  const before = read().length;
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "jest.config.cjs"), "--runInBand",
    "--no-cache", "--clearMocks", "--forceExit", "--verbose", `--testPathPatterns=${pattern}`, ...(only === "all" ? [] : ["-t", only])],
  { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: fault, OWN: side === "mine" ? "0" : "1", ASTRA: side === "astra" ? "1" : "0" }, maxBuffer: 1 << 28 });
  const all = `${done.stdout}\n${done.stderr}`;
  writeFileSync(path.join(here, `app-${side}-${fault}.log`), all);
  const added = read().slice(before).split("\n");
  const lines = all.split("\n");
  console.log(`== ${side} ${fault}: put ${added.filter((m) => m === `put ${fault}`).length}, ran ${added.filter((m) => m === `ran ${fault}`).length}; ${lines.find((l) => l.startsWith("Tests:")) ?? "NO RESULT"}`);
  for (const line of lines) if (/^\s+● .*/.test(line) ||/^\s*(NOTE|after stale|during retry|drain retry|started toBox|attempt sends)/.test(line) || /failed to run/.test(line)) console.log(line.slice(0, 260));
}
