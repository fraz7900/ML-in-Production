// REVIEW point 5 (F-T-041-1221): the old and the new list query on random data, then the cost with 40,000 ended calls.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const HERE = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
const read = (path: string) => /const MUST_END = `([\s\S]*?)`;/.exec(readFileSync(path, "utf8"))![1]!.replace("${BATCH}", "25");
const after = read(`${HERE}/projects/yaarian/services/backend/src/calls/must-end.ts`);
const before = read(`${HERE}/data/t041-s5c2-opus-r1/must-end-old.txt`);
const say = (line: string) => process.stdout.write(`QUERY ${line}\n`);

it("same rows, and the cost", { timeout: 100_000 }, async () => {
  const suite = await isolatedDatabase();
  const db = await suite.pool.connect();
  try {
    await db.query("SELECT setseed(0.41)");
    await db.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
      SELECT 'acct_' || md5('a' || n), 'h' || n, '2026-12-16', random() > 0.04,
        CASE WHEN random() < 0.04 THEN 'suspended' WHEN random() < 0.04 THEN 'banned' ELSE 'active' END FROM generate_series(1, 1200) n`);
    await db.query(`INSERT INTO friendships (id, account_a, account_b, since)
      SELECT 'f' || n, least(a COLLATE "C", b COLLATE "C"), greatest(a COLLATE "C", b COLLATE "C"), now()
      FROM (SELECT n, 'acct_' || md5('a' || (2 * n - 1)) AS a, 'acct_' || md5('a' || (2 * n)) AS b FROM generate_series(1, 600) n) p`);
    // Two thirds friend calls, one third practice calls; a fifth of all has ended.
    await db.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      SELECT 'call_' || md5('l' || n), f.id, f.account_a, f.account_b, s, now(), now() + interval '1 minute', CASE WHEN s = 'ringing' THEN NULL ELSE now() END
      FROM (SELECT n, CASE WHEN random() < 0.2 THEN 'ended' WHEN random() < 0.4 THEN 'ringing' ELSE 'accepted' END AS s FROM generate_series(1, 400) n) x JOIN friendships f ON f.id = 'f' || n`);
    await db.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
      SELECT 'treq_' || md5('t' || n), 'practice', f.account_a, f.account_b, 'en', 'practice_together', 'accepted', gen_random_uuid()::text, now(), now() + interval '5 minutes', now()
      FROM generate_series(401, 600) n JOIN friendships f ON f.id = 'f' || n`);
    await db.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest)
      SELECT 'call_' || md5('l' || n), 'practice', 'treq_' || md5('t' || n), f.account_a, f.account_b, 'accepted', now(), now(), now() + interval '20 minutes', repeat('a', 64)
      FROM generate_series(401, 600) n JOIN friendships f ON f.id = 'f' || n`);
    await db.query(`INSERT INTO blocks SELECT CASE WHEN n % 2 = 0 THEN account_a ELSE account_b END, CASE WHEN n % 2 = 0 THEN account_b ELSE account_a END
      FROM generate_series(1, 600) n JOIN friendships ON id = 'f' || n WHERE random() < 0.12`);
    await db.query("INSERT INTO blocks SELECT target, blocker FROM blocks WHERE random() < 0.3 ON CONFLICT DO NOTHING");
    await db.query(`INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) SELECT id, 'practice', CASE WHEN random() < 0.4 THEN NULL
      WHEN random() < 0.5 THEN now() - interval '1 hour' ELSE now() + interval '1 hour' END FROM accounts WHERE random() < 0.1`);
    let [compared, rows] = [0, 0];
    const same = async (args: unknown[]) => {
      const [one, two] = [(await db.query(before, args)).rows, (await db.query(after, args)).rows];
      expect(two).toEqual(one);
      compared++; rows += one.length;
      return one as Array<{ id: string }>;
    };
    for (const enabled of [true, false]) {
      await db.query("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", [enabled]);
      for (let cursor = ""; ;) { const page = await same([cursor, null]); if (page.length < 25) break; cursor = page.at(-1)!.id; }
      for (const { id } of (await db.query<{ id: string }>("SELECT id FROM calls")).rows) await same(["", id]);
    }
    say(`same rows in ${compared} comparisons, ${rows} rows`);

    await db.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    for (let from = 1; from <= 40_000; from += 5_000) await db.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'call_' || md5('h' || n), f.id, f.account_a, f.account_b, 'ended', now() - interval '1 day', now() - interval '1 day' + interval '1 minute'
      FROM generate_series($1::int, $1::int + 4999) n JOIN friendships f ON f.id = 'f' || (n % 600 + 1)`, [from]);
    await db.query("DELETE FROM blocks; DELETE FROM call_kind_restrictions; UPDATE accounts SET status = 'active', declared_adult = true");
    await db.query("VACUUM ANALYZE accounts, blocks, calls, call_kind_restrictions, call_kind_switches");
    for (const [name, sql] of [["old", before], ["new", after]] as const) {
      const plan = (await db.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, ["", null])).rows.map((row) => row["QUERY PLAN"]);
      const times: number[] = [];
      for (let n = 0; n < 7; n++) { const at = performance.now(); await db.query(sql, ["", null]); times.push(Math.round((performance.now() - at) * 10) / 10); }
      say(`${name}: ${plan.filter((line) => /on calls|Rows Removed|Buffers/.test(line)).slice(0, 4).map((line) => line.trim()).join(" | ")}; ${times.join(", ")} ms`);
    }
  } finally { db.release(); await suite.close(); }
});
