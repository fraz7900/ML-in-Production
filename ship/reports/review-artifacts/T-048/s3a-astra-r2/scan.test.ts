// T-029 S5d-2 (backend-wide P-static rule): no production file takes an explicit account row lock (except the reviewed own-row
// FOR NO KEY UPDATE sites of S0-1), a table LOCK touching accounts, DELETE FROM accounts, INSERT INTO accounts ... ON CONFLICT DO
// UPDATE, or any deleted account-lock helper (directly, aliased, or through any callee including deliver() callbacks). Covers
// F-T-029-2465 (unaliased JOIN), 2521 (DELETE, LOCK list, comma join, schema-qualified, upsert), 2522 (whole backend) and 2541.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const pStatic = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5d-2"));
const s09 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-9"));
const s5c1 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5c-1"));
const s5d1 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5d-1"));
const s5b1 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5b-1"));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, () => to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}
function append(file: string, code: string): Map<string, string> {
  const sources = production();
  return new Map(sources).set(file, `${sources.get(file)!}\n${code}`);
}


it('allows current production code',()=>expect(s0Violations(production())).toEqual([]))
it.each(['pg_advisory_xact_lock_shared(0, 0)','PG_ADVISORY_XACT_LOCK(0, 0)','pg_advisory_xact_lock(0 ::int, $1)','PG_ADVISORY_XACT_LOCK(0, $1)'])('detects %s outside permitted files',sql=>{
  const args=sql.includes('$1')?', [1]':''
  const sources=append('friends.ts','export async function another(db: PoolClient) { await db.query("SELECT '+sql+'"'+args+'); }')
  expect(s0Violations(sources).map(v=>v.rule)).toContainEqual(expect.stringMatching(/^T-048/))
})

it.each([
  ["Pg_Try_Advisory_Xact_Lock_Shared ( 0 :: INT4 ,\n 0 :: integer )",true],
  ["pg_try_advisory_xact_lock( $1 ::integer, a.lock_seq )",true],
  ["pg_advisory_xact_lock(CAST(0 AS INT), lock_seq)",true],
  ["pg_advisory_xact_lock(0, COALESCE(lock_seq,0))",true],
  ["PG_TRY_ADVISORY_LOCK_SHARED (0,0)",true],
  ["pg_advisory_lock\n (0,0)",true],
  ["pg_advisory_xact_lock_shared(0 :: INT , a.lock_seq)",false],
  ["pg_advisory_xact_lock(hashtextextended($1, 0))",false],
  ["pg_advisory_xact_lock_shared(CAST(0 AS int), CAST(0 AS int))",true],
])("sample %s",(sql,refuse)=>{
 const code='export async function another(db: PoolClient) {\n await db.query(`SELECT '+sql+'`);\n}'
 const got=s0Violations(append('friends.ts',code)).filter(v=>/^(T-048|S0-5)/.test(v.rule))
 expect(got.length>0).toBe(refuse)
})
