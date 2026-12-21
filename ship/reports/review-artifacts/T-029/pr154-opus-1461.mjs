// F-T-029-1461/1462 probe (Opus round 1, PR #154 at b93cc99). Run with node 24 from projects/yaarian/services/backend:
//   node /path/to/pr154-opus-1461.mjs
// Prints each S0-7 probe and exits 1 if any forbidden variant is accepted (empty S0-7 list).
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const { s0Violations } = await import(resolve("src/lock-sites.ts"));
const files = new Map(readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
  .map((f) => [f, readFileSync("src/" + f, "utf8")]));
const db = files.get("db.ts");
const key = 'await db.query("SELECT pg_advisory_xact_lock(-$1::int, $2::int)", seqs);';
if (!db.includes(key)) throw new Error("lockNoticeKey body changed; update the probe");
const s07 = (map) => s0Violations(map).map((v) => v.rule).filter((r) => r.startsWith("S0-7"));
const inHelper = (replacement) => s07(new Map(files).set("db.ts", db.replace(key, () => replacement)));
const job = (body) => s07(new Map(files).set("consent/x.ts", `export async function job(db) {\n${body}\n}`));

const probes = [
  // control: must be empty
  ["control: real sources", s07(files), false],
  ["control: job takes only R", job("await lockNoticeKey(db, ids);"), false],
  // must be rejected
  ["1461a lockNoticeKey also takes A+P (lockPairKeys)", inHelper('await lockPairKeys(db, ids, "shared");\n  ' + key), true],
  ["1461b lockNoticeKey also takes C (lockCallKey)", inHelper('await lockCallKey(db, ids, "shared");\n  ' + key), true],
  ["1461c lockNoticeKey also takes an old account helper", inHelper("await lockAccounts(db, ids[0]);\n  " + key), true],
  ["1461d job takes the call key alone (no lockPairKeys)", job('await lockNoticeKey(db, ids);\nawait lockCallKey(db, ids, "shared");'), true],
  ["1462 R written with swapped params (-$2, $1) outside lockNoticeKey", job('await lockNoticeKey(db, ids);\nawait db.query("SELECT pg_advisory_xact_lock(-$2::int, $1::int)", s);'), true],
];
let bad = 0;
for (const [name, rules, mustReject] of probes) {
  const ok = mustReject ? rules.length > 0 : rules.length === 0;
  if (!ok) bad += 1;
  console.log(`${ok ? "ok  " : "MISS"} ${name}: ${JSON.stringify(rules)}`);
}
process.exit(bad ? 1 : 0);
