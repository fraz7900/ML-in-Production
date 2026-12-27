// Copies the old probes with only the database name and the scratch folder changed, and the base version of db.ts.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const art = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/";
const out = "data/f6e-o/";
const adapt = (s) => s.replaceAll("f6rs_test", "f6eo_test").replaceAll("f6ds_test", "f6eo_test")
  .replace('await root.query("CREATE DATABASE yaarian_f6eo_test")\n', "")
  .replaceAll("data/f6r-s/","data/f6e-o/").replaceAll("data/f6d-s/", "data/f6e-o/");
for (const [dir, names] of [["f6d-s", ["base", "holds", "b", "small", "overflow", "full", "traced", "pairs", "timing", "more", "drop", "plan", "churn"]],
  ["f6r-s", ["clock", "f1", "loop", "step", "queue"]]]) {
  for (const n of names) fs.writeFileSync(out + n + ".mts", adapt(fs.readFileSync(`${art}${dir}/${n}.mts`, "utf8")));
}
const old = execFileSync("git", ["show", "1155aa46e205ff3db74ffcea33e21226bc8bf068:projects/yaarian/services/backend/src/db.ts"], { encoding: "utf8" });
fs.writeFileSync(out + "old-db.mts", old.replace('"./http.js"', '"../../projects/yaarian/services/backend/src/http.ts"')
  .replace(/import \{ Client, (.*?) \} from "pg";/, 'import pg from "../../projects/yaarian/node_modules/pg/lib/index.js"; const { Client } = pg; type Pool = any; type PoolClient = any; type QueryConfig = any; type QueryResultRow = any;'));
console.log("ok");
