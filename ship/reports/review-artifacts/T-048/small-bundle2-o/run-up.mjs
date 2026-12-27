// Review only: node run-up.mjs <case>...; a case is FILE:LIMIT:AT[:both]. Two workers, each its own vitest with one worker, no module cache.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
const here = import.meta.dirname;
const yaarian = path.resolve(here, "../../projects/yaarian");
const queue = process.argv.slice(2);
const run = (name) => new Promise((resolve, reject) => {
  const [FILE, LIMIT, AT, both] = name.split(":");
  const child = spawn(path.join(yaarian, "node_modules/.bin/vitest"), ["run", "--root", path.join(yaarian, "services/backend"), "--maxWorkers=1",
    "--no-fsModuleCache", "--reporter=verbose", "--config", path.join(here, "up.config.mjs"), "src/upgrade.test.ts", "-t", both ? "where the answer never goes out" : "no answer at all"],
  { cwd: yaarian, env: { ...process.env, FILE, LIMIT, AT, NO_COLOR: "1", DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_smallb2o_test" } });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { log += chunk; });
  child.on("error", reject);
  child.on("close", (status) => {
    writeFileSync(path.join(here, `up-${name.replaceAll(":", "_")}.log`), log);
    const loaded = log.includes(`TEST ${FILE} ${AT}`) && (LIMIT === "" || (log.includes(`FAULT ${LIMIT}`) && log.includes(`ARMED ${LIMIT}`))) && (AT === "" || AT === "lost" || log.includes(`STALLED ${AT}`));
    const said = [...new Set(log.split("\n").filter((line) => /^(LIVED|MEASURED|CALL|AssertionError|Error)|^\s+Tests /.test(line)).map((line) => line.trim().slice(0, line.startsWith("CALL") ? 260 : 110)))];
    console.log(`${name.padEnd(26)} ${status === 0 ? "GREEN" : "RED  "} loaded ${loaded} | ${said.join(" | ")}`);
    resolve();
  });
});
const worker = async () => { for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next); };
await Promise.all(Array.from({ length: Number(process.env.WORKERS ?? 1) }, worker));
