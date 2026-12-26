// node data/j3e-o/run.mjs probe <name> [args] | suite <label> <files...> | faults [names...] | script <label> <args...> | dropdb
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const DATABASE = "yaarian_j3eo_test";
const here = new URL(".", import.meta.url).pathname;
const yaarian = new URL("../../projects/yaarian", import.meta.url).pathname;
const backend = `${yaarian}/services/backend`;
const base = { ...process.env, DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: DATABASE, YAARIAN_DB_TESTS: "1" };
delete base.DATABASE_URL;
const [kind, ...args] = process.argv.slice(2);
const run = (log, command, rest, cwd, env = {}) => {
  const from = Date.now();
  const r = spawnSync(command, rest, { cwd, encoding: "utf8", timeout: 1_500_000, maxBuffer: 256 * 1024 * 1024, env: { ...base, ...env } });
  const text = `${r.stdout}\n${r.stderr}`;
  writeFileSync(`${here}logs/${log}.log`, text);
  return { status: r.status, text, seconds: Math.round((Date.now() - from) / 1000) };
};
const vit = (log, env, rest) => run(log, `${yaarian}/node_modules/.bin/vitest`,
  ["run", "--config", `${here}vitest.config.mjs`, "--maxWorkers=1", ...rest], backend, env);
const totals = (text) => (text.match(/^\s*(Test Files|Tests|Errors)\s.*$/gm) ?? []).map((l) => l.trim()).join(" | ");

if (kind === "probe") {
  const [name, ...rest] = args;
  const r = vit(`probe-${name}${process.env.LABEL ? `-${process.env.LABEL}` : ""}`, { PROBE: name }, ["--reporter=verbose", "--disable-console-intercept", ...rest]);
  for (const line of r.text.match(/^(OWN|EXECUTABLE|STOP|CODES|J3E|APPLIED).*$/gm) ?? []) console.log(line);
  for (const line of r.text.match(/^.*(AssertionError|Error:).*$/gm)?.slice(0, 12) ?? []) console.log("  !", line.trim().slice(0, 200));
  console.log(name, r.status, `${r.seconds}s`, totals(r.text));
} else if (kind === "suite") {
  const [label, ...files] = args;
  const r = vit(`suite-${label}`, {}, ["--reporter=verbose", ...files]);
  for (const line of r.text.match(/^ FAIL .*$/gm) ?? []) console.log(line.slice(0, 200));
  console.log(label, r.status, `${r.seconds}s`, totals(r.text));
} else if (kind === "faults") {
  const { FAULTS } = await import("./faults.mjs");
  for (const name of args.length ? args : Object.keys(FAULTS)) {
    const r = vit(`fault-${name}`, { FAULT: name }, FAULTS[name].tests);
    const loaded = (r.text.match(new RegExp(`APPLIED ${name} \\S+`, "g")) ?? []).length;
    const failed = [...new Set((r.text.match(/^ FAIL .*$/gm) ?? []).map((l) => l.trim().slice(0, 190)))];
    console.log(`${name}: ${loaded ? `loaded(${loaded})` : "NOT LOADED"} ${r.status === 0 ? "GREEN" : "red"} ${r.seconds}s ${totals(r.text)}`);
    for (const line of failed.slice(0, 5)) console.log(`    ${line}`);
  }
} else if (kind === "script") {
  const [label, ...rest] = args;
  const r = run(label, process.execPath, rest, yaarian);
  console.log(r.text.trim().slice(-3000), "\nexit", r.status, `${r.seconds}s`);
} else if (kind === "dropdb") {
  const { Client } = createRequire(`${backend}/package.json`)("pg");
  const db = new Client({ host: "127.0.0.1", port: 5432, user: "yaarian", password: "yaarian_dev_only", database: "postgres" }); // pragma: allowlist secret
  await db.connect();
  await db.query("DROP DATABASE IF EXISTS yaarian_j3eo_test");
  console.log((await db.query("SELECT count(*)::int AS left FROM pg_database WHERE datname = 'yaarian_j3eo_test'")).rows);
  await db.end();
} else throw new Error("what?");
