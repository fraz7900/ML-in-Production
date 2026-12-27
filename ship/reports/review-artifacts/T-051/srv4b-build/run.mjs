// Usage: node run.mjs <label> <faults.json> [fault ids...]; "-" as the file means no fault, then the ids are vitest args.
// One fault at a time: planted, proven loaded by its mark in the log, restored in a finally.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const src = `${root}projects/yaarian/services/backend/src/`;
const here = `${root}data/srv4b/`;
mkdirSync(`${here}tmp`, { recursive: true });
mkdirSync(`${here}logs`, { recursive: true });

function vitest(name, args) {
  const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: process.env.SRV4B_DB ?? "yaarian_srv4_test",
    TMPDIR: `${here}tmp` };
  delete env.DATABASE_URL;
  delete env.REDIS_URL;
  const began = Date.now();
  const run = spawnSync(process.execPath, ["projects/yaarian/node_modules/vitest/vitest.mjs", "run", "--config",
    "data/srv4b/vitest.config.mjs", "--no-fsModuleCache", "--reporter=verbose", ...args],
  { cwd: root, env, encoding: "utf8", timeout: Number(process.env.SRV4B_MS ?? 110_000), maxBuffer: 64 * 1024 * 1024 });
  const out = run.stdout + run.stderr;
  writeFileSync(`${here}logs/${name}.log`, out);
  const lines = out.split("\n").filter((line) => /^\s*(?:✓|×|FAIL|Tests )|AssertionError|Error:/.test(line));
  return { out, status: run.status, ms: Date.now() - began,
    text: lines.slice(0, 14).map((line) => `  ${line.trim().slice(0, 180)}`).join("\n") };
}

const [label, list, ...wanted] = process.argv.slice(2);
if (list === "-") {
  const run = vitest(label, wanted);
  console.log(`${label} exit=${run.status} ${run.ms} ms\n${run.text}`);
} else {
  const faults = JSON.parse(readFileSync(`${here}${list}`, "utf8"));
  for (const [id, { file, tests, edits }] of Object.entries(faults)) {
    if (wanted.length && !wanted.includes(id)) continue;
    const path = src + file;
    const original = readFileSync(path, "utf8");
    try {
      let text = original;
      for (const [from, to] of edits) {
        if (text.split(from).length !== 2) throw new Error(`${id}: place not found once: ${from}`);
        text = text.replace(from, () => to);
      }
      const mark = `SRV4B-FAULT-${id} loaded`;
      writeFileSync(path, `${text}\nprocess.stdout.write(${JSON.stringify(`${mark}\n`)});\n`);
      const run = vitest(`${label}-${id}`, tests);
      console.log(`${label} ${id} loaded=${run.out.includes(mark)} exit=${run.status} ${run.status === 0 ? "GREEN" : "RED"} ${run.ms} ms\n${run.text}`);
    } finally {
      writeFileSync(path, original);
    }
  }
}
const left = spawnSync("git", ["diff", "--stat"], { cwd: root, encoding: "utf8" }).stdout;
console.log(`tracked changes now:\n${left || "none"}`);
