// T-041 S4b (design t041-s4-rooms.md, sections 2, 5 and 8): the token route and the join check decide by the kind of the
// call. A practice call needs every fact of the contract; every refusal of its token looks the same and only the log names
// the reason. A kind this version does not know is refused, never treated as a friend call.
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { newOpaqueId, type CallRefusalReason } from "@yaarian/shared";
import pg, { type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { acceptDigest } from "./calls/accept-session.js";
import type { CallRow } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin, postSigned, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { joinRefusalReason, roomDecision, type RoomContext } from "./rooms/eligibility.js";
import {
  drainDetached, firstRefusal, firstTime, MAX_LOGGED_REFUSALS, processInboxEvent, retryInbox, SWEEP_EVENT_PREFIX,
} from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { seedPracticeCall, type SeedPracticeOptions } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

interface Person { accountId: string; sessionToken: string }
interface Practice { callId: string; requestId: string; sid: string; caller: Person; callee: Person }
type Change = (call: Practice) => Promise<unknown>;

// Only the app's own connections carry this name, so only its statements are recorded.
const APP_NAME = `s4b_app_${randomUUID().slice(0, 8)}`;
const clientPrototype = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
const originalQuery = clientPrototype.query;
const tokenHash = (person: Person) => createHash("sha256").update(person.sessionToken).digest("hex");

describe.skipIf(skipDbTests)("T-041 S4b: token and join check by the kind of the call", { timeout: 40_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let appPool: pg.Pool;
  let services: Services;
  let statements: string[] | undefined;
  const stub = roomStub();
  const lines: string[] = [];

  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);
  const enable = (on: boolean) => sql("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", [on]);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    appPool = new pg.Pool({ connectionString: suite.config.DATABASE_URL, application_name: APP_NAME });
    const push = { standard: async () => undefined, voip: async () => undefined };
    app = buildApp({ config: { ...suite.config, LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 }, pool: appPool,
      redisPrefix: suite.redisPrefix, media: stub.media, push, log: (line) => lines.push(line) });
    await app.ready();
    clientPrototype.query = function (this: { connectionParameters?: { application_name?: string } }, ...args: unknown[]) {
      if (statements && this.connectionParameters?.application_name === APP_NAME) {
        const first = args[0] as string | { text: string };
        statements.push((typeof first === "string" ? first : first.text).replace(/\s+/g, " ").trim());
      }
      return originalQuery.apply(this, args);
    };
    services = { pool: suite.pool, config: { ...suite.config, DEPLOY_ENV: "test" }, delivery: new Delivery(undefined),
      rate: {} as RateLimiter, media: stub.media, warnRoomCleanup: () => undefined };
    await enable(true);
  }, 30_000);
  afterEach(async () => { await drainDetached(services); await enable(true); });
  afterAll(async () => {
    clientPrototype.query = originalQuery;
    await app?.close();
    await appPool?.end();
    await suite?.close();
  }, 30_000);

  async function session(accountId: string): Promise<Person> {
    const person = { accountId, sessionToken: `yr1_${randomBytes(32).toString("base64url")}` };
    await sql("INSERT INTO sessions VALUES ($1, $2, clock_timestamp() + interval '1 day')", [tokenHash(person), accountId]);
    return person;
  }
  // Written directly: the registration route allows only so many per minute. Letters only: a handle may hold few digits.
  async function register(): Promise<Person> {
    const accountId = newOpaqueId("acct");
    const handle = `rk${randomUUID().replaceAll("-", "").slice(0, 14).replace(/[0-9]/g, (digit) => "ghijklmnop"[Number(digit)]!)}`;
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)",
      [accountId, handle]);
    return session(accountId);
  }

  // An accepted practice call that may run: switch on, both emails confirmed, the callee's session accepted, room ready.
  async function practice(options: SeedPracticeOptions = {}): Promise<Practice> {
    const [caller, callee] = [await register(), await register()];
    await sql("UPDATE accounts SET email_confirmed_at = clock_timestamp() WHERE id = ANY($1)", [[caller.accountId, callee.accountId]]);
    const nonce = newOpaqueId("room");
    const sid = `RM_${randomUUID()}`;
    const { callId, requestId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId,
      { roomNonce: nonce, roomSid: sid, roomReadyAt: new Date(), ...options });
    await sql(`UPDATE calls SET room_provisioned_once = true,
      accept_session_digest = CASE WHEN state = 'accepted' THEN $2 END WHERE id = $1`,
    [callId, acceptDigest(callId, tokenHash(callee))]);
    stub.rooms.set(callId, { nonce, sid });
    return { callId, requestId, sid, caller, callee };
  }

  // The token request, with the fixed code of its log line. The line carries nothing but the request and that code.
  async function ask(call: Practice, who: Person) {
    const from = lines.length;
    const reply = await app.inject({ method: "POST", url: `/v1/calls/${call.callId}/token`,
      headers: { authorization: `Bearer ${who.sessionToken}` } });
    const logged = () => lines.slice(from).map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((entry) => entry.route === "/v1/calls/:callId/token");
    for (let turn = 0; !logged() && turn < 200; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    const entry = logged()!;
    expect(Object.keys(entry).filter((key) => !["method", "route", "status", "duration", "error"].includes(key))).toEqual([]);
    const headers = Object.fromEntries(Object.entries(reply.headers).filter(([key]) => key !== "date"));
    return { status: reply.statusCode, body: reply.json<{ token?: string; error?: string }>(), code: entry.error, headers };
  }
  const refused = (code: CallRefusalReason | "not_accepted") =>
    expect.objectContaining({ status: 403, body: { error: "not_accepted" }, code });

  // A stored `participant_joined` of this person, still to be decided.
  async function arrived(call: Practice, who: Person, over: { identity?: string; rs?: string } = {}) {
    const { rows } = await sql(`INSERT INTO call_participants VALUES ($1, $2, $3)
      ON CONFLICT (call_id, account_id) DO UPDATE SET identity = call_participants.identity RETURNING identity`,
    [call.callId, who.accountId, newOpaqueId("cp")]);
    const world = { id: call.callId, sid: call.sid, identity: { callee: (rows[0] as { identity: string }).identity } } as World;
    return (await insertJoin(suite.pool, world, over)).id;
  }
  const join = async (call: Practice, who: Person, over: { identity?: string; rs?: string } = {}) =>
    processInboxEvent(services, await arrived(call, who, over));

  // What the join check is told, for a participant in the current room.
  async function decide(call: Practice, over: Partial<RoomContext> = {}) {
    const row = (await sql("SELECT * FROM calls WHERE id = $1", [call.callId])).rows[0] as CallRow;
    const client = await suite.pool.connect();
    try {
      return await roomDecision(client, services, "join", { call: row, friendship: null, accounts: new Map(), now: new Date(),
        callState: row.state, requesterIsParticipant: true, roomCurrent: true, ...over });
    } finally {
      client.release();
    }
  }

  it("S4b-1: the caller and the accepting session get a token, and both joins stay", async () => {
    const call = await practice();
    for (const who of [call.caller, call.callee]) {
      const reply = await ask(call, who);
      expect(reply.status).toBe(200);
      const claims = JSON.parse(Buffer.from(reply.body.token!.split(".")[1]!, "base64url").toString()) as { sub: string };
      expect(await join(call, who, { identity: claims.sub })).toBe("allowed");
    }
  });

  const person = (column: string, value: unknown, side: "caller" | "callee"): Change => (call) =>
    sql(`UPDATE accounts SET ${column} = $2 WHERE id = $1`, [call[side].accountId, value]);
  const restrict = (side: "caller" | "callee", until: string, kind = "practice"): Change => (call) =>
    sql(`INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) VALUES ($1, $2, ${until})`, [call[side].accountId, kind]);
  const block = (from: "caller" | "callee"): Change => (call) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)",
    from === "caller" ? [call.caller.accountId, call.callee.accountId] : [call.callee.accountId, call.caller.accountId]);
  // The table refuses a call that does not match its request, so these rows are made in this suite's schema only.
  const unbind = (assignment: string): Change => async (call) => {
    await sql("ALTER TABLE calls DROP CONSTRAINT IF EXISTS calls_talk_request_binding_fkey");
    await sql("ALTER TABLE talk_requests DISABLE TRIGGER talk_requests_guard");
    const other = assignment.includes("$2") ? [(await register()).accountId] : [];
    await sql(`UPDATE talk_requests SET ${assignment} WHERE id = $1`, [call.requestId, ...other]);
  };

  const wrong: Array<[string, CallRefusalReason, "caller" | "callee", Change]> = [
    ["the switch is off", "kind_disabled", "caller", () => enable(false)],
    ["the caller blocked the callee", "blocked", "callee", block("caller")],
    ["the callee blocked the caller", "blocked", "caller", block("callee")],
    ["the callee is suspended", "suspended", "caller", person("status", "suspended", "callee")],
    ["the caller is banned", "suspended", "callee", person("status", "banned", "caller")],
    ["the callee is restricted until cleared", "restricted", "caller", restrict("callee", "NULL")],
    ["the caller is restricted for an hour", "restricted", "callee", restrict("caller", "clock_timestamp() + interval '1 hour'")],
    ["the caller is not declared adult", "not_adult", "callee", person("declared_adult", false, "caller")],
    ["the callee is not declared adult", "not_adult", "caller", person("declared_adult", false, "callee")],
    ["the request is not accepted", "binding_invalid", "caller", unbind("status = 'declined'")],
    ["the request is of the other kind", "binding_invalid", "caller", unbind("kind = 'open'")],
    ["the request has another requester", "binding_invalid", "caller", unbind("requester = $2")],
    ["the request has another recipient", "binding_invalid", "caller", unbind("recipient = $2")],
    ["the call has ended", "not_accepted", "caller", (call) => sql(`UPDATE calls SET state = 'ended', ended_at = clock_timestamp(),
      end_kind = 'hangup', accept_session_digest = NULL WHERE id = $1`, [call.callId])],
  ];
  it.each(wrong)("S4b-2: %s: no token, the join is removed, the log says %s", async (_name, reason, asker, change) => {
    const call = await practice();
    await change(call);
    expect(await ask(call, call[asker])).toEqual(refused(reason));
    expect(await decide(call)).toEqual({ eligible: false, reason });
    expect(await join(call, call.callee)).toBe("denied");
  });

  it("S4b-2: another session of the callee gets no token; the join has no session and stays", async () => {
    const call = await practice();
    await sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [call.callId]);
    expect(await ask(call, call.callee)).toEqual(refused("other_session"));
    expect(await join(call, call.callee)).toBe("allowed");
  });

  it("S4b-2: an unknown identity and an old room are removed", async () => {
    const call = await practice();
    expect(await join(call, call.callee, { identity: newOpaqueId("cp") })).toBe("denied");
    expect(await join(call, call.callee, { rs: "RM_old" })).toBe("denied");
    expect(await decide(call, { requesterIsParticipant: false })).toEqual({ eligible: false, reason: "not_participant" });
    expect(await decide(call, { roomCurrent: false })).toEqual({ eligible: false, reason: "room_outdated" });
  });

  it("S4b-2: a call past its planned end is refused", async () => {
    const call = await practice();
    await sql(`UPDATE calls SET created_at = clock_timestamp() - interval '40 minutes',
      accepted_at = clock_timestamp() - interval '40 minutes', planned_end_at = clock_timestamp() - interval '1 minute' WHERE id = $1`,
    [call.callId]);
    expect(await decide(call)).toEqual({ eligible: false, reason: "past_deadline" });
    expect(await join(call, call.callee)).toBe("denied");
    expect((await ask(call, call.caller)).body.token).toBeUndefined();
  });

  it("S4b-2: a restriction that is over, or one for another kind, refuses nothing", async () => {
    const call = await practice();
    await restrict("caller", "clock_timestamp() - interval '1 second'")(call);
    await restrict("callee", "NULL", "open")(call);
    expect((await ask(call, call.caller)).status).toBe(200);
    expect(await join(call, call.callee)).toBe("allowed");
  });

  it.each(["caller", "callee"] as const)("S4b-3: the %s has no confirmed email: refused; set, allowed; set back, refused", async (side) => {
    const call = await practice();
    const confirm = (value: string) => sql(`UPDATE accounts SET email_confirmed_at = ${value} WHERE id = $1`, [call[side].accountId]);
    await confirm("NULL");
    for (const who of [call.caller, call.callee]) expect(await ask(call, who)).toEqual(refused("email_not_confirmed"));
    expect(await join(call, call.callee)).toBe("denied");
    await confirm("clock_timestamp()");
    expect((await ask(call, call[side])).status).toBe(200);
    expect(await join(call, call[side])).toBe("allowed");
    await confirm("NULL");
    expect(await join(call, call[side])).toBe("denied");
    expect(await ask(call, call[side])).toEqual(refused("email_not_confirmed"));
  });

  it.each([["open", "not_supported"], ["future", "unknown_kind"]] as const)("S4b-4: a %s call gives no token and no join (%s)", async (kind, reason) => {
    const call = await practice(kind === "open" ? { kind: "open" } : {});
    if (kind === "future") {
      await sql("ALTER TABLE calls DROP CONSTRAINT IF EXISTS calls_talk_request_binding_fkey, DROP CONSTRAINT IF EXISTS calls_kind_check");
      await sql("UPDATE calls SET kind = 'future' WHERE id = $1", [call.callId]);
    }
    // Such a call has no deadline yet, so this first request ends it. After that it is refused as any ended call is,
    // before its kind is read.
    expect(await ask(call, call.caller)).toEqual(refused(reason));
    expect(await join(call, call.callee)).toBe("denied");
    expect(await ask(call, call.caller)).toEqual(refused("not_accepted"));
  });

  it("S4b-4: open, an unknown kind and a friend call without its friendship are refused without reading a fact", async () => {
    const unread = { query: async () => { throw new Error("a fact was read"); } } as unknown as PoolClient;
    const context = (kind: string): RoomContext => ({ call: { id: "call_x", kind } as unknown as CallRow, friendship: undefined,
      accounts: new Map(), now: new Date(), callState: "accepted", requesterIsParticipant: true, sessionAllowed: true, roomCurrent: true });
    for (const stage of ["token", "join"] as const) {
      for (const [kind, reason] of [["open", "not_supported"], ["future", "unknown_kind"], ["friend", "not_friends"]] as const) {
        expect(await roomDecision(unread, services, stage, context(kind))).toEqual({ eligible: false, reason });
      }
    }
  });

  // The request is parked on its own call row lock; what commits meanwhile must count.
  async function whileParked<T>(call: Practice, request: () => Promise<T>, change: (holder: PoolClient) => Promise<unknown>) {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]);
      const { pid } = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0] as { pid: number };
      let done = false;
      const pending = request().finally(() => { done = true; });
      const parked = "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)) AND query LIKE '%FOR UPDATE'";
      for (let turn = 0; !(await sql(parked, [pid])).rowCount; turn += 1) {
        if (done || turn > 300) throw new Error("the request never waited for the call row");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await change(holder);
      await holder.query("COMMIT");
      return await pending;
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  }
  const commits: Array<[CallRefusalReason, (call: Practice) => (holder: PoolClient) => Promise<unknown>]> = [
    ["blocked", (call) => (holder) => holder.query("INSERT INTO blocks (blocker, target) VALUES ($1, $2)",
      [call.callee.accountId, call.caller.accountId])],
    ["kind_disabled", () => (holder) => holder.query("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'")],
  ];
  it.each(commits)("S4b-5: %s committed while the token waits for its lock wins", async (reason, change) => {
    const call = await practice();
    expect(await whileParked(call, () => ask(call, call.caller), change(call))).toEqual(refused(reason));
  });
  it.each(commits)("S4b-5: %s committed while the join check waits for its lock wins", async (_reason, change) => {
    const call = await practice();
    const event = await arrived(call, call.callee);
    expect(await whileParked(call, () => processInboxEvent(services, event), change(call))).toBe("denied");
  });

  const send = (who: Person, url: string, payload: object) =>
    app.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${who.sessionToken}` } });
  const hangUp = (call: Practice, by: Person) => send(by, `/v1/calls/${call.callId}/actions`, { callId: call.callId, action: "end" });
  const settled = (call: Practice) => expect.poll(async () => (await sql(`SELECT state,
    EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id) AS cleaning FROM calls c WHERE id = $1`, [call.callId])).rows[0])
    .toEqual({ state: "ended", cleaning: false });
  const passPlannedEnd = (call: Practice) => sql(`UPDATE calls SET created_at = clock_timestamp() - interval '40 minutes',
    accepted_at = clock_timestamp() - interval '40 minutes', planned_end_at = clock_timestamp() - interval '1 minute' WHERE id = $1`,
  [call.callId]);

  // All that a refused person can see or time: the reply, the statements it ran, whether it waited for the call row that
  // another transaction holds, and whether it asked for the room.
  async function observed(call: Practice, who: Person) {
    const probes = stub.probes();
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]);
      const { pid } = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0] as { pid: number };
      let done = false;
      let waited = false;
      const ran: string[] = [];
      statements = ran;
      const pending = ask(call, who).finally(() => { done = true; });
      while (!done && !waited) {
        waited = Boolean((await sql("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await holder.query("ROLLBACK");
      return { ...await pending, waited, statements: ran, probes: stub.probes() - probes };
    } finally {
      statements = undefined;
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  }
  type Seen = Array<[string, Awaited<ReturnType<typeof observed>>]>;
  // One path: the answers are the same in all that the person can see. The log code is not theirs to see.
  const expectOnePath = (seen: Seen) => {
    const visible = (seen: Seen[number][1]) => ({ ...seen, code: undefined });
    const first = visible(seen[0]![1]);
    expect(first).toMatchObject({ status: 403, body: { error: "not_accepted" }, waited: false, probes: 0 });
    for (const [name, other] of seen) expect(visible(other), name).toEqual(first);
  };

  // What the other person did, or what became of them, before the refused request. `me` is the person who asks.
  type Ending = (call: Practice, other: Person, me: Person) => Promise<unknown>;
  const afterHangUp = (change: (other: Person) => Promise<unknown>): Ending => async (call, other) => {
    await hangUp(call, other);
    await settled(call);
    await change(other);
  };
  const endings: Array<[string, Ending]> = [
    ["a hang-up", (call, other) => hangUp(call, other)],
    ["a block", (_call, other, me) => send(other, "/v1/blocks", { accountId: me.accountId })],
    ["a suspension", afterHangUp((other) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [other.accountId]))],
    ["a restriction", afterHangUp((other) => sql("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', NULL)", [other.accountId]))],
    ["a missing email", afterHangUp((other) => sql("UPDATE accounts SET email_confirmed_at = NULL WHERE id = $1", [other.accountId]))],
    ["a planned end that passed", async (call, other) => { await passPlannedEnd(call); await ask(call, other); }],
  ];

  it("S4b-6: every refusal of an ended call runs the same statements and waits for nothing, whoever asks", async () => {
    const seen: Seen = [];
    for (const [ending, end] of endings) {
      for (const asker of ["caller", "accepting session", "other session"]) {
        const call = await practice();
        const me = asker === "caller" ? call.caller
          : asker === "accepting session" ? call.callee : await session(call.callee.accountId);
        await end(call, asker === "caller" ? call.callee : call.caller, me);
        await settled(call);
        seen.push([`${ending}, ${asker}`, await observed(call, me)]);
      }
    }
    expectOnePath(seen);
    expect(new Set(seen.map(([, answer]) => answer.code))).toEqual(new Set(["not_accepted"]));
  }, 60_000);

  it("S4b-6: a running call refuses for the other person's state along one path, without a wait", async () => {
    const reasons: Array<[CallRefusalReason, Ending]> = [
      ["blocked", (_call, other, me) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [other.accountId, me.accountId])],
      ["suspended", (_call, other) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [other.accountId])],
      ["restricted", (_call, other) => sql("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', NULL)", [other.accountId])],
      ["email_not_confirmed", (_call, other) => sql("UPDATE accounts SET email_confirmed_at = NULL WHERE id = $1", [other.accountId])],
      ["kind_disabled", () => enable(false)],
    ];
    const seen: Seen = [];
    for (const [reason, change] of reasons) {
      for (const asker of ["caller", "callee"] as const) {
        const call = await practice();
        await change(call, call[asker === "caller" ? "callee" : "caller"], call[asker]);
        const result = await observed(call, call[asker]);
        expect(result.code).toBe(reason);
        seen.push([`${reason}, ${asker}`, result]);
        await enable(true);
      }
    }
    expectOnePath(seen);
  }, 60_000);

  it("S4b-7: after a call has ended the log calls no session of the callee another session", async () => {
    for (const second of [false, true]) {
      const call = await practice();
      await hangUp(call, call.caller);
      await settled(call);
      expect(await ask(call, second ? await session(call.callee.accountId) : call.callee)).toEqual(refused("not_accepted"));
    }
    const late = await practice();
    await passPlannedEnd(late);
    expect(await ask(late, late.callee)).toEqual(refused("not_accepted"));
  });

  it("S4b-2: a token request past the planned end ends the call, and the refusal keeps that end", async () => {
    const call = await practice();
    await passPlannedEnd(call);
    expect(await ask(call, call.caller)).toEqual(refused("not_accepted"));
    expect((await sql("SELECT state, end_kind FROM calls WHERE id = $1", [call.callId])).rows)
      .toEqual([{ state: "ended", end_kind: "time_up" }]);
  });

  it("S4b-5: another session that wins while the token probes the room gets no token", async () => {
    const call = await practice();
    const gate = stub.armProbe();
    const pending = ask(call, call.callee);
    await gate.entered;
    await sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [call.callId]);
    gate.release();
    expect(await pending).toEqual(refused("other_session"));
  });

  it("S4b-4: a practice call for which the statement returns no row is refused", async () => {
    const none = { query: async () => ({ rows: [] }) } as unknown as PoolClient;
    const call = { id: "call_none", kind: "practice" } as unknown as CallRow;
    for (const stage of ["token", "join"] as const) {
      expect(await roomDecision(none, services, stage, { call, friendship: null, accounts: new Map(), now: new Date(),
        callState: "accepted", requesterIsParticipant: true, sessionAllowed: true, roomCurrent: true })).toMatchObject({ eligible: false });
    }
  });

  it("S4b-2: a missing switch row counts as off", async () => {
    const call = await practice();
    await sql("DELETE FROM call_kind_switches WHERE kind = 'practice'");
    try {
      expect(await ask(call, call.caller)).toEqual(refused("kind_disabled"));
      expect(await join(call, call.callee)).toBe("denied");
    } finally {
      await sql("INSERT INTO call_kind_switches (kind, enabled) VALUES ('practice', true)");
    }
  });

  // A stored join of the callee whose participant the room still lists, so that the removal has somebody to remove.
  async function listedJoin(call: Practice) {
    const event = await arrived(call, call.callee);
    const listed = (await sql("SELECT identity, participant_sid AS sid FROM livekit_inbox WHERE event_id = $1", [event]))
      .rows[0] as { identity: string; sid: string };
    return { event, listed };
  }

  it("S4b-2: a refused join removes exactly that identity from the room", async () => {
    const call = await practice();
    const { event, listed } = await listedJoin(call);
    const removed: string[][] = [];
    const media = { ...stub.media, participants: async () => (removed.length ? [] : [listed]),
      remove: async (room: string, identity: string) => { removed.push([room, identity]); } };
    await enable(false);
    expect(await processInboxEvent({ ...services, media }, event)).toBe("denied");
    expect(removed).toEqual([[call.callId, listed.identity]]);
    expect((await sql("SELECT state FROM livekit_inbox WHERE event_id = $1", [event])).rows).toEqual([{ state: "done" }]);
  });

  const joinLines = (from: number) => lines.slice(from).map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.error === "join_refused");
  // A join as LiveKit reports it, to the app's own webhook listener.
  async function reported(room: string, sid: string, identity: string) {
    const event = { id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
      room: { name: room, sid }, participant: { identity, sid: `PA_${randomUUID()}` } };
    expect((await postSigned(app.webhookAddress()!.port, event)).status).toBe(204);
    await expect.poll(async () => (await sql("SELECT work, state FROM livekit_inbox WHERE event_id = $1", [event.id])).rows[0]?.state)
      .toBe("done");
  }

  const joinRefusals: Array<[string, (call: Practice) => Promise<string | void>]> = [
    ["blocked", async (call) => { await sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [call.callee.accountId, call.caller.accountId]); }],
    ["room_outdated", async () => "RM_old"],
    ["past_deadline", async (call) => { await passPlannedEnd(call); }],
  ];
  it.each(joinRefusals)("S4b-8: a refused practice join is logged once with the fixed reason %s", async (reason, change) => {
    const call = await practice();
    const identity = newOpaqueId("cp");
    await sql("INSERT INTO call_participants VALUES ($1, $2, $3)", [call.callId, call.caller.accountId, identity]);
    const oldSid = await change(call);
    const from = lines.length;
    await reported(call.callId, oldSid ?? call.sid, identity);
    expect(joinLines(from)).toEqual([{ error: "join_refused", reason }]);
  });

  it("S4b-8: a refused friend join logs nothing new", async () => {
    const world = await createWorld(suite.pool);
    stub.rooms.set(world.id, { nonce: world.nonce, sid: world.sid });
    await sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [world.caller, world.callee]);
    const from = lines.length;
    await reported(world.id, world.sid, world.identity.callee);
    expect(joinLines(from)).toEqual([]);
  });

  it("S4b-8: a removal that is tried again is not logged again", async () => {
    const call = await practice();
    const { event, listed } = await listedJoin(call);
    const logged: string[] = [];
    // The removal has no visible effect, so it stays pending.
    const media = { ...stub.media, participants: async () => [listed] };
    const watched = { ...services, media, warnJoinRefused: (reason: string) => { logged.push(reason); } };
    await enable(false);
    expect(await processInboxEvent(watched, event)).toBe("denied");
    await sql("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE event_id = $1", [event]);
    await retryInbox(watched);
    expect((await sql("SELECT work, attempts > 1 AS again FROM livekit_inbox WHERE event_id = $1", [event])).rows)
      .toEqual([{ work: "remove", again: true }]);
    expect(logged).toEqual(["kind_disabled"]);
  });

  it("S4b-8: the sweep's check of a removal still pending is not logged again", async () => {
    const call = await practice();
    const { event, listed } = await listedJoin(call);
    const logged: string[] = [];
    const media = { ...stub.media, participants: async () => [listed] };
    const watched = { ...services, media, warnJoinRefused: (reason: string) => { logged.push(reason); } };
    await enable(false);
    expect(await processInboxEvent(watched, event)).toBe("denied");
    const swept = `${SWEEP_EVENT_PREFIX}${randomUUID()}`;
    await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
      SELECT $2, kind, event_created_at, room_name, room_sid, identity, participant_sid
      FROM livekit_inbox WHERE event_id = $1`, [event, swept]);
    expect(await processInboxEvent(watched, swept)).toBe("denied");
    expect(logged).toEqual(["kind_disabled"]);
  });

  // One refused connection, decided by whoever: `lines` collects what would be logged.
  async function refusedJoin(media: Partial<Services["media"]> = {}) {
    const call = await practice();
    const { event, listed } = await listedJoin(call);
    const logged: string[] = [];
    const watched = { ...services, media: { ...stub.media, participants: async () => [listed], ...media },
      warnJoinRefused: (reason: string) => { logged.push(reason); } };
    const sweptCopy = async () => {
      const swept = `${SWEEP_EVENT_PREFIX}${randomUUID()}`;
      await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
        SELECT $2, kind, event_created_at, room_name, room_sid, identity, participant_sid
        FROM livekit_inbox WHERE event_id = $1`, [event, swept]);
      return swept;
    };
    await enable(false);
    return { call, event, logged, watched, sweptCopy };
  }

  it.each([["while its removal is pending", {}], ["after its removal", { participants: async () => [] }]])(
    "S4c-6: the sweep decides first and the event comes %s: one line", async (_when, media) => {
      const { event, logged, watched, sweptCopy } = await refusedJoin(media);
      const swept = await sweptCopy();
      expect(await processInboxEvent(watched, swept)).toBe("denied");
      expect(await processInboxEvent(watched, event)).toBe("denied");
      expect(logged).toEqual(["kind_disabled"]);
    });

  it("S4c-6: a first check that could not decide leaves the line to the sweep", async () => {
    let down = true;
    const { event, logged, watched, sweptCopy } = await refusedJoin({
      rooms: async (names) => { if (down) throw new Error("no LiveKit"); return stub.media.rooms(names); },
    });
    await retryInbox(watched);
    await expect.poll(async () => (await sql("SELECT work FROM livekit_inbox WHERE event_id = $1", [event])).rows[0]).toEqual({ work: "remove" });
    expect(logged).toEqual([]);
    down = false;
    expect(await processInboxEvent(watched, await sweptCopy())).toBe("denied");
    expect(logged).toEqual(["kind_disabled"]);
  });

  it("S4c-6: a refusal that is not committed logs nothing", async () => {
    const { event, logged, watched } = await refusedJoin();
    await sql("CREATE FUNCTION refuse_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no commit'; END $$");
    await sql(`CREATE CONSTRAINT TRIGGER refuse_commit AFTER UPDATE ON livekit_inbox DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW WHEN (NEW.work = 'remove') EXECUTE FUNCTION refuse_commit()`);
    try {
      await expect(processInboxEvent(watched, event)).rejects.toThrow();
      expect(logged).toEqual([]);
    } finally {
      await sql("DROP TRIGGER refuse_commit ON livekit_inbox");
    }
    expect(await processInboxEvent(watched, event)).toBe("denied");
    expect(logged).toEqual(["kind_disabled"]);
  });

  it("S4c-6: two refused people in one room get a line each", async () => {
    const { event, logged, watched, call } = await refusedJoin();
    expect(await processInboxEvent(watched, event)).toBe("denied");
    expect(await processInboxEvent(watched, await arrived(call, call.caller))).toBe("denied");
    expect(logged).toEqual(["kind_disabled", "kind_disabled"]);
  });

  it("S4c-6: the join check's own memory forgets after its limit", () => {
    const own = { ...services, delivery: new Delivery(undefined) };
    const target = (index: number) => ({ roomName: "call_x", roomSid: "RM_x", identity: "cp_x", participantSid: `PA_${index}` });
    for (let index = 0; index <= MAX_LOGGED_REFUSALS; index += 1) expect(firstRefusal(own, target(index))).toBe(true);
    expect([firstRefusal(own, target(MAX_LOGGED_REFUSALS)), firstRefusal(own, target(0))]).toEqual([false, true]);
  });

  it("S4c-6: the memory of logged refusals is bounded and drops the oldest first", () => {
    const seen = new Set<string>();
    expect(["a", "b", "a", "c"].map((key) => firstTime(seen, key, 2))).toEqual([true, true, false, true]);
    expect([...seen]).toEqual(["b", "c"]);
    expect(MAX_LOGGED_REFUSALS).toBe(1_000);
  });

  it("S4b-8: names the clock as the reason when only the time was up", () => {
    expect(joinRefusalReason({ eligible: true }, false)).toBe("past_deadline");
    expect(joinRefusalReason({ eligible: false, reason: "not_accepted" }, true)).toBe("past_deadline");
    expect(joinRefusalReason({ eligible: false, reason: "not_accepted" }, false)).toBe("not_accepted");
    expect(joinRefusalReason({ eligible: false, reason: "blocked" }, true)).toBe("blocked");
  });
});
