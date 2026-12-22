// T-029 S5d-2 round 2, check of "a three-way wait behind A(b) is impossible" (pair-lock-deadlock.test.ts:42).
// Copy to services/backend/src/ and run with YAARIAN_DB_TESTS=1. Green at 5c09416.
// Shared A keys never wait for each other, so C->A cannot wait on A-B directly. PostgreSQL does queue a shared request behind an
// EXCLUSIVE WAITER, so with one more session queued for A(a) exclusive (the OQ-6 suspension shape; no production code yet) all three
// membership requests wait at once: C->A behind the waiter, the waiter behind A-B, A-B behind the gate.
import { expect, it } from "vitest";
import { lockMembership, transact } from "./db.js";
import { PairLockScenario, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const member = (role: Role, a: string, b: string) => transact(role.pool, async (db) => { await lockMembership(db, a, b); return "committed"; });

for (const withWaiter of [false, true]) {
  it.skipIf(skipDbTests)(`C->A ${withWaiter ? "waits when an exclusive waiter is queued on A(a)" : "does not wait with the one gate only"}`, async () => {
    const suite = await isolatedDatabase();
    const s = new PairLockScenario(suite);
    try {
      const users = await s.users(3);
      const rows = (await suite.pool.query<{ id: string; lock_seq: number }>(
        "SELECT id, lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [users.map((u) => u.accountId)])).rows;
      const [a, b, c] = rows.map((row) => row.id) as [string, string, string];
      const [gate, bc, ab, ca, suspend] = ["gate", "bc", "ab", "ca", "suspend"].map((name) => s.role(name)) as [Role, Role, Role, Role, Role];
      const held = await s.hold(gate, [["SELECT pg_advisory_xact_lock(0, $1)", [rows[1]!.lock_seq]]]);
      const one = await s.park(bc, () => member(bc, b, c), gate);
      const two = await s.park(ab, () => member(ab, a, b), gate);
      const waiter = withWaiter ? await s.park(suspend, () => transact(suspend.pool, async (db) => {
        await db.query("SELECT pg_advisory_xact_lock(0, $1)", [rows[0]!.lock_seq]);
        return "committed";
      }), ab) : undefined;
      const third = await s.observe(ca, withWaiter ? suspend : ab, () => member(ca, c, a));
      expect(third.kind).toBe(withWaiter ? "coupled" : "completed");
      expect([one.done, two.done]).toEqual([false, false]);
      await held.release();
      expect(await Promise.all([one.promise, two.promise, waiter?.promise ?? "committed"])).toEqual(["committed", "committed", "committed"]);
    } finally {
      await s.finish();
      await suite.close();
    }
  }, 20_000);
}
