// node data/f6f-o/run.mjs <copy> <log name> <vitest arguments...>: Vitest in one copy, file cache off, settings of CI (CI=true gives 4 workers).
// Says before and after whether services/backend/dist is there.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const [copy, log, ...args] = process.argv.slice(2);
const root = path.resolve("data/f6f-o", copy, "projects/yaarian");
const backend = path.join(root, "services/backend");
const dist = () => fs.existsSync(path.join(backend, "dist"));
const shared = fs.existsSync(path.join(root, "packages/shared/dist"));
const before = dist(); const t = Date.now();
const r = spawnSync(path.join(root, "node_modules/.bin/vitest"), ["run", "--no-fsModuleCache", "--reporter=verbose", ...args], {
  cwd: backend, encoding: "utf8", timeout: 400_000, maxBuffer: 64 << 20,
  env: { ...process.env, CI: "true", NO_COLOR: "1", YAARIAN_TEST_DATABASE: "yaarian_f6fo_test" },
});
const out = (r.stdout ?? "") + (r.stderr ?? "");
fs.writeFileSync(path.resolve("data/f6f-o", log + ".log"), out);
console.log(log, "exit", r.status, `${((Date.now() - t) / 1000).toFixed(0)}s`, "shared built:", shared, "| dist before:", before, "after:", dist());
console.log(out.split("\n").filter((l) => /^ FAIL |Tests |Test Files|^(Assertion)?Error|Cannot find|usage and exits|real process|refuses extra args|751: CLI|731/.test(l)).map((l) => l.slice(0, 260)).join("\n"));
