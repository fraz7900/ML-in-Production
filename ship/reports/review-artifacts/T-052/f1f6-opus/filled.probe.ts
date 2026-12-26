// T-052 F1, F3, F6 review (opus): migration 042 on a filled database, the samples PostgreSQL keeps, and the cost of a step.
import { readFile } from "node:fs/promises";

import { createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { migrate, migrationFiles } from "../../projects/yaarian/services/backend/src/db.js";
import { eraseChatStep } from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.js";
import { endedForGoodAtSql, eraseLineSql } from "../../projects/yaarian/services/backend/src/safety/erase/ended.js";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.js";

const DIR = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);

it("042 on 5,000 accounts, 20,000 friendships and 300,000 messages", async () => {
  const url = await testDatabaseUrl();
  const schema = `suite_filled_${Date.now()}`;
  const owner = createAppPool(url.href);
  await owner.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set("options", `-c search_path=${schema}`);
  const pool = createAppPool(url.href);
  const q = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows as T[];
  const timed = async <T>(name: string, act: () => Promise<T>) => {
    const at = performance.now();
    const result = await act();
    console.log("TIME", name, `${Math.round(performance.now() - at)} ms`);
    return result;
  };
  try {
    await q("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of (await migrationFiles(DIR)).filter((name) => name < "042")) {
      await q(await readFile(new URL(file, DIR), "utf8"));
      await q("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, bio)
      SELECT 'acct_' || lpad(g::text, 24, '0'), 'name_' || g, '2026-01-01', true, CASE WHEN g % 100 = 0 THEN 'suspended' ELSE 'active' END, 'bio of ' || g
      FROM generate_series(1, 5000) g`);
    await q(`INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_' || a || '_' || k,
      'acct_' || lpad(a::text, 24, '0'), 'acct_' || lpad((a + k)::text, 24, '0'), now() FROM generate_series(1, 4990) a, generate_series(1, 4) k`);
    await q(`INSERT INTO messages SELECT 'msg_a' || g, 'fshp_' || (g % 4990 + 1) || '_1', 'acct_' || lpad((g % 4990 + 1)::text, 24, '0'),
      'secret text ' || g, now() - g * interval '1 second' FROM generate_series(1, 100000) g`);
    await q(`INSERT INTO messages SELECT 'msg_b' || g, 'fshp_1_2', 'acct_' || lpad('1', 24, '0'),
      'long chat ' || g, now() - g * interval '1 second' FROM generate_series(1, 200000) g`);
    await q(`INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until, preserved, preserved_at)
      SELECT 'rpt_' || g, 'acct_' || lpad((g + 1)::text, 24, '0'), 'acct_' || lpad(g::text, 24, '0'), 'chat', 'harassment',
        'msg_a' || (g - 1), now(), now() + interval '9000 hours', g % 2 = 0, CASE WHEN g % 2 = 0 THEN now() END FROM generate_series(2, 1000) g`);
    await q("ANALYZE messages"); await q("ANALYZE accounts"); await q("ANALYZE reports");
    const samples = async (when: string) => console.log("SAMPLES", when, JSON.stringify(await q(`SELECT tablename AS t, attname AS a,
      left((histogram_bounds::text), 40) AS some FROM pg_stats WHERE schemaname = $1 AND ((tablename = 'messages' AND attname = 'text')
      OR (tablename = 'accounts' AND attname IN ('handle', 'bio')) OR tablename = 'accounts_handle')`, [schema])));
    await samples("before 042");
    await timed("042", () => migrate(pool, DIR));
    await samples("after 042");
    await q("ANALYZE messages"); await q("ANALYZE accounts");
    await samples("after ANALYZE");
    await q("VACUUM ANALYZE messages"); await q("VACUUM ANALYZE accounts");
    await samples("after VACUUM ANALYZE, what autovacuum does");
    console.log("COLUMNS WITH STATISTICS", JSON.stringify((await q<{ c: string }>(`SELECT t.relname || '.' || a.attname AS c FROM pg_attribute a
      JOIN pg_class t ON t.oid = a.attrelid JOIN pg_type y ON y.oid = a.atttypid WHERE t.relnamespace = $1::regnamespace AND t.relkind = 'r'
      AND a.attnum > 0 AND NOT a.attisdropped AND a.attstattarget <> 0 AND y.typname IN ('text', '_text', 'jsonb', 'json')
      AND a.attname NOT LIKE '%id' ORDER BY 1`, [schema])).map((r) => r.c)));
    console.log("BARRED", JSON.stringify(await q("SELECT status, count(*)::int, count(barred_at)::int AS with_time FROM accounts GROUP BY 1")));

    await q("UPDATE friendships SET removed_at = now() - interval '50 hours' WHERE id = 'fshp_1_2'");
    for (let i = 0; i < 3; i++) await timed(`one step of the chat of 200,000 messages (${i + 1})`, () => eraseChatStep(pool, "fshp_1_2"));
    // How much a minute of the loop does while 20,000 friendships are there and 300 chats are due.
    await q("UPDATE friendships SET removed_at = now() - interval '51 hours' WHERE id LIKE 'fshp_%_1' AND length(id) <= 10 AND id <> 'fshp_1_2'");
    const due = async () => (await q<{ n: number }>("SELECT count(*)::int AS n FROM friendships WHERE removed_at IS NOT NULL AND chat_erased_at IS NULL"))[0]!.n;
    const start = await due();
    const ended = endedForGoodAtSql("f");
    const plan = await q<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) SELECT f.id FROM friendships f WHERE f.chat_erased_at IS NULL
      AND ${ended} < ${eraseLineSql} ORDER BY ${ended} ASC, f.id ASC LIMIT 50`);
    console.log(`CANDIDATES\n${plan.map((r) => r["QUERY PLAN"]).join("\n")}`);
    await timed("one step of a chat of 20 messages", () => eraseChatStep(pool, "fshp_9_1"));
    const loop = createEraseLoop({ pool, mode: "chats", warn: (word) => console.log("WORD", word) });
    await timed("one minute of the loop", () => loop.tick());
    await loop.close();
    console.log("DUE before and after one minute", start, await due());
  } finally {
    await pool.end();
    await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
  }
}, 170_000);
