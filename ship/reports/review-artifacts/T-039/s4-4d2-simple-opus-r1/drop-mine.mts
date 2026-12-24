/** Drops the ONE test schema that my own stopped probe left (looked at first), as isolatedDatabase's close() does. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const MINE = "suite_nkdmuekfsre_x3sv7cg28xzo";
const { Client } = createRequire(`${process.cwd()}/package.json`)("pg");
const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test", connectionTimeoutMillis: 2_500, query_timeout: 10_000 }); // pragma: allowlist secret
await client.connect();
const { rows: calls } = await client.query(`SELECT id, caller FROM ${MINE}.calls ORDER BY id`);
// The first form of db.mts wrote call_1 and call_3 and failed at call_2.
assert.deepEqual(calls, [{ id: "call_1", caller: "acc_a" }, { id: "call_3", caller: "acc_a" }],"this is not what my probe wrote");
assert.equal((await client.query(`SELECT count(*)::int AS n FROM ${MINE}.accounts`)).rows[0].n, 0);
assert.equal((await client.query("SELECT 1 FROM pg_stat_activity WHERE application_name = $1", [MINE])).rowCount, 0, "still in use");
await client.query(`DROP SCHEMA ${MINE} CASCADE`);
console.log("dropped", MINE, "lease rows:", (await client.query("DELETE FROM public.suite_lock_block WHERE schema_name = $1", [MINE])).rowCount);
await client.end();
