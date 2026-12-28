import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { Delivery } from "@src/delivery.js";
import { createWorld, insertJoin, joinedEvent, postSigned, type World } from "@src/join-fixtures.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { joinChecker, removeUncheckable, retryInbox } from "@src/rooms/join-check.js";
import { liveKitMedia, type Media, type RoomInfo } from "@src/rooms/media.js";
import { sweepPass } from "@src/rooms/sweep.js";
import { buildWebhookApp } from "@src/rooms/webhook.js";
import type { Services } from "@src/services.js";
import { isolatedDatabase } from "@src/test-db.js";

const listed = (w: World): RoomInfo => ({ name: w.id, sid: w.sid, metadata: w.nonce });
const started = (room: { name: string; sid: string }) => ({
  id: `EV_${randomUUID()}`, event: "room_started", createdAt: Math.floor(Date.now() / 1000), room: { name: room.name, sid: room.sid },
});

describe("own probes: rooms of erased calls", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let rooms: RoomInfo[] = [];
  let closed: string[] = [];
  let lines: string[] = [];
  let alerts = 0;
  const heldDuringRpc: string[] = [];

  // Sessions of this suite that hold a transaction open while LiveKit is asked.
  async function noteHeld(what: string) {
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()
      AND application_name = current_setting('application_name') AND pid <> pg_backend_pid() AND state LIKE 'idle in transaction%'`);
    if (rows[0].n) heldDuringRpc.push(`${what}:${rows[0].n}`);
  }
  const media = (over: Partial<Media> = {}): Media => ({
    ...idleMedia,
    rooms: async (names) => { await noteHeld("rooms"); return rooms.filter((r) => !names.length || names.includes(r.name)); },
    close: async (name) => { await noteHeld("close"); closed.push(name); rooms = rooms.filter((r) => r.name !== name); },
    ...over,
  });
  const services = (transport = media()): Services => ({
    pool: db.pool, config: db.config, media: transport, delivery: new Delivery(undefined), rate: {} as Services["rate"],
    warnRoomCleanup: () => { alerts += 1; },
  });
  async function listener(on: Services) {
    const app = buildWebhookApp({ ...on, ...joinChecker(on), log: (line) => lines.push(line) });
    await app.listen({ host: "127.0.0.1", port: 0 });
    return { app, send: (event: object) => postSigned((app.server.address() as AddressInfo).port, event) };
  }
  const row = async (id: string) =>
    (await db.pool.query("SELECT state, work, attempts, room_name FROM livekit_inbox WHERE event_id = $1", [id])).rows[0];
  const eraseSql = ["DELETE FROM room_cleanup WHERE call_id = $1", "DELETE FROM room_provisioning WHERE call_id = $1",
    "DELETE FROM call_participants WHERE call_id = $1", "DELETE FROM calls WHERE id = $1"];
  async function erase(id: string) { for (const sql of eraseSql) await db.pool.query(sql, [id]); }
  async function lockWaiter() {
    for (let i = 0; i < 500; i += 1) {
      const { rowCount } = await db.pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND application_name = current_setting('application_name') AND query = 'SELECT 1 FROM calls WHERE id = $1 FOR UPDATE'`);
      if (rowCount) return;
      await delay(5);
    }
    throw new Error("nobody waited for the call row");
  }

  beforeAll(async () => { db = await isolatedDatabase(); });
  beforeEach(async () => {
    rooms = []; closed = []; lines = []; alerts = 0; heldDuringRpc.length = 0;
    await db.pool.query("DELETE FROM livekit_inbox");
    await db.pool.query("DELETE FROM livekit_sweep_cursor");
  });
  afterAll(async () => { await db?.close(); });

  it("P1 a call that commits or rolls back while its room is announced and swept never loses the room", async () => {
    const [a, b] = await Promise.all([listener(services()), listener(services())]);
    const live: string[] = [];
    const undone: string[] = [];
    try {
      for (let i = 0; i < 80; i += 1) {
        const donor = await createWorld(db.pool, "ended");
        const room = { ...listed(donor), name: newOpaqueId("call") };
        rooms.push(room);
        const client = await db.pool.connect();
        const commit = i % 4 !== 0;
        const writer = (async () => {
          try {
            await client.query("BEGIN");
            await client.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at,
              room_ready_at, room_provisioned_once, room_nonce, room_sid)
              SELECT $1, friendship_id, caller, callee, 'accepted', created_at, ring_expires_at, accepted_at,
                room_ready_at, room_provisioned_once, room_nonce, room_sid FROM calls WHERE id = $2`, [room.name, donor.id]);
            await delay(Math.random() * 12);
            await client.query(commit ? "COMMIT" : "ROLLBACK");
          } finally { client.release(); }
        })();
        (commit ? live : undone).push(room.name);
        await Promise.all([writer,
          (async () => { await delay(Math.random() * 12); await a.send(started(room)); })(),
          (async () => { await delay(Math.random() * 12); await b.send(started(room)); })(),
          (async () => { await delay(Math.random() * 12); await sweepPass(services()); })()]);
      }
      expect(closed).toEqual([]);
      expect(live.length).toBe(60);
      for (const name of [...live, ...undone]) expect(rooms.some((r) => r.name === name)).toBe(true);
    } finally { await a.app.close(); await b.app.close(); }
  });

  it.each(["room_started", "participant_joined"] as const)("P2 %s: the call is deleted while the decision waits for its row", async (kind) => {
    const w = await createWorld(db.pool, "accepted");
    rooms.push(listed(w));
    const join = joinedEvent(w, `PA_${randomUUID()}`);
    let present = [join.participant];
    const web = await listener(services(media({ participants: async () => present, remove: async () => { await noteHeld("remove"); present = []; } })));
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]);
      const event = kind === "room_started" ? started(listed(w)) : join;
      const reply = web.send(event);
      await lockWaiter();
      for (const sql of eraseSql) await holder.query(sql, [w.id]);
      heldDuringRpc.length = 0; // until here the holder's own open transaction was counted
      await holder.query("COMMIT");
      expect((await reply).status).toBe(204);
      expect(await row(event.id)).toMatchObject({ state: "done", room_name: null });
      if (kind === "room_started") expect(rooms).toEqual([]);
      else expect(present).toEqual([]);
      expect(heldDuringRpc).toEqual([]);
    } finally { holder.release(); await web.app.close(); }
  });

  it("P2b the deletion is rolled back: the live call keeps its room and its join", async () => {
    const w = await createWorld(db.pool, "accepted");
    rooms.push(listed(w));
    const join = joinedEvent(w, `PA_${randomUUID()}`);
    let removed = 0;
    const web = await listener(services(media({ participants: async () => [join.participant], remove: async () => { removed += 1; } })));
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      for (const sql of eraseSql) await holder.query(sql, [w.id]);
      const replies = [web.send(started(listed(w))), web.send(join)];
      await lockWaiter();
      await delay(50);
      await holder.query("ROLLBACK");
      expect((await Promise.all(replies)).map((r) => r.status)).toEqual([204, 204]);
      expect([closed, removed, rooms.length]).toEqual([[], 0, 1]);
      expect(await row(join.id)).toMatchObject({ state: "done" });
    } finally { holder.release(); await web.app.close(); }
  });

  it("P3 LiveKit refuses the removal of an erased call's participant: stored, taken up after a restart", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    rooms.push(listed(w));
    const join = joinedEvent(w, `PA_${randomUUID()}`);
    let present = [join.participant];
    const web = await listener(services(media({ participants: async () => present, remove: async () => { throw new Error("refused"); } })));
    try { expect((await web.send(join)).status).toBe(204); } finally { await web.app.close(); }
    expect(await row(join.id)).toMatchObject({ state: "pending", work: "remove", attempts: 1 });
    await db.pool.query("UPDATE livekit_inbox SET retry_at = clock_timestamp()");
    await retryInbox(services(media({ participants: async () => present, remove: async () => { present = []; } })));
    expect(present).toEqual([]);
    expect(await row(join.id)).toMatchObject({ state: "done" });
    expect(lines.join("\n")).not.toMatch(/call_|RM_|PA_|cp_|EV_/);
  });

  it("P3b a swept participant of an erased call that cannot be checked or removed is stored for a retry", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    rooms.push(listed(w));
    const item = { id: `swp_${randomUUID()}`, roomName: w.id, roomSid: w.sid, identity: w.identity.callee, participantSid: "PA_x" };
    const retained: unknown[] = [];
    await removeUncheckable(services(media({ participants: async () => [{ identity: item.identity, sid: "PA_x" }],
      remove: async () => { throw new Error("refused"); } })), item, undefined, (kept) => { retained.push(kept); });
    expect(retained).toEqual([]);
    expect(await row(item.id)).toMatchObject({ state: "pending", work: "remove" });
  });

  it("P4 LiveKit answers later than the budget: pending, and no DeleteRoom is sent after it", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    rooms.push(listed(w));
    const list = media().rooms;
    const web = await listener(services(media({ rooms: async (names) => { await delay(5_600); return list(names); } })));
    const event = started(listed(w));
    const from = performance.now();
    try {
      expect((await web.send(event)).status).toBe(204);
      expect(performance.now() - from).toBeLessThan(8_000);
      expect(await row(event.id)).toMatchObject({ state: "pending", attempts: 1 });
      await delay(1_500);
      expect(closed).toEqual([]);
    } finally { await web.app.close(); }
  });

  it("P5 the row that records absence is locked by somebody else: stays pending, the next pass completes it", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    rooms.push(listed(w));
    const event = started(listed(w));
    const holder = await db.pool.connect();
    const close = media().close;
    const web = await listener(services(media({ close: async (...args) => {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM livekit_inbox WHERE event_id = $1 FOR UPDATE", [event.id]);
      await close(...args);
    } })));
    try {
      expect((await web.send(event)).status).toBe(204);
      await holder.query("ROLLBACK");
      await delay(300);
      expect(await row(event.id)).toMatchObject({ state: "pending" });
      await retryInbox(services());
      expect(await row(event.id)).toMatchObject({ state: "done" });
      expect(closed).toEqual([w.id]);
    } finally { holder.release(); await web.app.close(); }
  });

  it("P6 other spellings of an erased call's name are not ours", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    const web = await listener(services());
    try {
      for (const name of [w.id.toUpperCase(), ` ${w.id}`, `${w.id} `, w.id.slice(0, -1), `${w.id}x`, `${w.id}%`, "call_"]) {
        const room = { name, sid: `RM_${randomUUID()}`, metadata: "" };
        rooms.push(room);
        expect((await web.send(started(room))).status).toBe(204);
      }
      await sweepPass(services());
      expect(closed).toEqual([]);
      expect(rooms.length).toBe(7);
    } finally { await web.app.close(); }
  });

  it("P7 the alert is raised once for a room that never goes, and the row never ends", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    rooms.push(listed(w));
    const event = started(listed(w));
    const stuck = services(media({ close: async () => undefined }));
    const web = await listener(stuck);
    try { await web.send(event); } finally { await web.app.close(); }
    for (let i = 0; i < 12; i += 1) {
      await db.pool.query("UPDATE livekit_inbox SET retry_at = clock_timestamp()");
      await retryInbox(stuck);
    }
    expect(await row(event.id)).toMatchObject({ state: "pending", attempts: 13 });
    expect(alerts).toBe(1);
    // What the README tells the operator to run when this alert comes:
    const { rows } = await db.pool.query("SELECT * FROM room_reconciliation");
    process.stderr.write(`P7 rows of room_reconciliation for the alert: ${rows.length}\n`);
  });

  it("P8 what a join alone leaves behind (room of an erased call, no room_started)", async () => {
    const report: Record<string, unknown> = {};
    for (const mode of ["ended", "erased"] as const) {
      const w = await createWorld(db.pool, "ended");
      if (mode === "erased") await erase(w.id);
      rooms = [listed(w)];
      const join = joinedEvent(w, `PA_${randomUUID()}`);
      const other = { identity: w.identity.caller, sid: `PA_${randomUUID()}` };
      let present = [join.participant, other];
      const web = await listener(services(media({ participants: async () => present,
        remove: async (_room, identity) => { present = present.filter((p) => p.identity !== identity); } })));
      try { await web.send(join); await delay(200); } finally { await web.app.close(); }
      report[mode] = { roomLeft: rooms.length, stillInside: rooms.length ? present.length : 0,
        pending: (await db.pool.query("SELECT 1 FROM livekit_inbox WHERE state = 'pending'")).rowCount };
    }
    process.stderr.write(`P8 ${JSON.stringify(report)}\n`);
  });

  it("P9 two swept removals of one participant that fail closed at once: is one of them left?", async () => {
    const left: Record<string, number> = {};
    for (const mode of ["ended", "erased"] as const) {
      await db.pool.query("DELETE FROM livekit_inbox");
      const w = await createWorld(db.pool, "ended");
      if (mode === "erased") await erase(w.id);
      rooms = [listed(w)];
      const ids = [`swp_${randomUUID()}`, `swp_${randomUUID()}`];
      const item = { roomName: w.id, roomSid: w.sid, identity: w.identity.callee, participantSid: "PA_twice" };
      for (const id of ids) {
        await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, work, room_name, room_sid, identity, participant_sid)
          VALUES ($1,'participant_joined',0,'remove',$2,$3,$4,$5)`, [id, w.id, w.sid, item.identity, item.participantSid]);
      }
      // Both look for the other one before either writes, as far as the locks let them.
      let looked = 0;
      let release!: () => void;
      const both = new Promise<void>((resolve) => { release = resolve; });
      const on = services(media({ participants: async () => [{ identity: item.identity, sid: item.participantSid }],
        remove: async () => { throw new Error("refused"); } }));
      on.pool = new Proxy(db.pool, { get(target, key) {
        if (key !== "connect") { const v = Reflect.get(target, key); return typeof v === "function" ? v.bind(target) : v; }
        return async () => {
          const client = await target.connect();
          return new Proxy(client, { get(inner, name) {
            const v = Reflect.get(inner, name);
            if (name !== "query") return typeof v === "function" ? v.bind(inner) : v;
            return async (request: string | { text: string }, args?: unknown[]) => {
              const result = await (inner.query as (...a: unknown[]) => Promise<unknown>)(request, args);
              const text = typeof request === "string" ? request : request.text;
              if (/event_id <> \$1 AND room_sid/.test(text)) {
                looked += 1;
                if (looked === 2) release();
                await Promise.race([both, delay(700)]);
              }
              return result;
            };
          } });
        };
      } });
      await Promise.all(ids.map((id) => removeUncheckable(on, { id, ...item }, undefined, () => undefined)));
      left[mode] = (await db.pool.query("SELECT 1 FROM livekit_inbox WHERE state = 'pending'")).rowCount ?? 0;
    }
    process.stderr.write(`P9 pending removals left: ${JSON.stringify(left)}\n`);
  });

  it("P10 the queue: passes and waiting before due joins of live calls are decided, behind failing removals", async () => {
    const w = await createWorld(db.pool, "accepted");
    rooms.push(listed(w));
    const removals = 12;
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
      SELECT 'fail_' || n, 'participant_joined', 'remove', 0, $1, $2, 'member_' || n, 'sid_' || n, clock_timestamp() - interval '1 second'
      FROM generate_series(1, $3::int) n`, [w.id, w.sid, removals]);
    const joins: string[] = [];
    for (let i = 0; i < 20; i += 1) joins.push((await insertJoin(db.pool, w)).id);
    // The joins are the older work: on the base the oldest goes first.
    await db.pool.query("UPDATE livekit_inbox SET retry_at = clock_timestamp() - interval '1 minute' WHERE work = 'check'");
    const fake = media({ participants: async () => Array.from({ length: removals }, (_, i) => ({ identity: `member_${i + 1}`, sid: `sid_${i + 1}` })),
      remove: async () => { await delay(50); throw new Error("refused"); } });
    const from = performance.now();
    let firstAt = 0;
    let passes = 0;
    const pending = async () => (await db.pool.query("SELECT 1 FROM livekit_inbox WHERE work = 'check' AND state = 'pending'")).rowCount ?? 0;
    while (await pending() && passes < 40) {
      const watch = passes === 0 ? (async () => { while (await pending() === 20) await delay(5); firstAt = performance.now() - from; })() : undefined;
      await retryInbox(services(fake));
      await watch;
      passes += 1;
      // A real pass of slow removals lasts longer than their pause, so they are due again.
      await db.pool.query("UPDATE livekit_inbox SET retry_at = least(retry_at, clock_timestamp()) WHERE state = 'pending'");
    }
    process.stderr.write(`P10 order=${process.env.O_FAULT ?? "head"} first join decided after ${Math.round(firstAt)} ms, all 20 after ${passes} passes, ${Math.round(performance.now() - from)} ms\n`);
    expect(await pending()).toBe(0);
  });

  it("P11 a due join against the closing of erased rooms: who takes the one reserved place", async () => {
    const w = await createWorld(db.pool, "accepted");
    rooms.push(listed(w));
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid)
      SELECT 'fail_' || n, 'participant_joined', 'remove', 0, $1, $2, 'member_' || n, 'sid_' || n FROM generate_series(1, 12) n`, [w.id, w.sid]);
    const names = Array.from({ length: 5 }, () => newOpaqueId("call"));
    await db.pool.query("INSERT INTO call_refs (id) SELECT unnest($1::text[])", [names]);
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, retry_at)
      SELECT id, 'room_started', 0, id, 'old', clock_timestamp() - interval '1 minute' FROM unnest($1::text[]) AS id`, [names]);
    for (const name of names) rooms.push({ name, sid: "old", metadata: "" });
    const join = await insertJoin(db.pool, w);
    const fake = media({ close: async () => undefined, participants: async () => Array.from({ length: 12 }, (_, i) => ({ identity: `member_${i + 1}`, sid: `sid_${i + 1}` })),
      remove: async () => { throw new Error("refused"); } });
    let passes = 0;
    while ((await row(join.id)).state === "pending" && passes < 40) {
      await retryInbox(services(fake));
      passes += 1;
      await db.pool.query("UPDATE livekit_inbox SET retry_at = least(retry_at, clock_timestamp()) WHERE state = 'pending'");
    }
    process.stderr.write(`P11 order=${process.env.O_FAULT ?? "head"} join decided in pass ${passes}\n`);
  });

  it("P12 real LiveKit: two servers get room_started of one erased call; a room made again is closed again", async () => {
    const w = await createWorld(db.pool, "ended");
    await erase(w.id);
    const live = liveKitMedia(db.config);
    const [a, b] = await Promise.all([listener(services(live)), listener(services(live))]);
    try {
      for (let round = 0; round < 2; round += 1) {
        const sid = await live.open(w.id, `opus-probe-${round}`);
        const events = [started({ name: w.id, sid }), started({ name: w.id, sid })] as const;
        const replies = await Promise.all([a.send(events[0]), b.send(events[1])]);
        expect(replies.map((r) => r.status)).toEqual([204, 204]);
        for (let i = 0; i < 4; i += 1) {
          await db.pool.query("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE state = 'pending'");
          await retryInbox(services(live));
        }
        for (const event of events) expect(await row(event.id)).toMatchObject({ state: "done" });
        expect(await live.probe(w.id)).toBeNull();
      }
    } finally {
      await a.app.close(); await b.app.close();
      await live.close(w.id, []).catch(() => undefined);
    }
  });
});
