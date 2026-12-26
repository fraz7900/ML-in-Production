// node data/srv3-o/run.mjs probe <name> [-t pattern] | suite <label> <files...> | faults <set> [names...] | dropdb
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const DATABASE = "yaarian_srv3o_test";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const vitest = `${backend}/../../node_modules/.bin/vitest`;
const base = { ...process.env, DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: DATABASE, YAARIAN_DB_TESTS: "1" };
delete base.DATABASE_URL;
mkdirSync(`${here}logs`, { recursive: true });
const [kind, ...args] = process.argv.slice(2);
const vit = (log, env, rest, timeout = 900_000) => {
  const from = Date.now();
  const r = spawnSync(vitest, ["run", "--config", `${here}vitest.config.mjs`, "--maxWorkers=1", ...rest],
    { cwd: backend, encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024, env: { ...base, ...env } });
  const text = `${r.stdout}\n${r.stderr}`;
  writeFileSync(`${here}logs/${log}.log`, text);
  return { status: r.status, text, seconds: Math.round((Date.now() - from) / 1000) };
};
const totals = (text) => (text.match(/^\s*(Test Files|Tests|Errors)\s.*$/gm) ?? []).map((l) => l.trim()).join(" | ");

if (kind === "probe") {
  const [name, ...rest] = args;
  const r = vit(`probe-${name}${process.env.FAULT ? `-${process.env.FAULT}` : ""}`, { PROBE: name }, ["--reporter=verbose", "--disable-console-intercept", ...rest]);
  console.log(name, r.status, `${r.seconds}s`, totals(r.text));
} else if (kind === "suite") {
  const [label, ...files] = args;
  const r = vit(`suite-${label}`, {}, files);
  console.log(label, r.status, `${r.seconds}s`, totals(r.text));
} else if (kind === "faults") {
  const [set, ...only] = args;
  const { FAULTS } = await import(`./${set}.mjs`);
  for (const name of only.length ? only : Object.keys(FAULTS)) {
    const r = vit(`fault-${set}-${name}`, { SET: set, FAULT: name }, FAULTS[name].tests);
    const loaded = r.text.includes(`APPLIED ${name} `);
    const failed = [...new Set((r.text.match(/^ FAIL .*$/gm) ?? []).map((l) => l.trim().slice(0, 170)))];
    console.log(`${name}: ${loaded ? "loaded" : "NOT LOADED"} ${r.status === 0 ? "GREEN" : "red"} ${r.seconds}s ${totals(r.text)}`);
    for (const line of failed.slice(0, 3)) console.log(`    ${line}`);
  }
} else if (kind === "dropdb") {
  const { Pool } = createRequire(`${backend}/package.json`)("pg");
  const { DATABASE_URL } = { DATABASE_URL: process.env.SRV3_URL };
  const url = new URL(DATABASE_URL);
  if (url.hostname !== "127.0.0.1") throw new Error("not local");
  url.pathname = "/postgres";
  const db = new Pool({ connectionString: url.href });
  await db.query("DROP DATABASE IF EXISTS yaarian_srv3o_test");
  console.log((await db.query("SELECT count(*)::int AS left FROM pg_database WHERE datname = 'yaarian_srv3o_test'")).rows);
  await db.end();
} else throw new Error("what?");
