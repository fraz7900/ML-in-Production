import { expect, it } from "vitest";
import { lockCall } from "./calls/routes.js";
import { lockMembership, lockPairKeys, transact } from "./db.js";
import { PairLockScenario, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-029 S5d-2 (D-233, D-155 item 2): `lockAccounts` and `shareAccountRows` are gone, so the legacy raw-`FOR UPDATE` cycle
// cannot occur in production. Each property the retired cycle guarded is now protected here and in the named suites:
//  - Pair-key order across three accounts (A(x) = (0, lock_seq) ascending, then P(lo, hi)): the tests below (three-account
//    overlap where B-C and A-B wait on A(b) while C->A completes, and the deterministic A(low)->A(high) exclusive-holder schedule,
//    red on ORDER BY lock_seq DESC).
//  - Block against request (and accept/chat/call): `pair-lock.test.ts` ([S0-2][161.1..4] and the 7-way [S0-5][P-deadlock]).
async function membershipHolder(role: Role, a: string, b: string): Promise<string> {
  return transact(role.pool, async (db) => {
    await lockMembership(db, a, b);
    return "committed";
  });
}
const failureCode = (error: unknown) => (error as { code?: string }).code ?? "error";

for (const operation of ["block", "request"] as const) {
  it.skipIf(skipDbTests)(`P-deadlock: three accounts, C->A ${operation} completes while B-C and A-B wait on A(b)`, async () => {
    const suite = await isolatedDatabase();
    const s = new PairLockScenario(suite);
    try {
      const users = await s.users(3);
      const seqs = (await suite.pool.query<{ id: string; lock_seq: number }>(
        "SELECT id, lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [users.map((u) => u.accountId)])).rows;
      const [a, b, c] = seqs.map((row) => users.find((u) => u.accountId === row.id)!);
      const [, midSeq] = seqs.map((row) => row.lock_seq);
      await s.befriend(a!, b!);
      await s.befriend(b!, c!);
      if (operation === "block") {
        const ac = await s.callEnabled(a!, c!);
        const created = await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId: ac });
        expect(created.statusCode).toBe(201);
        const callId = created.json<{ id: string }>().id;
        const accepted = await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, c, { callId, action: "accept" });
        expect(accepted.statusCode).toBe(200);
      }
      const [gate, first, second, third] = [s.role("gate"), s.role("bc"), s.role("ab"), s.role("ca")];
      // Hold A(b) exclusive so B-C and A-B both queue on A(b). A three-way wait behind A(b) is impossible here: A keys are shared,
      // so C->A does not wait behind A-B's shared A(a) and never touches A(b). Its strongest overlap is running C->A while B-C and
      // A-B are both parked on A(b); at head C->A completes at once. Mutant "lockMembership takes A(x) exclusive in argument
      // order" fails the ShareLock assertions below first; it also parks A-B holding A(a) exclusive, so with those two removed C->A
      // couples behind A-B and the C->A "completed" assertion goes red.
      const held = await s.hold(gate, [["SELECT pg_advisory_xact_lock(0, $1)", [midSeq]]]);
      const one = await s.park(first, () => membershipHolder(first, b!.accountId, c!.accountId), gate);
      const two = await s.park(second, () => membershipHolder(second, a!.accountId, b!.accountId), gate);
      const waitedOnB = async (role: Role) => (await suite.pool.query(
        "SELECT locktype, mode, classid::int8 AS classid, objid::int8 AS objid FROM pg_locks WHERE NOT granted AND pid = ANY($1)",
        [await s.blockedBackends(role, gate)])).rows;
      expect(await waitedOnB(first)).toEqual([{ locktype: "advisory", mode: "ShareLock", classid: "0", objid: String(midSeq) }]);
      expect(await waitedOnB(second)).toEqual([{ locktype: "advisory", mode: "ShareLock", classid: "0", objid: String(midSeq) }]);
      const thirdVerdict = await s.observe(third, second, () => operation === "block"
        ? s.send(third, "POST", "/v1/blocks", c, { accountId: a!.accountId })
        : s.send(third, "POST", "/v1/friend-requests", c, { to: a!.accountId, introPromptId: "new_here" }));
      expect(thirdVerdict.kind).toBe("completed");
      expect([one.done, two.done]).toEqual([false, false]);
      const thirdStatus = thirdVerdict.kind === "completed" ? (await thirdVerdict.response).statusCode : undefined;
      await held.release();
      const outcomes = await Promise.all([one.promise, two.promise, Promise.resolve(thirdStatus)]
        .map((result) => (result as Promise<string | number | undefined>).catch(failureCode)));
      if (operation === "block") {
        const result = await suite.pool.query(`SELECT state,
          (SELECT count(*)::int FROM blocks) AS blocks,
          (SELECT count(*)::int FROM consents) AS consents,
          (SELECT count(*)::int FROM friendships WHERE removed_at IS NULL) AS friends FROM calls`);
        expect.soft(result.rows).toEqual([{ state: "ended", blocks: 1, consents: 0, friends: 2 }]);
      }
      expect(outcomes).toEqual(["committed", "committed", operation === "block" ? 204 : 201]);

      // Deterministic key-order check: an ascending A(low)->A(high) exclusive holder (OQ-6) never deadlocks with descending C->A.
      // Mutant "lockPairKeys orders lock_seq DESC" grabs A(high) shared first and deadlocks (40P01).
      const [d, e] = await s.users(2);
      const dSeqs = (await suite.pool.query<{ id: string; lock_seq: number }>(
        "SELECT id, lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[d!.accountId, e!.accountId]])).rows;
      const [low, high] = dSeqs.map((row) => (row.id === d!.accountId ? d! : e!));
      const [dLow, dHigh] = dSeqs.map((row) => row.lock_seq);
      const [ordHolder, ordActor] = [s.role("ord_holder"), s.role("ord_actor")];
      const client = await ordHolder.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = 4000");
        await client.query("SELECT pg_advisory_xact_lock(0, $1)", [dLow]);
        const req = s.start(() => operation === "block"
          ? s.send(ordActor, "POST", "/v1/blocks", high, { accountId: low!.accountId })
          : s.send(ordActor, "POST", "/v1/friend-requests", high, { to: low!.accountId, introPromptId: "new_here" }));
        await s.waitBlocked(ordActor, ordHolder, req);
        const waiting = await suite.pool.query(
          "SELECT locktype, mode, classid::int8 AS classid, objid::int8 AS objid FROM pg_locks WHERE NOT granted AND pid = ANY($1)",
          [await s.blockedBackends(ordActor, ordHolder)]);
        expect(waiting.rows).toEqual([{ locktype: "advisory", mode: "ShareLock", classid: "0", objid: String(dLow) }]);
        await client.query("SELECT pg_advisory_xact_lock(0, $1)", [dHigh]);
        await client.query("COMMIT");
        expect((await req.promise).statusCode).toBe(operation === "block" ? 204 : 201);
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
        client.release();
      }
    } finally {
      await s.finish();
      await suite.close();
    }
  }, 20000);
}

// T-029 S3a, S4, S5d-1: the join check holds the inbox row, the pair keys (lockPairKeys shared) and the call row when it calls
// lockCall, so lockCall takes the same keys again. (Until S4 it held the account rows FOR UPDATE and until S5d-1 their key share:
// D-155 item 2, same schedule.) A re-acquired key is granted at once even with an exclusive waiter queued (PostgreSQL counts a held
// lock locally), so a block waiting for P exclusive cannot invert the order.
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
