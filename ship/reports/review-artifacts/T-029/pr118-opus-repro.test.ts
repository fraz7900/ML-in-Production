// Opus round-1 review reproductions for PR #118 (T-029 S0a) at e4a1e26 (findings F-T-029-321, F-T-029-322).
// Run: copy to projects/yaarian/services/backend/src/ on a tree with the S0b fence (PR #119, 91eed5e), local compose
// stack up, then from services/backend: `npx vitest run src/pr118-opus-repro.test.ts`.
// Measured on 91eed5e, 3 runs: F-321a, F-321b, F-321c fail with verdict "coupled" (deterministic); F-322 passes.
// F-322 mutation: in friends.ts checkRespond, change the terminal precheck to
//   `if (initial.status !== "pending" && initial.sender === me) throw new HttpError(409, "conflict");`
// then the PR's own H-141 still passes and F-322 fails with "coupled".
// Uses only the PR's own harness. Each test states the behaviour S0 must have; a failure on a fenced head is the finding.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR #118 Opus review reproductions", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const block = (role: Role, from: User, to: User) =>
    () => s.send(role, "POST", "/v1/blocks", from, { accountId: to.accountId });
  const rowBusy = (user: User) => [["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [user.accountId]]] as Array<[string, unknown[]]>;

  // C9 as the design states it (Opus 124): F blocks G while G's row is busy. The PR's H-124 parks the block on a
  // `blocks` table lock, before the INSERT's foreign-key checks take KEY SHARE on F's and G's account rows.
  it("F-321a C9 real ordering: F's block of G waits on G's busy row; V's chat with F must not wait on F", async () => {
    const [f, g, v] = await s.users(3);
    const id = await s.befriend(f!, v!);
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    await s.hold(holder, rowBusy(g!));
    await s.park(friend, block(friend, f!, g!), holder);
    const verdict = await s.observe(viewer, friend, () => s.chat(id, v!, viewer));
    expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 201 } });
  });

  // C8 as the design states it (X < F < V): X's block of F waits on F's busy row; V's chat with X.
  it("F-321b C8 real ordering: X's block of F waits on F's busy row; V's chat with X must not wait on X", async () => {
    const [x, f, v] = await s.users(3);
    const id = await s.befriend(x!, v!);
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    await s.hold(holder, rowBusy(f!));
    await s.park(friend, block(friend, x!, f!), holder);
    const verdict = await s.observe(viewer, friend, () => s.chat(id, v!, viewer));
    expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 201 } });
  });

  // The PR's own H-124, with the park moved after the block's own rows (design section 4: a lock F's request reaches
  // only after its own keys and rows): the `friendships` UPDATE follows the INSERT INTO blocks and its FK checks.
  it("F-321c H-124 parked after the block's own rows: V's chat with F must not wait on F", async () => {
    const [f, g, v] = await s.users(3);
    const id = await s.befriend(f!, v!);
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    await s.hold(holder, [tableLock("friendships")]);
    await s.park(friend, block(friend, f!, g!), holder);
    const verdict = await s.observe(viewer, friend, () => s.chat(id, v!, viewer));
    expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 201 } });
  });

  // H-141 for the recipient: the PR's H-141 only has the request's SENDER (F) retry "accept".
  it("F-322 H-141 recipient retry: V's redundant accept answers 409 without waiting behind F's parked revoke", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!, [f!]);
    const requestId = (await suite.pool.query<{ id: string }>(
      "SELECT id FROM friend_requests WHERE status = 'accepted' AND sender = $1 AND recipient = $2",
      [f!.accountId, v!.accountId])).rows[0]!.id;
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    await s.hold(holder, [tableLock("consents")]);
    await s.park(friend, () => s.send(friend, "PUT", `/v1/friendships/${id}/call-consent`, f, { friendshipId: id, enabled: false }), holder);
    const retry = () => s.send(viewer, "POST", `/v1/friend-requests/${requestId}/actions`, v, { requestId, action: "accept" });
    const verdict = await s.observe(viewer, friend, retry);
    expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1, value: { statusCode: 409 } });
  });
});
