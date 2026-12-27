// node runner.mjs <label>:<probe>:<-t filter>:<fault>:<test file, test file> ...   One after the other, one worker.
// Creates yaarian_k3so2_test on 127.0.0.1 and drops it by its full name. Logs in logs/<label>.log.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const here = new URL(".", import.meta.url).pathname;
const app = new URL("../../projects/yaarian", import.meta.url).pathname;
const cwd = app + "/services/backend";
const { Pool } = createRequire(cwd + "/package.json")("pg");
for (const dir of ["logs", "tmp"]) mkdirSync(here + dir, { recursive: true });
const env = { ...process.env, TSX_DISABLE_CACHE: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_k3so2_test",
  YAARIAN_DB_TESTS: "1", NO_COLOR: "1", TMPDIR: here + "tmp", VITEST_FS_MODULE_CACHE: "false" };
delete env.DATABASE_URL;
const url = new URL(readConfig(env).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("local only");
url.pathname = "/postgres";
const db = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });

const run = (job) => new Promise((resolve, reject) => {
  const [label, probe = "", filter = "", mutant = "", files = ""] = job.split(":");
  const child = spawn(app + "/node_modules/.bin/vitest", ["run", "--configLoader", "native", "--config", here + "vitest.config.mjs",
    "--no-fsModuleCache", "--maxWorkers=1", "--no-file-parallelism", "--reporter=verbose",
    ...files ? files.split(",").map((file) => `src/staff/${file}.test.ts`) : [], ...filter ? ["-t", filter] : []],
  { cwd, env: { ...env, PROBE: probe, MUTANT: mutant }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => { log += text; });
  child.on("error", reject);
  child.on("close", (status) => {
    writeFileSync(`${here}logs/${label}.log`, log);
    const red = [...new Set((log.match(/^ *× .*$/gm) ?? []).map((line) => line.trim().slice(0, 170)))];
    const said = process.env.QUIET ? [] : log.match(/^SAY .*$/gm) ?? [];
    console.log([`${label} exit ${status}${mutant ? ` loaded ${[...new Set(log.match(/^LOADED .*$/gm) ?? [])].map((line) => line.slice(7)).join(", ") || "NOTHING"}` : ""} ${log.match(/^ +Tests +.*$/gm)?.at(-1)?.trim() ?? log.slice(-1500)}`,
      ...red, ...said].join("\n    "));
    resolve();
  });
});

try {
  await db.query("CREATE DATABASE yaarian_k3so2_test");
  try {
    // Two side by side at most; every suite has a schema of its own.
    const jobs = process.argv.slice(2);
    await Promise.all([1, 2].map(async () => { while (jobs.length) await run(jobs.shift()); }));
  } finally {
    await db.query("DROP DATABASE yaarian_k3so2_test");
    console.log("dropped yaarian_k3so2_test");
  }
} finally { await db.end(); }
