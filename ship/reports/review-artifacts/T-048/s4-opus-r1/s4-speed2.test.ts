// Reviewer probe, T-048 S4: discovery with the line rule by number of people, JIT on and off, with many closed accounts,
// through the real route, and with a possible repair (the blocked ids of the line are read once, not for each candidate).
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";

import { lineBlockedSql } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db?.close(); });

// The same rule: `other IN (...)` does not depend on the candidate, so PostgreSQL reads it once and hashes it.
const repaired = (viewer: string, other: string) => `(${other} IN (
    SELECT CASE WHEN b.blocker = old.id THEN b.target ELSE b.blocker END
    FROM accounts mine JOIN accounts old ON old.line_id = mine.line_id AND old.status = 'closed'
    JOIN blocks b ON b.blocker = old.id OR b.target = old.id WHERE mine.id = ${viewer})
  AND ${other} NOT IN (SELECT CASE WHEN f.account_a = ${viewer} THEN f.account_b ELSE f.account_a END FROM friendships f
    WHERE f.removed_at IS NULL AND (f.account_a = ${viewer} OR f.account_b = ${viewer}))
  AND ${other} NOT IN (SELECT CASE WHEN p.sender = ${viewer} THEN p.recipient ELSE p.sender END FROM friend_requests p
    WHERE p.status = 'pending' AND p.expires_at > statement_timestamp() AND NOT p.held
    AND (p.sender = ${viewer} OR p.recipient = ${viewer})))`;
const NO_BLOCK = `NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))`;
const sql = (rule: string) => `
      SELECT id AS "accountId", handle, interests, languages FROM accounts
      WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${NO_BLOCK} ${rule}
        AND ($2::text IS NULL OR id COLLATE "C" > $2)
        AND (cardinality($3::text[]) = 0 OR interests && $3)
        AND (cardinality($4::text[]) = 0 OR languages && $4)
      ORDER BY id COLLATE "C" LIMIT $5`;
const forms = { without: sql(""), S4: sql(`AND NOT ${lineBlockedSql("$1", "accounts.id")}`),
  repaired: sql(`AND NOT ${repaired("$1", "accounts.id")}`) };

it("measures", async () => {
  const client = await db.pool.connect();
  onTestFinished(() => client.release());
  const q = (text: string, args: unknown[] = []) => client.query(text, args);
  let people = 0;
  const grow = async (to: number) => {
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests, languages, profile_set)
      SELECT 'acct_' || md5(n::text), 'p' || n, '2026-12-16', true, 'active', '{music}', '{en}', true
      FROM generate_series($1::int, $2::int) n`, [people + 1, to]);
    await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      SELECT 'freq_' || n, 'acct_' || md5(n::text), 'acct_' || md5((n - 1)::text), 'new_here', 'pending', now(), now() + interval '14 days'
      FROM generate_series($1::int, $2::int) n WHERE n > 1`, [people + 1, to]);
    await q(`INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_' || x.n, LEAST(a COLLATE "C", b), GREATEST(a COLLATE "C", b), now()
      FROM (SELECT n, 'acct_' || md5(n::text) AS a, 'acct_' || md5((n - 2)::text) AS b FROM generate_series($1::int, $2::int) n WHERE n > 2) x`, [people + 1, to]);
    people = to;
    await q("ANALYZE accounts"); await q("ANALYZE blocks"); await q("ANALYZE friend_requests"); await q("ANALYZE friendships");
  };
  const line = async (name: string, closed: number, blocks: number) => {
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests, languages, profile_set, line_id)
      VALUES ('acct_' || $1, $1, '2026-12-16', true, 'active', '{music}', '{en}', true, md5($1)::uuid)`, [name]);
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, line_id, closed_at)
      SELECT 'acct_' || $1 || n, $1 || n, '2026-12-16', true, 'closed', md5($1)::uuid, now() FROM generate_series(1, $2::int) n`, [name, closed]);
    await q(`INSERT INTO blocks SELECT 'acct_' || md5(b::text), 'acct_' || $1 || n
      FROM generate_series(1, $2::int) n, generate_series(1, $3::int) b`, [name, closed, blocks]);
  };
  const time = async (form: keyof typeof forms, me: string, interests: string[], times = 5) => {
    const runs: number[] = [];
    let ids = "";
    for (let i = 0; i < times; i++) {
      const t = performance.now();
      try {
        ids = (await q(forms[form], [me, null, interests, [], 51])).rows.map((row) => row.accountId).join();
      } catch (error) { ids = `failed: ${(error as Error).message}`; }
      runs.push(performance.now() - t);
    }
    return { ms: runs.sort((a, b) => a - b)[Math.floor(times / 2)]!, ids };
  };
  const show = async (label: string, me: string, times = 5) => {
    for (const interests of [[], ["chess"]]) {
      const all = { without: await time("without", me, interests, times), S4: await time("S4", me, interests, times),
        repaired: await time("repaired", me, interests, times) };
      if (all.S4.ids.startsWith("failed")) console.log("S4", all.S4.ids);
      else expect(all.repaired.ids).toBe(all.S4.ids);
      console.log(`${people} people, ${label}, ${interests.length ? "no hits   " : "first page"}: without ${all.without.ms.toFixed(1)} | S4 ${
        all.S4.ms.toFixed(1)} | repaired ${all.repaired.ms.toFixed(1)} ms`);
    }
  };
  await grow(1_000);
  await line("few", 2, 20);
  for (const size of [1_000, 5_000, 20_000]) {
    if (size > people) await grow(size);
    const lone = `acct_${(await q("SELECT md5('7') AS m")).rows[0].m}`;
    for (const jit of ["on", "off"]) {
      await q(`SET jit = ${jit}`);
      await show(`jit ${jit}, no line`, lone);
      if (jit === "off") await show(`jit ${jit}, 2 closed + 40 blocks`, "acct_few");
    }
  }
  await line("lots", 60, 20);
  await q("ANALYZE accounts"); await q("ANALYZE blocks");
  await q("SET jit = on");
  await show("jit on, 60 closed + 1,200 blocks", "acct_lots", 1);
  const plan = await q(`EXPLAIN (ANALYZE, COSTS ON) ${forms.S4}`, [`acct_${(await q("SELECT md5('7') AS m")).rows[0].m}`, null, [], [], 51]);
  console.log(plan.rows.map((r) => r["QUERY PLAN"]).filter((l: string) => /JIT|Timing|Execution|Seq Scan on accounts|Functions/.test(l)).join("\n"));
}, 170_000);
