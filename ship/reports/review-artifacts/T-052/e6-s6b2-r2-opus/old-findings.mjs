// Prints the earlier findings by id from the saved result files. Reads only.
import { readFileSync, readdirSync, existsSync } from "node:fs";
const root = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052";
const want = new Set(["1921", "1922", "1882", "1923", "1883", "1884", "2000", "2010"]);
for (const dir of readdirSync(root).filter((d) => d.startsWith("e6-s6b2"))) {
  if (!existsSync(`${root}/${dir}/result.json`)) continue;
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    if (typeof x.id === "string" && want.has(x.id.split("-").pop())) console.log(`\n${dir} ${x.id} ${x.severity} ${x.status} ${x.file}:${x.line}\n  ${x.title}\n  ${String(x.evidence).slice(0, 900)}\n  TEST ${String(typeof x.test === "string" ? x.test : JSON.stringify(x.test)).slice(0, 300)}`);
    else Object.values(x).forEach(walk);
  };
  walk(JSON.parse(readFileSync(`${root}/${dir}/result.json`, "utf8")));
}
