// Proposed replacement for T-022 acceptance 6 "removing an allowed build fails" (F-T-022-54, orchestrator Q1).
// pnpm 11.29.0 skips its strictDepBuilds check entirely when ignoreScripts is true (installDeps.js,
// assertRecordedBuildsAreApproved: `if (opts.ignoreScripts || ...) return`), so that negative is inert by design.
// pnpm still RECORDS every dependency build it did not run in node_modules/.modules.yaml `pendingBuilds`. This check
// makes allowBuilds a real review list again: after `pnpm install --frozen-lockfile`, every pending build must be a
// reviewed `false` entry, and ignoreScripts must still resolve to true. A new package with an install script then fails
// CI until a human reviews it; deleting `esbuild: false` fails it too (the negative the spec asked for).
// Usage: node check-pending-builds.mjs <projects/yaarian dir with node_modules> [<config dir, default the same>]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [modulesRoot, configRoot = modulesRoot] = process.argv.slice(2);
if (!modulesRoot) {
  console.error("usage: check-pending-builds.mjs <dir with node_modules> [<config dir>]");
  process.exit(2);
}
const config = (key) => {
  const out = execFileSync("pnpm", ["config", "get", key, "--json"], { cwd: configRoot, encoding: "utf8" }).trim();
  return out === "" ? undefined : JSON.parse(out);
};
const problems = [];
if (config("ignoreScripts") !== true) problems.push("ignoreScripts does not resolve to true");
const allowBuilds = config("allowBuilds") ?? {};
const modules = JSON.parse(readFileSync(join(modulesRoot, "node_modules", ".modules.yaml"), "utf8"));
const pending = modules.pendingBuilds ?? [];
const nameOf = (id) => id.slice(0, id.lastIndexOf("@"));
for (const id of pending) {
  if (allowBuilds[nameOf(id)] !== false) problems.push(`${id} has a build script that no allowBuilds: false entry reviews`);
}
if (pending.length === 0) problems.push("no pendingBuilds recorded: expected at least esbuild (did a build run?)");
if (problems.length) {
  console.error(`pending-builds check FAILED:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`pending-builds check passed: ${pending.join(", ")} not run, each reviewed as allowBuilds false`);
