// Copies the old reproductions beside this file. Only names of databases and sockets, and the depth of the paths, change.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/";
const DB = "yaarian_k3so_test";
const SETS = [
  // [source, target, extra depth]
  ["T-053/k3c2-opus/", "c2/", true],
  ["T-053/k3r2-opus/k3/", "r2/", false],
  ["T-053/k3r2s/", "s53/", true],
  ["T-055/k3r2s/", "s55/", true],
];
for (const [source, target, deeper] of SETS) {
  mkdirSync(here + target, { recursive: true });
  for (const name of readdirSync(from + source)) {
    if (!statSync(from + source + name).isFile() || !/\.(ts|mjs)$/.test(name)) continue;
    const out = here + target + name;
    let text = readFileSync(from + source + name, "utf8");
    text = text.replace(/yaarian_k3(c2o|r2o|r2s|opus)_test/g, DB).replace(/"yaarian_k3(c2o|r2o|dopus)"/g, '"yaarian_k3so_O"').replace(/"yaarian_k3dopus_z"/g, '"yaarian_k3so_Oz"');
    if (deeper) text = text.replaceAll('"../../', '"../../../');
    writeFileSync(out, text);
  }
}
console.log(SETS.map(([, target]) => `${target} ${readdirSync(here + target).length}`).join("\n"));
