// Review only. The old probes lie one folder deeper here: every relative path to projects/yaarian becomes absolute.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../projects/yaarian");
const FOLDERS = ["app-last-q", "app-last-p", "astra-a14", "astra-a15", "astra-a10", "astra-a11", "a7hij"];
let changed = 0;
const walk = (folder) => {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const file = join(folder, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(ts|js|mjs)$/.test(entry.name)) {
      const text = readFileSync(file, "utf8");
      const next = text
        .replace(/__dirname\s*\+\s*"\/(?:\.\.\/)+projects\/yaarian/g, `"${root}`)
        .replace(/(["'`])(?:\.\.\/)+projects\/yaarian/g, `$1${root}`);
      if (next !== text) {
        writeFileSync(file, next);
        changed += 1;
      }
    }
  }
};
for (const folder of FOLDERS) walk(join(here, folder));
console.log(`${changed} files`);
