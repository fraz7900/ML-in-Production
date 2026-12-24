import { readFileSync } from "node:fs";
const root = "/home/fraz79/projects/paseo-trial-repo/data/reviews/";
const ids = new Set(["1461", "1462", "1581", "1582", "1601", "1602", "1621", "1622", "1623", "1624", "1681", "1682"].map((n) => `F-T-041-${n}`));
for (const f of ["group-p1-opus-r1", "pr206-astra-r2", "pr206-opus-r2", "t041-s5c3a-astra-r1", "t041-s5c3e-opus-r1"]) {
  const data = JSON.parse(readFileSync(`${root}${f}.json`, "utf8"));
  for (const x of data.findings) if (ids.has(x.id)) console.log(`\n## ${x.id} ${x.severity} ${x.class} ${x.status} ${x.file}:${x.line} (${f})\n${x.title}\n${x.evidence}`);
}
