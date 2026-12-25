// Run by the Dockerfile after `npm ci --omit=dev` (T-051 H1d). With --workspace, npm also follows the backend's dev
// tools and installs what the lockfile does not mark as dev-only (typescript, postcss and more). This removes every
// package that no chain of runtime dependencies reaches.
import console from "node:console";
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

const root = realpathSync(resolve(process.argv[2] ?? "."));
const manifest = (folder) => JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));

// As Node looks it up: the nearest node_modules above the package that asks.
function find(from, name) {
  for (let folder = from; folder.startsWith(root); folder = dirname(folder)) {
    const candidate = join(folder, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
  }
  return undefined;
}

const kept = new Set();
function keep(folder) {
  if (kept.has(folder)) return;
  kept.add(folder);
  const { dependencies = {}, optionalDependencies = {}, peerDependencies = {}, peerDependenciesMeta = {} } = manifest(folder);
  const peers = Object.keys(peerDependencies).filter((name) => !peerDependenciesMeta[name]?.optional);
  for (const name of [...Object.keys({ ...dependencies, ...optionalDependencies }), ...peers]) {
    const found = find(folder, name);
    if (found !== undefined) keep(found);
    else if (!(name in optionalDependencies)) throw new Error(`runtime package missing: ${name}`);
  }
}

function prune(modules) {
  if (!existsSync(modules)) return;
  const names = readdirSync(modules).flatMap((entry) => entry.startsWith("@")
    ? readdirSync(join(modules, entry)).map((name) => join(entry, name)) : [entry]);
  for (const name of names) {
    const path = join(modules, name);
    if (name.startsWith(".") || !existsSync(path) || !kept.has(realpathSync(path))) rmSync(path, { recursive: true, force: true });
    else prune(join(path, "node_modules"));
  }
  for (const scope of readdirSync(modules).filter((entry) => entry.startsWith("@"))) {
    if (readdirSync(join(modules, scope)).length === 0) rmSync(join(modules, scope), { recursive: true });
  }
}

const workspaces = ["services/backend", "packages/shared"].map((path) => join(root, path));
for (const workspace of workspaces) keep(workspace);
for (const folder of [root, ...workspaces]) prune(join(folder, "node_modules"));
console.log(`runtime packages kept: ${kept.size - workspaces.length}`);
