// The empty dist: the exact step of build:server, with a harmless second half, in folders of its own below this one.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const real = JSON.parse(readFileSync(join(here, "../../projects/yaarian/services/backend/package.json"), "utf8"));
const step = real.scripts["build:server"].split(" && ")[0];
console.log("step:", step);
const base = mkdtempSync(join(here, "dist-"));
const there = (path) => { try { lstatSync(path); return true; } catch { return false; } };

function project(name) {
  const root = join(base, name);
  const pkg = join(root, "services/backend");
  mkdirSync(pkg, { recursive: true });
  mkdirSync(join(root, "dist"));
  writeFileSync(join(root, "dist/keep.js"), "");
  mkdirSync(join(root, "outside"));
  writeFileSync(join(root, "outside/keep.js"), "");
  mkdirSync(join(pkg, "src"));
  writeFileSync(join(pkg, "src/keep.ts"), "");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "r", private: true, workspaces: ["services/backend"] }));
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "b", version: "1.0.0", scripts: { "build:server": step } }));
  return { root, pkg };
}
const show = (label, { root, pkg }) => console.log(label, {
  distGone: !there(join(pkg, "dist")), rootDistKept: existsSync(join(root, "dist/keep.js")),
  outsideKept: existsSync(join(root, "outside/keep.js")), srcKept: existsSync(join(pkg, "src/keep.ts")),
});

for (const [label, cwd, args] of [
  ["in the package", "pkg", ["run", "build:server"]],
  ["in its src", "src", ["run", "build:server"]],
  ["-w from the root", "root", ["run", "build:server", "-w", "b"]],
  ["--prefix from elsewhere", "here", ["run", "build:server", "--prefix", "PKG"]],
]) {
  const p = project(label.replace(/\W+/g, "_"));
  mkdirSync(join(p.pkg, "dist/deep"), { recursive: true });
  writeFileSync(join(p.pkg, "dist/deep/old.js"), "");
  symlinkSync(join(p.root, "outside"), join(p.pkg, "dist/link"));
  const from = { pkg: p.pkg, src: join(p.pkg, "src"), root: p.root, here }[cwd];
  execFileSync("npm", args.map((arg) => (arg === "PKG" ? p.pkg : arg)), { cwd: from, stdio: "pipe" });
  show(label, p);
}
const linked = project("dist_is_a_link");
symlinkSync(join(linked.root, "outside"), join(linked.pkg, "dist"));
execFileSync("npm", ["run", "build:server"], { cwd: linked.pkg, stdio: "pipe" });
show("dist is a link", linked);
const none = project("no_dist");
execFileSync("npm", ["run", "build:server"], { cwd: none.pkg, stdio: "pipe" });
show("no dist", none);
