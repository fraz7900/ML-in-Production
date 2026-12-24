// Makes data/s6-design-rev5/node_modules: links to the packages already installed in projects/yaarian, but with
// @yaarian/shared and @yaarian/backend from the scratch copy of f96cd1d4. Installs nothing.
// Usage: node trial/link-packages.mjs
import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const folder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const installed = path.resolve(folder, "../../projects/yaarian/node_modules");
const target = path.join(folder, "node_modules");
const link = (to, from) => { if (!existsSync(from)) symlinkSync(to, from); };

mkdirSync(path.join(target, "@yaarian"), { recursive: true });
for (const name of readdirSync(installed)) {
  if (name === "@yaarian" || name.startsWith(".")) continue;
  link(path.join(installed, name), path.join(target, name));
}
link(path.join(folder, "server-copy/packages/shared"), path.join(target, "@yaarian/shared"));
link(path.join(folder, "server-copy/services/backend"), path.join(target, "@yaarian/backend"));
console.log("linked", readdirSync(target).length, "names");
