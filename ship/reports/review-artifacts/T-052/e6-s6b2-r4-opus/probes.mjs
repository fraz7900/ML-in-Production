// What the guide says of a turn and of step 3 of a restore, against the real loop, clock, pauses and commands.
import { createRequire } from "node:module";
import { createAppPool } from "../../projects/yaarian/services/backend/src/app.ts";
import { migrate } from "../../projects/yaarian/services/backend/src/db.ts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.ts";

const { Pool } = createRequire(process.cwd() + "/package.json")("pg");
const BASE = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052s6r4o_test";

async function world(schema, work) {
  const admin = new Pool({ connectionString: BASE, max: 1 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const url = new URL(BASE);
  url.searchParams.set("options", `-c search_path=${schema}`);
  const pool = createAppPool(url.href);
  try {
    await migrate(pool);
    const sql = async (text, values = []) => (await pool.query(text, values)).rows;
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours 1 minute'");
    console.log(`\n== ${schema}`);
    await work({ pool, sql });
  } finally { await pool.end(); }
}
const erase = async (pool, ...args) => {
  const lines = [];
  const code = await runEraseCommand(pool, args, (line) => lines.push(line));
  return { code, lines };
};
async function turn({ pool, sql }, mode) {
  const [{ era }] = await sql("SELECT era FROM consent_era");
  const words = [];
  const loop = createEraseLoop({ pool, mode, consentEra: Number(era), warn: (word) => words.push(word) });
  const from = performance.now();
  await loop.tick();
  const ms = Math.round(performance.now() - from);
  await loop.close();
  return { ms, words };
}
const people = (sql, n) => sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
  SELECT 'p' || g, 'p' || g, current_date, true FROM generate_series(0, $1::int) g`, [n]);
const pairs = (sql, n) => sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at)
  SELECT 'f' || g, 'p0', 'p' || g, now() - interval '90 days', now(), now() - interval '100 hours' FROM generate_series(1, $1::int) g`, [n]);
const messages = (sql, each) => sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at)
  SELECT 'm' || f.id || '_' || g, f.id, 'p0', 'x', now() - interval '110 hours' FROM friendships f, generate_series(1, $1::int) g`, [each]);
const count = async (sql, table, where = "true") => (await sql(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`))[0].n;

await world("one_pair", async (w) => {
  const { pool, sql } = w;
  await people(sql, 1); await pairs(sql, 1); await messages(sql, 1200);
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
    SELECT 'c' || g, 'f1', 'p0', 'p1', 'declined', now() - interval '110 hours', now() - interval '110 hours' FROM generate_series(1, 700) g`);
  await sql(`WITH w AS (INSERT INTO consent_writers (friendship_id, account_id, writer) VALUES ('f1', 'p0', gen_random_uuid())
    RETURNING friendship_id, account_id, writer) INSERT INTO consent_ops SELECT friendship_id, account_id, writer, gen_random_uuid()
    FROM w, generate_series(1, 1100)`);
  console.log((await erase(pool, "dry-run")).lines.join("\n"));
  const got = await turn(w, "all");
  console.log("one turn:", got, "left: messages", await count(sql, "messages"), "calls", await count(sql, "calls"),
    "consent_ops", await count(sql, "consent_ops"));
});

await world("many_pairs", async (w) => {
  const { sql } = w;
  await people(sql, 1200); await pairs(sql, 1200); await messages(sql, 2);
  const got = await turn(w, "chats");
  console.log("mode chats, 1200 pairs of 2 messages, one turn:", got, "pairs done", await count(sql, "friendships", "chat_erased_at IS NOT NULL"),
    "messages gone", 2400 - await count(sql, "messages"));
});

await world("many_all", async (w) => {
  const { sql } = w;
  await people(sql, 700); await pairs(sql, 700); await messages(sql, 1);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    SELECT 'r' || g, 'p0', 'p' || g, 'new_here', 'declined', now() - interval '900 hours', now() - interval '100 hours' FROM generate_series(1, 700) g`);
  const got = await turn(w, "all");
  console.log("mode all, 700 pairs and 700 requests, one turn:", got, "chats done", await count(sql, "friendships", "chat_erased_at IS NOT NULL"),
    "requests gone", 700 - await count(sql, "friend_requests"));
});

await world("locked_table", async (w) => {
  const { pool, sql } = w;
  await people(sql, 5); await pairs(sql, 5); await messages(sql, 5);
  const holder = await pool.connect();
  await holder.query("BEGIN"); await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
  const got = await turn(w, "all");
  await holder.query("ROLLBACK"); holder.release();
  console.log("a table that somebody locks for the whole turn:", got);
});

await world("restore", async ({ pool, sql }) => {
  await people(sql, 1); await pairs(sql, 1); await messages(sql, 1);
  const show = async (what) => {
    const check = await erase(pool, "check"), dry = await erase(pool, "dry-run");
    console.log(`\n-- ${what}\ncheck ${check.code}: ${check.lines[0]}\ndry-run ${dry.code}: ${dry.lines.slice(0, 4).join(" | ")} (${dry.lines.length} lines)`);
  };
  for (const [what, back] of [["backup of 12 hours", "60 hours"], ["backup of 30 hours", "78 hours"], ["backup of 5 days", "168 hours"]]) {
    await sql("UPDATE erase_line SET line = clock_timestamp() - $1::interval", [back]);
    await show(what);
  }
  await erase(pool, "go-on", "--yes");
  await show("the same, after go-on --yes");
  await sql("UPDATE erase_line SET line = clock_timestamp() - interval '12 hours'");
  await show("a clock 36 hours behind the one that wrote the line");
  console.log("go-on --yes then:", JSON.stringify(await erase(pool, "go-on", "--yes")));
});

await world("edge", async ({ pool, sql }) => {
  await people(sql, 1); await pairs(sql, 1); await messages(sql, 1);
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
    VALUES ('c1', 'f1', 'p0', 'p1', 'declined', now(), now())`);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    VALUES ('r1', 'p0', 'p1', 'new_here', 'declined', now() - interval '900 hours', now())`);
  // The statement's time put to a microsecond of my choice.
  const at = (time) => Object.create(pool, { connect: { value: async () => {
    const db = await pool.connect();
    const put = (q) => typeof q === "string" ? q.replaceAll("statement_timestamp()", `'${time}'::timestamptz`)
      : { ...q, text: q.text.replaceAll("statement_timestamp()", `'${time}'::timestamptz`) };
    return Object.create(db, { release: { value: (e) => db.release(e) }, query: { writable: true, value: (q, ...rest) => db.query(put(q), ...rest) } });
  } } });
  const day = new Date().toISOString().slice(0, 10), hour = `${day}T00:00:10.000Z`;
  for (const [command, hours] of [["check", 60], ["dry-run", 48]]) {
    await sql("UPDATE friendships SET removed_at = $1::timestamptz - make_interval(hours => $2::int)", [hour, hours]);
    await sql("UPDATE friend_requests SET expires_at = $1::timestamptz - make_interval(hours => $2::int)", [hour, hours]);
    await sql("UPDATE erase_line SET line = $1::timestamptz - interval '50 hours'", [hour]);
    for (const time of [`${day}T00:00:09.999999Z`, `${day}T00:00:10.000000Z`, `${day}T00:00:10.000001Z`]) {
      const { lines } = await erase(at(time), command);
      console.log(command, time.slice(17), command === "check"
        ? [0, 2, 3, 4].map((i) => / late=(\d+)/.exec(lines[i])?.[1]).join(",") : [lines[0], lines[4], lines[5]].join(" | "));
    }
  }

  // The start of the waiting statement and the time the report says it judged by.
  for (const command of ["check", "dry-run"]) {
    const holder = await pool.connect();
    await holder.query("BEGIN"); await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '50 hours'");
    const running = erase(pool, command);
    let seen;
    while (!seen) [seen] = await sql(`SELECT a.query_start AS at, left(a.query, 60) AS text FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
      WHERE l.relation = 'friend_requests'::regclass AND NOT l.granted`);
    await sql("SELECT pg_sleep(1)");
    await holder.query("ROLLBACK"); holder.release();
    const { lines } = await running;
    const said = command === "check" ? /clock=(\S+)/.exec(lines[0])[1]
      : new Date(Date.parse(/counted_to=(\S+)/.exec(lines[1])[1]) + 48 * 3_600_000).toISOString();
    console.log(command, "query_start", seen.at.toISOString(), "judged at", said, "same:", seen.at.toISOString() === said);
  }
});
