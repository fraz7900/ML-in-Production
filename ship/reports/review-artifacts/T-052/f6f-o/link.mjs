// node data/f6f-o/link.mjs a b c: gives each clean copy its own node_modules folder. Every package is a link to the installed one, but
// @yaarian/* points into the copy itself, so that a missing build of packages/shared would be seen. No Vitest cache is linked.
import fs from "node:fs";
import path from "node:path";
const installed = path.resolve("projects/yaarian");
for (const name of process.argv.slice(2)) {
  const copy = path.resolve("data/f6f-o", name, "projects/yaarian");
  const modules = path.join(copy, "node_modules");
  for (const built of ["services/backend/dist", "packages/shared/dist", "node_modules"]) if (fs.existsSync(path.join(copy, built))) throw Error("not clean: " + built);
  fs.mkdirSync(path.join(modules, "@yaarian"), { recursive: true });
  for (const entry of fs.readdirSync(path.join(installed, "node_modules"))) {
    if (entry === "@yaarian" || entry.startsWith(".vite")) continue;
    fs.symlinkSync(path.join(installed, "node_modules", entry), path.join(modules, entry));
  }
  for (const [pkg, at] of [["backend", "services/backend"], ["mobile", "apps/mobile"], ["shared", "packages/shared"]]) fs.symlinkSync(path.join(copy, at), path.join(modules, "@yaarian", pkg));
  console.log(name, fs.readdirSync(modules).length);
}
