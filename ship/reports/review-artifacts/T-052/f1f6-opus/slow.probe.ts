// T-052 F3/F6 review (opus): where the time goes, per statement of the loop, without fresh statistics and with them.
import pg from "pg";

import { eraseChatStep } from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.js";
import { endedForGoodAtSql, eraseLineSql } from "../../projects/yaarian/services/backend/src/safety/erase/ended.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

it.each([[20_000, 300_000], [100_000, 0]])("%d friendships, a chat of %d messages", async (size, big) => {
  const suite = await isolatedDatabase();
  const client = new pg.Client({ connectionString: suite.config.DATABASE_URL });
  await client.connect();
  const q = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await client.query(sql, args)).rows as T[];
  const people = size / 10;
  const time = async (act: () => Promise<unknown>) => {
    const at = performance.now();
    const result = await act().then((value) => value, (error: Error) => `THROWN ${error.message}`);
    return `${Math.round(performance.now() - at)} ms ${JSON.stringify(result)?.slice(0, 90)}`;
  };
  const ended = endedForGoodAtSql("f");
  const candidates = `SELECT f.id FROM friendships f WHERE f.chat_erased_at IS NULL AND ${ended} < ${eraseLineSql}
    AND NOT (f.id = ANY('{}'::text[])) ORDER BY ${ended} ASC, f.id ASC LIMIT 1`;
  try {
    await q("SET statement_timeout = 0");
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
      SELECT 'acct_' || lpad(g::text, 24, '0'), 'n_' || g, '2026-01-01', true, 'active' FROM generate_series(1, $1::int) g`, [people + 10]);
    await q(`INSERT INTO friendships (id, account_a, account_b, since, removed_at) SELECT 'fshp_' || a || '_' || k,
      'acct_' || lpad(a::text, 24, '0'), 'acct_' || lpad((a + k)::text, 24, '0'), now() - interval '900 hours',
      CASE WHEN k = 1 AND a <= 300 THEN now() - interval '51 hours' END
      FROM generate_series(1, $1::int) a, generate_series(1, 10) k`, [people]);
    await q(`INSERT INTO messages SELECT 'msg_' || f.id || g, f.id, f.account_a, 't', now() - interval '800 hours'
      FROM friendships f, generate_series(1, 2) g WHERE f.removed_at IS NOT NULL`);
    if (big) {
      await q(`INSERT INTO messages SELECT 'msg_big' || g, 'fshp_1_1', 'acct_' || lpad('1', 24, '0'), repeat('long chat ', 20),
        now() - g * interval '1 second' FROM generate_series(1, $1::int) g`, [big]);
    }
    await q("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
    for (const when of ["no statistics yet", "after ANALYZE"]) {
      if (when === "after ANALYZE") for (const t of ["accounts", "friendships", "messages", "account_erasures"]) await q(`VACUUM ANALYZE ${t}`);
      console.log(`SLOW ${size} ${when}: candidates ${await time(() => q(candidates))}`);
      const plan = await q<{ "QUERY PLAN": string }>(`EXPLAIN ANALYZE ${candidates}`);
      console.log(`SLOW ${size} ${when}: ${plan.map((r) => r["QUERY PLAN"].trim()).filter((l) => /JIT|Total|Execution|Sort|Limit/.test(l)).join(" | ").slice(0, 400)}`);
      for (const id of when === "after ANALYZE" ? ["fshp_4_1", "fshp_5_1", "fshp_1_1", "fshp_1_1"] : ["fshp_2_1", "fshp_3_1", "fshp_1_1", "fshp_1_1"]) {
        console.log(`SLOW ${size} ${when}: step ${id} ${await time(() => eraseChatStep(suite.pool, id))}`);
      }
    }
  } finally { await client.end(); await suite.close(); }
}, 60_000);
