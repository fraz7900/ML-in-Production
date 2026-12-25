// T-051 H1e review: faults in copies of check-image.ts. Does its own made-up list turn red, and does the real image?
// Usage: node check-faults.mjs <check-image.ts> <package-lock.json> <paths.txt>
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [, , checkFile, lockFile, pathsFile] = process.argv;
const here = fileURLToPath(new URL("rules/", import.meta.url));
mkdirSync(here, { recursive: true });
const source = readFileSync(checkFile, "utf8");
const faults = [
  ["no fault", "", ""],
  ["extra never named", "extra: installed.filter((path) => !expected.includes(path))", "extra: installed.filter(() => false)"],
  ["missing never named", "missing: expected.filter((path) => !installed.includes(path))", "missing: expected.filter(() => false)"],
  ["nested version not looked for", "for (let at = from; ;", "for (let at = \"\"; ;"],
  ["optional peers count as needed", ".filter((name) => !peerDependenciesMeta?.[name]?.optional)", ""],
  ["needed peers forgotten", "...peers]) {", "]) {"],
  ["optional dependencies forgotten", "{ ...dependencies, ...optionalDependencies }", "{ ...dependencies }"],
  ["shared not walked", "const workspaces = [\"services/backend\", \"packages/shared\"];", "const workspaces = [\"services/backend\"];"],
  ["scoped packages not read from the image", "node_modules\\/(?:@[^/]+\\/)?[^@./][^/]*(?:", "node_modules\\/[^@./][^/]*(?:"],
  ["workspace folders not read from the image", "(?:(?:services\\/backend|packages\\/shared)\\/)?", ""],
];
const run = `
const [, , lockFile, pathsFile] = process.argv; process.argv.length = 2;
const { readFileSync } = await import("node:fs");
const { compare, runtimePackages } = await import("./changed.ts");
const paths = readFileSync(pathsFile, "utf8").split("\\n").filter(Boolean);
const packages = JSON.parse(readFileSync(lockFile, "utf8")).packages;
const { extra, missing } = compare(runtimePackages(packages), paths);
const more = compare(runtimePackages(packages), [...paths, "/app/services/backend/node_modules/tsx"]).extra.length - extra.length;
console.log("REAL", extra.length, missing.length, more);
`;
writeFileSync(`${here}real.mjs`, run);
for (const [name, from, to] of faults) {
  if (from && source.split(from).length !== 2) { console.log(`NOT APPLIED ${name}`); continue; }
  writeFileSync(`${here}changed.ts`, from ? source.replace(from, () => to) : source);
  const own = spawnSync(process.execPath, [`${here}changed.ts`], { encoding: "utf8", timeout: 10_000 });
  const real = spawnSync(process.execPath, [`${here}real.mjs`, lockFile, pathsFile], { encoding: "utf8", timeout: 10_000 });
  console.log(`APPLIED ${name}: own list ${own.status === 0 ? "GREEN" : "red"}; real image: ${/REAL.*/.exec(real.stdout)?.[0] ?? "red (own list stops it)"}`);
}
