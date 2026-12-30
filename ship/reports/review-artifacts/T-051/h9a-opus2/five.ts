// F-T-051-891: the committed full-pipe test alone, five times. Run under the lock, from services/backend, test database set.
import { spawnSync } from "node:child_process";

for (let i = 1; i <= 5; i += 1) {
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2", "--reporter=verbose",
    "src/staff/waiting-process.test.ts", "-t", "F-T-051-877: a full pipe"], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
  const all = run.stdout + run.stderr;
  console.log(`#${i} exit=${run.status} ${/^\s+[✓×].*877: a full pipe.*$/m.exec(all)?.[0].trim().slice(-90)} | at ${/waiting-process\.test\.ts:\d+:\d+/.exec(all)?.[0] ?? "-"}`
    + ` | ${/Tests\s+.*$/m.exec(all)?.[0]}`);
}
