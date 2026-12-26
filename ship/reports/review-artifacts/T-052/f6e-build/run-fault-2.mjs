import { execSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const backend = resolve("projects/yaarian/services/backend");
const markFile = resolve("data/f6e/fault.mark");
const full = resolve(backend, "src/db.ts");
const orig = readFileSync(full, "utf8");
if (existsSync(markFile)) unlinkSync(markFile);
const patched =
  `import { writeFileSync as __faultMark } from "node:fs";\n` +
  orig.replace(
    "    if (deadline !== undefined) {\n      // The final write of COMMIT itself cannot be limited by the server; run deferred work here first (F-T-052-578).\n      if (remainingMs()! <= 0) {",
    `    if (true) {\n      __faultMark(${JSON.stringify(markFile)}, "hit");\n      if ((remainingMs() ?? 1) <= 0) {`,
  );
try {
  writeFileSync(full, patched, "utf8");
  execSync(
    'YAARIAN_TEST_DATABASE=yaarian_f6e_test node ../../node_modules/vitest/vitest.mjs run --no-fsModuleCache --maxWorkers=1 src/safety/erase/f6d.test.ts -t "578: runs SET CONSTRAINTS"',
    { cwd: backend, stdio: "pipe", timeout: 60_000 },
  );
  console.log("GREEN loaded=" + existsSync(markFile));
} catch (err) {
  const m = String(err.stdout ?? "").match(/AssertionError[^\n]*/);
  console.log("RED loaded=" + existsSync(markFile) + " " + (m ? m[0] : "failed"));
} finally {
  writeFileSync(full, orig, "utf8");
  if (existsSync(markFile)) unlinkSync(markFile);
}
