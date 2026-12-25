// scripts/check-image.ts with one part taken out, as a copy in this folder: does its own made-up list turn red?
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const source = readFileSync(new URL("../../../projects/yaarian/scripts/check-image.ts", import.meta.url), "utf8");
const FAULTS = {
  control: ["", ""],
  "needed peers forgotten": [", ...peers]", "]"],
  "optional dependencies forgotten": ["{ ...dependencies, ...optionalDependencies }", "{ ...dependencies }"],
  "shared not walked": ["workspaces.forEach(keep);", "keep(workspaces[0]!);"],
  "workspace folders not read": ["(?:(?:services\\/backend|packages\\/shared)\\/)?node_modules", "node_modules"],
  "another platform's package asked": ["|| elsewhere(lock[path]!)", ""],
  "os not looked at": ["fits(os, platform.os) && ", ""],
  "libc not looked at": [" && fits(libc, platform.libc)", ""],
  "versions not compared": ["version === undefined || found[path] === version", "true"],
  "an empty folder passes": ["found[path] === version", "[version, undefined].includes(found[path])"],
  "apps not refused": ["^\\/app\\/apps(\\/|$)|", ""],
  ".bin not refused": ["|\\/node_modules\\/\\.bin(\\/|$)", ""],
};
const folder = new URL("../check-copies/", import.meta.url);
mkdirSync(folder, { recursive: true });
await Promise.all(Object.entries(FAULTS).map(async ([name, [from, to]], index) => {
  if (from && source.split(from).length !== 2) return console.log(`${name}: does not fit`);
  const file = new URL(`copy-${index}.ts`, folder);
  writeFileSync(file, source.replace(from, () => to));
  const child = spawn(process.execPath, [file.pathname], { stdio: ["ignore", "pipe", "pipe"], timeout: 20_000 });
  let error = "";
  child.stderr.on("data", (data) => { error += data; });
  child.stdout.resume();
  const code = await new Promise((resolve) => child.on("close", resolve));
  console.log(`${name}: exit ${code} ${/AssertionError[^\n]*/.exec(error)?.[0] ?? error.slice(0, 200)}`);
}));
