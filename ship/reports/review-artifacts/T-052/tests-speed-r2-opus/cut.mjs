// plant-edits.mjs: the lists of the fix pass's plant.mjs without its writing part.
import { readFileSync, writeFileSync } from "node:fs";

const text = readFileSync(process.argv[2], "utf8");
const end = text.indexOf("\nfor (const copy of");
if (end < 0) throw new Error("no writing part");
const head = text.slice(0, end).replace("const EDITS", "export const EDITS").replace("const PLANT", "export const PLANT")
  .replace("const LEAK", "export const LEAK");
writeFileSync(new URL("./plant-edits.mjs", import.meta.url), head);
