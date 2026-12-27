// Sums up logs/compare.jsonl.
import { readFileSync } from "node:fs";

const files = readFileSync(new URL("./logs/compare.jsonl", import.meta.url), "utf8").trim().split("\n").map((line) => JSON.parse(line));
const calls = files.flatMap((f) => f.calls);
console.log(`test files ${files.length}, calls ${calls.length}, distinct inputs ${new Set(calls.map((c) => c.name + c.input)).size}`);
console.log(`differences ${calls.filter((c) => !c.same).length}, results compared ${calls.reduce((n, c) => n + c.found, 0)}`);
for (const name of new Set(calls.map((c) => c.name))) console.log(`  ${name}: ${calls.filter((c) => c.name === name).length}`);
const sum = (memories, key) => memories.reduce((n, m) => n + m[key], 0);
for (const f of files.sort((a, b) => sum(b.memories, "keyChars") - sum(a.memories, "keyChars")).slice(0, 5)) {
  console.log(`${f.file}: ${sum(f.memories, "entries")} texts, ${(sum(f.memories, "keyChars") / 1e6).toFixed(1)} M chars of keys `
    + `(per memory: ${f.memories.map((m) => `${m.entries}/${(m.keyChars / 1e6).toFixed(1)}M`).join(" ")})`);
}
