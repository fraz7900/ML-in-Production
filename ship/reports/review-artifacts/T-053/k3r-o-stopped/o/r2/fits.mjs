// Says which planted faults do not fit the files of the present head (their `from` must stand exactly once).
import { readFileSync } from "node:fs";

const { FAULTS } = await import(`./${process.argv[2]}.mjs`);
for (const [name, { edits }] of Object.entries(FAULTS)) for (const [file, from] of edits) {
  const text = readFileSync(new URL(`../../../projects/yaarian/services/backend/src/${file}`, import.meta.url), "utf8");
  const n = text.split(from).length - 1;
  if (n !== 1) console.log(`${name}: ${n} in ${file}`);
}
console.log(`${Object.keys(FAULTS).length} faults`);
