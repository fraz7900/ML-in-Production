// Review only: copies the saved probes of the two earlier reviews, changing nothing but the paths of their worktrees.
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts";
const skip = (src) => !/\/(cache|copies|node_modules)(\/|$)/.test(src) && !/\.log$/.test(src);
const app = path.join(here, "app-last-q");
cpSync(`${from}/T-051/last4-opus/app-last-q`, app, { recursive: true, filter: skip });
cpSync(`${from}/T-051/last4-opus/loader-orders.test.ts`, path.join(here, "loader-orders.test.ts"));
cpSync(`${from}/T-051/last4-opus/loader.config.js`, path.join(here, "loader.config.js"));
cpSync(`${from}/T-055/astra-a14`, path.join(here, "astra-a14"), { recursive: true, filter: skip });
for (const name of ["astra", "more", "landing", "open565", "postlift", "two"]) cpSync(`${from}/T-051/last3-astra/app-last-q/q/${name}.test.ts`, path.join(app, "q", `${name}.test.ts`));
const walk = (dir) => readdirSync(dir).flatMap((name) => { const at = path.join(dir, name); return statSync(at).isDirectory() ? walk(at) : [at]; });
for (const file of [...walk(app), ...walk(path.join(here, "astra-a14")), path.join(here, "loader.config.js"), path.join(here, "loader-orders.test.ts")]) {
  if (!/\.(ts|js|mjs)$/.test(file) || !existsSync(file)) continue;
  const text = readFileSync(file, "utf8");
  let next = text.replace(/\/home\/fraz79\/\.paseo-trial\/worktrees\/30r7o4m6\/[\w-]+\/projects\/yaarian/g, `${root}/projects/yaarian`);
  if (/astra-a14\/jest\.config\.js$/.test(file)) next = next.replace('"../../projects/yaarian"', JSON.stringify(`${root}/projects/yaarian`));
  if (next !== text) { writeFileSync(file, next); console.log("path", path.relative(here, file)); }
}
