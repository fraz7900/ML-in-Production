import { performance } from "node:perf_hooks";

import { dueForRequestEraseSql, requestKnownSql } from "../../projects/yaarian/services/backend/src/safety/erase/ended.ts";
import { eraseRequestStep } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

process.env.NODE_ENV = "test";
process.env.YAARIAN_TEST_DATABASE = "yaarian_t052s3_test";
const { pool, close } = await isolatedDatabase();
try {
  await pool.query(`INSERT INTO accounts (id,handle,terms_version,declared_adult)
    SELECT 'bench_' || n, 'bench_' || n, '2026-12-16', true FROM generate_series(1,500) n`);
  await pool.query(`INSERT INTO friend_requests
    (id,sender,recipient,status,intro_prompt_id,created_at,expires_at)
    SELECT n::text, 'bench_' || a, 'bench_' || b, CASE WHEN n % 10 = 0 THEN 'pending' ELSE 'declined' END,
      'new_here', expiry - interval '14 days', expiry
    FROM (SELECT a,b,row_number() OVER (ORDER BY a,b) AS n
      FROM generate_series(1,500) a CROSS JOIN generate_series(1,500) b WHERE a < b LIMIT 100000) pairs
    CROSS JOIN LATERAL (SELECT now() + CASE WHEN n <= 100 THEN interval '-49 hours' ELSE interval '1 day' END AS expiry) t`);
  await pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
  await pool.query("ANALYZE friend_requests");
  for (const indexed of [false, true]) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      if (!indexed) await db.query("DROP INDEX friend_requests_erase_order");
      const queries = {
        candidate: `SELECT id,sender,recipient,status FROM friend_requests r WHERE ${dueForRequestEraseSql("r")}
          ORDER BY expires_at,id LIMIT 1`,
        sweep: `WITH due AS (SELECT id FROM friend_requests WHERE status = 'pending' AND expires_at <= clock_timestamp()
          ORDER BY id FOR UPDATE SKIP LOCKED) UPDATE friend_requests r SET status = 'expired'
          FROM due WHERE r.id = due.id RETURNING r.*, ${requestKnownSql("r")} AS known`,
      };
      for (const [name, query] of Object.entries(queries)) {
        const { rows } = await db.query(`EXPLAIN (ANALYZE, BUFFERS) ${query}`);
        console.log(`${name}, index ${indexed ? "present" : "absent"}\n${rows.map((row) => row["QUERY PLAN"]).join("\n")}`);
      }
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  }
  await pool.query("DELETE FROM friend_requests WHERE id::int > 10000");
  await pool.query(`UPDATE friend_requests SET expires_at = now() - interval '49 hours',
    created_at = now() - interval '14 days 49 hours'`);
  await pool.query("VACUUM ANALYZE friend_requests");
  const start = performance.now();
  let erased = 0;
  while (performance.now() < start + 10_000) {
    const result = await eraseRequestStep(pool);
    if (result === "nothing_due") break;
    if (result === "erased" && performance.now() <= start + 10_000) erased++;
  }
  console.log(`Erased within the ten-second window: ${erased} of 10000`);
} finally {
  await close();
}
