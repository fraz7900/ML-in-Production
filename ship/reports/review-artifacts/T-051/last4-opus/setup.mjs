// Review only. Copies the last reviewer's probes into this folder; only the path of the other worktree is replaced by this one's.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const FROM = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/last3-opus/";
const OTHER = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
let files = 0;
let left = 0;
const walk = (from, to) => {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(join(from, entry.name), join(to, entry.name));
    else if (/\.(ts|js|mjs|md)$/.test(entry.name)) {
      const text = readFileSync(join(from, entry.name), "utf8").replaceAll(OTHER, root);
      if (/worktrees\/30r7o4m6\/(?!t-039-202)/.test(text)) left += 1;
      writeFileSync(join(to, entry.name), text);
      files += 1;
    }
  }
};
for (const folder of ["app-last-q", "astra-a14", "astra-a15"]) walk(join(FROM, folder), join(here, folder));
console.log(`${files} files, ${left} still name another worktree`);
