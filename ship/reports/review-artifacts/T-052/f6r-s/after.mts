// T-052 F6c E: benchmark candidate list, hasLateChat, chats/10s round, read p95, and EXPLAIN plan
// at 20,000 and 100,000 friendships (3,000 due each).
import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

import { migrate } from "./services/backend/src/db.js";
import { dueForChatEraseSql, endedForGoodAtSql } from "./services/backend/src/safety/erase/ended.js";
import { createEraseLoop } from "./services/backend/src/safety/erase/loop.js";
import { testDatabaseUrl } from "./services/backend/src/test-db.js";

const MIGRATIONS_DIR = new URL("./services/backend/migrations/", import.meta.url);

async function runCase(totalFriendships: number, dueCount: number) {
  const url = await testDatabaseUrl();
  if(url.hostname!=="127.0.0.1"||url.pathname!=="/yaarian_f6rs_test") throw Error()
  const schema = newOpaqueId("suite").toLowerCase().replaceAll("-", "_");
  const owner = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  await owner.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set("options", `-c search_path=${schema}`);
  const pool = new Pool({ connectionString: url.href, max: 4, connectionTimeoutMillis: 5000 });
  try {
    await migrate(pool, MIGRATIONS_DIR);
    // Seed 200 accounts (plenty of distinct pairs for 100k friendships).
    await pool.query(
      `INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
       SELECT 'acct_b' || lpad(g::text, 23, '0'), 'hb_' || g, '2026-01-01', true, 'active'
       FROM generate_series(1, 1000) AS g`,
    );
    // Seed friendships: first `dueCount` are blocked 65 h ago; rest are open.
    await pool.query(
      `INSERT INTO friendships (id, account_a, account_b, since, removed_at)
       SELECT
         'fr_b' || lpad(g::text, 25, '0'),
         'acct_b' || lpad((1 + ((g - 1) % 499))::text, 23, '0'),
         'acct_b' || lpad((500 + ((g - 1) / 499))::text, 23, '0'),
         clock_timestamp() - interval '80 hours',
         CASE WHEN g <= $2 THEN clock_timestamp() - interval '65 hours' - (g || ' seconds')::interval ELSE NULL END
       FROM generate_series(1, $1) AS g
       ON CONFLICT DO NOTHING`,
      [totalFriendships, dueCount],
    );
    await pool.query(
      `INSERT INTO messages (id, friendship_id, sender, text, sent_at)
       SELECT 'msg_b' || lpad(g::text, 24, '0'), 'fr_b' || lpad(g::text, 25, '0'),
              'acct_b' || lpad((1 + ((g - 1) % 499))::text, 23, '0'), 'body', clock_timestamp() - interval '70 hours'
       FROM generate_series(1, $1) AS g`,
      [dueCount],
    );
    await pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours' WHERE id = 1");
    await pool.query("ANALYZE friendships, accounts, account_erasures, messages");

    const ended = endedForGoodAtSql("f");
    const listSql = `SELECT f.id FROM friendships f
      LEFT JOIN UNNEST($1::text[]) WITH ORDINALITY AS fail(id, ord) ON fail.id = f.id
      WHERE f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f")}
      ORDER BY COALESCE(fail.ord, 0) ASC, ${ended} ASC, f.id ASC LIMIT 500`;
    const lateSql = `SELECT 1 FROM friendships f
      WHERE f.chat_erased_at IS NULL AND ${ended} < clock_timestamp() - interval '60 hours' LIMIT 1`;

    const tList0 = performance.now();
    await pool.query(listSql, [[]]);
    const listMs = performance.now() - tList0;

    const tLate0 = performance.now();
    await pool.query(lateSql);
    const lateMs = performance.now() - tLate0;

    const explain = await pool.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${listSql}`, [[]]);

    // Measure 10-second round alongside simple reads.
    const readLatencies: number[] = [];
    let stopReads = false;
    const readerTask = (async () => {
      while (!stopReads) {
        const t0 = performance.now();
        await pool.query("SELECT id FROM friendships WHERE id = 'fr_b0000000000000000000000001'");
        readLatencies.push(performance.now() - t0);
      }
    })();

    const loop = createEraseLoop({ pool, mode: "chats", warn: () => undefined, budgetMs: 10_000 });
    await loop.tick();
    await loop.close();
    stopReads = true;
    await readerTask;

    const erased = (await pool.query<{ c: number }>("SELECT count(*)::int AS c FROM friendships WHERE chat_erased_at IS NOT NULL")).rows[0]!.c;
    readLatencies.sort((a, b) => a - b);
    const p95 = readLatencies.length ? readLatencies[Math.floor(readLatencies.length * 0.95)]! : 0;

    console.log(`\n=== ${totalFriendships} friendships (${dueCount} due) ===`);
    console.log(`list_ms=${listMs.toFixed(1)} hasLateChat_ms=${lateMs.toFixed(1)} erased_in_10s=${erased} reads=${readLatencies.length} read_p95_ms=${p95.toFixed(2)}`);
    console.log("EXPLAIN top 8 lines:");
    for (const r of explain.rows.slice(0, 8)) console.log("  " + r["QUERY PLAN"]);
  } finally {
    await pool.end();
    await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
  }
}

async function main() {
  await runCase(20_000, 3_000);
  await runCase(100_000, 3_000);
}

main().catch((err) => { console.error(err); process.exit(1); });
