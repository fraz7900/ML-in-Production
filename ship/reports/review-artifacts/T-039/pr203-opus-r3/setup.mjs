// Makes changed copies of the scripts folder, only inside data/pr203-opus-r3/trees. Changes no file in place.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const yaarian = join(root, "projects/yaarian");
export const trees = join(here, "trees");

export function makeTree(name, edits = [], ref) {
  const dir = join(trees, name);
  if (existsSync(dir)) throw new Error(`tree ${name} exists already`);
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const f of readdirSync(join(yaarian, "scripts"))) copyFileSync(join(yaarian, "scripts", f), join(dir, "scripts", f));
  for (const f of ["package.json", "tsconfig.base.json"]) copyFileSync(join(yaarian, f), join(dir, f));
  for (const f of ["node_modules", "services", "packages"]) symlinkSync(join(yaarian, f), join(dir, f));
  if (ref) {
    writeFileSync(join(dir, "scripts/e2e-backend.ts"),
      execFileSync("git", ["show", `${ref}:projects/yaarian/scripts/e2e-backend.ts`], { cwd: root }));
  }
  for (const [file, from, to] of edits) {
    const p = join(dir, "scripts", file);
    const text = readFileSync(p, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: pattern found ${text.split(from).length - 1} times`);
    writeFileSync(p, text.replace(from, () => to));
  }
  return dir;
}
