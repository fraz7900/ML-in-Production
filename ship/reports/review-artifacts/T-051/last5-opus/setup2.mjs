// Review only: repairs the paths of the copies that setup.mjs left wrong; no check is changed.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const edit = (name, pairs) => {
  const at = path.join(here, name);
  const old = readFileSync(at, "utf8");
  const next = pairs.reduce((text, [from, to]) => text.replaceAll(from, to), old);
  if (next !== old) { writeFileSync(at, next); console.log("path", name); }
};
const deep = [['"../../projects/yaarian', `"${root}/projects/yaarian`]];
edit("astra-a14/a14.test.ts", deep);
edit("astra-a14/faulty.js", deep);
edit("loader.config.js", [["**/last4-opus/*.test.ts", "**/last5-O/*.test.ts"]]);
