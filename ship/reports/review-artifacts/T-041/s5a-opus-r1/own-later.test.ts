// REVIEW T-041 S5a, points 4 to 6: the talk requests a block may touch, `later` as the coming loop will use it, and import order.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { endLiveCall } from "../../projects/yaarian/services/backend/src/calls/end.js";
import { lockCall } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { change, Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { PairLockScenario, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { roomStub } from "../../projects/yaarian/services/backend/src/test-room-media.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { seedPracticeCall } from "../../projects/yaarian/services/backend/src/test-practice-call.js";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend";
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
const stub = roomStub();
let asked = 0;
const media = { ...stub.media, close: async (id: string) => { asked += 1; stub.rooms.delete(id); }, probe: async (id: string) => { asked += 1; return stub.rooms.get(id) ?? null; } };
beforeAll(async () => { suite = await isolatedDatabase(); s = new PairLockScenario(suite, { CALL_RING_TIMEOUT_SECONDS: 60 }, media); });
afterAll(async () => { await s.finish(); await suite.close(); });

const talk = async (from: User, to: User, minutesOld: number) => {
  const id = newOpaqueId("treq");
  await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
    VALUES ($1,'practice',$2,$3,'en','practice_short',$4, now() - $5 * interval '1 minute', now() - $5 * interval '1 minute' + interval '5 minutes')`,
  [id, from.accountId, to.accountId, randomUUID(), minutesOld]);
  return id;
};
const status = async (id: string) => (await suite.pool.query("SELECT status FROM talk_requests WHERE id = $1", [id])).rows[0].status as string;

test("a block closes the open talk request of this pair, whoever asked, and nobody else's", async () => {
  for (const blockerAsked of [true, false]) {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const mine = await talk(blockerAsked ? a : b, blockerAsked ? b : a, 1);
    const others = [await talk(a, c, 1), await talk(c, b, 1)];
    expect((await s.send(s.role("setup"), "POST", "/v1/blocks", a, { accountId: b.accountId })).statusCode).toBe(204);
    expect([await status(mine), ...await Promise.all(others.map(status))]).toEqual(["withdrawn_block", "pending", "pending"]);
  }
});

test("a request created in the future (a clock that stepped back) does not make the block fail", async () => {
  const [a, b] = await s.users(2) as [User, User];
  const id = await talk(b, a, -2);
  expect((await s.send(s.role("setup"), "POST", "/v1/blocks", a, { accountId: b.accountId })).statusCode).toBe(204);
  expect(await status(id)).toBe("withdrawn_block");
});

test("later: the pass asks LiveKit nothing, also for a call past its time or with a stale-room repair queued; the maintenance pass closes the room", async () => {
  for (const state of ["live", "over", "repair queued"] as const) {
    const [a, b] = await s.users(2) as [User, User];
    const sid = `RM_${randomUUID()}`;
    const nonce = `room_${randomUUID()}`;
    const { callId } = await seedPracticeCall(suite.pool, a.accountId, b.accountId, { roomReadyAt: new Date(), roomNonce: nonce, roomSid: sid,
      ...(state === "over" ? { createdAt: new Date(Date.now() - 1_800_000), acceptedAt: new Date(Date.now() - 1_799_000), plannedEndAt: new Date(Date.now() - 10) } : {}) });
    stub.rooms.set(callId, { nonce, sid });
    if (state === "repair queued") {
      await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid, retry_at) VALUES ($1, 'RM_other', now() + interval '1 hour')", [callId]);
    }
    const services = { pool: suite.pool, config: suite.config, media, delivery: new Delivery(undefined), warnRoomCleanup: () => undefined } as never;
    asked = 0;
    await change(suite.pool, async (db, deliver) => {
      await db.query("SET LOCAL lock_timeout = 250");
      const locked = (await lockCall(db, callId, undefined, true))!;
      await endLiveCall(db, deliver, services, locked.call, locked.now, { cause: "staff", by: a.accountId, closeRoom: "later" });
    });
    expect([state, asked]).toEqual([state, 0]);
    expect((await suite.pool.query("SELECT state, end_kind FROM calls WHERE id = $1", [callId])).rows[0])
      .toEqual({ state: "ended", end_kind: state === "over" ? "time_up" : "staff" });
    await retryRoomCleanup(services);
    expect(stub.rooms.has(callId), `${state}: room closed by the next pass`).toBe(false);
    expect((await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId])).rowCount).toBe(0);
  }
});

test("each file of the circle can be loaded first", () => {
  for (const first of ["calls/end.ts", "calls/routes.ts", "safety/routes.ts", "calls/terminal.ts", "rooms/eligibility.ts", "rooms/join-check.ts", "rooms/occupancy.ts", "app.ts"]) {
    const run = spawnSync("npx", ["tsx", "--eval", `import("${BACKEND}/src/${first}").then(async () => { const e = await import("${BACKEND}/src/calls/end.ts"); const r = await import("${BACKEND}/src/calls/routes.ts"); if (typeof e.endLiveCall !== "function" || typeof r.expireCall !== "function") throw new Error("missing"); console.log("ok"); process.exit(0); })`],
      { cwd: BACKEND, encoding: "utf8" });
    expect([first, run.stdout.trim(), run.stderr.slice(0, 300)]).toEqual([first, "ok", ""]);
  }
});
