// T-041 S4b (design t041-s4-rooms.md, sections 2, 5 and 8): the token route and the join check decide by the kind of the
// call. A practice call needs every fact of the contract; every refusal of its token looks the same and only the log names
// the reason. A kind this version does not know is refused, never treated as a friend call.
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse, type CallRefusalReason } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { acceptDigest } from "./calls/accept-session.js";
import type { CallRow } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { insertJoin, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { roomDecision, type RoomContext } from "./rooms/eligibility.js";
import { drainDetached, processInboxEvent } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { seedPracticeCall, type SeedPracticeOptions } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

type Person = RegisterResponse;
interface Practice { callId: string; requestId: string; sid: string; caller: Person; callee: Person }
type Change = (call: Practice) => Promise<unknown>;

describe.skipIf(skipDbTests)("T-041 S4b: token and join check by the kind of the call", { timeout: 40_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let services: Services;
  const stub = roomStub();
  const lines: string[] = [];
  let handles = 0;

  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);
  const enable = (on: boolean) => sql("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", [on]);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const push = { standard: async () => undefined, voip: async () => undefined };
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: stub.media, push,
      log: (line) => lines.push(line) });
    await app.ready();
    services = { pool: suite.pool, config: { ...suite.config, DEPLOY_ENV: "test" }, delivery: new Delivery(undefined),
      rate: {} as RateLimiter, media: stub.media, warnRoomCleanup: () => undefined };
    await enable(true);
  }, 30_000);
  afterEach(async () => { await drainDetached(services); await enable(true); });
  afterAll(async () => { await app?.close(); await suite?.close(); }, 30_000);

  async function register(): Promise<Person> {
    handles += 1;
    const handle = `rk${String.fromCharCode(...[...String(handles)].map((digit) => 97 + Number(digit)))}`;
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }

  // An accepted practice call that may run: switch on, both emails confirmed, the callee's session accepted, room ready.
  async function practice(options: SeedPracticeOptions = {}): Promise<Practice> {
    const [caller, callee] = [await register(), await register()];
    await sql("UPDATE accounts SET email_confirmed_at = clock_timestamp() WHERE id = ANY($1)", [[caller.accountId, callee.accountId]]);
    const nonce = newOpaqueId("room");
    const sid = `RM_${randomUUID()}`;
    const { callId, requestId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId,
      { roomNonce: nonce, roomSid: sid, roomReadyAt: new Date(), ...options });
    const session = await sql("SELECT token_hash FROM sessions WHERE account_id = $1", [callee.accountId]);
    await sql(`UPDATE calls SET room_provisioned_once = true,
      accept_session_digest = CASE WHEN state = 'accepted' THEN $2 END WHERE id = $1`,
    [callId, acceptDigest(callId, (session.rows[0] as { token_hash: string }).token_hash)]);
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
    return { status: reply.statusCode, body: reply.json<{ token?: string; error?: string }>(), code: entry.error };
  }
  const refused = (code: CallRefusalReason | "not_accepted") => ({ status: 403, body: { error: "not_accepted" }, code });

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
    expect((await ask(call, call.caller)).body.token).toBeUndefined();
    expect(await join(call, call.callee)).toBe("denied");
    expect(await ask(call, call.caller)).toEqual(refused(reason));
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
});
