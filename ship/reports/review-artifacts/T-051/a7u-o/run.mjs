// Review only: node run.mjs <log name> <path regex>  -> one worker, whole log kept, short output.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [name, pattern] = process.argv.slice(2);
const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "jest.config.js"), "--runInBand", "--forceExit", "--testTimeout=120000", "--verbose", `--testPathPatterns=${pattern}`], { cwd: app, encoding: "utf8", env: process.env, maxBuffer: 1 << 28 });
const all = `${done.stdout}\n${done.stderr}`;
writeFileSync(path.join(here, `log-${name}.txt`), all);
const keep = all.split("\n").filter((line) => line.trim() !== "" && !/^\s+at |^\s*>?\s*\d+ \||^\s+\|/.test(line) && !/console\.log$/.test(line));
console.log(keep.map((line) => line.slice(0, 300)).slice(0, 170).join("\n"));
