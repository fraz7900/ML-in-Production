// Edits of my own scratch files only: node edit.mjs <file in this folder> <json file with [[from, to], ...]>
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
const at = (name) => resolve(import.meta.dirname, basename(name));
let text = readFileSync(at(process.argv[2]), "utf8");
for (const [from, to] of JSON.parse(readFileSync(at(process.argv[3]), "utf8"))) {
  if (!text.includes(from)) throw new Error(`not there: ${from}`);
  text = text.replaceAll(from, () => to);
}
writeFileSync(at(process.argv[2]), text);
