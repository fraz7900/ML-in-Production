// T-029 S5a/S5d-2 (safety/**): the report path takes A S and P S (no explicit account row lock since S5d-2; the account KEY SHARE
// comes only from the foreign-key check of the reports INSERT), and reports.call_id references call_refs, so a report's foreign-key
// check no longer waits on the call row's FOR UPDATE.
// Rows: H-104 (F's call report parked AFTER its INSERT; V's GET call and V's token complete and equal their idle twins), the
// report FK against a held call row, the preserved party check, and the ascending A(x) advisory-key order guard (OQ-6).
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, idleMedia, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { expectSameToken, timedToken, tokenView } from "./test-token-oracle.js";

// The park point: a trigger named to fire after the foreign-key triggers (RI_ConstraintTrigger_*), so a parked report already
// holds everything its INSERT and its foreign keys took, and waits for this advisory key before it can commit.
const PARK_KEY = 7_305_104;
const PARK_SQL = `
  CREATE FUNCTION zz_park_report() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN PERFORM pg_advisory_xact_lock(${PARK_KEY}); RETURN NULL; END; $$;
  CREATE TRIGGER zz_park AFTER INSERT ON reports FOR EACH ROW EXECUTE FUNCTION zz_park_report();`;

type Reply = { statusCode: number; json: () => unknown };
const shape = (reply: Reply) => ({ status: reply.statusCode, body: reply.json() });

// A room stub that remembers the rooms it opened, so a mint succeeds.
function roomStub(): Media {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  return {
    ...idleMedia,
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => true,
    close: async (id) => { rooms.delete(id); },
  };
}

describe.skipIf(skipDbTests)("T-029 S5a report path and call_refs (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await suite.pool.query(PARK_SQL);
  }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite, {}, roomStub()); });
  afterEach(async () => { await s.finish(); });

  const report = (role: Role, reporter: User, target: User, callId?: string) => s.send(role, "POST", "/v1/reports", reporter,
    { targetAccountId: target.accountId, category: "other", context: callId ? "call" : "profile", ...(callId ? { callId } : {}) });
  const reportRows = async (callId: string) => (await suite.pool.query("SELECT 1 FROM reports WHERE call_id = $1", [callId])).rowCount;
  const parkAfterInsert = () => s.hold(s.role("holder"), [["SELECT pg_advisory_xact_lock($1)", [PARK_KEY]]]);

  // `caller` rings, `callee` accepts (the accepting session is the one that may mint).
  async function liveCall(caller: User, callee: User, friendshipId: string) {
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", caller, { friendshipId });
    expect(created.statusCode).toBe(201);
    const callId = created.json<{ id: string }>().id;
    const accepted = await s.send(setup, "POST", `/v1/calls/${callId}/actions`, callee, { callId, action: "accept" });
    expect(accepted.statusCode).toBe(200);
    return callId;
  }
  async function scenario() {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    return { f: f!, v: v!, id, callId: await liveCall(f!, v!, id) };
  }

  describe("H-104: F's call report is parked after its INSERT (its foreign keys are held)", () => {
    it("V's GET call and V's token both complete, and equal their idle twins", async () => {
      const { f, v, callId } = await scenario();
      const twinToken = await timedToken(() => s.send(s.role("twin"), "POST", `/v1/calls/${callId}/token`, v));
      const twinGet = shape(await s.send(s.role("twin"), "GET", `/v1/calls/${callId}`, v));
      expect(twinToken.status).toBe(200);
      expect(twinToken.claims.video).toMatchObject({ room: callId, roomJoin: true, canSubscribe: true });
      expect(twinGet.status).toBe(200);
      await parkAfterInsert();
      const friend = s.role("friend");
      await s.park(friend, () => report(friend, f, v, callId), s.role("holder"));
      expect(await reportRows(callId)).toBe(0);

      const getter = s.role("getter");
      const read = await s.observe(getter, friend, () => s.send(getter, "GET", `/v1/calls/${callId}`, v));
      expect(read.kind).toBe("completed");
      if (read.kind === "completed") expect(shape(await read.response)).toEqual(twinGet);

      const minter = s.role("minter");
      const sentAt = Date.now();
      const mint = await s.observe(minter, friend, () => s.send(minter, "POST", `/v1/calls/${callId}/token`, v));
      expect(mint.kind).toBe("completed");
      if (mint.kind === "completed") expectSameToken(tokenView(await mint.response, sentAt, Date.now()), twinToken);
    });
  });

  describe("report FK", () => {
    it("does not wait on the call row's FOR UPDATE: the report of a call held by a mint, action or cleanup completes", async () => {
      const { f, v, callId } = await scenario();
      await s.hold(s.role("holder"), [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]]]);
      const reporter = s.role("reporter");
      const verdict = await s.observe(reporter, s.role("holder"), () => report(reporter, f, v, callId));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
      expect(await reportRows(callId)).toBe(1);
    });

    it("positive control: a conflicting pair key held by F's side makes V's report wait", async () => {
      const { f, v } = await scenario();
      const friend = s.role("friend");
      await s.hold(friend, [["SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[f.accountId, v.accountId]]]]);
      const viewer = s.role("viewer");
      expect(await s.observe(viewer, friend, () => report(viewer, v, f), undefined, 1_500)).toEqual({ kind: "coupled", blockedBy: "friend" });
    });
  });

  describe("party check (preserved)", () => {
    it("accepts a call of the pair from either party, and stores the report against it", async () => {
      const { f, v, callId } = await scenario();
      expect((await report(s.role("a"), f, v, callId)).statusCode).toBe(204);
      expect((await report(s.role("b"), v, f, callId)).statusCode).toBe(204);
      expect(await reportRows(callId)).toBe(2);
    });

    it("refuses 404 a call of another pair, and an unknown call id, and stores nothing", async () => {
      const { f, v } = await scenario();
      const [g, h] = await s.users(2);
      const other = await liveCall(g!, h!, await s.callEnabled(g!, h!));
      const refused = await Promise.all([report(s.role("a"), f, v, other), report(s.role("b"), f, v, newOpaqueId("call"))]);
      expect(refused.map((reply) => reply.statusCode)).toEqual([404, 404]);
      expect(await reportRows(other)).toBe(0);
      expect((await suite.pool.query("SELECT 1 FROM reports WHERE reporter = $1", [f.accountId])).rowCount).toBe(0);
    });

    it("refuses a third account's report of a pair's call even when it is a friend of both", async () => {
      const { f, v, callId } = await scenario();
      const [g] = await s.users(1);
      await s.callEnabled(g!, f!);
      expect((await report(s.role("a"), g!, f, callId)).statusCode).toBe(404);
      expect((await report(s.role("b"), g!, v, callId)).statusCode).toBe(404);
      expect(await reportRows(callId)).toBe(0);
    });

    it("keeps the replies for a missing target (404) and a suspended reporter (403)", async () => {
      const { f, v } = await scenario();
      expect((await s.send(s.role("a"), "POST", "/v1/reports", f, { targetAccountId: newOpaqueId("acct"), category: "other", context: "profile" })).statusCode).toBe(404);
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [f.accountId]);
      expect((await s.send(s.role("b"), "POST", "/v1/reports", f, { targetAccountId: v.accountId, category: "other", context: "profile" })).statusCode).toBe(403);
    });
  });

  describe("no account row lock", () => {
    const probeRows = async (sql: string, args: unknown[]) => {
      const client = await s.role("probe").pool.connect();
      try {
        await client.query("BEGIN");
        return (await client.query(sql, args)).rowCount;
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
        client.release();
      }
    };

    // Main's report holds FOR UPDATE on both account rows to its commit. Even after INSERT (where PostgreSQL's RI triggers have
    // taken implicit FOR KEY SHARE on accounts and call_refs), FOR NO KEY UPDATE on both account rows is granted, while a control
    // probe on the referenced call_refs row fails with 55P03 (its FK KEY SHARE conflicts with FOR UPDATE).
    it("a parked report of F by V leaves both account rows free for FOR NO KEY UPDATE", async () => {
      const { f, v, callId } = await scenario();
      await parkAfterInsert();
      const friend = s.role("friend");
      await s.park(friend, () => report(friend, v, f, callId), s.role("holder"));
      expect(await probeRows("SELECT 1 FROM accounts WHERE id = ANY($1) FOR NO KEY UPDATE NOWAIT", [[f.accountId, v.accountId]])).toBe(2);
      await expect(probeRows("SELECT 1 FROM call_refs WHERE id = $1 FOR UPDATE NOWAIT", [callId])).rejects.toMatchObject({ code: "55P03" });
    });

    // T-029 S5d-2: parked BEFORE its INSERT (so no FK KEY SHARE has fired yet), the report holds its pair key P shared and NO
    // account row lock at all, so FOR UPDATE NOWAIT on both account rows is granted. (After INSERT, PostgreSQL's FK KEY SHARE
    // on accounts always conflicts with FOR UPDATE NOWAIT.) Red before S5d-2 (shareAccountRows causes 55P03).
    it("a report parked before its INSERT leaves both account rows free for FOR UPDATE NOWAIT", async () => {
      const { f, v, callId } = await scenario();
      const [holder, friend] = [s.role("holder"), s.role("friend")];
      await s.hold(holder, ["LOCK TABLE reports IN SHARE MODE"]);
      await s.park(friend, () => report(friend, v, f, callId), holder);
      expect(await probeRows("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE NOWAIT", [[f.accountId, v.accountId]])).toBe(2);
      expect(await probeRows(`SELECT 1 FROM (SELECT min(lock_seq) AS lo, max(lock_seq) AS hi FROM accounts WHERE id = ANY($1)) k
        WHERE pg_try_advisory_xact_lock(k.lo, k.hi)`, [[f.accountId, v.accountId]])).toBe(0);
    });

    // T-029 S5d-2: a membership change (request accept) parked after locking friend_requests and before inserting friendships
    // (so no account FK KEY SHARE has fired yet) leaves both account rows free for FOR UPDATE NOWAIT, while holding its
    // friend_requests row (55P03 control). Red before S5d-2 (lockMembership's shareAccountRows causes 55P03).
    it("a membership change (accept) parked under its locks leaves both account rows free for FOR UPDATE NOWAIT", async () => {
      const [a, b] = await s.users(2);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", a, { to: b!.accountId, introPromptId: "new_here" });
      expect(sent.statusCode).toBe(201);
      const requestId = sent.json<{ id: string }>().id;
      const [holder, acceptor] = [s.role("holder"), s.role("acceptor")];
      await s.hold(holder, ["LOCK TABLE friendships IN SHARE MODE"]);
      await s.park(acceptor, () => s.send(acceptor, "POST", `/v1/friend-requests/${requestId}/actions`, b, { requestId, action: "accept" }), holder);
      expect(await probeRows("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE NOWAIT", [[a!.accountId, b!.accountId]])).toBe(2);
      await expect(probeRows("SELECT 1 FROM friend_requests WHERE id = $1 FOR UPDATE NOWAIT", [requestId])).rejects.toMatchObject({ code: "55P03" });
    });

    // D-215 / D-230, re-pointed in S5d-2 (D-155 item 2): no route takes an account FOR UPDATE any more, so the ordering that replaces
    // the legacy account-row cycle is the account advisory key order A(x) = (0, lock_seq) ascending (OQ-6). A holder takes A(low)
    // exclusive, waits for the report by the higher account to queue on A(low) (pg_locks assertion), then takes A(high) exclusive.
    // Mutant "lockPairKeys orders lock_seq DESC" grabs A(high) shared first and deadlocks (40P01).
    it("an ascending A(x) exclusive holder that goes on to the higher account key does not deadlock with a report by the higher account", async () => {
      const { f, v } = await scenario();
      const seqs = (await suite.pool.query<{ id: string; lock_seq: number }>(
        "SELECT id, lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[f.accountId, v.accountId]])).rows;
      const [low, high] = seqs.map((row) => (row.id === f.accountId ? f : v)) as [User, User];
      const [lowSeq, highSeq] = seqs.map((row) => row.lock_seq) as [number, number];
      const holder = s.role("holder");
      const client = await holder.pool.connect();
      let request: ReturnType<typeof s.start<Reply>> | undefined;
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = 4000");
        await client.query("SELECT pg_advisory_xact_lock(0, $1)", [lowSeq]);
        const reporter = s.role("reporter");
        request = s.start(() => report(reporter, high, low));
        await s.waitBlocked(reporter, holder, request);
        const waiting = await suite.pool.query(
          "SELECT locktype, mode, classid::int8 AS classid, objid::int8 AS objid FROM pg_locks WHERE NOT granted AND pid = ANY($1)",
          [await s.blockedBackends(reporter, holder)]);
        expect(waiting.rows).toEqual([{ locktype: "advisory", mode: "ShareLock", classid: "0", objid: String(lowSeq) }]);
        await client.query("SELECT pg_advisory_xact_lock(0, $1)", [highSeq]);
        await client.query("COMMIT");
        expect((await request.promise).statusCode).toBe(204);
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
        client.release();
      }
    });
  });
});
