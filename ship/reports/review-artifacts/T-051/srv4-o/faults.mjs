// One fault at a time: planted, proven loaded by its mark in the log, restored in a finally. Usage: node faults.mjs [ids...]
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const src = `${root}projects/yaarian/services/backend/src/`;
const CHECK = "      if (closing) return;\n      timer = setInterval(() => {";
const PING = "      await redis.ping().catch(() => {";
const faults = {
  A1: { file: "app.ts", tests: ["src/app.test", "-t", "591"], edits: [
    [CHECK, "      timer = setInterval(() => {"], [PING, `      if (closing) return;\n${PING}`]] },
  L1: { file: "lock-sites.ts", tests: ["src/lock-sites.test"], edits: [
    ["/\\bINSERT\\b/i.test(remaining)))", "/^INSERT\\b/i.test(remaining)))"]] },
  S1: { file: "index-shutdown.test.ts", tests: ["src/index-shutdown", "-t", "582"], edits: [
    ["        errors.push(error);\n        canWaitForChild = false;\n", "        errors.push(error);\n"]] },
  S2: { file: "index-shutdown.test.ts", tests: ["src/index-shutdown", "-t", "571|582|silent"], edits: [
    ["      } finally {\n        controller.abort();\n      }", "      } finally {\n        void controller;\n      }"]] },
  // Not faults of the repair but conditions: a child that needs 8 s more to start (its limit is 20 s), and a note in real SQL.
  D1: { file: "index-shutdown.test.ts", tests: ["src/index-shutdown", "-t", "571: bounds a stalled registration|healthy"], edits: [
    ["const mode = process.env.YAARIAN_SHUTDOWN_TEST_CASE;\n",
      "const mode = process.env.YAARIAN_SHUTDOWN_TEST_CASE;\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8_000);\n"]] },
  N1: { file: "talk/retention.ts", tests: ["src/lock-sites.test", "-t", "enforced once"], mark: "const oNote = `SELECT 1 /* invitations */`;\nvoid oNote;\n", edits: [] },
};
const wanted = process.argv.slice(2);
for (const [id, { file, tests, edits, mark = "" }] of Object.entries(faults)) {
  if (wanted.length && !wanted.includes(id)) continue;
  const path = src + file;
  const original = readFileSync(path, "utf8");
  try {
    let text = original;
    for (const [from, to] of edits) {
      if (text.split(from).length !== 2) throw new Error(`${id}: place not found once`);
      text = text.replace(from, () => to);
    }
    writeFileSync(path, `${text}\n${mark}process.stdout.write("O-FAULT-${id} loaded\\n");\n`);
    const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv4o_test",
      TMPDIR: `${root}data/srv4-o/tmp` };
    delete env.DATABASE_URL;
    delete env.REDIS_URL;
    const began = Date.now();
    const run = spawnSync("projects/yaarian/node_modules/.bin/vitest", ["run", "--config", "data/srv4-o/vitest.config.mjs",
      "--no-fsModuleCache", "--reporter=verbose", ...tests], { cwd: root, env, encoding: "utf8", timeout: 100_000 });
    const out = run.stdout + run.stderr;
    writeFileSync(`${root}data/srv4-o/logs/fault-${id}.log`, out);
    const lines = out.split("\n").filter((line) => /^\s*(?:×|✗|FAIL|Tests )/.test(line) || /AssertionError/.test(line));
    console.log(`${id} loaded=${out.includes(`O-FAULT-${id} loaded`)} exit=${run.status} ${run.status === 0 ? "SURVIVED" : "RED"} ${Date.now() - began} ms\n  ${lines.slice(0, 8).map((line) => line.trim().slice(0, 200)).join("\n  ")}`);
  } finally {
    writeFileSync(path, original);
  }
}
const left = spawnSync("git", ["diff", "--stat"], { cwd: root, encoding: "utf8" }).stdout;
console.log("tracked changes left:", left === "" ? "none" : left);
