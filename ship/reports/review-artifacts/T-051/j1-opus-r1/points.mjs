import { readFileSync } from "node:fs";
const dir = "/home/fraz79/projects/paseo-trial-repo/data/reviews/";
const want = /F-T-052-16[2-7]$|F-T-052-191$|F-T-051-17[1-4]$|F-T-051-14[345]$|F-T-052-9[689]$|F-T-053-(288|289|301|316)$/;
for (const f of ["t052-e4-opus-r1", "t052-e9d-opus-r3", "t051-h1e-opus-r1", "t051-h15b-opus-r1", "t052-e2c-opus-r1",
  "t053-k2c-opus-r1", "t053-k2d-opus-r1", "t053-k2e-opus-r1"]) {
  const file = JSON.parse(readFileSync(`${dir}${f}.json`, "utf8"));
  if (process.argv[2] === "keys") { console.log(f, Object.keys(file), Object.keys(file.findings[0])); continue; }
  for (const p of file.findings) if (want.test(p.id)) {
    console.log(`## ${p.id} ${p.severity} ${p.class} ${p.status} ${p.file}:${p.line}\n${p.title}\nEV: ${p.evidence}\nTEST: ${p.test}\n`);
  }
}
