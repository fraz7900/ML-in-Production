// Writes new-lock-sites.ts: the head's scan, unchanged but for a list of its memories, so that each remembered result can be read
// again afterwards and compared.
import { readFileSync, writeFileSync } from "node:fs";

const from = "const results = new Map<string, T>();";
const text = readFileSync(new URL("../../projects/yaarian/services/backend/src/lock-sites.ts", import.meta.url), "utf8");
if (text.split(from).length !== 2) throw new Error("place not found once");
writeFileSync(new URL("./new-lock-sites.ts", import.meta.url),
  text.replace(from, () => `${from}\n  ((globalThis as any).memories ??= []).push({ results, read });`));
