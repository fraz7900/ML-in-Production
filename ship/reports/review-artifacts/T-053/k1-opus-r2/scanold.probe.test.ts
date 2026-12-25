// The same statements in staff/store.ts, judged by the scan of round 1 (987ee4a7) and by that of the fix (3fecd309).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { s0Violations as now } from "../../projects/yaarian/services/backend/src/lock-sites.js";
import { s0Violations as before } from "./copies/lock-sites-987ee4a7.js";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const sources = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const judged = (scan: typeof now, body: string) => {
  const all = sources();
  return scan(all.set("staff/store.ts", `${all.get("staff/store.ts")!}\nexport async function extra(db: PoolClient) { ${body} }`))
    .some(({ rule }) => rule.startsWith("T-053")) ? "refused" : "PASSES";
};

it("compares", () => {
  for (const [name, body] of Object.entries({
    nothing: "",
    advisoryInUpdate: 'await db.query("UPDATE reports SET note = pg_advisory_xact_lock(1)::text WHERE id = $1");',
    advisoryWithComment: 'await db.query("/* k */ SELECT pg_advisory_xact_lock($1)", [1]);',
    advisoryInPieces: 'const f = "pg_advisory_xact_lock"; await db.query("SEL" + "ECT " + f + "(1)");',
    updateFromAccounts: 'await db.query("UPDATE reports SET note = a.handle FROM accounts a WHERE id = $1");',
    preservedOff: 'await db.query("UPDATE reports SET preserved = false WHERE id = $1");',
    commentTruncate: 'await db.query("/* x */ TRUNCATE reports");',
    commentUpdateAccounts: 'await db.query("/* x */ UPDATE accounts SET status = status");',
    plainWords: 'throw new Error("do not close twice");',
  })) process.stdout.write(`COMPARE ${name}: before ${judged(before, body)}, now ${judged(now, body)}\n`);
});
