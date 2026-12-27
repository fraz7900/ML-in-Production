import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const cpu = "0";
const load = spawn("taskset", ["-c", cpu, "timeout", "240s", "node", "-e", "for (;;) {}"]);
try {
  for (const name of ["story", "clock"]) {
    const result = spawnSync("taskset", ["-c", cpu, "bash", "data/f7f/check.sh", "test",
      "--reporter=verbose", `src/safety/erase/f7-${name}.test.ts`],
      { encoding: "utf8", env: { ...process.env, F7_RUN_LIMIT: "110s" } });
    writeFileSync(`data/f7f/busy-${name}.log`, (result.stdout ?? "") + (result.stderr ?? ""));
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${name} failed on busy CPU ${cpu}`);
    console.log(`${name} passed on busy CPU ${cpu}`);
  }
} finally {
  load.kill();
}
