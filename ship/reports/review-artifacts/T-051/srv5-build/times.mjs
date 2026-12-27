// Usage: node times.mjs <label>. Every lock-sites*.test.ts in its own process pinned to one core, four at a time.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const label = process.argv[2];
const files = readdirSync(`${root}projects/yaarian/services/backend/src`)
  .filter((name) => /^lock-sites.*\.test\.ts$/.test(name));
const env = { ...process.env, YAARIAN_DB_TESTS: "1", DEPLOY_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_srv5_test",
  SRV5_SETUP: "./memory.mjs", SRV5_LABEL: label };
delete env.DATABASE_URL;
delete env.REDIS_URL;
const rows = [];
async function lane(core) {
  for (let file = files.shift(); file; file = files.shift()) {
    const report = `${root}data/srv5/logs/time-${label}-${file}.json`;
    const status = await new Promise((resolve) => spawn("taskset", ["-c", String(core), process.execPath,
      "projects/yaarian/node_modules/vitest/vitest.mjs", "run", "--config", "data/srv5/vitest.config.mjs", "--no-fsModuleCache",
      "--reporter=json", `--outputFile=${report}`, `src/${file}`], { cwd: root, env, stdio: "ignore" }).on("close", resolve));
    const [result] = JSON.parse(readFileSync(report, "utf8")).testResults;
    const tests = result.assertionResults;
    rows.push({ file, status, passed: tests.filter((t) => t.status === "passed").length, tests: tests.length,
      seconds: (result.endTime - result.startTime) / 1000, longest: Math.max(...tests.map((t) => t.duration ?? 0)) / 1000 });
  }
}
await Promise.all([2, 4, 6, 8].map(lane));
rows.sort((a, b) => a.file.localeCompare(b.file));
writeFileSync(`${root}data/srv5/logs/time-${label}.json`, JSON.stringify(rows, null, 2));
for (const r of rows) console.log(`${r.file} exit=${r.status} ${r.passed}/${r.tests} ${r.seconds.toFixed(1)} s, longest ${r.longest.toFixed(1)} s`);
console.log(`sum ${rows.reduce((sum, r) => sum + r.seconds, 0).toFixed(1)} s`);
