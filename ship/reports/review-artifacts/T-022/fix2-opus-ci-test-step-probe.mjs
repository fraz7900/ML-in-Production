// T-022 fix-pass-2 Opus check, F-T-022-501 residual: does the CI step that runs BEFORE the guard
// (`node --test scripts/*.test.mjs`) run pnpm against a copy of the PR's config, loading a configured hook?
// Usage (from projects/yaarian): PROBE_SCRATCH=<absolute dir outside projects/yaarian> node <this file>
// Builds a copy of the project with a plain `pnpmfile: ./evil.cjs` (the hook appends its directory to a marker file),
// runs the script tests that CI runs before the guard, and prints which copies loaded the hook.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const parent = process.env.PROBE_SCRATCH;
if (!parent) throw new Error("set PROBE_SCRATCH");
const tree = join(parent, "tree");
const marker = join(parent, "HOOK_LOADS");
mkdirSync(parent, { recursive: true });
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);
cpSync(process.cwd(), tree, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
appendFileSync(join(tree, "pnpm-workspace.yaml"), "\npnpmfile: ./evil.cjs\n");
writeFileSync(join(tree, "evil.cjs"), `require('fs').appendFileSync(${JSON.stringify(marker)}, __dirname + '\\n');\nmodule.exports = { hooks: {} };\n`);

const run = spawnSync("node", ["--test", "scripts/guard-probes.test.mjs"], {
  cwd: tree, encoding: "utf8", env: { ...process.env, GUARD_PROBE_SCRATCH: join(parent, "probes") },
});
const results = run.stdout.split("\n").filter((l) => /^(✔|✖)/.test(l));
console.log(results.join("\n"));
const loads = existsSync(marker) ? readFileSync(marker, "utf8").trim().split("\n") : [];
console.log(`hook loaded ${loads.length} time(s) during the pre-guard test step; directories:`);
for (const dir of new Set(loads)) console.log(`  ${dir.split(parent).join("<SCRATCH>")}`);
