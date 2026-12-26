// Runs the planted faults one after the other (one test run at a time, one worker) and says which tests turn red.
// Usage, from the backend folder: node ../../../../data/f1f6-opus/run-faults.mjs [fault ...]
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const loadedFile = join(here, "faults-loaded.txt");
const result = join(here, "faults-result.txt");
const APP = ["src/safety/erase/loop", "src/safety/erase/closings", "src/calls-must-end-app", "src/settings-list", "src/events-stop", "src/config.test"];
const ERASE = ["src/safety/erase"];
const wanted = process.argv.slice(2);
if (wanted.length === 0) writeFileSync(result, "");
for (const id of wanted.length > 0 ? wanted : Object.keys(FAULTS)) {
  const file = FAULTS[id].file;
  const tests = ["app.ts", "config.ts", "index.ts"].includes(file) ? APP : ERASE;
  const before = existsSync(loadedFile) ? readFileSync(loadedFile, "utf8").length : 0;
  const run = spawnSync(process.execPath, ["../../node_modules/vitest/vitest.mjs", "run", "--config", join(here, "vitest.config.mjs"), ...tests],
    { env: { ...process.env, FAULT: id }, encoding: "utf8", timeout: 120_000 });
  const loaded = existsSync(loadedFile) && readFileSync(loadedFile, "utf8").slice(before).includes(id);
  const out = run.stdout + run.stderr;
  const red = [...new Set([...out.matchAll(/FAIL\s+(\S+) > (.*)/g)].map((m) => `${m[1].split("/").at(-1)} > ${m[2].slice(0, 110)}`))];
  const totals = /Tests\s+(.*)/.exec(out)?.[1] ?? `no result, exit ${run.status}`;
  appendFileSync(result, `${id}: ${!loaded ? "VOID" : red.length ? "NOTICED" : "UNNOTICED"} loaded=${loaded} ${totals}\n${red.map((r) => `    ${r}\n`).join("")}`);
}
appendFileSync(result, "END\n");
