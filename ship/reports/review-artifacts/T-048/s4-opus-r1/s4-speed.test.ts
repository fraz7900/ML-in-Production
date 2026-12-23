// Reviewer probe, T-048 S4: cost of the line rule in discovery. 20,000 profiles; viewers with and without closed accounts.
import { afterAll, beforeAll, expect, it } from "vitest";

import { lineBlockedSql } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

const NO_BLOCK = `NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))`;
const sql = (rule: boolean) => `
      SELECT id AS "accountId", handle, interests, languages FROM accounts
      WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${NO_BLOCK}
        ${rule ? `AND NOT ${lineBlockedSql("$1", "accounts.id")}` : ""}
        AND ($2::text IS NULL OR id COLLATE "C" > $2)
        AND (cardinality($3::text[]) = 0 OR interests && $3)
        AND (cardinality($4::text[]) = 0 OR languages && $4)
      ORDER BY id COLLATE "C" LIMIT $5`;

const PEOPLE = 20_000;
it("measures", async () => {
  const q = (text: string, args: unknown[] = []) => db.pool.query(text, args);
  await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests, languages, profile_set)
    SELECT 'acct_' || md5(n::text), 'p' || n, '2026-12-16', true, 'active', '{music}', '{en}', true FROM generate_series(1, ${PEOPLE}) n`);
  // Lines: `few` has 1 closed account with 10 blocks; `many` has 8 closed accounts with 1,500 blocks each.
  const line = async (name: string, closed: number, blocks: number) => {
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests, languages, profile_set, line_id)
      VALUES ('acct_' || $1, $1, '2026-12-16', true, 'active', '{music}', '{en}', true, md5($1)::uuid)`, [name]);
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests, languages, profile_set, line_id, closed_at)
      SELECT 'acct_' || $1 || n, $1 || n, '2026-12-16', true, 'closed', '{music}', '{en}', true, md5($1)::uuid, now()
      FROM generate_series(1, $2::int) n`, [name, closed]);
    await q(`INSERT INTO blocks SELECT 'acct_' || md5(b::text), 'acct_' || $1 || n
      FROM generate_series(1, $2::int) n, generate_series(1, $3::int) b`, [name, closed, blocks]);
  };
  await line("none", 0, 0);
  await line("few", 1, 10);
  await line("many", 8, 1_500);
  // Ordinary blocks and requests of other people.
  await q(`INSERT INTO blocks SELECT 'acct_' || md5(n::text), 'acct_' || md5((n + 7)::text) FROM generate_series(1, 15000) n`);
  await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    SELECT 'freq_' || n, 'acct_' || md5(n::text), 'acct_' || md5((n + 11)::text), 'new_here', 'pending', now(), now() + interval '14 days'
    FROM generate_series(1, 15000) n`);
  const lone = `acct_${(await q("SELECT md5('19999') AS m")).rows[0].m}`;
  const last = (await q(`SELECT id FROM accounts ORDER BY id COLLATE "C" DESC OFFSET 60 LIMIT 1`)).rows[0].id;
  const time = async (rule: boolean, me: string, cursor: string | null, interests: string[], limit: number) => {
    const args = [me, cursor, interests, [], limit];
    const runs: number[] = [];
    for (let i = 0; i < 9; i++) { const t = performance.now(); await q(sql(rule), args); runs.push(performance.now() - t); }
    return runs.sort((a, b) => a - b)[4]!;
  };
  for (const analysed of [false, true]) {
    if (analysed) await q("ANALYZE accounts, blocks, friend_requests, friendships");
    for (const [who, me] of [["no line", lone], ["line, nothing closed", "acct_none"], ["1 closed, 10 blocks", "acct_few"],
      ["8 closed, 12,000 blocks", "acct_many"]] as const) {
      const row: string[] = [];
      for (const [what, cursor, interests] of [["first page", null, []], ["last page", last, []], ["no hits", null, ["chess"]]] as const) {
        const [off, on] = [await time(false, me, cursor, [...interests], 51), await time(true, me, cursor, [...interests], 51)];
        row.push(`${what} ${off.toFixed(1)} -> ${on.toFixed(1)} ms`);
      }
      console.log(`analysed=${analysed} ${who}: ${row.join(" | ")}`);
    }
  }
  for (const me of [lone, "acct_many"]) {
    const plan = await q(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) ${sql(true)}`, [me, null, [], [], 51]);
    console.log(plan.rows.map((r) => r["QUERY PLAN"]).join("\n"));
  }
  expect(true).toBe(true);
}, 110_000);
