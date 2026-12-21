// F-T-029-1521 probe (Opus round 2, PR #154 at b8789fe). Run with node 24 from projects/yaarian/services/backend:
//   node /path/to/pr154-r2-opus-1521.mjs
// Exits 1 if the notice key R written as -($1::int) outside lockNoticeKey is accepted by S0-7.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const { s0Violations } = await import(resolve("src/lock-sites.ts"));
const files = new Map(readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
  .map((f) => [f, readFileSync("src/" + f, "utf8")]));
const s07 = (m) => s0Violations(m).map((v) => v.rule).filter((r) => r.startsWith("S0-7"));
const job = (body) => s07(new Map(files).set("consent/x.ts", `export async function job(db) {\n${body}\n}`));
const rules = job('await lockNoticeKey(db, ids);\nawait db.query("SELECT pg_advisory_xact_lock(-($1::int), $2::int)", s);');
console.log(`R as -($1::int) outside lockNoticeKey: ${JSON.stringify(rules)}`);
process.exit(rules.length ? 0 : 1);
