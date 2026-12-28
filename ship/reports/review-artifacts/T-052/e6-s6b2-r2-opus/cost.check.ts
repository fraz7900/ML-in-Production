// Questions 4 and 7: 10,000 accounts and 20,000 friendships in a schema of my own. How long each command takes as a real
// process with the pool of main.ts, which locks it holds meanwhile, whether anything is left open, and what the server's
// own statements take beside it.
// @ts-nocheck
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { makeKit } from "./kit.ts";

const { Pool } = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend/package.json")("pg");

const kit = makeKit();
const { world, sql, erase } = kit;
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend";

async function seed(share) { // share: of the accounts deleted and of the pairs removed, all long due
  await sql("SET synchronous_commit = off");
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'k' || g, 'k' || g, current_date, true FROM generate_series(1, 10000) g`);
  await sql("ANALYZE accounts"); // or the foreign key's plan, made on an empty table, reads all of it for each row
  await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) SELECT 'g' || g, LEAST(x COLLATE "C", y COLLATE "C"), GREATEST(x COLLATE "C", y COLLATE "C"),
    now() - interval '2000 hours', now() FROM (SELECT g, 'k' || (1 + g % 10000) AS x, 'k' || (1 + (g + 1 + g / 10000 * 7) % 10000) AS y FROM generate_series(0, 19999) g) s`);
  await sql("ANALYZE friendships");
  await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT 'o' || g, 'g' || (g % 20000), 'k' || (1 + g % 10000), 'x', now() FROM generate_series(0, 19999) g`);
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'q' || $1::text || g, f.id, f.account_a, f.account_b, 'ended', now(), now()
    FROM generate_series(0, 19999) g JOIN friendships f ON f.id = 'g' || g`, [String(share).replace(".", "_")]);
  await sql(`INSERT INTO call_participants (call_id, account_id, identity) SELECT id, caller, 'i' || id FROM calls`);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) SELECT 'h' || g, 'k' || (1 + g % 10000), 'k' || (1 + (g + 3) % 10000),
    'new_here', 'declined', now() - interval '2000 hours', now() + interval '1 day' - make_interval(hours => (g % 200)) FROM generate_series(0, 9999) g`);
  await sql(`UPDATE accounts SET status = 'suspended' WHERE substr(id, 2)::int <= 10000 * $1::float`, [share]);
  await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at) SELECT id, now() - interval '710 hours', now() FROM accounts WHERE status = 'suspended'`);
  await sql(`UPDATE friendships SET removed_at = now() - interval '100 hours' WHERE substr(id, 2)::int < 20000 * $1::float`, [share]);
  if (process.env.NOANALYZE !== "1") await sql("ANALYZE");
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
const watch = () => new Pool({ connectionString: kit.world.pool.options.connectionString, max: 2 });
const middle = (list, p) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];

// The words of the server that a person waits for: read a chat, send into it, open and change a profile, look for calls.
async function serverWork(pool, until) {
  const took = [];
  for (let n = 0; !until.done; n++) {
    const id = `g${15000 + (n % 4000)}`, from = performance.now();
    await pool.query("SELECT id, text FROM messages WHERE friendship_id = $1 ORDER BY sent_at DESC, id DESC LIMIT 50", [id]);
    await pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT $1, id, account_a, 'x', now() FROM friendships WHERE id = $2", [`w${process.hrtime.bigint()}`, id]);
    await pool.query("UPDATE accounts SET bio = 'x' WHERE id = $1", [`k${9000 + (n % 900)}`]);
    took.push(performance.now() - from);
  }
  return took;
}

for (const share of (process.env.SHARES ?? "0,0.05,1").split(",").map(Number)) it(`takes how long, with the share ${share} of all ended and due`, async () => {
  await seed(share);
  const pool = watch();
  try {
    const quiet = { done: false };
    setTimeout(() => { quiet.done = true; }, 3000);
    const before = await serverWork(pool, quiet);
    for (const command of ["check", "dry-run"]) {
      const run = { done: false }, locks = new Set(); let writes = 0, looks = 0;
      const beside = serverWork(pool, run);
      const eyes = (async () => { while (!run.done) {
        const rows = (await pool.query(`SELECT l.locktype, l.mode, a.backend_xid IS NOT NULL AS writes FROM pg_locks l JOIN pg_stat_activity a USING (pid)
          WHERE a.application_name = 'report_cli'`)).rows;
        looks += rows.length ? 1 : 0;
        for (const r of rows) { locks.add(`${r.locktype}:${r.mode}`); if (r.writes) writes++; }
      } })();
      const ran = await cli(command);
      run.done = true; await eyes;
      const took = await beside;
      const left = (await pool.query("SELECT state FROM pg_stat_activity WHERE application_name = 'report_cli'")).rows;
      const inside = []; for (let i = 0; i < 3; i++) { const from = performance.now(); await erase(command); inside.push(Math.round(performance.now() - from)); }
      console.log(`share ${share} ${command}: process ${ran.ms} ms exit ${ran.code} ${ran.err.trim()}; without start, jit off ${inside.join("/")} ms; looks ${looks} locks ${[...locks].join(" ")} writes ${writes} left ${JSON.stringify(left)}`);
      console.log(`  server work ms p50/p95/max: quiet ${[0.5, 0.95, 1].map((p) => middle(before, p).toFixed(1)).join("/")} (n ${before.length}) beside ${[0.5, 0.95, 1].map((p) => middle(took, p).toFixed(1)).join("/")} (n ${took.length})`);
      console.log(`  ${ran.out.trim().replaceAll("\n", "\n  ")}`);
    }
    // The pool of main.ts has no `jit=off`: what one check costs the database with it.
    const plain = new Pool({ connectionString: (() => { const u = new URL(url()); u.searchParams.set("options", `${u.searchParams.get("options")} -c jit=on`); return u.href; })(), max: 1 });
    for (const command of ["check", "dry-run"]) { const from = performance.now(); await erase(command, {}, plain); console.log(`  jit on ${command} ${Math.round(performance.now() - from)} ms`); }
    await plain.end();
  } finally { await pool.end(); }
}, 600_000);
