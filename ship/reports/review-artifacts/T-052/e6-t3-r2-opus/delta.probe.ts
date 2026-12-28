import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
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

const code = process.env.O_FAULT || "head";
const say = (text: string) => process.stderr.write(`${text}\n`);
const listed = (w: World): RoomInfo => ({ name: w.id, sid: w.sid, metadata: w.nonce });
const started = (room: { name: string; sid: string }) => ({
  id: `EV_${randomUUID()}`, event: "room_started", createdAt: Math.floor(Date.now() / 1000), room: { name: room.name, sid: room.sid },
});
const refused = async () => { throw new Error("refused"); };

describe("delta probes", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let rooms: RoomInfo[] = [];
  let closed: string[] = [];
  let lines: string[] = [];
  let alerts = 0;

  const media = (over: Partial<Media> = {}): Media => ({
    ...idleMedia,
    rooms: async (names) => rooms.filter((r) => !names.length || names.includes(r.name)),
    close: async (name) => { closed.push(name); rooms = rooms.filter((r) => r.name !== name); },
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
  const all = async () => (await db.pool.query(`SELECT event_id, kind, work, state, attempts, alerted, room_name FROM livekit_inbox ORDER BY received_at, event_id`)).rows;
  const count = async (where: string) => (await db.pool.query(`SELECT 1 FROM livekit_inbox WHERE ${where}`)).rowCount ?? 0;
  const dueAgain = () => db.pool.query("UPDATE livekit_inbox SET retry_at = retry_at - interval '31 seconds' WHERE state = 'pending'");
  async function erase(id: string) {
    for (const sql of ["DELETE FROM room_cleanup WHERE call_id = $1", "DELETE FROM room_provisioning WHERE call_id = $1",
      "DELETE FROM call_participants WHERE call_id = $1", "DELETE FROM calls WHERE id = $1"]) await db.pool.query(sql, [id]);
  }
  async function erasedWorld() { const w = await createWorld(db.pool, "ended"); await erase(w.id); return w; }
  // A pool whose statements go through `before`, which may throw.
  function guarded(before: (sql: string, args?: unknown[]) => Promise<void> | void) {
    return new Proxy(db.pool, { get(target, key) {
      if (key !== "connect") { const v = Reflect.get(target, key); return typeof v === "function" ? v.bind(target) : v; }
      return async () => {
        const client = await target.connect();
        return new Proxy(client, { get(inner, name) {
          const v = Reflect.get(inner, name);
          if (name !== "query") return typeof v === "function" ? v.bind(inner) : v;
          return async (request: string | { text: string; values?: unknown[] }, args?: unknown[]) => {
            const [sql, values] = typeof request === "string" ? [request, args] : [request.text, request.values ?? args];
            try { await before(sql, values); } catch (error) {
              // A server that refuses COMMIT has rolled back.
              if (/^\s*COMMIT/.test(sql)) await inner.query("ROLLBACK");
              throw error;
            }
            return (inner.query as (...a: unknown[]) => Promise<unknown>)(request, args);
          };
        } });
      };
    } });
  }
  const failRemovals = (w: World, n: number, from = 1) => db.pool.query(`INSERT INTO livekit_inbox
    (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
    SELECT 'fail_' || n, 'participant_joined', 'remove', 0, $1, $2, 'member_' || n, 'sid_' || n, clock_timestamp() - interval '40 seconds' + n * interval '1 ms'
    FROM generate_series($4::int, $3::int) n`, [w.id, w.sid, from + n - 1, from]);
  async function stuckRooms(n: number) {
    const names = Array.from({ length: n }, () => newOpaqueId("call"));
    await db.pool.query("INSERT INTO call_refs (id) SELECT unnest($1::text[])", [names]);
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, retry_at)
      SELECT id, 'room_started', 0, id, 'RM_' || id, clock_timestamp() - interval '40 seconds' FROM unnest($1::text[]) AS id`, [names]);
    for (const name of names) rooms.push({ name, sid: `RM_${name}`, metadata: "" });
    return names;
  }

  beforeAll(async () => { db = await isolatedDatabase(); });
  beforeEach(async () => {
    rooms = []; closed = []; lines = []; alerts = 0;
    await db.pool.query("DELETE FROM livekit_inbox");
    await db.pool.query("DELETE FROM livekit_sweep_cursor");
  });
  afterAll(async () => { await db?.close(); });

  // Every pass lasts longer than every pause, so all failed rows are due again in the order of their retry_at.
  it.each([0, 1, 2, 3, 10])("D1 rows that fail for ever, with %i new due joins before every pass", async (joins) => {
    const w = await createWorld(db.pool, "accepted");
    rooms.push(listed(w));
    await failRemovals(w, 25);
    await stuckRooms(25);
    const present = Array.from({ length: 26 }, (_, i) => ({ identity: `member_${i + 1}`, sid: `sid_${i + 1}` }));
    const on = services(media({ participants: async () => present, remove: refused, close: async () => undefined }));
    const passes = 40;
    let joinsOpen = 0;
    let lateAt = 0;
    for (let pass = 1; pass <= passes; pass += 1) {
      for (let i = 0; i < joins; i += 1) await insertJoin(db.pool, w);
      // A removal that arrives late, e.g. of a person who was blocked just now.
      if (pass === 6) await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid)
        VALUES ('late', 'participant_joined', 'remove', 0, $1, $2, 'member_26', 'sid_26')`, [w.id, w.sid]);
      await retryInbox(on);
      joinsOpen = Math.max(joinsOpen, await count("state = 'pending' AND kind = 'participant_joined' AND work = 'check'"));
      if (!lateAt && await count("event_id = 'late' AND attempts > 0")) lateAt = pass - 5;
      await dueAgain();
    }
    const range = async (where: string) => (await db.pool.query(`SELECT min(attempts) AS lo, max(attempts) AS hi FROM livekit_inbox WHERE ${where}`)).rows[0];
    const removals = await range("event_id LIKE 'fail_%'");
    const erased = await range("kind = 'room_started'");
    say(`D1 ${code} joins/pass=${joins}: attempts after ${passes} passes: removals ${removals.lo}..${removals.hi}, erased rooms ${erased.lo}..${erased.hi}; `
      + `late removal tried in pass ${lateAt} after its arrival; most joins left open after a pass ${joinsOpen}`);
  });

  it("D1b how long erased rooms wait behind a finite backlog of joins and failing removals", async () => {
    const w = await createWorld(db.pool, "accepted");
    rooms.push(listed(w));
    await failRemovals(w, 12);
    const names = await stuckRooms(5);
    for (let i = 0; i < 40; i += 1) await insertJoin(db.pool, w);
    const present = Array.from({ length: 12 }, (_, i) => ({ identity: `member_${i + 1}`, sid: `sid_${i + 1}` }));
    const on = services(media({ participants: async () => present, remove: refused }));
    let first = 0; let last = 0; let joinsDone = 0;
    for (let pass = 1; pass <= 60 && !last; pass += 1) {
      await retryInbox(on);
      if (!first && closed.length) first = pass;
      if (new Set(closed).size === names.length) last = pass;
      if (!joinsDone && !await count("state = 'pending' AND work = 'check' AND kind = 'participant_joined'")) joinsDone = pass;
      await dueAgain();
    }
    say(`D1b ${code} 40 joins, 12 failing removals, 5 old erased rooms: joins all decided in pass ${joinsDone}, first room closed in pass ${first}, last in ${last}`);
  });

  it("D2 two servers on one mixed queue: everything that can end ends, only erased rooms are closed", async () => {
    const lives = await Promise.all(Array.from({ length: 6 }, () => createWorld(db.pool, "accepted")));
    const erased = await Promise.all(Array.from({ length: 12 }, () => erasedWorld()));
    const inside = new Map<string, Array<{ identity: string; sid: string }>>();
    for (const w of [...lives, ...erased]) { rooms.push(listed(w)); inside.set(w.id, []); }
    const joinIds: string[] = [];
    for (const w of [...lives, ...erased]) for (const identity of [w.identity.caller, w.identity.callee]) {
      const join = await insertJoin(db.pool, w, { identity });
      joinIds.push(join.id);
      inside.get(w.id)!.push({ identity, sid: join.participantSid });
    }
    const removed: string[] = [];
    // One request in four fails.
    const flaky = async () => { await delay(Math.random() * 6); if (Math.random() < 0.25) throw new Error("late"); };
    const fake = media({
      rooms: async (names) => { await flaky(); return rooms.filter((r) => !names.length || names.includes(r.name)); },
      participants: async (name) => { await flaky(); return inside.get(name) ?? []; },
      remove: async (name, identity) => { await flaky(); removed.push(name); inside.set(name, (inside.get(name) ?? []).filter((p) => p.identity !== identity)); },
      close: async (name) => { await flaky(); closed.push(name); rooms = rooms.filter((r) => r.name !== name); inside.delete(name); },
    });
    const [a, b] = [services(fake), services(fake)];
    let passes = 0;
    while (await count("state = 'pending'") && passes < 80) {
      await Promise.all([retryInbox(a), retryInbox(b)]);
      await dueAgain();
      passes += 1;
    }
    const liveIds = new Set(lives.map((w) => w.id));
    expect(await count("state = 'pending'")).toBe(0);
    expect(closed.filter((name) => liveIds.has(name))).toEqual([]);
    expect(rooms.map((r) => r.name).sort()).toEqual([...liveIds].sort());
    say(`D2 ${code} two servers, one request in four fails: all ended after ${passes} double passes; live rooms closed 0 of 6, erased rooms left 0 of 12; `
      + `people removed from live rooms by a failed check ${removed.filter((name) => liveIds.has(name)).length}`);
  });

  it("D3 the closing is stored exactly when the refusal commits", async () => {
    const closings = () => count("event_id LIKE 'eras_%'");
    // 1. The statement after it fails: everything is rolled back, the person is removed all the same.
    const w = await erasedWorld();
    rooms.push(listed(w));
    const join = joinedEvent(w, `PA_${randomUUID()}`);
    let present = [join.participant];
    const on = services(media({ participants: async () => present, remove: async () => { present = []; } }));
    let hits = 0;
    on.pool = guarded((sql) => { if (/SET work = 'remove', retry_at/.test(sql)) { hits += 1; throw new Error("lost"); } });
    let web = await listener(on);
    try { expect((await web.send(join)).status).toBe(503); } finally { await web.app.close(); }
    expect(hits).toBe(1);
    expect(present).toEqual([]);
    const rolledBack = await closings();
    // 2. COMMIT never reaches the server.
    await db.pool.query("DELETE FROM livekit_inbox");
    const again = joinedEvent(w, `PA_${randomUUID()}`);
    present = [again.participant];
    let armed = false;
    on.pool = guarded((sql) => {
      if (/SET work = 'remove', retry_at/.test(sql)) armed = true;
      else if (armed && /^\s*COMMIT/.test(sql)) { armed = false; hits += 1; throw new Error("commit lost"); }
    });
    web = await listener(on);
    let status = 0;
    try { status = (await web.send(again)).status; } finally { await web.app.close(); }
    expect(hits).toBe(2);
    expect(present).toEqual([]);
    const uncommitted = await closings();
    // 3. A refused and an allowed join of a call that is there store none.
    await db.pool.query("DELETE FROM livekit_inbox");
    const live = await createWorld(db.pool, "accepted");
    const ended = await createWorld(db.pool, "ended");
    rooms.push(listed(live), listed(ended));
    const events = [joinedEvent(live, `PA_${randomUUID()}`), joinedEvent(live, `PA_${randomUUID()}`, "stranger"), joinedEvent(ended, `PA_${randomUUID()}`)];
    web = await listener(services(media({ participants: async (name) => events.filter((e) => e.room.name === name).map((e) => e.participant) })));
    try { for (const event of events) expect((await web.send(event)).status).toBe(204); } finally { await web.app.close(); }
    const others = await closings();
    expect(rooms.some((r) => r.name === live.id)).toBe(true);
    say(`D3 ${code} closings stored: refusal rolled back ${rolledBack}, COMMIT lost (${status}) ${uncommitted}, calls that are there ${others}`);
    expect([rolledBack, uncommitted, others]).toEqual([0, 0, 0]);
  });

  it("D4 a second join of the room waits for the first one's closing, bounded by the lock budget", async () => {
    const w = await erasedWorld();
    rooms.push(listed(w));
    const seen: string[] = [];
    for (const how of ["commits", "hangs"] as const) {
      await db.pool.query("DELETE FROM livekit_inbox");
      const join = joinedEvent(w, `PA_${randomUUID()}`);
      let present = [join.participant];
      let goneAt = 0;
      const from = performance.now();
      const web = await listener(services(media({ participants: async () => present, remove: async () => { present = []; goneAt = performance.now() - from; } })));
      const holder = await db.pool.connect();
      try {
        const { createHash } = await import("node:crypto");
        const id = `eras_${createHash("sha256").update(w.sid).digest("hex")}`;
        await holder.query("BEGIN");
        const pid = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
        await holder.query("INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ($1,'room_started',0,$2,$3)", [id, w.id, w.sid]);
        const reply = web.send(join);
        let blocked = "";
        for (let i = 0; i < 400 && !blocked; i += 1) {
          const { rows } = await db.pool.query(`SELECT a.query, (SELECT string_agg(l.locktype || ':' || l.mode, ',') FROM pg_locks l WHERE l.pid = a.pid AND NOT l.granted) AS waits
            FROM pg_stat_activity a WHERE a.datname = current_database() AND $1 = ANY(pg_blocking_pids(a.pid))`, [pid]);
          if (rows[0]) blocked = `${rows[0].waits} in ${String(rows[0].query).slice(0, 30)}`;
          else await delay(5);
        }
        if (how === "commits") await holder.query("COMMIT");
        const status = (await reply).status;
        if (how === "hangs") await holder.query("ROLLBACK");
        seen.push(`${how}: blocked by holder=${blocked || "no"}, reply ${status} after ${Math.round(performance.now() - from)} ms, person removed after ${Math.round(goneAt)} ms, inside ${present.length}`);
      } finally { holder.release(); await web.app.close(); }
    }
    say(`D4 ${code} ${seen.join(" | ")}`);
  });

  it("D4b many joins of one erased room at once, on two servers, while the closing is being made: no deadlock, one closing", async () => {
    const deadlocks = async () => Number((await db.pool.query("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()")).rows[0].deadlocks);
    const before = await deadlocks();
    let worst = 0; let most = 0;
    for (let round = 0; round < 15; round += 1) {
      await db.pool.query("DELETE FROM livekit_inbox");
      const w = await erasedWorld();
      rooms = [listed(w)];
      const joins = Array.from({ length: 8 }, (_, i) => joinedEvent(w, `PA_${randomUUID()}`, i % 2 ? w.identity.caller : w.identity.callee));
      const on = services(media({ participants: async () => [] }));
      const [a, b] = await Promise.all([listener(on), listener(on)]);
      try {
        const from = performance.now();
        const replies = await Promise.all([...joins.map((join, i) => (i % 2 ? a : b).send(join)), retryInbox(on), retryInbox(on)]);
        worst = Math.max(worst, performance.now() - from);
        expect(replies.slice(0, 8).map((r) => (r as { status: number }).status)).toEqual(Array(8).fill(204));
        most = Math.max(most, await count("kind = 'room_started'"));
        await retryInbox(on); await retryInbox(on);
        expect(rooms).toEqual([]);
        expect(await count("state = 'pending'")).toBe(0);
      } finally { await a.app.close(); await b.app.close(); }
    }
    say(`D4b ${code} 15 rounds of 8 joins: deadlocks ${await deadlocks() - before}, most closings of one room ${most}, slowest round ${Math.round(worst)} ms`);
  });

  it("D5 how long the webhook takes for a join to an erased room", async () => {
    const worlds = await Promise.all(Array.from({ length: 150 }, () => erasedWorld()));
    for (const w of worlds) rooms.push(listed(w));
    const web = await listener(services(media({ participants: async () => [] })));
    const times: number[] = [];
    try {
      for (const w of worlds) {
        const event = joinedEvent(w, `PA_${randomUUID()}`);
        const from = performance.now();
        expect((await web.send(event)).status).toBe(204);
        times.push(performance.now() - from);
      }
    } finally { await web.app.close(); }
    times.sort((x, y) => x - y);
    say(`D5 ${code} 150 joins: median ${times[75]!.toFixed(1)} ms, 95% ${times[142]!.toFixed(1)} ms`);
  });

  it("D6 LiveKit sends the same event again: while the removal waits, after the end, and after the room is gone", async () => {
    const w = await erasedWorld();
    rooms.push(listed(w));
    const join = joinedEvent(w, `PA_${randomUUID()}`);
    let present = [join.participant];
    let refuse = true;
    const on = services(media({ participants: async () => present, remove: async () => { if (refuse) throw new Error("refused"); present = []; } }));
    const web = await listener(on);
    const steps: string[] = [];
    const note = async (what: string, status: number) => { steps.push(`${what} ${status}: ${(await all()).map((r) => `${String(r.event_id).slice(0, 4)} ${r.work} ${r.state}`).join(", ")}`); };
    try {
      await note("first", (await web.send(join)).status);
      await note("again", (await web.send(join)).status);
      refuse = false;
      await note("again, LiveKit obeys", (await web.send(join)).status);
      await retryInbox(on);
      expect(rooms).toEqual([]);
      await note("after the closing", (await web.send(join)).status);
      expect(await count("event_id LIKE 'eras_%'")).toBe(code === "head" ? 1 : 0);
      expect(await count("state = 'pending'")).toBe(0);
    } finally { await web.app.close(); }
    say(`D6 ${code} ${steps.join(" | ")}`);
    expect(lines.join("\n")).not.toMatch(/call_|RM_|PA_|cp_|EV_|eras_/);
  });

  it("D7 an empty room SID: refused by the webhook; two listed rooms without a SID both end in the sweep", async () => {
    const [a, b] = [await erasedWorld(), await erasedWorld()];
    const join = joinedEvent(a, `PA_${randomUUID()}`);
    const web = await listener(services());
    let status = 0;
    try { status = (await web.send({ ...join, room: { name: a.id, sid: "" } })).status; } finally { await web.app.close(); }
    expect(await count("true")).toBe(0);
    rooms = [a, b].map((w) => ({ ...listed(w), sid: "" }));
    let obey = false;
    const on = services(media({ participants: async (name) => [{ identity: `i_${name}`, sid: `PA_${name}` }], remove: refused,
      close: async (name) => { if (obey) { closed.push(name); rooms = rooms.filter((r) => r.name !== name); } } }));
    await sweepPass(on);
    const stored = await count("event_id LIKE 'eras_%'");
    obey = true;
    for (let i = 0; i < 4; i += 1) { await dueAgain(); await retryInbox(on); }
    say(`D7 ${code} webhook ${status}; sweep: closings stored for two rooms ${stored}, rooms left ${rooms.length}, pending ${await count("state = 'pending'")}`);
    expect(rooms).toEqual([]);
    expect(await count("state = 'pending'")).toBe(0);
  });

  it("D8 alerts of one erased room that never goes, with room_started and two joins", async () => {
    const w = await erasedWorld();
    rooms.push(listed(w));
    const joins = [w.identity.callee, w.identity.caller].map((identity) => joinedEvent(w, `PA_${randomUUID()}`, identity));
    const on = services(media({ close: async () => undefined, participants: async () => joins.map((j) => j.participant), remove: refused }));
    const web = await listener(on);
    try { for (const event of [started(listed(w)), ...joins]) await web.send(event); } finally { await web.app.close(); }
    for (let i = 0; i < 12; i += 1) { await dueAgain(); await retryInbox(on); }
    say(`D8 ${code} pending rows ${await count("state = 'pending'")}, alerts ${alerts}`);
  });

  it("D9 two swept removals: a replacement connection, and a refusal for ever", async () => {
    const w = await erasedWorld();
    rooms.push(listed(w));
    const target = { roomName: w.id, roomSid: w.sid, identity: w.identity.callee, participantSid: "PA_old" };
    const pair = async () => { for (const id of ["swp_a", "swp_b"]) await db.pool.query(`INSERT INTO livekit_inbox
      (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid) VALUES ($1,'participant_joined','remove',0,$2,$3,$4,$5)`,
    [id, w.id, w.sid, target.identity, target.participantSid]); };
    // For ever refused.
    await pair();
    const bad = services(media({ close: async () => undefined, participants: async () => [{ identity: target.identity, sid: "PA_old" }], remove: refused }));
    await Promise.all(["swp_a", "swp_b"].map((id) => removeUncheckable(bad, { id, ...target }, undefined, () => undefined)));
    for (let i = 0; i < 10; i += 1) { await dueAgain(); await retryInbox(bad); }
    const forever = `pending ${await count("state = 'pending'")}, alerts ${alerts}`;
    // A new connection of the same person took the place.
    let present = [{ identity: target.identity, sid: "PA_new" }];
    const good = services(media({ close: async () => undefined, participants: async () => present, remove: async () => { present = []; } }));
    await dueAgain();
    await retryInbox(good);
    const between = (await all()).map((r) => `${String(r.event_id).slice(0, 5)} ${r.work} ${r.state}`).join(", ");
    for (let i = 0; i < 3; i += 1) { await dueAgain(); await retryInbox(good); }
    say(`D9 ${code} refused for ever: ${forever} | replacement: ${between} | inside at the end ${present.length}, pending removals ${await count("state = 'pending' AND work = 'remove'")}`);
    expect(present).toEqual([]);
  });

  it("D9b sweep after sweep whose decision cannot be made while LiveKit refuses: do the rows of one participant grow?", async () => {
    const out: string[] = [];
    for (const mode of ["ended", "erased"] as const) {
      await db.pool.query("DELETE FROM livekit_inbox");
      const w = await createWorld(db.pool, "ended");
      if (mode === "erased") await erase(w.id);
      rooms = [listed(w)];
      const on = services(media({ close: async () => undefined, participants: async () => [{ identity: w.identity.callee, sid: "PA_stays" }], remove: refused }));
      let hits = 0;
      on.pool = guarded((sql, args) => {
        if (/FROM livekit_inbox WHERE event_id = \$1 AND state = 'pending' FOR UPDATE/.test(sql) && String(args?.[0]).startsWith("swp_")) { hits += 1; throw new Error("no decision"); }
      });
      const rows: number[] = [];
      for (let i = 0; i < 8; i += 1) { await sweepPass(on); rows.push(await count("state = 'pending' AND work = 'remove'")); }
      out.push(`${mode}: ${rows.join(",")} (failed decisions ${hits})`);
    }
    say(`D9b ${code} pending removals of one participant after each of 8 sweeps: ${out.join(" | ")}`);
  });

  it("D10 the README's query: nothing stuck, a stuck erased room, a live call, and a name that is not ours", async () => {
    const readme = readFileSync(new URL("../../projects/yaarian/services/backend/README.md", import.meta.url), "utf8");
    const query = readme.split("The room of an erased call is not in that view")[1]!.split("```sql\n")[1]!.split("```")[0]!;
    const ask = async () => (await db.pool.query(query)).rows;
    expect(await ask()).toEqual([]);
    const w = await erasedWorld();
    const live = await createWorld(db.pool, "accepted");
    // A room of another backend on the same LiveKit: its call id is unknown here (own_calls, D-188).
    const foreign: World = { ...w, id: newOpaqueId("call"), sid: `RM_${randomUUID()}` };
    rooms = [w, live, foreign].map(listed);
    const joins = [live, foreign].map((x) => joinedEvent(x, `PA_${randomUUID()}`, "guest"));
    const on = services(media({ close: async () => undefined, remove: refused,
      participants: async (name) => joins.filter((j) => j.room.name === name).map((j) => j.participant) }));
    let fail = true;
    const web = await listener({ ...on, pool: guarded((sql) => { if (fail && /LEFT JOIN call_refs/.test(sql)) throw new Error("database busy"); }) });
    try {
      expect((await web.send(joins[1]!)).status).toBe(503);
      fail = false;
      await web.send(joins[0]!);
      await web.send(started(listed(w)));
    } finally { await web.app.close(); }
    for (let i = 0; i < 8; i += 1) { await dueAgain(); await retryInbox(on); }
    const name = (id: string) => (id === w.id ? "erased" : id === live.id ? "LIVE" : id === foreign.id ? "NOT OURS" : "?");
    const rows = await ask();
    say(`D10 ${code} alerted rows: ${(await all()).filter((r) => r.alerted).map((r) => `${name(r.room_name)} ${r.work}`).join(", ")}; the query lists: `
      + `${rows.map((r) => `${name(r.call_id)} ${r.kind} ${r.work} ${r.attempts}`).join(", ")}; columns ${Object.keys(rows[0] ?? {}).join(",")}`);
  });

  it("D11 real LiveKit: a join alone, two rows of one room, and the room made again", async () => {
    const w = await erasedWorld();
    const live = liveKitMedia(db.config);
    const on = services(live);
    const web = await listener(on);
    const sids: string[] = [];
    try {
      for (let round = 0; round < 2; round += 1) {
        const sid = await live.open(w.id, `opus-r2-${round}`);
        sids.push(sid);
        for (const identity of [w.identity.caller, w.identity.callee]) {
          expect((await web.send({ ...joinedEvent(w, `PA_${randomUUID()}`, identity), room: { name: w.id, sid } })).status).toBe(204);
        }
        expect(await count("state = 'pending' AND kind = 'room_started'")).toBe(1);
        await retryInbox(on);
        expect(await live.probe(w.id)).toBeNull();
        expect(await count("state = 'pending'")).toBe(0);
      }
      expect(sids[0]).not.toBe(sids[1]);
      say(`D11 ${code} real container: closed twice after joins alone, two different SIDs`);
    } finally { await web.app.close(); await live.close(w.id, []).catch(() => undefined); }
  });
});
