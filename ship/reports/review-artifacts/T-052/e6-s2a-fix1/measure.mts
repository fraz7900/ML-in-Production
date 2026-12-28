// What migration 043 reads, rewrites and locks, on 200,000 calls with a report each. Own database, own schema.
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

import { createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.js";

const FILE = "043_report_call_facts.sql";
const SQL = await readFile(new URL(`../../projects/yaarian/services/backend/migrations/${FILE}`, import.meta.url), "utf8");
const ROWS = 200_000;
const since = (from: number) => Math.round(performance.now() - from);
const base = await testDatabaseUrl();
const owner = createAppPool(base.href);
const schema = `measure_${process.pid}`;
await owner.query(`CREATE SCHEMA ${schema}`);
const url = new URL(base.href);
url.searchParams.set("options", `-c search_path=${schema}`);
const pool = createAppPool(url.href);
await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
await pool.query("INSERT INTO schema_migrations VALUES ($1)", [FILE]);
await migrate(pool);
await pool.query("DELETE FROM schema_migrations WHERE filename = $1", [FILE]);

const client = await pool.connect();
const run = (text: string) => client.query({ text, query_timeout: 300_000 } as never) as unknown as Promise<{ rows: unknown[] }>;
await run("SET statement_timeout = 0");
await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
  VALUES ('a', 'a', '2026-12-16', true), ('b', 'b', '2026-12-16', true);
  INSERT INTO friendships (id, account_a, account_b, since) VALUES ('f', 'a', 'b', now());
  INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT 'c' || g, 'f', 'a', 'b', 'ended', now(), now(), now() FROM generate_series(1, ${ROWS}) g;
  INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
    SELECT 'r' || g, 'a', 'b', 'call', 'other', 'c' || g, now(), now() + interval '1 day' FROM generate_series(1, ${ROWS}) g`);
await run("ANALYZE");

const counters = `SELECT c.relname AS table, pg_relation_filenode(c.oid) AS file,
  pg_stat_get_xact_numscans(c.oid)::int AS scans, pg_stat_get_xact_tuples_returned(c.oid)::int AS rows_read,
  (SELECT string_agg(l.mode, ',' ORDER BY l.mode) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid()) AS locks
  FROM pg_class c WHERE c.oid IN ('reports'::regclass, 'calls'::regclass) ORDER BY c.relname`;
console.log("before", JSON.stringify((await run(counters)).rows));
await run("BEGIN");
const [alter, index, rest] = SQL.split("\n\n").slice(1);
const [trigger, create] = rest!.split("$$;\n");
for (const [name, text] of [["ALTER TABLE", alter], ["CREATE INDEX", index], ["CREATE FUNCTION", `${trigger}$$;`],
  ["CREATE TRIGGER", create]] as const) {
  const from = performance.now();
  await run(text!);
  console.log(name, "ms", since(from), JSON.stringify((await run(counters)).rows));
}
await run("ROLLBACK");
client.release();
for (let n = 0; n < 3; n++) {
  const from = performance.now();
  await migrate(pool);
  console.log("migrate() with only 043 left, ms", since(from));
  if (n === 2) break;
  await pool.query(`DROP TRIGGER calls_keep_reported_facts ON calls; DROP FUNCTION keep_reported_call_facts;
    DROP INDEX reports_call_id;
    ALTER TABLE reports DROP COLUMN call_kind, DROP COLUMN call_at, DROP COLUMN call_answered, DROP COLUMN call_caller;
    DELETE FROM schema_migrations WHERE filename = '${FILE}'`);
}
await pool.end();
await owner.query({ text: `DROP SCHEMA ${schema} CASCADE`, query_timeout: 300_000 } as never);
await owner.end();
