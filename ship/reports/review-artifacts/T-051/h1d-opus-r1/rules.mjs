// T-051 H1d review: (a) take each word out of the rules of check-image.ts, one at a time: does its own list of bad paths
// turn red? (b) what `npm ci --omit=dev --workspace ...` leaves when prune-runtime.mjs is taken out, by reading the
// lockfile (not by an install), and which of it the rules refuse.
// Usage: node rules.mjs <check-image.ts> <package-lock.json>; runs with node's own type stripping.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "rules");
mkdirSync(here, { recursive: true });
const source = readFileSync(process.argv[2], "utf8");
const cuts = [
  ["tsx (package)", "((tsx|typescript", "((typescript"], ["typescript", "|typescript|", "|"], ["vitest", "|vitest|", "|"],
  ["vite", "|vite|", "|"], ["esbuild", "|esbuild|", "|"], ["@esbuild", "|@esbuild|", "|"], ["postcss", "|postcss|", "|"],
  ["lightningcss", "|lightningcss[^/]*|", "|"], ["terser", "|terser)", ")"], [".bin/tsx", "|\\.bin\\/tsx$)", ")"],
  [".env*", "\\.env[^/]*|", ""], ["*.env", "(env|pem|npmrc)", "(pem|npmrc)"], ["*.pem", "(env|pem|npmrc)", "(env|npmrc)"],
  [".npmrc", "(env|pem|npmrc)", "(env|pem)"], [".git", "|\\.git)", ")"], [".test", "(test|spec)", "(spec)"], [".spec", "(test|spec)", "(test)"],
  ["__tests__", "(__tests__|tests?)", "(tests?)"], ["tests", "(__tests__|tests?)", "(__tests__)"],
  ["test-*", "(test-[^/]*|", "("], ["harness", "(harness|fixtures)", "(fixtures)"], ["fixtures", "(harness|fixtures)", "(harness)"],
  ["lock-sites", "|lock-sites[^/]*", ""], ["seed.js", "|seed\\.js", ""], [".ts source", "|(?<!\\.d)\\.ts$/;", "/;"],
];
for (const [name, from, to] of cuts) {
  if (source.split(from).length < 2) { console.log(`NOT APPLIED ${name}`); continue; }
  const file = join(here, "changed.ts");
  writeFileSync(file, source.replace(from, () => to));
  const { status, stderr } = spawnSync(process.execPath, [file], { encoding: "utf8" });
  console.log(`${status === 0 ? "STILL GREEN" : "red"}  without ${name}  ${/not refused: \S+/.exec(stderr)?.[0] ?? ""}`);
}

const { packages } = JSON.parse(readFileSync(process.argv[3], "utf8"));
function find(from, name) {
  for (let at = from; ;) {
    const path = `${at === "" ? "" : `${at}/`}node_modules/${name}`;
    if (packages[path]) return packages[path].link ? packages[path].resolved : path;
    if (at === "") return undefined;
    at = at.includes("/node_modules/") ? at.slice(0, at.lastIndexOf("/node_modules/")) : "";
  }
}
function reach(withDev) {
  const seen = new Set();
  const walk = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const p = packages[path];
    const dev = withDev && !path.includes("node_modules/") ? p.devDependencies : {};
    for (const name of Object.keys({ ...p.dependencies, ...p.optionalDependencies, ...p.peerDependencies, ...dev })) {
      const found = find(path, name);
      if (found) walk(found);
    }
  };
  walk("services/backend"); walk("packages/shared");
  return seen;
}
const runtime = reach(false);
const fits = (p) => (!p.os || p.os.includes("linux")) && (!p.cpu || p.cpu.includes("x64")) && (!p.libc || p.libc.includes("glibc"));
const left = [...reach(true)].filter((path) => path.includes("node_modules/") && !runtime.has(path) && !packages[path].dev && fits(packages[path])).sort();
const checkFile = pathToFileURL(process.argv[2]).href;
process.argv.length = 2; // else check-image.ts takes our argument for an image name
const { inspect } = await import(checkFile);
const refused = new Set(inspect(left.map((path) => `/app/${path}/package.json`)).refused);
console.log(`\nleft without the script: ${left.length}`);
for (const path of left) console.log(`${refused.has(`/app/${path}/package.json`) ? "refused" : "passes "}  ${path}`);
