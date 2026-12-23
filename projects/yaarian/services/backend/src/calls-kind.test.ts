// T-041 S3b (D-292, D-299): calls/ learns the kind of a call (friend vs practice).
import { createHash } from "node:crypto";

import { CALL_VIEW_HEADER, CALL_VIEW_HEADER_VALUE, Call, CallView, TalkCallView, newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { acceptDigest, withMarker } from "./calls/accept-session.js";
import {
  callDeadline, deliverRing, expireCall, finishCall, reconcileAcceptedCalls, settleRoomProvisioning,
  type CallRow, type FriendCallRow,
} from "./calls/routes.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";
import { reserveProvisioning, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";

const tokenHashOf = (token: string) => createHash("sha256").update(token).digest("hex");
const noopDelivery = { event: () => undefined, standard: () => undefined, voip: () => undefined };
const noopDeliver = Object.assign(() => undefined, { required: () => undefined });
const viewHeaders = { [CALL_VIEW_HEADER]: CALL_VIEW_HEADER_VALUE };

describe("callDeadline (unit)", () => {
  const config = { CALL_MAX_DURATION_MINUTES: 120 } as Parameters<typeof callDeadline>[1];
  const created = new Date("2026-12-01T00:00:00.000Z");
  const ring = new Date("2026-12-01T00:01:00.000Z");
  const accepted = new Date("2026-12-01T00:00:30.000Z");
  const planned = new Date("2026-12-01T00:30:00.000Z");

  it("computes friend deadline, practice planned end, and 0 for open/unknown/missing time", () => {
    expect(callDeadline({
      kind: "friend", id: "c", friendship_id: "f", talk_request_id: null, caller: "a", callee: "b",
      state: "accepted", created_at: created, ring_expires_at: ring, accepted_at: accepted,
      planned_end_at: null, room_ready_at: null, room_provisioned_once: false, accept_session_digest: null,
      ended_at: null, end_kind: null,
    } as CallRow, config)).toBe(accepted.getTime() + 120 * 60_000);

    expect(callDeadline({
      kind: "practice", id: "c", friendship_id: null, talk_request_id: "r", caller: "a", callee: "b",
      state: "accepted", created_at: created, ring_expires_at: null, accepted_at: accepted,
      planned_end_at: planned, room_ready_at: null, room_provisioned_once: false, accept_session_digest: null,
      ended_at: null, end_kind: null,
    } as CallRow, config)).toBe(planned.getTime());

    expect(callDeadline({ kind: "open", state: "accepted", created_at: created, ring_expires_at: null, planned_end_at: null } as unknown as CallRow, config)).toBe(0);
    expect(callDeadline({ kind: "mystery", state: "accepted", created_at: created, ring_expires_at: null, planned_end_at: null } as unknown as CallRow, config)).toBe(0);
    expect(callDeadline({ kind: "practice", state: "accepted", created_at: created, ring_expires_at: null, planned_end_at: null } as unknown as CallRow, config)).toBe(0);
    expect(callDeadline({ kind: "friend", state: "accepted", created_at: created, ring_expires_at: null, planned_end_at: null } as unknown as CallRow, config)).toBe(0);
  });
});

describe("withMarker (unit)", () => {
  const session = { accountId: "acct_0123456789012345678901", tokenHash: "h" } as Parameters<typeof withMarker>[2];
  const practiceCall = TalkCallView.parse({
    id: newOpaqueId("call"), kind: "practice", requestId: newOpaqueId("treq"),
    caller: newOpaqueId("acct"), callee: session.accountId, language: "en",
    state: "accepted", createdAt: "2026-12-01T00:00:00.000Z", endsAt: "2026-12-01T00:30:00.000Z",
  });

  it("adds acceptedByThisSession on TalkCallView only when requested and accepted", () => {
    const row = {
      id: practiceCall.id, caller: practiceCall.caller, callee: practiceCall.callee,
      state: "accepted" as const, accept_session_digest: acceptDigest(practiceCall.id, session.tokenHash),
    };
    expect(withMarker(practiceCall, row, session, false)).toEqual(practiceCall);
    expect(withMarker(practiceCall, row, session, true)).toEqual({ ...practiceCall, acceptedByThisSession: true });
    expect(withMarker(practiceCall, { ...row, accept_session_digest: "b".repeat(64) }, session, true))
      .toEqual({ ...practiceCall, acceptedByThisSession: false });
    expect(withMarker(practiceCall, row, { ...session, accountId: practiceCall.caller }, true))
      .toEqual({ ...practiceCall, acceptedByThisSession: false });
  });
});

describe.skipIf(skipDbTests)("T-041 S3b: practice and friend calls", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  const rooms = new Map<string, { nonce: string; sid: string }>();
  const media: Media = {
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => {
      const sid = `RM_${id.replace(/^call_/, "")}`;
      rooms.set(id, { nonce, sid });
      return sid;
    },
    occupied: async () => false,
    close: async (id) => { rooms.delete(id); },
    rooms: async () => [],
    participants: async () => [],
    remove: async () => undefined,
  };

  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite, {}, media);
  }, 30_000);
  afterAll(async () => { await s?.finish(); await suite?.close(); }, 30_000);

  const act = (u: User, callId: string, action: string, headers: Record<string, string> = {}) =>
    s.role("setup").app.inject({
      method: "POST", url: `/v1/calls/${callId}/actions`,
      headers: { authorization: `Bearer ${u.sessionToken}`, ...headers },
      payload: { callId, action },
    });
  const get = (u: User, callId: string, headers: Record<string, string> = {}) =>
    s.role("setup").app.inject({
      method: "GET", url: `/v1/calls/${callId}`,
      headers: { authorization: `Bearer ${u.sessionToken}`, ...headers },
    });
  const dbRow = async (id: string) =>
    (await suite.pool.query<Record<string, unknown>>("SELECT * FROM calls WHERE id = $1", [id])).rows[0]!;

  it("serves TalkCallView with D-112 marker rules and 404 for strangers", async () => {
    const [caller, callee, stranger] = await s.users(3) as [User, User, User];
    const otherToken = `yr1_${"x".repeat(43)}`;
    await suite.pool.query(
      "INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, clock_timestamp() + interval '1 day')",
      [tokenHashOf(otherToken), callee.accountId],
    );
    const otherSession = { sessionToken: otherToken };
    const seeded = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, {
      language: "hi",
      acceptSessionDigest: acceptDigest("placeholder", "placeholder"),
    });
    const realDigest = acceptDigest(seeded.callId, tokenHashOf(callee.sessionToken));
    await suite.pool.query("UPDATE calls SET accept_session_digest = $2 WHERE id = $1", [seeded.callId, realDigest]);

    const plain = await get(caller, seeded.callId);
    expect(plain.statusCode).toBe(200);
    const body = TalkCallView.parse(plain.json());
    expect(body).toMatchObject({ id: seeded.callId, kind: "practice", requestId: seeded.requestId, language: "hi", state: "accepted" });
    expect(body.acceptedByThisSession).toBeUndefined();

    expect((await get(caller, seeded.callId, viewHeaders)).json().acceptedByThisSession).toBe(false);
    expect((await get(callee, seeded.callId, viewHeaders)).json().acceptedByThisSession).toBe(true);
    const otherRes = await s.role("setup").app.inject({
      method: "GET", url: `/v1/calls/${seeded.callId}`,
      headers: { authorization: `Bearer ${otherSession.sessionToken}`, ...viewHeaders },
    });
    expect(otherRes.statusCode).toBe(200);
    expect(otherRes.json().acceptedByThisSession).toBe(false);
    expect((await get(stranger, seeded.callId)).statusCode).toBe(404);

    // End the call and verify repeated end returns the same TalkCallView without marker.
    const ended = await act(caller, seeded.callId, "end", viewHeaders);
    expect(ended.statusCode).toBe(200);
    expect(TalkCallView.parse(ended.json())).toMatchObject({ state: "ended" });
    expect(ended.json().acceptedByThisSession).toBeUndefined();
    expect((await dbRow(seeded.callId)).end_kind).toBe("hangup");
    expect((await dbRow(seeded.callId)).ended_at).toBeInstanceOf(Date);
    expect((await act(callee, seeded.callId, "end")).json()).toEqual(ended.json());
  });

  it("refuses accept, decline, cancel on practice calls with 409 conflict", async () => {
    const [a, b] = await s.users(2) as [User, User];
    const seeded = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    for (const action of ["accept", "decline", "cancel"]) {
      for (const user of [a, b]) {
        const res = await act(user, seeded.callId, action);
        expect(res.statusCode).toBe(409);
        expect(res.json()).toEqual({ error: "conflict" });
      }
    }
    expect((await act(a, seeded.callId, "end")).statusCode).toBe(200);
    for (const action of ["accept", "decline", "cancel"]) {
      const res = await act(a, seeded.callId, action);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "conflict" });
    }
  });

  it("provisions and settles a room for a practice row with valid 027 SID and nonce shapes", async () => {
    const [a, b] = await s.users(2) as [User, User];
    const seeded = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    const services = { pool: suite.pool, config: suite.config, delivery: noopDelivery, media, warnRoomCleanup: () => undefined } as never;
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN");
      const attempt = await reserveProvisioning(client, seeded.callId, "accept");
      const call = (await client.query<CallRow>("SELECT * FROM calls WHERE id = $1", [seeded.callId])).rows[0]!;
      const sid = `RM_${seeded.callId.replace(/^call_/, "")}`;
      const settled = await settleRoomProvisioning(client, noopDeliver, services, call, attempt, true, sid);
      await client.query("COMMIT");
      expect(settled.room_ready_at).toBeInstanceOf(Date);
      const row = await dbRow(seeded.callId);
      expect(row.room_sid).toBe(sid);
      expect(row.room_nonce).toBe(attempt.nonce);
    } finally {
      client.release();
    }
    expect((await act(a, seeded.callId, "end")).statusCode).toBe(200);
  });

  it("ends practice calls by planned end (time_up) and by block (lost), freeing both people", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, bc] = [await s.callEnabled(a, b), await s.callEnabled(b, c)];
    const setup = s.role("setup");

    // Planned end via reconcileAcceptedCalls maintenance pass (roomReadyAt set so only the CASE deadline picks it up).
    const overdue = await seedPracticeCall(suite.pool, a.accountId, b.accountId, {
      createdAt: new Date(Date.now() - 120_000),
      acceptedAt: new Date(Date.now() - 90_000),
      plannedEndAt: new Date(Date.now() - 1_000),
      roomReadyAt: new Date(Date.now() - 60_000),
    });
    // GET projects the overdue practice call as ended before the sweep runs (readCall CASE).
    expect((await get(a, overdue.callId)).json().state).toBe("ended");
    const services = { pool: suite.pool, config: suite.config, delivery: noopDelivery, media, warnRoomCleanup: () => undefined } as never;
    await reconcileAcceptedCalls(services);
    const overRow = await dbRow(overdue.callId);
    expect(overRow.state).toBe("ended");
    expect(overRow.end_kind).toBe("time_up");
    expect((overRow.ended_at as Date).getTime()).toBeGreaterThanOrEqual((overRow.accepted_at as Date).getTime());

    // Block ends a live practice call with default cause 'lost' and frees both people.
    const blockedCall = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    expect((await s.send(setup, "POST", "/v1/blocks", a, { accountId: b.accountId })).statusCode).toBe(204);
    const blkRow = await dbRow(blockedCall.callId);
    expect(blkRow.state).toBe("ended");
    expect(blkRow.end_kind).toBe("lost");
    expect(blkRow.ended_at).toBeInstanceOf(Date);
    expect((await s.send(setup, "POST", "/v1/calls", b, { friendshipId: bc })).statusCode).toBe(201);
    expect(ab).toBeTruthy();
  });

  it("expireCall passes lost for open/unknown/missing time and throws if UPDATE hits no row", async () => {
    const [a, b] = await s.users(2) as [User, User];
    const seeded = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    const services = { pool: suite.pool, config: suite.config, delivery: noopDelivery, media, warnRoomCleanup: () => undefined } as never;
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN");
      const real = (await client.query<CallRow>("SELECT * FROM calls WHERE id = $1", [seeded.callId])).rows[0]!;
      // Simulate unknown kind with a fake row: expireCall calls finishCall which sets end_kind = 'lost'.
      const unknownRow = { ...real, kind: "open", planned_end_at: null } as unknown as CallRow;
      const ended = await expireCall(client, services, noopDeliver, unknownRow, new Date());
      expect(ended.state).toBe("ended");
      expect(ended.end_kind).toBe("lost");
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
    // Check that finishCall and expireCall throw when UPDATE matches 0 rows.
    const badClient = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
    const fakeFriend: FriendCallRow = {
      id: newOpaqueId("call"), kind: "friend", friendship_id: "f", talk_request_id: null,
      caller: a.accountId, callee: b.accountId, state: "accepted",
      created_at: new Date(), accepted_at: new Date(), ring_expires_at: new Date(Date.now() + 60_000),
      planned_end_at: null, room_ready_at: null, room_provisioned_once: false, accept_session_digest: null,
      ended_at: null, end_kind: null,
    };
    await expect(finishCall(badClient, noopDeliver, services, fakeFriend, "ended")).rejects.toThrow();
    await expect(expireCall(badClient, services, noopDeliver, { ...fakeFriend, state: "ringing", ring_expires_at: new Date(0) }, new Date())).rejects.toThrow();
  });

  it("keeps friend call replies and DB rows unchanged (ended_at/end_kind NULL)", async () => {
    const [a, b] = await s.users(2) as [User, User];
    const ab = await s.callEnabled(a, b);
    const setup = s.role("setup");
    await s.send(setup, "PUT", "/v1/me/call-settings", b, { receiveCalls: true, quietHours: null });
    const started = await s.send(setup, "POST", "/v1/calls", a, { friendshipId: ab });
    expect(started.statusCode).toBe(201);
    const ringBody = Call.parse(started.json());
    expect(ringBody.state).toBe("ringing");
    const accepted = await act(b, ringBody.id, "accept", viewHeaders);
    expect(accepted.statusCode).toBe(200);
    expect(CallView.parse(accepted.json()).acceptedByThisSession).toBe(true);
    const ended = await act(a, ringBody.id, "end");
    expect(ended.statusCode).toBe(200);
    expect(Call.parse(ended.json()).state).toBe("ended");
    const row = await dbRow(ringBody.id);
    expect(row.ended_at).toBeNull();
    expect(row.end_kind).toBeNull();
  });

  it("ringing the same friend while a practice call is live leaves the practice call alone", async () => {
    const [a, b] = await s.users(2) as [User, User];
    const ab = await s.callEnabled(a, b);
    const setup = s.role("setup");
    await s.send(setup, "PUT", "/v1/me/call-settings", a, { receiveCalls: true, quietHours: null });
    const seeded = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    const ring = await s.send(setup, "POST", "/v1/calls", b, { friendshipId: ab });
    expect(ring.statusCode).toBe(409);
    expect(ring.json()).toEqual({ error: "conflict" });
    expect((await dbRow(seeded.callId)).state).toBe("accepted");
  });

  it("reconcileAcceptedCalls keeps running later items after an overdue practice call", async () => {
    const [a, b, c, d] = await s.users(4) as [User, User, User, User];
    const overdue1 = await seedPracticeCall(suite.pool, a.accountId, b.accountId, {
      createdAt: new Date(Date.now() - 120_000),
      acceptedAt: new Date(Date.now() - 90_000),
      plannedEndAt: new Date(Date.now() - 2_000),
    });
    const overdue2 = await seedPracticeCall(suite.pool, c.accountId, d.accountId, {
      createdAt: new Date(Date.now() - 120_000),
      acceptedAt: new Date(Date.now() - 90_000),
      plannedEndAt: new Date(Date.now() - 1_000),
    });
    const services = { pool: suite.pool, config: suite.config, delivery: noopDelivery, media, warnRoomCleanup: () => undefined } as never;
    await reconcileAcceptedCalls(services);
    expect((await dbRow(overdue1.callId)).state).toBe("ended");
    expect((await dbRow(overdue2.callId)).state).toBe("ended");
  });

  it("deliverRing sends no ring event, missed push, or VoIP push for a practice call", async () => {
    const [a, b] = await s.users(2) as [User, User];
    const seeded = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    const sent: string[] = [];
    const spyDelivery = {
      event: () => { sent.push("event"); },
      standard: () => { sent.push("standard"); },
      voip: () => { sent.push("voip"); },
    };
    const services = { pool: suite.pool, config: suite.config, delivery: spyDelivery, media, warnRoomCleanup: () => undefined } as never;
    await deliverRing(services, seeded.callId);
    expect(sent).toEqual([]);
  });
});
