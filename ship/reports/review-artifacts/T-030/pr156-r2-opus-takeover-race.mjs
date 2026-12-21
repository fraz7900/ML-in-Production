// PR #156 round-2 Opus probe: lease takeover race of test-db.ts (9d05bee).
// N clients, each owning a live scratch schema, race the exact claim statement of test-db.ts on ONE block, which is
// (a) free (no row) or (b) held by a dropped schema (stale). Exactly one claim may win per round; a live holder must never be
// displaced. Uses a private lease table in a scratch schema; never touches public.suite_lock_*.
// Usage, from projects/yaarian/services/backend (Postgres up): node <this file> "$PWD" [clients=16] [rounds=20]
// Expected (no defect): every round reports winners=1 and the live-holder round reports winners=0.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

const [dir, clientsArg = "16", roundsArg = "20"] = process.argv.slice(2);
const { Client } = createRequire(`${dir}/package.json`)("pg");
const url = process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test"; // pragma: allowlist secret
const id = () => `rv156r2_${randomUUID().replaceAll("-", "")}`;
const admin = new Client({ connectionString: url });
await admin.connect();
const home = id();
const leases = `${home}.suite_lock_block`;
const clients = [];
const schemas = [];
const claim = `
  INSERT INTO ${leases} (block, schema_name) VALUES (7, $1)
  ON CONFLICT (block) DO UPDATE SET schema_name = EXCLUDED.schema_name
  WHERE NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = suite_lock_block.schema_name)
  RETURNING block`;
const results = { free: [], stale: [], liveHolder: null };
try {
  await admin.query(`CREATE SCHEMA ${home}`);
  await admin.query(`CREATE TABLE ${leases} (block int PRIMARY KEY, schema_name text NOT NULL)`);
  for (let i = 0; i < Number(clientsArg); i++) {
    const c = new Client({ connectionString: url });
    await c.connect();
    clients.push(c);
    const s = id();
    await admin.query(`CREATE SCHEMA ${s}`);
    schemas.push(s);
  }
  const race = async () => (await Promise.all(clients.map((c, i) => c.query(claim, [schemas[i]])))).filter((r) => r.rows[0]).length;
  for (let round = 0; round < Number(roundsArg); round++) {
    await admin.query(`DELETE FROM ${leases}`);
    results.free.push(await race());
    const gone = id();
    await admin.query(`UPDATE ${leases} SET schema_name = $1`, [gone]); // holder schema never existed: stale lease
    results.stale.push(await race());
  }
  const holder = (await admin.query(`SELECT schema_name FROM ${leases}`)).rows[0].schema_name;
  results.liveHolder = { winners: await race(), unchanged: (await admin.query(`SELECT schema_name FROM ${leases}`)).rows[0].schema_name === holder };
  const ok = results.free.every((n) => n === 1) && results.stale.every((n) => n === 1) && results.liveHolder.winners === 0 && results.liveHolder.unchanged;
  console.log(JSON.stringify({ ok, ...results }));
  process.exitCode = ok ? 0 : 1;
} finally {
  await Promise.all(clients.map((c) => c.end()));
  for (const s of [...schemas, home]) await admin.query(`DROP SCHEMA IF EXISTS ${s} CASCADE`);
  await admin.end();
}
