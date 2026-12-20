// T-029 S0a fix pass (F-T-029-301, 302, 321, 322). The round-1 Opus reproductions (F-321a/b/c, F-322) came first,
// unchanged, as pr118-opus-repro.test.ts; this is that file, gated like every red-to-green test and extended.
// Design: docs/lock-coupling-design.md on PR #115 (3fdab41), section 4 "Park" (a lock F's request reaches only after its
// own keys and rows) and "Turn green". Every row below is "red on main, green in S0" per that table; they run only with
// YAARIAN_T029_S0_FENCE=1 (S0b makes that the default) and fail on main with verdict "coupled".
// D-151: C8, C9, H-124 and H-101 turn green in S1, not S0: the blocks foreign-key share lock on the blocker's account row
// conflicts with chat's account FOR UPDATE until S1 moves chat to the pair keys. They run with YAARIAN_T029_S1_FENCE=1.
// H-141 stays S0.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { FENCE_LANDED, PairLockScenario, S1_LANDED, outcome, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const fenceIt = it.skipIf(!FENCE_LANDED);
const s1It = it.skipIf(!S1_LANDED);

describe.skipIf(skipDbTests)("T-029 S0 orderings (red on main, green in S0; skipped until the fence lands)", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const block = (role: Role, from: User, to: User) =>
    () => s.send(role, "POST", "/v1/blocks", from, { accountId: to.accountId });
  const rowBusy = (user: User) => [["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [user.accountId]]] as Array<[string, unknown[]]>;
  const messageStored = (friendshipId: string) => async () =>
    Number((await suite.pool.query<{ n: string }>("SELECT count(*) AS n FROM messages WHERE friendship_id = $1", [friendshipId])).rows[0]!.n) > 0;

  // F's block request is parked by `park` (a held lock it reaches), then V's chat with `peer` is judged at its COMMIT.
  async function chatWhileBlockParked(blocker: User, blocked: User, peer: User, viewerUser: User, park: Array<string | [string, unknown[]]>) {
    const id = await s.befriend(peer, viewerUser);
    const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
    await s.hold(holder, park);
    await s.park(friend, block(friend, blocker, blocked), holder);
    return outcome(await s.observe(viewer, friend, () => s.chat(id, viewerUser, viewer), messageStored(id)));
  }

  // Park after the block's own rows: the friendships UPDATE follows the blocks INSERT and its foreign-key checks.
  s1It("[S0-1][S0-2] H-124 (red until S1, D-151): F's block of G, parked after its own rows, does not delay V's chat with F", async () => {
    const [f, g, v] = await s.users(3);
    expect(await chatWhileBlockParked(f!, g!, f!, v!, [tableLock("friendships")])).toBe("completed:201:1");
  });

  s1It("[S0-1][S0-2] H-101 (red until S1, D-151): X's block of F (X < F < V), parked after its own rows, does not delay V's chat with X", async () => {
    const [x, f, v] = await s.users(3);
    expect(await chatWhileBlockParked(x!, f!, x!, v!, [tableLock("friendships")])).toBe("completed:201:1");
  });

  // C9 (Opus 124): F blocks G while G's account row is busy. The block waits on G's row after taking F's.
  s1It("[S0-1][S0-2] C9 (H-124 row, red until S1, D-151): F's block of G waits on G's busy row; V's chat with F must not wait on F", async () => {
    const [f, g, v] = await s.users(3);
    expect(await chatWhileBlockParked(f!, g!, f!, v!, rowBusy(g!))).toBe("completed:201:1");
  });

  // C8 (Astra chains): X's block of F waits on F's busy row. V's chat with X must not wait behind the block.
  s1It("[S0-1][S0-2] C8 (H-101 row, red until S1, D-151): X's block of F (X < F < V) waits on F's busy row; V's chat with X must not wait on X", async () => {
    const [x, f, v] = await s.users(3);
    expect(await chatWhileBlockParked(x!, f!, x!, v!, rowBusy(f!))).toBe("completed:201:1");
  });

  // H-141: the redundant "accept" of an accepted request, by the sender (F) and by the recipient (V, the only party who
  // can accept), while F's revoke is parked. A precheck limited to the sender would pass the first case only.
  describe.each(["sender", "recipient"] as const)("H-141 retry by the %s", (party) => {
    fenceIt(`[S0-3] H-141 (table: green in S0): a redundant accept answers 409 without waiting behind F's parked revoke`, async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!, [f!]);
      const requestId = (await suite.pool.query<{ id: string }>(
        "SELECT id FROM friend_requests WHERE status = 'accepted' AND sender = $1 AND recipient = $2",
        [f!.accountId, v!.accountId])).rows[0]!.id;
      const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
      await s.hold(holder, [tableLock("consents")]);
      await s.park(friend, () => s.send(friend, "PUT", `/v1/friendships/${id}/call-consent`, f, { friendshipId: id, enabled: false }), holder);
      const retry = () => s.send(viewer, "POST", `/v1/friend-requests/${requestId}/actions`, party === "sender" ? f : v, { requestId, action: "accept" });
      expect(await outcome(await s.observe(viewer, friend, retry))).toBe("completed:409:1");
    });
  });
});
