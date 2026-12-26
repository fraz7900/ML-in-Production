// Review only: changes files of this scratch folder. Usage: node patch.mjs <pairs.json>, a list of {file, from, to}; `from` must occur once.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
for (const { file, from, to } of JSON.parse(readFileSync(process.argv[2], "utf8"))) {
  const at = path.resolve(here, file);
  if (!at.startsWith(here)) throw new Error(`outside the scratch: ${file}`);
  const parts = readFileSync(at, "utf8").split(from);
  if (parts.length !== 2) throw new Error(`${file}: ${parts.length - 1} places for ${from}`);
  writeFileSync(at, parts.join(to));
}
