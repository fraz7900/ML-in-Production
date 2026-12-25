// node tree.mjs <commit or tree> <name>: unpacks the server's sources of that commit here and builds them there.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const [commit, name] = process.argv.slice(2);
const out = join(here, name);
mkdirSync(out);
const tar = join(here, `${name}.tar`);
writeFileSync(tar, execFileSync("git", ["archive", commit, "projects/yaarian/package.json", "projects/yaarian/tsconfig.base.json",
  "projects/yaarian/packages", "projects/yaarian/services"], { cwd: root, maxBuffer: 1 << 28 }));
execFileSync("tar", ["-xf", tar, "-C", out]);
const project = join(out, "projects/yaarian");
const real = join(root, "projects/yaarian/node_modules");
mkdirSync(join(project, "node_modules/@yaarian"), { recursive: true });
for (const entry of readdirSync(real)) {
  if (entry !== "@yaarian") symlinkSync(join(real, entry), join(project, "node_modules", entry));
}
symlinkSync(join(project, "packages/shared"), join(project, "node_modules/@yaarian/shared"));
const tsc = join(real, ".bin/tsc");
for (const config of ["packages/shared/tsconfig.build.json", "services/backend/tsconfig.build.json"]) {
  execFileSync(tsc, ["-p", join(project, config)], { stdio: "inherit" });
}
console.log("built", project);
