// T-022 fix-pass-3 Opus check: do guard failures OTHER than a failing pnpm call still print absolute paths or a stack?
// Usage (from projects/yaarian): PROBE_SCRATCH=<absolute dir outside projects/yaarian> node <this file>
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const parent = process.env.PROBE_SCRATCH;
if (!parent) throw new Error("set PROBE_SCRATCH");
mkdirSync(parent, { recursive: true });
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);
const CASES = [
  ["no-npmrc", new Set([".npmrc"]), () => {}],
  ["approved-excludes-edited", new Set(), (d) => appendFileSync(join(d, "scripts", "approved-release-age-exclude.txt"), "x@1.0.0\n")],
];
for (const [label, extraSkip, mutate] of CASES) {
  const dir = mkdtempSync(join(parent, `${label}-`));
  cpSync(root, dir, { recursive: true, filter: (p) => { const n = p.split("/").pop(); return !SKIPPED.has(n) && !extraSkip.has(n); } });
  mutate(dir);
  const r = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8" });
  const out = `${r.stdout}${r.stderr}`;
  console.log(JSON.stringify({
    case: label, exit: r.status, printsAbsolutePath: out.includes(parent), printsStack: /\n\s+at /.test(out),
    firstLine: out.split(parent).join("<SCRATCH>").trim().split("\n").slice(0, 2).join(" | "),
  }));
}
