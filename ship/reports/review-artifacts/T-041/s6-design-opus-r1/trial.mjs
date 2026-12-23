// Independent trial for the T-041 S6 design. Own schema on the local Postgres, dropped by its full name.
// Usage: node trial.mjs <scratch directory>
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";

const require = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/package.json");
const { Pool } = require("pg");
const root = process.argv[2];
const back = "projects/yaarian/services/backend/migrations";
const url = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian"; // pragma: allowlist secret
const schema = `t041_s6_opus_r1_${randomBytes(6).toString("hex")}`;
const owner = new Pool({ connectionString: url, max: 1 });
const pool = new Pool({ connectionString: url, max: 8, options: `-c search_path=${schema} -c jit=off` });
const id = (prefix) => `${prefix}_${randomBytes(18).toString("base64url")}`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const say = (name, detail) => console.log(name, "|", typeof detail === "string" ? detail : JSON.stringify(detail));

async function tx(work) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL statement_timeout = 12000");
    const out = await work(db);
    await db.query(out?.rollback ? "ROLLBACK" : "COMMIT");
    return out ?? {};
  } catch (error) {
    await db.query("ROLLBACK");
    return { error: error.code ?? error.message, text: error.message };
  } finally { db.release(); }
}
const q = async (sql, args = []) => (await pool.query(sql, args)).rows;
async function keys(db, ids, exclusive) {
  const { rows } = await db.query("SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [ids]);
  const seqs = rows.map((row) => row.lock_seq);
  for (const seq of seqs) await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [seq]);
  if (seqs.length === 2) await db.query(exclusive ? "SELECT pg_advisory_xact_lock($1, $2)" : "SELECT pg_advisory_xact_lock_shared($1, $2)", seqs);
  return seqs;
}
const account = async () => {
  const name = id("acct");
  await pool.query(`INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, email_confirmed_at, profile_set)
    VALUES ($1, $2, $3, '1.0.0', '2026-12-01', true, now(), true)`, [name, randomBytes(32).toString("hex"), `h${randomBytes(6).toString("hex")}`]);
  await pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [randomBytes(32).toString("hex"), name]);
  return name;
};
const befriend = async (a, b) => {
  const [x, y] = a < b ? [a, b] : [b, a];
  const name = id("fshp");
  await pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,now())", [name, x, y]);
  return name;
};
const BUSY = (who) => `EXISTS (SELECT 1 FROM calls lc WHERE lc.state IN ('ringing','accepted') AND ${who} IN (lc.caller, lc.callee))`;

// Section 8, steps 2 to 5.
const create = (from, to, { ttl = 60_000, onFacts } = {}) => tx(async (db) => {
  await keys(db, [from, to], true);
  await db.query(`WITH due AS (SELECT id FROM talk_requests WHERE status = 'pending' AND expires_at <= clock_timestamp()
      AND (requester = $1 OR (requester = $2 AND recipient = $1)) ORDER BY id FOR UPDATE SKIP LOCKED)
    UPDATE talk_requests r SET status = 'expired', closed_at = GREATEST(clock_timestamp(), created_at) FROM due WHERE r.id = due.id`, [from, to]);
  const facts = (await db.query(`SELECT clock_timestamp() AS now, ${BUSY("$1")} AS mine, ${BUSY("$2")} AS theirs,
      EXISTS (SELECT 1 FROM talk_requests WHERE requester = $1 AND status = 'pending' AND expires_at > clock_timestamp()) AS open,
      (SELECT bool_and(status = 'active') FROM accounts WHERE id IN ($1, $2)) AS active`, [from, to])).rows[0];
  await onFacts?.();
  if (facts.mine || facts.open) return { rollback: true, refused: "conflict" };
  if (!facts.active) return { rollback: true, refused: "not_available" };
  const { rows } = await db.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at, held)
    VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5, $5::timestamptz + $6 * interval '1 millisecond', $7)
    ON CONFLICT DO NOTHING RETURNING id, held`, [id("treq"), from, to, randomUUID(), facts.now, ttl, facts.theirs]);
  return rows[0] ?? { rollback: true, refused: "conflict" };
});
const FACTS = `SELECT (SELECT bool_and(status = 'active') FROM accounts WHERE id IN ($1, $2)) AS active,
  EXISTS (SELECT 1 FROM blocks WHERE (blocker = $1 AND target = $2) OR (blocker = $2 AND target = $1)) AS blocked,
  EXISTS (SELECT 1 FROM calls c WHERE c.state IN ('ringing','accepted') AND ($1 IN (c.caller, c.callee) OR $2 IN (c.caller, c.callee))
    AND c.talk_request_id IS DISTINCT FROM $3) AS busy`;
// Section 9, steps 1 to 5. `last`: my proposal, the facts once more after the INSERT.
const accept = (request, { onFacts, beforeCommit, last = false } = {}) => tx(async (db) => {
  const first = (await db.query("SELECT requester, recipient FROM talk_requests WHERE id = $1", [request])).rows[0];
  const pair = [first.requester, first.recipient];
  await keys(db, pair, false);
  const row = (await db.query("SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [request])).rows[0];
  if (row.status !== "pending") return { rollback: true, closed: row.status };
  const refused = async () => {
    const facts = (await db.query(FACTS, [...pair, request])).rows[0];
    return !facts.active || facts.blocked || facts.busy;
  };
  if (await refused()) return { rollback: true, refused: "facts" };
  await onFacts?.();
  const taken = (await db.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
    UPDATE talk_requests r SET status = 'accepted', closed_at = t.now FROM t
    WHERE r.id = $1 AND r.status = 'pending' AND r.expires_at > t.now RETURNING t.now`, [request])).rows[0];
  if (!taken) return { rollback: true, closed: "expired" };
  const { rows } = await db.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at,
      planned_end_at, accept_session_digest)
    VALUES ($1, 'practice', $2, $3, $4, 'accepted', $5, $5, $5::timestamptz + interval '30 minutes', repeat('a', 64))
    ON CONFLICT DO NOTHING RETURNING id`, [id("call"), request, ...pair, taken.now]);
  if (!rows[0]) return { rollback: true, busy: true };
  if (last && await refused()) return { rollback: true, refused: "facts after the insert" };
  await beforeCommit?.();
  return { call: rows[0].id };
});
const ring = (a, b, friendship, hold) => tx(async (db) => {
  const seqs = await keys(db, [a, b], false);
  await db.query("SELECT pg_advisory_xact_lock($1::int, -$2::int)", seqs);
  await db.query(`SELECT * FROM calls WHERE state IN ('ringing','accepted') AND kind = 'friend'
    AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) ORDER BY id FOR UPDATE`, [a, b]);
  const { rows } = await db.query(`INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
    VALUES ($1,$2,$3,$4,clock_timestamp(),clock_timestamp() + interval '15 milliseconds') ON CONFLICT DO NOTHING RETURNING id`, [id("call"), friendship, a, b]);
  if (hold) return hold();
  return rows[0] ? { ring: rows[0].id } : { rollback: true };
});
const cleanupRow = (db, call) => db.query(`INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, NULL)
  ON CONFLICT (call_id) DO UPDATE SET retry_at = clock_timestamp(), stale_sid = EXCLUDED.stale_sid`, [call]);
async function finish(db, call, cause) {
  await db.query(call.kind === "friend" ? "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = $2"
    : `UPDATE calls SET state = 'ended', ended_at = GREATEST(clock_timestamp(), created_at, accepted_at), end_kind = '${cause}' WHERE id = $1 AND state = $2`, [call.id, call.state]);
  await cleanupRow(db, call.id);
}
const liveOf = async (person) => (await q("SELECT * FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee)", [person]))[0];
async function lockCall(db, call) {
  await keys(db, [call.caller, call.callee], false);
  return (await db.query("SELECT * FROM calls WHERE id = $1 AND state IN ('ringing','accepted') FOR UPDATE", [call.id])).rows[0];
}
const hangup = async (person) => {
  const call = await liveOf(person);
  return call ? tx(async (db) => { const row = await lockCall(db, call); if (row) await finish(db, row, "hangup"); }) : {};
};
const answer = async (person) => {
  const call = await liveOf(person);
  return call ? tx(async (db) => {
    const row = await lockCall(db, call);
    if (row?.state === "ringing") await db.query(`UPDATE calls SET state = 'accepted', accepted_at = clock_timestamp(), accept_session_digest = repeat('b', 64)
      WHERE id = $1 AND state = 'ringing' AND ring_expires_at > clock_timestamp()`, [row.id]);
  }) : {};
};
// prepareRoom with a slow probe, then the room is ready; cleanRoom holding the row during a request.
const prepare = async (person) => {
  const call = await liveOf(person);
  return call ? tx(async (db) => {
    const row = await lockCall(db, call);
    if (row?.state !== "accepted") return;
    await db.query("UPDATE calls SET room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1", [row.id]);
    await sleep(15);
    await db.query("UPDATE calls SET room_ready_at = clock_timestamp(), room_provisioned_once = true WHERE id = $1", [row.id]);
  }) : {};
};
const cleanRooms = async () => {
  const rows = await q("SELECT call_id FROM room_cleanup WHERE retry_at <= clock_timestamp() ORDER BY retry_at LIMIT 3");
  for (const { call_id } of rows) {
    const out = await tx(async (db) => {
      await db.query("SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE", [call_id]);
      await db.query("SELECT 1 FROM room_cleanup WHERE call_id = $1 FOR UPDATE", [call_id]);
      await sleep(5);
      await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [call_id]);
    });
    if (out.error) return out;
  }
  return {};
};
const ringSweep = () => tx(async (db) => {
  const { rows } = await db.query(`UPDATE calls SET state = 'expired' WHERE id IN (SELECT id FROM calls WHERE kind = 'friend' AND state = 'ringing'
    AND ring_expires_at <= clock_timestamp() ORDER BY ring_expires_at LIMIT 25 FOR UPDATE SKIP LOCKED) RETURNING id`);
  for (const row of rows) await cleanupRow(db, row.id);
});
const mustEnd = async () => {
  const rows = await q(`SELECT c.* FROM calls c WHERE c.state IN ('ringing','accepted') AND (
    EXISTS (SELECT 1 FROM blocks WHERE (blocker = c.caller AND target = c.callee) OR (blocker = c.callee AND target = c.caller))
    OR EXISTS (SELECT 1 FROM accounts WHERE id IN (c.caller, c.callee) AND status <> 'active')) LIMIT 5`);
  for (const call of rows) {
    const out = await tx(async (db) => {
      await db.query("SET LOCAL lock_timeout = 250");
      const row = await lockCall(db, call);
      if (row) await finish(db, row, "staff");
    });
    if (out.error && out.error !== "55P03") return out;
  }
  return {};
};
const block = (a, b) => tx(async (db) => {
  await keys(db, [a, b], true);
  await db.query("INSERT INTO blocks VALUES ($1, $2) ON CONFLICT DO NOTHING", [a, b]);
  await db.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL", a < b ? [a, b] : [b, a]);
  await db.query(`UPDATE talk_requests SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_block' END, closed_at = GREATEST(clock_timestamp(), created_at)
    WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))`, [a, b]);
  const { rows } = await db.query(`SELECT * FROM calls WHERE state IN ('ringing','accepted')
    AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE`, [a, b]);
  for (const call of rows) await finish(db, call, "blocked");
});
// The order of auth/replace.ts at d1b13879, then endTalkRequestsOf, then the live call (S5c3).
const closing = (person) => tx(async (db) => {
  await db.query("SELECT pg_advisory_xact_lock(0, 0)");
  await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [person]);
  await db.query("DELETE FROM sessions WHERE account_id = $1", [person]);
  const old = (await db.query(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
    line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = $1 AND status = 'active' RETURNING line_id, handle`, [person])).rows[0];
  if (!old) return { rollback: true };
  await db.query("UPDATE accounts SET handle = 'closed.' || id WHERE line_id = $1 AND status = 'closed' AND lower(handle) = lower($2)", [old.line_id, old.handle]);
  const next = id("acct");
  await db.query(`INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, line_id)
    VALUES ($1, $2, $3, '1.0.0', '2026-12-01', true, $4) ON CONFLICT DO NOTHING`, [next, randomBytes(32).toString("hex"), old.handle, old.line_id]);
  await db.query(`INSERT INTO blocks (blocker, target) SELECT blocker, $2::text FROM blocks WHERE target = $1
    UNION SELECT $2::text, target FROM blocks WHERE blocker = $1`, [person, next]);
  await db.query(`WITH open AS (SELECT id FROM talk_requests WHERE status = 'pending' AND (requester = $1 OR recipient = $1) ORDER BY id FOR UPDATE)
    UPDATE talk_requests r SET status = CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_closed' END,
      closed_at = GREATEST(clock_timestamp(), created_at) FROM open WHERE r.id = open.id`, [person]);
  const { rows } = await db.query("SELECT * FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee) FOR UPDATE SKIP LOCKED", [person]);
  for (const call of rows) await finish(db, call, "hangup");
});
const sweep = () => tx(async (db) => ({ rows: (await db.query(`WITH due AS (
    SELECT r.id, r.expires_at <= clock_timestamp() AS over FROM talk_requests r WHERE r.status = 'pending' AND (
      r.expires_at <= clock_timestamp() OR EXISTS (SELECT 1 FROM calls c WHERE c.state = 'accepted'
        AND c.accepted_at > r.created_at AND (c.caller IN (r.requester, r.recipient) OR c.callee IN (r.requester, r.recipient))))
    ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED)
  UPDATE talk_requests r SET status = CASE WHEN due.over THEN 'expired' ELSE 'withdrawn_call' END,
    closed_at = GREATEST(clock_timestamp(), r.created_at) FROM due WHERE r.id = due.id RETURNING r.id, r.status`)).rows }));
const answerWord = (person, request) => tx(async (db) => { // cancel and "not now"
  const row = (await db.query("SELECT requester, recipient FROM talk_requests WHERE id = $1", [request])).rows[0];
  await keys(db, [row.requester, row.recipient], false);
  await db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [request]);
  await db.query(`UPDATE talk_requests SET status = $2, closed_at = GREATEST(clock_timestamp(), created_at) WHERE id = $1 AND status = 'pending'`,
    [request, person === row.requester ? "cancelled" : "declined"]);
});
// What GET /v1/talk-requests/:id shows (section 2, row 2).
const read = async (request) => (await q(`SELECT CASE WHEN status = 'pending' AND expires_at <= clock_timestamp() THEN 'closed'
  WHEN status IN ('pending','accepted','cancelled') THEN status ELSE 'closed' END AS s FROM talk_requests WHERE id = $1`, [request]))[0].s;
const waiting = async (sql) => {
  for (let n = 0; n < 200; n++) {
    if ((await q("SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE $1 AND query NOT LIKE '%pg_stat_activity%'", [sql])).length) return true;
    await sleep(5);
  }
  return false;
};

try {
  await owner.query(`CREATE SCHEMA ${schema}`);
  const files = new Map();
  for (const tree of ["calls", "friends"]) {
    for (const file of await readdir(path.join(root, tree, back))) files.set(file, path.join(root, tree, back, file));
  }
  for (const file of [...files.keys()].sort()) {
    await tx(async (db) => { await db.query(await readFile(files.get(file), "utf8")); }).then((out) => { if (out.error) throw new Error(`${file}: ${out.text}`); });
  }
  const m031 = await tx(async (db) => { await db.query(`LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE;
    ALTER TABLE talk_requests ADD COLUMN held boolean NOT NULL DEFAULT false;
    ALTER TABLE talk_requests DROP CONSTRAINT talk_requests_status_check;
    ALTER TABLE talk_requests ADD CONSTRAINT talk_requests_status_check CHECK (status IN ('pending','accepted','cancelled','declined','expired',
      'withdrawn_call','withdrawn_block','withdrawn_staff','withdrawn_switch','withdrawn_closed'));
    DROP INDEX pending_talk_request_pair;
    CREATE UNIQUE INDEX pending_talk_request_pair ON talk_requests (least(requester, recipient), greatest(requester, recipient)) WHERE status = 'pending' AND NOT held;
    CREATE UNIQUE INDEX pending_talk_request_requester ON talk_requests (requester) WHERE status = 'pending';
    CREATE INDEX pending_talk_request_recipient ON talk_requests (recipient) WHERE status = 'pending';
    CREATE INDEX talk_requests_by_requester ON talk_requests (requester, created_at)`); });
  say("0 migrations 001 to 030 and 031 as designed", m031);
  const people = (n) => Promise.all(Array.from({ length: n }, account));

  // 1. A yes in the last moment: what does the asker read before it?
  let accepted = 0, turned = 0;
  for (let round = 0; round < 300; round++) {
    const [a, b] = await people(2);
    const request = await create(a, b, { ttl: 14 + (round % 10) });
    const seen = [];
    const yes = accept(request.id);
    let done = false;
    yes.finally(() => { done = true; });
    while (!done) seen.push(await read(request.id));
    if ((await yes).call) { accepted++; if (seen.includes("closed") && await read(request.id) === "accepted") turned++; }
  }
  say("1a natural race, 300 accepts near the end: calls made / asker read closed and then accepted", `${accepted} / ${turned}`);
  {
    const [a, b] = await people(2);
    const request = await create(a, b, { ttl: 80 });
    let during;
    const out = await accept(request.id, { beforeCommit: async () => { await sleep(90); during = await read(request.id); } });
    say("1b the accept commits just after expiresAt: read during it, after it", [during, await read(request.id), Boolean(out.call)]);
  }

  // 2. The facts of the accept are older than its last wait.
  for (const last of [false, true]) {
    const [a, b, f] = await people(3);
    const friendship = await befriend(b, f);
    const request = await create(a, b);
    let release, inserted;
    const held = new Promise((done) => { release = done; });
    const begun = new Promise((done) => { inserted = done; });
    let other;
    const yes = accept(request.id, { last, onFacts: async () => {
      other = ring(b, f, friendship, async () => { inserted(); await held; return { rollback: true }; });
      await begun;
    } });
    const waited = await waiting("INSERT INTO calls%practice%");
    await q("UPDATE accounts SET status = 'suspended' WHERE id = $1", [a]);
    release();
    const out = await yes;
    await other;
    say(`2 A suspended while step 5 waits (facts again after the INSERT: ${last})`, { waited, call: Boolean(out.call), refused: out.refused });
  }

  // 3. The INSERT of a new request waits behind the accept of A's last one: the facts are older than that wait.
  {
    const [a, b, c] = await people(3);
    const first = await create(a, c, { ttl: 150 });
    let go;
    const gate = new Promise((done) => { go = done; });
    const yes = accept(first.id, { beforeCommit: () => gate });
    await sleep(200); // the first request's time is over, its yes has not committed
    const next = create(a, b);
    const waited = await waiting("INSERT INTO talk_requests%");
    go();
    const [call, second] = [await yes, await next];
    await sleep(20);
    const swept = (await sweep()).rows;
    say("3 A is in a call AND has a new open request that B is shown", { waited, call: Boolean(call.call), second, sweepTouchesIt: swept.some((r) => r.id === second.id), readsNow: await read(second.id) });
  }

  // 4. A request made while B's yes to somebody else commits: is it ever withdrawn?
  {
    const [a, b, c] = await people(3);
    const first = await create(a, b);
    let go, reached;
    const gate = new Promise((done) => { go = done; });
    const at = new Promise((done) => { reached = done; });
    const yes = accept(first.id, { beforeCommit: () => { reached(); return gate; } });
    await at;
    const late = await create(c, b);
    go();
    await yes;
    const swept = (await sweep()).rows;
    say("4 C's request to B, made between the time stamp and the commit of B's yes", { held: late.held, sweepTouchesIt: swept.some((r) => r.id === late.id), readsNow: await read(late.id) });
  }

  // 5. Everything together.
  const errors = new Map();
  let calls = 0, rings = 0, wrong = 0;
  const rounds = 120;
  const begin = Date.now();
  for (let round = 0; round < rounds; round++) {
    const [p, r, s, t, u] = await people(5);
    const all = [p, r, s, t, u];
    const ship = new Map();
    for (const [x, y] of [[p, s], [r, t], [s, u], [t, p]]) ship.set([x, y].join(), await befriend(x, y));
    const made = await Promise.all([create(p, r), create(r, s), create(s, p), create(t, p, { ttl: 20 }), create(u, r)]);
    const open = made.filter((m) => m.id);
    const jobs = [
      ...open.flatMap((m) => [() => accept(m.id, { last: round % 2 === 0 }), () => accept(m.id)]),
      ...[...ship].map(([pair, name]) => () => ring(...pair.split(","), name)),
      () => block(p, r), () => block(s, p), () => closing(u), () => closing(t), sweep, sweep, ringSweep, ringSweep, mustEnd, mustEnd, cleanRooms, cleanRooms,
      ...all.flatMap((x) => [() => hangup(x), () => answer(x), () => prepare(x)]),
      () => create(p, t), () => create(r, u), () => create(t, s), () => answerWord(p, open[0].id), () => answerWord(open.length > 1 ? s : p, open.at(-1).id),
      async () => { await q("UPDATE accounts SET status = 'suspended' WHERE id = $1 AND status = 'active'", [s]); return {}; },
    ].sort(() => Math.random() - 0.5);
    for (const out of await Promise.all(jobs.map((job) => job()))) {
      if (out?.error) errors.set(`${out.error} ${out.text}`, (errors.get(`${out.error} ${out.text}`) ?? 0) + 1);
      if (out?.call) calls++;
      if (out?.ring) rings++;
    }
    wrong += (await q(`SELECT 1 FROM calls x JOIN calls y ON x.id < y.id AND x.state IN ('ringing','accepted') AND y.state IN ('ringing','accepted')
      AND ARRAY[x.caller, x.callee] && ARRAY[y.caller, y.callee]`)).length;
    wrong += (await q(`SELECT 1 FROM talk_requests r FULL JOIN (SELECT * FROM calls WHERE kind = 'practice') c ON c.talk_request_id = r.id
      WHERE (r.status = 'accepted') IS DISTINCT FROM (c.id IS NOT NULL)`)).length;
  }
  say(`5 ${rounds} mixed rounds`, { practiceCalls: calls, friendRings: rings, wrongStates: wrong, errors: [...errors], seconds: (Date.now() - begin) / 1000 });
  const [x, y] = [await people(2), await people(2)];
  const two = [await create(...x), await create(...y)];
  const circle = (one, other) => tx(async (db) => {
    await db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [one]);
    await sleep(100);
    await db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [other]);
  });
  say("6 a deliberate circle is reported", (await Promise.all([circle(two[0].id, two[1].id), circle(two[1].id, two[0].id)])).map((o) => o.error ?? "ok"));
} catch (error) {
  say("STOPPED", String(error.stack));
} finally {
  await pool.end();
  await owner.query(`DROP SCHEMA ${schema} CASCADE`);
  say("schema dropped", String((await owner.query("SELECT 1 FROM pg_namespace WHERE nspname = $1", [schema])).rowCount === 0));
  await owner.end();
}
