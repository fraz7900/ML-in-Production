// node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3m-o/replay.mjs <plan>
// Touches: the database yaarian_k3mo_test on 127.0.0.1 (created here, dropped here by its full name), log files in this folder,
// and tmux servers on sockets named yaarian_k3mo_*. One vitest run after the other, one worker, file cache off.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
import plans from "./plans.mjs";

const NAME = "yaarian_k3mo_test";
const here = new URL(".", import.meta.url).pathname;
const app = new URL("../../projects/yaarian", import.meta.url).pathname;
const cwd = `${app}/services/backend`;
const { Pool } = createRequire(`${cwd}/package.json`)("pg");
const env = { ...process.env, DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: NAME, YAARIAN_DB_TESTS: "1", NO_COLOR: "1",
  TMPDIR: `${here}tmp`, VITEST_FS_MODULE_CACHE: "false" };
delete env.DATABASE_URL;
mkdirSync(env.TMPDIR, { recursive: true });
mkdirSync(`${here}logs`, { recursive: true });
const url = new URL(readConfig(env).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("local only");
url.pathname = "/postgres";

const marks = (name) => existsSync(`${here}marks.txt`) ? readFileSync(`${here}marks.txt`, "utf8").split(`CHILD ${name}\n`).length - 1 : 0;
function run({ label, probe = "", args = [], fault = "", base = "", child = "" }) {
  const before = marks(child);
  const started = Date.now();
  const { status, stdout, stderr } = spawnSync(`${app}/node_modules/.bin/vitest`, ["run", "--configLoader", "native", "--config",
    `${here}vitest.config.mjs`, "--maxWorkers=1", "--no-file-parallelism", "--reporter=verbose", ...args],
  { cwd, encoding: "utf8", maxBuffer: 64_000_000, env: { ...env, PROBE: probe, FAULT: fault, BASE: base, CHILD: child } });
  if (child) console.log(`   child ${child}: loaded ${marks(child) - before} times`);
  const log = stdout + stderr;
  writeFileSync(`${here}logs/${label}.log`, log);
  const red = [...new Set([...log.matchAll(/^ *(?:×|FAIL) +(.+)$/gm)].map((hit) => hit[1].replace(/ \d+ms$/, "").slice(0, 150)))];
  console.log(label, `exit ${status}`, `${Math.round((Date.now() - started) / 1000)} s`, log.match(/Tests +[^\n]+/g)?.at(-1) ?? log.slice(-300),
    fault || base ? `loaded ${(fault || base.slice(0, 8)).split(",").filter((one) => log.includes(`LOADED ${one}`))}` : "");
  for (const line of red.slice(0, 12)) console.log("   red:", line);
}

const db = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2_500 });
try {
  await db.query(`CREATE DATABASE ${NAME}`);
  try {
    for (const one of process.argv.slice(2).flatMap((plan) => plans[plan])) run(one);
  } finally {
    await db.query(`DROP DATABASE ${NAME}`);
    console.log(`dropped ${NAME}`);
  }
} finally {
  await db.end();
}
