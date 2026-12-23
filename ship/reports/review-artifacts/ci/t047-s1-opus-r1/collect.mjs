// Collects (never runs) every test and prints file, name, mode and effective time limit. Usage: node collect.mjs head|none OUT
import { writeFileSync } from "node:fs";
import { createVitest } from "vitest/node";

const [mode, out] = process.argv.slice(2);
const own = ["**/repro-*.test.ts", "**/probe-*.test.ts", "**/measure.test.ts", "**/accept-marker-base.test.ts", "**/node_modules/**"];
const vitest = await createVitest("test", { watch: false, run: true, maxWorkers: 2, exclude: own, reporters: [{}],
  ...(mode === "none" ? { config: false } : {}) });
const { testModules, unhandledErrors } = await vitest.collect([], { staticParse: false });
const rows = [];
for (const module of testModules) {
  for (const test of module.children.allTests()) {
    rows.push({ file: module.moduleId.split("/backend/")[1], name: test.fullName, mode: test.options.mode,
      timeout: test.task?.timeout ?? test.options.timeout ?? null });
  }
}
rows.sort((a, b) => (a.file + a.name < b.file + b.name ? -1 : 1));
writeFileSync(out, JSON.stringify(rows, null, 1));
console.log(mode, "modules", testModules.length, "tests", rows.length, "errors", unhandledErrors.length,
  "testTimeout", vitest.config.testTimeout, "hookTimeout", vitest.config.hookTimeout, "maxWorkers", vitest.config.maxWorkers);
await vitest.close();
process.exit(0);
