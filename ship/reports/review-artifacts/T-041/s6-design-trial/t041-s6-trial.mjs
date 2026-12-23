// Trial for the T-041 S6 design. Own schema on the project's local Postgres, dropped by its full name at the end.
// Usage: node t041-s6-trial.mjs <directory with the migrations>
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";

const require = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/package.json");
const { Pool } = require("pg");
const directory = process.argv[2];
const url = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian"; // pragma: allowlist secret
const schema = `t041_s6_design_${randomBytes(6).toString("hex")}`;
const owner = new Pool({ connectionString: url, max: 1 });
const pool = new Pool({ connectionString: url, max: 12, options: `-c search_path=${schema}` });
const id = (prefix) => `${prefix}_${randomBytes(18).toString("base64url")}`;
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(ok ? "ok  " : "FAIL", name, detail); };

async function tx(work) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL statement_timeout = 12000");
    const out = await work(db);
    await db.query(out?.rollback ? "ROLLBACK" : "COMMIT");
    return out;
  } catch (error) {
    await db.query("ROLLBACK");
    return { error: error.code ?? error.message, constraint: error.constraint };
  } finally { db.release(); }
}
async function keys(db, ids, exclusive) {
  const { rows } = await db.query("SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [ids]);
  const seqs = rows.map((row) => row.lock_seq);
  for (const seq of seqs) await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [seq]);
  await db.query(exclusive ? "SELECT pg_advisory_xact_lock($1, $2)" : "SELECT pg_advisory_xact_lock_shared($1, $2)", seqs);
}
const account = async () => {
  const name = id("acct");
  await pool.query(`INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
    VALUES ($1, $2, $3, '1.0.0', '2026-12-01', true)`, [name, randomUUID(), `h${randomBytes(6).toString("hex")}`]);
  return name;
};
const create = (from, to, ttl = 60, key = randomUUID()) => tx(async (db) => {
  await keys(db, [from, to], true);
  await db.query(`WITH due AS (SELECT id FROM talk_requests WHERE status = 'pending' AND expires_at <= clock_timestamp()
      AND (requester = $1 OR (requester = $2 AND recipient = $1)) ORDER BY id FOR UPDATE SKIP LOCKED)
    UPDATE talk_requests r SET status = 'expired', closed_at = GREATEST(clock_timestamp(), created_at) FROM due WHERE r.id = due.id`, [from, to]);
  const { rows } = await db.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
    INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
    SELECT $1, 'practice', $2, $3, 'en', 'practice_short', $4, now, now + $5 * interval '1 millisecond' FROM t
    ON CONFLICT DO NOTHING RETURNING id`, [id("treq"), from, to, key, ttl * 1000]);
  return rows[0] ? { id: rows[0].id } : { rollback: true, conflict: true };
});
const accept = (request, hold = 0) => tx(async (db) => {
  const first = (await db.query("SELECT requester, recipient FROM talk_requests WHERE id = $1", [request])).rows[0];
  await keys(db, [first.requester, first.recipient], false);
  const row = (await db.query("SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [request])).rows[0];
  if (row.status !== "pending") return { rollback: true, closed: row.status };
  const taken = (await db.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
    UPDATE talk_requests r SET status = 'accepted', closed_at = t.now FROM t
    WHERE r.id = $1 AND r.status = 'pending' AND r.expires_at > t.now RETURNING t.now`, [request])).rows[0];
  if (!taken) return { rollback: true, closed: "expired" };
  const { rows } = await db.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at,
      planned_end_at, accept_session_digest)
    VALUES ($1, 'practice', $2, $3, $4, 'accepted', $5, $5, $5::timestamptz + interval '30 minutes', repeat('a', 64))
    ON CONFLICT DO NOTHING RETURNING id`, [id("call"), request, first.requester, first.recipient, taken.now]);
  if (!rows[0]) return { rollback: true, busy: true };
  if (hold) await db.query("SELECT pg_sleep($1)", [hold]);
  return { call: rows[0].id };
});
const block = (a, b) => tx(async (db) => {
  await keys(db, [a, b], true);
  await db.query("INSERT INTO blocks VALUES ($1, $2) ON CONFLICT DO NOTHING", [a, b]);
  await db.query(`UPDATE talk_requests SET status = 'withdrawn_block', closed_at = GREATEST(clock_timestamp(), created_at)
    WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))`, [a, b]);
  await db.query(`WITH live AS (SELECT id FROM calls WHERE state IN ('ringing','accepted')
      AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE SKIP LOCKED)
    UPDATE calls c SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'blocked' FROM live WHERE c.id = live.id`, [a, b]);
  return {};
});
const end = (person) => tx(async (db) => {
  const call = (await db.query("SELECT id, caller, callee FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee)", [person])).rows[0];
  if (!call) return {};
  await keys(db, [call.caller, call.callee], false);
  await db.query(`UPDATE calls SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'hangup'
    WHERE id = $1 AND state = 'accepted'`, [call.id]);
  return {};
});
const closing = (person) => tx(async (db) => {
  await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [person]);
  await db.query(`WITH open AS (SELECT id FROM talk_requests WHERE status = 'pending' AND (requester = $1 OR recipient = $1) ORDER BY id FOR UPDATE)
    UPDATE talk_requests r SET status = 'withdrawn_block', closed_at = GREATEST(clock_timestamp(), created_at) FROM open WHERE r.id = open.id`, [person]);
  await db.query(`WITH live AS (SELECT id FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee) FOR UPDATE SKIP LOCKED)
    UPDATE calls c SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'hangup' FROM live WHERE c.id = live.id`, [person]);
  return {};
});
const SWEEP = `WITH due AS (
    SELECT r.id, r.expires_at <= clock_timestamp() AS over FROM talk_requests r WHERE r.status = 'pending' AND (
      r.expires_at <= clock_timestamp() OR EXISTS (SELECT 1 FROM calls c WHERE c.state = 'accepted'
        AND c.accepted_at > r.created_at AND (c.caller IN (r.requester, r.recipient) OR c.callee IN (r.requester, r.recipient))))
    ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)
  UPDATE talk_requests r SET status = CASE WHEN due.over THEN 'expired' ELSE 'withdrawn_call' END,
    closed_at = GREATEST(clock_timestamp(), r.created_at) FROM due WHERE r.id = due.id RETURNING r.id, r.status`;
const sweep = () => tx(async (db) => ({ rows: (await db.query(SWEEP)).rows }));
const status = async (request) => (await pool.query("SELECT status FROM talk_requests WHERE id = $1", [request])).rows[0].status;
const live = async (people) => (await pool.query(
  "SELECT count(*)::int AS n FROM calls WHERE state IN ('ringing','accepted') AND (caller = ANY($1) OR callee = ANY($1))", [people])).rows[0].n;

try {
  await owner.query(`CREATE SCHEMA ${schema}`);
  for (const file of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
    await pool.query("BEGIN");
    await pool.query(await readFile(path.join(directory, file), "utf8"));
    await pool.query("COMMIT");
  }
  // What 031 would add (without the new word of the closing).
  await pool.query(`ALTER TABLE talk_requests ADD COLUMN held boolean NOT NULL DEFAULT false;
    CREATE UNIQUE INDEX pending_talk_request_requester ON talk_requests (requester) WHERE status = 'pending'`);

  const [a, b, c, d] = await Promise.all([account(), account(), account(), account()]);
  const both = await Promise.all([create(a, b), create(b, a)]);
  check("two people ask each other at once: one row, one conflict", both.filter((r) => r.id).length === 1 && both.filter((r) => r.conflict).length === 1, JSON.stringify(both.map(Object.keys)));
  const open = both.find((r) => r.id).id;
  const asker = (await pool.query("SELECT requester FROM talk_requests WHERE id = $1", [open])).rows[0].requester;
  check("a second open request of the same asker: conflict", (await create(asker, c)).conflict === true);
  const change = await tx((db) => db.query("UPDATE talk_requests SET held = true WHERE id = $1", [open]));
  check("the guard of 026 refuses a change of held", change.error === "23514", JSON.stringify(change));
  const twice = await Promise.all([accept(open), accept(open)]);
  check("two accepts: one call", twice.filter((r) => r.call).length === 1 && twice.filter((r) => r.closed === "accepted").length === 1, JSON.stringify(twice.map(Object.keys)));
  const late = await create(c, d);
  const other = await create(d, a);
  check("the asker's open request does not stop d from asking a", Boolean(other.id));
  check("accept while the recipient a is in a call: busy, request stays pending", (await accept(other.id)).busy === true && await status(other.id) === "pending");
  check("sweep leaves a request alone whose person was in a call before it", !(await sweep()).rows.some((r) => r.id === other.id));
  await end(a);
  const again = await accept(other.id);
  check("after the end the same request can be accepted", Boolean(again.call));
  check("sweep withdraws c's request to d, who has entered a call", (await sweep()).rows.some((r) => r.id === late.id && r.status === "withdrawn_call"));
  await end(a);
  const short = await create(a, b, 0.05);
  await new Promise((done) => setTimeout(done, 80));
  check("accept after the time: expired, no call", (await accept(short.id)).closed === "expired" && await live([a, b]) === 0);
  check("a run-out request that nobody has tidied does not block the asker", Boolean((await create(a, c)).id) && await status(short.id) === "expired");

  // Accept at the last moment: never a failed check, never a call for a request that is over.
  let edge = 0, wrong = 0;
  const EDGE = 600;
  const last = async (round) => {
    const [p, q] = await Promise.all([account(), account()]);
    const request = await create(p, q, 0.002 + (round % 40) * 0.0005);
    const out = await accept(request.id);
    if (out.error) wrong++; else if (out.call) edge++;
  };
  for (let round = 0; round < EDGE; round += 4) await Promise.all([0, 1, 2, 3].map((n) => last(round + n)));
  check(`${EDGE} accepts around the run-out: no error, and both outcomes reached`, wrong === 0 && edge > 20 && edge < EDGE - 20,
    `accepted ${edge}, run out ${EDGE - edge - wrong}, errors ${wrong}`);

  // A request its recipient never sees must not collide with that person's own request.
  const hold = (request) => tx(async (db) => {
    await db.query("ALTER TABLE talk_requests DISABLE TRIGGER talk_requests_guard");
    await db.query("UPDATE talk_requests SET held = true WHERE id = $1", [request]);
    await db.query("ALTER TABLE talk_requests ENABLE TRIGGER talk_requests_guard");
    return {};
  });
  const [m, n] = await Promise.all([account(), account()]);
  await hold((await create(m, n)).id);
  check("with 026's pair index a held request makes the other person's own request collide", (await create(n, m)).conflict === true);
  await pool.query(`DROP INDEX pending_talk_request_pair;
    CREATE UNIQUE INDEX pending_talk_request_pair ON talk_requests (least(requester, recipient), greatest(requester, recipient))
      WHERE status = 'pending' AND NOT held`);
  const back = await create(n, m);
  check("with NOT held in the index it does not, and can be accepted", Boolean(back.id) && Boolean((await accept(back.id)).call));
  const [u, v] = await Promise.all([account(), account()]);
  const visible = await Promise.all([create(u, v), create(v, u)]);
  check("two visible ones still collide", visible.filter((r) => r.id).length === 1 && visible.filter((r) => r.conflict).length === 1);

  // Mixed rounds: ring of accepts, blocks, closing, sweep, ends, new requests.
  const errors = new Map();
  let calls = 0, double = 0;
  const rounds = 150;
  for (let round = 0; round < rounds; round++) {
    const people = await Promise.all(Array.from({ length: 5 }, account));
    const [p, q, r, s, t] = people;
    const made = await Promise.all([create(p, q), create(q, r), create(r, p), create(s, p), create(t, q)]);
    const jobs = [
      ...made.filter((m) => m.id).flatMap((m) => [() => accept(m.id, 0.002), () => accept(m.id)]),
      () => block(p, q), () => block(r, p), () => closing(s), sweep, sweep, () => end(p), () => end(q),
      () => create(p, t), () => create(q, s),
    ].sort(() => Math.random() - 0.5);
    for (const out of await Promise.all(jobs.map((job) => job()))) {
      if (out.error) errors.set(out.error, (errors.get(out.error) ?? 0) + 1);
      if (out.call) calls++;
    }
    const seen = await pool.query(`SELECT 1 FROM calls x JOIN calls y ON x.id < y.id AND x.state = 'accepted' AND y.state = 'accepted'
      AND ARRAY[x.caller, x.callee] && ARRAY[y.caller, y.callee]`);
    double += seen.rowCount;
    const loose = await pool.query("SELECT 1 FROM talk_requests r WHERE status = 'accepted' AND NOT EXISTS (SELECT 1 FROM calls WHERE talk_request_id = r.id)");
    double += loose.rowCount;
  }
  check(`${rounds} mixed rounds: no error, no deadlock, nobody in two calls, no accepted request without a call`,
    errors.size === 0 && double === 0, `calls made ${calls}, errors ${JSON.stringify([...errors])}`);

  // The detector itself: a deliberate circle must show up as 40P01.
  const [x, y] = [await create(a, d), await create(b, d)];
  const one = [x.id, y.id].filter(Boolean);
  const rows = one.length === 2 ? one : (await pool.query("SELECT id FROM talk_requests LIMIT 2")).rows.map((row) => row.id);
  const circle = (first, second) => tx(async (db) => {
    await db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [first]);
    await db.query("SELECT pg_sleep(0.2)");
    await db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [second]);
    return {};
  });
  const circled = await Promise.all([circle(rows[0], rows[1]), circle(rows[1], rows[0])]);
  check("a deliberate circle is reported", circled.some((r) => r.error === "40P01"));
} catch (error) {
  check("the trial ran to its end", false, String(error));
} finally {
  await pool.end();
  await owner.query(`DROP SCHEMA ${schema} CASCADE`);
  const left = await owner.query("SELECT 1 FROM pg_namespace WHERE nspname = $1", [schema]);
  console.log("schema dropped:", left.rowCount === 0, "| passed", results.filter(Boolean).length, "of", results.length);
  await owner.end();
}
