// Copy to services/backend/src on #104. Run vitest run src/pr105-astra-schedules.test.ts with compose.
// Cases 1303 and 1304 are passing counterexamples to proposed oracles.
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { AccessToken } from "livekit-server-sdk";
import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createWorld, insertJoin, joinedEvent } from "./join-fixtures.js";
import { isolatedDatabase } from "./test-db.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { joinChecker, JoinCheckError } from "./rooms/join-check.js";
import type { Services } from "./services.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); }, 15000);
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

it("1301 verified intake cannot wait forever for the COMMIT reply", async () => {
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

it("1302 failed intake and failed upsert followed by duplicate rollback retain retry work", async () => {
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

it("1303 a late denial followed by a successful fallback list can end done", async () => {
  const w = await createWorld(db.pool, "ended");
  const item = await insertJoin(db.pool, w);
  const decision = await db.pool.connect();
  const svc = { pool: db.pool, config: db.config, media: { rooms: async () => [] } } as unknown as Services;
  try {
    await decision.query("BEGIN");
    await decision.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [w.id]);
    await decision.query("UPDATE livekit_inbox SET work='remove' WHERE event_id=$1", [item.id]);
    // Dc has fired. The real failClosed sees absence and tries to complete while the row is locked.
    const fallback = joinChecker(svc).failClosed({ ...item, roomName:w.id, roomSid:w.sid, identity:w.identity.callee });
    await delay(100);
    await decision.query("COMMIT");
    await fallback;
    expect((await db.pool.query("SELECT state FROM livekit_inbox WHERE event_id=$1", [item.id])).rows)
      .toEqual([{state:"done"}]);
  } finally {
    await decision.query("ROLLBACK");
    decision.release();
  }
});

it("1304 S0 K+ can precede a winning S K+ at the attempts threshold", async () => {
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

it("1305 COMMIT reply observed past Dc before timer delivery is late", async () => {
  let now = 0;
  let committed = false;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const pool = { connect: async () => ({
    query: async (sql: string) => {
      if (sql.includes("FROM livekit_inbox")) return { rows: [
        { event_id: "EV_clock", kind: "participant_joined", work: "check", room_name: "no_call" },
      ] };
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
