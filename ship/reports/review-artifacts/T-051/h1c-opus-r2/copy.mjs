// node copy.mjs: one copy of the server's sources for each fault, to be built and tested there by build.test.ts.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const faults = {
  poolNeverClosed: ["src/app.ts", "await readyPool.end();", ""],
  // The early handler stays after the start and cuts the ordinary close.
  earlyHandlerStays: ["src/index.ts", "process.off(\"SIGTERM\", endStart);", ""],
};
const tar = join(here, "copy.tar");
writeFileSync(tar, execFileSync("git", ["archive", "6094e934", "projects/yaarian/package.json", "projects/yaarian/tsconfig.base.json",
  "projects/yaarian/packages", "projects/yaarian/services"], { cwd: root, maxBuffer: 1 << 28 }));
const real = join(root, "projects/yaarian/node_modules");
for (const [name, [file, from, to]] of Object.entries(faults)) {
  const out = join(here, name);
  mkdirSync(out);
  execFileSync("tar", ["-xf", tar, "-C", out]);
  const project = join(out, "projects/yaarian");
  mkdirSync(join(project, "node_modules/@yaarian"), { recursive: true });
  for (const entry of readdirSync(real)) {
    if (entry !== "@yaarian" && entry !== ".vite" && entry !== ".vitest") symlinkSync(join(real, entry), join(project, "node_modules", entry));
  }
  symlinkSync(join(project, "packages/shared"), join(project, "node_modules/@yaarian/shared"));
  execFileSync(join(real, ".bin/tsc"), ["-p", join(project, "packages/shared/tsconfig.build.json")], { stdio: "inherit" });
  const path = join(project, "services/backend", file);
  const code = readFileSync(path, "utf8");
  if (!code.includes(from)) throw new Error(`fault ${name}: text not found`);
  writeFileSync(path, code.replace(from, () => to));
  console.log("ready", name);
}
