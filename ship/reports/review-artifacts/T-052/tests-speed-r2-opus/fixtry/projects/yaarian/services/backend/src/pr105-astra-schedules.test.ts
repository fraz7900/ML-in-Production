import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { AccessToken } from "livekit-server-sdk";
import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createWorld, insertJoin, joinedEvent } from "./join-fixtures.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { drainDetached, joinChecker, JoinCheckError } from "./rooms/join-check.js";
import type { Services } from "./services.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { if (!skipDbTests) db = await isolatedDatabase(); }, 15000);
afterAll(async () => { await db?.close(); }, 15000);

async function send(app: ReturnType<typeof buildWebhookApp>, event: object) {
  const payload = JSON.stringify(event);
  const jwt = new AccessToken(db.config.LIVEKIT_API_KEY, db.config.LIVEKIT_API_SECRET, { ttl: 60 });
  jwt.sha256 = createHash("sha256").update(payload).digest("base64");
  return (await app.inject({ method: "POST", url: "/internal/livekit", payload,
    headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } })).statusCode;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

it.skipIf(skipDbTests)("1301 verified intake cannot wait forever for the COMMIT reply", async () => {
  const w = await createWorld(db.pool);
  const release = deferred();
  const sent = deferred();
  const pool = { connect: async () => ({
    query: async (sql: string) => {
      if (sql === "COMMIT") { sent.resolve(); await release.promise; }
      return { rows: [] };
    }, release() {},
  }) } as unknown as Pool;
  let removals = 0;
  const app = buildWebhookApp({ pool, config: db.config, check: async () => "allowed",
    failClosed: async () => { removals++; } });
  const response = send(app, joinedEvent(w, "PA_wait"));
  try {
    await sent.promise;
    const result = await Promise.race([response, delay(15000, "waiting")]);
    expect([result, removals]).toEqual([503, 1]);
  } finally {
    release.resolve();
    await response;
    await app.close();
  }
}, 21000);

it.skipIf(skipDbTests)("1305 COMMIT reply observed past Dc before timer delivery is late", async () => {
  let now = 0;
  let committed = false;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const pool = { connect: async () => ({
    query: async (sql: string) => {
      if (sql.includes("FROM livekit_inbox")) return { rows: [
        { event_id: "EV_clock", kind: "participant_joined", work: "check", room_name: "no_call" },
      ] };
      // The combined read of call and reference always returns one row; this name is not ours.
      if (sql.trim().startsWith("SELECT c.room_nonce")) return { rows: [{ state: null, known: false }] };
      // Simulate a poll callback delayed beyond the absolute deadline. No timer callback yet.
      if (sql === "COMMIT") { now += 2001; committed = true; }
      return { rows: [] };
    }, release() {},
  }) } as unknown as Pool;
  try {
    const result = await joinChecker({ pool, config: db.config } as Services).check("EV_clock")
      .catch((error: unknown) => error);
    expect(committed).toBe(true);
    expect(result).toBeInstanceOf(JoinCheckError);
  } finally { clock.mockRestore(); }
});

it.skipIf(skipDbTests)("AT-intake-late: a late successful intake starts no decision", async () => {
  const w = await createWorld(db.pool);
  const event = joinedEvent(w, "PA_late_intake");
  await db.pool.query(`CREATE FUNCTION hold_intake_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(0.75); RETURN NEW; END $$`);
  await db.pool.query(`CREATE CONSTRAINT TRIGGER hold_intake_commit AFTER INSERT ON livekit_inbox
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hold_intake_commit()`);
  const check = vi.fn(async () => "allowed" as const);
  const failClosed = vi.fn(async () => {});
  const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 250 };
  const app = buildWebhookApp({ pool: db.pool, config, check, failClosed });
  const saved = () => db.pool.query("SELECT state, work FROM livekit_inbox WHERE event_id = $1", [event.id]);
  try {
    expect(await send(app, event)).toBe(503);
    expect((await saved()).rows).toEqual([]);
    await expect.poll(async () => (await saved()).rows).toEqual([{ state: "pending", work: "check" }]);
    expect(check).not.toHaveBeenCalled();
    expect(failClosed).toHaveBeenCalledOnce();
  } finally {
    await app.close();
    await db.pool.query("DROP TRIGGER hold_intake_commit ON livekit_inbox");
  }
});

it.skipIf(skipDbTests)("1302 failed intake and failed upsert followed by duplicate rollback retain retry work", async () => {
  const w = await createWorld(db.pool);
  const event = joinedEvent(w, "PA_pending");
  const holder = await db.pool.connect();
  const media = { rooms: async () => [{ name: w.id, sid: w.sid, metadata: w.nonce }],
    participants: async () => { throw new Error("temporarily unavailable"); } };
  const svc = { pool: db.pool, config: db.config, media, warnRoomCleanup() {} } as unknown as Services;
  const app = buildWebhookApp({ pool: db.pool, config: db.config, ...joinChecker(svc) });
  try {
    await holder.query("BEGIN");
    await holder.query(`INSERT INTO livekit_inbox (event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid)
      VALUES ($1,'participant_joined',1,$2,$3,$4,$5)`, [event.id,w.id,w.sid,w.identity.callee,"PA_pending"]);
    expect(await send(app, event)).toBe(503);
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
    await app.close();
  }
  await expect.poll(async () => (await db.pool.query(
    "SELECT state,work FROM livekit_inbox WHERE event_id=$1", [event.id])).rows,
  { timeout: 3500 }).toEqual([{state:"pending",work:"remove"}]);
}, 15000);

it.skipIf(skipDbTests)("1304 S0 K+ can precede a winning S K+ at the attempts threshold", async () => {
  const w = await createWorld(db.pool);
  const item = await insertJoin(db.pool, w);
  const target = { ...item, roomName: w.id, roomSid: w.sid, identity: w.identity.callee };
  let warnings = 0;
  const svc = { pool: db.pool, config: { ...db.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 2 },
    media: { rooms: async () => { throw new Error("unavailable"); } },
    warnRoomCleanup() { warnings++; } } as unknown as Services;
  const { failClosed } = joinChecker(svc);
  await failClosed(target);
  expect(warnings).toBe(0);
  await failClosed(target);
  expect(warnings).toBe(1);
});

it.skipIf(skipDbTests)("AT-intake-late: a failed intake and U are recovered by retention", async () => {
  const w = await createWorld(db.pool);
  const event = joinedEvent(w, "PA_failed_intake");
  await db.pool.query("CREATE SEQUENCE intake_failures");
  await db.pool.query(`CREATE FUNCTION fail_two_inserts() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF nextval('intake_failures') <= 2 THEN RAISE EXCEPTION 'unavailable'; END IF; RETURN NEW; END $$`);
  await db.pool.query(`CREATE CONSTRAINT TRIGGER fail_two_inserts AFTER INSERT ON livekit_inbox
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_two_inserts()`);
  const svc = { pool: db.pool, config: db.config, media: { rooms: async () => { throw new Error("unavailable"); } },
    warnRoomCleanup() {} } as unknown as Services;
  const check = vi.fn(async () => "allowed" as const);
  const app = buildWebhookApp({ pool: db.pool, config: db.config, ...joinChecker(svc), check });
  try {
    expect(await send(app, event)).toBe(503);
    expect(check).not.toHaveBeenCalled();
  } finally {
    await app.close();
    await db.pool.query("DROP TRIGGER fail_two_inserts ON livekit_inbox");
  }
  expect((await db.pool.query("SELECT state, work FROM livekit_inbox WHERE event_id = $1", [event.id])).rows)
    .toEqual([{ state: "pending", work: "remove" }]);
});

it.skipIf(skipDbTests)("AT-removal-deadline: a silent participant list is bounded and postponed", async () => {
  const w = await createWorld(db.pool);
  const item = await insertJoin(db.pool, w);
  await db.pool.query("UPDATE livekit_inbox SET work = 'remove' WHERE event_id = $1", [item.id]);
  const reply = deferred();
  const remove = vi.fn();
  const svc = { pool: db.pool, config: db.config, media: {
    rooms: async () => [{ name: w.id, sid: w.sid, metadata: w.nonce }],
    participants: async () => { await reply.promise; return [{ identity: w.identity.callee, sid: item.participantSid }]; },
    remove,
  } } as unknown as Services;
  const result = joinChecker(svc).check(item.id);
  try {
    expect(await Promise.race([result, delay(7500, "waiting")])).toBe("denied");
    expect(remove).not.toHaveBeenCalled();
    expect((await db.pool.query("SELECT state, work, attempts FROM livekit_inbox WHERE event_id = $1", [item.id])).rows)
      .toEqual([{ state: "pending", work: "remove", attempts: 1 }]);
  } finally {
    reply.resolve();
    await result;
    await drainDetached(svc);
  }
}, 9500);

it.skipIf(skipDbTests)("F-T-019-1501 R10 retry queues a fresh check for a replacement SID", async () => {
  const w = await createWorld(db.pool);
  const event = joinedEvent(w, "PA_old");
  let online = false;
  const pool = { connect: async () => {
    if (!online) throw new Error("unavailable");
    return db.pool.connect();
  } } as unknown as Pool;
  const participants = vi.fn(async () => [{ identity: w.identity.callee, sid: "PA_new" }]);
  const svc = { pool, config: db.config, warnRoomCleanup() {}, media: {
    rooms: async () => {
      if (!online) throw new Error("unavailable");
      return [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    }, participants,
  } } as unknown as Services;
  const alerts: number[] = [];
  const retries = joinChecker(svc).createRemovalRetries((count) => alerts.push(count));
  try {
    await retries.failClosed({ id: event.id, roomName: w.id, roomSid: w.sid,
      identity: w.identity.callee, participantSid: "PA_old" });
    expect(alerts).toEqual([1]);
    online = true;
    await expect.poll(() => participants.mock.calls.length, { timeout: 3000 }).toBe(1);
  } finally {
    await retries.close();
  }
  expect(alerts).toEqual([1]);
  expect((await db.pool.query(
    "SELECT state, work, participant_sid FROM livekit_inbox WHERE room_sid=$1", [w.sid])).rows)
    .toEqual([{ state: "pending", work: "check", participant_sid: "PA_new" }]);
}, 8000);
