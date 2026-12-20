// T-022 fix-pass-2 Opus check, F-T-022-603: the assertions of the new pnpm-pin.test.mjs test "no workflow step runs pnpm
// in the project before the guard" (copied verbatim from 2fce88b) applied to mutated copies of .github/workflows/yaarian.yml.
// Usage (from the repo root): node <this file>
import { readFileSync } from "node:fs";

const original = readFileSync(".github/workflows/yaarian.yml", "utf8");
function newTestPasses(workflow) {
  const code = workflow.replace(/^\s*#.*$/gm, "");
  if (/cache:\s*pnpm/.test(code)) return false;
  const guard = code.indexOf("node scripts/check-pnpm-guards.mjs");
  if (!(guard > 0)) return false;
  return !/\bpnpm (?!--version)(?!store path)\w/.test(code.slice(0, guard));
}
const nodeVersion = "          node-version-file: projects/yaarian/.nvmrc\n";
const beforeGuard = "      - run: node scripts/check-pnpm-guards.mjs\n";
const MUTATIONS = {
  "unchanged (must pass)": original,
  "cache: pnpm (must fail)": original.replace(nodeVersion, `${nodeVersion}          cache: pnpm\n`),
  "cache: 'pnpm' quoted (must fail)": original.replace(nodeVersion, `${nodeVersion}          cache: 'pnpm'\n`),
  'cache: "pnpm" quoted (must fail)': original.replace(nodeVersion, `${nodeVersion}          cache: "pnpm"\n`),
  "run: pnpm store path before the guard (must fail)": original.replace(beforeGuard, `      - run: pnpm store path\n${beforeGuard}`),
  "run: pnpm config list before the guard (must fail)": original.replace(beforeGuard, `      - run: pnpm config list\n${beforeGuard}`),
};
for (const [label, text] of Object.entries(MUTATIONS)) {
  if (label !== "unchanged (must pass)" && text === original) throw new Error(`mutation not applied: ${label}`);
  console.log(`${newTestPasses(text) ? "test PASSES" : "test FAILS "}  ${label}`);
}
