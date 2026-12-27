// Writes counted-lock-sites.ts: the changed scan, with every memory listed and every remembered result frozen.
import { readFileSync, writeFileSync } from "node:fs";

const source = new URL("../../projects/yaarian/services/backend/src/lock-sites.ts", import.meta.url);
const edits = [
  ["const results = new Map<string, T>();", "const results = new Map<string, T>();\n  ((globalThis as any).srv5Memories ??= []).push(results);"],
  ["results.set(text, result = read(text));", "results.set(text, result = deepFreeze(read(text)));"],
];
let text = readFileSync(source, "utf8");
for (const [from, to] of edits) {
  if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
  text = text.replace(from, () => to);
}
text += "\nfunction deepFreeze<T>(value: T): T {\n  if (Array.isArray(value)) value.forEach((item) => Object.freeze(item));\n  return Object.freeze(value);\n}\n";
writeFileSync(new URL("./counted-lock-sites.ts", import.meta.url), text);
