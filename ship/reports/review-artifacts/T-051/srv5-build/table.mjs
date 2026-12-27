// Prints the time table of the pull request from logs/time-before.json and logs/time-after.json.
import { readFileSync } from "node:fs";

const read = (label) => JSON.parse(readFileSync(new URL(`./logs/time-${label}.json`, import.meta.url), "utf8"));
const after = new Map(read("after").map((row) => [row.file, row]));
const before = read("before");
const s = (value) => value.toFixed(1);
console.log("| `lock-sites*.test.ts` | tests | file, before (s) | file, after (s) | longest test, before (s) | longest test, after (s) |");
console.log("|---|---|---|---|---|---|");
for (const row of before) {
  const now = after.get(row.file);
  console.log(`| ${row.file.replace(/^lock-sites\.?/, "").replace(/\.?test\.ts$/, "") || "(lock-sites)"} | ${row.tests} | ${s(row.seconds)} | ${s(now.seconds)} | ${s(row.longest)} | ${s(now.longest)} |`);
}
const sum = (rows) => rows.reduce((n, row) => n + row.seconds, 0);
console.log(`| **all 17** | ${before.reduce((n, row) => n + row.tests, 0)} | **${s(sum(before))}** | **${s(sum([...after.values()]))}** | | |`);
