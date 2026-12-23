// REVIEW point 7: the cost of the loop's list query. One connection, own schema, dropped at the end.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const SOURCE = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend/src/calls/must-end.ts";
const LIVE = 4_000;
const HISTORY = 40_000;
const PIECE = 5_000;

it("the list query with thousands of live calls", { timeout: 160_000 }, async () => {
  const sql = /const MUST_END = `([\s\S]*?)`;/.exec(readFileSync(SOURCE, "utf8"))![1]!.replace("${BATCH}", "25");
  const suite = await isolatedDatabase();
  const client = await suite.pool.connect();
  const say = (line: string) => process.stdout.write(`${line}\n`);
  try {
    await client.query("SET statement_timeout = 100000");
    await client.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'acct_' || md5('a' || n), 'h' || n, '2026-12-16', true FROM generate_series(1, $1::int) n`, [LIVE * 2]);
    await client.query(`INSERT INTO friendships (id, account_a, account_b, since)
      SELECT 'f' || n, least(a COLLATE "C", b COLLATE "C"), greatest(a COLLATE "C", b COLLATE "C"), now()
      FROM (SELECT n, 'acct_' || md5('a' || (2 * n - 1)) AS a, 'acct_' || md5('a' || (2 * n)) AS b FROM generate_series(1, $1::int) n) p`, [LIVE]);
    await client.query("ANALYZE friendships, accounts");
    for (let from = 1; from <= HISTORY; from += PIECE) await client.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'call_' || md5('h' || n), f.id, f.account_a, f.account_b, 'ended', now() - interval '1 day', now() - interval '1 day' + interval '1 minute'
      FROM generate_series($1::int, $2::int) n JOIN friendships f ON f.id = 'f' || (n % $3::int + 1)`, [from, from + PIECE - 1, LIVE]);
    await client.query(`INSERT INTO blocks SELECT 'acct_' || md5('a' || n), 'acct_' || md5('a' || (n + 2)) FROM generate_series(1, $1::int) n`, [LIVE]);

    const live = async (from: number, to: number) => client.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      SELECT 'call_' || md5('l' || n), f.id, f.account_a, f.account_b, 'accepted', now(), now() + interval '1 minute', now()
      FROM generate_series($1::int, $2::int) n JOIN friendships f ON f.id = 'f' || n`, [from, to]);
    const measure = async (name: string) => {
      await client.query("ANALYZE accounts, blocks, calls, call_kind_restrictions, call_kind_switches");
      const { rows } = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, ["", null]);
      const plan = rows.map((row) => row["QUERY PLAN"]);
      say(`\n== ${name}: ${plan.at(-1)}`);
      say(plan.slice(0, 14).join("\n"));
      const times: number[] = [];
      for (let n = 0; n < 5; n++) { const at = performance.now(); await client.query(sql, ["", null]); times.push(Math.round(performance.now() - at)); }
      say(`plain runs, ms: ${times.join(", ")}`);
    };
    await live(1, 100);
    await measure(`100 live calls, ${HISTORY} ended, none must end`);
    await live(101, LIVE);
    await measure(`${LIVE} live calls, ${HISTORY} ended, none must end`);
    await client.query("UPDATE accounts SET status = 'suspended' WHERE id IN (SELECT caller FROM calls WHERE state = 'accepted' ORDER BY id DESC LIMIT 30)");
    await measure(`${LIVE} live calls, 30 must end (last ids)`);
    const plan = async (name: string, text: string, args: unknown[]) => {
      const { rows } = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${text}`, args);
      say(`\n== ${name}: ${rows.at(-1)!["QUERY PLAN"]}`);
      say(rows.map((row) => row["QUERY PLAN"]).filter((line) => /Scan.* on (calls|live)|Removed|CTE/.test(line)).join("\n"));
    };
    const one = (await client.query<{ id: string }>("SELECT id FROM calls WHERE state = 'accepted' ORDER BY id DESC LIMIT 1")).rows[0]!.id;
    await plan("the same query for one call", sql, ["", one]);
    // The live calls first, then the causes: the same rows, from the partial index of live calls.
    const first = `WITH live AS MATERIALIZED (SELECT id, caller, callee, kind, state FROM calls WHERE state IN ('ringing','accepted'))
      ${sql.replace("FROM calls c CROSS JOIN", "FROM live c CROSS JOIN")}`;
    await plan("live calls first (suggestion)", first, ["", null]);
    expect((await client.query(first, ["", null])).rows).toEqual((await client.query(sql, ["", null])).rows);
  } finally {
    client.release(true);
    await suite.close();
  }
});
