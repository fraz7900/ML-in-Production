// T-041 S2 (tasks/T-041.md): the tables for practice calls. Migration 026 only: no route and no server code.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "026_talk_requests.sql";
const T0 = "2026-12-02T00:00:00Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();
const DIGEST = "a".repeat(64);
type Row = Record<string, unknown>;

const insert = (db: Pick<Pool, "query">, table: string, row: Row) => db.query(
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(", ")})`,
  Object.values(row));
const refused = (query: Promise<unknown>, constraint: string) => expect(query).rejects.toMatchObject({ constraint });
const id = (prefix: string) => `${prefix}_${randomUUID().replaceAll("-", "")}`;

async function account(db: Pool): Promise<string> {
  const acct = id("acct");
  await insert(db, "accounts", { id: acct, handle: acct.slice(0, 24), terms_version: "2026-12-16", declared_adult: true });
  return acct;
}
async function friendship(db: Pool, a: string, b: string): Promise<string> {
  const fshp = id("fshp");
  const [account_a, account_b] = [a, b].sort();
  await insert(db, "friendships", { id: fshp, account_a, account_b, since: T0 });
  return fshp;
}
const friendCall = (friendship_id: string, caller: string, callee: string, over: Row = {}): Row => (
  { id: id("call"), friendship_id, caller, callee, created_at: T0, ring_expires_at: at(1), ...over });
const request = (requester: string, recipient: string, over: Row = {}): Row => ({ id: id("treq"), kind: "practice", requester,
  recipient, language: "en", prompt_id: "practice_together", idempotency_key: randomUUID(), created_at: T0, expires_at: at(1), ...over });
const closed = (status: string): Row => ({ status, closed_at: at(0.5) });
const practiceCall = (req: Row, over: Row = {}): Row => ({ id: id("call"), kind: "practice", talk_request_id: req.id,
  caller: req.requester, callee: req.recipient, state: "accepted", created_at: T0, accepted_at: T0, planned_end_at: at(30),
  ...((over.state ?? "accepted") === "accepted" ? { accept_session_digest: DIGEST } : {}), ...over });

// An own schema that stops at 025, with three accounts and one friendship, as a running server would have it.
async function before026() {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
  const close = async () => {
    await pool.end();
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await owner.end();
    await db.close();
  };
  await owner.query(`CREATE SCHEMA ${schema}`);
  await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory)).sort();
  expect(files, "the migration must exist").toContain(MIGRATION);
  for (const file of files.filter((name) => name < MIGRATION)) {
    await pool.query(await readFile(new URL(file, directory), "utf8"));
    await insert(pool, "schema_migrations", { filename: file });
  }
  const [a, b, c] = [await account(pool), await account(pool), await account(pool)];
  const ab = await friendship(pool, a, b);
  // Polls pg_locks (no sleeps) until a backend waits for `mode` on a table of this schema.
  const waits = (table: string, mode: string) => expect.poll(async () => (await owner.query<{ mode: string }>(
    `SELECT l.mode FROM pg_locks l JOIN pg_class t ON t.oid = l.relation
     WHERE NOT l.granted AND t.relnamespace = $1::regnamespace AND t.relname = $2`, [schema, table])).rows,
  { timeout: 15_000, interval: 20 }).toContainEqual({ mode });
  return { pool, a, b, c, ab, waits, close };
}
const outcome = (work: Promise<unknown>) => work.then(() => "ok", (error: { code?: string; message: string }) => error.code ?? error.message);

describe.skipIf(skipDbTests)("026 on a database that already has calls", () => {
  it("keeps friend calls in every state, and a second run changes nothing", async () => {
    const s = await before026();
    try {
      for (const state of ["ringing", "accepted", "declined", "cancelled", "ended", "expired"]) {
        const [x, y] = [await account(s.pool), await account(s.pool)];
        await insert(s.pool, "calls", friendCall(await friendship(s.pool, x, y), x, y, { state,
          ...(state === "accepted" ? { accepted_at: at(0.5), accept_session_digest: DIGEST } : {}) }));
      }
      const calls = async () => (await s.pool.query<Row>("SELECT * FROM calls ORDER BY id")).rows;
      const old = await calls();
      await migrate(s.pool);
      const upgraded = old.map((row) => ({ ...row, kind: "friend", talk_request_id: null, talk_request_expected_status: null,
        planned_end_at: null, ended_at: null, end_kind: null }));
      expect(await calls()).toEqual(upgraded);
      await migrate(s.pool);
      expect(await calls()).toEqual(upgraded);
      expect((await s.pool.query("SELECT kind, enabled FROM call_kind_switches ORDER BY kind")).rows)
        .toEqual([{ kind: "open", enabled: false }, { kind: "practice", enabled: false }]);
    } finally { await s.close(); }
  }, 60_000);

  it("does not deadlock with a transaction that holds a live call row and then inserts a call", async () => {
    const s = await before026();
    const writer = await s.pool.connect();
    try {
      await insert(s.pool, "calls", friendCall(s.ab, s.a, s.b, { id: "call_live" }));
      await writer.query("BEGIN");
      await writer.query("SELECT 1 FROM calls WHERE id = 'call_live' FOR UPDATE");
      const migrating = outcome(migrate(s.pool));
      await s.waits("calls", "AccessExclusiveLock");
      const inserted = await outcome(insert(writer, "calls", friendCall(s.ab, s.a, s.b, { state: "declined" })));
      await writer.query("COMMIT");
      expect({ inserted, migrated: await migrating }).toEqual({ inserted: "ok", migrated: "ok" });
    } finally { writer.release(); await s.close(); }
  }, 60_000);

  // The lock on calls comes first (brief), so the new foreign keys to accounts are taken second: this order can deadlock.
  // Postgres ends one side. The loader rolls the file back and records nothing, and the next start applies it.
  it("deadlocks with a transaction that updated an account and then reads a call, and applies on the next run", async () => {
    const s = await before026();
    const writer = await s.pool.connect();
    try {
      await writer.query("BEGIN");
      await writer.query("UPDATE accounts SET receive_calls = false WHERE id = $1", [s.a]);
      const migrating = outcome(migrate(s.pool));
      await s.waits("accounts", "ShareRowExclusiveLock");
      const read = await outcome(writer.query("SELECT id FROM calls"));
      await writer.query(read === "ok" ? "COMMIT" : "ROLLBACK");
      expect([read, await migrating].sort()).toEqual(["40P01", "ok"]);
      await migrate(s.pool);
      expect((await s.pool.query("SELECT 1 FROM schema_migrations WHERE filename = $1", [MIGRATION])).rowCount).toBe(1);
      expect((await s.pool.query("SELECT 1 FROM call_kind_switches")).rowCount).toBe(2);
    } finally { writer.release(); await s.close(); }
  }, 60_000);
});

describe.skipIf(skipDbTests)("026 constraints", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: Pool;
  beforeAll(async () => { db = await isolatedDatabase(); pool = db.pool; }, 30_000);
  afterAll(async () => { await db?.close(); }, 30_000);

  const pair = async () => [await account(pool), await account(pool)] as const;
  const add = async (table: "talk_requests" | "calls", row: Row) => { await insert(pool, table, row); return row; };
  const accepted = async (over: Row = {}) => add("talk_requests", request(...await pair(), { ...closed("accepted"), ...over }));
  const close = (req: Row, status: string, when = "created_at") => pool.query(
    `UPDATE talk_requests SET status = $2, closed_at = ${when} WHERE id = $1`, [req.id, status]);

  it("serves friend calls of a server that does not know kind", async () => {
    const [x, y] = await pair();
    const fshp = await friendship(pool, x, y);
    for (const [state, then] of [["accepted", "ended"], ["declined"], ["cancelled"], ["expired"], ["ended"]]) {
      const call = await add("calls", friendCall(fshp, x, y));
      for (const next of [state, then].filter(Boolean)) {
        await pool.query("UPDATE calls SET state = $2, accepted_at = CASE WHEN $2 = 'accepted' THEN now() ELSE accepted_at END WHERE id = $1",
          [call.id, next]);
      }
    }
  });

  it("refuses each wrong call state by name", async () => {
    const req = await accepted();
    const fshp = await friendship(pool, req.requester as string, req.recipient as string);
    const practice = (constraint: string, over: Row) => refused(insert(pool, "calls", practiceCall(req, over)), constraint);
    const friend = (constraint: string, over: Row) => refused(insert(pool, "calls",
      friendCall(fshp, req.requester as string, req.recipient as string, over)), constraint);
    await practice("calls_kind_check", { kind: "group" });
    await practice("calls_talk_stage_check", { state: "ringing" });
    await practice("calls_talk_stage_check", { state: "declined" });
    await practice("calls_talk_stage_check", { accepted_at: null });
    await practice("calls_talk_stage_check", { planned_end_at: null });
    await practice("calls_talk_session_check", { accept_session_digest: null });
    await practice("calls_friendship_kind_check", { friendship_id: fshp });
    await practice("calls_ring_time_kind_check", { ring_expires_at: at(1) });
    await practice("calls_talk_request_kind_check", { talk_request_id: null });
    await practice("calls_talk_end_check", { state: "ended" });
    await practice("calls_end_pair_check", { state: "ended", ended_at: at(2) });
    await practice("calls_end_only_when_ended_check", { ended_at: at(2), end_kind: "hangup" });
    await practice("calls_end_kind_check", { state: "ended", ended_at: at(2), end_kind: "bored" });
    await practice("calls_planned_end_window_check", { planned_end_at: T0 });
    await practice("calls_planned_end_window_check", { planned_end_at: "2026-12-02T01:00:00.000001Z" });
    await friend("calls_friendship_kind_check", { friendship_id: null });
    await friend("calls_ring_time_kind_check", { ring_expires_at: null });
    await friend("calls_talk_request_kind_check", { talk_request_id: req.id });
    await friend("calls_planned_end_kind_check", { planned_end_at: at(30) });
    await add("calls", practiceCall(req, { state: "ended", ended_at: at(60), end_kind: "time_up", planned_end_at: at(60), accept_session_digest: null }));
    await refused(insert(pool, "calls", practiceCall(req)), "calls_talk_request_id_key");
    // Friend calls are not subject to calls_talk_session_check.
    await add("calls", friendCall(fshp, req.requester as string, req.recipient as string, { state: "accepted", accepted_at: T0, accept_session_digest: null }));
    // (id, kind) is unique, so a later table can reference both.
    await pool.query("CREATE TABLE probe (call_id text, kind text, FOREIGN KEY (call_id, kind) REFERENCES calls (id, kind))");
  });

  it("binds a practice call to an accepted request of the same kind and people (F-T-041-21)", async () => {
    const bound = "calls_talk_request_binding_fkey";
    const other = await account(pool);
    const req = await accepted();
    for (const status of ["pending", "declined", "cancelled"]) {
      const open = await add("talk_requests", request(...await pair(), status === "pending" ? {} : closed(status)));
      await refused(insert(pool, "calls", practiceCall(open)), bound);
    }
    await refused(insert(pool, "calls", practiceCall(await accepted({ kind: "open" }))), bound);
    await refused(insert(pool, "calls", practiceCall(req, { caller: other })), bound);
    await refused(insert(pool, "calls", practiceCall(req, { callee: other })), bound);
    await refused(insert(pool, "calls", practiceCall(req, { caller: req.recipient, callee: req.requester })), bound);
    await refused(insert(pool, "calls", practiceCall(req, { talk_request_id: "treq_missing" })), bound);

    const pending = await add("talk_requests", request(...await pair()));
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE talk_requests SET status = 'accepted', closed_at = created_at WHERE id = $1", [pending.id]);
      await insert(client, "calls", practiceCall(pending, { accept_session_digest: DIGEST }));
      await client.query("COMMIT");
    } finally { client.release(); }
    await refused(pool.query("UPDATE calls SET callee = $2 WHERE talk_request_id = $1", [pending.id, other]), bound);
  });

  it("refuses every change of a fixed column, and every change after pending", async () => {
    const guard = "talk_requests_guard";
    const req = await add("talk_requests", request(...await pair()));
    const changes: Row = { id: id("treq"), kind: "open", requester: await account(pool), recipient: await account(pool),
      language: "fr", prompt_id: "practice_beginner", idempotency_key: randomUUID(), created_at: at(0.1), expires_at: at(2),
      held: true };
    const columns = await pool.query<{ name: string }>(`SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'talk_requests' AND column_name NOT IN ('status','closed_at')`);
    expect(columns.rows.map((row) => row.name).sort()).toEqual(Object.keys(changes).sort());
    for (const [column, value] of Object.entries(changes)) {
      await refused(pool.query(`UPDATE talk_requests SET ${column} = $2 WHERE id = $1`, [req.id, value]), guard);
    }
    for (const status of ["accepted", "cancelled", "declined", "expired", "withdrawn_call", "withdrawn_block", "withdrawn_staff",
      "withdrawn_switch", "withdrawn_closed"]) {
      const done = await add("talk_requests", request(...await pair()));
      await close(done, status);
      await refused(close(done, status === "declined" ? "expired" : "declined"), guard);
      await refused(close(done, "pending", "NULL"), guard);
      await refused(pool.query("UPDATE talk_requests SET closed_at = expires_at WHERE id = $1", [done.id]), guard);
    }
  });

  it("accepts before expires_at only", async () => {
    const early = await add("talk_requests", request(...await pair()));
    await close(early, "accepted", "expires_at - interval '1 microsecond'");
    const late = await add("talk_requests", request(...await pair()));
    await refused(close(late, "accepted", "expires_at"), "talk_requests_guard");
    await refused(close(late, "accepted", "expires_at + interval '1 microsecond'"), "talk_requests_guard");
    await refused(close(late, "accepted", "NULL"), "talk_requests_closed_check");
    await refused(close(late, "accepted", "created_at - interval '1 day'"), "talk_requests_closed_after_created_check");
    await refused(close(late, "declined", "created_at - interval '1 microsecond'"), "talk_requests_closed_after_created_check");
    await refused(insert(pool, "talk_requests", request(...await pair(), { status: "accepted", closed_at: at(10) })),
      "talk_requests_accept_in_time_check");
    await refused(insert(pool, "talk_requests", request(...await pair(), { status: "accepted", closed_at: at(1) })),
      "talk_requests_accept_in_time_check");
    await refused(insert(pool, "talk_requests", request(...await pair(), { status: "accepted", closed_at: at(-10) })),
      "talk_requests_closed_after_created_check");
    await close(late, "expired", "expires_at");
  });

  it("uses each request id once, and both people are accounts", async () => {
    const [x, y] = await pair();
    const first = await add("talk_requests", request(x, y));
    await refused(insert(pool, "talk_requests", request(...await pair(), { id: first.id })), "talk_requests_pkey");
    await refused(insert(pool, "talk_requests", request(id("acct"), y)), "talk_requests_requester_fkey");
    await refused(insert(pool, "talk_requests", request(y, id("acct"))), "talk_requests_recipient_fkey");
  });

  it("stores every end cause", async () => {
    for (const end_kind of ["hangup", "time_up", "blocked", "lost", "staff", "legacy"]) {
      await add("calls", practiceCall(await accepted(), { state: "ended", ended_at: at(2), end_kind }));
    }
  });

  it("writes attendance without waiting on a locked call row, and ends a call without waiting on a key share", async () => {
    const call = await add("calls", practiceCall(await accepted()));
    const [holder, other] = [await pool.connect(), await pool.connect()];
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      await other.query("SET lock_timeout = '300ms'");
      await insert(other, "call_attendance", { call_id: call.id, account_id: call.caller, room_sid: "RM_1", participant_sid: "PA_1", joined_at: T0 });
      await holder.query("ROLLBACK");
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR KEY SHARE", [call.id]); // consent/off.ts
      await other.query("UPDATE calls SET state = 'ended', ended_at = now(), end_kind = 'staff' WHERE id = $1", [call.id]);
    } finally {
      await holder.query("ROLLBACK");
      await other.query("RESET lock_timeout");
      holder.release();
      other.release();
    }
  });

  it("refuses each wrong request by name", async () => {
    const [x, y] = await pair();
    const wrong = (constraint: string, over: Row) => refused(insert(pool, "talk_requests", request(x, y, over)), constraint);
    await wrong("talk_requests_kind_check", { kind: "friend" });
    await wrong("talk_requests_status_check", { status: "closed", closed_at: T0 });
    await wrong("talk_requests_parties_check", { recipient: x });
    await wrong("talk_requests_window_check", { expires_at: T0 });
    await wrong("talk_requests_window_check", { expires_at: "2026-12-02T00:05:00.000001Z" });
    await wrong("talk_requests_closed_check", { closed_at: T0 });
    await wrong("talk_requests_closed_check", { status: "declined" });
    await expect(insert(pool, "talk_requests", request(x, y, { language: null }))).rejects.toMatchObject({ code: "23502" });
    // No free text fits: a fixed prompt, an ISO 639 code and a v4 key (design consult on the brief's "no free text" rule).
    await wrong("talk_requests_language_shape", { language: "call me" });
    await wrong("talk_requests_prompt_known", { prompt_id: "chai_lover" });
    await wrong("talk_requests_key_shape", { idempotency_key: "call me on 5550100" });
    await wrong("talk_requests_key_shape", { idempotency_key: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" });
    await wrong("talk_requests_id_shape", { id: "call me at the cafe" });
    await wrong("talk_requests_id_shape", { id: `treq_${"a".repeat(21)}` });
    await wrong("talk_requests_id_shape", { id: `treq_${"a".repeat(65)}` });
    await wrong("talk_requests_id_shape", { id: `freq_${"a".repeat(22)}` });
    await wrong("talk_requests_id_shape", { id: `treq_${"a".repeat(22)}\n` });
    await add("talk_requests", request(x, y, { id: `treq_${"a".repeat(22)}`, expires_at: at(5) }));
    await add("talk_requests", request(...await pair(), { id: `treq_${"b".repeat(64)}`, expires_at: at(5) }));
    for (const prompt_id of ["practice_together", "practice_beginner", "practice_short"]) {
      await add("talk_requests", request(...await pair(), { prompt_id }));
    }
  });

  it("allows one pending request per pair, and one request per asker and key", async () => {
    const [x, y] = await pair();
    const first = await add("talk_requests", request(x, y));
    await refused(insert(pool, "talk_requests", request(y, x)), "pending_talk_request_pair");
    await refused(insert(pool, "talk_requests", request(x, y)), "pending_talk_request_pair");
    await close(first, "declined");
    await add("talk_requests", request(y, x, { idempotency_key: first.idempotency_key }));
    await refused(insert(pool, "talk_requests", request(x, await account(pool), { idempotency_key: first.idempotency_key })),
      "talk_requests_requester_key_key");
  });

  it("runs the two existing triggers of calls for a practice call", async () => {
    const call = await add("calls", practiceCall(await accepted(), { accept_session_digest: DIGEST }));
    expect((await pool.query("SELECT 1 FROM call_refs WHERE id = $1", [call.id])).rowCount).toBe(1);
    expect((await pool.query("SELECT accept_session_digest FROM calls WHERE id = $1", [call.id])).rows)
      .toEqual([{ accept_session_digest: DIGEST }]);
    const ended = await pool.query("UPDATE calls SET state = 'ended', ended_at = now(), end_kind = 'hangup' WHERE id = $1 RETURNING accept_session_digest", [call.id]);
    expect(ended.rows).toEqual([{ accept_session_digest: null }]);
  });

  it("matches the catalog nullability, data type and index list (F-T-041-346, F-T-041-381)", async () => {
    const columns = await pool.query<{ table_name: string; column_name: string; data_type: string; not_null: boolean }>(
      `SELECT table_name, column_name, data_type, is_nullable = 'NO' AS not_null
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND (table_name IN ('talk_requests', 'call_kind_switches', 'call_kind_restrictions', 'call_attendance')
           OR (table_name = 'calls' AND column_name IN (
             'kind', 'talk_request_id', 'talk_request_expected_status', 'planned_end_at', 'ended_at', 'end_kind')))
       ORDER BY table_name, column_name`);
    expect(columns.rows).toEqual([
      { table_name: "call_attendance", column_name: "account_id", data_type: "text", not_null: true },
      { table_name: "call_attendance", column_name: "call_id", data_type: "text", not_null: true },
      { table_name: "call_attendance", column_name: "joined_at", data_type: "timestamp with time zone", not_null: true },
      { table_name: "call_attendance", column_name: "left_at", data_type: "timestamp with time zone", not_null: false },
      { table_name: "call_attendance", column_name: "left_source", data_type: "text", not_null: false },
      { table_name: "call_attendance", column_name: "participant_sid", data_type: "text", not_null: true },
      { table_name: "call_attendance", column_name: "room_sid", data_type: "text", not_null: true },
      { table_name: "call_kind_restrictions", column_name: "account_id", data_type: "text", not_null: true },
      { table_name: "call_kind_restrictions", column_name: "kind", data_type: "text", not_null: true },
      { table_name: "call_kind_restrictions", column_name: "restricted_until", data_type: "timestamp with time zone", not_null: false },
      { table_name: "call_kind_switches", column_name: "enabled", data_type: "boolean", not_null: true },
      { table_name: "call_kind_switches", column_name: "kind", data_type: "text", not_null: true },
      { table_name: "call_kind_switches", column_name: "updated_at", data_type: "timestamp with time zone", not_null: true },
      { table_name: "calls", column_name: "end_kind", data_type: "text", not_null: false },
      { table_name: "calls", column_name: "ended_at", data_type: "timestamp with time zone", not_null: false },
      { table_name: "calls", column_name: "kind", data_type: "text", not_null: true },
      { table_name: "calls", column_name: "planned_end_at", data_type: "timestamp with time zone", not_null: false },
      { table_name: "calls", column_name: "talk_request_expected_status", data_type: "text", not_null: false },
      { table_name: "calls", column_name: "talk_request_id", data_type: "text", not_null: false },
      { table_name: "talk_requests", column_name: "closed_at", data_type: "timestamp with time zone", not_null: false },
      { table_name: "talk_requests", column_name: "created_at", data_type: "timestamp with time zone", not_null: true },
      { table_name: "talk_requests", column_name: "expires_at", data_type: "timestamp with time zone", not_null: true },
      { table_name: "talk_requests", column_name: "held", data_type: "boolean", not_null: true },
      { table_name: "talk_requests", column_name: "id", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "idempotency_key", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "kind", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "language", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "prompt_id", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "recipient", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "requester", data_type: "text", not_null: true },
      { table_name: "talk_requests", column_name: "status", data_type: "text", not_null: true },
    ]);

    const indexes = await pool.query<{ table_name: string; index_name: string; cols: string[]; predicate: string | null }>(
      `SELECT t.relname AS table_name, ic.relname AS index_name,
         ARRAY(
           SELECT pg_get_indexdef(i.indexrelid, k, true)
           FROM generate_series(1, i.indnkeyatts) AS k
         ) AS cols,
         pg_get_expr(i.indpred, i.indrelid) AS predicate
       FROM pg_index i
       JOIN pg_class t ON t.oid = i.indrelid
       JOIN pg_class ic ON ic.oid = i.indexrelid
       WHERE t.relnamespace = current_schema()::regnamespace
         AND t.relname IN ('talk_requests', 'call_kind_switches', 'call_kind_restrictions', 'call_attendance', 'calls')
       ORDER BY t.relname, ic.relname`);
    expect(indexes.rows).toEqual([
      { table_name: "call_attendance", index_name: "call_attendance_by_account", cols: ["account_id", "joined_at"], predicate: null },
      { table_name: "call_attendance", index_name: "call_attendance_open", cols: ["call_id"], predicate: "(left_at IS NULL)" },
      { table_name: "call_attendance", index_name: "call_attendance_pkey", cols: ["call_id", "participant_sid"], predicate: null },
      { table_name: "call_kind_restrictions", index_name: "call_kind_restrictions_pkey", cols: ["account_id", "kind"], predicate: null },
      { table_name: "call_kind_switches", index_name: "call_kind_switches_pkey", cols: ["kind"], predicate: null },
      { table_name: "calls", index_name: "accepted_calls_age", cols: ["accepted_at"], predicate: "(state = 'accepted'::text)" },
      { table_name: "calls", index_name: "accepted_calls_pending_media", cols: ["accepted_at"], predicate: "((state = 'accepted'::text) AND (room_ready_at IS NULL))" },
      { table_name: "calls", index_name: "active_call_pair", cols: ["LEAST(caller, callee)", "GREATEST(caller, callee)"], predicate: "(state = ANY (ARRAY['ringing'::text, 'accepted'::text]))" },
      { table_name: "calls", index_name: "calls_by_callee", cols: ["callee"], predicate: null },
      { table_name: "calls", index_name: "calls_by_caller", cols: ["caller"], predicate: null },
      { table_name: "calls", index_name: "calls_expiry", cols: ["ring_expires_at"], predicate: "(state = 'ringing'::text)" },
      { table_name: "calls", index_name: "calls_friendship_id", cols: ["friendship_id"], predicate: "(friendship_id IS NOT NULL)" },
      { table_name: "calls", index_name: "calls_id_kind_key", cols: ["id", "kind"], predicate: null },
      { table_name: "calls", index_name: "calls_one_live_per_person", cols: ["int8multirange(VARIADIC ARRAY[int8range(hashtextextended(caller, 0::bigint), hashtextextended(caller, 0::bigint), '[]'::text), int8range(hashtextextended(callee, 0::bigint), hashtextextended(callee, 0::bigint), '[]'::text)])"], predicate: "(state = ANY (ARRAY['ringing'::text, 'accepted'::text]))" },
      { table_name: "calls", index_name: "calls_pkey", cols: ["id"], predicate: null },
      { table_name: "calls", index_name: "calls_talk_request_id_key", cols: ["talk_request_id"], predicate: null },
      { table_name: "talk_requests", index_name: "ended_talk_requests", cols: ["closed_at"], predicate: "(status <> ALL (ARRAY['pending'::text, 'accepted'::text]))" },
      { table_name: "talk_requests", index_name: "pending_talk_request_pair", cols: ["LEAST(requester, recipient)", "GREATEST(requester, recipient)"], predicate: "((status = 'pending'::text) AND (NOT held))" },
      { table_name: "talk_requests", index_name: "pending_talk_request_recipient", cols: ["recipient"], predicate: "(status = 'pending'::text)" },
      { table_name: "talk_requests", index_name: "pending_talk_request_requester", cols: ["requester"], predicate: "(status = 'pending'::text)" },
      { table_name: "talk_requests", index_name: "talk_requests_by_recipient", cols: ["recipient", "created_at"], predicate: null },
      { table_name: "talk_requests", index_name: "talk_requests_by_requester", cols: ["requester", "created_at"], predicate: null },
      { table_name: "talk_requests", index_name: "talk_requests_call_binding_key", cols: ["id", "kind", "requester", "recipient", "status"], predicate: null },
      { table_name: "talk_requests", index_name: "talk_requests_expiry", cols: ["expires_at"], predicate: "(status = 'pending'::text)" },
      { table_name: "talk_requests", index_name: "talk_requests_pkey", cols: ["id"], predicate: null },
      { table_name: "talk_requests", index_name: "talk_requests_requester_key_key", cols: ["requester", "idempotency_key"], predicate: null },
    ]);
  });

  it("keeps switches, restrictions and attendance to their fixed shapes", async () => {
    const [x, y] = await pair();
    await refused(insert(pool, "call_kind_switches", { kind: "friend" }), "call_kind_switches_kind_check");
    await refused(insert(pool, "call_kind_switches", { kind: "open" }), "call_kind_switches_pkey");
    await insert(pool, "call_kind_restrictions", { account_id: x, kind: "practice" });
    await refused(insert(pool, "call_kind_restrictions", { account_id: x, kind: "practice" }), "call_kind_restrictions_pkey");
    await refused(insert(pool, "call_kind_restrictions", { account_id: y, kind: "friend" }), "call_kind_restrictions_kind_check");
    await refused(insert(pool, "call_kind_restrictions", { account_id: id("acct"), kind: "open" }), "call_kind_restrictions_account_id_fkey");
    const call = await add("calls", friendCall(await friendship(pool, x, y), x, y));
    const seen: Row = { call_id: call.id, account_id: x, room_sid: "RM_1", participant_sid: "PA_1", joined_at: at(1) };
    const wrong = (constraint: string, over: Row) => refused(insert(pool, "call_attendance", { ...seen, ...over }), constraint);
    await insert(pool, "call_attendance", seen);
    await wrong("call_attendance_pkey", {});
    await wrong("call_attendance_call_id_fkey", { call_id: id("call") });
    await wrong("call_attendance_account_id_fkey", { account_id: id("acct"), participant_sid: "PA_2" });
    await wrong("call_attendance_left_pair_check", { participant_sid: "PA_2", left_at: at(2) });
    await wrong("call_attendance_left_pair_check", { participant_sid: "PA_2", left_source: "event" });
    await wrong("call_attendance_left_source_check", { participant_sid: "PA_2", left_at: at(2), left_source: "guess" });
    await wrong("call_attendance_left_order_check", { participant_sid: "PA_2", left_at: T0, left_source: "event" });
    await wrong("call_attendance_room_sid_shape", { participant_sid: "PA_2", room_sid: "my street" });
    await wrong("call_attendance_participant_sid_shape", { participant_sid: "PA_has space" });
    await insert(pool, "call_attendance", { ...seen, participant_sid: "PA_2", left_at: at(1), left_source: "reconciled" });
  });

  it("refuses unshaped account and call references even when the parent row exists (F-T-041-421, F-T-041-422)", async () => {
    const [goodA, goodB] = await pair();
    const badAccts = [
      "call me at the cafe",
      `acct_${"a".repeat(22)}\n`,
      `acct_${"a".repeat(22)} extra`,
    ];
    for (const bad of badAccts) {
      await insert(pool, "accounts", { id: bad, handle: id("test").slice(0, 20), terms_version: "2026-12-16", declared_adult: true });
    }
    const badCalls = [
      "send me a message",
      `call_${"a".repeat(22)}\n`,
      `call_${"a".repeat(22)} extra`,
    ];
    for (const bad of badCalls) {
      await insert(pool, "call_refs", { id: bad });
    }

    for (const bad of badAccts) {
      await refused(insert(pool, "talk_requests", request(bad, goodB)), "talk_requests_requester_shape");
      await refused(insert(pool, "talk_requests", request(goodA, bad)), "talk_requests_recipient_shape");
      await refused(insert(pool, "call_kind_restrictions", { account_id: bad, kind: "practice" }),
        "call_kind_restrictions_account_id_shape");
    }

    const req = await accepted();
    // A practice call's caller and callee inherit AccountId shape from calls_talk_request_binding_fkey.
    await refused(insert(pool, "calls", practiceCall(req, { caller: badAccts[0] })), "calls_talk_request_binding_fkey");
    await refused(insert(pool, "calls", practiceCall(req, { callee: badAccts[0] })), "calls_talk_request_binding_fkey");
    const call = await add("calls", practiceCall(req));

    for (const bad of badAccts) {
      await refused(insert(pool, "call_attendance", {
        call_id: call.id, account_id: bad, room_sid: "RM_1", participant_sid: "PA_2", joined_at: T0,
      }), "call_attendance_account_id_shape");
    }
    for (const bad of badCalls) {
      await refused(insert(pool, "call_attendance", {
        call_id: bad, account_id: req.requester, room_sid: "RM_1", participant_sid: "PA_2", joined_at: T0,
      }), "call_attendance_call_id_shape");
    }
    // Good shaped ids are accepted in every referenced column.
    await insert(pool, "call_kind_restrictions", { account_id: goodA, kind: "open" });
    await insert(pool, "call_attendance", {
      call_id: call.id, account_id: req.requester, room_sid: "RM_1", participant_sid: "PA_2", joined_at: T0,
    });
  });
});
