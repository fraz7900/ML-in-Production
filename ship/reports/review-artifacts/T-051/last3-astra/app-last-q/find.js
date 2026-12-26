// node find.js <id-number>...  prints the findings with these numbers from the saved review files (read only)
const fs = require("fs");
const path = require("path");
const dir = "/home/fraz79/projects/paseo-trial-repo/data/reviews";
const want = new Set(process.argv.slice(2));
for (const file of fs.readdirSync(dir)) {
  if (!/^t(048-a7|052-a7|054-l)/.test(file) || file.includes("ledger")) continue;
  const doc = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  for (const f of doc.findings ?? []) {
    const n = f.id.split("-").pop();
    if (want.has(n)) console.log(`== ${file} ${f.id} ${f.severity} ${f.class} ${f.status} ${f.file}:${f.line}\n${f.title}\n${f.evidence}\nTEST ${JSON.stringify(f.test)}\n`);
  }
}
