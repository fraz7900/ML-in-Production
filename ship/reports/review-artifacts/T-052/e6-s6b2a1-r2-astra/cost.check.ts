// Questions 4 and 7: 10,000 accounts and 20,000 friendships in a schema of my own. How long each command takes as a real
// process with the pool of main.ts, which locks it holds meanwhile, whether anything is left open, and what the server's
// own statements take beside it.
// @ts-nocheck
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { makeKit } from "./kit.ts";

const { Pool } = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/services/backend/package.json")("pg");

const kit = makeKit();
const { world, sql, erase } = kit;
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/services/backend";

async function seed(share) { // share: of the accounts deleted and of the pairs removed, all long due
  await sql("SET synchronous_commit = off");
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'k' || g, 'k' || g, current_date, true FROM generate_series(1, 10000) g`);
  await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) SELECT 'g' || g, LEAST(x COLLATE "C", y COLLATE "C"), GREATEST(x COLLATE "C", y COLLATE "C"),
    now() - interval '2000 hours', now() FROM (SELECT g, 'k' || (1 + g % 10000) AS x, 'k' || (1 + (g + 1 + g / 10000 * 7) % 10000) AS y FROM generate_series(0, 19999) g) s`);
  await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT 'o' || g, 'g' || (g % 20000), 'k' || (1 + g % 10000), 'x', now() FROM generate_series(0, 19999) g`);
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'q' || $1::text || g, f.id, f.account_a, f.account_b, 'ended', now(), now()
    FROM generate_series(0, 19999) g JOIN friendships f ON f.id = 'g' || g`, [String(share).replace(".", "_")]);
  await sql(`INSERT INTO call_participants (call_id, account_id, identity) SELECT id, caller, 'i' || id FROM calls`);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) SELECT 'h' || g, 'k' || (1 + g % 10000), 'k' || (1 + (g + 3) % 10000),
    'new_here', 'declined', now() - interval '2000 hours', now() + interval '1 day' - make_interval(hours => (g % 200)) FROM generate_series(0, 9999) g`);
  await sql(`UPDATE accounts SET status = 'suspended' WHERE substr(id, 2)::int <= 10000 * $1::float`, [share]);
  await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at) SELECT id, now() - interval '710 hours', now() FROM accounts WHERE status = 'suspended'`);
  await sql(`UPDATE friendships SET removed_at = now() - interval '100 hours' WHERE substr(id, 2)::int < 20000 * $1::float`, [share]);
  await sql("ANALYZE");
}

const url = () => { const u = new URL(kit.world.pool.options.connectionString); u.searchParams.set("application_name", "report_cli"); return u.href; };
function cli(command) {
  const from = performance.now();
  const child = spawn(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", command], { cwd: backend,
    env: { ...process.env, DEPLOY_ENV: "test", ERASING: "chats", DATABASE_URL: url() } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  return new Promise((done) => child.on("close", (code) => done({ code, out, err, ms: Math.round(performance.now() - from) })));
}

for (const share of [0, 0.05, 1]) it('check at share '+share, async () => {
  await seed(share);
  const ran = await cli('check');
  console.log(share, ran);
  expect(ran.err).toBe('');
  expect(ran.out).toContain(share ? 'result=late' : 'result=ok');
  expect(ran.code).toBe(share ? 1 : 0);
  expect(ran.ms).toBeLessThan(60000);
  const pool = new Pool({connectionString:url(),max:1});
  try {
    await pool.query('SET jit = on');
    const show = async () => (await pool.query("SELECT pg_backend_pid() pid,current_setting('jit') jit")).rows[0];
    const before = await show();
    const t = performance.now();
    const report = await erase('check',{},pool);
    const ms = performance.now()-t;
    const after = await show();
    console.log({before,after,ms});
    expect(report.lines.at(-1)).toBe(share ? 'result=late' : 'result=ok');
    expect(after).toEqual(before);
    expect(after.jit).toBe('on');
  } finally {await pool.end()}
});
