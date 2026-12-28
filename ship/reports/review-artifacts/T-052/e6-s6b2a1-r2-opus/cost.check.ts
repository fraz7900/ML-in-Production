// Question 5: 10,000 accounts, 20,000 friendships, 20,000 calls, 10,000 requests. What one report costs, with and without JIT,
// which statement takes the time, whether JIT and the read-only mode stay inside the transaction, after an error too.
// @ts-nocheck
import { createRequire } from "node:module";
import { eraseReport } from "@erase/report.js";
import { makeKit } from "./kit.ts";

const { Pool } = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/package.json")("pg");
const { world, sql } = makeKit();
const jitPool = () => {
  const url = new URL(world.pool.options.connectionString);
  url.searchParams.set("options", `${url.searchParams.get("options") ?? ""} -c jit=on`.trim());
  return new Pool({ connectionString: url.href, max: 1 });
};
const settings = async (pool) => (await pool.query(`SELECT current_setting('jit') AS jit, current_setting('transaction_read_only') AS ro,
  current_setting('transaction_isolation') AS level, pg_backend_pid() AS pid`)).rows[0];

it("JIT, read-only and the isolation level end with the transaction, on the same connection", async () => {
  const pool = jitPool();
  try {
    const before = await settings(pool);
    await eraseReport(pool, {});
    const after = await settings(pool);
    const client = await pool.connect();
    client.release();
    console.log(JSON.stringify({ before, after }));
    expect(before.jit).toBe("on");
    expect(after).toEqual(before);
  } finally { await pool.end(); }
});

async function seed(share) {
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'k' || g, 'k' || g, current_date, true FROM generate_series(1, 10000) g`);
  await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) SELECT 'g' || g, LEAST(x COLLATE "C", y COLLATE "C"), GREATEST(x COLLATE "C", y COLLATE "C"),
    now() - interval '2000 hours', now() FROM (SELECT g, 'k' || (1 + g % 10000) AS x, 'k' || (1 + (g + 1 + g / 10000 * 7) % 10000) AS y FROM generate_series(0, 19999) g) s`);
  await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT 'o' || g, 'g' || (g % 20000), 'k' || (1 + g % 10000), 'x', now() FROM generate_series(0, 19999) g`);
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'q' || $1::text || g, f.id, f.account_a, f.account_b, 'ended', now(), now()
    FROM generate_series(0, 19999) g JOIN friendships f ON f.id = 'g' || g`, [`${Date.now()}_`]); // a call id is taken for good
  await sql(`INSERT INTO room_cleanup (call_id, created_at) SELECT id, now() - interval '3 hours' FROM calls ORDER BY id LIMIT 200`);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) SELECT 'h' || g, 'k' || (1 + g % 10000), 'k' || (1 + (g + 3) % 10000),
    'new_here', 'declined', now() - interval '2000 hours', now() + interval '1 day' - make_interval(hours => (g % 200)) FROM generate_series(0, 9999) g`);
  await sql(`UPDATE accounts SET status = 'suspended' WHERE substr(id, 2)::int <= 10000 * $1::float`, [share]);
  await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at) SELECT id, now() - interval '710 hours', now() FROM accounts WHERE status = 'suspended'`);
  await sql(`UPDATE friendships SET removed_at = now() - interval '100 hours' WHERE substr(id, 2)::int < 20000 * $1::float`, [share]);
}

for (const [share, analyze] of [[0.05, true], [1, true], [1, false]]) it(`cost with the share ${share} ended and due, statistics ${analyze}`, async () => {
  await seed(share);
  if (analyze) await sql("ANALYZE");
  const pool = jitPool();
  try {
    const took = [];
    let last;
    for (let i = 0; i < 3; i++) { const from = performance.now(); last = await eraseReport(pool, { erasing: "all" }); took.push(Math.round(performance.now() - from)); }
    console.log(`share ${share} statistics ${analyze}: ${took.join("/")} ms, exit ${last.code}\n  ${last.lines.join("\n  ")}`);
    expect(Math.max(...took)).toBeLessThan(30_000); // half of its own limit of 60 s
    expect(last.lines[0]).not.toBe("erase_timed_out");
  } finally { await pool.end(); }
}, 300_000);
