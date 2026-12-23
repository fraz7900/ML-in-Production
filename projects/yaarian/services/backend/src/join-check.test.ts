import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { AccessToken } from "livekit-server-sdk";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { lockMembership, migrate, transact } from "./db.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin, waitForPausedDenial, type JoinOverrides, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { drainDetached, JoinCheckError, processInboxEvent, type JoinOutcome } from "./rooms/join-check.js";
import type { Media, RoomInfo } from "./rooms/media.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1d-i (design 2): the join decision with a generation snapshot, the lock budget, and the inbox processing.
// Media is faked here (no LiveKit needed); the removal itself is T-019.1d-ii.

const unused = async () => { throw new Error("unused"); };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(skipDbTests)("join check decision (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let rooms: RoomInfo[];
  let closed: string[];
  let probe: () => Promise<RoomInfo[]>;

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterEach(async () => { await drainDetached(db); });
  afterAll(async () => { await db?.close(); }, 15_000);
  beforeEach(() => {
    closed = [];
    rooms = [];
    probe = async () => rooms;
  });

  const media = (): Media => ({
    probe: unused, open: unused, occupied: unused, participants: unused, remove: unused,
    rooms: async (names) => (await probe()).filter((room) => names.includes(room.name)),
    close: async (callId) => { closed.push(callId); throw new Error("LiveKit unreachable"); },
  });
  const services = (config = db.config): Services => ({
    pool: db.pool, config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media: media(), warnRoomCleanup: () => undefined,
  });

  async function world(state = "accepted"): Promise<World> {
    const w = await createWorld(db.pool, state);
    rooms = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    return w;
  }
  const event = async (w: World, over: JoinOverrides = {}) => (await insertJoin(db.pool, w, over)).id;
  const row = async (id: string) => (await db.pool.query("SELECT * FROM livekit_inbox WHERE event_id = $1", [id])).rows[0];
  const sql = (text: string, args: unknown[] = []) => db.pool.query(text, args);
  const cleanupRows = async (w: World) => (await sql("SELECT * FROM room_cleanup WHERE call_id = $1", [w.id])).rows;

  it("postcommit cleanup cannot hold up a committed denial indefinitely", async () => {
    const w = await world("ended");
    const id = await event(w);
    // The budget is not under test: a slow machine must not use it up before the denial commits.
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 5_000 };
    // Give a second transaction time to queue for the call row before decision commit.
    await sql(`CREATE FUNCTION pause_deny() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.35); RETURN NEW; END $$`);
    await sql("CREATE TRIGGER pause_deny BEFORE UPDATE OF work ON livekit_inbox FOR EACH ROW EXECUTE FUNCTION pause_deny()");
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    // Simulate a 200 ms successful ListRooms probe, within the decision budget.
    probe = async () => { await sleep(200); return rooms; };
    const reply = processInboxEvent(services(config), id).then(String, () => "error");
    try {
      await waitForPausedDenial(db.pool);
      await holder.query("SELECT id FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
      expect(await row(id)).toMatchObject({ state: "pending", work: "remove" });
      const result = await Promise.race([reply, new Promise(resolve => setTimeout(() => resolve("waiting"), 1350))]);
      const locks = await holder.query(`SELECT count(*)::int AS blocked FROM pg_stat_activity
        WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid)) AND wait_event_type='Lock'
        AND query LIKE 'SELECT id FROM calls%FOR NO KEY UPDATE%'`); // cleanRoom's lockCleanup takes FOR NO KEY UPDATE (D-200); the holder's FOR UPDATE still blocks it
      expect([result, locks.rows[0].blocked]).not.toEqual(["waiting", 1]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await reply;
      await sql("DROP TRIGGER pause_deny ON livekit_inbox");
    }
  });

  it("adds the work, retry and alert columns in migration 015 without touching the 1c rows", async () => {
    const w = await world();
    const id = await event(w);
    expect(await row(id)).toMatchObject({ work: "check", alerted: false, state: "pending" });
    await expect(sql("UPDATE livekit_inbox SET work = 'bogus' WHERE event_id = $1", [id])).rejects.toThrow();
    expect((await sql("SELECT filename FROM schema_migrations WHERE filename = '015_livekit_inbox_work.sql'")).rowCount).toBe(1);
  });

  it("defaults the lock budget to 2 x the RPC timeout + 1 s and bounds it", () => {
    expect(db.config.JOIN_CHECK_LOCK_WAIT_MS).toBe(5000);
    expect(() => readConfig({ ...process.env, JOIN_CHECK_LOCK_WAIT_MS: "0" })).toThrow();
  });

  it("allows an eligible join of the current generation and completes the row, dropping its targets", async () => {
    const w = await world();
    const id = await event(w);
    expect(await processInboxEvent(services(), id)).toBe("allowed");
    expect(await row(id)).toMatchObject({ state: "done", room_name: null, room_sid: null, identity: null, participant_sid: null });
    expect((await row(id)).completed_at).toBeInstanceOf(Date);
    expect(await cleanupRows(w)).toHaveLength(0);
    expect(await processInboxEvent(services(), id)).toBe("done");
  });

  it("ignores a room that is not a call in this database (own_calls scope) and completes the row", async () => {
    const w = await world();
    const id = await event(w, { room: "call_not_ours" });
    expect(await processInboxEvent(services(), id)).toBe("ignored");
    expect(await row(id)).toMatchObject({ state: "done", room_name: null });
  });

  it("completes a room_started row on the current generation: its handler is T-019.1e (stale-room.test.ts)", async () => {
    const w = await world();
    const id = `EV_${randomUUID()}`;
    await sql("INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ($1,'room_started',1,$2,$3)", [id, w.id, w.sid]);
    expect(await processInboxEvent(services(), id)).toBe("done");
    expect(await row(id)).toMatchObject({ state: "done" });
  });

  const denials: Array<[string, (w: World) => Promise<unknown> | void, { rs?: string; identity?: string }?]> = [
    ["an identity that is no party of the call", () => undefined, { identity: "cp_stranger" }],
    ["a room SID of an older generation while the current room matches", () => undefined, { rs: "RM_old" }],
    ["a call with no retained room SID (legacy)", (w) => sql("UPDATE calls SET room_sid = NULL WHERE id = $1", [w.id])],
    ["a call whose room is not ready", (w) => sql("UPDATE calls SET room_ready_at = NULL WHERE id = $1", [w.id])],
    ["a pending provisioning row", (w) => sql("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,'room_x','repair','sending')", [w.id])],
    ["a pending cleanup row on a live call", (w) => sql("INSERT INTO room_cleanup (call_id) VALUES ($1)", [w.id])],
    ["a probed room with another SID", () => { rooms = rooms.map((room) => ({ ...room, sid: "RM_other" })); }],
    ["a probed room with another nonce", () => { rooms = rooms.map((room) => ({ ...room, metadata: "room_other" })); }],
    ["an absent room", () => { rooms = []; }],
    ["a block in either direction", (w) => sql("INSERT INTO blocks VALUES ($1,$2)", [w.callee, w.caller])],
    ["a suspended account", (w) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.caller])],
    ["an account no longer declared 18+", (w) => sql("UPDATE accounts SET declared_adult = false WHERE id = $1", [w.callee])],
    ["withdrawn consent", (w) => sql("DELETE FROM consents WHERE account_id = $1", [w.caller])],
    ["a removed friendship", (w) => sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [w.friendship])],
    ["a friendship that is not warmed up", (w) => sql("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [w.friendship])],
  ];
  // T-019.1d-ii: when the joined room generation is gone (absent, or another SID), design 4.2 step 1 completes the
  // committed removal item at once, so its row ends done instead of waiting for a retry. The other denials keep the
  // item pending here because this fake offers no participant list (an uncertain removal is retried).
  const generationGone = new Set(["a room SID of an older generation while the current room matches", "a probed room with another SID", "an absent room"]);
  const repairs = new Set(["a call with no retained room SID (legacy)", "a probed room with another SID", "a probed room with another nonce"]);
  it.each(denials)("denies %s: commits a removal item bound to the joined generation and keeps the call", async (name, mutate, over) => {
    const w = await world();
    await mutate(w);
    const id = await event(w, over);
    const before = await row(id);
    const cleanupBefore = await cleanupRows(w);
    expect(await processInboxEvent(services(), id)).toBe("denied");
    expect(await row(id)).toMatchObject(generationGone.has(name)
      ? { state: "done", work: "remove", room_name: null, participant_sid: null }
      : { state: "pending", work: "remove", room_name: before.room_name, room_sid: before.room_sid,
        identity: before.identity, participant_sid: before.participant_sid });
    expect((await sql("SELECT state FROM calls WHERE id = $1", [w.id])).rows[0].state).toBe("accepted");
    await drainDetached(db);
    // T-019.1e (design 2 step 5, 3): a live call whose present room is not its retained generation starts the repair,
    // bound to the probed SID; a bad participant alone, or an old-generation join, never does.
    expect(await cleanupRows(w)).toMatchObject(repairs.has(name) ? [{ stale_sid: rooms[0]!.sid }] : cleanupBefore);
    expect(closed).toEqual([]);
  });

  it.each(["ended", "expired", "declined", "cancelled", "ringing"])("denies a join into a %s call and makes its room cleanup due now", async (state) => {
    const w = await world(state);
    await sql("INSERT INTO room_cleanup (call_id, attempts, retry_at) VALUES ($1, 3, clock_timestamp() + interval '30 seconds')", [w.id]);
    const id = await event(w);
    expect(await processInboxEvent(services(), id)).toBe("denied");
    expect(await row(id)).toMatchObject({ work: "remove", state: "pending" });
    await drainDetached(db);
    expect(closed).toEqual([w.id]);
    expect((await cleanupRows(w))[0]).toMatchObject({ attempts: 4 });
  });

  it("queues cleanup for an ended call that has no cleanup row yet", async () => {
    const w = await world("ended");
    expect(await processInboxEvent(services(), await event(w))).toBe("denied");
    expect(await cleanupRows(w)).toHaveLength(1);
  });

  it("expires an accepted call past its deadline with fresh DB time, queues cleanup and denies", async () => {
    const w = await world();
    await sql(`UPDATE calls SET created_at = clock_timestamp() - interval '1 day', ring_expires_at = clock_timestamp() - interval '1 day',
      accepted_at = clock_timestamp() - interval '1 day' WHERE id = $1`, [w.id]);
    expect(await processInboxEvent(services(), await event(w))).toBe("denied");
    expect((await sql("SELECT state FROM calls WHERE id = $1", [w.id])).rows[0].state).toBe("ended");
    expect(await cleanupRows(w)).toHaveLength(1);
  });

  it("treats a probe error, or two rooms with one name, as a check error: nothing decided, row still a pending check", async () => {
    const w = await world();
    const id = await event(w);
    probe = async () => { throw new Error("LiveKit unreachable"); };
    await expect(processInboxEvent(services(), id)).rejects.toBeInstanceOf(JoinCheckError);
    probe = async () => [...rooms, ...rooms];
    await expect(processInboxEvent(services(), id)).rejects.toBeInstanceOf(JoinCheckError);
    expect(await row(id)).toMatchObject({ state: "pending", work: "check", identity: w.identity.callee });
    expect(await cleanupRows(w)).toHaveLength(0);
  });

  it("runs no RPC under the call lock (F-T-019-108)", async () => {
    const w = await world();
    let lockedDuringProbe: boolean | undefined;
    probe = async () => {
      const other = await db.pool.connect();
      try {
        await other.query("BEGIN");
        lockedDuringProbe = !(await other.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE SKIP LOCKED", [w.id])).rowCount;
      } finally {
        await other.query("ROLLBACK");
        other.release();
      }
      return rooms;
    };
    expect(await processInboxEvent(services(), await event(w))).toBe("allowed");
    expect(lockedDuringProbe).toBe(false);
  });

  it("retries from the probe when the retained generation changed under the snapshot, and never denies on the outdated probe (F-T-019-203)", async () => {
    const w = await world();
    const stale = rooms;
    const fresh = [{ name: w.id, sid: "RM_new", metadata: "room_new" }];
    let probes = 0;
    probe = async () => {
      probes += 1;
      if (probes > 1) return fresh;
      await sql("UPDATE calls SET room_nonce = 'room_new', room_sid = 'RM_new' WHERE id = $1", [w.id]);
      return stale;
    };
    expect(await processInboxEvent(services(), await event(w, { rs: "RM_new" }))).toBe("allowed");
    expect(probes).toBe(2);
  });

  it("fails as a check error, deciding nothing, after repeated looks at a changing generation and most of the budget", async () => {
    const w = await world();
    let n = 0;
    probe = async () => {
      n += 1;
      await sql("UPDATE calls SET room_nonce = $2 WHERE id = $1", [w.id, `room_${n}`]);
      return rooms;
    };
    const id = await event(w);
    const started = performance.now();
    // Room for at least two probes on a slow machine.
    await expect(processInboxEvent(services({ ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 1_500 }), id)).rejects.toBeInstanceOf(JoinCheckError);
    // A lower bound on the time and the number of looks only: neither shows why the retries ended.
    expect(performance.now() - started).toBeGreaterThanOrEqual(1_400);
    expect(n).toBeGreaterThan(1);
    expect(await row(id)).toMatchObject({ state: "pending", work: "check" });
  });

  it("F-T-019-1201 no late completion after two waits exhaust the budget", async () => {
    const w = await world();
    const id = await event(w);
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const { released } = await holdCall(w, 450);
    const unlock = sleep(900).then(async () => { await holder.query("ROLLBACK"); holder.release(); });
    try {
      await expect(processInboxEvent(services({ ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 }), id))
        .rejects.toBeInstanceOf(JoinCheckError);
    } finally {
      await Promise.all([released, unlock]);
    }
    // Wait for the original transaction to release the inbox lock.
    const saved = await sql("SELECT state, work FROM livekit_inbox WHERE event_id=$1 FOR UPDATE", [id]);
    expect(saved.rows).toEqual([{ state: "pending", work: "check" }]);
  });

  it("S1D-OD-OPUS-PROBE two waits inside the decision cannot commit after the budget", async () => {
    const w = await world();
    const id = await event(w);
    const p = await db.pool.connect();
    const b = await db.pool.connect();
    await p.query("BEGIN");
    await b.query("BEGIN");
    await p.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    await b.query("LOCK TABLE blocks IN ACCESS EXCLUSIVE MODE");
    const unlockP = sleep(550).then(async () => { await p.query("ROLLBACK"); p.release(); });
    const unlockB = sleep(1100).then(async () => { await b.query("ROLLBACK"); b.release(); });
    try {
      await expect(processInboxEvent(services({ ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 }), id))
        .rejects.toBeInstanceOf(JoinCheckError);
    } finally {
      await Promise.all([unlockP, unlockB]);
    }
    await sleep(300);
    const saved = await sql("SELECT state, work FROM livekit_inbox WHERE event_id=$1 FOR UPDATE", [id]);
    expect(saved.rows).toEqual([{ state: "pending", work: "check" }]);
  });

  // T-029 S5d-1 (D-155 item 2, as D-230): the first holder was an account FOR UPDATE, which only the prelock's account key share met;
  // no route takes one and the share is gone. It is now the real membership lock (lockMembership: the pair key P exclusive, as a block
  // takes it), followed by the call row. The pg_locks rows show which lock the check waits on at each step: the pair key first, so it
  // holds no call row while it waits (mutants "pair keys dropped" and "call row locked before the pair keys" turn the first one red).
  // Holders are released on observed events, so no step has to be caught in a narrow window; the timeouts are watchdogs only. The
  // one sleep spends part of the budget in the first wait: the second wait then has only the rest, and ends with the check while the
  // call row is still held (mutant "no budget refresh before the call row lock" leaves it waiting and turns the last poll red).
  it("F-T-019-1201 successive pair-key and call waits share one budget", async () => {
    const budget = 4_000;
    const spentOnFirstWait = 2_000;
    const watchdog = { timeout: 3_000, interval: 10 };
    const w = await world();
    const id = await event(w);
    const membership = await heldOpen((client) => lockMembership(client, w.caller, w.callee));
    const call = await heldOpen((client) => client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]));
    try {
      const rejected = expect(processInboxEvent(services({ ...db.config, JOIN_CHECK_LOCK_WAIT_MS: budget }), id))
        .rejects.toBeInstanceOf(JoinCheckError);
      rejected.catch(() => undefined); // awaited below; a failed step before that must not leave it unhandled
      await expect.poll(() => waitsBehind(membership.pid), watchdog)
        .toEqual([{ locktype: "advisory", mode: "ShareLock", pair_key: true }]);
      await sleep(spentOnFirstWait);
      await membership.release();
      await expect.poll(() => waitsBehind(call.pid), watchdog)
        .toEqual([{ locktype: "transactionid", mode: "ShareLock", pair_key: null }]);
      await rejected;
      await expect.poll(() => waitsBehind(call.pid), { timeout: spentOnFirstWait / 2, interval: 10 }).toEqual([]);
      expect(await row(id)).toMatchObject({ state: "pending", work: "check" });
    } finally {
      await Promise.all([membership.release(), call.release()]);
    }
  }, 15_000);

  // The ungranted locks of the backends that wait behind `holder`.
  const waitsBehind = async (holder: number) => (await db.pool.query(
    `SELECT l.locktype, l.mode, l.classid::bigint > 0 AS pair_key FROM pg_locks l
     WHERE NOT l.granted AND $1::int = ANY(pg_blocking_pids(l.pid))`, [holder])).rows;

  // A transaction that takes `lock` and stays open until `release`, which may be called more than once.
  async function heldOpen(lock: (client: PoolClient) => Promise<unknown>) {
    let release!: () => void;
    let holding!: (pid: number) => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const held = new Promise<number>((resolve) => { holding = resolve; });
    const committed = transact(db.pool, async (client) => {
      await lock(client);
      holding((await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid);
      await gate;
    });
    return { pid: await held, release: async () => { release(); await committed; } };
  }

  it("F-T-019-1202 a blocked initial inbox read is bounded", async () => {
    const w = await world();
    const id = await event(w);
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE livekit_inbox IN ACCESS EXCLUSIVE MODE");
    const check = processInboxEvent(services({ ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 250 }), id)
      .catch((err) => err);
    try {
      expect(await Promise.race([check, sleep(2800).then(() => "still waiting")])).toBeInstanceOf(JoinCheckError);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await check;
    }
  });

  async function holdCall(w: World, ms: number) {
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]);
    const released = sleep(ms).then(async () => { await holder.query("COMMIT"); holder.release(); });
    return { released };
  }

  it("waits for a lock holder within the budget (a token mint holding lockCall across a 1.9 s probe, F-T-019-107)", async () => {
    const w = await world();
    const id = await event(w);
    const { released } = await holdCall(w, 1900);
    const started = Date.now();
    expect(await processInboxEvent(services(), id)).toBe("allowed");
    expect(Date.now() - started).toBeGreaterThanOrEqual(1800);
    await released;
  }, 15_000);

  it("treats an exhausted lock budget as a check error, deciding nothing", async () => {
    const w = await world();
    const id = await event(w);
    const { released } = await holdCall(w, 1500);
    const started = Date.now();
    await expect(processInboxEvent(services({ ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 400 }), id)).rejects.toBeInstanceOf(JoinCheckError);
    expect(Date.now() - started).toBeLessThan(1400);
    await released;
    expect(await row(id)).toMatchObject({ state: "pending", work: "check" });
  }, 15_000);

  it("serializes duplicate processing of one event id: one decision, the other acknowledges", async () => {
    const w = await world();
    const id = await event(w);
    const outcomes = await Promise.all([processInboxEvent(services(), id), processInboxEvent(services(), id)]);
    expect(outcomes.sort()).toEqual(["allowed", "done"]);
    expect(await row(id)).toMatchObject({ state: "done", room_name: null });
  });
});

const KEY = "devkey";
const SECRET = "secret"; // pragma: allowlist secret

describe.skipIf(skipDbTests)("webhook intake runs the join check when given one", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: FastifyInstance;
  let port: number;
  let lines: string[] = [];
  let check: (eventId: string) => Promise<JoinOutcome>;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildWebhookApp({ pool: db.pool, config: db.config, log: (line) => lines.push(line), check: (id) => check(id) });
    await app.listen({ host: "127.0.0.1", port: 0 });
    port = (app.server.address() as AddressInfo).port;
  }, 15_000);
  afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);
  beforeEach(() => { lines = []; check = async () => "allowed"; });

  async function send(id: string) {
    const body = Buffer.from(JSON.stringify({ id, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
      room: { name: "call_x", sid: "RM_x" }, participant: { identity: "cp_x", sid: "PA_x" } }));
    const jwt = new AccessToken(KEY, SECRET, { ttl: 60 });
    jwt.sha256 = createHash("sha256").update(body).digest("base64");
    const res = await fetch(`http://127.0.0.1:${port}/internal/livekit`, { method: "POST", body,
      headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
    return { status: res.status, body: await res.text() };
  }

  it("answers 204 after the decision commits, counting an ignored room under a fixed code", async () => {
    const seen: string[] = [];
    check = async (id) => { seen.push(id); return "ignored"; };
    expect(await send("EV_a")).toEqual({ status: 204, body: "" });
    expect(seen).toEqual(["EV_a"]);
    expect(lines.some((line) => line.includes('"livekit_event_ignored"'))).toBe(true);
  });

  it("answers 503 with a fixed-code count when the check fails, and keeps the stored event", async () => {
    check = async () => { throw new JoinCheckError(); };
    expect(await send("EV_b")).toEqual({ status: 503, body: "" });
    expect(lines.some((line) => line.includes('"livekit_check_failed"'))).toBe(true);
    expect((await db.pool.query("SELECT state FROM livekit_inbox WHERE event_id = 'EV_b'")).rows).toEqual([{ state: "pending" }]);
  });
});

describe.skipIf(skipDbTests)("F-T-019-1209 migration 015 on a database that already has inbox rows", () => {
  const url = new URL(readConfig().DATABASE_URL);
  const schema = `inbox_mig_${randomUUID().slice(0, 10).replaceAll("-", "_")}`;
  let owner: Pool;
  let pool: Pool;

  beforeAll(async () => {
    // The database the other suites use; they create it on first use, so do the same here.
    url.searchParams.delete("options");
    url.pathname = "/postgres";
    const admin = new Pool({ connectionString: url.href });
    try {
      if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t009_test'")).rowCount) {
        await admin.query("CREATE DATABASE yaarian_t009_test").catch(() => undefined);
      }
    } finally {
      await admin.end();
    }
    url.pathname = "/yaarian_t009_test";
    owner = new Pool({ connectionString: url.href });
    await owner.query(`CREATE SCHEMA ${schema}`);
    url.searchParams.set("options", `-c search_path=${schema}`);
    pool = new Pool({ connectionString: url.href });
  }, 15_000);
  afterAll(async () => {
    await pool?.end();
    await owner?.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner?.end();
  }, 15_000);

  it("keeps every pre-existing pending and completed row field for field, adds defaults, and a second migrate() is a no-op", async () => {
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
    expect(files).toContain("015_livekit_inbox_work.sql");
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of files.filter((name) => name < "015")) {
      await pool.query(await readFile(new URL(file, directory), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    // Rows written by slice 1c, before the migration: non-default attempts, event times and timestamps.
    await pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, attempts, room_name, room_sid, identity,
      participant_sid, received_at) VALUES ('EV_pending','participant_joined', 777, 3, 'r', 's', 'i', 'p', '2026-12-01T10:00:00Z')`);
    await pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, state, attempts, received_at, completed_at)
      VALUES ('EV_done','room_started', 888, 'done', 2, '2026-12-01T09:00:00Z', '2026-12-01T09:00:05Z')`);
    const original = async () => (await pool.query(`SELECT event_id, kind, event_created_at, state, attempts, room_name, room_sid,
      identity, participant_sid, received_at, completed_at FROM livekit_inbox ORDER BY event_id`)).rows;
    const before = await original();
    expect(before).toHaveLength(2);

    await migrate(pool);
    expect(await original()).toEqual(before);
    const added = (await pool.query("SELECT event_id, work, alerted, retry_at IS NOT NULL AS has_retry FROM livekit_inbox ORDER BY event_id")).rows;
    expect(added).toEqual([{ event_id: "EV_done", work: "check", alerted: false, has_retry: true },
      { event_id: "EV_pending", work: "check", alerted: false, has_retry: true }]);
    await migrate(pool);
    expect(await original()).toEqual(before);
  });
});
