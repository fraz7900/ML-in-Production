// Read only: prints the findings of the last round.
import { readFileSync } from "node:fs";
for (const name of ["t053-k3stack-s", "t055-b2-stack-s"]) {
  const d = JSON.parse(readFileSync(`/home/fraz79/projects/paseo-trial-repo/data/reviews/${name}.json`, "utf8"));
  console.log("##", name, d.verdict, String(d.summary).slice(0, 700));
  for (const f of d.findings) {
    console.log(`\n${f.id} ${f.severity} ${f.class} ${f.status} ${f.title}\n  ${String(f.evidence).slice(0, 900)}\n  test: ${f.test}`);
  }
}
