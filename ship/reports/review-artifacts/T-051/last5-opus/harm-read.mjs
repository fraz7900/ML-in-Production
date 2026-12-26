// Review only: reads log-harm.txt; for each probe and fault: red rows beyond the base, and measured lines that differ from the base.
import fs from "node:fs";
const parts = fs.readFileSync("data/last5-O/log-harm.txt", "utf8").split("\n===== ").slice(1);
const base = {};
for (const part of parts) {
  const [head, ...rest] = part.split("\n");
  const [probe, fault] = head.split(" ");
  const text = rest.join("\n");
  const red = [...new Set([...text.matchAll(/^ {2}● (.*)$/gm)].map((m) => m[1]))];
  const said = [...text.matchAll(/console\.log\n\s+(.*)$/gm)].map((m) => m[1].slice(0, 260));
  const tally = (text.match(/^Tests:.*$/m) ?? ["KILLED OR ENDLESS"])[0];
  if (fault === "none") { base[probe] = { red, said }; console.log(`\n## ${probe} base ${tally} red: ${red.map((r) => r.slice(0, 40)).join(" | ")}`); continue; }
  const b = base[probe];
  const put = text.includes(`fault ${fault} put in`);
  console.log(`${fault} ${put ? "" : "NOT PUT IN "}${tally}`);
  for (const one of red.filter((r) => !b.red.includes(r)).slice(0, 4)) console.log(`   RED ${one.slice(0, 150)}`);
  for (const one of said.filter((s) => !b.said.includes(s)).slice(0, 4)) console.log(`   now ${one}`);
}
console.log("\nbase says"); for (const [p, b] of Object.entries(base)) for (const s of b.said.slice(0, 8)) console.log(p, s.slice(0, 220));
