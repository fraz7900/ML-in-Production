// Fresh Opus, T-052 S5, questions 2, 3 and 4: the step against everything that works on a room. A LiveKit stub with real rooms
// and people in them; real connections; at the end no room, no pending row, no clean-up may be left.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { expireRingingCalls } from "@src/calls/routes.js";
import { Delivery } from "@src/delivery.js";
import { postSigned } from "@src/join-fixtures.js";
import { RateLimiter } from "@src/limits.js";
import { drainDetached, joinChecker, retryInbox } from "@src/rooms/join-check.js";
import type { Media } from "@src/rooms/media.js";
import { retryRoomCleanup } from "@src/rooms/media.js";
import { sweepPass } from "@src/rooms/sweep.js";
import { buildWebhookApp } from "@src/rooms/webhook.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import type { Services } from "@src/services.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

type Seat = { identity: string; sid: string };
const rooms = new Map<string, { sid: string; metadata: string; seats: Seat[] }>();
let down = false;
let gate: { at: keyof Media; reached: () => void; go: Promise<void> } | undefined;
const pass = async (at: keyof Media) => {
  if (down) throw new Error("LiveKit is down");
  if (gate?.at === at) { const mine = gate; gate = undefined; mine.reached(); await mine.go; }
};
const media: Media = {
  probe: async (id) => { await pass("probe"); const room = rooms.get(id); return room ? { nonce: room.metadata, sid: room.sid } : null; },
  open: async (id, nonce) => { await pass("open"); const sid = `RM_${randomUUID()}`; rooms.set(id, { sid, metadata: nonce, seats: [] }); return sid; },
  occupied: async (id) => (rooms.get(id)?.seats.length ?? 0) > 0,
  close: async (id) => { await pass("close"); rooms.delete(id); },
  rooms: async (names) => { const list = [...rooms].map(([name, room]) => ({ name, sid: room.sid, metadata: room.metadata }))
    .filter(({ name }) => names.length === 0 || names.includes(name)); await pass("rooms"); return list; },
  participants: async (id) => { await pass("participants"); return rooms.get(id)?.seats ?? []; },
  remove: async (id, identity) => { const room = rooms.get(id); if (room) room.seats = room.seats.filter((seat) => seat.identity !== identity); },
};
// Parks the next call of `at` in the stub; `reached` when something waits there.
function park(at: keyof Media) {
  let reached!: () => void, go!: () => void;
  const waiting = new Promise<void>((resolve) => { reached = resolve; });
  gate = { at, reached, go: new Promise<void>((resolve) => { go = resolve; }) };
  return { waiting, go };
}

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let on: Services;
let web: ReturnType<typeof buildWebhookApp>;
let pool: Pool;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  pool = suite.pool;
  const config = { ...suite.config, FRIEND_CALLS_ENABLED: true };
  app = buildApp({ ...suite, media, config });
  people = callPeople(app, pool);
  on = { ...suite, config, media, delivery: new Delivery(undefined), rate: {} as Services["rate"], warnRoomCleanup: () => undefined };
  web = buildWebhookApp({ ...on, ...joinChecker(on) });
  await web.listen({ host: "127.0.0.1", port: 0 });
});
beforeEach(() => { rooms.clear(); down = false; gate = undefined; });
afterAll(async () => { try { await web?.close(); await app?.close(); } finally { await suite?.close(); } });

const now = "clock_timestamp()";
const over = async (friendship: string) => {
  await pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [friendship]);
  await pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
};
const count = async (sql: string, id: string) => (await pool.query(sql, [id])).rowCount;
const state = async (id: string) => ({ call: await count("SELECT 1 FROM calls WHERE id = $1", id), ref: await count("SELECT 1 FROM call_refs WHERE id = $1", id),
  parts: await count("SELECT 1 FROM call_participants WHERE call_id = $1", id), cleanup: await count("SELECT 1 FROM room_cleanup WHERE call_id = $1", id),
  provisioning: await count("SELECT 1 FROM room_provisioning WHERE call_id = $1", id),
  inbox: await count("SELECT 1 FROM livekit_inbox WHERE room_name = $1 AND state = 'pending'", id), room: rooms.has(id) });
const GONE = { call: 0, ref: 1, parts: 0, cleanup: 0, provisioning: 0, inbox: 0, room: false };
// What the timers of the server do again and again; the pauses are taken away.
async function settle() {
  for (let turn = 0; turn < 4; turn++) {
    await drainDetached(on);
    await pool.query(`UPDATE room_cleanup SET retry_at = ${now}`);
    await pool.query(`UPDATE livekit_inbox SET retry_at = ${now} WHERE state = 'pending'`);
    await retryInbox(on);
    await retryRoomCleanup(on);
  }
}
// An ended call without room work, its room made again behind the server's back with one person in it.
async function endedWithRoom() {
  const call = await people.friendCall("accepted");
  expect((await people.action(call.caller, call.id, "end")).statusCode).toBe(200);
  await settle();
  await over(call.friendshipId!);
  const seat = { identity: "cp_late", sid: `PA_${randomUUID()}` };
  await pool.query("INSERT INTO call_participants (call_id, account_id, identity) VALUES ($1,$2,'cp_late') ON CONFLICT DO NOTHING", [call.id, call.caller.accountId]);
  rooms.set(call.id, { sid: `RM_${randomUUID()}`, metadata: "", seats: [seat] });
  const room = { name: call.id, sid: rooms.get(call.id)!.sid, metadata: "" };
  const event = (kind: string) => ({ id: `EV_${randomUUID()}`, event: kind, createdAt: Math.floor(Date.now() / 1000), room,
    ...(kind === "room_started" ? {} : { participant: { identity: seat.identity, sid: seat.sid } }) });
  return { ...call, event, step: () => eraseCallStep(pool, call.friendshipId!), room, seat };
}
const post = (event: object) => postSigned((web.server.address() as AddressInfo).port, event);
const stored = (id: string) => expect.poll(() => count("SELECT 1 FROM livekit_inbox WHERE event_id = $1", id), { interval: 3 }).toBe(1);

const kinds = ["room_started", "participant_joined"] as const;
it.each(kinds)("webhook %s after the erasing", async (kind) => {
  const call = await endedWithRoom();
  expect(await call.step()).toEqual({ status: "deleted_batch", deleted: 1 });
  expect((await post(call.event(kind))).status).toBe(204);
  await settle();
  expect(await state(call.id)).toEqual(GONE);
});
it.each(kinds)("webhook %s stored, not committed, while the whole step runs", async (kind) => {
  const call = await endedWithRoom();
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
      VALUES ($1, $2, 1, $3, $4, $5, $6)`, [`EV_${randomUUID()}`, kind, call.id, call.room.sid,
      kind === "room_started" ? null : call.seat.identity, kind === "room_started" ? null : call.seat.sid]);
    expect(await call.step()).toEqual({ status: "deleted_batch", deleted: 1 });
    await db.query("COMMIT");
  } finally { db.release(); }
  await settle();
  expect(await state(call.id)).toEqual(GONE);
});
it.each(kinds)("webhook %s arrives while the step waits between its choice and its DELETE", async (kind) => {
  const call = await endedWithRoom();
  const event = call.event(kind);
  let sent: ReturnType<typeof post> | undefined;
  const first = await people.whileHeld((db) => db.query("SELECT 1 FROM call_participants WHERE call_id = $1 FOR UPDATE", [call.id]),
    call.step, async () => { sent = post(event); await stored(event.id); });
  expect(first).toEqual({ status: "waits_for_room", deleted: 0 });
  expect((await sent)!.status).toBe(204);
  expect((await state(call.id)).call).toBe(1);
  await settle();
  expect(await call.step()).toEqual({ status: "deleted_batch", deleted: 1 });
  expect(await state(call.id)).toEqual(GONE);
});
it("a join check that has asked LiveKit and not decided yet", async () => {
  const call = await endedWithRoom();
  const held = park("probe");
  const parkedAlso = park("rooms");
  const sent = post(call.event("participant_joined"));
  await Promise.race([held.waiting, parkedAlso.waiting]);
  expect(await call.step()).toEqual({ status: "waits_for_room", deleted: 0 });
  held.go(); parkedAlso.go();
  await sent;
  await settle();
  expect(await call.step()).toEqual({ status: "deleted_batch", deleted: 1 });
  expect(await state(call.id)).toEqual(GONE);
});
it("a sweep that has listed the room, then the erasing, then the sweep goes on", async () => {
  const call = await endedWithRoom();
  const held = park("rooms");
  const sweep = sweepPass(on);
  await held.waiting;
  expect(await call.step()).toEqual({ status: "deleted_batch", deleted: 1 });
  held.go();
  await sweep;
  await settle();
  expect(await state(call.id)).toEqual(GONE);
});
it("a clean-up in the middle of its request to LiveKit holds the call's row: the step answers at once", async () => {
  const call = await endedWithRoom();
  await pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [call.id]);
  const held = park("close");
  const running = retryRoomCleanup(on);
  await held.waiting;
  const began = performance.now();
  expect(await call.step()).toEqual({ status: "waits_for_room", deleted: 0 });
  const ms = performance.now() - began;
  held.go();
  await running;
  expect(ms).toBeLessThan(240);
  expect(await call.step()).toEqual({ status: "deleted_batch", deleted: 1 });
  expect(await state(call.id)).toEqual(GONE);
});

// Question 3: every way real code ends a friend call, with LiveKit down and the server gone right after (no second try).
const ends: Record<string, (call: { id: string; caller: Person; callee: Person }) => Promise<unknown>> = {
  end: (call) => people.action(call.caller, call.id, "end"),
  block: (call) => people.block(call.callee, call.caller),
  "delete account": (call) => people.send("DELETE", "/v1/account", call.caller),
  decline: (call) => people.action(call.callee, call.id, "decline"),
  cancel: (call) => people.action(call.caller, call.id, "cancel"),
  "ring runs out": async (call) => { await people.ringOut(pool, call.id);
    // The loop skips a row that the ring's own delivery still holds, and comes again.
    await expect.poll(async () => { await expireRingingCalls(on); return count("SELECT 1 FROM calls WHERE id = $1 AND state = 'expired'", call.id); }).toBe(1); },
};
it.each(Object.keys(ends))("LiveKit is down at the end: %s", async (name) => {
  const ringing = ["decline", "cancel", "ring runs out"].includes(name);
  const call = await people.friendCall(ringing ? "ringing" : "accepted");
  expect(rooms.has(call.id)).toBe(!ringing);
  down = true;
  await ends[name]!(call);
  await drainDetached(on);
  await over(call.friendshipId!);
  const before = await state(call.id);
  if (name === "ring runs out") console.log('NOTE row', JSON.stringify((await pool.query('SELECT state, kind, created_at, ring_expires_at, clock_timestamp() AS now FROM calls WHERE id = $1', [call.id])).rows));
  const during = await eraseCallStep(pool, call.friendshipId!);
  console.log(`NOTE ${name}: ${JSON.stringify(before)} -> ${JSON.stringify(during)}`);
  if (before.cleanup) expect(during).toEqual({ status: "waits_for_room", deleted: 0 });
  else expect(before.room).toBe(false);
  down = false;
  await settle();
  await eraseCallStep(pool, call.friendshipId!);
  expect(await eraseCallStep(pool, call.friendshipId!)).toEqual({ status: "nothing_left", deleted: 0 });
  expect(await state(call.id)).toEqual(GONE);
});
it("the server dies while it asks for the room: provisioning stays, an operator releases it, the call goes", async () => {
  const call = await people.friendCall("ringing");
  const held = park("open");
  const accept = people.action(call.callee, call.id, "accept");
  await held.waiting;
  expect((await people.action(call.caller, call.id, "end")).statusCode).toBeLessThan(600);
  await over(call.friendshipId!);
  const step = () => eraseCallStep(pool, call.friendshipId!);
  expect(await step()).toEqual({ status: "waits_for_room", deleted: 0 });
  await settle();
  expect(await state(call.id)).toMatchObject({ call: 1, provisioning: 1, cleanup: 1 });
  expect(await step()).toEqual({ status: "waits_for_room", deleted: 0 });
  await pool.query("UPDATE room_provisioning SET state = 'released', released_at = clock_timestamp() WHERE call_id = $1", [call.id]);
  expect(await step()).toEqual({ status: "waits_for_room", deleted: 0 });
  await settle();
  expect(await step()).toEqual({ status: "deleted_batch", deleted: 1 });
  // The create that was thought lost arrives after all: the room of an erased call.
  held.go();
  await accept;
  console.log(`NOTE late create after the erasing: ${JSON.stringify(await state(call.id))}`);
  await sweepPass(on);
  await settle();
  expect(await state(call.id)).toEqual(GONE);
});

// Question 4.
it("answers for an erased call are those for an id that never was", async () => {
  const call = await people.friendCall("accepted");
  await people.action(call.caller, call.id, "end");
  await settle();
  await over(call.friendshipId!);
  expect(await eraseCallStep(pool, call.friendshipId!)).toEqual({ status: "deleted_batch", deleted: 1 });
  const never = newOpaqueId("call"), stranger = await people.person();
  const other = (who: Person) => (who === call.caller ? call.callee : call.caller);
  const asks = (who: Person, id: string) => [
    () => people.send("GET", `/v1/calls/${id}`, who), () => people.send("POST", `/v1/calls/${id}/token`, who),
    ...["accept", "decline", "cancel", "end"].map((action) => () => people.action(who, id, action)),
    () => people.send("POST", "/v1/reports", who, { callId: id, targetAccountId: other(who).accountId, context: "call", category: "other" })];
  for (const who of [call.caller, call.callee, stranger]) {
    const [erased, unknown] = [[], []] as [string[], string[]];
    for (const [list, id] of [[erased, call.id], [unknown, never]] as const) {
      for (const ask of asks(who, id)) { const reply = await ask(); list.push(`${reply.statusCode} ${reply.body.replaceAll(/"requestId":"[^"]*"/g, "")}`); }
    }
    expect(erased).toEqual(unknown);
    expect(erased.every((line) => line.startsWith("404"))).toBe(true);
  }
  // The leave of somebody, sent again late, and one event twice.
  const event = { id: `EV_${randomUUID()}`, event: "participant_left", createdAt: 1, room: { name: call.id, sid: "RM_x" }, participant: { identity: "cp_late", sid: "PA_x" } };
  expect((await post(event)).status).toBe(204);
  const started = { id: `EV_${randomUUID()}`, event: "room_started", createdAt: 1, room: { name: call.id, sid: "RM_x" } };
  expect([(await post(started)).status, (await post(started)).status]).toEqual([204, 204]);
  await settle();
  expect(await state(call.id)).toEqual(GONE);
});
