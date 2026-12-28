// Compiles the non-test sources of packages/shared at cda2c021 and at the head without comments, in memory, and compares:
// the emitted JavaScript of every file, and the source text of every file with all comments taken out (types included).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const top = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ts = createRequire(resolve(top, "projects/yaarian/package.json"))("typescript");
const git = (...args) => {
  const run = spawnSync("git", args, { cwd: top, encoding: "utf8", maxBuffer: 1 << 26 });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout;
};
const A = "cda2c02115d9050ca69e2967e2373357bd0992cf";
const B = "b87021e422a2a1777498963d73a2a89fee60dc4e";
const dir = "projects/yaarian/packages/shared/";
const list = (rev) => git("ls-tree", "-r", "--name-only", rev, dir).trim().split("\n");
const tokens = (text) => {
  // Printed again from the tree without any comment, doc comments included; types stay in.
  const file = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);
  return ts.createPrinter({ removeComments: true }).printFile(file);
};
const js = (text) => ts.transpileModule(text, { compilerOptions: { target: "ES2023", module: "ESNext", removeComments: true } }).outputText;
const [a, b] = [list(A), list(B)];
console.log("same list of files:", JSON.stringify(a) === JSON.stringify(b), a.length);
for (const name of b) {
  const [was, is] = [git("show", `${A}:${name}`), git("show", `${B}:${name}`)];
  if (was === is) continue;
  console.log(name, "| same tokens without comments:", tokens(was) === tokens(is), "| same JavaScript:", js(was) === js(is));
}
