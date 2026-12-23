// 1. A busy friend's call row held by an uncommitted room write (prepareRoom does this across a 2 s RPC) must not make the caller
//    wait: a wait would tell busy from switched off. Green on 3208f1f2, red when `theirsBusy` is not used (all 19 tests of the PR stay green).
// 2. A practice call of the same two people that appears after the plain-read decision is neither ended nor replaced; this also
//    holds without `kind = 'friend'` in the previous-call look-up, so that look-up is an equivalent mutant today.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";

let suite: Suite;
let s: PairLockScenario;
beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);
beforeEach(() => { s = new PairLockScenario(suite); });
afterEach(async () => { await s.finish(); });

it("a caller never waits behind the busy friend's own call", async () => {
  const [a, b, c] = await s.users(3) as [User, User, User];
  const [ab, bc] = [await s.callEnabled(a, b), await s.callEnabled(b, c)];
  expect((await s.send(s.role("setup"), "POST", "/v1/calls", b, { friendshipId: bc })).statusCode).toBe(201);
  await s.hold(s.role("room"), [["UPDATE calls SET room_retry_at = clock_timestamp() WHERE friendship_id = $1", [bc]]]);
  const caller = s.role("caller");
  const verdict = await s.observe(caller, s.role("room"), () => s.send(caller, "POST", "/v1/calls", a, { friendshipId: ab }));
  expect(verdict.kind).toBe("completed");
});

it("a practice call of the same pair that commits after the first decision is left alone", async () => {
  const [a, b] = await s.users(2) as [User, User];
  const ab = await s.callEnabled(a, b);
  const id = newOpaqueId("call");
  let done = false;
  const caller = s.role("caller");
  caller.pool.on("connect", (client) => {
    const target = client as unknown as { query: (...x: unknown[]) => unknown };
    const original = target.query.bind(target);
    target.query = (...args: unknown[]) => {
      const text = (typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text).trim();
      if (done || !text.startsWith("SELECT * FROM calls WHERE state IN")) return original(...args);
      done = true;
      return (async () => {
        const request = newOpaqueId("treq");
        await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
          VALUES ($1, 'practice', $2, $3, 'en', 'practice_together', 'accepted', $4, now() - interval '4 min', now(), now() - interval '3 min')`,
        [request, a.accountId, b.accountId, randomUUID()]);
        await suite.pool.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest)
          VALUES ($1, 'practice', $2, $3, $4, 'accepted', now(), now(), now() + interval '10 min', $5)`, [id, request, a.accountId, b.accountId, "a".repeat(64)]);
        return original(...args);
      })();
    };
  });
  const r = await s.send(caller, "POST", "/v1/calls", a, { friendshipId: ab });
  expect(done).toBe(true);
  expect([r.statusCode, r.body]).toEqual([409, '{"error":"conflict"}']);
  expect((await suite.pool.query("SELECT id, state FROM calls WHERE friendship_id = $1 OR id = $2", [ab, id])).rows).toEqual([{ id, state: "accepted" }]);
});
