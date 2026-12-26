// T-052 F6 review (opus): how many due chats one minute of the loop erases while open friendships are there (statistics fresh).
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.js";
import { endedForGoodAtSql, eraseLineSql } from "../../projects/yaarian/services/backend/src/safety/erase/ended.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

it.each([2_000, 20_000, 100_000])("%d friendships, 300 of them due, two messages each", async (size) => {
  const suite = await isolatedDatabase();
  const q = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await suite.pool.query(sql, args)).rows as T[];
  try {
    const people = size / 10;
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
      SELECT 'acct_' || lpad(g::text, 24, '0'), 'n_' || g, '2026-01-01', true, 'active' FROM generate_series(1, $1::int) g`, [people + 10]);
    await q(`INSERT INTO friendships (id, account_a, account_b, since, removed_at) SELECT 'fshp_' || a || '_' || k,
      'acct_' || lpad(a::text, 24, '0'), 'acct_' || lpad((a + k)::text, 24, '0'), now() - interval '900 hours',
      CASE WHEN k = 1 AND a <= 300 THEN now() - interval '51 hours' END
      FROM generate_series(1, $1::int) a, generate_series(1, 10) k`, [people]);
    if (people < 300) await q("UPDATE friendships SET removed_at = now() - interval '51 hours' WHERE id LIKE '%\\_2' AND id <= 'fshp_199_2' AND removed_at IS NULL");
    await q(`INSERT INTO messages SELECT 'msg_' || f.id || g, f.id, f.account_a, 't', now() - interval '800 hours'
      FROM friendships f, generate_series(1, 2) g WHERE f.removed_at IS NOT NULL`);
    await q("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
    for (const t of ["accounts", "friendships", "messages", "account_erasures"]) await q(`VACUUM ANALYZE ${t}`);
    const ended = endedForGoodAtSql("f");
    const plan = await q<{ "QUERY PLAN": string }>(`EXPLAIN ANALYZE SELECT f.id FROM friendships f WHERE f.chat_erased_at IS NULL AND ${ended} < ${eraseLineSql}
      AND NOT (f.id = ANY('{}'::text[])) ORDER BY ${ended} ASC, f.id ASC LIMIT 50`);
    console.log(`PLAN ${size}\n${plan.map((r) => r["QUERY PLAN"]).filter((l) => /Seq|JIT|Total|Execution|Planning/.test(l)).join("\n")}`);
    const words: string[] = [];
    const left = async () => (await q<{ n: number }>("SELECT count(*)::int AS n FROM friendships WHERE removed_at IS NOT NULL AND chat_erased_at IS NULL"))[0]!.n;
    const before = await left();
    const loop = createEraseLoop({ pool: suite.pool, mode: "chats", warn: (word) => words.push(word) });
    const at = performance.now();
    await loop.tick();
    await loop.close();
    console.log(`COST ${size} friendships: due ${before} -> ${await left()} in ${Math.round(performance.now() - at)} ms, words ${JSON.stringify(words)}`);
    const t = performance.now();
    const out: string[] = [];
    await runEraseCommand(suite.pool, "check", (text) => out.push(text)).catch((error: Error) => out.push(`THROWN ${error.message}`));
    console.log(`CHECK ${size}: ${Math.round(performance.now() - t)} ms ${JSON.stringify(out)}`);
  } finally { await suite.close(); }
}, 60_000);
