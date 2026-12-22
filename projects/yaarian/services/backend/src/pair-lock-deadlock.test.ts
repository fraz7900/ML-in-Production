// T-029 S1: chat no longer takes account FOR UPDATE (D-151), so the two ascending requests that queue on B are now
// `GET call-consent`, which keeps the account locks until S2. The schedule and every assertion are otherwise unchanged;
// chat's own concurrency with block and request is covered by the 7-way P-deadlock in pair-lock.test.ts.
import { expect, it } from "vitest";
import { lockCall } from "./calls/routes.js";
import { lockPairKeys, shareAccountRows, transact } from "./db.js";
import { PairLockScenario, type Role, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-029 S5b (D-155 item 2, the re-point S2 owed): consent GET no longer takes account locks, so the two parked requests are swapped for
// `POST /v1/reports`, the one request that still takes the account rows in ascending id order (FOR KEY SHARE since S5a, the transitional
// share of D-225: both queue behind the gate's FOR UPDATE on B). `id` names the friendship the old request used; the report names its other
// party. The schedule and every assertion except the status code (200 became 204) are unchanged.
const legacyAccountLocks = (s: PairLockScenario, id: string, user: User, role: Role) =>
  s.send(role, "POST", "/v1/reports", user, { targetAccountId: parties.get(id)!.get(user.accountId)!, context: "profile", category: "other" });
const parties = new Map<string, Map<string, string>>();

for (const operation of ["block", "request"] as const) {
  it.skipIf(skipDbTests)(`P-deadlock: descending ${operation} vs two ascending account-lock requests (chats until S1)`, async () => {
    const suite = await isolatedDatabase();
    const s = new PairLockScenario(suite);
    try {
      const [a,b,c] = await s.users(3);
      const ab = await s.befriend(a!,b!);
      const bc = await s.befriend(b!,c!);
      parties.set(ab, new Map([[a!.accountId, b!.accountId], [b!.accountId, a!.accountId]]));
      parties.set(bc, new Map([[b!.accountId, c!.accountId], [c!.accountId, b!.accountId]]));
      if (operation === "block") {
        const ac = await s.callEnabled(a!,c!);
        const created = await s.send(s.role("setup"),"POST","/v1/calls",a,{friendshipId:ac});
        expect(created.statusCode).toBe(201);
        const callId = created.json<{id:string}>().id;
        const accepted = await s.send(s.role("setup"),"POST",`/v1/calls/${callId}/actions`,c,{callId,action:"accept"});
        expect(accepted.statusCode).toBe(200);
      }
      const gate = s.role("gate");
      const first = s.role("bc");
      const second = s.role("ab");
      const third = s.role("ca");
      // Queue B-C first on B. A-B holds A and queues second on B.
      const held = await s.hold(gate, [["SELECT id FROM accounts WHERE id=$1 FOR UPDATE",[b!.accountId]]]);
      const one = await s.park(first, () => legacyAccountLocks(s,bc,b!,first),gate);
      // S5b/S5a: the reports now share the account rows (FOR KEY SHARE), so A-B no longer queues behind B-C but behind the gate, and the
      // descending C-A request meets no FOR UPDATE at all: it is started, not parked, and must still commit. The wait cycle of the old
      // helper cannot form any more (no account FOR UPDATE is left outside the gate); the schedule remains a no-deadlock, no-5xx check.
      const two = await s.park(second, () => legacyAccountLocks(s,ab,a!,second),gate);
      const three = s.start(() => operation === "block"
        ? s.send(third,"POST","/v1/blocks",c,{accountId:a!.accountId})
        : s.send(third,"POST","/v1/friend-requests",c,{to:a!.accountId,introPromptId:"new_here"}));
      await held.release();
      const replies = await Promise.all([one.promise,two.promise,three.promise]);
      if (operation === "block") {
        const result = await suite.pool.query(`SELECT state,
          (SELECT count(*)::int FROM blocks) AS blocks,
          (SELECT count(*)::int FROM consents) AS consents,
          (SELECT count(*)::int FROM friendships WHERE removed_at IS NULL) AS friends FROM calls`);
        expect.soft(result.rows).toEqual([{state:"ended",blocks:1,consents:0,friends:2}]);
      }
      expect(replies.map(r => r.statusCode)).toEqual([204,204,operation === "block" ? 204 : 201]);
    } finally {
      await s.finish();
      await suite.close();
    }
  }, 20000);
}

// T-029 S3a, S4: the join check holds the inbox row, the pair keys (lockPairKeys shared), the account key share and the call row when
// it calls lockCall, so lockCall takes the same keys again. (Until S4 it held the account rows FOR UPDATE: D-155 item 2, same schedule.) A re-acquired key is granted at once even with an exclusive waiter queued
// (PostgreSQL counts a held lock locally), so a block waiting for P exclusive cannot invert the order.
it.skipIf(skipDbTests)("P-deadlock: lockCall re-enters the pair keys the join check holds while a block waits for P exclusive", async () => {
  const suite = await isolatedDatabase();
  const s = new PairLockScenario(suite);
  try {
    const [a, b] = await s.users(2);
    const id = await s.callEnabled(a!, b!);
    const created = await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId: id });
    const callId = created.json<{ id: string }>().id;
    const [joiner, blocker] = [s.role("joiner"), s.role("blocker")];
    let holding!: () => void;
    let proceed!: () => void;
    const prelocked = new Promise<void>((resolve) => { holding = resolve; });
    const gate = new Promise<void>((resolve) => { proceed = resolve; });
    const join = s.start(() => transact(joiner.pool, async (db) => {
      await lockPairKeys(db, [a!.accountId, b!.accountId], "shared");
      await shareAccountRows(db, [a!.accountId, b!.accountId]);
      await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]);
      holding();
      await gate;
      return (await lockCall(db, callId)).call.id;
    }));
    await prelocked;
    const block = await s.park(blocker, () => s.send(blocker, "POST", "/v1/blocks", a, { accountId: b!.accountId }), joiner);
    proceed();
    expect(await join.promise).toBe(callId);
    expect((await block.promise).statusCode).toBe(204);
  } finally {
    await s.finish();
    await suite.close();
  }
}, 20000);
