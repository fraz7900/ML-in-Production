// Review only: node run.mjs <log name> <path regex> [test name regex]; one worker, no cache, whole log kept, short output. FAULT and APPSIDE as in jest.config.js.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [name, pattern, only] = process.argv.slice(2);
const args = ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--clearMocks", "--forceExit", "--testTimeout=60000", "--verbose", `--testPathPatterns=${pattern}`];
if (only !== undefined) args.push(`--testNamePattern=${only}`);
const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), args, { cwd: app, encoding: "utf8", env: process.env, maxBuffer: 1 << 28 });
const all = `${done.stdout}\n${done.stderr}`;
writeFileSync(path.join(here, `log-${name}.txt`), all);
const keep = all.split("\n").filter((line) => line.trim() !== "" && !/^\s+at |^\s*>?\s*\d+ \||^\s+\|/.test(line) && !/console\.log$/.test(line) && !/skipped /.test(line));
console.log(keep.map((line) => line.slice(0, 420)).slice(0, 150).join("\n"));
