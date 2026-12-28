import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import * as database from "../db.js";
import { Delivery } from "../delivery.js";
import { createWorld, insertJoin, joinedEvent, postSigned, type World } from "../join-fixtures.js";
import { idleMedia } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { joinChecker, retryInbox } from "./join-check.js";
import { liveKitMedia, type Media, type RoomInfo } from "./media.js";
import { sweepPass } from "./sweep.js";
import { buildWebhookApp } from "./webhook.js";

const started = (room: RoomInfo) => ({
  id: `EV_${randomUUID()}`, event: "room_started", createdAt: Math.floor(Date.now() / 1000),
  room: { name: room.name, sid: room.sid },
});
const listed = (w: World): RoomInfo => ({ name: w.id, sid: w.sid, metadata: w.nonce });

describe.skipIf(skipDbTests)("rooms whose calls were erased", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let rooms: RoomInfo[];
  let closed: Array<{ name: string; sid?: string }>;
  const media = (): Media => ({
    ...idleMedia,
    rooms: async (names) => rooms.filter((room) => !names.length || names.includes(room.name)),
    close: async (name, _identities, sid) => {
      closed.push({ name, ...(sid ? { sid } : {}) });
      rooms = rooms.filter((room) => room.name !== name);
    },
  });
  const services = (transport = media(), scope: Services["config"]["LIVEKIT_ROOM_SCOPE"] = "own_calls"): Services => ({
    pool: db.pool, config: { ...db.config, LIVEKIT_ROOM_SCOPE: scope }, media: transport,
    delivery: new Delivery(undefined), rate: {} as Services["rate"], warnRoomCleanup: () => undefined,
  });
  async function listener(on: Services) {
    const checker = joinChecker(on);
    const app = buildWebhookApp({ ...on, ...checker });
    await app.listen({ host: "127.0.0.1", port: 0 });
    return { app, send: (event: object) => postSigned((app.server.address() as AddressInfo).port, event) };
  }
  const state = async (eventId: string) =>
    (await db.pool.query("SELECT state, work, attempts FROM livekit_inbox WHERE event_id = $1", [eventId])).rows[0];
  async function erase(id: string) {
    for (const table of ["room_cleanup", "room_provisioning", "call_participants", "calls"]) {
      await db.pool.query(`DELETE FROM ${table} WHERE ${table === "calls" ? "id" : "call_id"} = $1`, [id]);
    }
  }
  async function world(erased = true) {
    const w = await createWorld(db.pool, erased ? "ended" : "accepted");
    if (erased) await erase(w.id);
    rooms.push(listed(w));
    return w;
  }
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  beforeEach(async () => {
    rooms = [];
    closed = [];
    await db.pool.query("DELETE FROM livekit_inbox");
    await db.pool.query("DELETE FROM livekit_sweep_cursor");
  });
  afterAll(async () => { await db?.close(); }, 15_000);

  it.each(["participant_joined", "room_started"] as const)("reclassifies a call erased after the first read of %s", async (kind) => {
    const w = await world(false);
    const join = joinedEvent(w, `PA_${randomUUID()}`);
    const event = kind === "participant_joined" ? join : started(listed(w));
    let present = true;
    let erased = false;
    const fake = media();
    const list = fake.rooms;
    fake.rooms = async (names) => {
      if (kind === "participant_joined" && !erased) {
        await erase(w.id);
        erased = true;
      }
      return list(names);
    };
    const original = database.one;
    const hook = vi.spyOn(database, "one").mockImplementation(async (client, sql, args) => {
      const row = await original(client, sql, args);
      if (kind === "room_started" && !erased && args?.[0] === w.id && sql.startsWith("SELECT caller, callee FROM calls")) {
        await erase(w.id);
        erased = true;
      }
      return row as never;
    });
    fake.participants = async () => present ? [join.participant] : [];
    fake.remove = async () => { present = false; };
    const web = await listener(services(fake));
    try {
      expect((await web.send(event)).status).toBe(204);
      expect(erased).toBe(true);
      expect(await state(event.id)).toMatchObject({ state: "done" });
      if (kind === "participant_joined") expect(present).toBe(false);
      else expect(rooms).toEqual([]);
    } finally {
      hook.mockRestore();
      await web.app.close();
    }
  });

  it("removes a signed join to an already erased call", async () => {
    const w = await world();
    const event = joinedEvent(w, `PA_${randomUUID()}`);
    const fake = media();
    let present = [event.participant];
    fake.participants = async () => present;
    fake.remove = async (_name, identity) => { present = present.filter((p) => p.identity !== identity); };
    const web = await listener(services(fake));
    try {
      expect((await web.send(event)).status).toBe(204);
      expect(present).toEqual([]);
      expect(await state(event.id)).toMatchObject({ state: "done" });
    } finally { await web.app.close(); }
  });

  it.each(["unreachable", "keeps room"] as const)("retries after a restart when LiveKit %s", async (mode) => {
    const w = await world();
    const event = started({ ...listed(w), sid: `RM_${randomUUID()}` });
    const fake = media();
    if (mode === "unreachable") fake.rooms = async () => { throw new Error("LiveKit unreachable"); };
    else fake.close = async () => undefined;
    const web = await listener(services(fake));
    try { expect((await web.send(event)).status).toBe(204); } finally { await web.app.close(); }
    expect(await state(event.id)).toMatchObject({ state: "pending", attempts: 1 });
    expect(rooms.map((room) => room.name)).toEqual([w.id]);
    await db.pool.query("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE event_id = $1", [event.id]);
    const onRestart = services();
    const restarted = await listener(onRestart);
    try {
      await retryInbox(onRestart);
      expect(closed).toEqual([{ name: w.id }]);
      expect(await state(event.id)).toMatchObject({ state: "done" });
    } finally { await restarted.app.close(); }
  });

  it("two servers leave both rows pending until the same room is absent", async () => {
    const w = await world();
    const events = [started(listed(w)), started(listed(w))] as const;
    let release!: () => void;
    const allowDelete = new Promise<void>((resolve) => { release = resolve; });
    const fake = media();
    const close = fake.close;
    let entered = 0;
    fake.close = async (...args) => {
      entered += 1;
      await allowDelete;
      if (rooms.length === 0) throw new Error("room already gone");
      await close(...args);
    };
    const [a, b] = await Promise.all([listener(services(fake)), listener(services(fake))]);
    const running = [a.send(events[0]), b.send(events[1])];
    try {
      await expect.poll(() => entered).toBe(2);
      for (const event of events) {
        expect(await state(event.id)).toMatchObject({ state: "pending" });
        expect((await db.pool.query("SELECT 1 FROM livekit_inbox WHERE event_id = $1 FOR UPDATE NOWAIT", [event.id])).rowCount).toBe(1);
      }
      expect(rooms).toEqual([listed(w)]);
      release();
      expect((await Promise.all(running)).map((reply) => reply.status)).toEqual([204, 204]);
      for (const event of events) expect(await state(event.id)).toMatchObject({ state: "done" });
    } finally {
      release();
      await Promise.allSettled(running);
      await Promise.all([a.app.close(), b.app.close()]);
    }
  });

  it.each(["own_calls", "exclusive"] as const)("in %s, ignores unknown names and budgets erased rooms in the sweep", async (scope) => {
    const [a, b, duplicate] = await Promise.all([world(), world(), world()]);
    const unknown = { name: newOpaqueId("call"), sid: `RM_${randomUUID()}`, metadata: "" };
    rooms.push(unknown, { ...listed(duplicate), sid: `RM_${randomUUID()}` });
    const on = services(media(), scope);
    const web = await listener(on);
    try { expect((await web.send(started(unknown))).status).toBe(204); } finally { await web.app.close(); }
    expect(closed).toEqual([]);
    const pass = () => sweepPass({ ...on, config: { ...on.config, LIVEKIT_INVENTORY_ROOMS_PER_PASS: 1 } });
    const names = [a.id, b.id].sort();
    await pass();
    expect(closed).toEqual([{ name: names[0] }]);
    await pass();
    expect(closed).toEqual(names.map((name) => ({ name })));
    expect(rooms.map((room) => room.name).sort()).toEqual([duplicate.id, duplicate.id, unknown.name].sort());
  });

  it("serves a pending live-call removal in the first pass despite 50 slow erased-room rows", async () => {
    const w = await world(false);
    const join = await insertJoin(db.pool, w);
    await db.pool.query("UPDATE livekit_inbox SET work = 'remove' WHERE event_id = $1", [join.id]);
    const names = Array.from({ length: 50 }, () => newOpaqueId("call"));
    await db.pool.query("INSERT INTO call_refs (id) SELECT unnest($1::text[])", [names]);
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, retry_at)
      SELECT id, 'room_started', 0, id, 'old_room', clock_timestamp() - interval '1 hour' FROM unnest($1::text[]) AS id`, [names]);
    const fake = media();
    const list = fake.rooms;
    let present = true;
    const order: string[] = [];
    fake.rooms = async (requested) => {
      if (requested[0] !== w.id) {
        order.push("erased");
        await delay(40);
        throw new Error("LiveKit unavailable for erased rooms");
      }
      return list(requested);
    };
    fake.participants = async () => present ? [{ identity: w.identity.callee, sid: join.participantSid }] : [];
    fake.remove = async () => { order.push("remove"); present = false; };
    await retryInbox(services(fake));
    expect(present).toBe(false);
    expect(order.slice(0, 2)).toEqual(["remove", "erased"]);
    expect(await state(join.id)).toMatchObject({ state: "done" });
  });

  it("cannot mistake a newly committed live call for an erased one between ownership reads", async () => {
    const donor = await createWorld(db.pool, "ended");
    const room = { ...listed(donor), name: newOpaqueId("call") };
    rooms.push(room);
    const web = await listener(services());
    const original = database.one;
    let inserted = false;
    const hook = vi.spyOn(database, "one").mockImplementation(async (client, sql, args) => {
      const row = await original(client, sql, args);
      if (!inserted && args?.[0] === room.name && /\b(?:FROM|JOIN) calls c\b/.test(sql)) {
        await db.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at,
          room_ready_at, room_provisioned_once, room_nonce, room_sid)
          SELECT $1, friendship_id, caller, callee, 'accepted', created_at, ring_expires_at, accepted_at,
            room_ready_at, room_provisioned_once, room_nonce, room_sid FROM calls WHERE id = $2`, [room.name, donor.id]);
        inserted = true;
      }
      return row as never;
    });
    try {
      expect((await web.send(started(room))).status).toBe(204);
      expect(inserted).toBe(true);
      expect(closed).toEqual([]);
      expect(rooms).toEqual([room]);
    } finally {
      hook.mockRestore();
      await web.app.close();
    }
  });

  it("checks a due join in the same pass as ten failing removals", async () => {
    const w = await world(false);
    const join = await insertJoin(db.pool, w);
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid)
      SELECT 'fail_' || n, 'participant_joined', 'remove', 0, $1, $2, 'member_' || n, 'sid_' || n FROM generate_series(1, 10) n`, [w.id, w.sid]);
    const fake = media();
    fake.participants = async () => Array.from({ length: 10 }, (_, i) => ({ identity: `member_${i + 1}`, sid: `sid_${i + 1}` }));
    fake.remove = async () => { throw new Error("removal refused"); };
    await retryInbox(services(fake));
    expect(await state(join.id)).toMatchObject({ state: "done" });
    expect((await db.pool.query("SELECT 1 FROM livekit_inbox WHERE work = 'remove' AND state = 'pending' AND attempts = 1")).rowCount).toBe(9);
  });

  it("closes an erased call's name in the real LiveKit container", async () => {
    const w = await world();
    const live = liveKitMedia(db.config);
    await live.open(w.id, "late-create");
    try {
      expect(await live.probe(w.id)).not.toBeNull();
      await sweepPass(services(live));
      expect(await live.probe(w.id)).toBeNull();
    } finally { await live.close(w.id, []); }
  }, 30_000);
});
