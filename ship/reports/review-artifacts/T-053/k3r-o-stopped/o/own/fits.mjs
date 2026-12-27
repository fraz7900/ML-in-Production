// Which planted faults fit the head: every `from` exactly once.
import { readFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const SRC = new URL("../../../../projects/yaarian/services/backend/src/", import.meta.url).pathname;
const bad = Object.entries(FAULTS).filter(([, f]) => f.edits.some(([file, from]) =>
  readFileSync(`${SRC}${file}`, "utf8").split(from).length !== 2)).map(([name]) => name);
console.log(`${Object.keys(FAULTS).length} faults, ${bad.length} do not fit:\n${bad.join("\n")}`);
