// Lists the points of the older reviews of F1, F3 and F6 and of the later ones (reads only).
import fs from "node:fs";
const dir = "/home/fraz79/projects/paseo-trial-repo/data/reviews/";
for (const f of fs.readdirSync(dir).filter((n) => /^t052-f(1|3|6[a-d]*)-/.test(n) && n.endsWith(".json"))) {
  const j = JSON.parse(fs.readFileSync(dir + f, "utf8"));
  console.log("==", f, j.verdict);
  for (const x of j.findings ?? []) console.log(" ", String(x.id).replace("F-T-052-", ""), x.severity, x.class, "|", String(x.title).slice(0, 170));
}
