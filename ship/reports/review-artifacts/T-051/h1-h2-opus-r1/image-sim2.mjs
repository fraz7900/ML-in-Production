// The final stage of the Dockerfile without Docker: runtime closure of the lockfile + dist + migrations, copied as COPY would.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const { packages } = JSON.parse(readFileSync(join(project, "package-lock.json"), "utf8"));
const find = (from, name) => {
  for (let at = from; ; at = at.includes("/node_modules/") ? at.slice(0, at.lastIndexOf("/node_modules/")) : "") {
    const path = `${at ? `${at}/` : ""}node_modules/${name}`;
    if (packages[path]) return path;
    if (!at) return undefined;
  }
};
const wanted = new Set();
const missing = [];
const queue = ["packages/shared", "services/backend"];
while (queue.length) {
  const at = queue.pop();
  const entry = packages[at];
  const optional = new Set([...Object.keys(entry.optionalDependencies ?? {}),
    ...Object.entries(entry.peerDependenciesMeta ?? {}).filter(([, meta]) => meta.optional).map(([name]) => name)]);
  for (const name of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies, ...entry.peerDependencies })) {
    const path = find(at, name);
    if (!path) { if (!optional.has(name)) missing.push([at, name]); continue; }
    if (packages[path].link || wanted.has(path)) continue;
    if (optional.has(name) && !entry.dependencies?.[name] && !entry.optionalDependencies?.[name]) continue;
    wanted.add(path);
    queue.push(path);
  }
}
const app = join(here, "img2/app");
mkdirSync(app, { recursive: true });
for (const path of wanted) {
  if (!existsSync(join(project, path))) { missing.push(["not installed here", path]); continue; }
  cpSync(join(project, path), join(app, path), { recursive: true, filter: (from) => !from.slice(join(project, path).length).includes("/node_modules") });
}
mkdirSync(join(app, "node_modules/@yaarian"), { recursive: true });
symlinkSync("../../packages/shared", join(app, "node_modules/@yaarian/shared"));
symlinkSync("../../services/backend", join(app, "node_modules/@yaarian/backend"));
for (const path of ["package.json", "packages/shared/package.json", "packages/shared/dist", "services/backend/package.json",
  "services/backend/dist", "services/backend/migrations"]) cpSync(join(project, path), join(app, path), { recursive: true });
const all = readdirSync(app, { recursive: true }).map((path) => `/app/${path}`);
writeFileSync(join(here, "img2-paths.txt"), all.join("\n"));
console.log({ packages: wanted.size, missing, files: all.length, tsx: all.filter((p) => /node_modules\/(tsx|typescript|vitest|vite|esbuild)(\/|$)/.test(p)).length });
console.log([...wanted].map((p) => p.replace(/^node_modules\//, "")).sort().join(" "));
