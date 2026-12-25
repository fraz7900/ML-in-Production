// The content rules of check-image.ts: my faults in the rules, and paths of my own against the rules as they are.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../../projects/yaarian/scripts/check-image.ts"), "utf8");
mkdirSync(join(here, "rules"), { recursive: true });
const variants = {
  asIs: ["", ""],
  noLockSites: ["|lock-sites[^/]*", ""],
  noFixtures: ["(harness|fixtures)", "(harness)"],
  noTestFolders: ["|\\/(__tests__|tests?)(\\/|$)", ""],
  noSpec: ["(test|spec)", "(test)"],
  noSeed: ["|seed\\.js", ""],
  noTsx: ["(tsx(\\/|$)|\\.bin\\/tsx$)", "(\\.bin\\/tsx$)"],
  noGit: ["|\\.git)", ")"],
  noSourceTs: ["|(?<!\\.d)\\.ts$", ""],
};
for (const [name, [from, to]] of Object.entries(variants)) {
  if (!source.includes(from)) { console.log(name, "TEXT NOT FOUND"); continue; }
  const file = join(here, "rules", `${name}.ts`);
  writeFileSync(file, source.replace(from, () => to));
  let red = false;
  try { execFileSync(process.execPath, [file], { stdio: "pipe" }); } catch { red = true; }
  console.log(name, red ? "red" : "green");
}
const { inspect } = await import(pathToFileURL(join(here, "rules/asIs.ts")).href);
for (const path of ["/app/node_modules/typescript/lib/tsc.js", "/app/node_modules/vitest/index.js", "/app/node_modules/esbuild/bin/esbuild",
  "/app/.env-production", "/app/production.env", "/app/.npmrc", "/app/server.pem", "/app/services/backend/data/dump.sql", "/app/services/backend/README.md"]) {
  console.log(inspect([path]).refused.length ? "refused" : "PASSES ", path);
}
const list = (file) => readFileSync(join(here, file), "utf8").split("\n");
const sim = inspect(list("img2-paths.txt"));
console.log("simulated image: refused", sim.refused, "tests of others", sim.theirTestFiles.length);
