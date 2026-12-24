// T-041 S3a (D-292): one live call per person, enforced by calls_one_live_per_person (migration 027), plus
// the F-T-041-382 shape checks on non-friend calls.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { expireRingingCalls } from "./calls/routes.js";
import { migrate } from "./db.js";
import { PairLockScenario, tableLock, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "027_one_live_call.sql";
const T0 = "2026-12-02T00:00:00Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();
const DIGEST = "a".repeat(64);
const CONSTRAINT = "calls_one_live_per_person";
type Row = Record<string, unknown>;

const insert = (db: Pick<Pool, "query">, table: string, row: Row) => db.query(
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(", ")})`,
  Object.values(row));
const makeId = (prefix: string) => newOpaqueId(prefix);

async function seedAccount(db: Pool): Promise<string> {
  const acct = makeId("acct");
  await insert(db, "accounts", { id: acct, handle: acct.slice(0, 24), terms_version: "2026-12-16", declared_adult: true });
  return acct;
}
async function seedFriendship(db: Pool, a: string, b: string): Promise<string> {
  const fshp = makeId("fshp");
  const [account_a, account_b] = [a, b].sort();
  await insert(db, "friendships", { id: fshp, account_a, account_b, since: T0 });
  return fshp;
}
const friendRow = (friendship_id: string, caller: string, callee: string, over: Row = {}): Row => ({
  id: makeId("call"), kind: "friend", friendship_id, caller, callee, state: "ringing",
  created_at: T0, ring_expires_at: at(1), ...over,
});
async function seedPractice(db: Pool, caller: string, callee: string, over: Row = {}): Promise<Row> {
  const reqId = makeId("treq");
  await insert(db, "talk_requests", {
    id: reqId, kind: "practice", requester: caller, recipient: callee, language: "en",
    prompt_id: "practice_together", status: "accepted", idempotency_key: randomUUID(),
    created_at: T0, expires_at: at(5), closed_at: at(0.5),
  });
  const call: Row = {
    id: makeId("call"), kind: "practice", talk_request_id: reqId, caller, callee, state: "accepted",
    created_at: T0, accepted_at: at(0.5), planned_end_at: at(30),
    ...((over.state ?? "accepted") === "accepted" ? { accept_session_digest: DIGEST } : {}), ...over,
  };
  await insert(db, "calls", call);
  return call;
}
const blocked = async (pool: Pool, client: PoolClient) => {
  const { rows: [me] } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
  return () => expect.poll(async () =>
    (await pool.query<{ waits: boolean }>("SELECT cardinality(pg_blocking_pids($1)) > 0 AS waits", [me!.pid])).rows[0]!.waits,
  { interval: 10, timeout: 4000 }).toBe(true);
};
const comparableReply = (r: { statusCode: number; body: string; headers: Record<string, unknown> }) => {
  const headers = { ...r.headers };
  delete headers.date;
  return { statusCode: r.statusCode, body: r.body, headers };
};

describe.skipIf(skipDbTests)("S3a test 1: exclusion constraint and F-T-041-382 shapes on calls", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: Pool;
  beforeAll(async () => { db = await isolatedDatabase(); pool = db.pool; }, 30_000);
  afterAll(async () => { await db?.close(); }, 30_000);

  const pair = async () => [await seedAccount(pool), await seedAccount(pool)] as const;
  const fships = new Map<string, string>();
  const fship = async (a: string, b: string) => {
    const key = [a, b].sort().join(":");
    if (!fships.has(key)) fships.set(key, await seedFriendship(pool, a, b));
    return fships.get(key)!;
  };
  const addFriend = async (caller: string, callee: string, state = "accepted") =>
    insert(pool, "calls", friendRow(await fship(caller, callee), caller, callee, {
      state, ...(state === "accepted" ? { accepted_at: at(0.5), accept_session_digest: DIGEST } : {}),
    }));

  it("refuses one person in two live calls across every role mix, state, and kind, and ignores ended calls", async () => {
    const [a, b, c, d, e] = [await seedAccount(pool), await seedAccount(pool), await seedAccount(pool), await seedAccount(pool), await seedAccount(pool)];
    await addFriend(a, b, "accepted");
    for (const [x, y] of [[a, c], [c, a], [b, c], [c, b], [b, a], [a, b]] as const) {
      const samePair = (x === a && y === b) || (x === b && y === a);
      const expected = samePair ? { code: "23505", constraint: "active_call_pair" } : { code: "23P01", constraint: CONSTRAINT };
      await expect(addFriend(x, y, "ringing")).rejects.toMatchObject(expected);
      await expect(addFriend(x, y, "accepted")).rejects.toMatchObject(expected);
      await expect(seedPractice(pool, x, y, { state: "accepted" })).rejects.toMatchObject(expected);
    }
    await addFriend(a, c, "ended");
    await addFriend(c, d, "ringing");
    await expect(pool.query("UPDATE calls SET state = 'ringing' WHERE caller = $1 AND callee = $2 AND state = 'ended'", [a, c]))
      .rejects.toMatchObject({ code: "23P01", constraint: CONSTRAINT });
    const fde = await fship(d, e);
    const noop = await pool.query(
      `INSERT INTO calls (id, kind, friendship_id, caller, callee, state, created_at, ring_expires_at)
       VALUES ($1, 'friend', $2, $3, $4, 'ringing', $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
      [makeId("call"), fde, d, e, T0, at(1)],
    );
    expect(noop.rowCount).toBe(0);
    await pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
    await addFriend(a, d, "accepted");
    await pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
  });

  it.each(["COMMIT", "ROLLBACK"])("a second insert waits for the first; after %s it is right", async (end) => {
    const [p, q, r] = [await seedAccount(pool), await seedAccount(pool), await seedAccount(pool)];
    const [fpq, frp] = [await fship(p, q), await fship(r, p)];
    const [one, two] = await Promise.all([pool.connect(), pool.connect()]);
    try {
      const waits = await blocked(pool, two);
      await one.query("BEGIN");
      await one.query(
        "INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ringing',$5,$6)",
        [makeId("call"), fpq, p, q, T0, at(1)]);
      const second = two.query(
        "INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ringing',$5,$6) ON CONFLICT DO NOTHING RETURNING id",
        [makeId("call"), frp, r, p, T0, at(1)]);
      await waits();
      await one.query(end);
      expect((await second).rowCount).toBe(end === "COMMIT" ? 0 : 1);
      await pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
    } finally { one.release(); two.release(); }
  });

  it("an insert waits for a transaction that is ending the other call, then succeeds", async () => {
    const [s, t, u] = [await seedAccount(pool), await seedAccount(pool), await seedAccount(pool)];
    await addFriend(s, t, "accepted");
    const ftu = await fship(t, u);
    const [one, two] = await Promise.all([pool.connect(), pool.connect()]);
    try {
      const waits = await blocked(pool, two);
      await one.query("BEGIN");
      await one.query("UPDATE calls SET state = 'ended' WHERE caller = $1 AND state = 'accepted'", [s]);
      const second = two.query(
        "INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ringing',$5,$6) ON CONFLICT DO NOTHING RETURNING id",
        [makeId("call"), ftu, t, u, T0, at(1)]);
      await waits();
      await one.query("COMMIT");
      expect((await second).rowCount).toBe(1);
      await pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
    } finally { one.release(); two.release(); }
  });

  it("a three-person ring gives one call and no deadlock, 20 times", async () => {
    const [x, y, z] = [await seedAccount(pool), await seedAccount(pool), await seedAccount(pool)];
    const pairs = [[x, y, await fship(x, y)], [y, z, await fship(y, z)], [z, x, await fship(z, x)]] as const;
    const clients = await Promise.all([1, 2, 3].map(() => pool.connect()));
    const seen: Record<string, number> = {};
    try {
      for (let round = 0; round < 20; round += 1) {
        const results = await Promise.all(clients.map(async (client, i) => {
          const [caller, callee, friendshipId] = pairs[i]!;
          await client.query("BEGIN");
          try {
            const r = await client.query(
              "INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ringing',$5,$6) ON CONFLICT DO NOTHING RETURNING id",
              [makeId("call"), friendshipId, caller, callee, T0, at(1)]);
            await client.query("COMMIT");
            return r.rowCount === 1 ? "made" : "busy";
          } catch (error) {
            await client.query("ROLLBACK");
            return (error as { code: string }).code;
          }
        }));
        const key = results.sort().join(",");
        seen[key] = (seen[key] ?? 0) + 1;
        await pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
      }
    } finally { for (const client of clients) client.release(); }
    expect(Object.keys(seen)).toEqual(["busy,busy,made"]);
  }, 30_000);

  it("enforces F-T-041-382 shapes on non-friend id, room_sid, and room_nonce and leaves friend rows unchecked", async () => {
    const [a, b] = await pair();
    const f = await fship(a, b);
    await insert(pool, "calls", friendRow(f, a, b, { id: "legacy_friend_id", state: "ended", room_sid: "free text", room_nonce: "bad\n" }));
    const valid = await seedPractice(pool, a, b, { state: "ended", ended_at: at(2), end_kind: "hangup", room_sid: null, room_nonce: null });
    expect(valid.id).toBeTruthy();
    await seedPractice(pool, ...await pair(), {
      state: "ended", ended_at: at(2), end_kind: "hangup",
      room_sid: `RM_${"a".repeat(12)}`, room_nonce: makeId("room"),
    });
    const badPractice = async (constraint: string, over: Row) => {
      const [x, y] = await pair();
      await expect(seedPractice(pool, x, y, { state: "ended", ended_at: at(2), end_kind: "hangup", ...over }))
        .rejects.toMatchObject({ constraint });
    };
    await badPractice("calls_talk_id_shape", { id: "free text" });
    await badPractice("calls_talk_id_shape", { id: `call_${"a".repeat(22)}\n` });
    await badPractice("calls_talk_id_shape", { id: `call_${"a".repeat(21)}` });
    await badPractice("calls_talk_id_shape", { id: `call_${"a".repeat(65)}` });
    await badPractice("calls_talk_room_sid_shape", { room_sid: "free text" });
    await badPractice("calls_talk_room_sid_shape", { room_sid: "RM_abc\n" });
    await badPractice("calls_talk_room_nonce_shape", { room_nonce: "free text" });
    await badPractice("calls_talk_room_nonce_shape", { room_nonce: `room_${"a".repeat(22)}\n` });
    await badPractice("calls_talk_room_nonce_shape", { room_nonce: `room_${"a".repeat(21)}` });
  });
});

async function before027() {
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
  expect(files, "027 migration must exist").toContain(MIGRATION);
  for (const file of files.filter((name) => name < MIGRATION)) {
    await pool.query(await readFile(new URL(file, directory), "utf8"));
    await insert(pool, "schema_migrations", { filename: file });
  }
  return { pool, close };
}

describe.skipIf(skipDbTests)("S3a test 2: migration 027 upgrade", () => {
  it("ends duplicate live calls (accepted over ringing, then newest), queues room_cleanup, and is idempotent", async () => {
    const s = await before027();
    try {
      const [a, b, c, d, e, f, g] = await Promise.all(Array.from({ length: 7 }, () => seedAccount(s.pool)));
      const ab = await seedFriendship(s.pool, a!, b!);
      const bc = await seedFriendship(s.pool, b!, c!);
      const cd = await seedFriendship(s.pool, c!, d!);
      const ef = await seedFriendship(s.pool, e!, f!);
      const fg = await seedFriendship(s.pool, f!, g!);
      const ge = await seedFriendship(s.pool, g!, e!);

      // Chain: A-B accepted (older), B-C accepted (newer -> wins, drops A-B and C-D), C-D ringing.
      const abCall = makeId("call");
      const bcCall = makeId("call");
      const cdCall = makeId("call");
      await insert(s.pool, "calls", friendRow(ab, a!, b!, { id: abCall, state: "accepted", accepted_at: at(1), accept_session_digest: DIGEST }));
      await insert(s.pool, "calls", friendRow(bc, b!, c!, { id: bcCall, state: "accepted", accepted_at: at(2), accept_session_digest: DIGEST }));
      await insert(s.pool, "calls", friendRow(cd, c!, d!, { id: cdCall, state: "ringing", created_at: at(3), ring_expires_at: at(4) }));
      // Triangle: E-F ringing (newest), F-G accepted (wins), G-E accepted (older -> ends legacy).
      const efCall = makeId("call");
      const fgCall = makeId("call");
      const geCall = makeId("call");
      await insert(s.pool, "calls", friendRow(ef, e!, f!, { id: efCall, state: "ringing", created_at: at(5), ring_expires_at: at(6) }));
      await insert(s.pool, "calls", friendRow(fg, f!, g!, { id: fgCall, state: "accepted", accepted_at: at(4), accept_session_digest: DIGEST }));
      await insert(s.pool, "calls", friendRow(ge, g!, e!, { id: geCall, state: "accepted", accepted_at: at(1), accept_session_digest: DIGEST }));
      // Unrelated ended call stays untouched.
      const endedCall = makeId("call");
      await insert(s.pool, "calls", friendRow(ab, a!, b!, { id: endedCall, state: "ended" }));
      // Existing clean-up row on a loser must be reset (stale_sid cleared, retry_at due now, attempts kept).
      await s.pool.query("INSERT INTO room_cleanup (call_id, stale_sid, attempts, retry_at) VALUES ($1, 'RM_old', 7, now() + interval '1 hour')", [abCall]);

      await migrate(s.pool);
      const read = async () => (await s.pool.query<{ id: string; state: string; end_kind: string | null; ended_at: Date | null }>(
        "SELECT id, state, end_kind, ended_at FROM calls ORDER BY id")).rows;
      const byId = Object.fromEntries((await read()).map((r) => [r.id, r]));
      expect(byId[bcCall]!.state).toBe("accepted");
      expect(byId[abCall]).toMatchObject({ state: "ended", end_kind: "legacy" });
      expect(byId[abCall]!.ended_at).not.toBeNull();
      expect(byId[cdCall]).toMatchObject({ state: "expired", end_kind: null, ended_at: null });
      expect(byId[fgCall]!.state).toBe("accepted");
      expect(byId[geCall]).toMatchObject({ state: "ended", end_kind: "legacy" });
      expect(byId[efCall]).toMatchObject({ state: "expired", end_kind: null, ended_at: null });
      expect(byId[endedCall]).toMatchObject({ state: "ended", end_kind: null, ended_at: null });

      const cleanups = (await s.pool.query<{ call_id: string; stale_sid: string | null; attempts: number; due: boolean }>(
        "SELECT call_id, stale_sid, attempts, retry_at <= clock_timestamp() AS due FROM room_cleanup ORDER BY call_id")).rows;
      expect(cleanups.map((r) => r.call_id).sort()).toEqual([abCall, cdCall, efCall, geCall].sort());
      expect(cleanups.find((r) => r.call_id === abCall)).toMatchObject({ stale_sid: null, attempts: 7, due: true });

      const afterFirst = await read();
      await migrate(s.pool);
      expect(await read()).toEqual(afterFirst);
    } finally { await s.close(); }
  }, 60_000);

  it("F-T-041-404: a call being created by the old server while 027 waits is not missed, and nothing deadlocks", async () => {
    const s = await before027();
    const old = await s.pool.connect();
    try {
      const [a, b, c] = await Promise.all([seedAccount(s.pool), seedAccount(s.pool), seedAccount(s.pool)]);
      const [ab, bc] = [await seedFriendship(s.pool, a, b), await seedFriendship(s.pool, b, c)];
      await insert(s.pool, "calls", friendRow(ab, a, b, { state: "ringing", created_at: at(0), ring_expires_at: at(1) }));
      await old.query("BEGIN");
      await old.query("SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND caller = $1 FOR UPDATE", [c]);
      const running = migrate(s.pool);
      await expect.poll(async () => (await s.pool.query("SELECT 1 FROM pg_locks WHERE NOT granted AND mode = 'AccessExclusiveLock' AND relation = 'calls'::regclass")).rowCount, { timeout: 4000 }).toBe(1);
      await old.query(`INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
        VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '1 minute') ON CONFLICT DO NOTHING`, [makeId("call"), bc, b, c]);
      await old.query("COMMIT");
      await running;
      const states = (await s.pool.query<{ state: string }>("SELECT state FROM calls ORDER BY state")).rows.map((r) => r.state);
      expect(states).toEqual(["expired", "ringing"]);
    } finally { old.release(); await s.close(); }
  }, 60_000);
});

describe.skipIf(skipDbTests)("S3a tests 3-5: routes, races, endings, and privacy replies", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  const rooms = new Map<string, { nonce: string; sid: string }>();
  let occupied = true;
  const media: Media = {
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { const sid = `RM_${id}`; rooms.set(id, { nonce, sid }); return sid; },
    occupied: async () => occupied,
    close: async (id) => { rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await suite?.close(); }, 30_000);
  beforeEach(() => { rooms.clear(); occupied = true; s = new PairLockScenario(suite, {}, media); });
  afterEach(async () => { await s.finish(); });

  const post = (role: ReturnType<PairLockScenario["role"]>, user: User, friendshipId: string) =>
    s.send(role, "POST", "/v1/calls", user, { friendshipId });
  const act = (role: ReturnType<PairLockScenario["role"]>, user: User, callId: string, action: string) =>
    s.send(role, "POST", `/v1/calls/${callId}/actions`, user, { callId, action });
  const settings = (user: User, receiveCalls: boolean) =>
    s.send(s.role("setup"), "PUT", "/v1/me/call-settings", user, { receiveCalls, quietHours: null });

  it.each([
    ["friend", "caller", "COMMIT"], ["friend", "callee", "COMMIT"],
    ["friend", "caller", "ROLLBACK"], ["friend", "callee", "ROLLBACK"],
    ["caller", "caller", "COMMIT"], ["caller", "callee", "COMMIT"],
    ["caller", "caller", "ROLLBACK"], ["caller", "callee", "ROLLBACK"],
  ] as const)("test 3: %s busy as %s of held call; %s gives the right reply", async (who, heldRole, end) => {
    const [a, b, c] = await s.users(3);
    const ab = await s.callEnabled(a!, b!);
    const heldFshp = await s.callEnabled(who === "friend" ? b! : a!, c!);
    const shared = who === "friend" ? b! : a!;
    const [heldCaller, heldCallee] = heldRole === "caller" ? [shared, c!] : [c!, shared];
    let offReply: Awaited<ReturnType<typeof post>> | undefined;
    if (who === "friend" && end === "COMMIT") {
      expect((await settings(b!, false)).statusCode).toBe(200);
      offReply = await post(s.role("setup"), a!, ab);
      expect(offReply.statusCode).toBe(409);
      expect((await settings(b!, true)).statusCode).toBe(200);
    }
    const holder = s.role("holder");
    const caller = s.role("caller");
    const client = await holder.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1,$2,$3,$4,'ringing',clock_timestamp(),clock_timestamp()+interval '1 minute')",
        [makeId("call"), heldFshp, heldCaller.accountId, heldCallee.accountId],
      );
      const parked = await s.park(caller, () => post(caller, a!, ab), holder);
      await client.query(end);
      const res = await parked.promise;
      if (end === "ROLLBACK") {
        expect(res.statusCode).toBe(201);
      } else if (who === "friend") {
        expect(comparableReply(res)).toEqual(comparableReply(offReply!));
      } else {
        expect(res.statusCode).toBe(409);
        expect(res.json()).toEqual({ error: "conflict" });
      }
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  });

  it("test 3b: three-person circle released together yields one 201, two 409, no 40P01", async () => {
    const [a, b, c] = await s.users(3);
    const [ab, bc, ca] = [await s.callEnabled(a!, b!), await s.callEnabled(b!, c!), await s.callEnabled(c!, a!)];
    const gate = await s.hold(s.role("gate"), [tableLock("calls")]);
    const [ra, rb, rc] = [s.role("ra"), s.role("rb"), s.role("rc")];
    const [ha, hb, hc] = await Promise.all([
      s.park(ra, () => post(ra, a!, ab), s.role("gate")),
      s.park(rb, () => post(rb, b!, bc), s.role("gate")),
      s.park(rc, () => post(rc, c!, ca), s.role("gate")),
    ]);
    await gate.release();
    const responses = await Promise.all([ha.promise, hb.promise, hc.promise]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
  });

  it("test 4a: cancel, decline, hang-up, and ring expiry free both people for a third", async () => {
    const [a, b, c] = await s.users(3);
    const [ab, bc] = [await s.callEnabled(a!, b!), await s.callEnabled(b!, c!)];
    const setup = s.role("setup");
    const assertFree = async () => {
      const r = await post(setup, b!, bc);
      expect({ status: r.statusCode, body: r.json() }).toEqual({ status: 201, body: expect.any(Object) });
      expect((await act(setup, b!, (r.json() as { id: string }).id, "cancel")).statusCode).toBe(200);
    };

    // cancel
    let call = (await post(setup, a!, ab)).json() as { id: string };
    expect((await act(setup, a!, call.id, "cancel")).statusCode).toBe(200);
    await assertFree();
    // decline
    call = (await post(setup, a!, ab)).json() as { id: string };
    expect((await act(setup, b!, call.id, "decline")).statusCode).toBe(200);
    await assertFree();
    // hang-up
    call = (await post(setup, a!, ab)).json() as { id: string };
    expect((await act(setup, b!, call.id, "accept")).statusCode).toBe(200);
    expect((await act(setup, a!, call.id, "end")).statusCode).toBe(200);
    await assertFree();
    // ring expiry by sweep
    call = (await post(setup, a!, ab)).json() as { id: string };
    expect(call.id).toBeTruthy();
    await suite.pool.query("UPDATE calls SET created_at = clock_timestamp() - interval '2 minutes', ring_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [call.id]);
    await expect.poll(async () => {
      await expireRingingCalls({ pool: suite.pool, config: suite.config, delivery: { event: () => undefined, standard: () => undefined, voip: () => undefined }, media } as never);
      return (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]?.state;
    }, { interval: 15, timeout: 4000 }).toBe("expired");
    await assertFree();
    // ring expiry by action
    call = (await post(setup, a!, ab)).json() as { id: string };
    await suite.pool.query("UPDATE calls SET created_at = clock_timestamp() - interval '2 minutes', ring_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [call.id]);
    expect((await act(setup, b!, call.id, "accept")).statusCode).toBe(409);
    await assertFree();
  });

  it("test 4b: replacement, deadline, and block free both people for a third", async () => {
    const [a, b, c] = await s.users(3);
    const [ab, bc] = [await s.callEnabled(a!, b!), await s.callEnabled(b!, c!)];
    const setup = s.role("setup");
    const assertFree = async () => {
      const r = await post(setup, b!, bc);
      expect({ status: r.statusCode, body: r.json() }).toEqual({ status: 201, body: expect.any(Object) });
      expect((await act(setup, b!, (r.json() as { id: string }).id, "cancel")).statusCode).toBe(200);
    };
    // replacement (empty room)
    let call = (await post(setup, a!, ab)).json() as { id: string };
    expect((await act(setup, b!, call.id, "accept")).statusCode).toBe(200);
    occupied = false;
    const replaced = await post(setup, a!, ab);
    expect(replaced.statusCode).toBe(201);
    expect((await act(setup, a!, (replaced.json() as { id: string }).id, "cancel")).statusCode).toBe(200);
    await assertFree();
    // deadline (expireCall via GET/action)
    call = (await post(setup, a!, ab)).json() as { id: string };
    expect((await act(setup, b!, call.id, "accept")).statusCode).toBe(200);
    await suite.pool.query("UPDATE calls SET accepted_at = clock_timestamp() - interval '3 days', accept_session_digest = NULL WHERE id = $1", [call.id]);
    const expiredEnd = await act(setup, a!, call.id, "end");
    expect({ status: expiredEnd.statusCode, body: expiredEnd.json() }).toEqual({ status: 200, body: expect.any(Object) });
    await assertFree();
    // block
    call = (await post(setup, a!, ab)).json() as { id: string };
    expect((await act(setup, b!, call.id, "accept")).statusCode).toBe(200);
    expect((await s.send(setup, "POST", "/v1/blocks", a!, { accountId: b!.accountId })).statusCode).toBe(204);
    expect((await post(setup, b!, bc)).statusCode).toBe(201);
  });

  it("test 5: busy friend matches receiveCalls:false verbatim (status, body, headers), own busy is conflict, practice call untouched", async () => {
    const [a, b, c] = await s.users(3);
    const [ab, bc] = [await s.callEnabled(a!, b!), await s.callEnabled(b!, c!)];
    const setup = s.role("setup");

    expect((await settings(b!, false)).statusCode).toBe(200);
    const offReply = await post(setup, a!, ab);
    expect(offReply.statusCode).toBe(409);
    expect(offReply.json()).toEqual({ error: "receiving_off" });
    expect((await settings(b!, true)).statusCode).toBe(200);

    // Friend B is busy with C -> A gets identical receiving_off reply.
    const bcCall = (await post(setup, b!, bc)).json() as { id: string };
    const busyFriend = await post(setup, a!, ab);
    expect(comparableReply(busyFriend)).toEqual(comparableReply(offReply));
    // Caller B is busy -> B gets conflict, even if A is also busy.
    const ownBusy = await post(setup, b!, ab);
    expect(ownBusy.statusCode).toBe(409);
    expect(ownBusy.json()).toEqual({ error: "conflict" });
    await act(setup, b!, bcCall.id, "cancel");

    // Practice call between A and B: A calling B gets conflict (own state), NOT probed or ended.
    const practice = await seedPractice(suite.pool, a!.accountId, b!.accountId);
    const againstPractice = await post(setup, a!, ab);
    expect(againstPractice.statusCode).toBe(409);
    expect(againstPractice.json()).toEqual({ error: "conflict" });
    const row = (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [practice.id as string])).rows[0];
    expect(row?.state).toBe("accepted");
  });

  it("F-T-041-403: a caller never waits behind the busy friend's own call", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, bc] = [await s.callEnabled(a, b), await s.callEnabled(b, c)];
    expect((await post(s.role("setup"), b, bc)).statusCode).toBe(201);
    await s.hold(s.role("room"), [["UPDATE calls SET room_retry_at = clock_timestamp() WHERE friendship_id = $1", [bc]]]);
    const caller = s.role("caller");
    const verdict = await s.observe(caller, s.role("room"), () => post(caller, a, ab));
    expect(verdict.kind).toBe("completed");
  });
});
