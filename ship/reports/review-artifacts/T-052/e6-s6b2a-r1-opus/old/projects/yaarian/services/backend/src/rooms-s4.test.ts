// T-029 S4, S5d-1 (rooms/**): the mint probes before its locks and decides in one step with a recheck; the join check's prelock takes
// the pair keys shared and then the call row (the same order and modes as lockCall), and no account row lock of any mode.
// Design: docs/lock-coupling-design.md on PR #115 (3fdab41), section 3 (class "Call mutation"), section 4 (H-102d), section 5 item 5.
// Red/green on main 9aee9bb is stated per test; "red" means the test fails there for the reason in its title.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { Delivery } from "./delivery.js";
import type { RateLimiter } from "./limits.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { processInboxEvent } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { capturedLog } from "./test-log-lines.js";
import { roomStub } from "./test-room-media.js";

const ERA = 1;
const JOIN_BUDGET_MS = 15_000;

describe.skipIf(skipDbTests)("T-029 S4 rooms (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  let stub: ReturnType<typeof roomStub>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  const logged = capturedLog();
  beforeEach(() => {
    stub = roomStub();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }, stub.media, logged.log);
  });
  afterEach(async () => { stub.releaseAll(); await s.finish(); });

  const action = (role: Role, callId: string, user: User, name: "accept" | "end") =>
    s.send(role, "POST", `/v1/calls/${callId}/actions`, user, { callId, action: name });
  const mintToken = (role: Role, callId: string, user: User) => s.send(role, "POST", `/v1/calls/${callId}/token`, user);
  const v3Off = (role: Role, id: string, user: User) => () => s.send(role, "PUT", `/v3/friendships/${id}/call-consent`, user,
    { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: ERA });
  const messagesFrom = async (id: string, user: User) => Number((await suite.pool.query<{ n: string }>(
    "SELECT count(*) AS n FROM messages WHERE friendship_id = $1 AND sender = $2", [id, user.accountId])).rows[0]!.n);

  // Whether the write a case makes is visible, read through the pool (the chat is also checked by the observe predicate above).
  async function written(name: string, { f, v }: { f: User; v: User; id: string }): Promise<boolean> {
    const count = async (sql: string, args: unknown[]) => Number((await suite.pool.query<{ n: string }>(sql, args)).rows[0]!.n) > 0;
    if (name.includes("report")) return count("SELECT count(*) AS n FROM reports WHERE reporter = $1 AND target = $2", [v.accountId, f.accountId]);
    if (name.includes("block")) return count("SELECT count(*) AS n FROM blocks WHERE blocker = $1 AND target = $2", [v.accountId, f.accountId]);
    if (name.includes("settings")) return !(await suite.pool.query<{ r: boolean }>("SELECT receive_calls AS r FROM accounts WHERE id = $1", [f.accountId])).rows[0]!.r;
    return true; // the chat's write is the observe predicate itself
  }

  // V rings, F (the callee) accepts and may mint: the accepting session is the one that may mint (D-112).
  async function pair() {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const created = await s.send(s.role("setup"), "POST", "/v1/calls", v, { friendshipId: id });
    expect(created.statusCode).toBe(201);
    const callId = created.json<{ id: string }>().id;
    expect((await action(s.role("setup"), callId, f!, "accept")).statusCode).toBe(200);
    return { f: f!, v: v!, id, callId };
  }
  async function firstMint(callId: string, user: User) {
    expect((await mintToken(s.role("setup"), callId, user)).statusCode).toBe(200);
  }
  const tokenExp = async (callId: string) => (await suite.pool.query<{ exp: string | null }>(
    "SELECT latest_token_exp_at::text AS exp FROM calls WHERE id = $1", [callId])).rows[0]!.exp;
  const warmedEdge = async (friendshipId: string) => (await suite.pool.query<{ warmed_up_at: Date | null }>(
    "SELECT warmed_up_at FROM friendships WHERE id = $1", [friendshipId])).rows[0]!.warmed_up_at;
  // A concurrent writer (a repair or cleanup) that must NOT have to wait for the mint: it fails fast when the mint holds the call.
  async function rotateGeneration(callId: string, nonce: string, sid: string) {
    const client = await suite.pool.connect();
    try {
      await client.query("SET lock_timeout = 1500");
      await client.query("UPDATE calls SET room_nonce = $2, room_sid = $3 WHERE id = $1", [callId, nonce, sid]);
    } finally { client.release(); }
    stub.rooms.set(callId, { nonce, sid });
  }

  describe("mint: the probe RPC runs before the locks (parked probe holds nothing)", () => {
    type Case = [string, (ctx: { f: User; v: User; id: string; viewer: Role }) => () => Promise<{ statusCode: number }>];
    const cases: Case[] = [
      ["V's chat to F", ({ v, id, viewer }) => () => s.chat(id, v, viewer)],
      ["V's report of F", ({ f, v, viewer }) => () => s.send(viewer, "POST", "/v1/reports", v,
        { targetAccountId: f.accountId, category: "other", context: "profile" })],
      ["V's block of F", ({ f, v, viewer }) => () => s.send(viewer, "POST", "/v1/blocks", v, { accountId: f.accountId })],
      ["F's own call-settings PUT", ({ f, viewer }) => () => s.send(viewer, "PUT", "/v1/me/call-settings", f,
        { receiveCalls: false, quietHours: null })],
    ];
    // Red on main for the report and the block (main's mint held its account and call locks across its RPC);
    // the chat and the settings PUT are guards.
    it.each(cases)("%s completes while F's mint is parked in its probe", async (name, request) => {
      const { f, v, id, callId } = await pair();
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      const probing = stub.armProbe();
      const minting = s.start(() => mintToken(friend, callId, f));
      await probing.entered;
      const before = await messagesFrom(id, v);
      const send = request({ f, v, id, viewer });
      const chat = name.includes("chat");
      const verdict = await s.observe(viewer, friend, send, chat ? async () => (await messagesFrom(id, v)) > before : undefined);
      expect(verdict.kind).toBe("completed");
      // F-T-029-1824: "completed" is not "succeeded". The reply must be a 2xx and the write must be visible.
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBeLessThan(300);
      expect(minting.done).toBe(false);
      expect(await written(name, { f, v, id })).toBe(true);
    });
  });

  describe("mint: one-step decision with a recheck of the snapshot the probe was taken against", () => {
    // Red on main: the mint holds the call row across its probe, so the generation cannot move while it is parked.
    it("a generation rotated while the probe is parked is rechecked: one retry from the probe, then a token for the new room", async () => {
      const { f, callId } = await pair();
      await firstMint(callId, f);
      const probesBefore = stub.probes();
      const probing = stub.armProbe();
      const minting = s.start(() => mintToken(s.role("friend"), callId, f));
      await probing.entered;
      await rotateGeneration(callId, "room_rotated", "RM_rotated");
      probing.release();
      const reply = await minting.promise;
      expect(reply.statusCode).toBe(200);
      expect(stub.probes() - probesBefore).toBe(2);
    });

    // Red on main (the rotation cannot be written while the mint holds the call). The second probe is outdated again: the mint
    // refuses with main's reply for an uncertain room (503 internal) and issues no token.
    it("a generation that moves again on the retry is refused with 503 internal and no token", async () => {
      const { f, callId } = await pair();
      await firstMint(callId, f);
      const exp = await tokenExp(callId);
      const [first, second] = [stub.armProbe(), stub.armProbe()];
      const minting = s.start(() => mintToken(s.role("friend"), callId, f));
      await first.entered;
      await rotateGeneration(callId, "room_two", "RM_two");
      first.release();
      await second.entered;
      await rotateGeneration(callId, "room_three", "RM_three");
      second.release();
      const reply = await minting.promise;
      expect(reply.statusCode).toBe(503);
      expect(reply.json()).toMatchObject({ error: "internal" });
      expect(await tokenExp(callId)).toBe(exp);
    });

    // Red on main: V's end waits for the mint's call lock. With the probe before the locks it commits at once, and the parked mint
    // then refuses: the snapshot said accepted, the row says ended, so no second probe is needed and no token is issued.
    it("a call ended while the probe is parked is refused (403) without a second probe", async () => {
      const { f, v, callId } = await pair();
      await firstMint(callId, f);
      const exp = await tokenExp(callId);
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      const probing = stub.armProbe();
      const minting = s.start(() => mintToken(friend, callId, f));
      await probing.entered;
      const probesBefore = stub.probes();
      const verdict = await s.observe(viewer, friend, () => action(viewer, callId, v, "end"));
      expect(verdict.kind).toBe("completed");
      probing.release();
      const reply = await minting.promise;
      expect(reply.statusCode).toBe(403);
      expect(stub.probes()).toBe(probesBefore);
      expect(await tokenExp(callId)).toBe(exp);
    });
  });

  describe("join check: the prelock is A S, P S, the call FOR UPDATE (no account row lock)", () => {
    const services = (role: Role): Services => ({
      pool: role.pool, config: { ...suite.config, JOIN_CHECK_LOCK_WAIT_MS: JOIN_BUDGET_MS }, delivery: new Delivery(undefined),
      rate: {} as RateLimiter, media: stub.media, warnRoomCleanup: () => undefined,
    });
    async function storeJoin(callId: string, user: User): Promise<string> {
      const eventId = `EV_${randomUUID()}`;
      const stored = await suite.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
        SELECT $1, 'participant_joined', $2, c.id, c.room_sid, p.identity, $3 FROM calls c
        JOIN call_participants p ON p.call_id = c.id AND p.account_id = $4 WHERE c.id = $5`,
      [eventId, Math.floor(Date.now() / 1000), `PA_${randomUUID()}`, user.accountId, callId]);
      expect(stored.rowCount).toBe(1);
      return eventId;
    }
    // The join decision reads call_participants right after its prelock, so an ACCESS EXCLUSIVE table lock parks it there.
    const parkAfterPrelock = (tableHolder: Role) => s.hold(tableHolder, ["LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE"]);

    // Red on main: the legacy prelock holds the account rows FOR UPDATE, which conflicts with the own-row FOR NO KEY UPDATE of F's
    // settings PUT. The restored-lockAccounts mutant turns this red as well.
    it("F's own call-settings PUT completes while the join check is parked after its prelock", async () => {
      const { f, callId } = await pair();
      await firstMint(callId, f);
      const eventId = await storeJoin(callId, f);
      const [joiner, tableHolder, viewer] = [s.role("joiner"), s.role("tableholder"), s.role("viewer")];
      const gate = await parkAfterPrelock(tableHolder);
      const joining = await s.park(joiner, () => processInboxEvent(services(joiner), eventId), tableHolder);
      const verdict = await s.observe(viewer, joiner, () => s.send(viewer, "PUT", "/v1/me/call-settings", f, { receiveCalls: false, quietHours: null }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(200);
      await gate.release();
      expect(await joining.promise).toBe("allowed");
    });

    // T-029 S5d-1: parked under its locks, the check holds no account row (red with the prelock's account key share, on 702fd19) and
    // does hold the call row (the positive control: the same probe fails with 55P03, so the check really is parked under its locks).
    async function probeRows(sql: string, args: unknown[]) {
      const probe = await s.role("probe").pool.connect();
      try {
        await probe.query("BEGIN");
        return (await probe.query(sql, args)).rowCount;
      } finally {
        await probe.query("ROLLBACK").catch(() => undefined);
        probe.release();
      }
    }
    it("a FOR UPDATE probe on both account rows is granted while the join check is parked, and fails on the call row", async () => {
      const { f, v, callId } = await pair();
      await firstMint(callId, f);
      const eventId = await storeJoin(callId, f);
      const [joiner, tableHolder] = [s.role("joiner"), s.role("tableholder")];
      const gate = await parkAfterPrelock(tableHolder);
      const joining = await s.park(joiner, () => processInboxEvent(services(joiner), eventId), tableHolder);
      expect(await s.blockedBackends(joiner, tableHolder)).toHaveLength(1);
      await expect(probeRows("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE NOWAIT", [callId])).rejects.toMatchObject({ code: "55P03" });
      expect(await probeRows("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE NOWAIT", [[f.accountId, v.accountId]])).toBe(2);
      expect(joining.done).toBe(false);
      await gate.release();
      expect(await joining.promise).toBe("allowed");
    });

    // H-102d. Design: "(d) the same with the join allow". Green on main as well (a guard): F's OFF waits for the call row on main too;
    // the account FOR UPDATE only adds a second reason to wait. It must stay green with the new prelock.
    it("H-102d: the join allow holds the call, F's OFF waits; the call stays accepted and no join is allowed after the OFF commits", async () => {
      const { f, id, callId } = await pair();
      await firstMint(callId, f);
      const eventId = await storeJoin(callId, f);
      const [joiner, tableHolder, friend] = [s.role("joiner"), s.role("tableholder"), s.role("friend")];
      const gate = await parkAfterPrelock(tableHolder);
      const joining = await s.park(joiner, () => processInboxEvent(services(joiner), eventId), tableHolder);
      const off = await s.park(friend, v3Off(friend, id, f), joiner);
      await gate.release();
      expect(await joining.promise).toBe("allowed");
      expect((await off.promise).statusCode).toBeLessThan(300);
      const stored = await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId]);
      expect(stored.rows).toEqual([{ state: "accepted" }]);
      expect(await processInboxEvent(services(s.role("later")), await storeJoin(callId, f))).toBe("denied");
    });

    // F-T-029-1423 (D-217): the join check reads warm-up through the one projection. A pair warm only by the age rule (edge not
    // persisted) is allowed, as on main; a cold pair is denied. The read persists nothing (red on main, whose warmUp wrote the edge).
    it("a pair warm only by the age rule is allowed without persisting the edge; a cold pair is denied", async () => {
      const { f, id, callId } = await pair();
      await firstMint(callId, f);
      await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [id]);
      expect(await processInboxEvent(services(s.role("joiner")), await storeJoin(callId, f))).toBe("allowed");
      expect(await warmedEdge(id)).toBeNull();
      await suite.pool.query("UPDATE friendships SET since = clock_timestamp() WHERE id = $1", [id]);
      expect(await processInboxEvent(services(s.role("joiner")), await storeJoin(callId, f))).toBe("denied");
    });
  });

  // F-T-029-1423 (D-217): the token path reads warm-up through the single projection (`friendship_warmed`), never the persisted edge
  // alone and without writing it. `pair()` leaves each side with one message and a friendship 25 hours old: warm by the age rule.
  describe("mint: warm-up is read through the one projection", () => {
    it("a pair warm only by the age rule (edge not persisted) mints like main, and the mint does not persist the edge", async () => {
      const { f, id, callId } = await pair();
      await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [id]);
      expect((await mintToken(s.role("minter"), callId, f)).statusCode).toBe(200);
      expect(await warmedEdge(id)).toBeNull();
    });

    it("a cold pair (younger than the age rule, edge not persisted) is refused not_warmed_up and gets no token", async () => {
      const { f, id, callId } = await pair();
      await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL, since = clock_timestamp() WHERE id = $1", [id]);
      logged.skip();
      const reply = await mintToken(s.role("minter"), callId, f);
      expect(reply.statusCode).toBe(403);
      // The token names no reason (D-345); the request's log line does.
      expect(reply.json()).toEqual({ error: "not_accepted" });
      expect(await logged.refusals()).toEqual(["not_warmed_up"]);
      expect(await tokenExp(callId)).toBeNull();
    });
  });
});
