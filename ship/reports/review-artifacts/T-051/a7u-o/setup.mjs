// Review only: copies the two reviewers' saved reproductions unchanged but for their paths, and writes one jest config.
import { cpSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051";
const skip = (src) => !/\/(cache|copies|node_modules)(\/|$)/.test(src) && !/\.log$/.test(src);
cpSync(`${from}/last5-opus/app-last-q`, path.join(here, "opus"), { recursive: true, filter: skip });
cpSync(`${from}/last5-astra`, path.join(here, "astra"), { recursive: true, filter: skip });
const walk = (dir) => readdirSync(dir).flatMap((name) => { const at = path.join(dir, name); return statSync(at).isDirectory() ? walk(at) : [at]; });
for (const file of [...walk(path.join(here, "opus")), ...walk(path.join(here, "astra"))]) {
  if (!/\.(ts|tsx|js|mjs)$/.test(file)) continue;
  const text = readFileSync(file, "utf8");
  const next = text
    .replace(/\/home\/fraz79\/\.paseo-trial\/worktrees\/30r7o4m6\/[\w-]+\/projects\/yaarian/g, `${root}/projects/yaarian`)
    .replace(/(["'])(?:\.\.\/)+projects\/yaarian/g, `$1${root}/projects/yaarian`);
  if (next !== text) writeFileSync(file, next);
}
