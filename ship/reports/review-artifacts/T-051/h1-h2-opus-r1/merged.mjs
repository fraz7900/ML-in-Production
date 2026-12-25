// The practice head 054c3a05 with the three slices on top (tree of git merge-tree), conflicts resolved by keeping both sides; built, listed, checked.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const real = join(root, "projects/yaarian/node_modules");
const out = join(here, "merged");
mkdirSync(out);
const tar = join(here, "merged.tar");
writeFileSync(tar, execFileSync("git", ["archive", "e4296200546ecabbfd2bee10b505bbeda8038f25", "projects/yaarian/tsconfig.base.json",
  "projects/yaarian/packages", "projects/yaarian/services"], { cwd: root, maxBuffer: 1 << 28 }));
execFileSync("tar", ["-xf", tar, "-C", out]);
const project = join(out, "projects/yaarian");
const logging = join(project, "services/backend/src/logging.ts");
const text = readFileSync(logging, "utf8");
const both = text.replace(/<<<<<<< [^\n]*\n([\s\S]*?)=======\n[\s\S]*?>>>>>>> [^\n]*\n/, (_, ours) => ours.replace('"talk_delete_failed"]', '"talk_delete_failed", "not_ready", "ready_again"]'));
if (both === text || !both.includes('"ready_again"]')) throw new Error("conflict not resolved as expected");
writeFileSync(logging, both);
mkdirSync(join(project, "node_modules/@yaarian"), { recursive: true });
for (const entry of readdirSync(real)) if (entry !== "@yaarian") symlinkSync(join(real, entry), join(project, "node_modules", entry));
symlinkSync(join(project, "packages/shared"), join(project, "node_modules/@yaarian/shared"));
for (const config of ["packages/shared/tsconfig.build.json", "services/backend/tsconfig.build.json", "services/backend/tsconfig.json"]) {
  execFileSync(join(real, ".bin/tsc"), ["-p", join(project, config), ...(config.endsWith("backend/tsconfig.json") ? ["--noEmit"] : [])], { stdio: "inherit" });
  console.log("ok", config);
}
console.log(readdirSync(join(project, "services/backend/dist"), { recursive: true }).join(" "));
