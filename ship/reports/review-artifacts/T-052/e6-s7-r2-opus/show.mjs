// From a verbose vitest log: per project how many tests passed, and each red test with the start of its message.
import { readFileSync } from "node:fs";
const log = readFileSync(process.argv[2], "utf8").replace(/\u001b\[[0-9;]*m/g, "");
const per = new Map();
for (const m of log.matchAll(/^\s*([✓×↓])\s+(\S+@\S+)?\s*(.*)$/gm)) {
  const key = m[2] ?? "-";
  const at = per.get(key) ?? { ok: 0, red: 0 };
  if (m[1] === "✓") at.ok++; else if (m[1] === "×") at.red++;
  per.set(key, at);
}
for (const [key, { ok, red }] of per) console.log(`${red ? "RED  " : "green"} ${key}: ${ok} passed, ${red} failed`);
for (const block of log.split(/^\s*FAIL\s+/m).slice(1)) {
  const [head, ...rest] = block.split("\n");
  const body = rest.join(" ").replace(/last=\[[^\]]*\]/g, "last=[..]").replace(/\s+/g, " ").slice(0, Number(process.argv[3] ?? 300));
  console.log(`- ${head.replace(/ > T-052[^>]*>/, " >").slice(0, 150)}\n    ${body}`);
}
console.log(log.split("\n").filter((line) => /^\s*(Test Files|Tests|Duration|Error|Startup)/.test(line)).join("\n"));
