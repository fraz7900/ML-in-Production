// T-029 S0a (D-150): pair-lock harness checks, S0 guards that pass on main, and the S0 red-to-green tests.
// Design rows: docs/lock-coupling-design.md on PR #115 (3fdab41), section 4 (oracle, guards, "Turn green").
// S0 rules checked here: S0-1 the pair helper takes A shared and P shared first; S0-2 block, request create and
// respond take P exclusive and no account FU; S0-3 prechecks answer a terminal request without P X; S0-4 fair keys
// (a queued exclusive is not starved). The red-to-green tests are skipped until the fence lands (set
// YAARIAN_T029_S0_FENCE=1; S0b makes that the default). Run them against main to see them fail for the right reason.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { FENCE_LANDED, PairLockScenario, tableLock, type ParkTable, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const fenceIt = it.skipIf(!FENCE_LANDED);

describe.skipIf(skipDbTests)("T-029 S0a pair-lock tests (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const block = (role: Role, from: User, to: User) =>
    () => s.send(role, "POST", "/v1/blocks", from, { accountId: to.accountId });
  // Counts rows that involve this test's two accounts (the schema is shared by every test in the file).
  const count = async (sql: string, ...users: User[]) =>
    Number((await suite.pool.query<{ n: string }>(sql, [users.map((user) => user.accountId)])).rows[0]!.n);

  describe("harness (every head)", () => {
    it("[oracle] reports coupled when the viewer waits on a friend backend (positive control)", async () => {
      const [a, b] = await s.users(2);
      const id = await s.befriend(a!, b!);
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      await s.hold(friend, [["SELECT id FROM accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE", [[a!.accountId, b!.accountId]]]]);
      const verdict = await s.observe(viewer, friend, () => s.chat(id, a!, viewer), 1_500);
      expect(verdict).toEqual({ kind: "coupled", blockedBy: "friend" });
    });

    it("[oracle] reports completed while the friend request is still parked (negative control)", async () => {
      const [x, y, u, w] = await s.users(4);
      const id = await s.befriend(u!, w!);
      const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
      await s.hold(holder, [tableLock("blocks")]);
      await s.park(friend, block(friend, x!, y!), holder);
      const verdict = await s.observe(viewer, friend, () => s.chat(id, u!, viewer));
      expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1 });
    });

    it("[barrier] fails fast when the request resolves before it blocks", async () => {
      const [a] = await s.users(1);
      const friend = s.role("friend");
      await expect(s.park(friend, () => s.send(friend, "GET", "/v1/friendships", a))).rejects.toThrow(/resolved before it blocked/);
    });
  });

  // Guards, F-T-029-161 / 142 orderings: V's request is parked on `table` after its decision; the blocker's POST
  // /v1/blocks must queue behind V (F unresolved and blocked behind V); V then finishes first.
  describe("S0 guards: block orderings (pass on main, stay green after the fence)", () => {
    async function ordering(table: ParkTable, viewerRequest: (viewer: Role) => Promise<{ statusCode: number }>, blocker: User, blocked: User,
      viewerSettlesFirst = true) {
      const [holder, viewer, friend] = [s.role("holder"), s.role("viewer"), s.role("friend")];
      const held = await s.hold(holder, [tableLock(table)]);
      const first = await s.park(viewer, () => viewerRequest(viewer), holder);
      const second = await s.park(friend, block(friend, blocker, blocked), viewer);
      await held.release();
      const [viewerResponse, blockResponse] = await Promise.all([first.promise, second.promise]);
      expect(blockResponse.statusCode).toBe(204);
      // POST /v1/calls commits its decision, then runs a second transaction, so only its decision orders before the block.
      if (viewerSettlesFirst) expect(first.order).toBeLessThan(second.order);
      return viewerResponse;
    }

    it("[S0-2][161.1] a friend request after a block leaves no pending request", async () => {
      const [f, v] = await s.users(2);
      await ordering("friend_requests", (viewer) =>
        s.send(viewer, "POST", "/v1/friend-requests", v, { to: f!.accountId, introPromptId: "new_here" }), f!, v!);
      expect(await count("SELECT count(*) AS n FROM friend_requests WHERE status = 'pending' AND sender = ANY($1) AND recipient = ANY($1)", f!, v!)).toBe(0);
      expect(await count("SELECT count(*) AS n FROM blocks WHERE blocker = ANY($1) AND target = ANY($1)", f!, v!)).toBe(1);
    });

    it("[S0-2][161.2] an accept against a block neither deadlocks nor leaves an active friendship", async () => {
      const [f, v] = await s.users(2);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", v, { to: f!.accountId, introPromptId: "new_here" });
      const requestId = sent.json<{ id: string }>().id;
      const response = await ordering("friendships", (viewer) =>
        s.send(viewer, "POST", `/v1/friend-requests/${requestId}/actions`, f, { requestId, action: "accept" }), v!, f!);
      expect(response.statusCode).toBe(200);
      expect(await count("SELECT count(*) AS n FROM friendships WHERE removed_at IS NULL AND account_a = ANY($1) AND account_b = ANY($1)", f!, v!)).toBe(0);
    });

    it("[S0-2][161.3] chat after an unfriend stores no message after the block", async () => {
      const [f, v] = await s.users(2);
      const id = await s.befriend(f!, v!);
      const response = await ordering("messages", (viewer) => s.chat(id, v!, viewer), f!, v!);
      expect(response.statusCode).toBe(201);
      expect(await count("SELECT count(*) AS n FROM friendships WHERE removed_at IS NULL AND account_a = ANY($1) AND account_b = ANY($1)", f!, v!)).toBe(0);
    });

    it("[S0-2][161.4] a ringing call after a block leaves no live call", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      await ordering("calls", (viewer) => s.send(viewer, "POST", "/v1/calls", v, { friendshipId: id }), f!, v!, false);
      expect(await count("SELECT count(*) AS n FROM calls WHERE state IN ('ringing','accepted') AND caller = ANY($1) AND callee = ANY($1)", f!, v!)).toBe(0);
    });
  });

  // Red-to-green (design section 4, "Turn green"): fail on main, pass once S0 lands. Parks use a table lock that
  // every head reaches only after its own account or key locks.
  describe("S0 red-to-green (skipped until the fence lands)", () => {
    async function parkedBlock(blocker: User, blocked: User) {
      const [holder, friend] = [s.role("holder"), s.role("friend")];
      await s.hold(holder, [tableLock("blocks")]);
      await s.park(friend, block(friend, blocker, blocked), holder);
      return friend;
    }

    fenceIt("[S0-1][S0-2] H-124: F's block of G, parked, does not delay V's chat with F", async () => {
      const [f, g, v] = await s.users(3);
      const id = await s.befriend(f!, v!);
      const friend = await parkedBlock(f!, g!);
      const viewer = s.role("viewer");
      const verdict = await s.observe(viewer, friend, () => s.chat(id, v!, viewer));
      expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 201 } });
    });

    fenceIt("[S0-1][S0-2] H-101: X's block of F, parked, does not delay V's chat with X (X < F < V)", async () => {
      const [x, f, v] = await s.users(3);
      const id = await s.befriend(x!, v!);
      const friend = await parkedBlock(x!, f!);
      const viewer = s.role("viewer");
      const verdict = await s.observe(viewer, friend, () => s.chat(id, v!, viewer));
      expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 201 } });
    });

    fenceIt("[S0-3] H-141: a redundant action on an accepted request takes no lock behind F's parked revoke", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!, [f!]);
      const requestId = (await suite.pool.query<{ id: string }>("SELECT id FROM friend_requests WHERE status = 'accepted' AND sender = ANY($1) AND recipient = ANY($1)",
        [[f!.accountId, v!.accountId]])).rows[0]!.id;
      const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
      await s.hold(holder, [tableLock("consents")]);
      await s.park(friend, () => s.send(friend, "PUT", `/v1/friendships/${id}/call-consent`, f, { friendshipId: id, enabled: false }), holder);
      const retry = () => s.send(viewer, "POST", `/v1/friend-requests/${requestId}/actions`, f, { requestId, action: "accept" });
      const verdict = await s.observe(viewer, friend, retry);
      expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 409 } });
    });

    fenceIt("[S0-4] H-121: a block queued behind a held P S is not overtaken by a later pair request", async () => {
      const [f, v] = await s.users(2);
      const id = await s.befriend(f!, v!);
      const [lo, hi] = (await suite.pool.query<{ lock_seq: number }>(
        "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[f!.accountId, v!.accountId]])).rows.map((row) => row.lock_seq);
      const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
      const held = await s.hold(holder, [["SELECT pg_advisory_xact_lock_shared($1, $2)", [lo, hi]]]);
      const blocking = await s.park(friend, block(friend, f!, v!), holder);
      const later = await s.park(viewer, () => s.chat(id, v!, viewer), friend);
      await held.release();
      const [blockResponse, chatResponse] = await Promise.all([blocking.promise, later.promise]);
      expect(blockResponse.statusCode).toBe(204);
      expect(chatResponse.statusCode).toBe(404);
      expect(blocking.order).toBeLessThan(later.order);
    });
  });
});
