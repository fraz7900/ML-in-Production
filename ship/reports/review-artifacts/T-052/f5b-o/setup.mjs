// Review only: copies the saved F5 reproductions byte for byte (their paths are mapped by jest.config.js) and compares them.
import { cpSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const from = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052";
const filter = (src) => !/\/(cache|copies|node_modules|oldO|oldS)(\/|$)/.test(src) && (statSync(src).isDirectory() || /\.(ts|js|tsx|json)$/.test(src)) && !/jest.*\.js$|config\.js$/.test(src);
for (const [a, b] of [["f5-o", "o"], ["f5-s", "s"]]) cpSync(path.join(from, a), path.join(here, b), { recursive: true, filter });
for (const [a, b] of [["f5-o", "o"], ["f5-s", "s"]]) {
  const files = readdirSync(path.join(here, b)).filter((f) => f.endsWith(".ts"));
  for (const f of files) if (!readFileSync(path.join(here, b, f)).equals(readFileSync(path.join(from, a, f)))) throw new Error(f);
  console.log(b, files.join(" "));
}
