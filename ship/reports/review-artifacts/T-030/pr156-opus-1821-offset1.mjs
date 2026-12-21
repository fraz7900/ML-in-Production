// PR #156 Opus review, F-T-030-1821 (MINOR): test-db.ts:60 maps every block with block % 2000 == 0 to offset 1, the
// default IDENTITY start. That suite's pair keys are then the same database-wide locks as those of any schema that does
// not restart its identity (any branch still on the pre-#156 test-db.ts sharing yaarian_t009_test, the F-T-030-1641
// repro, hand-rolled schemas), which is exactly the collision F-T-030-1641 describes.
// Usage, from projects/yaarian/services/backend (Postgres up): node <this file> "$PWD"
// It uses two scratch schemas and never touches public.suite_lock_seq_block.
// Expected at 470df82: {"offsetAtBlock2000":"1","suiteKeys":[1,2],"plainKeys":[1,2],"acquired":false}
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

const [dir] = process.argv.slice(2);
const { Client } = createRequire(`${dir}/package.json`)("pg");
const url = process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test"; // pragma: allowlist secret
const offsetFor = (block) => (BigInt(block) % 2000n) * 1_000_000n + 1n; // verbatim formula of test-db.ts:60
const offset = offsetFor("2000");
const [suite, plain] = [`rv156s_${randomUUID().replaceAll("-", "")}`, `rv156p_${randomUUID().replaceAll("-", "")}`];
const a = new Client({ connectionString: url });
const b = new Client({ connectionString: url });
await a.connect();
await b.connect();
try {
  const keys = async (c, schema, restart) => {
    await c.query(`CREATE SCHEMA ${schema}`);
    await c.query(`CREATE TABLE ${schema}.accounts (id text PRIMARY KEY, lock_seq int GENERATED ALWAYS AS IDENTITY UNIQUE)`);
    if (restart) await c.query(`ALTER TABLE ${schema}.accounts ALTER COLUMN lock_seq RESTART WITH ${offset}`);
    return (await c.query(`INSERT INTO ${schema}.accounts (id) VALUES ('x'), ('y') RETURNING lock_seq`)).rows.map((r) => r.lock_seq).sort((p, q) => p - q);
  };
  const suiteKeys = await keys(a, suite, true);
  const plainKeys = await keys(b, plain, false);
  await a.query("BEGIN");
  await a.query("SELECT pg_advisory_xact_lock($1, $2)", suiteKeys);
  await b.query("BEGIN");
  const acquired = (await b.query("SELECT pg_try_advisory_xact_lock($1, $2) AS acquired", plainKeys)).rows[0].acquired;
  await a.query("ROLLBACK");
  await b.query("ROLLBACK");
  console.log(JSON.stringify({ offsetAtBlock2000: String(offset), suiteKeys, plainKeys, acquired }));
} finally {
  await a.query(`DROP SCHEMA IF EXISTS ${suite} CASCADE`);
  await a.query(`DROP SCHEMA IF EXISTS ${plain} CASCADE`);
  await a.end();
  await b.end();
}
