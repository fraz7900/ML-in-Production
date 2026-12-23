// T-041 S4b, one-off and not committed: records, for friend calls, every reply of the token route and every outcome of the
// join check together with the SQL statements each one ran. Run on aa65f224's sources and again after the change, then
// compare the two files. The path of the output file comes from S4B_RECORD.
import { writeFileSync } from "node:fs";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, insertJoin, type World } from "./join-fixtures.js";
import { Delivery } from "./delivery.js";
import type { RateLimiter } from "./limits.js";
import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { drainDetached, processInboxEvent } from "./rooms/join-check.js";
import type { Media, RoomInfo } from "./rooms/media.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const output = process.env.S4B_RECORD;

const norm = (value: unknown): unknown => {
  if (value instanceof Date) return "<date>";
  if (Array.isArray(value)) return value.map(norm);
  if (typeof value === "number") return Math.abs(value) > 1000 ? "<n>" : value;
  if (typeof value !== "string") return value;
  return value.replace(/(acct|call|fshp|fr|cp|room|treq|msg|syn|EV|PA)_[A-Za-z0-9_-]+/g, "$1_*")
    .replace(/\b[0-9a-f]{64}\b/g, "<hash>").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<date>");
};

let watched: string | undefined;
let log: string[] = [];
let serial = 0;
const prototype = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
const original = prototype.query;

describe.skipIf(skipDbTests || !output)("S4b friend-call record", { timeout: 300_000 }, () => {
  let suite: Suite;
  const records: Record<string, unknown> = {};
  beforeAll(async () => {
    suite = await isolatedDatabase();
    prototype.query = function (this: { connectionParameters?: { application_name?: string } }, ...args: unknown[]) {
      if (watched && this.connectionParameters?.application_name === watched) {
        const [first, second] = args as [string | { text: string; values?: unknown[] }, unknown];
        const text = typeof first === "string" ? first : first.text;
        const values = Array.isArray(second) ? second : typeof first === "string" ? [] : first.values ?? [];
        log.push(`${text.replace(/\s+/g, " ").trim().replace(/(_timeout = )\d+/, "$1N")} ${JSON.stringify(norm(values))}`);
      }
      return original.apply(this, args);
    };
  }, 30_000);
  afterAll(async () => {
    prototype.query = original;
    writeFileSync(output!, `${JSON.stringify(records, null, 1)}\n`);
    await suite?.close();
  }, 30_000);

  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);

  type Ctx = { callId: string; friendship: string; me: User; other: User; stub: ReturnType<typeof roomStub> };
  type Change = (ctx: Ctx) => Promise<unknown>;

  async function mint(name: string, options: { before?: Change; during?: Change; by?: "callee" | "caller" | "stranger"; ring?: boolean }) {
    const stub = roomStub();
    serial += 1; // its own rate-limit counters: one registration limit per prefix
    const s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}_${serial}` }, {}, stub.media);
    try {
      const [callee, caller, stranger] = await s.users(3);
      const friendship = await s.callEnabled(callee!, caller!);
      const created = await s.send(s.role("setup"), "POST", "/v1/calls", caller, { friendshipId: friendship });
      const callId = created.json<{ id: string }>().id;
      if (!options.ring) {
        const accepted = await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, callee, { callId, action: "accept" });
        expect(accepted.statusCode).toBe(200);
      }
      const by = options.by ?? "callee";
      const me = by === "callee" ? callee! : by === "caller" ? caller! : stranger!;
      const ctx: Ctx = { callId, friendship, me, other: by === "callee" ? caller! : callee!, stub };
      await options.before?.(ctx);
      const role = s.role("friend");
      await role.app.ready();
      log = [];
      (globalThis as any).zzLog = [];
      watched = role.appName;
      const gate = options.during ? stub.armProbe() : undefined;
      const pending = s.start(() => s.send(role, "POST", `/v1/calls/${callId}/token`, me));
      if (gate) {
        await Promise.race([gate.entered, pending.promise]);
        const paused = watched;
        watched = undefined;
        await options.during!(ctx);
        watched = paused;
        gate.release();
      }
      const reply = await pending.promise;
      await drainDetached({ pool: role.pool, config: { ...suite.config, DEPLOY_ENV: "test" } });
      await new Promise((resolve) => setTimeout(resolve, 100));
      watched = undefined;
      const body = reply.statusCode === 200 ? Object.keys(reply.json<object>()) : reply.json<unknown>();
      const grant = reply.statusCode === 200
        ? (JSON.parse(Buffer.from(reply.json<{ token: string }>().token.split(".")[1]!, "base64url").toString()) as { video: unknown }).video
        : undefined;
      records[`token: ${name}`] = { status: reply.statusCode, body, grant: norm(JSON.stringify(grant ?? null)),
        cache: reply.headers["cache-control"] ?? null, headers: Object.keys(reply.headers).sort(), length: reply.statusCode === 200 ? 0 : reply.headers["content-length"],
        line: ((globalThis as any).zzLog as string[]).filter((l) => l.includes("/token")).map((l) => { const { duration, ...rest } = JSON.parse(l); return rest; }), sql: log };
    } finally {
      watched = undefined;
      stub.releaseAll();
      await s.finish();
    }
  }

  const reasons: Array<[string, Change]> = [
    ["own consent off", (c) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [c.friendship, c.me.accountId])],
    ["friend consent off", (c) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [c.friendship, c.other.accountId])],
    ["blocked", (c) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [c.other.accountId, c.me.accountId])],
    ["friendship removed", (c) => sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [c.friendship])],
    ["other suspended", (c) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [c.other.accountId])],
    ["other not adult", (c) => sql("UPDATE accounts SET declared_adult = false WHERE id = $1", [c.other.accountId])],
    ["not warmed up", async (c) => {
      await sql("UPDATE friendships SET since = clock_timestamp(), warmed_up_at = NULL WHERE id = $1", [c.friendship]);
    }],
  ];

  it("token route", async () => {
    await mint("callee ok", {});
    await mint("caller ok", { by: "caller" });
    await mint("stranger", { by: "stranger" });
    await mint("ringing", { ring: true, by: "caller" });
    await mint("ring window passed", { ring: true, by: "caller",
      before: (c) => sql("UPDATE calls SET created_at = clock_timestamp() - interval '1 hour', ring_expires_at = clock_timestamp() - interval '59 minutes' WHERE id = $1", [c.callId]) });
    await mint("ended", { before: (c) => sql("UPDATE calls SET state = 'ended' WHERE id = $1", [c.callId]) });
    await mint("ended during the probe", { during: (c) => sql("UPDATE calls SET state = 'ended' WHERE id = $1", [c.callId]) });
    await mint("past the deadline", { before: (c) => sql(`UPDATE calls SET created_at = clock_timestamp() - interval '4 hours',
      accepted_at = clock_timestamp() - interval '4 hours', ring_expires_at = clock_timestamp() - interval '239 minutes' WHERE id = $1`, [c.callId]) });
    await mint("callee other session", { before: (c) => sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [c.callId]) });
    await mint("callee other session during the probe", { during: (c) => sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [c.callId]) });
    await mint("cleanup pending", { before: (c) => sql("INSERT INTO room_cleanup (call_id) VALUES ($1)", [c.callId]) });
    await mint("never provisioned", { before: (c) => sql("UPDATE calls SET room_provisioned_once = false WHERE id = $1", [c.callId]) });
    await mint("room missing, repaired", { before: async (c) => { c.stub.rooms.delete(c.callId); } });
    await mint("room stale", { before: async (c) => { c.stub.rooms.set(c.callId, { nonce: "room_other", sid: "RM_other" }); } });
    await mint("pending attempt settled", { before: async (c) => {
      await sql("UPDATE calls SET room_nonce = NULL, room_sid = NULL WHERE id = $1", [c.callId]);
      await sql("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_P1', 'repair', 'ambiguous')", [c.callId]);
      c.stub.rooms.set(c.callId, { nonce: "room_P1", sid: "RM_P1" });
    } });
    for (const [reason, change] of reasons) {
      for (const by of ["callee", "caller"] as const) {
        await mint(`${reason}, ${by}, before`, { by, before: change });
        await mint(`${reason}, ${by}, during the probe`, { by, during: change });
      }
    }
  });


  const both = (...changes: Change[]): Change => async (c) => { for (const change of changes) await change(c); };
  const ended: Change = (c) => sql("UPDATE calls SET state = 'ended' WHERE id = $1", [c.callId]);
  const otherSession: Change = (c) => sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [c.callId]);
  const cleanup: Change = (c) => sql("INSERT INTO room_cleanup (call_id) VALUES ($1)", [c.callId]);
  const late: Change = (c) => sql(`UPDATE calls SET created_at = clock_timestamp() - interval '4 hours',
    accepted_at = clock_timestamp() - interval '4 hours', ring_expires_at = clock_timestamp() - interval '239 minutes' WHERE id = $1`, [c.callId]);
  it("extra: a reason on a call in another state", async () => {
    for (const [reason, change] of reasons) {
      await mint(`${reason} + ended`, { by: "caller", before: both(change, ended) });
      await mint(`${reason} + ended, callee`, { by: "callee", before: both(change, ended) });
      await mint(`${reason} + ringing`, { by: "caller", ring: true, before: change });
      await mint(`${reason} + ringing, callee`, { by: "callee", ring: true, before: change });
      await mint(`${reason} + other session`, { by: "callee", before: both(change, otherSession) });
      await mint(`${reason} + past the deadline`, { by: "caller", before: both(change, late) });
      await mint(`${reason} + cleanup`, { by: "caller", before: both(change, cleanup) });
      await mint(`${reason} + cleanup during the probe`, { by: "caller", before: change, during: undefined as never });
    }
  });
  it("extra: two reasons at once, so that the order shows", async () => {
    for (const [i, [a, first]] of reasons.entries()) for (const [b, second] of reasons.slice(i + 1)) {
      await mint(`${a} + ${b}`, { by: "caller", before: both(first, second) });
      await mint(`${a} + ${b}, during the probe`, { by: "caller", during: both(first, second) });
    }
  });

  async function join(name: string, options: { mutate?: (w: World) => Promise<unknown>; caller?: boolean; kind?: string;
    rooms?: (w: World) => RoomInfo[]; identity?: string; rs?: string; state?: string }) {
    const appName = `s4b_join_${suite.redisPrefix}`.slice(0, 63);
    const pool = new pg.Pool({ connectionString: suite.config.DATABASE_URL, application_name: appName });
    try {
      const w = await createWorld(suite.pool, options.state ?? "accepted");
      let rooms: RoomInfo[] = options.rooms?.(w) ?? [{ name: w.id, sid: w.sid, metadata: w.nonce }];
      const media: Media = {
        probe: async () => null, open: async () => "RM_new", occupied: async () => false, participants: async () => [],
        remove: async () => undefined, rooms: async (names) => rooms.filter((room) => names.includes(room.name)),
        close: async (id) => { rooms = rooms.filter((room) => room.name !== id); },
      };
      const config = { ...suite.config, DEPLOY_ENV: "test" as const };
      const services: Services = { pool, config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media, warnRoomCleanup: () => undefined };
      await options.mutate?.(w);
      const event = await insertJoin(suite.pool, w, { identity: options.identity ?? (options.caller ? w.identity.caller : w.identity.callee),
        ...(options.rs ? { rs: options.rs } : {}) });
      if (options.kind) await sql("UPDATE livekit_inbox SET kind = $2 WHERE event_id = $1", [event.id, options.kind]);
      log = [];
      watched = appName;
      const outcome = await processInboxEvent(services, event.id).catch((error: unknown) => (error as Error).name);
      await drainDetached(services);
      watched = undefined;
      const state = (await sql(`SELECT c.state, i.work, i.state AS inbox,
        (SELECT count(*)::int FROM room_cleanup WHERE call_id = c.id) AS cleanups
        FROM calls c, livekit_inbox i WHERE c.id = $1 AND i.event_id = $2`, [w.id, event.id])).rows[0];
      records[`join: ${name}`] = { outcome, after: state, sql: log };
    } finally {
      watched = undefined;
      await pool.end();
    }
  }

  it("join check", async () => {
    await join("callee allowed", {});
    await join("caller allowed", { caller: true });
    await join("not a participant", { identity: "cp_stranger" });
    await join("ringing", { state: "ringing" });
    await join("ended", { state: "ended" });
    await join("ring window passed", { state: "ringing", mutate: (w) => sql("UPDATE calls SET created_at = clock_timestamp() - interval '1 hour', ring_expires_at = clock_timestamp() - interval '59 minutes' WHERE id = $1", [w.id]) });
    await join("past the deadline", { mutate: (w) => sql(`UPDATE calls SET created_at = clock_timestamp() - interval '4 hours',
      accepted_at = clock_timestamp() - interval '4 hours', ring_expires_at = clock_timestamp() - interval '239 minutes' WHERE id = $1`, [w.id]) });
    await join("old room SID in the event", { rs: "RM_old" });
    await join("stale room", { rooms: (w) => [{ name: w.id, sid: "RM_other", metadata: "room_other" }] });
    await join("room absent", { rooms: () => [] });
    await join("cleanup pending", { mutate: (w) => sql("INSERT INTO room_cleanup (call_id) VALUES ($1)", [w.id]) });
    await join("room not ready", { mutate: (w) => sql("UPDATE calls SET room_ready_at = NULL WHERE id = $1", [w.id]) });
    await join("room_started, live", { kind: "room_started" });
    await join("room_started, ended", { kind: "room_started", state: "ended" });
    const joinReasons: Array<[string, (w: World) => Promise<unknown>]> = [
      ["own consent off", (w) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [w.friendship, w.callee])],
      ["friend consent off", (w) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [w.friendship, w.caller])],
      ["blocked", (w) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [w.caller, w.callee])],
      ["friendship removed", (w) => sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [w.friendship])],
      ["other suspended", (w) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.caller])],
      ["other not adult", (w) => sql("UPDATE accounts SET declared_adult = false WHERE id = $1", [w.caller])],
      ["not warmed up", (w) => sql("UPDATE friendships SET since = clock_timestamp(), warmed_up_at = NULL WHERE id = $1", [w.friendship])],
    ];
    for (const [reason, mutate] of joinReasons) await join(reason, { mutate });
    for (const [reason, mutate] of joinReasons) {
      await join(`${reason}, the caller joins`, { mutate, caller: true });
      await join(`${reason}, ended`, { mutate, state: "ended" });
      await join(`${reason}, ringing`, { mutate, state: "ringing" });
      await join(`${reason}, old room`, { mutate, rs: "RM_old" });
      await join(`${reason}, stale room`, { mutate, rooms: (w) => [{ name: w.id, sid: "RM_other", metadata: "room_other" }] });
      await join(`${reason}, stranger`, { mutate, identity: "cp_stranger" });
    }
  });
});
