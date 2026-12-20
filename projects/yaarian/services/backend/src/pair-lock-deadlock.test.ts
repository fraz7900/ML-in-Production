// T-029 S1: chat no longer takes account FOR UPDATE (D-151), so the two ascending requests that queue on B are now
// `GET call-consent`, which keeps the account locks until S2. The schedule and every assertion are otherwise unchanged;
// chat's own concurrency with block and request is covered by the 7-way P-deadlock in pair-lock.test.ts.
import { expect, it } from "vitest";
import { PairLockScenario, type Role, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const legacyAccountLocks = (s: PairLockScenario, id: string, user: User, role: Role) =>
  s.send(role, "GET", `/v1/friendships/${id}/call-consent`, user);

for (const operation of ["block", "request"] as const) {
  it.skipIf(skipDbTests)(`P-deadlock: descending ${operation} vs two ascending account-lock requests (chats until S1)`, async () => {
    const suite = await isolatedDatabase();
    const s = new PairLockScenario(suite);
    try {
      const [a,b,c] = await s.users(3);
      const ab = await s.befriend(a!,b!);
      const bc = await s.befriend(b!,c!);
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
      const two = await s.park(second, () => legacyAccountLocks(s,ab,a!,second),first);
      // C-A holds C via FK, then waits on A. On the old helper it waits on A first.
      const three = await s.park(third, () => operation === "block"
        ? s.send(third,"POST","/v1/blocks",c,{accountId:a!.accountId})
        : s.send(third,"POST","/v1/friend-requests",c,{to:a!.accountId,introPromptId:"new_here"}),second);
      await held.release();
      const replies = await Promise.all([one.promise,two.promise,three.promise]);
      if (operation === "block") {
        const result = await suite.pool.query(`SELECT state,
          (SELECT count(*)::int FROM blocks) AS blocks,
          (SELECT count(*)::int FROM consents) AS consents,
          (SELECT count(*)::int FROM friendships WHERE removed_at IS NULL) AS friends FROM calls`);
        expect.soft(result.rows).toEqual([{state:"ended",blocks:1,consents:0,friends:2}]);
      }
      expect(replies.map(r => r.statusCode)).toEqual([200,200,operation === "block" ? 204 : 201]);
    } finally {
      await s.finish();
      await suite.close();
    }
  }, 20000);
}
