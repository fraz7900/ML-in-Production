// T-029 S0a (D-150): pair-lock harness checks, S0 guards that pass on main, P-deadlock, and H-121.
// Design rows: docs/lock-coupling-design.md on PR #115 (3fdab41), section 4 (oracle, guards, "Turn green") and section 5
// slice 0. S0 rules: S0-1 the pair helper takes A shared and P shared first; S0-2 block, request create and respond take
// P exclusive and no account FOR UPDATE; S0-3 prechecks answer a terminal request without P X; S0-4 fair keys (a queued
// exclusive is not starved); S0-5 P-static and P-deadlock. Ordering is judged from database evidence (a blocking edge, a
// committed row), never from the order of HTTP replies. The other red-to-green rows are in pair-lock-orderings.test.ts.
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
  // Column `v` of `sql`; $1 is the text array of `ids`, indexed from 1.
  const rows = async (sql: string, ...ids: string[]) =>
    (await suite.pool.query<{ v: string }>(sql.replaceAll("$1[", "($1::text[])["), [ids])).rows.map((row) => row.v);

  describe("harness (every head)", () => {
    it("[oracle] reports coupled when the viewer waits on a friend backend (positive control)", async () => {
      const [a, b] = await s.users(2);
      const id = await s.befriend(a!, b!);
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      await s.hold(friend, [["SELECT id FROM accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE", [[a!.accountId, b!.accountId]]]]);
      const verdict = await s.observe(viewer, friend, () => s.chat(id, a!, viewer), undefined, 1_500);
      expect(verdict).toEqual({ kind: "coupled", blockedBy: "friend" });
    });

    it("[oracle] reports completed at the viewer's commit while the friend request is still parked (negative control)", async () => {
      const [x, y, u, w] = await s.users(4);
      const id = await s.befriend(u!, w!);
      const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
      await s.hold(holder, [tableLock("blocks")]);
      await s.park(friend, block(friend, x!, y!), holder);
      const stored = async () => (await suite.pool.query("SELECT 1 FROM messages WHERE friendship_id = $1", [id])).rowCount === 1;
      const verdict = await s.observe(viewer, friend, () => s.chat(id, u!, viewer), stored);
      expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1 });
    });

    it("[barrier] fails fast when the request resolves before it blocks", async () => {
      const [a] = await s.users(1);
      const friend = s.role("friend");
      await expect(s.park(friend, () => s.send(friend, "GET", "/v1/friendships", a))).rejects.toThrow(/resolved before it blocked/);
    });
  });

  // Guards, F-T-029-161 / 142 orderings: V's request is parked on `table` after its decision; the blocker's POST
  // /v1/blocks must queue behind V's backend (the database edge shows serialization); V's effect is then committed and
  // the block's cleanup reaches it. Every guard asserts V's reply and the surviving row, so a rolled-back or refused
  // request cannot pass.
  describe("S0 guards: block orderings (pass on main, stay green after the fence)", () => {
    async function ordering(table: ParkTable, viewerRequest: (viewer: Role) => Promise<{ statusCode: number }>, blocker: User, blocked: User) {
      const [holder, viewer, friend] = [s.role("holder"), s.role("viewer"), s.role("friend")];
      const held = await s.hold(holder, [tableLock(table)]);
      const first = await s.park(viewer, () => viewerRequest(viewer), holder);
      const second = await s.park(friend, block(friend, blocker, blocked), viewer);
      await held.release();
      const [viewerResponse, blockResponse] = await Promise.all([first.promise, second.promise]);
      expect(blockResponse.statusCode).toBe(204);
      return viewerResponse;
    }

    it("[S0-2][161.1] a friend request after a block: created, then declined by the block", async () => {
      const [f, v] = await s.users(2);
      const response = await ordering("friend_requests", (viewer) =>
        s.send(viewer, "POST", "/v1/friend-requests", v, { to: f!.accountId, introPromptId: "new_here" }), f!, v!);
      expect(response.statusCode).toBe(201);
      expect(await rows("SELECT status AS v FROM friend_requests WHERE sender = $1[2] AND recipient = $1[1]", f!.accountId, v!.accountId)).toEqual(["declined"]);
      expect(await rows("SELECT blocker AS v FROM blocks WHERE blocker = $1[1] AND target = $1[2]", f!.accountId, v!.accountId)).toEqual([f!.accountId]);
    });

    it("[S0-2][161.2] an accept against a block neither deadlocks nor leaves an active friendship", async () => {
      const [f, v] = await s.users(2);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", v, { to: f!.accountId, introPromptId: "new_here" });
      const requestId = sent.json<{ id: string }>().id;
      const response = await ordering("friendships", (viewer) =>
        s.send(viewer, "POST", `/v1/friend-requests/${requestId}/actions`, f, { requestId, action: "accept" }), v!, f!);
      expect(response.statusCode).toBe(200);
      expect(await rows("SELECT (removed_at IS NOT NULL)::text AS v FROM friendships WHERE account_a = ANY($1::text[]) AND account_b = ANY($1::text[])", f!.accountId, v!.accountId)).toEqual(["true"]);
    });

    it("[S0-2][161.3] chat after an unfriend: the message is stored, then the friendship is removed", async () => {
      const [f, v] = await s.users(2);
      const id = await s.befriend(f!, v!);
      const response = await ordering("messages", (viewer) => s.chat(id, v!, viewer), f!, v!);
      expect(response.statusCode).toBe(201);
      expect(await rows("SELECT sender AS v FROM messages WHERE friendship_id = $1[1]", id)).toEqual([v!.accountId]);
      expect(await rows("SELECT (removed_at IS NOT NULL)::text AS v FROM friendships WHERE account_a = ANY($1::text[]) AND account_b = ANY($1::text[])", f!.accountId, v!.accountId)).toEqual(["true"]);
    });

    it("[S0-2][161.4] a ringing call after a block: the call exists and the block ends it", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const response = await ordering("calls", (viewer) => s.send(viewer, "POST", "/v1/calls", v, { friendshipId: id }), f!, v!);
      expect(response.statusCode).toBe(201);
      expect(await rows("SELECT state AS v FROM calls WHERE caller = $1[2] AND callee = $1[1]", f!.accountId, v!.accountId)).toEqual(["declined"]);
    });
  });

  // P-deadlock (design section 5, slice 0): block, accept, request create and chat on overlapping pairs, with the
  // account-id order rotated, never deadlock (a 40P01 surfaces as a 5xx).
  it("[S0-5][P-deadlock] concurrent blocks, accept, request and chat on overlapping pairs return no 5xx in any id order", async () => {
    for (const rotation of [0, 1, 2]) {
      const users = await s.users(3);
      const [a, b, c] = [0, 1, 2].map((k) => users[(k + rotation) % 3]!);
      const id = await s.befriend(a!, b!);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", c, { to: b!.accountId, introPromptId: "new_here" });
      const requestId = sent.json<{ id: string }>().id;
      const call = (name: string, run: (role: Role) => Promise<{ statusCode: number }>) => run(s.role(name));
      const responses = await Promise.all([
        call("p1", (r) => block(r, a!, b!)()), call("p2", (r) => block(r, b!, a!)()), call("p3", (r) => s.chat(id, a!, r)),
        call("p4", (r) => s.chat(id, b!, r)), call("p5", (r) => block(r, c!, b!)()),
        call("p6", (r) => s.send(r, "POST", `/v1/friend-requests/${requestId}/actions`, b, { requestId, action: "accept" })),
        call("p7", (r) => s.send(r, "POST", "/v1/friend-requests", a, { to: c!.accountId, introPromptId: "new_here" })),
      ]);
      expect(responses.map((response) => response.statusCode).filter((status) => status >= 500)).toEqual([]);
    }
  });

  fenceIt("[S0-4] H-121 (table: green in S0): a block queued behind a held P S is not overtaken by a later pair request", async () => {
    const [f, v] = await s.users(2);
    const id = await s.befriend(f!, v!);
    const [lo, hi] = (await suite.pool.query<{ lock_seq: number }>(
      "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[f!.accountId, v!.accountId]])).rows.map((row) => row.lock_seq);
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    const held = await s.hold(holder, [["SELECT pg_advisory_xact_lock_shared($1, $2)", [lo, hi]]]);
    const blocking = await s.park(friend, block(friend, f!, v!), holder);
    // The later pair request queues behind the waiting block (a database edge), so it cannot starve it.
    const later = await s.park(viewer, () => s.chat(id, v!, viewer), friend);
    await held.release();
    const [blockResponse, chatResponse] = await Promise.all([blocking.promise, later.promise]);
    expect(blockResponse.statusCode).toBe(204);
    expect(chatResponse.statusCode).toBe(404);
  });
});
