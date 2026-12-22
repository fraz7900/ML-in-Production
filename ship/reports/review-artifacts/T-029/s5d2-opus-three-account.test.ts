// F-T-029-2602 repro. Copy to services/backend/src/ and run with YAARIAN_DB_TESTS=1.
// The committed three-account schedule sends C->A only AFTER the gate is released, so nothing proves the three requests ever overlap.
// Here C->A runs while B-C and A-B are parked on A(b). At the head it completes at once (A keys are shared, P(a,c) is free).
// Mutant "lockMembership takes A(x) exclusive in argument order" (run.py mem-Xarg) or "account rows FOR UPDATE in argument order"
// (mem-FUarg, with the gate below also holding B's row) must turn this red; the committed three-account part stays green on both.
import { expect, it } from "vitest";
import { lockMembership, transact } from "./db.js";
import { PairLockScenario, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const member = (role: Role, a: string, b: string) => transact(role.pool, async (db) => { await lockMembership(db, a, b); return "committed"; });

for (const operation of ["block", "request"] as const) {
  it.skipIf(skipDbTests)(`three accounts, overlap proven: C->A ${operation} completes while A-B and B-C are parked on B`, async () => {
    const suite = await isolatedDatabase();
    const s = new PairLockScenario(suite);
    try {
      const users = await s.users(3);
      const seqs = (await suite.pool.query<{ id: string; lock_seq: number }>(
        "SELECT id, lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [users.map((u) => u.accountId)])).rows;
      const [a, b, c] = seqs.map((row) => users.find((u) => u.accountId === row.id)!);
      const [gate, bc, ab, ca] = [s.role("gate"), s.role("bc"), s.role("ab"), s.role("ca")];
      const held = await s.hold(gate, [["SELECT pg_advisory_xact_lock(0, $1)", [seqs[1]!.lock_seq]]]);
      const one = await s.park(bc, () => member(bc, b!.accountId, c!.accountId));
      const two = await s.park(ab, () => member(ab, a!.accountId, b!.accountId));
      const third = await s.observe(ca, ab, () => operation === "block"
        ? s.send(ca, "POST", "/v1/blocks", c, { accountId: a!.accountId })
        : s.send(ca, "POST", "/v1/friend-requests", c, { to: a!.accountId, introPromptId: "new_here" }));
      expect(third.kind).toBe("completed");
      expect([one.done, two.done]).toEqual([false, false]);
      await held.release();
      expect(await Promise.all([one.promise, two.promise])).toEqual(["committed", "committed"]);
    } finally {
      await s.finish();
      await suite.close();
    }
  }, 20_000);
}
