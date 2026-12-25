// T-051 H1d review: what prune-runtime.mjs does when it is started in the wrong place. Only small made-up folders below
// this file's own folder; no link leads to a real node_modules. Usage: node prune-cases.mjs <path of prune-runtime.mjs>
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = resolve(process.argv[2]);
const base = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), "cases-"));

function pkg(folder, content = {}) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify(content));
}
// A checkout in small: a runtime package "run" (needs "deep"), a dev tool "tool", a mobile package "phone".
function modules(folder) {
  pkg(join(folder, "run"), { dependencies: { deep: "1" } });
  pkg(join(folder, "deep"));
  pkg(join(folder, "tool"));
  pkg(join(folder, "@s/tool"));
  pkg(join(folder, "phone"));
}
function checkout(folder) {
  pkg(folder);
  pkg(join(folder, "services/backend"), { dependencies: { run: "1" }, devDependencies: { tool: "1" } });
  pkg(join(folder, "packages/shared"));
  pkg(join(folder, "apps/mobile"), { dependencies: { phone: "1" } });
}
const list = (folder) => existsSync(folder) ? readdirSync(folder).flatMap((name) => name.startsWith("@")
  ? [name, ...readdirSync(join(folder, name)).map((inner) => `${name}/${inner}`)] : [name]).join(" ") : "GONE";
function run(title, cwd, args, watched) {
  const before = list(watched);
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  const error = /^\w*Error: .*/m.exec(stderr)?.[0] ?? "";
  console.log(`\n${title}\n  exit ${status} ${stdout.trim()} ${error.replaceAll(base, "<base>")}\n  before: ${before}\n  after:  ${list(watched)}`);
}

let root = join(base, "a/yaarian");
checkout(root); modules(join(root, "node_modules"));
run("1 started in services/backend, no argument", join(root, "services/backend"), [], join(root, "node_modules"));
run("2 a folder that does not exist", root, [join(base, "nothing")], join(root, "node_modules"));
run("3 the folder above the checkout", root, [join(base, "a")], join(root, "node_modules"));
run("4 started in the checkout, no argument", root, [], join(root, "node_modules"));

root = join(base, "b/yaarian");
checkout(root); modules(join(base, "b/elsewhere/node_modules"));
symlinkSync("../elsewhere/node_modules", join(root, "node_modules"));
run("5 node_modules is a link to a folder with another name", root, [root], join(base, "b/elsewhere/node_modules"));

root = join(base, "c/yaarian");
checkout(root); modules(join(base, "c/yaarian-2/node_modules"));
symlinkSync("../yaarian-2/node_modules", join(root, "node_modules"));
run("6 node_modules is a link to a neighbour whose name begins the same", root, [root], join(base, "c/yaarian-2/node_modules"));

root = join(base, "d/yaarian");
checkout(root); modules(join(root, "node_modules"));
pkg(join(base, "d/other/@t/x")); pkg(join(base, "d/other/plain"));
symlinkSync("../../other/@t", join(root, "node_modules/@t"));
symlinkSync("../../other/plain", join(root, "node_modules/plain"));
run("7 a scope folder is a link outside", root, [root], join(base, "d/other/@t"));
console.log(`  a single package that is a link outside: ${list(join(base, "d/other"))}`);
