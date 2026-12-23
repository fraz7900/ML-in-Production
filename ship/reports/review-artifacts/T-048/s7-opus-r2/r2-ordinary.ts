// Reviewer scratch (T-048 S7 round 2, Opus): ordinary errors must give no line, and one connection used often keeps one listener.
import type { Pool, PoolClient } from "pg";

import { buildApp, createAppPool } from "./app.js";
import { transactWithin } from "./budget.js";
import { snapshot, transact } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

const db = await isolatedDatabase();
const lines: string[] = [];
const pool = createAppPool(db.config.DATABASE_URL, 1, `t048s7r2o_${process.pid}`);
const app = buildApp({ pool, config: db.config, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
await db.pool.query("CREATE TABLE r2_ordinary (id int PRIMARY KEY DEFERRABLE INITIALLY DEFERRED)");
const failing: Record<string, string> = { "22012": "SELECT 1/0", "42601": "SELEC", "57014": "SET LOCAL statement_timeout = 20; SELECT pg_sleep(1)" };
const ways: Record<string, (p: Pool, sql: string) => Promise<unknown>> = {
  "pool.query": (p, sql) => p.query(sql),
  transact: (p, sql) => transact(p, (c: PoolClient) => c.query(sql)),
  transactWithin: (p, sql) => transactWithin(p, 2000, (c: PoolClient) => c.query(sql)),
  snapshot: (p, sql) => snapshot(p, (c: PoolClient) => c.query(sql)),
};
for (const [way, go] of Object.entries(ways)) for (const [code, sql] of Object.entries(failing)) {
  const seen = await go(pool, sql).then(() => "ok", (error: { code?: string }) => error.code);
  console.log(way, code, "caller sees", seen, "lines", lines.length);
}
const twice = (c: PoolClient) => c.query("INSERT INTO r2_ordinary VALUES (1), (1)");
console.log("transact, COMMIT 23505:", await transact(pool, twice).then(() => "ok", (error: { code?: string }) => error.code), "lines", lines.length);
for (let i = 0; i < 100; i += 1) await transact(pool, (c) => c.query("SELECT 1"));
const client = await pool.connect();
console.log("listeners after 100 uses", client.listenerCount("error"), "lines", lines.length);
client.release();
await app.close(); await pool.end(); await db.close();
process.exit(0);
