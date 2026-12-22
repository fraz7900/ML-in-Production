// T-029 S5a (safety/**): the report path takes A S, P S and the transitional account KEY SHARE (never an account FOR UPDATE), and
// reports.call_id references call_refs, so a report's foreign-key check no longer waits on the call row's FOR UPDATE.
// Rows: H-104 (F's call report parked AFTER its INSERT; V's GET call and V's token complete and equal their idle twins), the
// report FK against a held call row, the preserved party check, and the lock-order guard that keeps the account KEY SHARE (D-215).
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, idleMedia, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// The park point: a trigger named to fire after the foreign-key triggers (RI_ConstraintTrigger_*), so a parked report already
// holds everything its INSERT and its foreign keys took, and waits for this advisory key before it can commit.
const PARK_KEY = 7_305_104;
const PARK_SQL = `
  CREATE FUNCTION zz_park_report() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN PERFORM pg_advisory_xact_lock(${PARK_KEY}); RETURN NULL; END; $$;
  CREATE TRIGGER zz_park AFTER INSERT ON reports FOR EACH ROW EXECUTE FUNCTION zz_park_report();`;

type Reply = { statusCode: number; json: () => unknown };
const shape = (reply: Reply) => ({ status: reply.statusCode, body: reply.json() });

// F-T-029-2302 (design section 4, oracle 107): the mint is compared by what it SIGNS, not by its key names. The JWT header and every
// claim must be equal between the idle twin and the request made while F's report is parked, except the time claims, which vary only
// with the request time: `exp` must be this request's own (inside [sent - 1 s, received + the 60 s TTL clamp + 1 s]) and equal to the
// reply's `expiresAt`; `nbf`, `iat` and `jti` are dropped. serverUrl is compared whole.
const TIME_CLAIMS = ["exp", "nbf", "iat", "jti"];
const TOKEN_TTL_CLAMP_MS = 60_000;
const segmentOf = (token: string, index: number) => JSON.parse(Buffer.from(token.split(".")[index]!, "base64url").toString("utf8")) as Record<string, unknown>;
function tokenView(reply: Reply, sentAt: number, receivedAt: number) {
  const body = reply.json() as { token: string; serverUrl: string; expiresAt: string };
  const header = segmentOf(body.token, 0);
  const payload = segmentOf(body.token, 1);
  const expiresMs = Number(payload.exp) * 1000;
  expect(expiresMs).toBeGreaterThanOrEqual(sentAt - 1_000);
  expect(expiresMs).toBeLessThanOrEqual(receivedAt + TOKEN_TTL_CLAMP_MS + 1_000);
  expect(body.expiresAt).toBe(new Date(expiresMs).toISOString());
  const claims = Object.fromEntries(Object.entries(payload).filter(([name]) => !TIME_CLAIMS.includes(name)));
  return { status: reply.statusCode, keys: Object.keys(body).sort(), serverUrl: body.serverUrl, header, claims };
}
async function timedToken(send: () => Promise<Reply>) {
  const sentAt = Date.now();
  const reply = await send();
  return tokenView(reply, sentAt, Date.now());
}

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
      if (mint.kind === "completed") expect(tokenView(await mint.response, sentAt, Date.now())).toEqual(twinToken);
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

    it("keeps the replies for a missing target (404) and a suspended reporter (401)", async () => {
      const { f, v } = await scenario();
      expect((await s.send(s.role("a"), "POST", "/v1/reports", f, { targetAccountId: newOpaqueId("acct"), category: "other", context: "profile" })).statusCode).toBe(404);
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [f.accountId]);
      expect((await s.send(s.role("b"), "POST", "/v1/reports", f, { targetAccountId: v.accountId, category: "other", context: "profile" })).statusCode).toBe(401);
    });
  });

  describe("no account row lock", () => {
    // Main's report holds FOR UPDATE on both account rows to its commit. A KEY SHARE (the transitional share, D-215) does not
    // conflict with FOR NO KEY UPDATE, which is what an own-row writer (call-settings PUT) takes.
    it("a parked report of F by V leaves both account rows free for FOR NO KEY UPDATE", async () => {
      const { f, v, callId } = await scenario();
      await parkAfterInsert();
      const friend = s.role("friend");
      await s.park(friend, () => report(friend, v, f, callId), s.role("holder"));
      const probe = s.role("probe");
      const client = await probe.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = 1500");
        const taken = await client.query("SELECT 1 FROM accounts WHERE id = ANY($1) FOR NO KEY UPDATE", [[f.accountId, v.accountId]]);
        expect(taken.rowCount).toBe(2);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });

    // D-215 (the order F-T-029-401 and 1641 found): a legacy transaction holds the LOWER account row FOR UPDATE and then wants the
    // HIGHER one. A report by the higher account of the lower one must queue at the lower row before it holds anything on the higher
    // one (the account key share in ID order), or its foreign-key checks (reporter, then target) cross the legacy holder in a cycle.
    it("a legacy account FOR UPDATE holder that goes on to the higher account row does not deadlock with a report by the higher account", async () => {
      const { f, v } = await scenario();
      const [low, high] = f.accountId < v.accountId ? [f, v] : [v, f];
      const holder = s.role("holder");
      const client = await holder.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = 4000");
        await client.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [low.accountId]);
        const reporter = s.role("reporter");
        const request = s.start(() => report(reporter, high, low));
        await s.waitBlocked(reporter, holder, request);
        await client.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [high.accountId]);
        await client.query("COMMIT");
        expect((await request.promise).statusCode).toBe(204);
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
        client.release();
      }
    });
  });
});
