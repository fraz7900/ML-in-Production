// Does a rule of check-image.ts now refuse a file of a runtime package? The files of every package that the lockfile
// needs without dev packages for the backend and shared, as they lie in node_modules here.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const source = readFileSync(join(root, "scripts/check-image.ts"), "utf8");
const end = source.indexOf("// One deliberate fault");
const start = source.indexOf("const testFile");
const code = source.slice(start, end).replace("(paths: readonly string[])", "(paths)").replaceAll("(path: string)", "(path)");
writeFileSync(join(here, "inspect.generated.mjs"), code);
const { inspect } = await import("./inspect.generated.mjs");

const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")).packages;
const seen = new Set();
function resolve(from, name) {
  for (let at = from; ; at = at.slice(0, Math.max(0, at.lastIndexOf("/node_modules/")))) {
    const key = `${at ? `${at}/` : ""}node_modules/${name}`;
    if (lock[key]) return key;
    if (!at) return undefined;
    if (!at.includes("/node_modules/")) at = "";
    if (at === "" && lock[`node_modules/${name}`]) return `node_modules/${name}`;
  }
}
function visit(key) {
  if (seen.has(key)) return;
  seen.add(key);
  const entry = lock[key];
  if (entry.link) return visit(entry.resolved);
  for (const name of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
    const found = resolve(key, name);
    if (found) visit(found); else console.log("not in the lockfile:", key, name);
  }
}
visit("services/backend");
visit("packages/shared");
const packages = [...seen].filter((key) => key.includes("node_modules/") && !lock[key].link);
const paths = [];
let absent = 0;
for (const key of packages) {
  const folder = join(root, key);
  if (!existsSync(folder)) { absent += 1; console.log("not installed here:", key); continue; }
  for (const file of readdirSync(folder, { recursive: true })) {
    if (!file.startsWith("node_modules/")) paths.push(`/app/${key}/${file}`);
  }
}
for (const folder of ["services/backend/dist", "services/backend/migrations", "packages/shared/dist"]) {
  if (!existsSync(join(root, folder))) { console.log("no", folder); continue; }
  for (const file of readdirSync(join(root, folder), { recursive: true })) paths.push(`/app/${folder}/${file}`);
}
const { refused } = inspect(paths);
console.log({ packages: packages.length, absent, paths: paths.length, refused });
