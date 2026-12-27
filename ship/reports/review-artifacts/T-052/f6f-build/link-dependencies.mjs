import { mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const installed = resolve("projects/yaarian");
const copy = resolve(process.argv[2], "projects/yaarian");
const modules = join(copy, "node_modules");

mkdirSync(join(modules, "@yaarian"), { recursive: true });
for (const dependency of readdirSync(join(installed, "node_modules"))) {
  if (dependency === "@yaarian" || dependency.startsWith(".vite")) continue;
  symlinkSync(join(installed, "node_modules", dependency), join(modules, dependency));
}
for (const [name, workspace] of Object.entries({
  backend: "services/backend",
  mobile: "apps/mobile",
  shared: "packages/shared",
})) {
  symlinkSync(join(copy, workspace), join(modules, "@yaarian", name));
}
mkdirSync(join(copy, "apps/mobile/node_modules"));
symlinkSync(join(installed, "apps/mobile/node_modules/react"), join(copy, "apps/mobile/node_modules/react"));
