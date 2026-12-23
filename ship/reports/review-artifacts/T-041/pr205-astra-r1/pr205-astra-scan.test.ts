// T-041 S3a (D-292): lock-site scan rule S0-12 over calls/, rooms/, safety/, consent/.
// (a) INSERT INTO calls only in POST /V1/CALLS, always with ON CONFLICT DO NOTHING.
// (b) UPDATE calls SET state only in calls/, with a WHERE clause that names a state (except the exact known S3b list).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

const s012 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-12"));
it.each([
 ["safety/routes.ts","-- end on block\nUPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted'",1],
 ["calls/routes.ts","UPDATE calls SET state = 'expired' -- old calls only\n WHERE id = $1 AND state = 'ringing'",0],
 ["rooms/media.ts","WITH target AS (SELECT id FROM calls WHERE id=$1) UPDATE calls SET state = 'ended' FROM target WHERE calls.id=target.id",1],
])("scanner %s %s", (file,sql,n)=>{
 const sources=production();
 sources.set(file,sources.get(file)+"\nasync function closeOld(db) { await db.query(`"+sql+"`); }");
 expect(s012(sources).length).toBe(n);
});
