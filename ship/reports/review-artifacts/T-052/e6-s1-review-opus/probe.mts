// Opus review of T-052 S1: facts for S2 on a filled database, and what ANALYZE leaves behind. Own schema, dropped at the end.
import { createRequire } from "node:module";

import { eraseMap } from "../../projects/yaarian/services/backend/src/safety/erase/map.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

createRequire(import.meta.url);
const suite = await isolatedDatabase();
const { pool } = suite;
const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows;
const say = (title: string, value: unknown) => console.log(`\n## ${title}\n${typeof value === "string" ? value : JSON.stringify(value)}`);

try {
  // 1. Columns marked for emptying or resetting that are NOT NULL.
  const notNull = new Set((await q(`SELECT c.relname || '.' || a.attname AS n FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND a.attnotnull`)).map((r) => r.n));
  for (const word of ["emptied", "barred", "reset"]) {
    say(`${word} and NOT NULL`, Object.entries(eraseMap).flatMap(([t, e]) => e.columns.filter((c) => c[1] === word)
      .flatMap((c) => c[0].map((n) => `${t}.${n}`))).filter((n) => notNull.has(n)));
  }
  // 2. Count of what the map says, and of the views it does not name.
  say("map size", { tables: Object.keys(eraseMap).length, columns: Object.values(eraseMap).flatMap((e) => e.columns.flatMap((c) => c[0])).length,
    fks: Object.values(eraseMap).flatMap((e) => Object.keys(e.foreignKeys ?? {})).length,
    expressions: Object.values(eraseMap).flatMap((e) => Object.keys(e.expressions ?? {})).length });
  say("relations that are no table", await q(`SELECT relname, relkind FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind NOT IN ('r','i')`));
  say("ON DELETE other than NO ACTION", await q(`SELECT conname, confdeltype FROM pg_constraint WHERE contype='f' AND connamespace = current_schema()::regnamespace AND confdeltype <> 'a'`));
  say("dropped columns", await q(`SELECT c.relname, a.attname FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relnamespace = current_schema()::regnamespace AND a.attisdropped`));
  say("types that need no statistics word", await q(`SELECT DISTINCT t.typname, t.typcategory FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_type t ON t.oid=a.atttypid LEFT JOIN pg_type e ON t.typcategory='A' AND e.oid=t.typelem
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
    AND NOT (coalesce(e.typcategory,t.typcategory)='S' OR coalesce(e.typname,t.typname) IN ('json','jsonb','bytea'))`));

  // 3. A filled database: 6 people, a friend pair with everything, a practice call, reports, rooms.
  const id = (prefix: string, n: number) => `${prefix}_${String(n).padStart(24, "0")}`;
  const people = [1, 2, 3, 4, 5, 6].map((n) => id("acct", n));
  for (const [i, p] of people.entries()) {
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, install_hash, bio) VALUES ($1,$2,'2026-12-16',true,$3,'words')`, [p, `person${i}`, `h${i}`]);
    await q(`INSERT INTO sessions VALUES ($1,$2,now()+interval '1 day')`, [`tok${i}`, p]);
  }
  const pairs = [[0, 1], [2, 3], [4, 5]] as const;
  for (const [n, [a, b]] of pairs.entries()) {
    const f = id("fshp", n), A = people[a]!, B = people[b]!;
    await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) VALUES ($1,$2,$3,'hi_connect','accepted',now(),now()+interval '14 days')`, [id("freq", n), A, B]);
    await q(`INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,now())`, [f, A, B]);
    await q(`INSERT INTO consents VALUES ($1,$2),($1,$3)`, [f, A, B]);
    await q(`INSERT INTO consent_writers (friendship_id, account_id, writer) VALUES ($1,$2,gen_random_uuid())`, [f, A]);
    await q(`INSERT INTO consent_ops SELECT friendship_id, account_id, writer, gen_random_uuid() FROM consent_writers WHERE friendship_id=$1`, [f]);
    await q(`INSERT INTO messages VALUES ($1,$2,$3,'secret text',now())`, [id("msg", n), f, A]);
    await q(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ringing',now(),now()+interval '1 minute')`, [id("call", n), f, A, B]);
    await q(`INSERT INTO call_participants VALUES ($1,$2,$3)`, [id("call", n), A, id("cp", n)]);
    await q(`INSERT INTO reports (id, reporter, target, context, category, message_id, evidence_text, evidence_sent_at, call_id, created_at, retain_until)
      VALUES ($1,$2,$3,'chat','other',$4,'secret text',now(),$5,now(),now()+interval '30 days')`, [id("rpt", n), B, A, id("msg", n), id("call", n)]);
  }
  await q("ANALYZE");
  await q("UPDATE calls SET state='ended', ended_at=now(), end_kind='hangup'");
  await q(`INSERT INTO room_cleanup (call_id) VALUES ($1)`, [id("call", 0)]);
  await q(`INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,'room_x','accept','ambiguous')`, [id("call", 0)]);
  await q(`INSERT INTO talk_requests (id,kind,requester,recipient,language,prompt_id,idempotency_key,created_at,expires_at,status,closed_at)
    VALUES ($1,'practice',$2,$3,'en','practice_short',gen_random_uuid()::text,now(),now()+interval '4 minutes','accepted',now())`, [id("treq", 1), people[0], people[2]]);
  await q(`INSERT INTO calls (id,kind,talk_request_id,caller,callee,state,created_at,accepted_at,planned_end_at,ended_at,end_kind)
    VALUES ($1,'practice',$2,$3,$4,'ended',now(),now(),now()+interval '10 minutes',now(),'hangup')`, [id("call", 9), id("treq", 1), people[0], people[2]]);
  await q(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at) VALUES ($1,$2,'RM_a','PA_a',now())`, [id("call", 9), people[0]]);
  await q(`INSERT INTO invitations (code_hash, expires_at, after_account_id) VALUES (repeat('a',64), now()+interval '14 days', $1)`, [people[0]]);
  await q(`INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now()+interval '30 days')`, [people[0]]);

  // Each step alone: which foreign key refuses it on the filled database?
  const f0 = "(SELECT id FROM friendships WHERE account_a = $1 OR account_b = $1)";
  const c0 = "(SELECT id FROM calls WHERE caller = $1 OR callee = $1)";
  const steps: [string, string][] = [
    ["messages", `DELETE FROM messages WHERE friendship_id IN ${f0}`],
    ["room_cleanup", `DELETE FROM room_cleanup WHERE call_id IN ${c0}`],
    ["room_provisioning", `DELETE FROM room_provisioning WHERE call_id IN ${c0}`],
    ["call_participants", `DELETE FROM call_participants WHERE call_id IN ${c0}`],
    ["calls", "DELETE FROM calls WHERE caller = $1 OR callee = $1"],
    ["call_attendance", "DELETE FROM call_attendance WHERE account_id = $1"],
    ["talk_requests", "DELETE FROM talk_requests WHERE requester = $1 OR recipient = $1"],
    ["consent_ops", `DELETE FROM consent_ops WHERE friendship_id IN ${f0}`],
    ["consent_writers", `DELETE FROM consent_writers WHERE friendship_id IN ${f0}`],
    ["consent_owners", `DELETE FROM consent_owners WHERE friendship_id IN ${f0}`],
    ["consents", `DELETE FROM consents WHERE friendship_id IN ${f0}`],
    ["pair_notice", `DELETE FROM pair_notice WHERE friendship_id IN ${f0}`],
    ["friendships", "DELETE FROM friendships WHERE account_a = $1 OR account_b = $1"],
    ["friend_requests", "DELETE FROM friend_requests WHERE sender = $1 OR recipient = $1"],
    ["sessions", "DELETE FROM sessions WHERE account_id = $1"],
    ["invitations", "DELETE FROM invitations WHERE after_account_id = $1"],
  ];
  const db = await pool.connect();
  try {
    const attempt = async (sql: string) => {
      await db.query("SAVEPOINT s");
      try { const r = await db.query(sql, [people[0]]); await db.query("RELEASE SAVEPOINT s"); return `${r.rowCount} rows`; }
      catch (error) { await db.query("ROLLBACK TO SAVEPOINT s"); return `REFUSED by ${(error as { constraint?: string }).constraint}`; }
    };
    await db.query("BEGIN");
    for (const [name, sql] of steps) { await db.query("SAVEPOINT one"); console.log(`first: ${name}: ${await attempt(sql)}`); await db.query("ROLLBACK TO SAVEPOINT one"); }
    // Leaving out one earlier step at a time, everything else in the builder's order: who is refused?
    for (const [left] of steps) {
      await db.query("SAVEPOINT all_steps");
      const refused: string[] = [];
      for (const [name, sql] of steps) if (name !== left) { const r = await attempt(sql); if (r.startsWith("REF")) refused.push(`${name} ${r}`); }
      console.log(`without ${left}: ${refused.join("; ") || "nothing refused"}`);
      await db.query("ROLLBACK TO SAVEPOINT all_steps");
    }
    for (const [name, sql] of steps) console.log(`in order: ${name}: ${await attempt(sql)}`);
    // What still names the person when every table marked "goes" is at zero for them.
    const left: Record<string, number> = {};
    const { rows: tables } = await db.query("SELECT relname FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r'");
    for (const { relname } of tables) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${relname} t WHERE to_jsonb(t)::text LIKE '%' || $1 || '%'`, [people[0]]);
      if (rows[0].n) left[`${relname} (${eraseMap[relname]!.disposition})`] = rows[0].n;
    }
    say("rows that still name the person", left);
    await db.query("COMMIT");
  } finally { db.release(); }

  // 4. Samples: the other pairs go too, then ANALYZE runs on the empty tables.
  await q("DELETE FROM messages"); await q("DELETE FROM call_participants"); await q("DELETE FROM calls");
  await q("DELETE FROM consent_ops"); await q("DELETE FROM consent_writers"); await q("DELETE FROM consent_owners"); await q("DELETE FROM consents"); await q("DELETE FROM pair_notice");
  await q("DELETE FROM friendships"); await q("DELETE FROM friend_requests");
  await q("ANALYZE");
  const stats = await q(`SELECT tablename, attname, coalesce(histogram_bounds::text, most_common_vals::text) AS sample, correlation FROM pg_stats
    WHERE schemaname = current_schema() AND tablename IN ('messages','friendships','calls','friend_requests','active_call_pair','calls_one_live_per_person')
    AND coalesce(histogram_bounds::text, most_common_vals::text) IS NOT NULL ORDER BY 1,2`);
  say("samples of rows that are gone, after ANALYZE of the empty tables", "");
  for (const row of stats) console.log(`${row.tablename}.${row.attname}: ${row.sample.slice(0, 190)} corr ${row.correlation}`);
  say("samples of texts, names, hashes", await q(`SELECT tablename, attname FROM pg_stats WHERE schemaname=current_schema() AND attname IN ('text','bio','handle','lower','install_hash','token_hash','code_hash','evidence_text','note','accept_session_digest','sign_in_hash') AND coalesce(histogram_bounds::text, most_common_vals::text) IS NOT NULL`));

  // 5. Does an extended statistic keep message text although the column's own statistics are off?
  await q(`INSERT INTO friendships (id, account_a, account_b, since) VALUES ('f9',$1,$2,now())`, [people[0], people[1]]);
  await q(`INSERT INTO messages SELECT 'm'||g, 'f9', $1, 'secret '||(g%3), now() FROM generate_series(1,300) g`, [people[0]]);
  await q("CREATE STATISTICS words (mcv) ON (lower(text)), sender FROM messages");
  await q("ANALYZE messages");
  say("extended statistics on lower(text)", await q("SELECT most_common_vals::text FROM pg_stats_ext WHERE statistics_name='words' AND schemaname=current_schema()"));
} finally {
  await suite.close();
}
