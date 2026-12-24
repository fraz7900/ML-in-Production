// What the lock scan of f96cd1d4 says of the patched copy: the talk key needs an entry in it, and nothing else does.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { s0Violations } from "../server-copy/services/backend/src/lock-sites.js";

const root = fileURLToPath(new URL("../server-copy/services/backend/src", import.meta.url));
const sources = new Map<string, string>();
const walk = (folder: string) => {
  for (const name of readdirSync(folder)) {
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) { if (name !== "lock-sites-fixtures") walk(full); continue; }
    if (/\.ts$/.test(name) && !/\.test\.ts$|^test-|harness|fixtures|^lock-sites/.test(name)) sources.set(path.relative(root, full), readFileSync(full, "utf8"));
  }
};
walk(root);
console.log(sources.size, "files");
for (const { rule, file } of s0Violations(sources)) console.log(rule, "|", file);
