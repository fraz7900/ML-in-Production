// node faults.mjs <fault>[:runs]...   each fault against the slice's own test file, one after another
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const backend = `${here}../../projects/yaarian/services/backend`;
for (const spec of process.argv.slice(2)) {
  const [fault, runs = "1"] = spec.split(":");
  const results = [];
  for (let run = 1; run <= Number(runs); run += 1) {
    const out = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "1",
      "--config", `${here}config.mjs`, "src/rooms/erased-call.test.ts"], {
      cwd: backend, encoding: "utf8", maxBuffer: 1 << 28,
      env: { ...process.env, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_t052t3f1_test",
        FORCE_COLOR: "0", O_FAULT: fault },
    });
    const text = `${out.stdout}\n${out.stderr}`;
    writeFileSync(`${here}fault-${fault}${Number(runs) > 1 ? `-${run}` : ""}.log`, text);
    const lines = text.split("\n");
    const red = [...new Set(lines.filter((line) => /^ FAIL /.test(line)).map((line) => line.split(" > ").slice(-1)[0]))];
    results.push({ exit: out.status, loaded: text.includes(`LOADED ${fault}`), red,
      first: lines.find((line) => line.startsWith("AssertionError")) ?? "",
      tests: (lines.find((line) => /^ +Tests /.test(line)) ?? "").trim() });
  }
  if (results.length === 1) console.log(`== ${fault}`, JSON.stringify(results[0], null, 1));
  else console.log(`== ${fault}: ${results.length} runs, ${results.filter((r) => r.exit !== 0 && r.loaded).length} red;`,
    [...new Set(results.map((r) => `${r.tests} :: ${r.red.join(" | ")}`))]);
}
