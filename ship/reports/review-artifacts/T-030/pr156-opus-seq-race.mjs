// PR #156 Opus review: concurrent CREATE SEQUENCE IF NOT EXISTS race (the path test-db.ts:52-58 tolerates).
// Usage, from projects/yaarian/services/backend (Postgres up): node <this file> "$PWD" [clients=24] [rounds=8]
// Each round: a fresh scratch schema, <clients> concurrent CREATE SEQUENCE IF NOT EXISTS + nextval; tallies SQLSTATEs.
// Expected: only "ok", "42P07" or "23505", and nextval values distinct within a round. Prints JSON.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

const [dir, clientsArg = "24", roundsArg = "8"] = process.argv.slice(2);
const { Client } = createRequire(`${dir}/package.json`)("pg");
const url = process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test"; // pragma: allowlist secret
const tally = {};
let duplicateBlocks = 0;
for (let round = 0; round < Number(roundsArg); round++) {
  const schema = `rv156_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const clients = await Promise.all(Array.from({ length: Number(clientsArg) }, async () => {
    const c = new Client({ connectionString: url });
    await c.connect();
    return c;
  }));
  const blocks = await Promise.all(clients.map(async (c) => {
    try {
      await c.query(`CREATE SEQUENCE IF NOT EXISTS ${schema}.suite_lock_seq_block`);
      tally.ok = (tally.ok ?? 0) + 1;
    } catch (error) {
      tally[error.code] = (tally[error.code] ?? 0) + 1;
    }
    return (await c.query(`SELECT nextval('${schema}.suite_lock_seq_block') AS b`)).rows[0].b;
  }));
  if (new Set(blocks).size !== blocks.length) duplicateBlocks++;
  await Promise.all(clients.map((c) => c.end()));
  await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin.end();
}
console.log(JSON.stringify({ tally, duplicateBlocks }));
